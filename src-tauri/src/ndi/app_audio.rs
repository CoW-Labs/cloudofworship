//! Records the sound this app plays, through Windows process loopback
//! (Windows 10 2004 or newer). Every WebView2 window plays through one audio
//! process that the app started, so asking for this process's tree catches
//! what the app's pages play, YouTube and Vimeo embeds included, and nothing
//! from other programs.
//!
//! Used only while an embed slide is live on NDI (see inapp.rs): it hears the
//! whole app, so it is not the everyday source of NDI sound.
use std::sync::{
  atomic::{AtomicBool, Ordering},
  Arc, Condvar, Mutex,
};
use std::thread::JoinHandle;

use windows::core::{implement, Interface, IUnknown, Ref, HRESULT};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::{
  ActivateAudioInterfaceAsync, IActivateAudioInterfaceAsyncOperation, IActivateAudioInterfaceCompletionHandler,
  IActivateAudioInterfaceCompletionHandler_Impl, IAudioCaptureClient, IAudioClient, AUDCLNT_BUFFERFLAGS_SILENT,
  AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM, AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
  AUDCLNT_STREAMFLAGS_LOOPBACK, AUDIOCLIENT_ACTIVATION_PARAMS, AUDIOCLIENT_ACTIVATION_PARAMS_0,
  AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS,
  PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE, VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, WAVEFORMATEX,
};
use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, IAgileObject, BLOB, COINIT_MULTITHREADED};
use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};
use windows::Win32::System::Variant::VT_BLOB;

use super::pipeline::AudioFrame;

const RATE: u32 = 48_000;
const CHANNELS: u16 = 2;
/// `WAVE_FORMAT_IEEE_FLOAT` (mmreg.h).
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
/// 200 ms, in the 100 ns units WASAPI counts in.
const BUFFER_DURATION: i64 = 2_000_000;

pub struct AppAudioCapture {
  stop: Arc<AtomicBool>,
  thread: Option<JoinHandle<()>>,
}

impl AppAudioCapture {
  /// Starts recording on its own thread. `sink` gets planar Float32 blocks at
  /// 48 kHz stereo; `failed` is called once if recording cannot start or
  /// stops on an error.
  pub fn start(
    sink: impl Fn(AudioFrame) + Send + 'static,
    failed: impl FnOnce(String) + Send + 'static,
  ) -> Self {
    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = stop.clone();
    let thread = std::thread::Builder::new()
      .name("cow-ndi-app-audio".into())
      .spawn(move || {
        if let Err(error) = unsafe { record(&thread_stop, &sink) } {
          if !thread_stop.load(Ordering::Acquire) {
            failed(error.message().to_string());
          }
        }
      })
      .ok();
    Self { stop, thread }
  }
}

impl Drop for AppAudioCapture {
  fn drop(&mut self) {
    self.stop.store(true, Ordering::Release);
    if let Some(thread) = self.thread.take() {
      let _ = thread.join();
    }
  }
}

/// Wakes the recording thread when Windows has activated the audio client.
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

struct Event(HANDLE);
impl Drop for Event {
  fn drop(&mut self) {
    unsafe {
      let _ = CloseHandle(self.0);
    }
  }
}

struct Com;
impl Drop for Com {
  fn drop(&mut self) {
    unsafe { CoUninitialize() };
  }
}

unsafe fn record(stop: &AtomicBool, sink: &dyn Fn(AudioFrame)) -> windows::core::Result<()> {
  CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
  let _com = Com;

  let mut params = AUDIOCLIENT_ACTIVATION_PARAMS {
    ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
    Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
      ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
        TargetProcessId: std::process::id(),
        ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
      },
    },
  };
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
            pBlobData: &mut params as *mut _ as *mut u8,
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
  let client: IAudioClient = unknown
    .ok_or_else(|| windows::core::Error::new(HRESULT(0x8000_4005u32 as i32), "Windows returned no audio client"))?
    .cast()?;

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
  client.Initialize(
    AUDCLNT_SHAREMODE_SHARED,
    AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
    BUFFER_DURATION,
    0,
    &format,
    None,
  )?;
  let event = Event(CreateEventW(None, false, false, None)?);
  client.SetEventHandle(event.0)?;
  let capture: IAudioCaptureClient = client.GetService()?;
  client.Start()?;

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
        let mut flags = 0u32;
        capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
        let count = frames as usize;
        if count > 0 {
          let mut planar = vec![0f32; count * channels];
          if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 == 0 && !data.is_null() {
            let interleaved = std::slice::from_raw_parts(data as *const f32, count * channels);
            for (frame, samples) in interleaved.chunks_exact(channels).enumerate() {
              for (channel, sample) in samples.iter().enumerate() {
                planar[channel * count + frame] = *sample;
              }
            }
          }
          capture.ReleaseBuffer(frames)?;
          // NDI and the sender take at most 8192 samples a block.
          for start in (0..count).step_by(8192) {
            let len = (count - start).min(8192);
            let mut block = Vec::with_capacity(len * channels);
            for channel in 0..channels {
              block.extend_from_slice(&planar[channel * count + start..channel * count + start + len]);
            }
            sink(AudioFrame { rate: RATE, channels: channels as u32, samples: len as u32, data: block });
          }
        } else {
          capture.ReleaseBuffer(frames)?;
        }
      }
    }
    Ok(())
  })();
  let _ = client.Stop();
  result
}
