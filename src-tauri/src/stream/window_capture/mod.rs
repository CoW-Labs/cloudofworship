//! Captures the live output window's own pixels by its native window handle,
//! so going live needs no picker. The app creates that window, so it asks the
//! OS for exactly that window instead of guessing by title or size. A window
//! capture reads the window's own surface rather than the composited screen,
//! so desktop switches and overlapping windows don't reach the stream.
//!
//! The per-OS part (`macos`: ScreenCaptureKit, `windows`: Windows Graphics
//! Capture) only finds the window and publishes frames of the target size into
//! a shared slot. Frames arrive only when content changes; the shared pacer
//! here re-sends the latest one at the tier's steady frame rate, to one of two
//! outputs:
//!
//! * **Pipe**: tightly packed raw frames at the final size, written to
//!   FFmpeg's stdin, which encodes them (NV12 on Windows, where the GPU has
//!   already scaled and converted them; BGRA on the macOS fallback).
//! * **Hardware encoder**: frames stay on the GPU and only the compressed
//!   stream reaches FFmpeg. On macOS the capture's own surfaces are handed to
//!   VideoToolbox (see `vt_encoder`); on Windows the GPU's video processor
//!   converts each frame straight into the Media Foundation encoder's input
//!   textures (see `mf_encoder`).

use std::io::Write;
use std::process::ChildStdin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use tauri::AppHandle;

use super::{Counters, StreamQuality};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
use macos as platform;
#[cfg(target_os = "macos")]
mod vt_encoder;
#[cfg(target_os = "windows")]
mod mf_encoder;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
use windows as platform;

const LIVE_WINDOW_LABEL: &str = "live-output";
/// A healthy capture delivers its first frame almost immediately.
const FIRST_FRAME_TIMEOUT: Duration = Duration::from_secs(5);
/// How often the pacer logs capture/encoder health.
const HEALTH_INTERVAL: Duration = Duration::from_secs(10);
/// A frame hand-off slower than this means the encoder or network is behind.
const SLOW_WRITE: Duration = Duration::from_millis(100);

/// One captured picture at the target size.
#[derive(Clone)]
enum Picture {
  /// Tightly packed raw frames for the pipe: NV12 from the GPU on Windows,
  /// BGRA on macOS's FFmpeg fallback.
  Packed(Arc<Vec<u8>>),
  /// The capture's own NV12 surface (macOS). The pacer copies it into an
  /// app-owned pool buffer, and only when it is new, before the hardware
  /// encoder sees it; the capture's surface itself is never held by the encoder.
  #[cfg(target_os = "macos")]
  Surface(screencapturekit::cv::CVPixelBuffer),
  /// One of the Windows hardware encoder's input textures, already holding
  /// the converted frame (see `mf_encoder`).
  #[cfg(target_os = "windows")]
  Texture(usize),
}

/// The latest picture. Swapped as a whole so the pacer never holds the lock
/// while it hands the picture on.
type LatestFrame = Arc<Mutex<Option<Picture>>>;

/// Called once when capture breaks or never produces a frame.
pub type FailHandler = Arc<dyn Fn(String) + Send + Sync>;

/// What the platform capture needs to publish frames.
struct Sink {
  width: u32,
  height: u32,
  fps: u32,
  /// True when frames go to the in-process hardware encoder as GPU surfaces
  /// rather than to the pipe as packed BGRA.
  #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
  hardware: bool,
  latest: LatestFrame,
  /// Counts pictures published. Bumped under the `latest` lock, so the pacer can
  /// tell whether the picture it reads is one it has already handled.
  generation: AtomicU64,
  /// A recycled buffer for the next packed frame, so a 1080p+ capture doesn't
  /// allocate and free ~8MB thirty-plus times a second.
  spare: Mutex<Option<Vec<u8>>>,
  stop: Arc<AtomicBool>,
  fail: FailHandler,
  /// The first few rejected callbacks, logged if no frame ever arrives.
  rejected: Arc<Mutex<Vec<String>>>,
  /// Live stream stats (new pictures, frames sent and delayed).
  stats: Arc<Counters>,
  /// Windows hardware encoding: the tier (the encoder is built on the
  /// capture's own device, so on its first frame), the encoder once built, and
  /// the pipe it writes to.
  #[cfg(target_os = "windows")]
  quality: StreamQuality,
  #[cfg(target_os = "windows")]
  encoder: Mutex<Option<Arc<mf_encoder::MfEncoder>>>,
  #[cfg(target_os = "windows")]
  input: Arc<Mutex<Option<ChildStdin>>>,
}

impl Sink {
  /// A buffer to build the next packed frame in, reusing the previous one's
  /// allocation (and its contents) when the pacer is done with it. Callers
  /// overwrite what they need.
  fn buffer(&self) -> Vec<u8> {
    self.spare.lock().unwrap_or_else(|p| p.into_inner()).take().unwrap_or_default()
  }

