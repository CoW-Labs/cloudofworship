//! The broadcast quality tiers the operator can pick for a YouTube stream.
//!
//! Bitrates follow YouTube's published live-encoding ranges for each size and
//! frame rate, using the upper-middle of the range for the content we stream
//! (slides, lyrics and video backgrounds). Only the native window feed honours
//! a tier; the browser fallback, screen capture and test pattern keep the
//! default, because their sources can't deliver more.

use std::time::Duration;

use serde::Serialize;

pub const AUDIO_KBPS: u32 = 128;

/// The video codec a tier is sent in. YouTube accepts both over RTMP.
///
/// HEVC exists because H.264 hardware encoding tops out below 4K60 on common
/// Macs (about 53 fps on an M2 Pro, measured), while the same engine does HEVC
/// 4K at about 96 fps, and HEVC needs less bitrate for the same picture.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Codec {
  H264,
  Hevc,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamQuality {
  pub id: &'static str,
  pub codec: Codec,
  /// Output height in pixels; the live window's stream is always 16:9.
  pub height: u32,
  pub fps: u32,
  pub video_kbps: u32,
}

pub const TIERS: [StreamQuality; 4] = [
  StreamQuality { id: "720p30", codec: Codec::H264, height: 720, fps: 30, video_kbps: 2_500 },
  StreamQuality { id: "1080p30", codec: Codec::H264, height: 1080, fps: 30, video_kbps: 5_000 },
  StreamQuality { id: "1080p60", codec: Codec::H264, height: 1080, fps: 60, video_kbps: 9_000 },
  // HEVC at 35 Mbps matches H.264 at the 51 Mbps the H.264 range tops out at.
  StreamQuality { id: "2160p60", codec: Codec::Hevc, height: 2160, fps: 60, video_kbps: 35_000 },
];

pub const DEFAULT: StreamQuality = TIERS[0];

/// Where a picture of `source` size goes inside `output` without stretching:
/// centred, as (left, top, right, bottom). Edges are even, which NV12's
/// half-size colour plane needs. A shape within half a percent fills the
/// output, so a window a pixel off 16:9 doesn't get a hairline bar.
#[cfg(any(target_os = "windows", test))]
pub fn fit_inside(source: (u32, u32), output: (u32, u32)) -> (u32, u32, u32, u32) {
  let (width, height) = output;
  if source.0 == 0 || source.1 == 0 {
    return (0, 0, width, height);
  }
  let scale = (width as f64 / source.0 as f64).min(height as f64 / source.1 as f64);
  let bar = |full: u32, side: u32| {
    let spare = full as f64 - side as f64 * scale;
    if spare <= full as f64 * 0.005 { 0 } else { (spare / 2.0).round() as u32 & !1 }
  };
  let (left, top) = (bar(width, source.0), bar(height, source.1));
  (left, top, width - left, height - top)
}

impl StreamQuality {
  /// The tier with this id; an unknown or missing id means the default.
  pub fn by_id(id: Option<&str>) -> Self {
    id.and_then(|id| TIERS.iter().find(|tier| tier.id == id)).copied().unwrap_or(DEFAULT)
  }

  /// Video plus audio, for the "needs about N Mbps" check.
  pub fn total_kbps(&self) -> u32 {
    self.video_kbps + AUDIO_KBPS
  }

  /// Even output width for a window of `aspect` (width / height).
  pub fn width_for(&self, aspect: f64) -> u32 {
    ((self.height as f64 * aspect).round() as u32).max(2) & !1
  }

  /// The same picture at 30 fps, for a computer that can't keep up with 60.
  pub fn at_30_fps(self) -> Self {
    TIERS
      .iter()
      .find(|tier| tier.height == self.height && tier.fps == 30)
      // A bitrate already lowered for a slow upload stays lowered.
      .map(|tier| Self { video_kbps: tier.video_kbps.min(self.video_kbps), ..*tier })
      // 4K has no 30 fps tier of its own. Half the frames need a little more
      // than half the bitrate for the same picture.
      .unwrap_or(Self { fps: 30, video_kbps: self.video_kbps * 3 / 5, ..self })
  }

