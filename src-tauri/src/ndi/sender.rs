use std::ffi::CString;
use std::sync::{
  atomic::{AtomicBool, Ordering},
  mpsc::SyncSender,
  Arc,
};
use std::time::{Duration, Instant};

use super::ffi::{
  NdiSendCreate, NdiSendInstance, NdiVideoFrameV2, NdiAudioFrameV2, FOURCC_BGRX, FOURCC_NV12,
  FRAME_FORMAT_PROGRESSIVE, TIMECODE_SYNTHESIZE,
};
use super::pipeline::{CapturedFrame, FrameFormat, FrameMailbox};
use super::quality::NdiQuality;
use super::runtime::NdiRuntime;
use super::source::NdiSource;
use super::status::{NdiErrorCode, NdiErrorInfo, NdiPhase, StatusSink};

pub(super) struct NdiSender {
  runtime: &'static NdiRuntime,
  instance: NdiSendInstance,
  _source_name: CString,
}

impl NdiSender {
  pub(super) fn new(runtime: &'static NdiRuntime, source: NdiSource) -> Result<Self, NdiErrorInfo> {
    let (source_name, create) = sender_configuration(source)?;
    let instance = unsafe { (runtime.functions.send_create)(&create) };
    if instance.is_null() {
      return Err(NdiErrorInfo::new(
        NdiErrorCode::SenderCreateFailed,
        format!("The NDI runtime could not create {}.", source.name()),
        true,
      ));
    }
    Ok(Self {
      runtime,
      instance,
      _source_name: source_name,
    })
  }

  pub(super) fn send(&self, frame: &mut CapturedFrame, fps: u32) -> Result<(), NdiErrorInfo> {
    let width = i32::try_from(frame.width)
      .map_err(|_| NdiErrorInfo::internal("The captured frame width exceeds the NDI limit."))?;
    let height = i32::try_from(frame.height)
      .map_err(|_| NdiErrorInfo::internal("The captured frame height exceeds the NDI limit."))?;
    let stride = i32::try_from(frame.stride)
      .map_err(|_| NdiErrorInfo::internal("The captured frame stride exceeds the NDI limit."))?;
    let required = frame
      .format
      .len(frame.height as usize, frame.stride)
      .ok_or_else(|| NdiErrorInfo::internal("The captured frame size overflowed."))?;
    if frame.pixels.len() < required {
      return Err(NdiErrorInfo::internal(
        "The captured frame buffer is smaller than its format, stride and height.",
      ));
    }

    let ndi_frame = NdiVideoFrameV2 {
      xres: width,
      yres: height,
      four_cc: match frame.format {
        // Every picture we send is opaque (the NDI page draws on black), so
        // tag the same bytes as BGRX. Tagged BGRA, NDI also encodes the alpha
        // plane, which costs extra CPU and bandwidth for an always-solid value.
        FrameFormat::Bgra => FOURCC_BGRX,
        FrameFormat::Nv12 => FOURCC_NV12,
      },
      frame_rate_n: fps as i32,
      frame_rate_d: 1,
      picture_aspect_ratio: 0.0,
      frame_format_type: FRAME_FORMAT_PROGRESSIVE,
      timecode: TIMECODE_SYNTHESIZE,
      p_data: frame.pixels.as_mut_ptr(),
      line_stride_in_bytes: stride,
      p_metadata: std::ptr::null(),
      timestamp: 0,
    };
    unsafe { (self.runtime.functions.send_video_v2)(self.instance, &ndi_frame) };
    Ok(())
  }

  pub(super) fn connection_count(&self) -> u32 {
    let count = unsafe { (self.runtime.functions.send_connections)(self.instance, 0) };
    count.max(0) as u32
  }
}

fn sender_configuration(source: NdiSource) -> Result<(CString, NdiSendCreate), NdiErrorInfo> {
  let source_name = CString::new(source.name())
    .map_err(|error| NdiErrorInfo::internal(format!("The NDI source name is invalid: {error}")))?;
  let create = NdiSendCreate {
    p_ndi_name: source_name.as_ptr(),
    p_groups: std::ptr::null(),
    clock_video: true,
    clock_audio: false,
  };
  Ok((source_name, create))
}

