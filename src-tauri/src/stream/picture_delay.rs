//! Holds the stream's picture back so a voice that arrives late can catch up.
//!
//! The encoder's MPEG-TS passes through here on its way to the uploader and
//! the recording, and the video timestamps are moved later. Nothing is
//! re-encoded and no frames are stored: the uploader's muxer already sends
//! packets in timestamp order, so it holds the compressed video itself until
//! the matching audio arrives. That works the same for every encoder, and it
//! can change while live.
//!
//! A change is spread over the next few seconds (video briefly plays at half
//! or double speed), so timestamps never jump or run backwards.

const PACKET: usize = 188;
const SYNC: u8 = 0x47;
/// MPEG timestamps tick at 90 kHz and wrap at 33 bits.
const TICKS_PER_MS: i64 = 90;
const WRAP: i64 = 1 << 33;
/// A gap between frames longer than this isn't a frame interval.
const LONGEST_FRAME: i64 = 90_000;

#[derive(Default)]
pub struct PictureDelay {
  /// Whole packets ready to send, then the start of an unfinished one.
  buffer: Vec<u8>,
  sent: usize,
  /// The delay in force, `None` until the first frame.
  offset: Option<i64>,
  last_dts: i64,
}

impl PictureDelay {
  /// Takes whatever the encoder wrote and returns the whole packets so far,
  /// with the video `delay_ms` later.
  pub fn process(&mut self, input: &[u8], delay_ms: u32) -> &[u8] {
    self.buffer.drain(..self.sent);
    self.buffer.extend_from_slice(input);
    let whole = self.buffer.len() / PACKET * PACKET;
    let target = delay_ms as i64 * TICKS_PER_MS;
    for start in (0..whole).step_by(PACKET) {
      self.shift(start, target);
    }
    self.sent = whole;
    &self.buffer[..whole]
  }

  fn shift(&mut self, start: usize, target: i64) {
    let packet = &mut self.buffer[start..start + PACKET];
    let Some(pes) = video_pes(packet) else { return };
    let flags = packet[pes + 7] >> 6;
    if flags < 2 {
      return;
    }
    let pts_at = pes + 9;
    let dts_at = pes + 14;
    let has_dts = flags == 3;
    if (if has_dts { dts_at } else { pts_at }) + 5 > PACKET {
      return;
    }
    let pts = read_timestamp(&packet[pts_at..]);
    let dts = if has_dts { read_timestamp(&packet[dts_at..]) } else { pts };

    let offset = match self.offset {
      None => target,
      Some(offset) => {
        let step = (dts - self.last_dts).rem_euclid(WRAP);
        // Half a frame at most, so the next frame is always later than this.
        let most = if step <= LONGEST_FRAME { step / 2 } else { 0 };
        offset + (target - offset).clamp(-most, most)
      }
    };
    self.offset = Some(offset);
    self.last_dts = dts;
    if offset != 0 {
      write_timestamp(&mut packet[pts_at..], pts + offset);
      if has_dts {
        write_timestamp(&mut packet[dts_at..], dts + offset);
      }
    }
  }
}

/// Where a video frame's header starts, if this packet begins one.
fn video_pes(packet: &[u8]) -> Option<usize> {
  let begins_unit = packet[1] & 0x40 != 0;
  let has_payload = packet[3] & 0x10 != 0;
  if packet[0] != SYNC || !begins_unit || !has_payload {
    return None;
  }
  let pes = if packet[3] & 0x20 != 0 { 5 + packet[4] as usize } else { 4 };
  let header = packet.get(pes..pes + 9)?;
  (header[..3] == [0, 0, 1] && header[3] & 0xF0 == 0xE0).then_some(pes)
}

fn read_timestamp(b: &[u8]) -> i64 {
  ((b[0] as i64 >> 1) & 7) << 30
    | (b[1] as i64) << 22
    | (b[2] as i64 >> 1) << 15
    | (b[3] as i64) << 7
    | b[4] as i64 >> 1
}

/// Keeps the marker bits around the timestamp as they are.
fn write_timestamp(b: &mut [u8], value: i64) {
  let v = value.rem_euclid(WRAP);
  b[0] = b[0] & 0xF1 | ((v >> 30) as u8 & 7) << 1;
  b[1] = (v >> 22) as u8;
  b[2] = b[2] & 1 | ((v >> 15) as u8) << 1;
  b[3] = (v >> 7) as u8;
  b[4] = b[4] & 1 | (v as u8) << 1;
}

#[cfg(test)]
mod tests {
  use super::*;

  fn frame(stream_id: u8, ts: i64) -> Vec<u8> {
    let mut packet = vec![0xFF; PACKET];
    packet[..4].copy_from_slice(&[SYNC, 0x41, 0x00, 0x10]);
    packet[4..13].copy_from_slice(&[0, 0, 1, stream_id, 0, 0, 0x80, 0xC0, 10]);
    packet[13..18].copy_from_slice(&[0x31, 0, 1, 0, 1]);
    packet[18..23].copy_from_slice(&[0x11, 0, 1, 0, 1]);
    write_timestamp(&mut packet[13..], ts);
    write_timestamp(&mut packet[18..], ts);
    packet
  }

  fn times(bytes: &[u8]) -> Vec<i64> {
    bytes
      .chunks(PACKET)
      .map(|p| {
        assert_eq!(read_timestamp(&p[13..]), read_timestamp(&p[18..]));
        read_timestamp(&p[13..])
      })
      .collect()
  }

  #[test]
  fn moves_video_only_and_survives_split_packets() {
    let mut delay = PictureDelay::default();
    let stream = [frame(0xE0, 3_000), frame(0xC0, 3_000), frame(0xE0, 6_000)].concat();
    let mut out = Vec::new();
    for piece in stream.chunks(77) {
      out.extend_from_slice(delay.process(piece, 100));
    }
    assert_eq!(times(&out), [12_000, 3_000, 15_000]);
  }

  #[test]
  fn leaves_every_byte_alone_when_off() {
    let stream = [frame(0xE0, 3_000), frame(0xE0, 6_000)].concat();
    assert_eq!(PictureDelay::default().process(&stream, 0), stream);
  }

  #[test]
  fn live_changes_settle_without_running_backwards() {
    let mut delay = PictureDelay::default();
    let mut last = -1;
    for n in 0..600i64 {
      let target = if (100..350).contains(&n) { 2_000 } else { 0 };
      let out = times(delay.process(&frame(0xE0, n * 3_000), target))[0];
      assert!(out > last, "frame {n} ran backwards");
      last = out;
      if n == 340 {
        assert_eq!(out, n * 3_000 + 180_000);
      }
    }
    assert_eq!(last, 599 * 3_000);
  }

  #[test]
  fn wraps_at_33_bits() {
    let mut delay = PictureDelay::default();
    assert_eq!(times(delay.process(&frame(0xE0, WRAP - 90), 2)), [90]);
  }
}
