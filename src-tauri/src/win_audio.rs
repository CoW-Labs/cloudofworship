//! Recording sound on Windows with WASAPI, shared by the NDI output (the app's
//! own sound while an embed is live) and the stream's audio mixer (the app's
//! own sound and the microphone).
//!
//! Everything is read in shared mode as 48 kHz stereo 32-bit float: Windows
//! converts whatever the device or the app's audio engine uses, so a mono
//! 44.1 kHz USB microphone arrives in the same shape as the app's own sound.
//! Recording is event-driven: the thread sleeps until Windows has a packet,
//! and costs nothing while the source is quiet.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};

use windows::core::{implement, Interface, IUnknown, Ref, HRESULT};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::{
  eCapture, ActivateAudioInterfaceAsync, IActivateAudioInterfaceAsyncOperation,
  IActivateAudioInterfaceCompletionHandler, IActivateAudioInterfaceCompletionHandler_Impl, IAudioCaptureClient,
  IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
  AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM, AUDCLNT_STREAMFLAGS_EVENTCALLBACK, AUDCLNT_STREAMFLAGS_LOOPBACK,
  AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, AUDIOCLIENT_ACTIVATION_PARAMS, AUDIOCLIENT_ACTIVATION_PARAMS_0,
  AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS, DEVICE_STATE_ACTIVE,
  PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE, VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, WAVEFORMATEX,
};
use windows::Win32::System::Com::StructuredStorage::{
  PropVariantClear, PropVariantToBSTR, PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0,
};
use windows::Win32::System::Com::{
  CoCreateInstance, CoInitializeEx, CoTaskMemAlloc, CoUninitialize, IAgileObject, BLOB, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
  CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};
use windows::Win32::System::Variant::VT_BLOB;

pub const RATE: u32 = 48_000;
pub const CHANNELS: u16 = 2;
/// `WAVE_FORMAT_IEEE_FLOAT` (mmreg.h).
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
/// 200 ms, in the 100 ns units WASAPI counts in.
const BUFFER_DURATION: i64 = 2_000_000;
/// DirectShow names audio inputs through the old waveIn API, which cuts them
/// at 31 characters. A name exactly this long may be the start of a longer one.
const DSHOW_NAME_LIMIT: usize = 31;

/// Keeps COM initialised on the calling thread while it lives.
pub struct Com;

impl Com {
  /// Joins the calling thread to the multithreaded apartment.
  pub fn init() -> windows::core::Result<Self> {
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? };
    Ok(Self)
  }
}

impl Drop for Com {
  fn drop(&mut self) {
    unsafe { CoUninitialize() };
  }
}

struct Event(HANDLE);
impl Drop for Event {
  fn drop(&mut self) {
    unsafe {
      let _ = CloseHandle(self.0);
    }
  }
}

/// Wakes the caller when Windows has activated the audio client.
#[implement(IActivateAudioInterfaceCompletionHandler, IAgileObject)]
struct Activated {
  done: Arc<(Mutex<bool>, Condvar)>,
}

// Windows asks for an agile handler; IAgileObject has no methods.
impl windows::Win32::System::Com::IAgileObject_Impl for Activated_Impl {}

impl IActivateAudioInterfaceCompletionHandler_Impl for Activated_Impl {
  fn ActivateCompleted(&self, _operation: Ref<IActivateAudioInterfaceAsyncOperation>) -> windows::core::Result<()> {
    let (lock, ready) = &*self.done;
    *lock.lock().unwrap_or_else(|p| p.into_inner()) = true;
    ready.notify_all();
    Ok(())
  }
}

/// What to record.
pub enum Source {
  /// Everything this app plays (Windows 10 2004 or newer): what the pages
  /// play, YouTube and Vimeo embeds included, and nothing from other
  /// programs. See [`sound_process`] for which process is recorded.
  ThisApp,
  /// An audio input, by the name the stream settings list it under.
  Input(String),
}

