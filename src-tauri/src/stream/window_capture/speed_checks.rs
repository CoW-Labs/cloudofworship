//! Keeps the encoder speed checks out of each other's way.
//!
//! One check runs at a time, since two would slow each other down. Asking about
//! a different configuration cancels the one running, so nobody waits for an
//! answer that no longer matters; asking about the same one shares its result.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// How long a cancelled check gets to stop before the next one starts anyway. A
/// hung driver can't be interrupted, only left behind.
const STOP_WAIT: Duration = Duration::from_millis(500);

pub struct SpeedChecks<K> {
  state: Mutex<State<K>>,
  changed: Condvar,
}

struct State<K> {
  known: Vec<(K, bool)>,
  running: Option<Running<K>>,
  /// The configuration whose answer still matters.
  wanted: Option<K>,
  /// It is wanted by a stream that is starting, which a pre-flight check
  /// mustn't push aside.
  for_stream: bool,
  checks: u64,
}

struct Running<K> {
  id: u64,
  key: K,
  cancel: Arc<AtomicBool>,
}

impl<K: Clone + PartialEq> SpeedChecks<K> {
  pub const fn new() -> Self {
    Self {
      state: Mutex::new(State { known: Vec::new(), running: None, wanted: None, for_stream: false, checks: 0 }),
      changed: Condvar::new(),
    }
  }

  fn lock(&self) -> MutexGuard<'_, State<K>> {
    self.state.lock().unwrap_or_else(|p| p.into_inner())
  }

  /// The answer for `key` if there is one already. Never waits.
  pub fn known(&self, key: &K) -> Option<bool> {
    self.lock().known(key)
  }

  pub fn remember(&self, key: K, fast: bool) {
    let mut state = self.lock();
    if state.known(&key).is_none() {
      state.known.push((key, fast));
    }
  }

  /// Cancels whatever is being checked: a stream is starting that doesn't need
  /// it, and shouldn't share the encoder with it.
  pub fn cancel(&self) {
    let mut state = self.lock();
    state.want(None, true);
    drop(self.wait_for_stop(state));
    self.lock().for_stream = false;
  }

  /// Whether `key` is fast enough, measuring it if nobody has. `measure` is
  /// given a flag to watch and returns `None` once that is set. `None` here
  /// means a newer request made this one pointless.
  pub fn check(&self, key: K, for_stream: bool, measure: impl FnOnce(&Arc<AtomicBool>) -> Option<bool>) -> Option<bool> {
    let answer = self.wait_or_measure(&key, for_stream, measure);
    if for_stream {
      self.lock().for_stream = false;
    }
    answer
  }

  fn wait_or_measure(
    &self,
    key: &K,
    for_stream: bool,
    measure: impl FnOnce(&Arc<AtomicBool>) -> Option<bool>,
  ) -> Option<bool> {
    let mut state = self.lock();
    if let Some(fast) = state.known(key) {
      return Some(fast);
    }
    if !state.want(Some(key), for_stream) {
      return None;
    }
    loop {
      if let Some(fast) = state.known(key) {
        return Some(fast);
      }
      if state.wanted.as_ref() != Some(key) {
        return None;
      }
      match &state.running {
        None => break,
        Some(running) if running.key == *key && !running.cancel.load(Ordering::Acquire) => {
          state = self.changed.wait(state).unwrap_or_else(|p| p.into_inner());
        }
        Some(_) => state = self.wait_for_stop(state),
      }
    }
    state.checks += 1;
    let id = state.checks;
    let cancel = Arc::new(AtomicBool::new(false));
    state.running = Some(Running { id, key: key.clone(), cancel: cancel.clone() });
    drop(state);

    // Clears `running` however the measurement ends, so nobody waits forever.
    let mut finish = Finish { checks: self, id, key, answer: None };
    finish.answer = measure(&cancel);
    finish.answer
  }

  /// Waits a moment for the cancelled check to end, then stops counting it.
  fn wait_for_stop<'a>(&'a self, mut state: MutexGuard<'a, State<K>>) -> MutexGuard<'a, State<K>> {
    let Some(id) = state.running.as_ref().map(|running| running.id) else { return state };
    let deadline = Instant::now() + STOP_WAIT;
    while state.is_running(id) {
      let left = deadline.saturating_duration_since(Instant::now());
      if left.is_zero() {
        state.running = None;
        self.changed.notify_all();
        break;
      }
      state = self.changed.wait_timeout(state, left).unwrap_or_else(|p| p.into_inner()).0;
    }
    state
  }
}

impl<K: Clone + PartialEq> State<K> {
  fn known(&self, key: &K) -> Option<bool> {
    self.known.iter().find(|(seen, _)| seen == key).map(|(_, fast)| *fast)
  }

  fn is_running(&self, id: u64) -> bool {
    self.running.as_ref().is_some_and(|running| running.id == id)
  }

  /// Makes `key` the one that matters and cancels any other check. False when
  /// a starting stream is waiting for something else.
  fn want(&mut self, key: Option<&K>, for_stream: bool) -> bool {
    let same = self.wanted.as_ref() == key;
    if self.for_stream && !for_stream && !same {
      return false;
    }
    self.for_stream = for_stream || (self.for_stream && same);
    self.wanted = key.cloned();
    if let Some(running) = self.running.as_ref().filter(|running| Some(&running.key) != key) {
      running.cancel.store(true, Ordering::Release);
    }
    true
  }
}

