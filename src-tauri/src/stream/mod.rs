//! Local screen/audio → YouTube streaming, OBS-style: one FFmpeg process
//! captures + encodes on this machine and pushes RTMP straight to the platform,
//! so no server-side transcoding is needed. This module is the *shared*
//! orchestration — process lifecycle, encoder settings, RTMP push, status — and
//! is identical on every OS. The only per-OS piece is native capture *input*.
//!
//! Sources: `"native-window"` captures the live output window itself by its
//! window handle (macOS and Windows, see `window_capture`) plus an audio input —
//! no picker;
//! `"screen"` captures the display (+ audio) natively; `"browser"` takes a
//! recorded feed pushed from the webview (the live window's content captured
//! through the OS picker, see `stream_feed`), the fallback where native window
//! capture isn't available; any other value
//! streams a synthetic test pattern (color bars + tone), kept for quick
//! debugging of the FFmpeg spawn → encode → RTMP → YouTube → stop pipeline.
//!
//! Window and browser feeds run as two FFmpeg processes, the same split the streaming
//! server uses: an *encoder* reads frames or the page's recording on stdin and emits
//! MPEG-TS, and a *pusher* copies that TS to YouTube. Only the pusher talks to
//! the network, so a dropped connection restarts just the pusher while the
//! encoder (and the page's recording) keeps running — TS can be joined mid-way.

use std::io::{BufRead, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::JoinHandle;
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, State};

#[cfg(any(target_os = "macos", target_os = "windows"))]
mod clock;
mod keep_awake;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod mixer;
mod quality;
mod picture_delay;
mod stats;
mod bitrate;
mod uplink;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod window_capture;

pub use quality::StreamQuality;
use quality::{Codec, AUDIO_KBPS};
pub use stats::Counters;

/// YouTube's primary RTMP ingest, used when the operator gives no server. The
/// stream key is appended as the last path segment, e.g.
/// rtmp://a.rtmp.youtube.com/live2/xxxx-xxxx-xxxx-xxxx.
const YOUTUBE_INGEST_BASE: &str = "rtmp://a.rtmp.youtube.com/live2";

/// How many seconds of stream the uplink queue holds before dropping its
/// backlog. Rides out an upload hiccup without piling on delay.
const UPLINK_BUFFER_SECONDS: usize = 6;
/// How often one stream may be restarted at a lower quality.
const MAX_SLOWER_RESTARTS: u32 = 2;

/// Event name the frontend listens on for live status changes.
const STATUS_EVENT: &str = "stream://status";

/// Event sent when a local recording is ready to open.
const RECORDING_EVENT: &str = "stream://recording";
const RECORDING_ERROR_EVENT: &str = "stream://recording-error";

/// YouTube's RTMP ingest host and port, for the pre-flight reachability check.

/// How often the supervisor polls the FFmpeg child for exit / a stop request.
const MONITOR_POLL: Duration = Duration::from_millis(500);

/// Backoff schedule for reconnecting after an unexpected FFmpeg exit (network
/// blip, YouTube hiccup). Exhausting it gives up and reports an error.
const RECONNECT_BACKOFF: [Duration; 4] = [
  Duration::from_secs(2),
  Duration::from_secs(5),
  Duration::from_secs(10),
  Duration::from_secs(15),
];

/// Keep reconnecting for a good while — an outage can last a minute or two, and
/// we want to recover whenever the network returns rather than give up early.
/// After this many consecutive failures (~3 min at the capped backoff) we
/// surface an error so a genuinely broken key/config doesn't retry forever.
const MAX_RECONNECT_ATTEMPTS: usize = 15;

/// How long a process must stay up to be considered healthy — after which the
/// reconnect budget resets, so a blip an hour into a service isn't counted
/// against the same budget as an immediate bad-key crash loop.
const HEALTHY_AFTER: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StreamPhase {
  Idle,
  Live,
  Reconnecting,
  Error,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamStatus {
  pub phase: StreamPhase,
  pub error: Option<String>,
}

impl Default for StreamStatus {
  fn default() -> Self {
    Self { phase: StreamPhase::Idle, error: None }
  }
}

/// A selectable capture input (currently audio). `index` is FFmpeg's
/// avfoundation device index; `name` is what the operator sees.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevice {
  pub index: String,
  pub name: String,
}

/// The operator's saved mixer levels, sent with the start request so the
/// stream opens at the levels they left.
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MixerSettings {
  pub mic_gain: f32,
  pub mic_muted: bool,
  pub app_gain: f32,
  pub app_muted: bool,
  /// Lines the voice up with the picture: above zero the microphone is held
  /// back this long, below zero the picture is.
  pub audio_delay_ms: i32,
}

