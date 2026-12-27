//! Matches the video bitrate to what the upload can carry.
//!
//! An upload slower than the stream used to fill the uplink queue over and
//! over, and each time six seconds of the service were thrown away. This looks
//! at the queue once a second instead: when it keeps growing, the encoder is
//! told to produce less than the network is moving, so the queue drains and
//! nothing is lost. Once the connection has been calm for a while the bitrate
//! goes back up in steps, and steps that turn out too high are tried less often.
//!
//! Only decisions are made here. The pacer changes the encoder's bitrate; an
//! encoder that can't change it while running is restarted at the lower one.

use std::collections::VecDeque;

use super::quality::AUDIO_KBPS;

/// The least video worth sending. Slides stay readable at this rate.
const FLOOR_KBPS: u32 = 800;
/// Queue fill (of its six seconds) that counts as falling behind.
const BEHIND: f64 = 0.25;
/// The same for an encoder that has to be restarted. That costs viewers a short
/// gap and the bitrate never goes back up, so a dip in the Wi-Fi mustn't cause
/// it: only an upload that has been behind for this many seconds on end.
const BEHIND_FIXED: f64 = 0.5;
const PATIENCE: f64 = 30.0;
/// Readings of an empty queue that end a run of being behind. One alone may be
/// the backlog having just been dropped.
const CAUGHT_UP: u32 = 3;
/// Queue fill that counts as keeping up.
const CALM: f64 = 0.03;
/// How much of the measured upload to use, so the queue can drain.
const HEADROOM: f64 = 0.8;
/// The smallest step down worth making.
const STEP_DOWN: f64 = 0.85;
const STEP_UP: f64 = 1.2;
/// Below this, with more waiting to go, the network is out, not slow. No bitrate
/// would get through, and it says nothing about what will when it returns.
const OUTAGE_KBPS: f64 = 100.0;
/// Output this far above the bitrate asked for means the encoder ignored it.
/// Encoders may burst to 1.5x.
const IGNORED: f64 = 1.6;
/// Seconds measured over, and seconds to let a change show before the next.
const WINDOW: usize = 3;
const SETTLE: u32 = 5;
/// Seconds of calm before trying a higher bitrate.
const RAISE_AFTER: u32 = 30;
const RAISE_AFTER_MAX: u32 = 600;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
  /// Tell the encoder to use this many kbps of video.
  Set(u32),
  /// The encoder can't change its bitrate: restart it at this one.
  Restart(u32),
}

/// Totals since the stream started, read once a second.
#[derive(Clone, Copy)]
pub struct Reading {
  pub seconds: f64,
  /// How full the uplink queue is, 0 to 1.
  pub fill: f64,
  /// Bytes the encoder has produced.
  pub produced: u64,
  /// Bytes the network has taken.
  pub sent: u64,
}

fn kbps(from: u64, to: u64, seconds: f64) -> f64 {
  to.saturating_sub(from) as f64 * 8.0 / 1000.0 / seconds.max(0.001)
}

impl Reading {
  fn sent_kbps_since(&self, earlier: &Reading) -> f64 {
    kbps(earlier.sent, self.sent, self.seconds - earlier.seconds)
  }
}

pub struct BitrateControl {
  top_kbps: u32,
  readings: VecDeque<Reading>,
  /// Readings left before the last change can be judged.
  settling: u32,
  calm: u32,
  raise_after: u32,
  /// Readings since the bitrate last went up, until it next goes down.
  since_raise: Option<u32>,
  /// The encoder took a new bitrate and carried on as before.
  ignored: bool,
  /// The first reading of the current run of being behind.
  behind_since: Option<Reading>,
}

impl BitrateControl {
  pub fn new(top_kbps: u32) -> Self {
    Self {
      top_kbps,
      readings: VecDeque::with_capacity(WINDOW + 1),
      settling: SETTLE,
      calm: 0,
      raise_after: RAISE_AFTER,
      since_raise: None,
      ignored: false,
      behind_since: None,
    }
  }

