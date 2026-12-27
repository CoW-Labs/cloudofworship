//! Captures the live output window's own pixels by its native window handle,
//! so going live needs no picker. The app creates that window, so it asks the
//! OS for exactly that window instead of guessing by title or size. A window
//! capture reads the window's own surface rather than the composited screen,
//! so desktop switches and overlapping windows don't reach the stream.
//!
//! The per-OS part (`macos`: ScreenCaptureKit, `windows`: Windows Graphics
//! Capture) only finds the window and publishes frames of the target size into
//! a shared slot. Frames arrive only when content changes; the shared pacer
//! here re-sends the latest one at the tier's steady frame rate, stamped with
//! its time on the clock (see `timed_video`), to one of two outputs:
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

use super::clock::StreamClock;
use super::quality::Codec;
use super::{Counters, StreamQuality};
use speed_checks::SpeedChecks;
use timed_video::{FrameClock, Format};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
use macos as platform;
#[cfg(target_os = "macos")]
mod vt_encoder;
mod speed_checks;
mod timed_video;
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
  /// The clock shared with the sound.
  clock: Arc<StreamClock>,
  /// Extra time each frame takes, by its number, to stand in for a slow or
  /// stalled computer.
  #[cfg(test)]
  frame_cost: Box<dyn Fn(u64) -> Duration + Send + Sync>,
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

/// One encoded frame on its way to FFmpeg.
struct EncodedFrame {
  tick: u64,
  keyframe: bool,
  data: Vec<u8>,
}

