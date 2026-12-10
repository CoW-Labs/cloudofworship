//! Windows NDI renderer, inside the app. Each source draws `/ndi-output` in a
//! hidden window of this app, parked off every screen, and Windows Graphics
//! Capture reads that window on the GPU (scaled and converted to NV12 there),
//! the same path that captures a display window.
//!
//! Being one of the app's own WebView2 windows is the point: they all share
//! one browser process, so a camera slide is opened once for the operator's
//! preview, the projector and NDI. The Electron helper this replaces was a
//! second process, and many USB webcams on Windows serve only one process.
//!
//! The window is muted as a whole, so nothing it plays reaches this
//! computer's speakers. Its own media elements are read through Web Audio
//! and sent here as PCM. Embedded players (YouTube, Vimeo) are cross-origin
//! frames that Web Audio cannot read, so while one is live the output takes
//! its sound from Windows instead: a recording of everything this app plays
//! (app_audio.rs). The embed must be heard for that, so the window is
//! unmuted then, unless a projector window is open and already playing it.
use std::sync::{
  atomic::{AtomicU64, Ordering},
  Arc, Mutex, OnceLock,
};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use super::app_audio::AppAudioCapture;
use super::capture::{self, ActiveCapture, CaptureContext, CaptureStarted};
use super::pipeline::{AudioFrame, FrameMailbox};
use super::quality::NdiQuality;
use super::source::NdiSource;
use super::status::{NdiErrorCode, NdiErrorInfo, StatusSink};

/// Space left between the screens and a hidden output window, so a window
/// snapping or a display arrangement change never pulls it into view.
const OFFSCREEN_GAP: i32 = 256;

#[derive(Clone)]
struct Route {
  session: u64,
  mailbox: Arc<FrameMailbox>,
  status: StatusSink,
}

type Routes = Arc<Mutex<[Option<Route>; 3]>>;

#[derive(Clone, Default)]
pub struct InAppHost {
  app: Arc<OnceLock<AppHandle>>,
  scene: Arc<Mutex<Option<serde_json::Value>>>,
  routes: Routes,
  sessions: Arc<AtomicU64>,
  /// Per source: a YouTube or Vimeo slide is live in its window.
  embeds: Arc<Mutex<[bool; 3]>>,
  /// Running while any source has an embed live.
  app_audio: Arc<Mutex<Option<AppAudioCapture>>>,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(|p| p.into_inner())
}

impl InAppHost {
  /// Keeps the newest scene for windows that open later, and hands it to the
  /// open ones now.
  pub fn update_scene(&self, value: serde_json::Value) {
    *lock(&self.scene) = Some(value.clone());
    let Some(app) = self.app.get() else { return };
    let open: Vec<NdiSource> = {
      let routes = lock(&self.routes);
      NdiSource::ALL.into_iter().filter(|source| routes[source.index()].is_some()).collect()
    };
    for source in open {
      let target = EventTarget::webview_window(source.renderer_label());
      if let Err(error) = app.emit_to(target, "ndi://scene", &value) {
        log::warn!("Could not send the scene to {}: {error}", source.name());
      }
    }
    // A projector window may have opened or closed since; see apply_mute.
    if lock(&self.embeds).iter().any(|live| *live) {
      self.apply_mute();
    }
  }

  /// The scene a window asks for once it is listening. Only an open output's
  /// own window gets one.
  pub fn scene_for(&self, label: &str) -> Option<serde_json::Value> {
    let source = NdiSource::from_renderer_label(label)?;
    lock(&self.routes)[source.index()].as_ref()?;
    lock(&self.scene).clone()
  }