impl Default for MixerSettings {
  fn default() -> Self {
    Self { mic_gain: 1.0, mic_muted: false, app_gain: 1.0, app_muted: false, audio_delay_ms: 0 }
  }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub use mixer::MixerState;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MixerState {
  pub active: bool,
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl MixerState {
  pub fn inactive() -> Self {
    Self { active: false }
  }
}

/// The running audio mixer (macOS and Windows); elsewhere the stream would
/// take its audio input device directly.
#[cfg(any(target_os = "macos", target_os = "windows"))]
type MixerHandle = Arc<mixer::Mixer>;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
type MixerHandle = ();

#[derive(Clone)]
pub struct StreamBridge {
  inner: Arc<Inner>,
}

struct Inner {
  app: AppHandle,
  /// Serializes start/stop so two operations can't interleave.
  operation: Mutex<()>,
  session: Mutex<Option<Session>>,
  status: Mutex<StreamStatus>,
  /// The pre-flight audio meter's FFmpeg process, while it runs.
  meter: Mutex<Option<Child>>,
}

struct Session {
  /// The current FFmpeg process — `None` between reconnect attempts. Shared with
  /// the supervisor (try_wait) and stop (kill) under one lock.
  child: Arc<Mutex<Option<Child>>>,
  /// Set before we kill the child, so the supervisor knows the exit was intended
  /// (a stop, not a crash) and neither reconnects nor reports an error.
  stopping: Arc<AtomicBool>,
  /// The reconnect supervisor thread.
  supervisor: Option<JoinHandle<()>>,
  /// Window/browser-feed sessions only: the encoder process and its stdin,
  /// which the window capture or `stream_feed` writes into.
  feed: Option<Feed>,
}

struct Feed {
  encoder: Child,
  input: Arc<Mutex<Option<ChildStdin>>>,
  forwarder: Option<JoinHandle<()>>,
  /// Writes the encoder's output to the pusher, so the network never holds up
  /// the encoder (see `uplink`).
  uplink: Option<JoinHandle<()>>,
  /// Stops whatever produces the input (the native window capture).
  stop_source: Option<Box<dyn FnOnce() + Send>>,
  /// Live numbers for the operator, and the thread that reports them.
  counters: Arc<Counters>,
  reporter: Option<JoinHandle<()>>,
  /// Keeps macOS from napping the app (and the Mac from sleeping) while live.
  _awake: Option<keep_awake::KeepAwake>,
  /// Mixes the microphone and the app's own audio into the encoder.
  mixer: Option<MixerHandle>,
  /// The local copy of the stream (MPEG-TS while live, MP4 once it ends) and
  /// the thread that writes it.
  recording: Option<Recording>,
  /// How a window feed was started, so it can carry on with FFmpeg encoding if
  /// the GPU encoder fails (see `fail_session`), or at a lower bitrate if the
  /// encoder can't change it while live (see `restart_slower`).
  restart: Option<WindowRestart>,
}

/// A window feed's start settings.
#[derive(Clone)]
struct WindowRestart {
  /// Encoding on the GPU, so FFmpeg encoding is still there to fall back to.
  hardware: bool,
  /// Restarts so far for a slow upload (see `restart_slower`).
  slower: u32,
  /// The video bitrate the stream was meant to have, before a slow upload.
  full_kbps: u32,
  url: String,
  audio: Option<String>,
  quality: StreamQuality,
  mixer_settings: MixerSettings,
  recording: Option<PathBuf>,
}

impl Feed {
  /// The settings to restart with: what the operator and the upload changed
  /// while live, not what the stream opened with.
  fn restart_now(&self) -> Option<WindowRestart> {
    let mut restart = self.restart.clone()?;
    restart.quality.video_kbps = self.counters.video_kbps.load(Ordering::Relaxed);
    restart.full_kbps = self.counters.full_video_kbps.load(Ordering::Relaxed);
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    if let Some(mixer) = &self.mixer {
      restart.mixer_settings = mixer.settings();
    }
    Some(restart)
  }
}

struct Recording {
  path: PathBuf,
  writer: Option<JoinHandle<()>>,
  incomplete: Arc<AtomicBool>,
}

/// How a (re)spawn of the supervised process is done. Shared so reconnects run
/// exactly the same command as the first attempt.
type Spawner = Arc<dyn Fn() -> std::io::Result<Child> + Send + Sync>;

impl StreamBridge {
  pub fn new(app: AppHandle) -> Self {
    Self {
      inner: Arc::new(Inner {
        app,
        operation: Mutex::new(()),
        session: Mutex::new(None),
        status: Mutex::new(StreamStatus::default()),
        meter: Mutex::new(None),
      }),
    }
  }

  pub fn status(&self) -> StreamStatus {
    self.inner.status.lock().unwrap_or_else(|p| p.into_inner()).clone()
  }

  /// Records a new status and pushes it to the frontend in one place, so the UI
  /// and the stored state never drift apart.
  fn set_status(&self, phase: StreamPhase, error: Option<String>) -> StreamStatus {
    let status = StreamStatus { phase, error };
    *self.inner.status.lock().unwrap_or_else(|p| p.into_inner()) = status.clone();
    let _ = self.inner.app.emit(STATUS_EVENT, status.clone());
    status
  }

  pub fn start_blocking(
    &self,
    stream_key: String,
    server_url: Option<String>,
    source: String,
    audio_device: Option<String>,
    quality: Option<String>,
    mixer_settings: Option<MixerSettings>,
    recording_name: Option<String>,
  ) -> Result<StreamStatus, String> {
    log::info!(
      "stream: start requested (source {source}, quality {}, audio {:?}, recording {})",
      quality.as_deref().unwrap_or("default"),
      audio_device,
      recording_name.is_some()
    );
    let _op = self.inner.operation.lock().unwrap_or_else(|p| p.into_inner());
    // The broadcast takes over the audio input from the pre-flight meter.
    self.stop_audio_meter();

    let key = stream_key.trim();
    // No key but a local copy asked for: record the live window without sending
    // anything online. Same capture, encoder and mixer; the pusher just
    // discards what it is given.
    let record_only = key.is_empty() && source == "native-window" && recording_name.is_some();
    if key.is_empty() && !record_only {
      return Err("A stream key is required.".into());
    }

    let url = if record_only {
      RECORD_ONLY.to_string()
    } else {
      ingest_url(server_url.as_deref(), key)?
    };

    // Only the native window feed can deliver more than the default; the other
    // sources are capped by what they capture.
    let default = quality::DEFAULT;
    if source == "browser" {
      self.start_feed_locked(url, browser_encoder_args(default), default, None)?;
      return Ok(self.set_status(StreamPhase::Live, None));
    }
    if source == "native-window" {
      let quality = StreamQuality::by_id(quality.as_deref());
      return self.start_window_feed_locked(
        url,
        audio_device.as_deref(),
        quality,
        mixer_settings.unwrap_or_default(),
        self.recording_path(recording_name.as_deref())?,
      );
    }

    // Resolve the whole FFmpeg command once (before tearing down any running
    // stream, so a bad source/permission doesn't kill a live one) and reuse it
    // across reconnects, so a network blip re-runs the identical pipeline.
    let mut args = input_args(&source, audio_device.as_deref())?;
    args.extend(encode_args(default, false, true));
    // -rw_timeout makes FFmpeg give up on a stalled network write (~8s) instead
    // of blocking indefinitely, so a dropped connection is detected promptly and
    // the supervisor can reconnect — rather than sitting on a false "live".
    args.extend([
      "-rw_timeout".to_string(),
      "8000000".to_string(),
      "-f".to_string(),
      "flv".to_string(),
      url,
    ]);

    // Idempotent restart: tear down any process still running from before.
    self.stop_locked();

    // Spawn the first process here (not in the supervisor) so a startup failure
    // surfaces as an error to the caller instead of racing the "live" status.
    let spawner: Spawner = Arc::new(move || spawn_ffmpeg(&args));
    let first = spawner()
      .map_err(|e| format!("Could not start FFmpeg ({e}). Is it installed and on PATH?"))?;
    let stopping = Arc::new(AtomicBool::new(false));
    let child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(Some(first)));
    let supervisor = self.spawn_supervisor(spawner, child.clone(), stopping.clone(), None);

    self
      .inner
      .session
      .lock()
      .unwrap_or_else(|p| p.into_inner())
      .replace(Session {
        child,
        stopping,
        supervisor,
        feed: None,
      });

    Ok(self.set_status(StreamPhase::Live, None))
  }

  /// Captures the live window natively and feeds its frames, with the chosen
  /// audio input, through the encoder + pusher pair. Caller holds the
  /// operation lock.
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  fn start_window_feed_locked(
    &self,
    url: String,
    audio: Option<&str>,
    quality: StreamQuality,
    mixer_settings: MixerSettings,
    recording: Option<PathBuf>,
  ) -> Result<StreamStatus, String> {
    // A computer that can't manage 60 fps gets the same picture at 30.
    let quality = window_capture::sustainable(&self.inner.app, quality, window_capture::Ask::Stream);
    // Find the window and audio device before touching a running stream.
    let target = window_capture::locate(&self.inner.app, quality)?;
    let hardware = target.hardware_encoded();
    let (restart_url, restart_audio, restart_recording) =
      (url.clone(), audio.map(str::to_string), recording.clone());
    let use_mixer = !matches!(audio, Some("") | Some("none"));
    let audio = resolve_audio_device(audio)?;

    // The picture and the sound are timed by the same clock.
    let clock = Arc::new(clock::StreamClock::new());
    // The mixer owns the audio: the microphone and the app's own sound go
    // through it, and the encoder reads the mix from a local socket.
    let (mixer, mixer_port) = if use_mixer {
      let mixer = mixer::Mixer::start(self.inner.app.clone(), audio.clone(), mixer_settings, clock.clone())?;
      let port = mixer.port();
      (Some(mixer), Some(port))
    } else {
      (None, None)
    };

    let started = self.start_feed_locked(
      url,
      window_encoder_args(hardware, quality, audio, mixer_port),
      quality,
      recording,
    );
    if let Err(error) = started {
      if let Some(mixer) = &mixer {
        mixer.stop();
      }
      return Err(error);
    }
    if let Some(feed) = self
      .inner
      .session
      .lock()
      .unwrap_or_else(|p| p.into_inner())
      .as_mut()
      .and_then(|s| s.feed.as_mut())
    {
      if let Some(mixer) = &mixer {
        // Before the first frame, so the stream opens in step.
        feed.counters.picture_delay_ms.store(mixer.picture_delay_ms(), Ordering::Relaxed);
      }
      feed.mixer = mixer;
    }

    let (input, stopping, counters) = {
      let session = self.inner.session.lock().unwrap_or_else(|p| p.into_inner());
      let session = session.as_ref().expect("start_feed_locked stores a session");
      let feed = session.feed.as_ref().expect("start_feed_locked stores a feed");
      (feed.input.clone(), session.stopping.clone(), feed.counters.clone())
    };
    let fail: window_capture::FailHandler = {
      let bridge = self.clone();
      Arc::new(move |message| bridge.fail_session(&stopping, message))
    };
    let capture = match window_capture::start(target, quality, input, fail, counters, clock) {
      Ok(capture) => capture,
      Err(error) => {
        self.stop_locked();
        return Err(error);
      }
    };
    if let Some(feed) = self
      .inner
      .session
      .lock()
      .unwrap_or_else(|p| p.into_inner())
      .as_mut()
      .and_then(|s| s.feed.as_mut())
    {
      feed.stop_source = Some(Box::new(move || capture.stop()));
      feed.restart = Some(WindowRestart {
        hardware,
        slower: 0,
        full_kbps: quality.video_kbps,
        url: restart_url,
        audio: restart_audio,
        quality,
        mixer_settings,
        recording: restart_recording,
      });
    }
    Ok(self.set_status(StreamPhase::Live, None))
  }

  #[cfg(not(any(target_os = "macos", target_os = "windows")))]
  fn start_window_feed_locked(
    &self,
    _url: String,
    _audio: Option<&str>,
    _quality: StreamQuality,
    _mixer_settings: MixerSettings,
    _recording: Option<PathBuf>,
  ) -> Result<StreamStatus, String> {
    Err("Native live window capture isn't available on this OS yet.".into())
  }

  /// Starts the encoder + pusher pair; the caller then writes the encoder's
  /// input (window frames or the page's recording). Caller holds the operation
  /// lock.
  fn start_feed_locked(
    &self,
    url: String,
    encoder_args: Vec<String>,
    quality: StreamQuality,
    recording: Option<PathBuf>,
  ) -> Result<(), String> {
    self.stop_locked();
    let record_only = url == RECORD_ONLY;

    // A requested recording must be writable before we report a live session.
    let (recording_tx, recording) = match recording {
      Some(path) => {
        let incomplete = Arc::new(AtomicBool::new(false));
        let app = self.inner.app.clone();
        let (tx, writer) = start_recording_writer(&path, incomplete.clone(), move |message| {
          let _ = app.emit(RECORDING_ERROR_EVENT, message);
        })?;
        (Some(tx), Some(Recording { path, writer: Some(writer), incomplete }))
      }
      None => (None, None),
    };

    let mut encoder = ffmpeg_command()
      .args(encoder_args)
      .stdin(Stdio::piped())
      .stdout(Stdio::piped())
      .stderr(Stdio::piped())
      .spawn()
      .map_err(|e| format!("Could not start FFmpeg ({e}). Is it installed and on PATH?"))?;
    let input = Arc::new(Mutex::new(encoder.stdin.take()));
    let mut encoded = encoder.stdout.take().expect("encoder stdout is piped");
    let counters = Arc::new(Counters::default());
    counters.video_kbps.store(quality.video_kbps, Ordering::Relaxed);
    counters.full_video_kbps.store(quality.video_kbps, Ordering::Relaxed);
    {
      let counters = counters.clone();
      let stderr = encoder.stderr.take().expect("encoder stderr is piped");
      stats::read_levels(stderr, move |db| counters.set_audio_level(db));
    }

    // The pusher's stdin lives in a slot the spawner refills on every
    // (re)connect; the forwarder writes whatever pusher is current.
    let pusher_input: Arc<Mutex<Option<ChildStdin>>> = Arc::new(Mutex::new(None));
    let spawner: Spawner = {
      let pusher_input = pusher_input.clone();
      let args = pusher_args(&url);
      let secrets: Vec<String> = args.iter().filter_map(|a| key_in_url(a)).collect();
      Arc::new(move || {
        let mut child = ffmpeg_command()
          .args(&args)
          .stdin(Stdio::piped())
          .stdout(Stdio::null())
          .stderr(Stdio::piped())
          .spawn()?;
        log::info!("stream: FFmpeg pusher started (pid {})", child.id());
        log_ffmpeg_stderr("pusher", &mut child, secrets.clone());
        *pusher_input.lock().unwrap_or_else(|p| p.into_inner()) = child.stdin.take();
        Ok(child)
      })
    };

    let first = match spawner() {
      Ok(child) => child,
      Err(e) => {
        let _ = encoder.kill();
        let _ = encoder.wait();
        return Err(format!("Could not start FFmpeg ({e})."));
      }
    };
    let stopping = Arc::new(AtomicBool::new(false));
    let child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(Some(first)));

    // The network gets its own thread and a few seconds of buffer, so a slow
    // upload can't back up into the encoder, the audio mixer or the recording.
    let queue = uplink::Uplink::new(
      (quality.total_kbps() as usize * 1000 / 8 * UPLINK_BUFFER_SECONDS).max(1 << 20),
    );
    let uplink_thread = {
      let queue = queue.clone();
      let pusher_input = pusher_input.clone();
      let counters = counters.clone();
      std::thread::Builder::new()
        .name("cow-stream-uplink".into())
        .spawn(move || {
          while let Some(chunk) = queue.pop() {
            let mut slot = pusher_input.lock().unwrap_or_else(|p| p.into_inner());
            // No pusher (reconnecting): what arrives meanwhile is stale, so it
            // is discarded rather than replayed into the next one.
            if let Some(stdin) = slot.as_mut() {
              let writing = std::time::Instant::now();
              if stdin.write_all(&chunk).is_ok() {
                counters.sent_bytes.fetch_add(chunk.len() as u64, Ordering::Relaxed);
                if writing.elapsed() > Duration::from_millis(100) {
                  counters.upload_stalls.fetch_add(1, Ordering::Relaxed);
                }
              } else {
                *slot = None;
              }
            }
          }
        })
        .ok()
    };

    // The local copy is written on its own thread, so a slow disk can never
    // hold up the upload: chunks go through a bounded queue and are dropped
    // (from the copy only) if the disk can't keep up.
    // Encoder → recording and uplink, without ever waiting on either. Encoder
    // EOF while not stopping means the feed itself broke.
    let forwarder = {
      let bridge = self.clone();
      let stopping = stopping.clone();
      let counters = counters.clone();
      let queue = queue.clone();
      let incomplete = recording.as_ref().map(|recording| recording.incomplete.clone());
      std::thread::Builder::new()
        .name("cow-stream-forwarder".into())
        .spawn(move || {
          let mut buffer = vec![0u8; 64 * 1024];
          let mut recording_drops: u64 = 0;
          let mut picture_delay = picture_delay::PictureDelay::default();
          loop {
            let read = match encoded.read(&mut buffer) {
              Ok(0) | Err(_) => break,
              Ok(n) => n,
            };
            let chunk = picture_delay
              .process(&buffer[..read], counters.picture_delay_ms.load(Ordering::Relaxed));
            if let Some(tx) = &recording_tx {
              if tx.try_send(chunk.to_vec()).is_err() {
                if let Some(incomplete) = &incomplete { incomplete.store(true, Ordering::Release); }
                recording_drops += 1;
                if recording_drops == 1 {
                  let _ = bridge.inner.app.emit(RECORDING_ERROR_EVENT, "The recording could not keep up with the stream and may be incomplete.");
                }
                if recording_drops == 1 || recording_drops % 500 == 0 {
                  log::warn!(
                    "stream: the disk can't keep up; {recording_drops} chunks missing from the local copy (the stream is unaffected)"
                  );
                }
              }
            }
            if let Some(drops) = queue.push(chunk) {
              counters.upload_stalls.fetch_add(1, Ordering::Relaxed);
              counters.upload_drops.fetch_add(1, Ordering::Relaxed);
              counters.keyframe_wanted.store(true, Ordering::Release);
              log::warn!(
                "stream: the upload fell {UPLINK_BUFFER_SECONDS}s behind; dropped the backlog and resumed live ({drops} so far). The recording is unaffected."
              );
            }
          }
          queue.close();
          bridge.fail_session(
            &stopping,
            "The live window feed stopped. Go live again to restart the stream.".into(),
          );
        })
        .ok()
    };

    let supervisor =
      self.spawn_supervisor(spawner, child.clone(), stopping.clone(), Some(counters.clone()));
    // A recording alone has no upload to keep up with.
    let upload = (!record_only).then(|| {
      let bridge = self.clone();
      let stopping = stopping.clone();
      stats::UploadWatch {
        control: bitrate::BitrateControl::new(quality.video_kbps),
        queue: queue.clone(),
        restart: Box::new(move |kbps| bridge.restart_slower(&stopping, kbps)),
      }
    });
    let reporter = stats::spawn_reporter(
      self.inner.app.clone(),
      counters.clone(),
      stopping.clone(),
      quality.fps,
      upload,
    );
    self
      .inner
      .session
      .lock()
      .unwrap_or_else(|p| p.into_inner())
      .replace(Session {
        child,
        stopping,
        supervisor,
        feed: Some(Feed {
          encoder,
          input,
          forwarder,
          uplink: uplink_thread,
          stop_source: None,
          counters,
          reporter,
          _awake: keep_awake::KeepAwake::begin("Streaming the live output online"),
          mixer: None,
          recording,
          restart: None,
        }),
      });
    Ok(())
  }

