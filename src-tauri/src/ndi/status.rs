use serde::Serialize;
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Emitter};

use super::{quality, source::NdiSource};

pub const SOURCE_NAME: &str = "CoW Live Output";

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NdiPhase {
  #[default]
  Idle,
  Starting,
  Broadcasting,
  Error,
  Unsupported,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub enum CapturePermission {
  #[default]
  Unknown,
  NotRequired,
  Granted,
  Required,
  Denied,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub enum NdiErrorCode {
  UnsupportedPlatform,
  UnsupportedOsVersion,
  RuntimeNotInstalled,
  RendererUnavailable,
  RuntimeLoadFailed,
  RuntimeMissingSymbol,
  UnsupportedCpu,
  SenderCreateFailed,
  LiveWindowMissing,
  AmbiguousLiveWindow,
  CapturePermissionRequired,
  CapturePermissionDenied,
  CaptureStartFailed,
  FirstFrameTimeout,
  CaptureStopped,
  ScalingFailed,
  Internal,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NdiErrorInfo {
  pub code: NdiErrorCode,
  pub message: String,
  pub hint: Option<String>,
  pub help_url: Option<String>,
  /// Technical detail for diagnostics (process exit code, last helper output).
  /// Never shown to the operator; it is only sent with the failure event.
  pub detail: Option<String>,
  pub recoverable: bool,
}

impl NdiErrorInfo {
  pub fn new(code: NdiErrorCode, message: impl Into<String>, recoverable: bool) -> Self {
    Self {
      code,
      message: message.into(),
      hint: None,
      help_url: None,
      detail: None,
      recoverable,
    }
  }

  pub fn hint(mut self, hint: impl Into<String>) -> Self {
    self.hint = Some(hint.into());
    self
  }

  pub fn help_url(mut self, url: impl Into<String>) -> Self {
    self.help_url = Some(url.into());
    self
  }

  pub fn internal(message: impl Into<String>) -> Self {
    Self::new(NdiErrorCode::Internal, message, true)
  }
}

impl std::fmt::Display for NdiErrorInfo {
  fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
    formatter.write_str(&self.message)
  }
}

impl std::error::Error for NdiErrorInfo {}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NdiStatus {
  pub source: NdiSource,
  pub phase: NdiPhase,
  pub source_name: String,
  pub runtime_available: bool,
  pub runtime_version: Option<String>,
  pub runtime_path: Option<String>,
  pub capture_permission: CapturePermission,
  pub width: Option<u32>,
  pub height: Option<u32>,
  pub fps: u32,
  /// The quality tier this session was started with.
  pub quality: String,
  pub frames_sent: u64,
  pub connection_count: u32,
  pub last_frame_age_ms: Option<u64>,
  pub stalled: bool,
  pub error: Option<NdiErrorInfo>,
  pub warning: Option<String>,
  /// Windows in-app NDI: a YouTube or Vimeo slide is live and its sound
  /// could not be recorded, so it is silent on this output.
  pub embed_audio_failed: bool,
}

impl Default for NdiStatus {
  fn default() -> Self {
    Self {
      source: NdiSource::Live,
      phase: NdiPhase::Idle,
      source_name: SOURCE_NAME.to_string(),
      runtime_available: false,
      runtime_version: None,
      runtime_path: None,
      capture_permission: CapturePermission::Unknown,
      width: None,
      height: None,
      fps: quality::DEFAULT.fps,
      quality: quality::DEFAULT.id.to_string(),
      frames_sent: 0,
      connection_count: 0,
      last_frame_age_ms: None,
      stalled: false,
      error: None,
      warning: None,
      embed_audio_failed: false,
    }
  }
}

impl NdiStatus {
  pub fn for_source(source: NdiSource) -> Self {
    Self { source, source_name: source.name().to_string(), fps: source.default_quality().fps, quality: source.default_quality().id.to_string(), ..Self::default() }
  }
}

#[derive(Clone)]
pub struct StatusSink {
  app: AppHandle,
  status: Arc<RwLock<NdiStatus>>,
}

impl StatusSink {
  pub fn new(app: AppHandle, source: NdiSource) -> Self {
    Self {
      app,
      status: Arc::new(RwLock::new(NdiStatus::for_source(source))),
    }
  }

  pub fn current(&self) -> NdiStatus {
    self
      .status
      .read()
      .unwrap_or_else(|poisoned| poisoned.into_inner())
      .clone()
  }

  /// NDI receivers connected, as the sender last reported (about once a
  /// second). Read without copying the whole status.
  #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
  pub fn connection_count(&self) -> u32 {
    self
      .status
      .read()
      .unwrap_or_else(|poisoned| poisoned.into_inner())
      .connection_count
  }

  pub fn update(&self, mutate: impl FnOnce(&mut NdiStatus)) -> NdiStatus {
    let status = {
      let mut status = self
        .status
        .write()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
      mutate(&mut status);
      status.clone()
    };
    if let Err(error) = self.app.emit("ndi://status", &status) {
      log::warn!("failed to emit NDI status: {error}");
    }
    status
  }

  pub fn fail(&self, error: NdiErrorInfo) -> NdiStatus {
    self.update(|status| {
      status.phase = if matches!(
        error.code,
        NdiErrorCode::UnsupportedPlatform | NdiErrorCode::UnsupportedOsVersion
      ) {
        NdiPhase::Unsupported
      } else {
        NdiPhase::Error
      };
      status.error = Some(error);
    })
  }
}
