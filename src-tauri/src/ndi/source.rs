use serde::{Deserialize, Serialize};

/// Stable routing identity, independent of monitor assignments and source names.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NdiSource {
  #[default]
  Live,
  Stage,
  Slides,
}

impl NdiSource {
  pub const ALL: [Self; 3] = [Self::Live, Self::Stage, Self::Slides];

  pub fn index(self) -> usize {
    match self {
      Self::Live => 0,
      Self::Stage => 1,
      Self::Slides => 2,
    }
  }

  pub fn window_label(self) -> &'static str {
    match self {
      Self::Live => "live-output",
      Self::Stage => "stage-display",
      Self::Slides => "slides-output",
    }
  }

  /// The hidden window the in-app NDI renderer (Windows) draws this source in.
  /// Never a display window, so closing a display never touches it.
  #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
  pub fn renderer_label(self) -> &'static str {
    match self {
      Self::Live => "ndi-live",
      Self::Stage => "ndi-stage",
      Self::Slides => "ndi-slides",
    }
  }

  /// The `source` query value `/ndi-output` reads.
  #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
  pub fn key(self) -> &'static str {
    match self {
      Self::Live => "live",
      Self::Stage => "stage",
      Self::Slides => "slides",
    }
  }

  #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
  pub fn from_renderer_label(label: &str) -> Option<Self> {
    Self::ALL.into_iter().find(|source| source.renderer_label() == label)
  }

  pub fn window_title(self) -> &'static str {
    match self {
      Self::Live => "Cloud of Worship - Live Output",
      Self::Stage => "Cloud of Worship - Stage Display",
      Self::Slides => "Cloud of Worship - Slides Display",
    }
  }

  pub fn name(self) -> &'static str {
    match self {
      Self::Live => "CoW Live Output",
      Self::Stage => "CoW Stage Display",
      Self::Slides => "CoW Slides Output",
    }
  }

  pub fn default_quality(self) -> super::quality::NdiQuality {
    if self == Self::Stage {
      super::quality::NdiQuality::by_id(Some("1080p15"))
    } else {
      super::quality::DEFAULT
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn sources_have_distinct_capture_targets_and_network_names() {
    for (index, source) in NdiSource::ALL.iter().enumerate() {
      assert_eq!(source.index(), index);
      for other in &NdiSource::ALL[index + 1..] {
        assert_ne!(source.window_label(), other.window_label());
        assert_ne!(source.renderer_label(), other.renderer_label());
        assert_ne!(source.name(), other.name());
      }
      assert_eq!(NdiSource::from_renderer_label(source.renderer_label()), Some(*source));
      assert_ne!(source.renderer_label(), source.window_label());
      assert_eq!(serde_json::to_string(source).unwrap(), format!("\"{}\"", source.key()));
      assert_eq!(
        serde_json::from_str::<NdiSource>(&serde_json::to_string(source).unwrap()).unwrap(),
        *source
      );
    }
    assert_eq!(NdiSource::Stage.default_quality().fps, 15);
    assert_eq!(NdiSource::Live.default_quality().fps, 30);
    assert!(serde_json::from_str::<NdiSource>("\"unknown\"").is_err());
  }
}