struct Finish<'a, K: Clone + PartialEq> {
  checks: &'a SpeedChecks<K>,
  id: u64,
  key: &'a K,
  answer: Option<bool>,
}

impl<K: Clone + PartialEq> Drop for Finish<'_, K> {
  fn drop(&mut self) {
    let mut state = self.checks.lock();
    if state.is_running(self.id) {
      state.running = None;
    }
    if let (Some(fast), None) = (self.answer, state.known(self.key)) {
      state.known.push((self.key.clone(), fast));
    }
    self.checks.changed.notify_all();
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::AtomicUsize;

  /// A check that takes `length` unless it is cancelled.
  fn slow(length: Duration) -> impl FnOnce(&Arc<AtomicBool>) -> Option<bool> {
    move |cancel| {
      let started = Instant::now();
      while started.elapsed() < length {
        if cancel.load(Ordering::Acquire) {
          return None;
        }
        std::thread::sleep(Duration::from_millis(1));
      }
      Some(true)
    }
  }

  const LONG: Duration = Duration::from_secs(20);
  const SHORT: Duration = Duration::from_millis(30);
  const MOMENT: Duration = Duration::from_millis(50);

  #[test]
  fn another_configuration_does_not_wait_for_the_running_check() {
    let checks = SpeedChecks::new();
    std::thread::scope(|scope| {
      let old = scope.spawn(|| checks.check("4k", false, slow(LONG)));
      std::thread::sleep(MOMENT);
      let started = Instant::now();
      assert_eq!(checks.check("1080p", true, slow(SHORT)), Some(true));
      assert!(started.elapsed() < Duration::from_millis(400), "{:?}", started.elapsed());
      assert_eq!(old.join().unwrap(), None);
    });
    assert_eq!(checks.known(&"4k"), None, "a cancelled check leaves no answer");
  }

  #[test]
  fn the_same_configuration_shares_one_check() {
    let checks = SpeedChecks::new();
    let runs = AtomicUsize::new(0);
    std::thread::scope(|scope| {
      for for_stream in [false, true, false] {
        let (checks, runs) = (&checks, &runs);
        scope.spawn(move || {
          let answer = checks.check("1080p", for_stream, |cancel| {
            runs.fetch_add(1, Ordering::Relaxed);
            slow(MOMENT)(cancel)
          });
          assert_eq!(answer, Some(true));
        });
      }
    });
    assert_eq!(runs.load(Ordering::Relaxed), 1);
  }

  #[test]
  fn going_back_to_the_first_choice_measures_it_again() {
    let checks = SpeedChecks::new();
    std::thread::scope(|scope| {
      let first = scope.spawn(|| checks.check("4k", false, slow(LONG)));
      std::thread::sleep(MOMENT);
      let second = scope.spawn(|| checks.check("1080p", false, slow(LONG)));
      std::thread::sleep(MOMENT);
      assert_eq!(checks.check("4k", false, slow(SHORT)), Some(true));
      assert_eq!((first.join().unwrap(), second.join().unwrap()), (None, None));
    });
  }

  #[test]
  fn a_hung_check_is_left_behind() {
    let checks = SpeedChecks::new();
    std::thread::scope(|scope| {
      scope.spawn(|| checks.check("4k", false, |_| {
        std::thread::sleep(Duration::from_millis(1500));
        Some(false)
      }));
      std::thread::sleep(MOMENT);
      let started = Instant::now();
      assert_eq!(checks.check("1080p", true, slow(SHORT)), Some(true));
      assert!(started.elapsed() < Duration::from_millis(1000), "{:?}", started.elapsed());
    });
  }

  #[test]
  fn a_starting_stream_is_not_pushed_aside() {
    let checks = SpeedChecks::new();
    std::thread::scope(|scope| {
      let stream = scope.spawn(|| checks.check("1080p", true, slow(Duration::from_millis(200))));
      std::thread::sleep(MOMENT);
      assert_eq!(checks.check("4k", false, slow(SHORT)), None);
      assert_eq!(stream.join().unwrap(), Some(true));
    });
    // Once it has its answer, others can ask again.
    assert_eq!(checks.check("4k", false, slow(SHORT)), Some(true));
  }

  #[test]
  fn a_stream_that_needs_no_check_stops_the_running_one() {
    let checks = SpeedChecks::new();
    std::thread::scope(|scope| {
      let old = scope.spawn(|| checks.check("4k", false, slow(LONG)));
      std::thread::sleep(MOMENT);
      checks.cancel();
      assert_eq!(old.join().unwrap(), None);
    });
    assert_eq!(checks.check("4k", false, slow(SHORT)), Some(true));
  }

  #[test]
  fn a_crashed_check_does_not_block_the_next() {
    let checks = SpeedChecks::new();
    std::thread::scope(|scope| {
      assert!(scope.spawn(|| checks.check("4k", false, |_| panic!("driver"))).join().is_err());
    });
    assert_eq!(checks.check("4k", false, slow(SHORT)), Some(true));
  }
}
