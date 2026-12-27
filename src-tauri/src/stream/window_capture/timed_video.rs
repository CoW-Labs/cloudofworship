//! Gives every video frame its own time on the way to FFmpeg.
//!
//! Raw video carries no timestamps, so FFmpeg used to time the stream by
//! counting frames. A computer that managed 30 frames a second on a 60 fps
//! tier then produced half a second of video per second of church: the replay
//! was half as long and played at double speed. Here each frame is wrapped in
//! a minimal Matroska container that says when it belongs, so a slow computer
//! drops frames and the length stays right.
//!
//! Time is counted in ticks of the tier's frame rate (tick 60 is one second in
//! at 60 fps), and the container's clock is set to exactly one tick, so nothing
//! is rounded.

use std::collections::VecDeque;
use std::time::Duration;

const NANOS_PER_SECOND: u128 = 1_000_000_000;

/// Decides which tick of the stream each frame is for, given the time on the
/// clock it shares with the sound (see `stream::clock`).
pub struct FrameClock {
  fps: u32,
  /// The next tick nobody has taken yet.
  next: u64,
  skipped: u64,
}

impl FrameClock {
  pub fn new(fps: u32) -> Self {
    Self { fps: fps.max(1), next: 0, skipped: 0 }
  }

  /// How long after the start the next frame is due.
  pub fn due(&self) -> Duration {
    let nanos = self.next as u128 * NANOS_PER_SECOND / self.fps as u128;
    Duration::from_nanos(nanos as u64)
  }

  /// The tick for a frame sent `elapsed` after the start. When earlier frames
  /// took too long, the ticks they used up are skipped rather than sent late.
  pub fn take(&mut self, elapsed: Duration) -> u64 {
    let now = (elapsed.as_nanos() * self.fps as u128 / NANOS_PER_SECOND) as u64;
    let tick = self.next.max(now);
    self.skipped += tick - self.next;
    self.next = tick + 1;
    tick
  }

  /// Ticks that got no frame because the computer was behind.
  pub fn skipped(&self) -> u64 {
    self.skipped
  }
}

/// The frames inside the encoder, in the order they went in, each with the
/// texture it is read from.
///
/// They are asked to come out in the same order, but a driver can ignore that
/// and hold frames back to compress them against later ones (B-frames). So each
/// is found by the time it comes out with, and one that was overtaken is only
/// given up once several more have come out.
#[derive(Default)]
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub struct PendingFrames {
  frames: VecDeque<PendingFrame>,
  newest: Option<u64>,
}

struct PendingFrame {
  tick: u64,
  texture: usize,
  /// How many later frames have come out before it.
  overtaken: u32,
}

/// A frame that came out of the encoder.
#[derive(Debug, PartialEq)]
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub struct FinishedFrame {
  pub tick: u64,
  /// Frames now given up on: the encoder dropped them.
  pub lost: u64,
  /// It belongs before a frame that already came out.
  pub reordered: bool,
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
impl PendingFrames {
  /// More than any hardware encoder reorders (NVENC, the deepest, holds four).
  const DEEPEST_REORDER: u32 = 8;

  pub fn push(&mut self, tick: u64, texture: usize) {
    self.frames.push_back(PendingFrame { tick, texture, overtaken: 0 });
  }

  /// Whether the encoder may still be reading `texture`.
  pub fn uses(&self, texture: usize) -> bool {
    self.frames.iter().any(|frame| frame.texture == texture)
  }

  /// The frame that just came out. `reported` is the time the encoder put on
  /// it; a driver that doesn't pass times through gets the oldest frame.
  /// `None` if the encoder wasn't working on anything.
  pub fn finish(&mut self, reported: Option<u64>) -> Option<FinishedFrame> {
    let at = reported
      .and_then(|tick| self.frames.iter().position(|frame| frame.tick == tick))
      .unwrap_or(0);
    let tick = self.frames.remove(at)?.tick;
    self.frames.iter_mut().take(at).for_each(|frame| frame.overtaken += 1);
    let before = self.frames.len();
    self.frames.retain(|frame| frame.overtaken <= Self::DEEPEST_REORDER);
    let lost = (before - self.frames.len()) as u64;
    let reordered = self.newest.is_some_and(|newest| tick < newest);
    self.newest = self.newest.max(Some(tick));
    Some(FinishedFrame { tick, lost, reordered })
  }
}

/// Asks for a keyframe every two seconds of stream. The encoder counts frames,
/// so with frames skipped its own keyframes come too far apart.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub struct KeyframeTimer {
  interval: u64,
  last: u64,
  since: u64,
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
impl KeyframeTimer {
  pub fn new(interval: u32) -> Self {
    Self { interval: interval.max(1) as u64, last: 0, since: 0 }
  }

  /// Whether the frame at `tick` has to be made a keyframe. `asked` is true
  /// when something else already wants one.
  pub fn wants(&mut self, tick: u64, asked: bool) -> bool {
    let own = self.since >= self.interval;
    let overdue = !own && tick - self.last >= self.interval;
    if own || overdue || asked {
      self.last = tick;
      self.since = 0;
    }
    self.since += 1;
    overdue || asked
  }
}

/// What the frames are.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Format {
  H264,
  Hevc,
  /// Packed NV12 (Windows' FFmpeg encoding).
  #[cfg_attr(target_os = "macos", allow(dead_code))]
  Nv12,
  /// Packed BGRA (macOS's FFmpeg encoding).
  #[cfg_attr(target_os = "windows", allow(dead_code))]
  Bgra,
}

