mod capture;
// The offscreen renderer: the Electron helper on macOS, the app's own hidden
// WebView2 windows on Windows (see inapp.rs for why).
#[cfg(target_os = "macos")]
mod offscreen;
#[cfg(target_os = "windows")]
mod inapp;
#[cfg(target_os = "windows")]
mod app_audio;
#[cfg(target_os = "macos")]
type Renderer = offscreen::RendererHost;
#[cfg(target_os = "windows")]
type Renderer = inapp::InAppHost;
mod pipeline;
mod quality;
mod status;
mod source;
pub use source::NdiSource;

#[cfg(any(target_os = "macos", target_os = "windows"))]
mod ffi;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod runtime;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod sender;
#[cfg(all(test, target_os = "macos"))]
mod bench;

use std::sync::{
  atomic::{AtomicBool, Ordering},
  Arc, Mutex,
};
use std::thread::JoinHandle;

use tauri::{AppHandle, State};

use capture::ActiveCapture;
use pipeline::FrameMailbox;
use quality::NdiQuality;
pub use status::{NdiErrorInfo, NdiStatus, NdiPhase};
use status::{CapturePermission, NdiErrorCode, StatusSink};

#[derive(Clone)]
struct OutputBridge {
  inner: Arc<BridgeInner>,
}

struct BridgeInner {
  app: AppHandle,
  source: NdiSource,
  operation: Mutex<()>,
  session: Mutex<Option<NdiSession>>,
  status: StatusSink,
  /// True while this output captures its physical display window rather
  /// than the offscreen renderer, so closing that window stops it.
  window_mode: AtomicBool,
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  renderer: Renderer,
}

struct NdiSession {
  stop: Arc<AtomicBool>,
  mailbox: Arc<FrameMailbox>,
  capture: Box<dyn ActiveCapture>,
  sender_thread: Option<JoinHandle<()>>,
}

impl OutputBridge {
  pub fn new(app: AppHandle, source: NdiSource, #[cfg(any(target_os = "macos", target_os = "windows"))] renderer: Renderer) -> Self {
    Self {
      inner: Arc::new(BridgeInner {
        status: StatusSink::new(app.clone(), source),
        source,
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        renderer,
        app,
        operation: Mutex::new(()),
        session: Mutex::new(None),
        window_mode: AtomicBool::new(false),
      }),
    }
  }

  pub fn status(&self) -> NdiStatus {
    self.inner.status.current()
  }

  /// `offscreen` renders in the shared helper (the `ndi-offscreen-outputs`
  /// flag); otherwise this captures the output's own display window, which
  /// must already be open, as NDI always did.
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  pub fn start_blocking(&self, quality: NdiQuality, offscreen: bool) -> Result<NdiStatus, NdiErrorInfo> {
    let _operation = self
      .inner
      .operation
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner());
    let stale_session = {
      let mut session = self
        .inner
        .session
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
      match session.as_ref() {
        Some(active) if !active.stop.load(Ordering::Acquire) => {
          return Ok(self.status());
        }
        Some(_) => session.take(),
        None => None,
      }
    };
    if let Some(mut stale) = stale_session {
      stale.stop.store(true, Ordering::Release);
      stale.mailbox.close();
      let _ = stale.capture.stop();
      if let Some(thread) = stale.sender_thread.take() {
        let _ = thread.join();
      }
    }

    self.inner.status.update(|status| {
      *status = NdiStatus::for_source(self.inner.source);
      status.phase = NdiPhase::Starting;
      status.fps = quality.fps;
      status.quality = quality.id.to_string();
    });

    let runtime = match runtime::load() {
      Ok(runtime) => runtime,
      Err(error) => {
        self.inner.status.fail(error.clone());
        return Err(error);
      }
    };
    self.inner.status.update(|status| {
      status.runtime_available = true;
      status.runtime_version = Some(runtime.version.clone());
      status.runtime_path = Some(runtime.path.display().to_string());
    });

    let stop = Arc::new(AtomicBool::new(false));
    let mailbox = Arc::new(FrameMailbox::default());
    let (ready_sender, ready_receiver) = std::sync::mpsc::sync_channel(1);
    let sender_runtime = runtime;
    let source = self.inner.source;
    let sender_mailbox = mailbox.clone();
    let sender_stop = stop.clone();
    let sender_status = self.inner.status.clone();
    let sender_thread = match std::thread::Builder::new()
      .name(format!("cow-ndi-{}", self.inner.source.window_label()))
      .spawn(move || {
        sender::run_sender(
          sender_runtime,
          source,
          quality,
          sender_mailbox,
          sender_stop,
          sender_status,
          ready_sender,
        );
      }) {
        Ok(thread) => thread,
        Err(error) => {
          let error = NdiErrorInfo::internal(format!(
            "Could not start the NDI sender thread: {error}"
          ));
          self.inner.status.fail(error.clone());
          return Err(error);
        }
      };