  /// What to do now, if anything. `current_kbps` is the video bitrate in use,
  /// and `fixed` means the encoder has refused to change it.
  pub fn step(&mut self, reading: Reading, current_kbps: u32, fixed: bool) -> Option<Action> {
    self.readings.push_back(reading);
    if self.readings.len() > WINDOW + 1 {
      self.readings.pop_front();
    }
    self.settling = self.settling.saturating_sub(1);
    self.since_raise = self.since_raise.map(|n| n + 1);
    self.calm = if reading.fill <= CALM { self.calm + 1 } else { 0 };
    if self.calm >= CAUGHT_UP {
      self.behind_since = None;
    } else if self.calm == 0 && self.behind_since.is_none() {
      self.behind_since = Some(reading);
    }
    if self.readings.len() <= WINDOW {
      return None;
    }

    let first = self.readings[0];
    let sent = reading.sent_kbps_since(&first);
    let produced = kbps(first.produced, reading.produced, reading.seconds - first.seconds);
    if sent < OUTAGE_KBPS.min(produced / 2.0) {
      // Start afresh once data moves again.
      self.settling = SETTLE;
      self.calm = 0;
      self.behind_since = None;
      return None;
    }
    if self.settling > 0 {
      return None;
    }
    let current_total = (current_kbps + AUDIO_KBPS) as f64;

    let growing = reading.fill > first.fill;
    if growing && reading.fill >= BEHIND && produced > current_total * IGNORED {
      self.ignored = true;
    }
    let fixed = fixed || self.ignored;
    if growing && reading.fill >= if fixed { BEHIND_FIXED } else { BEHIND } {
      let total = if fixed {
        // Judged over the whole run, and worth getting right the first time.
        let since = self.behind_since.filter(|since| reading.seconds - since.seconds >= PATIENCE)?;
        reading.sent_kbps_since(&since) * HEADROOM
      } else {
        (sent * HEADROOM).min(current_total * STEP_DOWN).max(current_total / 2.0)
      };
      let floor = FLOOR_KBPS.min(self.top_kbps);
      let video = (total as u32).saturating_sub(AUDIO_KBPS).max(floor);
      if video >= current_kbps && !self.ignored {
        return None; // Already as low as it goes.
      }
      // A raise that didn't last: wait longer before the next.
      match self.since_raise.take() {
        Some(held) if held < RAISE_AFTER_MAX => {
          self.raise_after = (self.raise_after * 2).min(RAISE_AFTER_MAX)
        }
        Some(_) => self.raise_after = RAISE_AFTER,
        None => {}
      }
      self.settling = SETTLE;
      return Some(if fixed { Action::Restart(video) } else { Action::Set(video) });
    }

    if !fixed && current_kbps < self.top_kbps && self.calm >= self.raise_after {
      self.calm = 0;
      self.settling = SETTLE;
      self.since_raise = Some(0);
      return Some(Action::Set(((current_kbps as f64 * STEP_UP) as u32).min(self.top_kbps)));
    }
    None
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[derive(Clone, Copy, PartialEq)]
  enum Encoder {
    Obeys,
    Refuses,
    Ignores,
  }

  struct Ran {
    /// Times the six-second backlog was thrown away.
    drops: u32,
    /// Video bitrate at the end of each second.
    kbps: Vec<u32>,
    restarts: Vec<u32>,
  }

  /// Streams at `top` kbps over a link of `link(second)` kbps, in tenths of a
  /// second, with the queue behaving as `Uplink` does.
  fn run(top: u32, seconds: u32, encoder: Encoder, link: impl Fn(u32) -> f64) -> Ran {
    let capacity = (top + AUDIO_KBPS) as f64 * 6.0;
    let mut control = BitrateControl::new(top);
    let (mut asked, mut real) = (top, top);
    let (mut queued, mut produced, mut sent) = (0.0f64, 0.0f64, 0.0f64);
    let mut ran = Ran { drops: 0, kbps: Vec::new(), restarts: Vec::new() };
    for second in 0..seconds {
      for _ in 0..10 {
        let made = (real + AUDIO_KBPS) as f64 / 10.0;
        produced += made;
        if queued + made > capacity {
          queued = 0.0;
          ran.drops += 1;
        }
        queued += made;
        let took = queued.min(link(second) / 10.0);
        queued -= took;
        sent += took;
      }
      let bytes = |kilobits: f64| (kilobits * 1000.0 / 8.0) as u64;
      let reading = Reading {
        seconds: second as f64,
        fill: queued / capacity,
        produced: bytes(produced),
        sent: bytes(sent),
      };
      match control.step(reading, asked, encoder == Encoder::Refuses) {
        Some(Action::Set(kbps)) => {
          asked = kbps;
          if encoder == Encoder::Obeys {
            real = kbps;
          }
        }
        Some(Action::Restart(kbps)) => {
          ran.restarts.push(kbps);
          return ran;
        }
        None => {}
      }
      ran.kbps.push(asked);
    }
    ran
  }

  #[test]
  fn a_fast_upload_is_left_alone() {
    let ran = run(9_000, 600, Encoder::Obeys, |_| 20_000.0);
    assert_eq!(ran.drops, 0);
    assert!(ran.kbps.iter().all(|&kbps| kbps == 9_000));
  }

  /// 1080p60 on a 4.3 Mbps upload for 129 minutes, which used to throw away
  /// half the service.
  #[test]
  fn a_slow_upload_loses_nothing() {
    let ran = run(9_000, 129 * 60, Encoder::Obeys, |_| 4_300.0);
    assert_eq!(ran.drops, 0);
    let average = ran.kbps[60..].iter().map(|&k| k as f64).sum::<f64>() / (ran.kbps.len() - 60) as f64;
    assert!((2_800.0..4_200.0).contains(&average), "average {average:.0} kbps");
    let changes = ran.kbps.windows(2).filter(|pair| pair[0] != pair[1]).count();
    assert!(changes < 60, "{changes} changes in two hours");
  }

  #[test]
  fn slows_down_mid_stream_and_recovers() {
    let ran = run(5_000, 1_800, Encoder::Obeys, |s| if (300..600).contains(&s) { 2_000.0 } else { 12_000.0 });
    assert_eq!(ran.drops, 0);
    assert_eq!(ran.kbps[299], 5_000);
    let slow = &ran.kbps[330..600];
    // Now and then it tries a step up, but it can't stay above the link.
    assert!(*slow.iter().min().unwrap() < 1_600);
    assert!(*slow.iter().max().unwrap() < 2_600);
    assert_eq!(*ran.kbps.last().unwrap(), 5_000);
  }

  #[test]
  fn a_short_outage_costs_one_step_at_most() {
    let ran = run(9_000, 400, Encoder::Obeys, |s| if (100..105).contains(&s) { 0.0 } else { 20_000.0 });
    assert_eq!(ran.drops, 0);
    assert!(ran.kbps.iter().all(|&kbps| kbps >= 4_400));
    assert_eq!(*ran.kbps.last().unwrap(), 9_000);
  }

  #[test]
  fn stops_at_the_floor() {
    let ran = run(2_500, 600, Encoder::Obeys, |_| 500.0);
    assert_eq!(*ran.kbps.last().unwrap(), FLOOR_KBPS);
  }

  #[test]
  fn an_encoder_that_refuses_is_restarted_when_the_upload_stays_slow() {
    let ran = run(9_000, 90, Encoder::Refuses, |_| 4_300.0);
    assert!(ran.drops <= 3, "{} drops", ran.drops);
    assert_eq!(ran.restarts.len(), 1);
    assert!((3_000..3_600).contains(&ran.restarts[0]), "{:?}", ran.restarts);
  }

  #[test]
  fn an_encoder_that_ignores_the_change_is_restarted() {
    let ran = run(9_000, 90, Encoder::Ignores, |_| 4_300.0);
    assert_eq!(ran.restarts.len(), 1);
    assert!((3_000..3_600).contains(&ran.restarts[0]), "{:?}", ran.restarts);
    assert!(ran.drops <= 3, "{} drops", ran.drops);
  }

  /// A restart is for good, so it mustn't come from a few bad seconds.
  #[test]
  fn a_dip_never_restarts_the_encoder() {
    for dip in 1..=12 {
      let ran = run(4_500, 600, Encoder::Refuses, |s| if s % 120 >= 120 - dip { 1_000.0 } else { 8_000.0 });
      assert!(ran.restarts.is_empty(), "restarted by a {dip} second dip");
    }
  }

  #[test]
  fn a_long_outage_does_not_leave_the_picture_soft() {
    for out in [10, 30, 60, 300] {
      let ran = run(9_000, 1_000, Encoder::Obeys, |s| if (60..60 + out).contains(&s) { 0.0 } else { 14_000.0 });
      assert!(ran.kbps.iter().all(|&kbps| kbps >= 4_400), "{out} s outage: {:?}", ran.kbps.iter().min());
      let back = ran.kbps.iter().rposition(|&kbps| kbps < 9_000).unwrap() as u32 - 60 - out;
      assert!(back < 180, "{out} s outage: {back} s to recover");
    }
  }

  /// Slow, though far below a tenth of the bitrate, is still not an outage.
  #[test]
  fn a_trickle_still_lowers_the_bitrate() {
    let ran = run(9_000, 600, Encoder::Obeys, |_| 700.0);
    assert_eq!(*ran.kbps.last().unwrap(), FLOOR_KBPS);
  }

  #[test]
  fn an_outage_never_restarts_the_encoder() {
    let ran = run(9_000, 60, Encoder::Refuses, |s| if s > 20 { 0.0 } else { 20_000.0 });
    assert!(ran.restarts.is_empty());
  }
}
