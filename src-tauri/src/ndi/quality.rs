//! The size and frame rate tiers an NDI output can run at.
//!
//! The offscreen renderer draws at this exact resolution and cadence,
//! independently of physical monitors. NDI controls compression/bitrate.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NdiQuality {
  pub id: &'static str,
  pub max_width: u32,
  pub max_height: u32,
  pub fps: u32,
}

pub const TIERS: [NdiQuality; 6] = [
  NdiQuality { id: "1080p30", max_width: 1920, max_height: 1080, fps: 30 },
  NdiQuality { id: "1080p60", max_width: 1920, max_height: 1080, fps: 60 },
  NdiQuality { id: "2160p30", max_width: 3840, max_height: 2160, fps: 30 },
  NdiQuality { id: "2160p60", max_width: 3840, max_height: 2160, fps: 60 },
  NdiQuality { id: "720p15", max_width: 1280, max_height: 720, fps: 15 },
  NdiQuality { id: "1080p15", max_width: 1920, max_height: 1080, fps: 15 },
];

/// What NDI has always sent here, so an app that never picks a tier is unchanged.
pub const DEFAULT: NdiQuality = TIERS[0];

impl NdiQuality {
  /// The tier with this id; an unknown or missing id means the default.
  pub fn by_id(id: Option<&str>) -> Self {
    id.and_then(|id| TIERS.iter().find(|tier| tier.id == id)).copied().unwrap_or(DEFAULT)
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn unknown_ids_fall_back_to_the_unchanged_default() {
    assert_eq!(NdiQuality::by_id(None), DEFAULT);
    assert_eq!(NdiQuality::by_id(Some("8k120")), DEFAULT);
    assert_eq!(DEFAULT.max_height, 1080);
    assert_eq!(DEFAULT.fps, 30);
    assert_eq!(NdiQuality::by_id(Some("2160p60")).fps, 60);
  }
}