    let context = capture::CaptureContext {
      app: self.inner.app.clone(),
      source: self.inner.source,
      quality,
      mailbox: mailbox.clone(),
      stop: stop.clone(),
      status: self.inner.status.clone(),
    };
    self.inner.window_mode.store(!offscreen, Ordering::Release);
    let started = if offscreen {
      self.inner.renderer.attach(context)
    } else {
      capture::start_capture(context)
    };
    let capture = match started {
      Ok(capture) => capture,
      Err(error) => {
        stop.store(true, Ordering::Release);
        mailbox.close();
        let _ = sender_thread.join();
        update_permission_from_error(&self.inner.status, &error);
        self.inner.status.fail(error.clone());
        return Err(error);
      }
    };
    self.inner.status.update(|status| {
      status.capture_permission = capture.permission.clone();
    });

    let ready = match ready_receiver.recv_timeout(std::time::Duration::from_secs(30)) {
      Ok(ready) => ready,
      Err(error) => Err(NdiErrorInfo::new(
          NdiErrorCode::FirstFrameTimeout,
          format!("NDI did not receive its first live frame: {error}"),
          true,
      )),
    };
    if let Err(error) = ready {
      let error = self.inner.status.current().error.unwrap_or(error);
      stop.store(true, Ordering::Release);
      mailbox.close();
      let mut handle = capture.handle;
      let _ = handle.stop();
      let _ = sender_thread.join();
      self.inner.status.fail(error.clone());
      return Err(error);
    }

    self
      .inner
      .session
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner())
      .replace(NdiSession {
        stop,
        mailbox,
        capture: capture.handle,
        sender_thread: Some(sender_thread),
      });

    Ok(self.inner.status.update(|status| {
      status.phase = NdiPhase::Broadcasting;
      status.error = None;
    }))
  }

  #[cfg(not(any(target_os = "macos", target_os = "windows")))]
  pub fn start_blocking(&self, _quality: NdiQuality, _offscreen: bool) -> Result<NdiStatus, NdiErrorInfo> {
    let error = NdiErrorInfo::new(
      NdiErrorCode::UnsupportedPlatform,
      "NDI live output is currently available only on macOS and Windows.",
      false,
    );
    self.inner.status.fail(error.clone());
    Err(error)
  }

  pub fn stop_blocking(&self) -> Result<NdiStatus, NdiErrorInfo> {
    let _operation = self
      .inner
      .operation
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner());
    let session = self
      .inner
      .session
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner())
      .take();
    let Some(mut session) = session else {
      return Ok(self.inner.status.update(|status| {
        if status.phase != NdiPhase::Unsupported {
          status.phase = NdiPhase::Idle;
          status.error = None;
          status.stalled = false;
        }
      }));
    };

    session.stop.store(true, Ordering::Release);
    session.mailbox.close();
    let capture_error = session.capture.stop().err();
    if let Some(thread) = session.sender_thread.take() {
      if thread.join().is_err() {
        let error = NdiErrorInfo::internal("The NDI sender thread stopped unexpectedly.");
        self.inner.status.fail(error.clone());
        return Err(error);
      }
    }
    if let Some(error) = capture_error {
      log::warn!("NDI capture did not stop cleanly: {error}");
    }

    Ok(self.inner.status.update(|status| {
      status.phase = NdiPhase::Idle;
      status.error = None;
      status.width = None;
      status.height = None;
      status.frames_sent = 0;
      status.connection_count = 0;
      status.last_frame_age_ms = None;
      status.stalled = false;
    }))
  }
}

fn update_permission_from_error(status: &StatusSink, error: &NdiErrorInfo) {
  let permission = match error.code {
    NdiErrorCode::CapturePermissionRequired => Some(CapturePermission::Required),
    NdiErrorCode::CapturePermissionDenied => Some(CapturePermission::Denied),
    _ => None,
  };
  if let Some(permission) = permission {
    status.update(|value| value.capture_permission = permission);
  }
}