  fn publish(&self, frame: Vec<u8>) {
    self.replace(Picture::Packed(Arc::new(frame)));
  }

  #[cfg(target_os = "macos")]
  fn publish_surface(&self, surface: screencapturekit::cv::CVPixelBuffer) {
    self.replace(Picture::Surface(surface));
  }

  #[cfg(target_os = "windows")]
  fn publish_texture(&self, slot: usize) {
    self.replace(Picture::Texture(slot));
  }

  fn replace(&self, picture: Picture) {
    self.stats.window_frames.fetch_add(1, Ordering::Relaxed);
    let previous = {
      let mut latest = self.latest.lock().unwrap_or_else(|p| p.into_inner());
      self.generation.fetch_add(1, Ordering::Release);
      latest.replace(picture)
    };
    // The pacer clones the Arc while it writes; if it is still holding the old
    // frame we simply let go of ours and allocate next time.
    if let Some(Picture::Packed(old)) = previous {
      if let Ok(buffer) = Arc::try_unwrap(old) {
        *self.spare.lock().unwrap_or_else(|p| p.into_inner()) = Some(buffer);
      }
    }
  }

  fn reject(&self, reason: String) {
    let mut rejected = self.rejected.lock().unwrap_or_else(|p| p.into_inner());
    if rejected.len() < 12 {
      rejected.push(reason);
    }
  }

  /// Reports a capture failure once, however many threads notice it.
  fn fail(&self, message: String) {
    if !self.stop.swap(true, Ordering::AcqRel) {
      (self.fail)(message);
    }
  }
}

/// The live window, found and sized, ready to capture.
pub struct Target {
  native: platform::NativeTarget,
  pub width: u32,
  pub height: u32,
  /// The in-process hardware H.264 encoder, when this machine has one that
  /// can take this size and rate (macOS). `None` means frames go to FFmpeg.
  #[cfg(target_os = "macos")]
  encoder: Option<Arc<vt_encoder::VtEncoder>>,
  /// Whether this computer's GPU encoder passed its self-test for this size
  /// and rate (Windows). The encoder itself is built on the first frame.
  #[cfg(target_os = "windows")]
  hardware: bool,
}

impl Target {
  /// Whether the video is already H.264 by the time it reaches FFmpeg.
  pub fn hardware_encoded(&self) -> bool {
    #[cfg(target_os = "macos")]
    {
      self.encoder.is_some()
    }
    #[cfg(target_os = "windows")]
    {
      self.hardware
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
      false
    }
  }
}

/// Where the pacer delivers pictures.
enum Output {
  Pipe(Arc<Mutex<Option<ChildStdin>>>),
  #[cfg(target_os = "macos")]
  Hardware(Arc<vt_encoder::VtEncoder>, screencapturekit::cv::CVPixelBufferPool),
  /// The Windows hardware encoder, which the capture builds on its first
  /// frame and leaves in the sink.
  #[cfg(target_os = "windows")]
  Gpu,
}

pub struct WindowCapture {
  native: platform::NativeCapture,
  stop: Arc<AtomicBool>,
  pacer: Option<JoinHandle<()>>,
}

impl WindowCapture {
  pub fn stop(mut self) {
    self.stop.store(true, Ordering::Release);
    platform::stop(self.native);
    if let Some(pacer) = self.pacer.take() {
      let _ = pacer.join();
    }
  }
}

/// Finds the live output window and picks the output frame size.
/// Whether the GPU encoder failed earlier in this run, so streams now encode
/// in FFmpeg (Windows; always false elsewhere).
pub fn hardware_encoder_disabled() -> bool {
  #[cfg(target_os = "windows")]
  {
    mf_encoder::broken()
  }
  #[cfg(not(target_os = "windows"))]
  {
    false
  }
}

/// Allows or forbids GPU encoding for streams started from now on (Windows;
/// elsewhere the platform encoder is always used).
pub fn allow_hardware_encoder(allowed: bool) {
  #[cfg(target_os = "windows")]
  mf_encoder::set_allowed(allowed);
  #[cfg(not(target_os = "windows"))]
  let _ = allowed;
}

pub fn locate(app: &AppHandle, quality: StreamQuality) -> Result<Target, String> {
  platform::locate(app, quality)
}

/// The live window's size in pixels, for warning when a tier asks for more
/// than the window has (a 4K stream from a 1080p projector window is only an
/// upscale).
pub fn source_height(app: &AppHandle) -> Option<u32> {
  platform::source_height(app)
}