  /// Writes one chunk of the page's recording into the encoder. Chunks must
  /// arrive in order; the frontend serializes its calls.
  pub fn feed_blocking(&self, bytes: &[u8]) -> Result<(), String> {
    let input = {
      let session = self.inner.session.lock().unwrap_or_else(|p| p.into_inner());
      match session.as_ref().and_then(|s| s.feed.as_ref()) {
        Some(feed) => feed.input.clone(),
        None => return Err("No live window stream is running.".into()),
      }
    };
    let mut slot = input.lock().unwrap_or_else(|p| p.into_inner());
    let stdin = slot.as_mut().ok_or("The stream encoder has stopped.")?;
    stdin
      .write_all(bytes)
      .map_err(|e| format!("The stream encoder stopped accepting video ({e})."))
  }

  pub fn stop_blocking(&self) -> StreamStatus {
    log::info!("stream: stop requested");
    let _op = self.inner.operation.lock().unwrap_or_else(|p| p.into_inner());
    self.stop_locked();
    self.set_status(StreamPhase::Idle, None)
  }

  /// Supervises FFmpeg for the life of a session: (re)spawns it, waits for it to
  /// exit, and — unless the exit was a user stop — reconnects with backoff, so a
  /// network blip mid-service doesn't end the broadcast. The retry budget resets
  /// once a process has stayed up past HEALTHY_AFTER.
  fn spawn_supervisor(
    &self,
    spawner: Spawner,
    child: Arc<Mutex<Option<Child>>>,
    stopping: Arc<AtomicBool>,
    counters: Option<Arc<Counters>>,
  ) -> Option<JoinHandle<()>> {
    let bridge = self.clone();
    std::thread::Builder::new()
      .name("cow-stream-supervisor".into())
      .spawn(move || {
        let mut attempt = 0usize;
        loop {
          let started = std::time::Instant::now();
          // The first process is already running (spawned in start_blocking);
          // only (re)spawn when the slot is empty, i.e. on a reconnect.
          {
            let mut slot = child.lock().unwrap_or_else(|p| p.into_inner());
            if slot.is_none() {
              match spawner() {
                Ok(process) => *slot = Some(process),
                Err(e) => {
                  drop(slot);
                  bridge.fail_session(&stopping, format!("Could not restart FFmpeg ({e})."));
                  return;
                }
              }
              drop(slot);
              if let Some(counters) = &counters {
                counters.reconnects.fetch_add(1, Ordering::Relaxed);
                counters.keyframe_wanted.store(true, Ordering::Release);
              }
              bridge.set_status(StreamPhase::Live, None);
            }
          }

          // Wait for this process to exit, polling so a stop can interrupt.
          loop {
            let mut slot = child.lock().unwrap_or_else(|p| p.into_inner());
            if stopping.load(Ordering::Acquire) {
              // A stop may have raced ahead of us storing the child; make sure
              // our process is killed either way.
              if let Some(process) = slot.as_mut() {
                let _ = process.kill();
                let _ = process.wait();
              }
              *slot = None;
              return;
            }
            match slot.as_mut().map(|p| p.try_wait()) {
              Some(Ok(None)) => {} // still running
              exited => {
                if let Some(Ok(Some(status))) = &exited {
                  log::warn!(
                    "stream: FFmpeg exited ({status}) after {}s",
                    started.elapsed().as_secs()
                  );
                }
                *slot = None;
                break;
              }
            }
            drop(slot);
            std::thread::sleep(MONITOR_POLL);
          }

          // Unexpected exit → reconnect with backoff, unless the budget is spent.
          if started.elapsed() > HEALTHY_AFTER {
            attempt = 0;
          }
          if attempt >= MAX_RECONNECT_ATTEMPTS {
            bridge.fail_session(
              &stopping,
              "Streaming stopped and couldn't reconnect. Check your network and stream key, then try again.".into(),
            );
            return;
          }
          // Cap the backoff at the last (longest) delay and keep retrying.
          let delay = RECONNECT_BACKOFF[attempt.min(RECONNECT_BACKOFF.len() - 1)];
          attempt += 1;
          bridge.set_status(
            StreamPhase::Reconnecting,
            Some(format!("Connection lost — reconnecting (attempt {attempt})…")),
          );

          // Interruptible backoff sleep.
          let mut waited = Duration::ZERO;
          while waited < delay {
            if stopping.load(Ordering::Acquire) {
              return;
            }
            std::thread::sleep(MONITOR_POLL);
            waited += MONITOR_POLL;
          }
        }
      })
      .ok()
  }

  /// A worker reports terminal failure without joining itself. Match the
  /// session after taking the operation lock so a late failure cannot stop a retry.
  fn fail_session(&self, stopping: &Arc<AtomicBool>, message: String) {
    if stopping.swap(true, Ordering::AcqRel) {
      return;
    }
    log::warn!("stream: ending the session: {message}");
    let bridge = self.clone();
    let stopping = stopping.clone();
    std::thread::spawn(move || {
      let _op = bridge.inner.operation.lock().unwrap_or_else(|p| p.into_inner());
      let is_current = bridge
        .inner
        .session
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .as_ref()
        .is_some_and(|session| Arc::ptr_eq(&session.stopping, &stopping));
      if !is_current {
        return;
      }
      // The GPU encoder broke mid-stream (a driver fault, a GPU reset): carry
      // on with FFmpeg encoding rather than end the service's stream. Only
      // once: the new session doesn't encode on the GPU.
      let restart = bridge
        .inner
        .session
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .as_ref()
        .and_then(|session| session.feed.as_ref())
        .and_then(|feed| feed.restart_now())
        .filter(|restart| restart.hardware && window_capture::hardware_encoder_disabled());
      bridge.stop_locked();
      let mut message = message;
      if let Some(restart) = restart {
        log::warn!("stream: the GPU encoder failed; continuing with FFmpeg encoding");
        bridge.set_status(StreamPhase::Reconnecting, None);
        let recording = restart.recording.as_deref().map(continued_recording);
        let (slower, full_kbps) = (restart.slower, restart.full_kbps);
        match bridge.start_window_feed_locked(
          restart.url,
          restart.audio.as_deref(),
          // The encoder that managed 60 fps just failed, and measuring another
          // now would only keep the stream down longer.
          if restart.quality.fps > 30 { restart.quality.at_30_fps() } else { restart.quality },
          restart.mixer_settings,
          recording,
        ) {
          Ok(_) => return bridge.carry_over(slower, full_kbps),
          Err(error) => message = format!("{message} Switching to the standard encoder failed too ({error})."),
        }
      }
      bridge.set_status(StreamPhase::Error, Some(message));
    });
  }

  /// Tells a restarted stream what it was turned down from and how often, so
  /// the operator still sees it and the restarts stay limited.
  fn carry_over(&self, slower: u32, full_kbps: u32) {
    let mut session = self.inner.session.lock().unwrap_or_else(|p| p.into_inner());
    let Some(feed) = session.as_mut().and_then(|s| s.feed.as_mut()) else { return };
    feed.counters.full_video_kbps.store(full_kbps, Ordering::Relaxed);
    if let Some(restart) = &mut feed.restart {
      restart.slower = slower;
    }
  }

  /// Carries on at a lower bitrate when the upload can't keep up and the
  /// encoder can't change its bitrate while running. Viewers see one short gap
  /// instead of losing six seconds over and over.
  fn restart_slower(&self, stopping: &Arc<AtomicBool>, video_kbps: u32) {
    let bridge = self.clone();
    let stopping = stopping.clone();
    // On its own thread: stopping the session joins the thread that asks.
    std::thread::spawn(move || {
      let _op = bridge.inner.operation.lock().unwrap_or_else(|p| p.into_inner());
      let restart = {
        let session = bridge.inner.session.lock().unwrap_or_else(|p| p.into_inner());
        let Some(session) = session.as_ref().filter(|s| Arc::ptr_eq(&s.stopping, &stopping)) else { return };
        // The page's own recording has no restart; it keeps its bitrate.
        let Some(feed) = &session.feed else { return };
        // Each restart is a gap for viewers. If two didn't help, more won't.
        let Some(restart) = feed.restart_now().filter(|r| r.slower < MAX_SLOWER_RESTARTS) else { return };
        if stopping.swap(true, Ordering::AcqRel) {
          return; // Already ending for another reason.
        }
        restart
      };
      log::warn!("stream: restarting at a lower quality; the upload has room for {video_kbps} kbps of video");
      bridge.stop_locked();
      bridge.set_status(StreamPhase::Reconnecting, None);
      let quality = restart.quality.fitted_to(video_kbps);
      let start = || {
        bridge.start_window_feed_locked(
          restart.url.clone(),
          restart.audio.as_deref(),
          quality,
          restart.mixer_settings,
          restart.recording.as_deref().map(continued_recording),
        )
      };
      // The microphone or the window may not be free again yet, and giving up
      // would end a stream that was still running.
      let started = start().or_else(|error| {
        log::warn!("stream: could not restart yet ({error}); trying once more");
        std::thread::sleep(std::time::Duration::from_secs(1));
        start()
      });
      match started {
        Ok(_) => bridge.carry_over(restart.slower + 1, restart.full_kbps),
        Err(error) => {
          let message = format!("The internet was too slow, and the stream couldn't restart at a lower quality ({error}).");
          bridge.set_status(StreamPhase::Error, Some(message));
        }
      }
    });
  }

