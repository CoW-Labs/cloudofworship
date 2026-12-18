//! The macOS sources: the microphone through FFmpeg, and this app's own
//! sound through ScreenCaptureKit.

use std::sync::atomic::Ordering;
use std::sync::Arc;

use screencapturekit::cm::CMSampleBufferExt;
use screencapturekit::prelude::*;

use super::{run_mic_ffmpeg, Mixer, APP, SAMPLE_RATE};

/// The running app audio capture.
pub(super) struct AppCapture(SCStream);

impl AppCapture {
  pub(super) fn stop(self) {
    let _ = self.0.stop_capture();
  }
}

/// Reads the microphone through its own FFmpeg process.
pub(super) fn run_mic(mixer: Arc<Mixer>, device: String) {
  run_mic_ffmpeg(mixer, device);
}

/// ScreenCaptureKit audio for this app only. The picture side is the smallest
/// the API allows at one frame a second: it is only here to carry the audio.
pub(super) fn start_app_capture(mixer: &Arc<Mixer>) -> Result<AppCapture, String> {
  let content = SCShareableContent::create()
    .with_on_screen_windows_only(false)
    .get()
    .map_err(|e| {
      format!(
        "macOS refused to list the apps ({e}). Allow Cloud of Worship in System Settings, \
         Privacy & Security, Screen & System Audio Recording."
      )
    })?;
  let display = content.displays().into_iter().next().ok_or("No display was found.")?;
  let pid = std::process::id() as i32;
  let apps = content.applications();
  let this_app = apps
    .iter()
    .find(|a| a.process_id() == pid)
    .ok_or("macOS did not list Cloud of Worship as a running app.")?;
  let filter = SCContentFilter::create()
    .with_display(&display)
    .with_including_applications(&[this_app], &[])
    .try_build()
    .map_err(|e| format!("Could not set up app audio capture ({e})."))?;
  let configuration = SCStreamConfiguration::new()
    .with_width(2)
    .with_height(2)
    .with_minimum_frame_interval(&CMTime::new(1, 1))
    .with_captures_audio(true)
    .with_sample_rate(SAMPLE_RATE as i32)
    .with_channel_count(2);

  let mut stream = SCStream::new(&filter, &configuration);
  let target = mixer.clone();
  let audio_handler = stream.add_output_handler(
    move |sample: CMSampleBuffer, kind: SCStreamOutputType| {
      if kind != SCStreamOutputType::Audio {
        return;
      }
      target.app_packets.fetch_add(1, Ordering::Relaxed);
      let Some(list) = sample.audio_buffer_list() else { return };
      let float = |data: &[u8]| -> Vec<f32> {
        data.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
      };
      let mut interleaved: Vec<f32>;
      if list.num_buffers() >= 2 {
        // One buffer per channel (the usual shape): weave left and right.
        let (Some(left), Some(right)) = (list.buffer(0), list.buffer(1)) else { return };
        let (left, right) = (float(left.data()), float(right.data()));
        let frames = left.len().min(right.len());
        interleaved = Vec::with_capacity(frames * 2);
        for i in 0..frames {
          interleaved.push(left[i]);
          interleaved.push(right[i]);
        }
      } else if let Some(buffer) = list.get(0) {
        let data = float(buffer.data());
        if buffer.number_channels >= 2 {
          interleaved = data;
        } else {
          interleaved = Vec::with_capacity(data.len() * 2);
          for sample in data {
            interleaved.push(sample);
            interleaved.push(sample);
          }
        }
      } else {
        return;
      }
      target.push(APP, &interleaved);
    },
    SCStreamOutputType::Audio,
  );
  if audio_handler.is_none() {
    return Err("macOS rejected the app audio capture.".into());
  }
  // The stream also produces tiny pictures; give them somewhere to go so the
  // system doesn't log a dropped frame for each one.
  let _ = stream.add_output_handler(|_: CMSampleBuffer, _: SCStreamOutputType| {}, SCStreamOutputType::Screen);
  stream
    .start_capture()
    .map_err(|e| format!("Could not start app audio capture ({e})."))?;
  Ok(AppCapture(stream))
}