/// Sessions never share a frame mailbox, sender, stop flag or operation lock.
/// On macOS they share one offscreen renderer process, so each extra output
/// costs a Chromium window rather than a whole Chromium. On Windows each is a
/// hidden window of this app.
#[derive(Clone)]
pub struct NdiBridge {
  outputs: [OutputBridge; 3],
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  renderer: Renderer,
}

impl NdiBridge {
  pub fn new(app: AppHandle) -> Self {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let renderer = Renderer::default();
    Self {
      outputs: NdiSource::ALL.map(|source| OutputBridge::new(app.clone(), source, #[cfg(any(target_os = "macos", target_os = "windows"))] renderer.clone())),
      #[cfg(any(target_os = "macos", target_os = "windows"))]
      renderer,
    }
  }

  fn output(&self, source: NdiSource) -> &OutputBridge { &self.outputs[source.index()] }

  pub fn is_active(&self) -> bool {
    self.outputs.iter().any(|output| matches!(output.status().phase, NdiPhase::Starting | NdiPhase::Broadcasting))
  }

  /// The operator window ends every output. A display window ends only the
  /// output that was capturing it; offscreen outputs carry on without it.
  pub fn stop_window(&self, label: &str) {
    for source in NdiSource::ALL {
      let output = self.output(source);
      let captures_window = output.inner.window_mode.load(Ordering::Acquire) && source.window_label() == label;
      if label == "main" || captures_window {
        if let Err(error) = output.stop_blocking() {
          log::warn!("Could not stop {}: {error}", source.name());
        }
      }
    }
  }
}

#[tauri::command]
pub fn ndi_update_scene(window: tauri::WebviewWindow, state: State<'_, NdiBridge>, scene: serde_json::Value) -> Result<(), String> {
  if window.label() != "main" { return Err("Only the operator can update NDI outputs.".into()); }
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  state.renderer.update_scene(scene);
  #[cfg(not(any(target_os = "macos", target_os = "windows")))]
  let _ = (state, scene);
  Ok(())
}

/// The scene for a renderer window that has just started listening.
#[tauri::command]
pub fn ndi_scene_snapshot(window: tauri::WebviewWindow, state: State<'_, NdiBridge>) -> Option<serde_json::Value> {
  #[cfg(target_os = "windows")]
  return state.renderer.scene_for(window.label());
  #[cfg(not(target_os = "windows"))]
  {
    let _ = (window, state);
    None
  }
}

/// Media playback reported by a renderer window, passed to the operator.
#[tauri::command]
pub fn ndi_playback(window: tauri::WebviewWindow, state: State<'_, NdiBridge>, payload: serde_json::Value) {
  #[cfg(target_os = "windows")]
  state.renderer.playback(window.label(), payload);
  #[cfg(not(target_os = "windows"))]
  let _ = (window, state, payload);
}

/// One block of a renderer window's sound: planar Float32 PCM in the body,
/// its shape in headers, so no sample passes through JSON.
#[tauri::command]
pub fn ndi_audio(window: tauri::WebviewWindow, state: State<'_, NdiBridge>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
      return Err("Expected raw PCM".into());
    };
    let header = |name: &str| -> Result<u64, String> {
      request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse().ok())
        .ok_or_else(|| format!("Missing {name}"))
    };
    let channels = header("x-cow-channels")? as usize;
    let samples = header("x-cow-samples")? as usize;
    let rate = header("x-cow-rate")? as u32;
    return state.renderer.audio(window.label(), channels, samples, rate, bytes);
  }
  #[cfg(not(target_os = "windows"))]
  {
    let _ = (window, state, request);
    Err("In-app NDI audio is only used on Windows.".into())
  }
}

#[tauri::command]
pub fn ndi_audio_error(window: tauri::WebviewWindow, state: State<'_, NdiBridge>, message: String) {
  #[cfg(target_os = "windows")]
  state.renderer.audio_error(window.label(), &message);
  #[cfg(not(target_os = "windows"))]
  let _ = (window, state, message);
}

/// A renderer window says whether a YouTube or Vimeo slide is live in it.
#[tauri::command]
pub fn ndi_embed_live(window: tauri::WebviewWindow, state: State<'_, NdiBridge>, live: bool) {
  #[cfg(target_os = "windows")]
  state.renderer.embed_live(window.label(), live);
  #[cfg(not(target_os = "windows"))]
  let _ = (window, state, live);
}