  /// Kills the FFmpeg process and joins the supervisor. Caller must hold the
  /// operation lock (both start and stop go through here).
  fn stop_locked(&self) {
    let session = self
      .inner
      .session
      .lock()
      .unwrap_or_else(|p| p.into_inner())
      .take();
    let Some(mut session) = session else {
      return;
    };
    session.stopping.store(true, Ordering::Release);
    {
      let mut slot = session.child.lock().unwrap_or_else(|p| p.into_inner());
      if let Some(process) = slot.as_mut() {
        let _ = process.kill();
        let _ = process.wait();
      }
      *slot = None;
    }
    if let Some(supervisor) = session.supervisor.take() {
      let _ = supervisor.join();
    }
    if let Some(mut feed) = session.feed.take() {
      // Kill the encoder first: that fails any write blocked on its stdin, so
      // the capture can stop. Its stdout then hits EOF and the forwarder exits.
      let _ = feed.encoder.kill();
      let _ = feed.encoder.wait();
      if let Some(stop_source) = feed.stop_source.take() {
        stop_source();
      }
      feed.input.lock().unwrap_or_else(|p| p.into_inner()).take();
      if let Some(forwarder) = feed.forwarder.take() {
        let _ = forwarder.join();
      }
      if let Some(uplink) = feed.uplink.take() {
        let _ = uplink.join();
      }
      if let Some(reporter) = feed.reporter.take() {
        let _ = reporter.join();
      }
      if let Some(recording) = feed.recording.take() {
        finish_recording(&self.inner.app, recording);
      }
      // The encoder is gone, so the mixer's socket is closed; stop its threads
      // and the app audio capture.
      #[cfg(any(target_os = "macos", target_os = "windows"))]
      if let Some(mixer) = feed.mixer.take() {
        mixer.stop();
      }
    }
  }

  fn set_audio_delay(&self, delay_ms: i32) {
    let session = self.inner.session.lock().unwrap_or_else(|p| p.into_inner());
    let Some(feed) = session.as_ref().and_then(|s| s.feed.as_ref()) else { return };
    let Some(mixer) = &feed.mixer else { return };
    mixer.set_delay(delay_ms);
    feed.counters.picture_delay_ms.store(mixer.picture_delay_ms(), Ordering::Relaxed);
  }

  fn mixer(&self) -> Option<MixerHandle> {
    self
      .inner
      .session
      .lock()
      .unwrap_or_else(|p| p.into_inner())
      .as_ref()
      .and_then(|s| s.feed.as_ref())
      .and_then(|f| f.mixer.clone())
  }

  /// Starts the pre-flight audio meter on the chosen input: FFmpeg measures
  /// its loudness ~10 times a second and each reading is emitted on
  /// `stream://audio-level`. Returns false when no audio input is selected.
  pub fn start_audio_meter(&self, audio: Option<&str>) -> Result<bool, String> {
    self.stop_audio_meter();
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
      let Some(device) = resolve_audio_device(audio)? else {
        return Ok(false);
      };
      let mut args = ["-hide_banner", "-loglevel", "error"].map(String::from).to_vec();
      args.extend(audio_input_args(&device));
      args.extend(["-af".to_string(), stats::LEVEL_FILTERS.to_string()]);
      // Stop by itself after 10 minutes, so a meter can't outlive an app that
      // was killed without closing its window (it would hold the input).
      args.extend(["-t", "600", "-f", "null", "-"].map(String::from));
      let mut child = ffmpeg_command()
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start the audio meter ({e})."))?;
      let app = self.inner.app.clone();
      let stderr = child.stderr.take().expect("meter stderr is piped");
      stats::read_levels(stderr, move |db| stats::emit_level(&app, db));
      *self.inner.meter.lock().unwrap_or_else(|p| p.into_inner()) = Some(child);
      Ok(true)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
      let _ = audio;
      Ok(false)
    }
  }

  pub fn stop_audio_meter(&self) {
    if let Some(mut child) = self.inner.meter.lock().unwrap_or_else(|p| p.into_inner()).take() {
      let _ = child.kill();
      let _ = child.wait();
    }
  }
}

/// Where the stream goes: YouTube's ingest with the key.
///
/// The full ingest address: the operator's RTMP(S) server, or YouTube's when
/// none is given, with the stream key as the last path segment.
///
/// Debug builds only: `COW_STREAM_INGEST` replaces the whole URL (key and all),
/// so a developer can point the real pipeline at a local RTMP receiver and
/// inspect exactly what the platform would get. Release builds never read it.
fn ingest_url(server: Option<&str>, key: &str) -> Result<String, String> {
  #[cfg(debug_assertions)]
  if let Some(url) = std::env::var("COW_STREAM_INGEST").ok().filter(|url| !url.trim().is_empty()) {
    log::warn!("stream: COW_STREAM_INGEST is set; streaming to {url} instead of the chosen server");
    return Ok(url);
  }
  let base = ingest_base(server)?;
  Ok(format!("{}/{}", base.trim_end_matches('/'), key.trim_start_matches('/')))
}

/// The server part of the ingest address, checked: blank means YouTube, and
/// anything else must be an rtmp:// or rtmps:// URL with a host.
fn ingest_base(server: Option<&str>) -> Result<String, String> {
  let server = server.map(str::trim).unwrap_or_default();
  if server.is_empty() {
    return Ok(YOUTUBE_INGEST_BASE.to_string());
  }
  ingest_host(server)?;
  // A lower-case scheme, so the key is still found and hidden in the logs.
  let (scheme, rest) = server.split_once("://").unwrap_or(("", server));
  Ok(format!("{}://{rest}", scheme.to_ascii_lowercase()))
}

/// "host:port" for an rtmp(s):// server URL, for the reachability check. RTMP
/// defaults to port 1935 and RTMPS to 443, as FFmpeg does.
fn ingest_host(server: &str) -> Result<String, String> {
  let invalid = || "The server URL must start with rtmp:// or rtmps://.".to_string();
  let lower = server.to_ascii_lowercase();
  let (rest, port) = if lower.starts_with("rtmps://") {
    (&server["rtmps://".len()..], 443)
  } else if lower.starts_with("rtmp://") {
    (&server["rtmp://".len()..], 1935)
  } else {
    return Err(invalid());
  };
  let authority = rest.split('/').next().unwrap_or_default();
  if authority.is_empty() || authority.contains(char::is_whitespace) {
    return Err("The server URL is missing its address.".to_string());
  }
  if authority.contains(':') {
    Ok(authority.to_string())
  } else {
    Ok(format!("{authority}:{port}"))
  }
}

/// Locates the FFmpeg binary. The app bundles an LGPL FFmpeg as a sidecar
/// (`bundle.externalBin`, fetched by scripts/fetch-ffmpeg.mjs), which Tauri
/// places next to the app's executable — in dev builds too. If it's missing
/// (e.g. a plain `cargo run`), fall back to a system install.
fn ffmpeg_path() -> String {
  let sidecar = if cfg!(target_os = "windows") { "ffmpeg.exe" } else { "ffmpeg" };
  if let Some(bundled) = std::env::current_exe()
    .ok()
    .and_then(|exe| exe.parent().map(|dir| dir.join(sidecar)))
    .filter(|path| path.is_file())
  {
    return bundled.to_string_lossy().into_owned();
  }
  #[cfg(not(target_os = "windows"))]
  let candidates = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"];
  #[cfg(target_os = "windows")]
  let candidates = [r"C:\ffmpeg\bin\ffmpeg.exe", r"C:\Program Files\ffmpeg\bin\ffmpeg.exe"];
  for candidate in candidates {
    if std::path::Path::new(candidate).exists() {
      return candidate.to_string();
    }
  }
  "ffmpeg".to_string()
}

/// An FFmpeg command. On Windows it runs without flashing a console window.
fn ffmpeg_command() -> Command {
  #[allow(unused_mut)]
  let mut command = Command::new(ffmpeg_path());
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
  }
  command
}

/// Spawns FFmpeg with output silenced except stderr, which goes to the app log
/// (`-loglevel warning` keeps the key-bearing URL banner out of it).
fn spawn_ffmpeg(args: &[String]) -> std::io::Result<Child> {
  let mut child = ffmpeg_command()
    .args(args)
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::piped())
    .spawn()?;
  log_ffmpeg_stderr("stream", &mut child, args.iter().filter_map(|a| key_in_url(a)).collect());
  Ok(child)
}

/// The stream key at the end of an RTMP(S) URL, if `text` is one.
fn key_in_url(text: &str) -> Option<String> {
  if !(text.starts_with("rtmp://") || text.starts_with("rtmps://")) {
    return None;
  }
  let key = text.rsplit('/').next()?;
  (!key.is_empty() && key.len() >= 8).then(|| key.to_string())
}

/// Copies FFmpeg's warnings and errors into the app log, so a refused key or a
/// dropped connection shows up there instead of vanishing with the process.
/// The stream key is replaced before anything is written, and a noisy process
/// is cut off after MAX_FFMPEG_LOG_LINES so it can't flood the log.
fn log_ffmpeg_stderr(label: &'static str, child: &mut Child, secrets: Vec<String>) {
  const MAX_FFMPEG_LOG_LINES: usize = 200;
  let Some(stderr) = child.stderr.take() else { return };
  let _ = std::thread::Builder::new()
    .name("cow-ffmpeg-log".into())
    .spawn(move || {
      let mut logged = 0usize;
      for line in std::io::BufReader::new(stderr).split(b'\n').map_while(Result::ok) {
        let mut text = String::from_utf8_lossy(&line).trim().to_string();
        if text.is_empty() {
          continue;
        }
        for secret in &secrets {
          text = text.replace(secret.as_str(), "<key>");
        }
        if logged == MAX_FFMPEG_LOG_LINES {
          log::warn!("ffmpeg {label}: more output suppressed");
        }
        if logged <= MAX_FFMPEG_LOG_LINES {
          log::warn!("ffmpeg {label}: {text}");
        }
        logged += 1;
      }
    });
}

/// Builds the FFmpeg *input* arguments for the chosen source. This is where the
/// only real per-OS difference lives (screen capture); everything downstream
/// (encode, mux, RTMP push) is shared. `"screen"` captures the display; anything
/// else falls back to the synthetic test pattern (kept for quick debugging).
fn input_args(source: &str, audio: Option<&str>) -> Result<Vec<String>, String> {
  let mut args = ["-hide_banner", "-loglevel", "warning"].map(String::from).to_vec();
  match source {
    "screen" => args.extend(screen_input_args(audio)?),
    _ => args.extend(test_pattern_input_args()),
  }
  Ok(args)
}

/// Synthetic test pattern + tone. `-re` paces each synthetic source at real time
/// (a real capture is already real-time, so this is test-only).
fn test_pattern_input_args() -> Vec<String> {
  [
    "-re", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
    "-re", "-f", "lavfi", "-i", "sine=frequency=500:sample_rate=44100",
  ]
  .map(String::from)
  .to_vec()
}

/// macOS screen + audio capture via FFmpeg's avfoundation input. Device indices
/// are machine-specific, so we enumerate them and select the screen plus the
/// chosen audio input: `Some("none")`/`Some("")` → no audio; `Some(index)` → that
/// device; `None` → the first available input (default).
#[cfg(target_os = "macos")]
fn screen_input_args(audio: Option<&str>) -> Result<Vec<String>, String> {
  let (screen, audio_devices) = avfoundation_devices()?;
  let screen = screen.ok_or_else(|| {
    "No screen-capture device was found. Grant this app Screen Recording access in \
     System Settings → Privacy & Security → Screen Recording, then try again."
      .to_string()
  })?;
  let audio_index = pick_audio(audio, &audio_devices);
  // avfoundation device spec is "video:audio"; drop the ":audio" half for
  // video-only.
  let device = match audio_index {
    Some(a) => format!("{screen}:{a}"),
    None => screen,
  };
  let mut args = ["-f", "avfoundation", "-capture_cursor", "1", "-framerate", "30"]
    .map(String::from)
    .to_vec();
  args.push("-i".to_string());
  args.push(device);
  Ok(args)
}