/// Whether the live window is on the desktop the operator is looking at.
pub fn live_window_visible(app: &AppHandle) -> Option<bool> {
  #[cfg(target_os = "macos")]
  {
    platform::live_window_visible(app)
  }
  #[cfg(not(target_os = "macos"))]
  {
    let _ = app;
    None
  }
}

/// Starts capturing `target` and pacing its frames into `input` (the encoder's
/// stdin).
pub fn start(
  target: Target,
  quality: StreamQuality,
  input: Arc<Mutex<Option<ChildStdin>>>,
  fail: FailHandler,
  stats: Arc<Counters>,
) -> Result<WindowCapture, String> {
  #[cfg(target_os = "macos")]
  let encoder = target.encoder.clone();
  #[cfg(target_os = "macos")]
  let hardware = encoder.is_some();
  #[cfg(target_os = "windows")]
  let hardware = target.hardware;
  #[cfg(not(any(target_os = "macos", target_os = "windows")))]
  let hardware = false;
  let output = {
    #[cfg(target_os = "macos")]
    {
      match encoder {
        Some(encoder) => {
          let pool = platform::new_encoder_pool(target.width, target.height)?;
          encoder.attach(input.clone(), fail.clone())?;
          Output::Hardware(encoder, pool)
        }
        None => Output::Pipe(input),
      }
    }
    #[cfg(target_os = "windows")]
    {
      if hardware { Output::Gpu } else { Output::Pipe(input.clone()) }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
      Output::Pipe(input)
    }
  };
  let sink = Arc::new(Sink {
    width: target.width,
    height: target.height,
    fps: quality.fps,
    hardware,
    spare: Mutex::new(None),
    latest: Arc::new(Mutex::new(None)),
    generation: AtomicU64::new(0),
    stop: Arc::new(AtomicBool::new(false)),
    fail,
    rejected: Arc::new(Mutex::new(Vec::new())),
    stats,
    #[cfg(target_os = "windows")]
    quality,
    #[cfg(target_os = "windows")]
    encoder: Mutex::new(None),
    #[cfg(target_os = "windows")]
    input,
  });
  let native = platform::start(target.native, sink.clone())?;
  let stop = sink.stop.clone();
  let pacer = std::thread::Builder::new()
    .name("cow-stream-pacer".into())
    .spawn(move || pace(&sink, output));
  match pacer {
    Ok(pacer) => Ok(WindowCapture { native, stop, pacer: Some(pacer) }),
    Err(error) => {
      stop.store(true, Ordering::Release);
      platform::stop(native);
      Err(format!("Could not start the live window frame pacer ({error})."))
    }
  }
}