#[tauri::command]
pub async fn ndi_start(
  state: State<'_, NdiBridge>,
  quality: Option<String>,
  source: Option<NdiSource>,
  offscreen: Option<bool>,
) -> Result<NdiStatus, NdiErrorInfo> {
  let source = source.unwrap_or_default();
  // Older clients send nothing and keep the window capture they were built for.
  let offscreen = offscreen.unwrap_or(false);
  let bridge = state.output(source).clone();
  // A tier this computer can't hold falls back to the source default, even
  // when an older client asks for it.
  let quality = quality.as_deref().map(|id| NdiQuality::by_id(Some(id)))
    .filter(|tier| tier_support(tier, offscreen).0)
    .unwrap_or_else(|| source.default_quality());
  tauri::async_runtime::spawn_blocking(move || bridge.start_blocking(quality, offscreen))
    .await
    .map_err(|error| NdiErrorInfo::internal(format!("The NDI start task failed: {error}")))?
}

#[tauri::command]
pub async fn ndi_stop(state: State<'_, NdiBridge>, source: Option<NdiSource>) -> Result<NdiStatus, NdiErrorInfo> {
  let bridge = state.output(source.unwrap_or_default()).clone();
  tauri::async_runtime::spawn_blocking(move || bridge.stop_blocking())
    .await
    .map_err(|error| NdiErrorInfo::internal(format!("The NDI stop task failed: {error}")))?
}

#[tauri::command]
pub fn ndi_status(state: State<'_, NdiBridge>, source: Option<NdiSource>) -> NdiStatus {
  state.output(source.unwrap_or_default()).status()
}

#[tauri::command]
pub async fn ndi_open_capture_settings() -> Result<(), NdiErrorInfo> {
  tauri::async_runtime::spawn_blocking(capture::open_capture_settings)
    .await
    .map_err(|error| NdiErrorInfo::internal(format!("Could not open capture settings: {error}")))?
}

/// One NDI quality tier as the picker shows it.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NdiTierInfo {
  #[serde(flatten)]
  pub tier: NdiQuality,
  /// False when this computer can't send the tier yet, with `reason` in plain
  /// words. The picker lists it greyed out.
  pub available: bool,
  pub reason: Option<String>,
}

/// Whether this computer can send `tier`.
///
/// Every frame is read back from Chromium as BGRA and compressed by the NDI
/// runtime on the CPU: about 250 MB/s at 1080p30 and 2 GB/s at 4K60. Low-end
/// church laptops (4 threads) cannot hold the larger tiers, so they are only
/// offered where there are enough CPU threads.
fn tier_support(tier: &NdiQuality, offscreen: bool) -> (bool, Option<String>) {
  // Window capture scales and converts to NV12 on the GPU, so it offers
  // every tier, as before. On Windows the offscreen outputs are captured
  // windows of this app too, so they take the same path.
  if !offscreen || cfg!(target_os = "windows") {
    return (true, None);
  }
  let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
  tier_support_for(tier, threads)
}

fn tier_support_for(tier: &NdiQuality, threads: usize) -> (bool, Option<String>) {
  let needed = match (tier.max_height >= 2160, tier.fps >= 60) {
    (true, true) => 12,
    (true, false) => 8,
    (false, true) => 6,
    (false, false) => 0,
  };
  if threads >= needed {
    (true, None)
  } else {
    (false, Some(format!("Needs at least {needed} CPU threads. This computer has {threads}.")))
  }
}

#[cfg(test)]
mod tier_tests {
  use super::*;

  #[test]
  fn large_tiers_need_more_cpu_threads() {
    let tier = |id| NdiQuality::by_id(Some(id));
    for id in ["720p15", "1080p15", "1080p30"] {
      assert!(tier_support_for(&tier(id), 2).0, "{id} must work everywhere");
    }
    assert!(!tier_support_for(&tier("1080p60"), 4).0);
    assert!(tier_support_for(&tier("1080p60"), 6).0);
    assert!(!tier_support_for(&tier("2160p30"), 6).0);
    assert!(tier_support_for(&tier("2160p30"), 8).0);
    assert!(!tier_support_for(&tier("2160p60"), 8).0);
    assert!(tier_support_for(&tier("2160p60"), 12).0);
    assert!(tier_support_for(&tier("2160p60"), 4).1.unwrap().contains("12"));
  }
}

#[tauri::command]
pub fn ndi_tiers(offscreen: Option<bool>) -> Vec<NdiTierInfo> {
  let offscreen = offscreen.unwrap_or(false);
  quality::TIERS
    .iter()
    .map(|tier| {
      let (available, reason) = tier_support(tier, offscreen);
      NdiTierInfo { tier: *tier, available, reason }
    })
    .collect()
}