/// The operator's audio choice as a device id (avfoundation index on macOS,
/// DirectShow name on Windows): `Some("none")`/`Some("")` → no audio;
/// `Some(id)` → that device; `None` → the first real-looking input, or the
/// first device at all if every one of them looks virtual.
///
/// "First available" alone used to be a safe default, but this app's own NDI
/// settings tell churches to install NDI Tools, which installs a virtual
/// "NDI Audio" input device — and on a machine with it, avfoundation lists it
/// *before* the built-in microphone (confirmed here: `[0] NDI Audio`,
/// `[1] MacBook Pro Microphone`). That device carries no sound unless
/// something else is explicitly routed into it, so defaulting to it silently
/// drops the stream's audio with no error: FFmpeg opens it fine, just never
/// gets a sample. Skip it when picking a default; the operator can still
/// choose it explicitly from the dropdown.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
fn pick_audio(audio: Option<&str>, devices: &[AudioDevice]) -> Option<String> {
  match audio {
    Some("none") | Some("") => None,
    Some(index) => Some(index.to_string()),
    None => devices
      .iter()
      .find(|device| !is_virtual_ndi_audio_device(&device.name))
      .or_else(|| devices.first())
      .map(|device| device.index.clone()),
  }
}

/// Whether `name` is the virtual audio device the NDI runtime installs (same
/// name on macOS and Windows), never a real microphone or mixer.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
fn is_virtual_ndi_audio_device(name: &str) -> bool {
  name.to_ascii_lowercase().contains("ndi audio")
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn resolve_audio_device(audio: Option<&str>) -> Result<Option<String>, String> {
  if matches!(audio, Some("none") | Some("")) {
    return Ok(None);
  }
  Ok(pick_audio(audio, &list_audio_devices()?))
}

/// The audio inputs the operator can choose from.
fn list_audio_devices() -> Result<Vec<AudioDevice>, String> {
  #[cfg(target_os = "macos")]
  {
    avfoundation_devices().map(|(_screen, audio)| audio)
  }
  #[cfg(target_os = "windows")]
  {
    dshow_audio_devices()
  }
  #[cfg(not(any(target_os = "macos", target_os = "windows")))]
  {
    Ok(Vec::new())
  }
}

/// FFmpeg input arguments for one audio device.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn audio_input_args(device: &str) -> Vec<String> {
  #[cfg(target_os = "macos")]
  let input = ["-f".to_string(), "avfoundation".to_string(), "-i".to_string(), format!(":{device}")];
  // DirectShow hands audio over in half-second blocks unless told otherwise.
  // FFmpeg then stamps each block on arrival, half a second late, and the
  // muxer stops reading video while it waits for the next one, which backs
  // the video pipe up twice a second. 50 ms blocks fix both.
  #[cfg(target_os = "windows")]
  let input = ["-audio_buffer_size", "50", "-f", "dshow", "-i"]
    .map(String::from)
    .into_iter()
    .chain([format!("audio={device}")])
    .collect::<Vec<_>>();
  let mut args = ["-use_wallclock_as_timestamps", "1", "-thread_queue_size", "1024"]
    .map(String::from)
    .to_vec();
  args.extend(input);
  args
}

/// Enumerates DirectShow audio inputs. FFmpeg prints them to stderr, one per
/// line as `"Device name" (audio)`; the name doubles as the device id.
#[cfg(target_os = "windows")]
fn dshow_audio_devices() -> Result<Vec<AudioDevice>, String> {
  let output = ffmpeg_command()
    .args(["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"])
    .output()
    .map_err(|e| format!("Could not list audio devices via FFmpeg ({e})."))?;
  Ok(parse_dshow_audio(&String::from_utf8_lossy(&output.stderr)))
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn parse_dshow_audio(text: &str) -> Vec<AudioDevice> {
  text
    .lines()
    .filter(|line| line.trim_end().ends_with("(audio)"))
    .filter_map(|line| {
      let start = line.find('"')? + 1;
      let end = start + line[start..].find('"')?;
      let name = line[start..end].to_string();
      Some(AudioDevice { index: name.clone(), name })
    })
    .collect()
}

#[cfg(not(target_os = "macos"))]
fn screen_input_args(_audio: Option<&str>) -> Result<Vec<String>, String> {
  Err("Screen capture isn't wired up for this OS yet (that's milestone M3).".into())
}

/// Enumerates avfoundation devices: the screen-capture video index (if present)
/// and every audio input. FFmpeg prints these to stderr and exits non-zero by
/// design, so we ignore the status and parse the output.
#[cfg(target_os = "macos")]
fn avfoundation_devices() -> Result<(Option<String>, Vec<AudioDevice>), String> {
  let output = ffmpeg_command()
    .args(["-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""])
    .output()
    .map_err(|e| format!("Could not list capture devices via FFmpeg ({e})."))?;
  let text = String::from_utf8_lossy(&output.stderr);

  let mut screen: Option<String> = None;
  let mut audio: Vec<AudioDevice> = Vec::new();
  let mut in_audio_section = false;
  for line in text.lines() {
    if line.contains("AVFoundation video devices") {
      in_audio_section = false;
      continue;
    }
    if line.contains("AVFoundation audio devices") {
      in_audio_section = true;
      continue;
    }
    let Some((index, name)) = parse_device_line(line) else {
      continue;
    };
    if in_audio_section {
      audio.push(AudioDevice { index, name });
    } else if screen.is_none() && name.contains("Capture screen") {
      screen = Some(index);
    }
  }
  Ok((screen, audio))
}

/// Parses an avfoundation listing line such as
/// `[AVFoundation indev @ 0x..] [1] Capture screen 0` into (index, name): the
/// bracketed number after the `@ 0x..` prefix, and the text following it.
#[cfg(target_os = "macos")]
fn parse_device_line(line: &str) -> Option<(String, String)> {
  let (_, after_prefix) = line.split_once("] [")?; // "1] Capture screen 0"
  let (index, name) = after_prefix.split_once("] ")?; // "1", "Capture screen 0"
  let index = index.trim();
  if index.is_empty() || !index.chars().all(|c| c.is_ascii_digit()) {
    return None;
  }
  Some((index.to_string(), name.trim().to_string()))
}

/// Shared encode + mux settings for the YouTube RTMP output, on the machine's
/// hardware encoder. `rescale` scales to the tier's height (`-2` keeps the width
/// even and the aspect intact); `constant_fps` re-times irregular input (the
/// browser feed) to the tier's steady frame rate.
fn encode_args(quality: StreamQuality, constant_fps: bool, rescale: bool) -> Vec<String> {
  // The native window feed already arrives at the tier's size, so scaling it
  // again would only cost time; the browser feed's size is whatever the page
  // recorded.
  let mut filters = Vec::new();
  if constant_fps {
    filters.push(format!("fps={}", quality.fps));
  }
  if rescale {
    filters.push(format!("scale=-2:{}", quality.height));
  }
  let mut args = Vec::new();
  if !filters.is_empty() {
    args.extend(["-vf".to_string(), filters.join(",")]);
  }
  args.extend(video_encoder_args(quality.codec).iter().cloned());
  args.extend([
    "-b:v".to_string(),
    format!("{}k", quality.video_kbps),
    "-maxrate".to_string(),
    format!("{}k", quality.video_kbps),
    "-bufsize".to_string(),
    format!("{}k", quality.video_kbps * 2),
    // A keyframe every 2 seconds, as YouTube asks.
    "-g".to_string(),
    quality.keyframe_interval().to_string(),
  ]);
  args.extend(audio_encode_args());
  args
}

/// AAC audio at YouTube's recommended rate, shared by every encoder path.
fn audio_encode_args() -> Vec<String> {
  ["-c:a".to_string(), "aac".to_string(), "-b:a".to_string(), format!("{AUDIO_KBPS}k")]
    .into_iter()
    .chain(["-ar".to_string(), "44100".to_string()])
    .collect()
}

/// Hardware encoders in order of preference, per codec, with their settings.
/// The bundled FFmpeg is an LGPL build without libx264, so on Windows the first
/// one that works on this machine wins: the GPU's own encoder (NVIDIA, Intel,
/// AMD), then Windows' Media Foundation encoder. Every candidate takes NV12,
/// which is what the capture produces, so no colour conversion happens between
/// the GPU's video processor and the encoder. libx264 stays last for H.264 only,
/// for a system FFmpeg that happens to include it. macOS always has VideoToolbox.
#[cfg(not(target_os = "macos"))]
const H264_ENCODERS: &[&[&str]] = &[
  &["-c:v", "h264_nvenc", "-preset", "p4", "-tune", "ll", "-rc", "cbr", "-pix_fmt", "nv12"],
  &["-c:v", "h264_qsv", "-preset", "veryfast", "-pix_fmt", "nv12"],
  &["-c:v", "h264_amf", "-usage", "lowlatency", "-rc", "cbr", "-pix_fmt", "nv12"],
  &["-c:v", "h264_mf", "-rate_control", "cbr", "-scenario", "live_streaming", "-pix_fmt", "nv12"],
  &["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-pix_fmt", "yuv420p"],
];

/// HEVC for the 4K tier: about a third less bitrate than H.264 for the same
/// picture, and the only way most hardware encoders reach 4K60. There is no
/// software fallback; 4K60 in software isn't realistic.
#[cfg(not(target_os = "macos"))]
const HEVC_ENCODERS: &[&[&str]] = &[
  &["-c:v", "hevc_nvenc", "-preset", "p4", "-tune", "ll", "-rc", "cbr", "-pix_fmt", "nv12"],
  &["-c:v", "hevc_qsv", "-preset", "veryfast", "-pix_fmt", "nv12"],
  &["-c:v", "hevc_amf", "-usage", "lowlatency", "-rc", "cbr", "-pix_fmt", "nv12"],
  &["-c:v", "hevc_mf", "-rate_control", "cbr", "-scenario", "live_streaming", "-pix_fmt", "nv12"],
];

/// The video encoder arguments for this machine and codec, chosen once per run.
/// Empty when the machine has no working encoder for the codec (HEVC only).
fn video_encoder_args(codec: Codec) -> &'static [String] {
  static H264: OnceLock<Vec<String>> = OnceLock::new();
  static HEVC: OnceLock<Vec<String>> = OnceLock::new();
  let cell = match codec {
    Codec::H264 => &H264,
    Codec::Hevc => &HEVC,
  };
  cell.get_or_init(|| {
    #[cfg(target_os = "macos")]
    {
      let name = if codec == Codec::Hevc { "hevc_videotoolbox" } else { "h264_videotoolbox" };
      ["-c:v", name, "-pix_fmt", "yuv420p"].map(String::from).to_vec()
    }
    #[cfg(not(target_os = "macos"))]
    {
      let candidates = if codec == Codec::Hevc { HEVC_ENCODERS } else { H264_ENCODERS };
      let chosen = candidates.iter().find(|candidate| encoder_works(candidate)).or_else(|| {
        // H.264 always has a last resort (Media Foundation exists on every
        // Windows 10+ PC); HEVC without an encoder is reported as unavailable.
        (codec == Codec::H264).then(|| &H264_ENCODERS[H264_ENCODERS.len() - 2])
      });
      match chosen {
        Some(chosen) => {
          log::info!("stream {codec:?} encoder: {}", chosen[1]);
          chosen.iter().map(|arg| arg.to_string()).collect()
        }
        None => {
          log::warn!("stream: no working {codec:?} encoder on this computer");
          Vec::new()
        }
      }
    }
  })
}

/// Encodes a few blank frames to see whether an encoder is usable here (the
/// GPU encoders exist in every build but need the matching hardware).
#[cfg(not(target_os = "macos"))]
fn encoder_works(args: &[&str]) -> bool {
  ffmpeg_command()
    .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=640x360:r=30"])
    .args(["-frames:v", "10"])
    .args(args)
    .args(["-f", "null", "-"])
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .status()
    .is_ok_and(|status| status.success())
}

/// Whether FFmpeg's encoder is fast enough for `quality` here: the time for 70
/// blank frames less the time for 10, so starting up isn't counted. `None` once
/// `cancel` is set.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn ffmpeg_keeps_up(width: u32, height: u32, quality: StreamQuality, cancel: &AtomicBool) -> Option<bool> {
  // A computer that needs longer is far too slow, and the operator is waiting.
  const LIMIT: Duration = Duration::from_secs(4);
  enum Run {
    Took(Duration),
    TooSlow,
    Failed,
    Cancelled,
  }
  let time = |frames: u32| {
    let started = std::time::Instant::now();
    let source = format!("color=black:s={width}x{height}:r={},format=nv12", quality.fps);
    let child = ffmpeg_command()
      .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", source.as_str()])
      .args(["-frames:v", &frames.to_string()])
      .args(video_encoder_args(quality.codec))
      .args(["-b:v", &format!("{}k", quality.video_kbps), "-f", "null", "-"])
      .stdin(Stdio::null())
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .spawn();
    let Ok(mut child) = child else { return Run::Failed };
    loop {
      match child.try_wait() {
        Ok(Some(status)) if status.success() => return Run::Took(started.elapsed()),
        Ok(None) if cancel.load(Ordering::Acquire) => {
          let _ = child.kill();
          let _ = child.wait();
          return Run::Cancelled;
        }
        Ok(None) if started.elapsed() < LIMIT => std::thread::sleep(Duration::from_millis(5)),
        Ok(None) => {
          let _ = child.kill();
          let _ = child.wait();
          return Run::TooSlow;
        }
        _ => return Run::Failed,
      }
    }
  };
  let short = match time(10) {
    Run::Took(short) => short,
    Run::TooSlow => return Some(false),
    // The encoder didn't run at all; going live reports that better than this.
    Run::Failed => return Some(true),
    Run::Cancelled => return None,
  };
  match time(70) {
    Run::Took(long) => Some(quality.is_sustained_by(60, long.saturating_sub(short))),
    Run::TooSlow => Some(false),
    Run::Failed => Some(true),
    Run::Cancelled => None,
  }
}

/// Encoder for the browser feed: reads the page's MediaRecorder output (WebM or
/// fragmented MP4, autodetected) from stdin, re-times it to a constant 30fps
/// (recorder timestamps are irregular, YouTube wants steady frames), encodes
/// with a 2-second keyframe interval and writes MPEG-TS to stdout for the
/// pusher. `aresample=async` papers over small audio clock drift.
fn browser_encoder_args(quality: StreamQuality) -> Vec<String> {
  let mut args = [
    "-hide_banner", "-loglevel", "warning",
    "-fflags", "+genpts+discardcorrupt",
    "-i", "pipe:0",
    "-map", "0:v:0", "-map", "0:a:0?",
    "-af", "aresample=async=1000",
  ]
  .map(String::from)
  .to_vec();
  args.extend(encode_args(quality, true, true));
  args.extend(
    ["-bsf:v", "dump_extra=freq=keyframe", "-flush_packets", "1", "-f", "mpegts", "pipe:1"]
      .map(String::from),
  );
  args
}

/// The colour of the Windows GPU's NV12 frames (see `d3d_nv12`): BT.709 with
/// studio range. Given on the raw input and on the encoded output, so FFmpeg
/// sees nothing to convert.
#[cfg(target_os = "windows")]
const BT709_TAGS: [&str; 8] =
  ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];