  /// The best tier no higher than this one for `kbps` of video, sent at that
  /// bitrate. 1080p60 squeezed into 3 Mbps looks worse than 720p, and busy
  /// pictures don't fit into it at all.
  pub fn fitted_to(self, kbps: u32) -> Self {
    let fits = |tier: &Self| {
      tier.height <= self.height
        && tier.fps <= self.fps
        && tier.video_kbps <= self.video_kbps
        && tier.video_kbps as f64 * 0.8 <= kbps as f64
    };
    let tier = TIERS.iter().rev().find(|tier| fits(tier)).copied().unwrap_or(DEFAULT);
    Self { video_kbps: tier.video_kbps.min(kbps), ..tier }
  }

  /// Whether an encoder that took `elapsed` for `frames` is fast enough for
  /// this tier. It needs some room: during a service the graphics card also
  /// draws the slides, the camera and the operator's screen.
  pub fn is_sustained_by(&self, frames: u64, elapsed: Duration) -> bool {
    frames as f64 >= self.fps as f64 * 1.25 * elapsed.as_secs_f64()
  }

  /// Keyframe every two seconds, as YouTube asks.
  pub fn keyframe_interval(&self) -> u32 {
    self.fps * 2
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn unknown_ids_fall_back_to_the_default() {
    assert_eq!(StreamQuality::by_id(None), DEFAULT);
    assert_eq!(StreamQuality::by_id(Some("8k120")), DEFAULT);
    assert_eq!(StreamQuality::by_id(Some("2160p60")).codec, Codec::Hevc);
  }

  #[test]
  fn sixty_fps_tiers_step_down_to_thirty_at_the_same_size() {
    assert_eq!(StreamQuality::by_id(Some("1080p60")).at_30_fps().id, "1080p30");
    let four_k = StreamQuality::by_id(Some("2160p60")).at_30_fps();
    assert_eq!((four_k.height, four_k.fps, four_k.video_kbps), (2160, 30, 21_000));
  }

  #[test]
  fn a_slow_upload_gets_a_tier_that_suits_it() {
    let picked = StreamQuality::by_id(Some("1080p60"));
    let fitted = |kbps| {
      let quality = picked.fitted_to(kbps);
      (quality.id, quality.video_kbps)
    };
    assert_eq!(fitted(7_500), ("1080p60", 7_500));
    assert_eq!(fitted(4_500), ("1080p30", 4_500));
    assert_eq!(fitted(3_300), ("720p30", 2_500));
    assert_eq!(fitted(900), ("720p30", 900));
    // Lowered once already: never back up to the tier's own bitrate.
    let lowered = picked.fitted_to(3_300).fitted_to(1_500);
    assert_eq!((lowered.id, lowered.video_kbps), ("720p30", 1_500));
    assert_eq!(StreamQuality::by_id(Some("2160p60")).fitted_to(8_000).id, "1080p60");
    assert_eq!(StreamQuality { video_kbps: 2_000, ..picked }.at_30_fps().video_kbps, 2_000);
  }

  #[test]
  fn a_tier_needs_an_encoder_with_room_to_spare() {
    let tier = StreamQuality::by_id(Some("1080p60"));
    assert!(tier.is_sustained_by(60, Duration::from_millis(400)));
    assert!(!tier.is_sustained_by(60, Duration::from_millis(950)));
    assert!(!tier.is_sustained_by(60, Duration::from_secs(2)));
  }

  #[test]
  fn other_shapes_get_bars_instead_of_stretching() {
    let hd = (1920, 1080);
    assert_eq!(fit_inside((3840, 2160), hd), (0, 0, 1920, 1080));
    assert_eq!(fit_inside((1280, 719), hd), (0, 0, 1920, 1080)); // one cropped row
    assert_eq!(fit_inside((1024, 768), hd), (240, 0, 1680, 1080)); // 4:3
    assert_eq!(fit_inside((1920, 1200), hd), (96, 0, 1824, 1080)); // 16:10
    assert_eq!(fit_inside((2560, 1080), hd), (0, 134, 1920, 946)); // 21:9
    assert_eq!(fit_inside((0, 0), hd), (0, 0, 1920, 1080));
  }

  #[test]
  fn widths_are_even_and_follow_the_aspect() {
    let four_k = StreamQuality::by_id(Some("2160p60"));
    assert_eq!(four_k.width_for(16.0 / 9.0), 3840);
    assert_eq!(DEFAULT.width_for(16.0 / 9.0), 1280);
    assert_eq!(DEFAULT.width_for(1.0) % 2, 0);
  }
}