/// Opens `source` and records it until `stop` is set or the device fails.
/// `started` is called once the device is open and running. `packet` gets each packet as interleaved stereo floats and its frame count;
/// the samples are `None` when Windows marks the packet as silence. Call on a
/// thread that has [`Com`] initialised.
pub fn record(
  source: &Source,
  stop: &AtomicBool,
  started: impl FnOnce(),
  mut packet: impl FnMut(Option<&[f32]>, usize),
) -> windows::core::Result<()> {
  unsafe {
    let (client, loopback) = match source {
      Source::ThisApp => (activate_this_app()?, true),
      Source::Input(name) => (activate_input(name)?, false),
    };

    let block_align = CHANNELS * 4;
    let format = WAVEFORMATEX {
      wFormatTag: WAVE_FORMAT_IEEE_FLOAT,
      nChannels: CHANNELS,
      nSamplesPerSec: RATE,
      nAvgBytesPerSec: RATE * block_align as u32,
      nBlockAlign: block_align,
      wBitsPerSample: 32,
      cbSize: 0,
    };
    let mut flags = AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM;
    if loopback {
      flags |= AUDCLNT_STREAMFLAGS_LOOPBACK;
    } else {
      // A real device may run at another rate; ask for the better resampler.
      flags |= AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
    }
    client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, BUFFER_DURATION, 0, &format, None)?;
    let event = Event(CreateEventW(None, false, false, None)?);
    client.SetEventHandle(event.0)?;
    let capture: IAudioCaptureClient = client.GetService()?;
    client.Start()?;
    started();

    let channels = CHANNELS as usize;
    let result = (|| -> windows::core::Result<()> {
      while !stop.load(Ordering::Acquire) {
        // Wakes on each packet, and at least every 100 ms to check `stop`.
        if WaitForSingleObject(event.0, 100) != WAIT_OBJECT_0 {
          continue;
        }
        while capture.GetNextPacketSize()? > 0 {
          let mut data = std::ptr::null_mut();
          let mut frames = 0u32;
          let mut buffer_flags = 0u32;
          capture.GetBuffer(&mut data, &mut frames, &mut buffer_flags, None, None)?;
          let count = frames as usize;
          if count > 0 {
            let silent = buffer_flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null();
            let samples =
              (!silent).then(|| std::slice::from_raw_parts(data as *const f32, count * channels));
            packet(samples, count);
          }
          capture.ReleaseBuffer(frames)?;
        }
      }
      Ok(())
    })();
    let _ = client.Stop();
    result
  }
}

unsafe fn activate_this_app() -> windows::core::Result<IAudioClient> {
  let params = AUDIOCLIENT_ACTIVATION_PARAMS {
    ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
    Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
      ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
        TargetProcessId: sound_process(),
        ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
      },
    },
  };
  // The parameters go in a COM allocation, not on the stack. With a stack
  // blob the process dies of heap corruption some time after activation
  // completes (measured, Windows 11), which fits Windows freeing the blob
  // with CoTaskMemFree. If it doesn't, this leaks 12 bytes per activation.
  let blob = CoTaskMemAlloc(std::mem::size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>()) as *mut AUDIOCLIENT_ACTIVATION_PARAMS;
  if blob.is_null() {
    return Err(windows::core::Error::new(HRESULT(0x8007_000Eu32 as i32), "Out of memory opening app audio"));
  }
  blob.write(params);
  let activation = PROPVARIANT {
    Anonymous: PROPVARIANT_0 {
      Anonymous: std::mem::ManuallyDrop::new(PROPVARIANT_0_0 {
        vt: VT_BLOB,
        wReserved1: 0,
        wReserved2: 0,
        wReserved3: 0,
        Anonymous: PROPVARIANT_0_0_0 {
          blob: BLOB {
            cbSize: std::mem::size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
            pBlobData: blob as *mut u8,
          },
        },
      }),
    },
  };

  let done = Arc::new((Mutex::new(false), Condvar::new()));
  let handler: IActivateAudioInterfaceCompletionHandler = Activated { done: done.clone() }.into();
  let operation = ActivateAudioInterfaceAsync(
    VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
    &IAudioClient::IID,
    Some(&activation),
    &handler,
  )?;
  {
    let (lock, ready) = &*done;
    let mut finished = lock.lock().unwrap_or_else(|p| p.into_inner());
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while !*finished {
      let left = deadline.saturating_duration_since(std::time::Instant::now());
      if left.is_zero() {
        return Err(windows::core::Error::new(HRESULT(0x8000_000Au32 as i32), "Windows did not open app audio in time"));
      }
      finished = ready.wait_timeout(finished, left).unwrap_or_else(|p| p.into_inner()).0;
    }
  }
  let mut result = HRESULT(0);
  let mut unknown: Option<IUnknown> = None;
  operation.GetActivateResult(&mut result, &mut unknown)?;
  result.ok()?;
  unknown
    .ok_or_else(|| windows::core::Error::new(HRESULT(0x8000_4005u32 as i32), "Windows returned no audio client"))?
    .cast()
}