/// Encoder for the native window feed.
///
/// Two shapes, chosen by how the window was captured:
///
/// * **Raw pipe**: the pacer writes raw frames to stdin and FFmpeg
///   encodes them (Windows, where the GPU has already scaled and converted
///   them to NV12; and macOS when the in-process encoder is unavailable).
/// * **Hardware encoded**: the app has already encoded H.264 on the GPU (macOS
///   VideoToolbox, fed straight from the capture's surfaces), so FFmpeg only
///   muxes it with the audio. Nothing but a few MB/s of compressed video
///   crosses the pipe, which is what makes 4K60 possible.
///
/// Either way every frame arrives with the time the pacer gave it, in a small
/// Matroska wrapper (see `window_capture::timed_video`), not timed by when
/// FFmpeg reads it or by counting frames. FFmpeg pauses reading any input that's
/// more than 0.1s ahead of the others; with read-time stamps every paused frame
/// came out even further ahead, which locked video at ~3fps. Counting frames
/// made the stream too short whenever the encoder fell behind. Audio keeps
/// wall-clock stamps (device clocks are unrelated to ours); FFmpeg starts both
/// inputs at zero, and `aresample=async` absorbs small drift.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn window_encoder_args(
  hardware: bool,
  quality: StreamQuality,
  audio: Option<String>,
  mixer_port: Option<u16>,
) -> Vec<String> {
  // How many input packets FFmpeg may queue while the encoder catches up.
  // Compressed frames are small, so 64 costs nothing. A raw frame is a whole
  // picture (12 MB of NV12 at 4K), so 64 of them would be ~800 MB of memory
  // and a second of added delay on a computer that can't keep up; 16 still
  // rides out the encoder pausing for a quarter of a second at 60 fps.
  let queue = if hardware { "64" } else { "16" };
  let mut args = ["-hide_banner", "-loglevel", "warning", "-thread_queue_size", queue]
    .map(String::from)
    .to_vec();
  args.extend(["-f", "matroska"].map(String::from));
  if hardware {
    // Probing is kept short: the stream opens with its parameter sets, and a
    // long probe would delay the first output.
    // No `-fflags nobuffer` here: it makes FFmpeg discard what it read while
    // probing, which at the start of a stream is its first ~2 seconds of video.
    args.extend(["-probesize", "262144", "-analyzeduration", "100000"].map(String::from));
  } else {
    // The wrapper says what the raw frames are: NV12 from Windows' GPU, BGRA
    // from the macOS fallback, both at the final size.
    // Say what the GPU produced (BT.709 studio range) on the input as well as
    // the output. With the tags on the output only, FFmpeg reads the raw input
    // as untagged and inserts a software scaler that "converts" every frame
    // from BT.601 to BT.709 through RGB: almost two CPU cores at 1080p30 on a
    // quad-core laptop (measured), and a visible colour shift.
    #[cfg(target_os = "windows")]
    args.extend(BT709_TAGS.map(String::from));
  }
  args.extend(["-i".to_string(), "pipe:0".to_string()]);
  if let Some(port) = mixer_port {
    // The mixer's output: steady 48 kHz stereo floats, silence included. No
    // wall-clock stamping here: on a raw stream it stops audio from arriving
    // at all (measured), and the samples already carry their own timing.
    args.extend(
      // The format is known. Avoid buffering a second of PCM to probe it
      // while the video pipe waits for FFmpeg to start draining.
      ["-thread_queue_size", "1024", "-probesize", "32", "-analyzeduration", "1",
       "-f", "f32le", "-ar", "48000", "-ac", "2"]
        .map(String::from),
    );
    args.extend(["-i".to_string(), format!("tcp://127.0.0.1:{port}")]);
  } else if let Some(device) = &audio {
    args.extend(audio_input_args(device));
  }
  args.extend(["-map", "0:v:0"].map(String::from));
  if audio.is_some() || mixer_port.is_some() {
    // Also measures loudness for the live audio meter (see stats.rs).
    args.extend([
      "-map".to_string(),
      "1:a:0".to_string(),
      "-af".to_string(),
      format!("aresample=async=1000,{}", stats::LEVEL_FILTERS),
    ]);
  }
  if hardware {
    args.extend(["-c:v", "copy"].map(String::from));
    args.extend(audio_encode_args());
  } else {
    // Frames keep the times they came with. Filling a gap with repeats would
    // give an encoder that is already behind even more to do.
    args.extend(["-fps_mode", "passthrough"].map(String::from));
    args.extend(encode_args(quality, false, false));
    // By the clock as well as by frame count: with frames skipped, counting
    // alone puts keyframes further apart than YouTube accepts.
    args.extend(["-force_key_frames", "expr:gte(t,n_forced*2)"].map(String::from));
    // The GPU converted to BT.709 studio range; say so, or players may assume
    // BT.601 for an untagged stream and shift the colours.
    #[cfg(target_os = "windows")]
    args.extend(BT709_TAGS.map(String::from));
  }
  let video_filters = if hardware {
    // Windows' GPU encoders don't all write the colour description into the
    // stream, and a copied stream can't be re-tagged by FFmpeg's encoder
    // options; without it players guess BT.601 and shift the colours. Stamp
    // what `d3d_nv12` produced: BT.709 primaries, transfer and matrix, studio
    // range.
    #[cfg(target_os = "windows")]
    let colour = match quality.codec {
      Codec::H264 => "h264_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1,",
      Codec::Hevc => "hevc_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1,",
    };
    #[cfg(not(target_os = "windows"))]
    let colour = "";
    format!("{colour}dump_extra=freq=keyframe")
  } else {
    "dump_extra=freq=keyframe".to_string()
  };
  args.extend(["-bsf:v".to_string(), video_filters]);
  // Video and audio come from separate inputs on separate clocks, and the
  // muxer holds one track back until the other catches up: by default up to
  // 10 seconds, long enough that the pusher gives up on the audio while it
  // probes the stream. Cap the wait at 2 seconds. (Not 0: that means wait
  // forever for a packet on every track, so a silent audio input would hold
  // all the video back.)
  args.extend(["-max_interleave_delta", "2000000"].map(String::from));
  args.extend(["-flush_packets", "1", "-f", "mpegts", "pipe:1"].map(String::from));
  args
}

/// Pusher: copies the encoder's MPEG-TS to the platform without re-encoding. This is
/// the only process that touches the network, so it's the one the supervisor
/// restarts on a connection drop.
/// Stands in for the ingest address when the session only records. The pusher
/// then reads the stream and throws it away, so the rest of the pipeline (and
/// its health numbers) behave exactly as when streaming.
const RECORD_ONLY: &str = "record-only";

fn pusher_args(url: &str) -> Vec<String> {
  if url == RECORD_ONLY {
    return [
      "-hide_banner", "-loglevel", "warning",
      "-analyzeduration", "5000000", "-probesize", "2000000",
      "-f", "mpegts", "-i", "pipe:0",
      "-c", "copy", "-f", "null", "-",
    ]
    .map(String::from)
    .to_vec();
  }
  let mut args = [
    "-hide_banner", "-loglevel", "warning",
    // Without limits FFmpeg keeps reading until it has 5 MB of this stream,
    // which a still slide takes minutes to produce, so nothing is sent until
    // then. Bound the look by time and size instead.
    "-analyzeduration", "5000000", "-probesize", "2000000",
    "-f", "mpegts", "-i", "pipe:0",
    "-c", "copy",
    "-rw_timeout", "8000000",
    "-f", "flv",
  ]
  .map(String::from)
  .to_vec();
  args.push(url.to_string());
  args
}