  pub fn attach(&self, context: CaptureContext) -> Result<CaptureStarted, NdiErrorInfo> {
    let app = context.app.clone();
    let _ = self.app.set(app.clone());
    let source = context.source;
    let session = self.sessions.fetch_add(1, Ordering::Relaxed) + 1;

    close_window(&app, source);
    let window = open_window(&app, source, context.quality)?;
    set_muted(&window, true);
    lock(&self.routes)[source.index()] = Some(Route {
      session,
      mailbox: context.mailbox.clone(),
      status: context.status.clone(),
    });

    match capture::start_window_capture(context, &window) {
      Ok(started) => Ok(CaptureStarted {
        handle: Box::new(InAppCapture {
          host: self.clone(),
          source,
          session,
          capture: Some(started.handle),
          window: Some(window),
        }),
        permission: started.permission,
      }),
      Err(error) => {
        self.clear_route(source, session);
        let _ = window.destroy();
        Err(error)
      }
    }
  }

  fn clear_route(&self, source: NdiSource, session: u64) {
    let cleared = {
      let mut routes = lock(&self.routes);
      // A newer open of this source owns the slot now; leave it alone.
      let ours = routes[source.index()].as_ref().is_some_and(|route| route.session == session);
      if ours {
        routes[source.index()] = None;
      }
      ours
    };
    if cleared {
      self.set_embed(source, false);
    }
  }

  /// A renderer window says whether a YouTube or Vimeo slide is live in it.
  pub fn embed_live(&self, label: &str, live: bool) {
    let Some(source) = NdiSource::from_renderer_label(label) else { return };
    // Stage carries no sound.
    if source == NdiSource::Stage || self.route_for(label).is_none() {
      return;
    }
    self.set_embed(source, live);
  }

  fn set_embed(&self, source: NdiSource, live: bool) {
    let any = {
      let mut embeds = lock(&self.embeds);
      if embeds[source.index()] == live {
        return;
      }
      embeds[source.index()] = live;
      embeds.iter().any(|live| *live)
    };
    if any {
      self.start_app_audio();
    } else {
      // Taken out first: dropping it waits for its thread.
      let stopped = lock(&self.app_audio).take();
      drop(stopped);
    }
    self.apply_mute();
  }

  fn start_app_audio(&self) {
    let mut running = lock(&self.app_audio);
    if running.is_some() {
      return;
    }
    for route in self.embed_routes() {
      route.status.update(|status| status.embed_audio_failed = false);
    }
    let host = self.clone();
    let failed_host = self.clone();
    *running = Some(AppAudioCapture::start(
      move |frame| {
        for route in host.embed_routes() {
          route.mailbox.publish_audio(AudioFrame { data: frame.data.clone(), ..frame });
        }
      },
      move |message| {
        log::warn!("Could not record app audio for NDI: {message}");
        let message: String = message.chars().take(200).collect();
        for route in failed_host.embed_routes() {
          route.status.update(|status| {
            status.embed_audio_failed = true;
            status.warning = Some(format!("YouTube and Vimeo sound could not be recorded for NDI: {message}"));
          });
        }
      },
    ));
  }

  /// Open outputs that have an embed live.
  fn embed_routes(&self) -> Vec<Route> {
    let embeds = *lock(&self.embeds);
    let routes = lock(&self.routes);
    NdiSource::ALL
      .into_iter()
      .filter(|source| embeds[source.index()])
      .filter_map(|source| routes[source.index()].clone())
      .collect()
  }

  /// An output window is unmuted only while an embed is live in it and no
  /// projector window is open: then its own player is the one Windows
  /// records. With a projector open, that window's copy is heard in the room
  /// and recorded, and a second copy would play out of step with it.
  fn apply_mute(&self) {
    let Some(app) = self.app.get() else { return };
    let embeds = *lock(&self.embeds);
    let projector_open = app.get_webview_window(NdiSource::Live.window_label()).is_some();
    for source in NdiSource::ALL {
      if lock(&self.routes)[source.index()].is_none() {
        continue;
      }
      if let Some(window) = app.get_webview_window(source.renderer_label()) {
        set_muted(&window, !(embeds[source.index()] && !projector_open));
      }
    }
  }

  fn route_for(&self, label: &str) -> Option<Route> {
    let source = NdiSource::from_renderer_label(label)?;
    lock(&self.routes)[source.index()].clone()
  }