impl Drop for NdiSender {
  fn drop(&mut self) {
    unsafe { (self.runtime.functions.send_destroy)(self.instance) };
  }
}

pub fn run_sender(
  runtime: &'static NdiRuntime,
  source: NdiSource,
  quality: NdiQuality,
  mailbox: Arc<FrameMailbox>,
  stop: Arc<AtomicBool>,
  status: StatusSink,
  ready: SyncSender<Result<(), NdiErrorInfo>>,
) {
  let result = run_sender_inner(runtime, source, quality, &mailbox, &stop, &status, &ready);
  if let Err(error) = result {
    let _ = ready.try_send(Err(error.clone()));
    if !stop.load(Ordering::Acquire) {
      status.fail(error);
      stop.store(true, Ordering::Release);
      mailbox.close();
    }
  }
}

fn run_sender_inner(
  runtime: &'static NdiRuntime,
  source: NdiSource,
  quality: NdiQuality,
  mailbox: &FrameMailbox,
  stop: &AtomicBool,
  status: &StatusSink,
  ready: &SyncSender<Result<(), NdiErrorInfo>>,
) -> Result<(), NdiErrorInfo> {
  let sender = NdiSender::new(runtime, source)?;
  let mut current = mailbox.wait_first(Duration::from_secs(25), stop)?;
  sender.send(&mut current, quality.fps)?;
  let mut frames_sent = 1_u64;
  status.update(|value| {
    value.width = Some(current.width);
    value.height = Some(current.height);
    value.frames_sent = frames_sent;
    value.last_frame_age_ms = Some(0);
  });
  let _ = ready.send(Ok(()));

  let mut last_status = Instant::now();
  while !stop.load(Ordering::Acquire) {
    while let Some(mut audio) = mailbox.take_audio() {
      let frame = NdiAudioFrameV2 {
        sample_rate: audio.rate as i32, no_channels: audio.channels as i32,
        no_samples: audio.samples as i32, timecode: TIMECODE_SYNTHESIZE,
        p_data: audio.data.as_mut_ptr(), channel_stride_in_bytes: (audio.samples*4) as i32,
        p_metadata: std::ptr::null(), timestamp: 0,
      };
      unsafe { (runtime.functions.send_audio_v2)(sender.instance, &frame) };
    }
    let connections = sender.connection_count();
    let changed = mailbox.replace_with_latest(&mut current);
    if connections > 0 || changed {
      // Preserve constant frame cadence for connected video receivers. Without
      // receivers, only refresh the SDK's cached frame when capture changes.
      sender.send(&mut current, quality.fps)?;
      frames_sent = frames_sent.saturating_add(1);
    }
    if connections == 0 {
      // A clocked send is not our timer when there is nothing to submit. Keep
      // discovery responsive without busy-spinning or feeding idle duplicates.
      std::thread::sleep(Duration::from_millis(100));
    }

    if last_status.elapsed() >= Duration::from_secs(1) {
      let age = current.captured_at.elapsed();
      let age_ms = u64::try_from(age.as_millis()).unwrap_or(u64::MAX);
      status.update(|value| {
        if value.phase != NdiPhase::Error {
          value.phase = NdiPhase::Broadcasting;
        }
        value.width = Some(current.width);
        value.height = Some(current.height);
        value.frames_sent = frames_sent;
        value.connection_count = connections;
        value.last_frame_age_ms = Some(age_ms);
        // Native capture skips unchanged pictures. An old frame alone cannot
        // distinguish a still slide from a frozen window; capture errors are
        // reported by the platform delegate instead.
        value.stalled = false;
      });
      last_status = Instant::now();
    }
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::ffi::CStr;

  #[test]
  fn source_name_storage_outlives_the_ffi_configuration() {
    let (source_name, configuration) = sender_configuration(NdiSource::Stage).unwrap();
    assert_eq!(
      unsafe { CStr::from_ptr(configuration.p_ndi_name) },
      source_name.as_c_str()
    );
    assert_eq!(source_name.to_str().unwrap(), NdiSource::Stage.name());
    assert!(configuration.clock_video);
    assert!(!configuration.clock_audio);
  }
}