/// Where a local copy of the stream goes: Movies/Cloud of Worship, named by
/// the page (it knows the local time). `None` when recording is off.
impl StreamBridge {
  fn recording_path(&self, name: Option<&str>) -> Result<Option<PathBuf>, String> {
    use tauri::Manager;
    let Some(name) = name else { return Ok(None) };
    let name = name.trim();
    if name.is_empty() {
      return Err("A recording name is required.".into());
    }
    let clean: String = name
      .chars()
      .map(|c| if c.is_alphanumeric() || " -_.".contains(c) { c } else { '-' })
      .collect();
    let folder = self.inner.app.path().video_dir()
      .map_err(|e| format!("Could not find the recordings folder ({e})."))?
      .join("Cloud of Worship");
    std::fs::create_dir_all(&folder)
      .map_err(|e| format!("Could not create the recordings folder ({e})."))?;
    Ok(Some(folder.join(format!("{clean}.ts"))))
  }
}

/// Where a recording continues after the stream restarts mid-session: next
/// to the first part, which is finished and kept, never overwritten.
fn continued_recording(first: &std::path::Path) -> PathBuf {
  let stem = first.file_stem().and_then(|s| s.to_str()).unwrap_or("Recording");
  // Continuing a part gives the next part, not a part of a part.
  let stem = match stem.rsplit_once(" (part ") {
    Some((name, part)) if part.strip_suffix(')').is_some_and(|n| n.parse::<u32>().is_ok()) => name,
    _ => stem,
  };
  let folder = first.parent().map(PathBuf::from).unwrap_or_default();
  (2..)
    .map(|part| folder.join(format!("{stem} (part {part}).ts")))
    .find(|path| !path.exists() && !path.with_extension("mp4").exists())
    .expect("an unused part number")
}

/// Opens the recording file and a thread that appends whatever the encoder
/// produces. The queue holds about 20 seconds of stream.
fn start_recording_writer<F>(
  path: &std::path::Path,
  incomplete: Arc<AtomicBool>,
  report_error: F,
) -> Result<(std::sync::mpsc::SyncSender<Vec<u8>>, JoinHandle<()>), String>
where F: Fn(String) + Send + 'static {
  // Never overwrite either a previous transport or a completed recording.
  if path.with_extension("mp4").exists() {
    return Err("A recording with this name already exists. Try again.".into());
  }
  let file = std::fs::OpenOptions::new().write(true).create_new(true).open(path)
    .map_err(|e| format!("Could not start the local recording ({e})."))?;
  let (tx, rx) = std::sync::mpsc::sync_channel::<Vec<u8>>(512);
  let writer = std::thread::Builder::new()
    .name("cow-stream-recording".into())
    .spawn(move || {
      let mut file = std::io::BufWriter::with_capacity(256 * 1024, file);
      let mut failed = false;
      while let Ok(chunk) = rx.recv() {
        if failed {
          continue;
        }
        if let Err(e) = file.write_all(&chunk) {
          log::warn!("stream: the local recording stopped ({e})");
          incomplete.store(true, Ordering::Release);
          report_error(format!("The local recording stopped ({e})."));
          failed = true;
        }
      }
      if let Err(e) = file.flush() {
        incomplete.store(true, Ordering::Release);
        report_error(format!("Could not finish writing the local recording ({e})."));
      }
    })
    .map_err(|e| format!("Could not start the recording writer ({e})."))?;
  Ok((tx, writer))
}

/// Closes the transport-stream copy and turns it into an MP4 any player
/// opens, without re-encoding. Runs in the background so ending the stream
/// is never held up; the .ts is kept if anything goes wrong.
fn finish_recording_async<F>(mut recording: Recording, finish: F) -> std::io::Result<JoinHandle<()>>
where F: FnOnce(Recording) + Send + 'static {
  std::thread::Builder::new().name("cow-recording-remux".into()).spawn(move || {
    if let Some(writer) = recording.writer.take() {
      let _ = writer.join();
    }
    finish(recording);
  })
}

fn finish_recording(app: &AppHandle, recording: Recording) {
  let app = app.clone();
  let error_app = app.clone();
  if let Err(error) = finish_recording_async(recording, move |recording| {
    let transport = recording.path.clone();
    let mp4 = transport.with_extension("mp4");
    let size = std::fs::metadata(&transport).map(|m| m.len()).unwrap_or(0);
    if size == 0 {
      let _ = std::fs::remove_file(&transport);
      return;
    }
    let result = ffmpeg_command()
      .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
      .arg(&transport)
      .args(["-c", "copy", "-movflags", "+faststart"])
      .arg(&mp4)
      .stdin(Stdio::null())
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .status();
    let saved = match result {
      Ok(status) if status.success() => {
        let _ = std::fs::remove_file(&transport);
        mp4
      }
      _ => {
        log::warn!("stream: could not make an MP4 of the recording; keeping {}", transport.display());
        transport
      }
    };
    log::info!("stream: local recording saved to {}", saved.display());
    let _ = app.emit(RECORDING_EVENT, RecordingSaved {
      path: saved.to_string_lossy().into_owned(),
      incomplete: recording.incomplete.load(Ordering::Acquire),
    });
  }) {
    let _ = error_app.emit(RECORDING_ERROR_EVENT, format!("Could not finish the recording ({error})."));
  }
}

#[derive(Clone, Serialize)]
struct RecordingSaved {
  path: String,
  incomplete: bool,
}

/// Receives one recorded chunk from the page as a raw (binary) IPC body.
#[tauri::command]
pub async fn stream_feed(
  state: State<'_, StreamBridge>,
  request: Request<'_>,
) -> Result<(), String> {
  let bytes = match request.body() {
    InvokeBody::Raw(bytes) => bytes.clone(),
    InvokeBody::Json(_) => return Err("stream_feed expects binary data.".into()),
  };
  let bridge = state.inner().clone();
  tauri::async_runtime::spawn_blocking(move || bridge.feed_blocking(&bytes))
    .await
    .map_err(|e| format!("The stream feed task failed: {e}"))?
}

#[tauri::command]
pub async fn stream_start(
  state: State<'_, StreamBridge>,
  stream_key: String,
  server_url: Option<String>,
  source: String,
  audio_device: Option<String>,
  quality: Option<String>,
  mixer_settings: Option<MixerSettings>,
  recording_name: Option<String>,
  gpu_encoder: Option<bool>,
) -> Result<StreamStatus, String> {
  let bridge = state.inner().clone();
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  if let Some(allowed) = gpu_encoder {
    window_capture::allow_hardware_encoder(allowed);
  }
  #[cfg(not(any(target_os = "macos", target_os = "windows")))]
  let _ = gpu_encoder;
  tauri::async_runtime::spawn_blocking(move || {
    bridge.start_blocking(stream_key, server_url, source, audio_device, quality, mixer_settings, recording_name)
  })
  .await
  .map_err(|e| format!("The stream start task failed: {e}"))?
}

/// Lists the audio input devices the operator can pick from for the broadcast
/// (e.g. a USB mixer/soundboard vs the built-in mic).
#[tauri::command]
pub async fn stream_audio_devices() -> Result<Vec<AudioDevice>, String> {
  tauri::async_runtime::spawn_blocking(list_audio_devices)
  .await
  .map_err(|e| format!("Listing audio devices failed: {e}"))?
}

#[tauri::command]
pub async fn stream_stop(state: State<'_, StreamBridge>) -> Result<StreamStatus, String> {
  let bridge = state.inner().clone();
  tauri::async_runtime::spawn_blocking(move || bridge.stop_blocking())
    .await
    .map_err(|e| format!("The stream stop task failed: {e}"))
}

/// Whether the live window is on the desktop the operator is looking at. A
/// window on another desktop (a full-screen live window on a one-screen
/// computer, while the operator works in the control window) is not painted
/// by the system, so its stream and recording freeze. `None` when this
/// computer can't say.
#[tauri::command]
pub fn stream_live_window_visible(app: AppHandle) -> Option<bool> {
  window_capture::live_window_visible(&app)
}

/// The mixer's levels and what it is capturing, for the panel. Inactive when
/// nothing is streaming or this computer has no mixer (only macOS and
/// Windows have one).
#[tauri::command]
pub fn stream_mixer_state(state: State<'_, StreamBridge>) -> MixerState {
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  if let Some(mixer) = state.mixer() {
    return mixer.state();
  }
  let _ = state;
  MixerState::inactive()
}

/// Changes one source's level or mute while live. `source` is "mic" or "app".
#[tauri::command]
pub fn stream_mixer_set(
  state: State<'_, StreamBridge>,
  source: String,
  gain: Option<f32>,
  muted: Option<bool>,
) -> Result<(), String> {
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  if let Some(mixer) = state.mixer() {
    return mixer.set(&source, gain, muted);
  }
  let _ = (state, source, gain, muted);
  Err("The audio mixer isn't running.".into())
}

/// Lines the voice up with the picture while live: above zero holds the
/// microphone back, below zero the picture (and the app audio with it).
#[tauri::command]
pub fn stream_mixer_delay(state: State<'_, StreamBridge>, delay_ms: i32) {
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  state.set_audio_delay(delay_ms);
  let _ = (state, delay_ms);
}

/// Turns the live level readings on while the panel is open and off after, so
/// nothing is emitted that nobody is looking at.
#[tauri::command]
pub fn stream_mixer_levels(state: State<'_, StreamBridge>, on: bool) {
  #[cfg(any(target_os = "macos", target_os = "windows"))]
  if let Some(mixer) = state.mixer() {
    mixer.set_levels(on);
  }
  let _ = (state, on);
}

#[tauri::command]
pub fn stream_status(state: State<'_, StreamBridge>) -> StreamStatus {
  state.status()
}

#[tauri::command]
pub async fn stream_audio_meter_start(
  state: State<'_, StreamBridge>,
  audio_device: Option<String>,
) -> Result<bool, String> {
  let bridge = state.inner().clone();
  tauri::async_runtime::spawn_blocking(move || bridge.start_audio_meter(audio_device.as_deref()))
    .await
    .map_err(|e| format!("The audio meter task failed: {e}"))?
}

#[tauri::command]
pub fn stream_audio_meter_stop(state: State<'_, StreamBridge>) {
  state.stop_audio_meter();
}

/// One quality tier as the pre-flight check shows it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TierInfo {
  #[serde(flatten)]
  pub tier: StreamQuality,
  /// False when this machine can't produce the tier yet, with `reason` saying
  /// why in plain words. The picker shows it greyed out rather than hiding it.
  pub available: bool,
  pub reason: Option<String>,
}

/// What the broadcast will be, for the pre-flight check.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamPlan {
  pub quality: String,
  pub height: u32,
  /// 30 on a 60 fps tier when this computer can't keep up with 60.
  pub fps: u32,
  /// The frame rate that was picked.
  pub picked_fps: u32,
  pub video_kbps: u32,
  pub audio_kbps: u32,
  /// The H.264 encoder this machine will use, in plain words.
  pub encoder: String,
  pub hardware_encoder: bool,
  /// Every tier, in order, with whether this machine can run it.
  pub tiers: Vec<TierInfo>,
  /// The live window's height in pixels, so the picker can warn that a tier
  /// taller than it is only an upscale. `None` when the window isn't open.
  pub source_height: Option<u32>,
}

