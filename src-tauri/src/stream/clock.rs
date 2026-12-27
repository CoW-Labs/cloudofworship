//! One clock for the stream's picture and sound.
//!
//! When the computer sleeps or freezes, the time it was gone is left out of the
//! stream: there is nothing sensible to send for it. That has to be decided once
//! for both tracks. If each decided for itself, a stall in only one of them
//! would drop those seconds from that track alone, and picture and sound would
//! stay apart for the rest of the service.

use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Nobody reading the clock for longer than this means the whole stream stood
/// still. Anything shorter, or a stall in one track only, is caught up on.
const MAX_PAUSE: Duration = Duration::from_secs(5);

pub struct StreamClock {
  started: Instant,
  state: Mutex<State>,
}

struct State {
  /// When either track last read the clock.
  last_read: Instant,
  /// Pauses left out of the stream so far.
  paused: Duration,
}

impl StreamClock {
  pub fn new() -> Self {
    let started = Instant::now();
    Self { started, state: Mutex::new(State { last_read: started, paused: Duration::ZERO }) }
  }

  /// How long the stream has been running, without the pauses. The picture and
  /// sound threads each read this every tick, which is also how a pause is
  /// noticed: it is a pause only if neither of them came by.
  pub fn running(&self) -> Duration {
    let mut state = self.state.lock().unwrap_or_else(|p| p.into_inner());
    self.read(&mut state, Instant::now())
  }

  fn read(&self, state: &mut State, now: Instant) -> Duration {
    let away = now.saturating_duration_since(state.last_read);
    if away > MAX_PAUSE {
      log::warn!("stream: everything stood still for {away:?}; leaving that out");
      state.paused += away;
    }
    state.last_read = state.last_read.max(now);
    now.saturating_duration_since(self.started).saturating_sub(state.paused)
  }

  #[cfg(test)]
  fn running_at(&self, seconds: f64) -> f64 {
    let mut state = self.state.lock().unwrap();
    self.read(&mut state, self.started + Duration::from_secs_f64(seconds)).as_secs_f64()
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_stall_in_one_track_is_not_a_pause() {
    let clock = StreamClock::new();
    // The sound keeps reading the clock while the picture is stuck.
    for tick in 0..=600 {
      clock.running_at(tick as f64 / 100.0);
    }
    // Back after six seconds, the picture is stamped six seconds in.
    let picture = clock.running_at(6.0);
    assert!((picture - 6.0).abs() < 1e-6, "{picture}");
  }

  #[test]
  fn a_sleeping_computer_pauses_both_tracks_by_the_same_amount() {
    let clock = StreamClock::new();
    clock.running_at(1.0);
    let picture = clock.running_at(61.0);
    let sound = clock.running_at(61.01);
    assert!((picture - 1.0).abs() < 1e-6, "{picture}");
    assert!((sound - 1.01).abs() < 1e-6, "{sound}");
  }
}
