//! A buffer between the encoder and the network.
//!
//! The encoder's output used to be written straight to the pusher, so a slow
//! upload held up the forwarder, then FFmpeg's output, then its input, and
//! finally the video queue, which ended the stream. Now the forwarder only
//! hands chunks to this queue and the uplink thread does the (possibly
//! blocking) network write. The queue holds a few seconds, which rides out
//! upload hiccups. If it ever fills, the backlog is dropped and the stream
//! resumes at the next transport packet, so the encoder and the local
//! recording never wait on the network.

use std::collections::VecDeque;
use std::sync::{Arc, Condvar, Mutex};

/// Size of one MPEG-TS packet.
const TS_PACKET: u64 = 188;

pub struct Uplink {
  state: Mutex<State>,
  ready: Condvar,
  max_bytes: usize,
}

struct State {
  chunks: VecDeque<Vec<u8>>,
  bytes: usize,
  closed: bool,
  /// Bytes of the stream seen so far, dropped ones included, so a resume can
  /// start on a packet boundary.
  offset: u64,
  /// The backlog was just dropped: the next chunk starts at a packet boundary.
  resync: bool,
  drops: u64,
}

impl Uplink {
  pub fn new(max_bytes: usize) -> Arc<Self> {
    Arc::new(Self {
      state: Mutex::new(State {
        chunks: VecDeque::new(),
        bytes: 0,
        closed: false,
        offset: 0,
        resync: false,
        drops: 0,
      }),
      ready: Condvar::new(),
      max_bytes,
    })
  }

  /// Queues a chunk without waiting. Returns the number of times the backlog
  /// has been dropped so far when this call dropped it, otherwise `None`.
  pub fn push(&self, chunk: &[u8]) -> Option<u64> {
    let mut state = self.state.lock().unwrap_or_else(|p| p.into_inner());
    let start = state.offset;
    state.offset += chunk.len() as u64;
    let mut overflowed = None;
    if state.bytes + chunk.len() > self.max_bytes {
      state.chunks.clear();
      state.bytes = 0;
      state.resync = true;
      state.drops += 1;
      overflowed = Some(state.drops);
    }
    let mut chunk = chunk;
    if state.resync {
      let skip = ((TS_PACKET - start % TS_PACKET) % TS_PACKET) as usize;
      if skip >= chunk.len() {
        return overflowed;
      }
      chunk = &chunk[skip..];
      state.resync = false;
    }
    state.bytes += chunk.len();
    state.chunks.push_back(chunk.to_vec());
    self.ready.notify_one();
    overflowed
  }

  /// The next chunk, waiting for one. `None` once the queue is closed.
  pub fn pop(&self) -> Option<Vec<u8>> {
    let mut state = self.state.lock().unwrap_or_else(|p| p.into_inner());
    loop {
      if state.closed {
        return None;
      }
      if let Some(chunk) = state.chunks.pop_front() {
        state.bytes -= chunk.len();
        return Some(chunk);
      }
      state = self.ready.wait(state).unwrap_or_else(|p| p.into_inner());
    }
  }

  /// How full the queue is (0 to 1), and the bytes the encoder has produced.
  pub fn level(&self) -> (f64, u64) {
    let state = self.state.lock().unwrap_or_else(|p| p.into_inner());
    (state.bytes as f64 / self.max_bytes as f64, state.offset)
  }

  pub fn close(&self) {
    self.state.lock().unwrap_or_else(|p| p.into_inner()).closed = true;
    self.ready.notify_all();
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn delivers_in_order_without_loss_while_under_the_limit() {
    let uplink = Uplink::new(1000);
    assert!(uplink.push(&[1; 300]).is_none());
    assert!(uplink.push(&[2; 300]).is_none());
    assert_eq!(uplink.pop().unwrap()[0], 1);
    assert_eq!(uplink.pop().unwrap()[0], 2);
  }

  #[test]
  fn overflow_drops_the_backlog_and_resumes_on_a_packet_boundary() {
    let uplink = Uplink::new(400);
    assert!(uplink.push(&[1; 300]).is_none());
    // 300 + 300 > 400: the backlog goes, and the new chunk (starting at stream
    // offset 300) skips to the next multiple of 188, which is 376.
    assert_eq!(uplink.push(&[2; 300]), Some(1));
    let resumed = uplink.pop().unwrap();
    assert_eq!(resumed.len(), 300 - 76);
    assert_eq!(resumed[0], 2);
  }

  #[test]
  fn close_wakes_a_waiting_reader() {
    let uplink = Uplink::new(10);
    let reader = {
      let uplink = uplink.clone();
      std::thread::spawn(move || uplink.pop())
    };
    std::thread::sleep(std::time::Duration::from_millis(50));
    uplink.close();
    assert!(reader.join().unwrap().is_none());
  }
}