/// Whether this machine can produce `tier`, and if not, why.
///
/// Every tier is offered wherever an encoder exists. Whether a computer can
/// *sustain* 60 fps is measured when it's picked, and it streams at 30 if not
/// (see `window_capture::sustainable`).
fn tier_support(tier: &StreamQuality) -> (bool, Option<String>) {
  #[cfg(not(target_os = "macos"))]
  if video_encoder_args(tier.codec).is_empty() {
    return (
      false,
      Some("This computer's graphics card can't encode HEVC video, which this quality needs.".into()),
    );
  }
  let _ = tier;
  (true, None)
}

#[tauri::command]
pub async fn stream_plan(
  app: AppHandle,
  quality: Option<String>,
  check_speed: Option<bool>,
) -> Result<StreamPlan, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let picked = StreamQuality::by_id(quality.as_deref());
    // Measured only for the pre-flight check, and never next to a running
    // stream, which it would slow down.
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let quality = {
      use tauri::Manager;
      let idle = matches!(
        app.state::<StreamBridge>().status().phase,
        StreamPhase::Idle | StreamPhase::Error
      );
      let measure = idle && check_speed.unwrap_or(false);
      let ask = if measure { window_capture::Ask::Preflight } else { window_capture::Ask::Remembered };
      window_capture::sustainable(&app, picked, ask)
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let quality = {
      let _ = check_speed;
      picked
    };
    // On Windows this probes the encoders once (a few seconds), so the real
    // start is faster afterwards.
    let codec = video_encoder_args(quality.codec).get(1).cloned().unwrap_or_default();
    let hevc = quality.codec == Codec::Hevc;
    let (encoder, hardware_encoder) = match codec.as_str() {
      "h264_videotoolbox" | "hevc_videotoolbox" if hevc => ("Apple hardware encoder (HEVC)", true),
      "h264_videotoolbox" | "hevc_videotoolbox" => ("Apple hardware encoder", true),
      "h264_nvenc" | "hevc_nvenc" if hevc => ("NVIDIA hardware encoder (HEVC)", true),
      "h264_nvenc" | "hevc_nvenc" => ("NVIDIA hardware encoder", true),
      "h264_qsv" | "hevc_qsv" if hevc => ("Intel hardware encoder (HEVC)", true),
      "h264_qsv" | "hevc_qsv" => ("Intel hardware encoder", true),
      "h264_amf" | "hevc_amf" if hevc => ("AMD hardware encoder (HEVC)", true),
      "h264_amf" | "hevc_amf" => ("AMD hardware encoder", true),
      "h264_mf" | "hevc_mf" if hevc => ("Windows built-in encoder (HEVC)", true),
      "h264_mf" | "hevc_mf" => ("Windows built-in encoder", true),
      "" => ("No video encoder for this quality", false),
      _ => ("Software encoder (uses more CPU)", false),
    };
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let source_height = window_capture::source_height(&app);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let source_height = {
      let _ = &app;
      None
    };
    StreamPlan {
      quality: picked.id.to_string(),
      height: quality.height,
      fps: quality.fps,
      picked_fps: picked.fps,
      video_kbps: quality.video_kbps,
      audio_kbps: AUDIO_KBPS,
      encoder: encoder.to_string(),
      hardware_encoder,
      tiers: quality::TIERS
        .iter()
        .map(|tier| {
          let (available, reason) = tier_support(tier);
          TierInfo { tier: *tier, available, reason }
        })
        .collect(),
      source_height,
    }
  })
  .await
  .map_err(|e| format!("Checking the encoder failed: {e}"))
}

/// Opens (and closes) a connection to the chosen ingest server (YouTube's when
/// none is given) and returns how long it took in milliseconds. It doesn't
/// send the stream key, so nothing starts on the platform.
#[tauri::command]
pub async fn stream_check_ingest(server_url: Option<String>) -> Result<u32, String> {
  tauri::async_runtime::spawn_blocking(move || {
    use std::net::{TcpStream, ToSocketAddrs};
    let host = ingest_host(&ingest_base(server_url.as_deref())?)?;
    let unreachable = |detail: String| format!("Couldn't reach the streaming server ({detail}).");
    let address = host
      .to_socket_addrs()
      .map_err(|e| unreachable(e.to_string()))?
      .next()
      .ok_or_else(|| unreachable("no address".into()))?;
    let started = std::time::Instant::now();
    TcpStream::connect_timeout(&address, Duration::from_secs(5))
      .map_err(|e| unreachable(e.to_string()))?;
    Ok(started.elapsed().as_millis() as u32)
  })
  .await
  .map_err(|e| format!("The server check failed: {e}"))?
}

#[cfg(test)]
mod tests {
  use super::{parse_dshow_audio, pick_audio, AudioDevice};

  #[test]
  fn ingest_urls_default_to_youtube_and_join_custom_servers() {
    use super::{ingest_base, ingest_host};
    assert_eq!(ingest_base(None).unwrap(), "rtmp://a.rtmp.youtube.com/live2");
    assert_eq!(ingest_base(Some("  ")).unwrap(), "rtmp://a.rtmp.youtube.com/live2");
    assert_eq!(ingest_host("rtmp://a.rtmp.youtube.com/live2").unwrap(), "a.rtmp.youtube.com:1935");
    assert_eq!(ingest_host("rtmps://live-api-s.facebook.com:443/rtmp/").unwrap(), "live-api-s.facebook.com:443");
    assert_eq!(ingest_host("RTMPS://ingest.example.com/app").unwrap(), "ingest.example.com:443");
    assert!(ingest_base(Some("https://example.com/live")).is_err());
    assert!(ingest_base(Some("rtmp://")).is_err());
    assert_eq!(ingest_base(Some("RTMPS://ingest.example.com/app")).unwrap(), "rtmps://ingest.example.com/app");
    assert_eq!(
      super::ingest_url(Some("rtmps://live-api-s.facebook.com:443/rtmp/"), "FB-1-0-abc").unwrap(),
      "rtmps://live-api-s.facebook.com:443/rtmp/FB-1-0-abc"
    );
  }

  #[test]
  fn recording_writer_drains_and_refuses_to_overwrite() {
    use std::sync::{Arc, atomic::AtomicBool};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("service.ts");
    let (tx, writer) = super::start_recording_writer(&path, Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
    tx.send(b"first ".to_vec()).unwrap();
    tx.send(b"recording".to_vec()).unwrap();
    drop(tx);
    writer.join().unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"first recording");
    assert!(super::start_recording_writer(&path, Arc::new(AtomicBool::new(false)), |_| {}).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), b"first recording");
    std::fs::remove_file(&path).unwrap();
    std::fs::write(path.with_extension("mp4"), b"finished recording").unwrap();
    assert!(super::start_recording_writer(&path, Arc::new(AtomicBool::new(false)), |_| {}).is_err());
    assert!(super::start_recording_writer(&dir.path().join("missing/service.ts"), Arc::new(AtomicBool::new(false)), |_| {}).is_err());
  }

  #[test]
  fn slow_recording_writer_does_not_block_stop() {
    use std::sync::{Arc, atomic::AtomicBool, mpsc};
    use std::time::{Duration, Instant};
    let (release, wait) = mpsc::channel::<()>();
    let (finished, result) = mpsc::channel::<()>();
    let writer = std::thread::spawn(move || { wait.recv().unwrap(); });
    let recording = super::Recording {
      path: std::path::PathBuf::new(),
      writer: Some(writer),
      incomplete: Arc::new(AtomicBool::new(false)),
    };
    let start = Instant::now();
    let finalizer = super::finish_recording_async(recording, move |_| { finished.send(()).unwrap(); }).unwrap();
    let elapsed = start.elapsed();
    assert!(result.try_recv().is_err(), "finalizer must wait for the writer");
    release.send(()).unwrap();
    result.recv_timeout(Duration::from_secs(2)).unwrap();
    finalizer.join().unwrap();
    println!("Starting finalization took {:.3} ms while the writer was blocked", elapsed.as_secs_f64() * 1000.0);
  }

  #[test]
  fn parses_dshow_audio_devices() {
    let listing = r#"[dshow @ 000001] "Integrated Camera" (video)
[dshow @ 000001]   Alternative name "@device_pnp_\\?\usb"
[dshow @ 000001] "Microphone (Realtek(R) Audio)" (audio)
[dshow @ 000001] "Line In (Behringer UMC204HD)" (audio)
"#;
    let names: Vec<_> = parse_dshow_audio(listing).into_iter().map(|d| d.name).collect();
    assert_eq!(names, ["Microphone (Realtek(R) Audio)", "Line In (Behringer UMC204HD)"]);
  }

  /// Confirms the fix against this machine's real devices, not a fixture:
  /// with NDI Tools installed, avfoundation lists "NDI Audio" before the
  /// microphone, and the default resolution must still land on the mic.
  /// `cargo test --lib stream::tests::default_resolves_to_a_real_device_on_this_machine -- --ignored --nocapture`
  #[cfg(target_os = "macos")]
  #[test]
  #[ignore]
  fn default_resolves_to_a_real_device_on_this_machine() {
    let devices = super::list_audio_devices().expect("ffmpeg could list avfoundation devices");
    for device in &devices {
      println!("device [{}] {:?}", device.index, device.name);
    }
    let resolved = super::resolve_audio_device(None).expect("resolving the default failed");
    let resolved_name =
      resolved.as_deref().and_then(|index| devices.iter().find(|d| d.index == index)).map(|d| &d.name);
    println!("resolved default: {resolved_name:?}");
    assert!(
      resolved_name.is_none_or(|name| !super::is_virtual_ndi_audio_device(name)),
      "the default resolved to a virtual NDI device: {resolved_name:?}"
    );
  }

  fn device(index: &str, name: &str) -> AudioDevice {
    AudioDevice { index: index.to_string(), name: name.to_string() }
  }

  #[test]
  fn default_audio_skips_the_virtual_ndi_device_installed_by_ndi_tools() {
    // This exact order is what avfoundation reports on a Mac with NDI Tools
    // installed: the virtual device sorts before the real microphone.
    let devices = [device("0", "NDI Audio"), device("1", "MacBook Pro Microphone")];
    assert_eq!(pick_audio(None, &devices), Some("1".to_string()));
  }

  #[test]
  fn default_audio_falls_back_to_the_first_device_when_every_one_is_virtual() {
    let devices = [device("0", "NDI Audio")];
    assert_eq!(pick_audio(None, &devices), Some("0".to_string()));
  }

  #[test]
  fn default_audio_is_the_first_device_when_none_are_virtual() {
    let devices = [device("0", "Behringer UMC204HD"), device("1", "MacBook Pro Microphone")];
    assert_eq!(pick_audio(None, &devices), Some("0".to_string()));
  }

  #[test]
  fn an_explicit_choice_is_never_overridden_even_if_virtual() {
    let devices = [device("0", "NDI Audio"), device("1", "MacBook Pro Microphone")];
    assert_eq!(pick_audio(Some("0"), &devices), Some("0".to_string()));
    assert_eq!(pick_audio(Some("none"), &devices), None);
    assert_eq!(pick_audio(Some(""), &devices), None);
  }
}