/// The process whose tree plays this app's sound: its WebView2 browser
/// process, which every window shares and whose audio service child does the
/// playing. Windows does not follow the tree down from this app's own process
/// to it (measured: recording `app.exe`'s tree hears only silence, recording
/// the WebView2 browser's tree hears the pages), so it is targeted directly.
/// Falls back to this process if no WebView2 browser is running yet.
fn sound_process() -> u32 {
  let me = std::process::id();
  let mut found = None;
  unsafe {
    let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return me };
    let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
    while more {
      if entry.th32ParentProcessID == me {
        let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
        if String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case("msedgewebview2.exe") {
          found = Some(entry.th32ProcessID);
          break;
        }
      }
      more = Process32NextW(snapshot, &mut entry).is_ok();
    }
    let _ = CloseHandle(snapshot);
  }
  match found {
    Some(pid) => pid,
    None => {
      log::warn!("app audio: no WebView2 browser process found; recording this process instead");
      me
    }
  }
}

/// Finds the active input whose Windows name matches `name`, the DirectShow
/// name the stream settings list it under.
unsafe fn activate_input(name: &str) -> windows::core::Result<IAudioClient> {
  let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
  let devices = enumerator.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
  let mut fallback = None;
  for index in 0..devices.GetCount()? {
    let device = devices.Item(index)?;
    let Ok(store) = device.OpenPropertyStore(STGM_READ) else { continue };
    let Ok(mut value) = store.GetValue(&PKEY_Device_FriendlyName) else { continue };
    let friendly = PropVariantToBSTR(&value);
    let _ = PropVariantClear(&mut value);
    let Ok(friendly) = friendly else { continue };
    match name_match(name, &friendly.to_string()) {
      NameMatch::Exact => return device.Activate(CLSCTX_ALL, None),
      NameMatch::Prefix if fallback.is_none() => fallback = Some(device),
      _ => {}
    }
  }
  match fallback {
    Some(device) => device.Activate(CLSCTX_ALL, None),
    None => Err(windows::core::Error::new(
      HRESULT(0x8889_0004u32 as i32), // AUDCLNT_E_DEVICE_INVALIDATED
      "Windows has no audio input by that name",
    )),
  }
}

#[derive(Debug, PartialEq)]
enum NameMatch {
  Exact,
  /// `wanted` is a cut-short DirectShow name and `friendly` starts with it.
  Prefix,
  None,
}

fn name_match(wanted: &str, friendly: &str) -> NameMatch {
  if friendly == wanted {
    NameMatch::Exact
  } else if wanted.chars().count() >= DSHOW_NAME_LIMIT && friendly.starts_with(wanted) {
    NameMatch::Prefix
  } else {
    NameMatch::None
  }
}

#[cfg(test)]
mod tests {
  use super::{name_match, NameMatch};

  #[test]
  fn matches_dshow_names_to_windows_names() {
    assert_eq!(name_match("Microphone (Realtek(R) Audio)", "Microphone (Realtek(R) Audio)"), NameMatch::Exact);
    // DirectShow cuts at 31 characters.
    assert_eq!(
      name_match("Line In (Behringer UMC204HD 192", "Line In (Behringer UMC204HD 192k)"),
      NameMatch::Prefix
    );
    // A short name is never a prefix of another device.
    assert_eq!(name_match("Microphone", "Microphone (USB Audio)"), NameMatch::None);
  }
}