/// What opens the stream: written once, before the first frame.
pub fn stream_header(format: Format, width: u32, height: u32, fps: u32) -> Vec<u8> {
  let tick_nanos = (NANOS_PER_SECOND as u64 + fps as u64 / 2) / fps.max(1) as u64;
  let (codec, four_cc): (&str, Option<&[u8]>) = match format {
    Format::H264 => ("V_MPEG4/ISO/AVC", None),
    Format::Hevc => ("V_MPEGH/ISO/HEVC", None),
    Format::Nv12 => ("V_UNCOMPRESSED", Some(b"NV12")),
    Format::Bgra => ("V_UNCOMPRESSED", Some(b"BGRA")),
  };

  let mut video = Vec::new();
  number(&mut video, &[0xB0], width as u64); // PixelWidth
  number(&mut video, &[0xBA], height as u64); // PixelHeight
  if let Some(four_cc) = four_cc {
    element(&mut video, &[0x2E, 0xB5, 0x24], four_cc); // ColourSpace
  }

  let mut track = Vec::new();
  number(&mut track, &[0xD7], 1); // TrackNumber
  number(&mut track, &[0x73, 0xC5], 1); // TrackUID
  number(&mut track, &[0x83], 1); // TrackType: video
  number(&mut track, &[0x9C], 0); // FlagLacing
  element(&mut track, &[0x86], codec.as_bytes()); // CodecID
  number(&mut track, &[0x23, 0xE3, 0x83], tick_nanos); // DefaultDuration
  element(&mut track, &[0xE0], &video);

  let mut info = Vec::new();
  number(&mut info, &[0x2A, 0xD7, 0xB1], tick_nanos); // TimestampScale: one tick
  element(&mut info, &[0x4D, 0x80], b"cow"); // MuxingApp
  element(&mut info, &[0x57, 0x41], b"cow"); // WritingApp

  let mut ebml = Vec::new();
  number(&mut ebml, &[0x42, 0x86], 1); // EBMLVersion
  number(&mut ebml, &[0x42, 0xF7], 1); // EBMLReadVersion
  number(&mut ebml, &[0x42, 0xF2], 4); // EBMLMaxIDLength
  number(&mut ebml, &[0x42, 0xF3], 8); // EBMLMaxSizeLength
  element(&mut ebml, &[0x42, 0x82], b"matroska"); // DocType
  number(&mut ebml, &[0x42, 0x87], 4); // DocTypeVersion
  number(&mut ebml, &[0x42, 0x85], 2); // DocTypeReadVersion

  let mut out = Vec::new();
  element(&mut out, &[0x1A, 0x45, 0xDF, 0xA3], &ebml);
  // Segment of unknown length: the stream has no end yet.
  out.extend_from_slice(&[0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
  element(&mut out, &[0x15, 0x49, 0xA9, 0x66], &info);
  let mut tracks = Vec::new();
  element(&mut tracks, &[0xAE], &track);
  element(&mut out, &[0x16, 0x54, 0xAE, 0x6B], &tracks);
  out
}

/// What goes right before a frame of `length` bytes that belongs at `tick`.
pub fn frame_header(tick: u64, keyframe: bool, length: usize) -> Vec<u8> {
  const BLOCK_HEADER: usize = 4;
  let mut timestamp = Vec::new();
  number(&mut timestamp, &[0xE7], tick);
  let block = BLOCK_HEADER + length;

  let mut out = Vec::with_capacity(48);
  // One cluster per frame, so a time never has to be split in two.
  out.extend_from_slice(&[0x1F, 0x43, 0xB6, 0x75]);
  size(&mut out, timestamp.len() + 1 + SIZE_BYTES + block);
  out.extend_from_slice(&timestamp);
  out.push(0xA3); // SimpleBlock
  size(&mut out, block);
  // Track 1, at the cluster's own time.
  out.extend_from_slice(&[0x81, 0, 0, if keyframe { 0x80 } else { 0 }]);
  out
}

const SIZE_BYTES: usize = 8;

fn size(out: &mut Vec<u8>, length: usize) {
  out.extend_from_slice(&(length as u64 | 1 << 56).to_be_bytes());
}

fn element(out: &mut Vec<u8>, id: &[u8], body: &[u8]) {
  out.extend_from_slice(id);
  size(out, body.len());
  out.extend_from_slice(body);
}

fn number(out: &mut Vec<u8>, id: &[u8], value: u64) {
  element(out, id, &value.to_be_bytes());
}

#[cfg(test)]
mod tests {
  use super::*;

  /// Runs the clock against an encoder that needs `cost` per frame and returns
  /// the frames sent and the length of the video they make.
  fn run(fps: u32, cost: Duration, length: Duration) -> (u64, f64) {
    let mut clock = FrameClock::new(fps);
    let (mut now, mut sent, mut last) = (Duration::ZERO, 0, 0);
    loop {
      now = now.max(clock.due());
      if now >= length {
        break;
      }
      last = clock.take(now);
      now += cost;
      sent += 1;
    }
    (sent, (last + 1) as f64 / fps as f64)
  }

  #[test]
  fn a_healthy_computer_sends_every_frame() {
    let (sent, seconds) = run(60, Duration::from_millis(5), Duration::from_secs(60));
    assert_eq!(sent, 3600);
    assert!((seconds - 60.0).abs() < 0.05);
  }

  #[test]
  fn a_slow_computer_sends_fewer_frames_but_the_full_length() {
    for cost in [20, 33, 50, 200] {
      let (sent, seconds) = run(60, Duration::from_millis(cost), Duration::from_secs(60));
      assert!(sent < 3600, "{cost} ms");
      assert!((seconds - 60.0).abs() < 0.25, "{cost} ms per frame made {seconds}s of video");
    }
  }

  #[test]
  fn ticks_never_repeat_or_run_backwards() {
    let mut clock = FrameClock::new(60);
    let ticks: Vec<u64> =
      [0, 0, 17, 20, 500, 501, 517].map(|ms| clock.take(Duration::from_millis(ms))).into();
    assert!(ticks.windows(2).all(|pair| pair[1] > pair[0]), "{ticks:?}");
    assert_eq!(clock.skipped(), ticks.last().unwrap() + 1 - ticks.len() as u64);
  }

  #[test]
  fn a_stalled_picture_comes_back_at_the_right_time() {
    let mut clock = FrameClock::new(60);
    assert_eq!(clock.take(Duration::ZERO), 0);
    assert_eq!(clock.take(Duration::from_secs(6)), 360);
    assert_eq!(clock.take(clock.due()), 361);
  }

  /// Puts `ticks` in and takes `out` out, returning the ticks handed back, how
  /// many were lost and whether any were out of order.
  fn encode(ticks: &[u64], out: &[u64]) -> (Vec<u64>, u64, bool) {
    let mut pending = PendingFrames::default();
    ticks.iter().for_each(|&tick| pending.push(tick, 0));
    let done: Vec<_> = out.iter().map(|&tick| pending.finish(Some(tick)).expect("a frame")).collect();
    let lost = done.iter().map(|frame| frame.lost).sum();
    (done.iter().map(|frame| frame.tick).collect(), lost, done.iter().any(|frame| frame.reordered))
  }

  #[test]
  fn frames_out_of_order_keep_their_own_ticks() {
    let ticks = [0, 1, 2, 3, 4, 5];
    assert_eq!(encode(&ticks, &[0, 2, 1, 3, 4, 5]), (vec![0, 2, 1, 3, 4, 5], 0, true));
    assert_eq!(encode(&ticks, &[0, 4, 2, 1, 3, 5]), (vec![0, 4, 2, 1, 3, 5], 0, true));
    assert_eq!(encode(&ticks, &ticks), (ticks.to_vec(), 0, false));
  }

  #[test]
  fn a_dropped_frame_is_given_up_after_a_while() {
    let ticks: Vec<u64> = (0..20).collect();
    let out: Vec<u64> = ticks.iter().copied().filter(|&tick| tick != 3).collect();
    assert_eq!(encode(&ticks, &out), (out.clone(), 1, false));
  }

  #[test]
  fn a_driver_with_its_own_times_gets_the_oldest_frame() {
    // It counts 0, 1, 2 although frames were skipped.
    let mut pending = PendingFrames::default();
    [0, 5, 9].into_iter().for_each(|tick| pending.push(tick, 0));
    let ticks: Vec<u64> = (0..3).map(|time| pending.finish(Some(time)).unwrap().tick).collect();
    assert_eq!(ticks, [0, 5, 9]);
    assert_eq!(pending.finish(None), None);
  }

  #[test]
  fn a_texture_stays_in_use_until_its_own_frame_is_out() {
    let mut pending = PendingFrames::default();
    (0..3).for_each(|tick| pending.push(tick, tick as usize));
    pending.finish(Some(0));
    pending.finish(Some(2));
    assert!(pending.uses(1), "overtaken, but still being read");
    assert!(!pending.uses(0) && !pending.uses(2));
    // The same picture sent twice is free only after both.
    pending.push(3, 2);
    pending.push(4, 2);
    pending.finish(Some(4));
    assert!(pending.uses(2));
  }

  #[test]
  fn keyframes_are_only_forced_when_frames_were_skipped() {
    let mut steady = KeyframeTimer::new(120);
    assert!((0..1000).all(|tick| !steady.wants(tick, false)));

    let mut skipping = KeyframeTimer::new(120);
    let forced: Vec<u64> = (0..600).step_by(2).filter(|&tick| skipping.wants(tick, false)).collect();
    assert_eq!(forced, [120, 240, 360, 480]);

    let mut asked = KeyframeTimer::new(120);
    assert!(asked.wants(10, true));
  }
}