/// The container format for what an in-process encoder produces.
fn encoded_format(codec: Codec) -> Format {
  match codec {
    Codec::H264 => Format::H264,
    Codec::Hevc => Format::Hevc,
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

/// Who wants to know whether a tier can be sustained.
#[derive(Clone, Copy, PartialEq)]
pub enum Ask {
  /// Only what is already known; nothing is measured. For when a stream is
  /// running, or the app is just opening.
  Remembered,
  /// The pre-flight check, which gives way to anything newer.
  Preflight,
  /// A stream that is about to start.
  Stream,
}

/// `quality`, or the same picture at 30 fps when this computer's encoder is too
/// slow for 60. Better a steady 30 than a 60 that keeps dropping frames. The
/// answer is remembered.
pub fn sustainable(app: &AppHandle, quality: StreamQuality, ask: Ask) -> StreamQuality {
  type Key = (u32, u32, &'static str, bool);
  static CHECKS: SpeedChecks<Key> = SpeedChecks::new();
  if quality.fps <= 30 {
    // Nothing to measure, and no reason to share the encoder with a check for
    // something else.
    if ask == Ask::Stream {
      CHECKS.cancel();
    }
    return quality;
  }
  let (width, height) = platform::output_size(app, quality);
  let key = || (width, height, quality.id, hardware_encoder_usable());
  let fast = match ask {
    Ask::Remembered => CHECKS.known(&key()),
    _ => CHECKS.check(key(), ask == Ask::Stream, |cancel| {
      let started = Instant::now();
      let fast = platform::keeps_up(width, height, quality, cancel).or_else(|| {
        if cancel.load(Ordering::Acquire) { None } else { super::ffmpeg_keeps_up(width, height, quality, cancel) }
      });
      let answer = match fast {
        Some(true) => "fast enough",
        Some(false) => "too slow, using 30 fps",
        None => "no longer needed",
      };
      log::info!(
        "stream: speed check for {width}x{height} @ {} fps: {answer} (took {} ms)",
        quality.fps,
        started.elapsed().as_millis()
      );
      // If the GPU encoder just turned out broken, this is already the answer
      // for streams without it.
      if let Some(fast) = fast {
        CHECKS.remember(key(), fast);
      }
      fast
    }),
  };
  // Not measured: take the operator at their word.
  if fast == Some(false) { quality.at_30_fps() } else { quality }
}

/// Whether streams started now would try the in-process GPU encoder.
fn hardware_encoder_usable() -> bool {
  #[cfg(target_os = "windows")]
  {
    mf_encoder::usable()
  }
  #[cfg(not(target_os = "windows"))]
  {
    true
  }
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
  clock: Arc<StreamClock>,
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
    clock,
    #[cfg(test)]
    frame_cost: Box::new(|_| Duration::ZERO),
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

/// Writes the latest frame at the tier's rate (repeating it while the slide is
/// static), so the encoder sees steady video. Every frame carries its time on
/// the clock, so a computer that falls behind skips frames and stays in step
/// with the audio, and the stream keeps its real length.
fn pace(sink: &Sink, output: Output) {
  let started = Instant::now();
  // Restarted with the first picture, which opens the stream at zero.
  let mut opened = sink.clock.running();
  let mut ticks = FrameClock::new(sink.fps);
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
    if let Some(wait) = ticks.due().checked_sub(sink.clock.running().saturating_sub(opened)) {
      std::thread::sleep(wait);
    }
    let mut tick = ticks.take(sink.clock.running().saturating_sub(opened));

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
    let kbps = sink.stats.wanted_video_kbps.swap(0, Ordering::AcqRel);
    if kbps > 0 {
      let changed = match &output {
        #[cfg(target_os = "macos")]
        Output::Hardware(encoder, _) => encoder.set_bitrate(kbps),
        #[cfg(target_os = "windows")]
        Output::Gpu => match &gpu_encoder {
          Some(encoder) => encoder.set_bitrate(kbps),
          None => Err("the encoder isn't running yet".into()),
        },
        Output::Pipe(_) => Err("FFmpeg can't change it while encoding".into()),
      };
      match changed {
        Ok(()) => {
          let before = sink.stats.video_kbps.swap(kbps, Ordering::AcqRel);
          log::info!("stream: video bitrate {before} -> {kbps} kbps to match the upload");
        }
        Err(error) => {
          log::warn!("stream: the video bitrate can't be changed while live ({error})");
          sink.stats.bitrate_fixed.store(true, Ordering::Release);
        }
      }
    }
    let writing = Instant::now();
    if sent == 0 {
      opened = sink.clock.running();
      ticks = FrameClock::new(sink.fps);
      tick = ticks.take(Duration::ZERO);
    }
    match (&output, &picture) {
      (Output::Pipe(input), Picture::Packed(frame)) => {
        let mut slot = input.lock().unwrap_or_else(|p| p.into_inner());
        let Some(stdin) = slot.as_mut() else { return };
        let mut header = Vec::new();
        if sent == 0 {
          let format = if cfg!(target_os = "windows") { Format::Nv12 } else { Format::Bgra };
          header = timed_video::stream_header(format, sink.width, sink.height, sink.fps);
        }
        header.extend(timed_video::frame_header(tick, true, frame.len()));
        if stdin.write_all(&header).and_then(|_| stdin.write_all(frame)).is_err() {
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
        let result = encoder.encode(frame, tick);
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
        let result = encoder.encode(*slot, tick);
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
    #[cfg(test)]
    std::thread::sleep((sink.frame_cost)(sent));
    health.record(sink, writing.elapsed(), ticks.skipped());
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

  fn record(&mut self, sink: &Sink, write_time: Duration, skipped: u64) {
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
      "stream health: {encoder_drops} encoder drops so far, window {:.1} new fps, sent {:.1} fps, {skipped} frames skipped so far, {} slow writes, \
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

/// Runs the real pacer, encoder and FFmpeg command for a while, with a steady
/// tone in place of the mixer, and checks how long the stream that comes out is.
#[cfg(all(test, target_os = "macos"))]
mod tests {
  use super::super::bitrate::BitrateControl;
  use super::super::stats::UploadWatch;
  use super::super::uplink::Uplink;
  use super::super::{ffmpeg_command, window_encoder_args};
  use super::*;
  use std::net::TcpListener;
  use std::process::Stdio;

  const LENGTH: Duration = Duration::from_secs(25);

  struct Made {
    video: Vec<f64>,
    audio: Vec<f64>,
    keyframes: Vec<f64>,
  }

  /// An upload of a set speed between FFmpeg and the file, with the queue and
  /// the bitrate control a live stream has.
  struct Link {
    kbps: f64,
    drops: AtomicU64,
    lowest_kbps: AtomicU64,
  }

  impl Link {
    /// Carries FFmpeg's output to `path` until it ends.
    fn carry(&self, mut encoded: std::process::ChildStdout, path: &std::path::Path, stats: &Counters, top: u32) {
      use std::io::Read;
      let queue = Uplink::new((top + 128) as usize * 1000 / 8 * 6);
      let mut watch = UploadWatch {
        control: BitrateControl::new(top),
        queue: queue.clone(),
        restart: Box::new(|_| panic!("this encoder can change its bitrate")),
      };
      let mut file = std::fs::File::create(path).unwrap();
      let done = AtomicBool::new(false);
      std::thread::scope(|scope| {
        scope.spawn(|| {
          let started = Instant::now();
          let mut sent = 0u64;
          while let Some(chunk) = queue.pop() {
            file.write_all(&chunk).unwrap();
            sent += chunk.len() as u64;
            stats.sent_bytes.store(sent, Ordering::Relaxed);
            let due = Duration::from_secs_f64(sent as f64 * 8.0 / 1000.0 / self.kbps);
            std::thread::sleep(due.saturating_sub(started.elapsed()));
          }
        });
        scope.spawn(|| {
          let started = Instant::now();
          while !done.load(Ordering::Acquire) {
            std::thread::sleep(Duration::from_secs(1));
            watch.check(stats, started.elapsed().as_secs_f64(), stats.sent_bytes.load(Ordering::Relaxed));
            self.lowest_kbps.fetch_min(stats.video_kbps.load(Ordering::Relaxed) as u64, Ordering::Relaxed);
          }
        });
        let mut buffer = vec![0u8; 64 * 1024];
        while let Ok(read @ 1..) = encoded.read(&mut buffer) {
          if queue.push(&buffer[..read]).is_some() {
            self.drops.fetch_add(1, Ordering::Relaxed);
          }
        }
        done.store(true, Ordering::Release);
        queue.close();
      });
    }
  }

  fn stream(name: &str, hardware: bool, frame_cost: impl Fn(u64) -> Duration + Send + Sync + 'static) -> Made {
    stream_over(None, LENGTH, name, hardware, frame_cost)
  }

  fn stream_over(
    link: Option<&Link>,
    length: Duration,
    name: &str,
    hardware: bool,
    frame_cost: impl Fn(u64) -> Duration + Send + Sync + 'static,
  ) -> Made {
    let quality = StreamQuality::by_id(Some("1080p60"));
    let (width, height) = (1280, 720);
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let path = std::env::temp_dir().join(format!("cow-stream-length-{name}.ts"));
    let mut ffmpeg = ffmpeg_command()
      .args(window_encoder_args(hardware, quality, None, Some(port)))
      .stdin(Stdio::piped())
      .stdout(if link.is_some() { Stdio::piped() } else { std::fs::File::create(&path).unwrap().into() })
      .stderr(Stdio::null())
      .spawn()
      .unwrap();
    let input = Arc::new(Mutex::new(ffmpeg.stdin.take()));
    let stop = Arc::new(AtomicBool::new(false));
    let fail: FailHandler = Arc::new(|message| panic!("{message}"));
    let clock = Arc::new(StreamClock::new());
    let sink = Sink {
      width,
      height,
      fps: quality.fps,
      hardware,
      latest: Arc::default(),
      generation: AtomicU64::new(0),
      spare: Mutex::new(None),
      stop: stop.clone(),
      fail: fail.clone(),
      rejected: Arc::default(),
      stats: Arc::default(),
      clock: clock.clone(),
      frame_cost: Box::new(frame_cost),
    };
    let output = if hardware {
      let encoder = Arc::new(vt_encoder::VtEncoder::new(width, height, quality).unwrap());
      encoder.attach(input.clone(), fail).unwrap();
      Output::Hardware(encoder, platform::new_encoder_pool(width, height).unwrap())
    } else {
      Output::Pipe(input.clone())
    };
    let surfaces = match link {
      // Pictures that a lower bitrate can hold.
      Some(_) => (0..24)
        .map(|step| vt_encoder::tests::service_like_surface(width as usize, height as usize, step))
        .collect(),
      None => platform::moving_pictures(width, height).unwrap(),
    };
    sink.stats.video_kbps.store(quality.video_kbps, Ordering::Relaxed);
    std::thread::scope(|scope| {
      if let Some(link) = link {
        let encoded = ffmpeg.stdout.take().unwrap();
        let (path, stats) = (&path, &sink.stats);
        scope.spawn(move || link.carry(encoded, path, stats, quality.video_kbps));
      }
      let audio_stop = stop.clone();
      scope.spawn(move || {
        let (mut encoder, _) = listener.accept().unwrap();
        // Timed the way the mixer is.
        let opened = clock.running();
        let slice = [0.1f32; 960].map(f32::to_le_bytes).concat();
        let mut slices = 0;
        while !audio_stop.load(Ordering::Acquire) {
          std::thread::sleep(Duration::from_millis(slices * 10).saturating_sub(clock.running() - opened));
          if encoder.write_all(&slice).is_err() {
            break;
          }
          slices += 1;
        }
      });
      let pictures_stop = stop.clone();
      let sink = &sink;
      scope.spawn(move || {
        for turn in 0usize.. {
          if pictures_stop.load(Ordering::Acquire) {
            break;
          }
          if hardware {
            sink.publish_surface(surfaces[turn % surfaces.len()].clone());
          } else {
            sink.publish(vec![(turn * 40) as u8; (width * height * 4) as usize]);
          }
          std::thread::sleep(Duration::from_millis(16));
        }
      });
      let pacer = scope.spawn(move || pace(sink, output));
      std::thread::sleep(length);
      stop.store(true, Ordering::Release);
      pacer.join().unwrap();
      input.lock().unwrap().take();
    });
    assert!(ffmpeg.wait().unwrap().success(), "{name}: FFmpeg failed");

    let times = |stream: &str, keyframes: bool| {
      let out = std::process::Command::new("ffprobe")
        .args(["-v", "error", "-select_streams", stream, "-show_entries", "packet=pts_time,flags"])
        .args(["-of", "csv=p=0"])
        .arg(&path)
        .output()
        .expect("ffprobe on PATH");
      String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter(|line| !keyframes || line.contains('K'))
        .filter_map(|line| line.split(',').next()?.parse().ok())
        .collect::<Vec<f64>>()
    };
    Made { video: times("v:0", false), audio: times("a:0", false), keyframes: times("v:0", true) }
  }

  fn check(name: &str, hardware: bool, frame_cost: u64, frames: std::ops::Range<usize>) {
    let made = stream(name, hardware, move |_| Duration::from_millis(frame_cost));
    judge(name, made, frames, 3.0);
  }

  /// 1080p60's bitrate on an upload of 4.3 Mbps, which used to lose six seconds
  /// out of every eleven. Runs for as long as the first backlog needs to drain.
  /// `cargo test --lib a_slow_upload_reaches -- --ignored --nocapture`
  #[test]
  #[ignore = "needs a Mac hardware encoder and ffprobe"]
  fn a_slow_upload_reaches_viewers_whole() {
    let link = Link { kbps: 4_300.0, drops: AtomicU64::new(0), lowest_kbps: AtomicU64::new(u64::MAX) };
    let length = Duration::from_secs(45);
    let made = stream_over(Some(&link), length, "slow-upload", true, |_| Duration::ZERO);
    let widest = made.video.windows(2).map(|pair| pair[1] - pair[0]).fold(0.0, f64::max);
    let video = made.video.last().unwrap() - made.video[0];
    let audio = made.audio.last().unwrap() - made.audio[0];
    let (drops, lowest) = (link.drops.into_inner(), link.lowest_kbps.into_inner());
    println!("video {video:.1}s, audio {audio:.1}s of {length:?}, widest gap {widest:.2}s, {drops} drops, down to {lowest} kbps");
    assert_eq!(drops, 0);
    assert!(lowest < 4_300);
    assert!(widest < 0.2);
    assert!(video > 42.0 && (video - audio).abs() < 1.0);
  }

  /// Six seconds in, the picture alone stands still for six seconds.
  fn check_stall(name: &str, hardware: bool) {
    let made = stream(name, hardware, |frame| Duration::from_secs(if frame == 360 { 6 } else { 0 }));
    judge(name, made, 1090..1160, 7.0);
  }

  fn judge(name: &str, made: Made, frames: std::ops::Range<usize>, keyframe_gap: f64) {
    let span = |times: &[f64]| times.last().unwrap() - times[0];
    let widest = |times: &[f64]| times.windows(2).map(|w| w[1] - w[0]).fold(0.0, f64::max);
    println!(
      "{name}: {} frames, video {:.2}s, audio {:.2}s, starts {:.2}s apart, ends {:.2}s apart, \
       widest frame gap {:.3}s, widest keyframe gap {:.2}s",
      made.video.len(),
      span(&made.video),
      span(&made.audio),
      (made.video[0] - made.audio[0]).abs(),
      (made.video.last().unwrap() - made.audio.last().unwrap()).abs(),
      widest(&made.video),
      widest(&made.keyframes),
    );
    let length = LENGTH.as_secs_f64();
    assert!((span(&made.video) - length).abs() < 1.0, "{name}: the video is the wrong length");
    assert!((span(&made.audio) - length).abs() < 1.0, "{name}: the audio is the wrong length");
    assert!(made.video.windows(2).all(|w| w[1] > w[0]), "{name}: time ran backwards");
    assert!(frames.contains(&made.video.len()), "{name}: {} frames", made.video.len());
    // YouTube wants one every four seconds at most.
    assert!(widest(&made.keyframes) < keyframe_gap, "{name}: keyframes are too far apart");
  }

  /// `cargo test --lib keeps_its_length -- --ignored --nocapture`
  #[test]
  #[ignore = "needs a Mac hardware encoder and ffprobe"]
  fn gpu_stream_keeps_its_length() {
    std::thread::scope(|scope| {
      scope.spawn(|| check("gpu-healthy", true, 0, 1450..1510));
      scope.spawn(|| check("gpu-half-speed", true, 33, 500..800));
      scope.spawn(|| check("gpu-very-slow", true, 120, 150..230));
      scope.spawn(|| check_stall("gpu-stalled", true));
    });
  }

  /// What the speed check says about this Mac, and how long it takes to say it.
  #[test]
  #[ignore = "measures this computer's encoders"]
  fn speed_check() {
    for (tier, width, height) in [("1080p60", 1920, 1080), ("2160p60", 3840, 2160)] {
      let quality = StreamQuality::by_id(Some(tier));
      let started = Instant::now();
      let cancel = Arc::new(AtomicBool::new(false));
      let gpu = platform::keeps_up(width, height, quality, &cancel);
      let gpu_took = started.elapsed();
      let started = Instant::now();
      let ffmpeg = super::super::ffmpeg_keeps_up(width, height, quality, &cancel);
      println!("{tier}: GPU {gpu:?} in {gpu_took:?}, FFmpeg {ffmpeg:?} in {:?}", started.elapsed());
    }
    // How soon a check that is no longer wanted gets out of the way.
    let quality = StreamQuality::by_id(Some("2160p60"));
    for gpu in [true, false] {
      let cancel = Arc::new(AtomicBool::new(false));
      let asked = std::thread::scope(|scope| {
        let check = scope.spawn(|| {
          if gpu {
            platform::keeps_up(3840, 2160, quality, &cancel)
          } else {
            super::super::ffmpeg_keeps_up(3840, 2160, quality, &cancel)
          }
        });
        std::thread::sleep(Duration::from_millis(500));
        cancel.store(true, Ordering::Release);
        let asked = Instant::now();
        assert_eq!(check.join().unwrap(), None);
        asked.elapsed()
      });
      println!("cancelled 4K60 check ({}) stopped in {asked:?}", if gpu { "GPU" } else { "FFmpeg" });
      assert!(asked < Duration::from_millis(400));
    }
  }

  #[test]
  #[ignore = "needs a Mac hardware encoder and ffprobe"]
  fn ffmpeg_stream_keeps_its_length() {
    std::thread::scope(|scope| {
      scope.spawn(|| check("ffmpeg-healthy", false, 0, 1450..1510));
      scope.spawn(|| check("ffmpeg-half-speed", false, 33, 500..800));
      scope.spawn(|| check_stall("ffmpeg-stalled", false));
    });
  }
}