/// Writes the latest frame every 1/30s on a fixed schedule (repeating it while
/// the slide is static), so the encoder sees constant-rate video. The encoder
/// times video by frame count, so after a stall the pacer catches up with
/// back-to-back frames instead of skipping, keeping video in step with audio.
fn pace(sink: &Sink, output: Output) {
  let interval = Duration::from_nanos(1_000_000_000 / sink.fps.max(1) as u64);
  let started = Instant::now();
  let mut next = started;
  let mut sent = 0u64;
  let mut health = Health::new();
  // Newest app-owned copy handed to the encoder and the picture generation it
  // came from. A static slide is copied once, then the same buffer is repeated.
  #[cfg(target_os = "macos")]
  let mut copied: Option<(u64, screencapturekit::cv::CVPixelBuffer)> = None;
  #[cfg(target_os = "windows")]
  let mut gpu_encoder: Option<Arc<mf_encoder::MfEncoder>> = None;
  #[cfg(target_os = "windows")]
  if matches!(output, Output::Gpu) {
    mf_encoder::join_com();
  }
  prioritise_current_thread();
  while !sink.stop.load(Ordering::Acquire) {
    let now = Instant::now();
    if next > now {
      std::thread::sleep(next - now);
    }
    // Match the audio mixer after sleep. Replaying minutes of stale ticks
    // would saturate the encoder and leave picture and sound out of sync.
    if now.saturating_duration_since(next) > Duration::from_secs(5) {
      next = now;
    }
    next += interval;

    #[cfg_attr(not(target_os = "macos"), allow(unused_variables))]
    let (picture, generation) = {
      let latest = sink.latest.lock().unwrap_or_else(|p| p.into_inner());
      (latest.clone(), sink.generation.load(Ordering::Acquire))
    };
    let Some(picture) = picture else {
      if started.elapsed() > FIRST_FRAME_TIMEOUT {
        log::warn!(
          "live window capture produced no frame within {FIRST_FRAME_TIMEOUT:?}; rejected: {:?}",
          sink.rejected.lock().unwrap_or_else(|p| p.into_inner())
        );
        sink.fail(
          "The live output window isn't sending any picture. Make sure it isn't \
           minimized, then go live again."
            .into(),
        );
      }
      continue;
    };
    let writing = Instant::now();
    match (&output, &picture) {
      (Output::Pipe(input), Picture::Packed(frame)) => {
        let mut slot = input.lock().unwrap_or_else(|p| p.into_inner());
        let Some(stdin) = slot.as_mut() else { return };
        if stdin.write_all(frame).is_err() {
          return;
        }
      }
      #[cfg(target_os = "macos")]
      (Output::Hardware(encoder, pool), Picture::Surface(source)) => {
        if copied.as_ref().map(|(seen, _)| *seen) != Some(generation) {
          match platform::copy_encoder_frame(pool, source) {
            Ok(Some(frame)) => copied = Some((generation, frame)),
            // Every pool buffer is still in the encoder: repeat the last one
            // and try again next tick.
            Ok(None) => {}
            Err(error) => sink.reject(error),
          }
        }
        let Some((_, frame)) = &copied else { continue };
        if sink.stats.keyframe_wanted.swap(false, Ordering::AcqRel) {
          encoder.request_keyframe();
        }
        let result = encoder.encode(frame);
        sink.stats.encoder_drops.store(encoder.dropped(), Ordering::Relaxed);
        if let Err(error) = result {
          sink.fail(error);
          return;
        }
      }
      #[cfg(target_os = "windows")]
      (Output::Gpu, Picture::Texture(slot)) => {
        if gpu_encoder.is_none() {
          gpu_encoder = sink.encoder.lock().unwrap_or_else(|p| p.into_inner()).clone();
        }
        let Some(encoder) = &gpu_encoder else { continue };
        if sink.stats.keyframe_wanted.swap(false, Ordering::AcqRel) {
          encoder.request_keyframe();
        }
        let result = encoder.encode(*slot);
        sink.stats.encoder_drops.store(encoder.dropped(), Ordering::Relaxed);
        // The encoder has already noted whether the fault was its own (see
        // `mf_encoder::Fault`), which decides whether the stream carries on
        // with FFmpeg encoding.
        if let Err(error) = result {
          sink.fail(error);
          return;
        }
      }
      // The capture publishes the kind of picture its output wants, so a
      // mismatch can only be a bug; skip the frame rather than send garbage.
      #[allow(unreachable_patterns)]
      _ => continue,
    }
    health.record(sink, writing.elapsed());
    sent += 1;
    if sent == 1 {
      log::info!("live window capture: first frame after {:?}", started.elapsed());
    }
  }
}

/// Gives the calling thread a high scheduling priority, so a busy computer
/// doesn't make the frame clock slip by milliseconds: the highest class macOS
/// offers, and "highest" on Windows (what OBS gives its video thread). The
/// thread sleeps between frames, so it takes nothing from the rest.
pub(super) fn prioritise_current_thread() {
  #[cfg(target_os = "macos")]
  {
    extern "C" {
      fn pthread_set_qos_class_self_np(qos_class: u32, relative_priority: i32) -> i32;
    }
    const QOS_CLASS_USER_INTERACTIVE: u32 = 0x21;
    unsafe { pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0) };
  }
  #[cfg(target_os = "windows")]
  {
    use ::windows::Win32::System::Threading::{
      GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST,
    };
    unsafe {
      let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
    }
  }
}

/// Logs, every few seconds, how many new pictures the window delivered (drops
/// toward 0 if the OS stops painting it) and how many frame writes stalled
/// (the encoder or the network falling behind).
struct Health {
  since: Instant,
  published: u64,
  sent: u64,
  slow: u64,
}

impl Health {
  fn new() -> Self {
    Self { since: Instant::now(), published: 0, sent: 0, slow: 0 }
  }

  fn record(&mut self, sink: &Sink, write_time: Duration) {
    self.sent += 1;
    sink.stats.frames_sent.fetch_add(1, Ordering::Relaxed);
    if write_time > SLOW_WRITE {
      self.slow += 1;
      sink.stats.frames_delayed.fetch_add(1, Ordering::Relaxed);
    }
    let elapsed = self.since.elapsed();
    if elapsed < HEALTH_INTERVAL {
      return;
    }
    let published = sink.stats.window_frames.load(Ordering::Relaxed);
    let seconds = elapsed.as_secs_f64();
    let encoder_drops = sink.stats.encoder_drops.load(Ordering::Relaxed);
    log::info!(
      "stream health: {encoder_drops} encoder drops so far, window {:.1} new fps, sent {:.1} fps, {} slow writes, \
       {} upload stalls so far, {} KB handed to the uploader so far",
      (published - self.published) as f64 / seconds,
      self.sent as f64 / seconds,
      self.slow,
      sink.stats.upload_stalls.load(Ordering::Relaxed),
      sink.stats.sent_bytes.load(Ordering::Relaxed) / 1024
    );
    *self = Self { published, ..Self::new() };
  }
}