  /// Playback feedback from a renderer window, for the operator's controls.
  pub fn playback(&self, label: &str, payload: serde_json::Value) {
    let Some(source) = NdiSource::from_renderer_label(label) else { return };
    if self.route_for(label).is_none() {
      return;
    }
    if let Some(app) = self.app.get() {
      let _ = app.emit_to(
        EventTarget::webview_window("main"),
        "ndi://playback",
        &serde_json::json!({"source":source,"payload":payload}),
      );
    }
  }

  /// One block of planar Float32 PCM from a renderer window.
  pub fn audio(&self, label: &str, channels: usize, samples: usize, rate: u32, bytes: &[u8]) -> Result<(), String> {
    if channels == 0
      || channels > 8
      || samples == 0
      || samples > 8192
      || bytes.len() != channels * samples * 4
      || !(8000..=192000).contains(&rate)
    {
      return Err("Invalid PCM frame".into());
    }
    // A window that closed a moment ago may still send one last block.
    let Some(route) = self.route_for(label) else { return Ok(()) };
    // While an embed is live the output's sound comes from app_audio, which
    // already includes everything this page plays.
    if NdiSource::from_renderer_label(label).is_some_and(|source| lock(&self.embeds)[source.index()]) {
      return Ok(());
    }
    let data = bytes
      .chunks_exact(4)
      .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
      .collect();
    route.mailbox.publish_audio(AudioFrame { rate, channels: channels as u32, samples: samples as u32, data });
    Ok(())
  }

  /// The window is muted, so a failed audio capture means a silent output,
  /// never sound on this computer's speakers. Say so on the output.
  pub fn audio_error(&self, label: &str, message: &str) {
    let Some(route) = self.route_for(label) else { return };
    let message: String = message.chars().take(200).collect();
    route.status.update(|status| {
      status.warning = Some(format!("Audio capture failed, so this NDI output has no sound: {message}"));
    });
  }
}

struct InAppCapture {
  host: InAppHost,
  source: NdiSource,
  session: u64,
  capture: Option<Box<dyn ActiveCapture>>,
  window: Option<WebviewWindow>,
}

impl ActiveCapture for InAppCapture {
  fn stop(&mut self) -> Result<(), NdiErrorInfo> {
    let result = match self.capture.take() {
      Some(mut capture) => capture.stop(),
      None => Ok(()),
    };
    self.host.clear_route(self.source, self.session);
    if let Some(window) = self.window.take() {
      let _ = window.destroy();
    }
    result
  }
}

impl Drop for InAppCapture {
  fn drop(&mut self) {
    let _ = self.stop();
  }
}

/// A window left by an earlier open of this source (its stop raced a new
/// start). Its label must be free before the new one can be made.
fn close_window(app: &AppHandle, source: NdiSource) {
  let Some(window) = app.get_webview_window(source.renderer_label()) else { return };
  let _ = window.destroy();
  let deadline = Instant::now() + Duration::from_secs(2);
  while app.get_webview_window(source.renderer_label()).is_some() && Instant::now() < deadline {
    std::thread::sleep(Duration::from_millis(20));
  }
}

fn open_window(app: &AppHandle, source: NdiSource, quality: NdiQuality) -> Result<WebviewWindow, NdiErrorInfo> {
  let (width, height) = (quality.max_width, quality.max_height);
  // Parked left of the leftmost screen. Windows Graphics Capture reads a
  // window's own surface, so it does not need to be on a screen; it only
  // must not be minimised or hidden, which would stop the page drawing.
  let monitors = app.available_monitors().unwrap_or_default();
  let leftmost = monitors.iter().min_by_key(|monitor| monitor.position().x);
  let scale = leftmost.map(|monitor| monitor.scale_factor()).filter(|s| *s > 0.0).unwrap_or(1.0);
  let (left, top) = leftmost
    .map(|monitor| (monitor.position().x, monitor.position().y))
    .unwrap_or((0, 0));
  let x = left - width as i32 - OFFSCREEN_GAP;
  let y = top;

  let failed = |error: tauri::Error| {
    NdiErrorInfo::new(
      NdiErrorCode::CaptureStartFailed,
      format!("Could not open the NDI output window: {error}"),
      true,
    )
  };
  let window = WebviewWindowBuilder::new(
    app,
    source.renderer_label(),
    WebviewUrl::App(format!("ndi-output?source={}", source.key()).into()),
  )
  .title(format!("{} (NDI)", source.name()))
  .decorations(false)
  .shadow(false)
  .resizable(false)
  .skip_taskbar(true)
  .focused(false)
  .visible(true)
  .background_color(tauri::window::Color(0, 0, 0, 255))
  .position(x as f64 / scale, y as f64 / scale)
  .inner_size(width as f64 / scale, height as f64 / scale)
  // Windows caps a window at about the size of the desktop unless told
  // otherwise, which would clip a 4K output on a 1080p laptop.
  .max_inner_size(width as f64 * 2.0 / scale, height as f64 * 2.0 / scale)
  .additional_browser_args(crate::WEBVIEW2_BROWSER_ARGS)
  .initialization_script(bridge_script(source))
  .build()
  .map_err(failed)?;
  // The logical size above was a guess at the scale of the screen it lands
  // beside; fix it in physical pixels, which is what NDI is sent at.
  let _ = window.set_size(PhysicalSize::new(width, height));
  let _ = window.set_position(PhysicalPosition::new(x, y));
  Ok(window)
}

/// Mutes or unmutes the whole page, embedded players included. PCM read
/// through Web Audio is taken before the output, so muting does not silence
/// NDI; only app_audio needs the page to be heard.
fn set_muted(window: &WebviewWindow, muted: bool) {
  let result = window.with_webview(move |webview| unsafe {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
    use windows_core_061::Interface;
    let muted = webview
      .controller()
      .CoreWebView2()
      .and_then(|core| core.cast::<ICoreWebView2_8>())
      .and_then(|core| core.SetIsMuted(muted));
    if let Err(error) = muted {
      log::warn!("Could not mute the NDI output window: {error}");
    }
  });
  if let Err(error) = result {
    log::warn!("Could not reach the NDI output window to mute it: {error}");
  }
}

/// `window.cowNdi`, made before any page script runs. Its presence is what
/// keeps the page from sharing or saving the operator's state (see the Pinia
/// plugins), exactly as in the Electron helper.
fn bridge_script(source: NdiSource) -> String {
  let label = serde_json::to_string(source.renderer_label()).expect("renderer label");
  let source = serde_json::to_string(source.key()).expect("source key");
  format!(
    r#"(() => {{
  const internals = () => window.__TAURI_INTERNALS__;
  const invoke = (command, args, options) => internals().invoke(command, args, options);
  window.cowNdi = {{
    inApp: true,
    source: {source},
    onScene(callback) {{
      const handler = internals().transformCallback((event) => callback(event.payload));
      // Its own window only: a listener for `Any` also hears scenes sent to
      // the other outputs' windows, so each would apply every update three times.
      invoke("plugin:event|listen", {{ event: "ndi://scene", target: {{ kind: "WebviewWindow", label: {label} }}, handler }})
        .then(() => invoke("ndi_scene_snapshot"))
        .then((scene) => {{ if (scene) callback(scene); }})
        .catch((error) => console.error("NDI scene listener failed:", error));
    }},
    playback(payload) {{
      invoke("ndi_playback", {{ payload }}).catch(() => {{}});
    }},
    audio(metadata, bytes) {{
      return invoke("ndi_audio", bytes, {{ headers: {{
        "x-cow-channels": String(metadata.channels),
        "x-cow-samples": String(metadata.samples),
        "x-cow-rate": String(metadata.sampleRate),
      }} }});
    }},
    audioError(message) {{
      invoke("ndi_audio_error", {{ message: String(message) }}).catch(() => {{}});
    }},
    embedLive(live) {{
      invoke("ndi_embed_live", {{ live: !!live }}).catch(() => {{}});
    }},
  }};
}})();"#
  )
}
