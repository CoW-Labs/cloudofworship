//! Records the sound this app plays, through Windows process loopback
//! (Windows 10 2004 or newer; see `win_audio`). It catches what the app's
//! pages play, YouTube and Vimeo embeds included, and nothing from other
//! programs.
//!
//! Used only while an embed slide is live on NDI (see inapp.rs): it hears the
//! whole app, so it is not the everyday source of NDI sound.
use std::sync::{
  atomic::{AtomicBool, Ordering},
  Arc,
};
use std::thread::JoinHandle;

use crate::win_audio::{self, Com, CHANNELS, RATE};

use super::pipeline::AudioFrame;

pub struct AppAudioCapture {
  stop: Arc<AtomicBool>,
  thread: Option<JoinHandle<()>>,
}

impl AppAudioCapture {
  /// Starts recording on its own thread. `sink` gets planar Float32 blocks at
  /// 48 kHz stereo; `failed` is called once if recording cannot start or
  /// stops on an error.
  pub fn start(
    sink: impl Fn(AudioFrame) + Send + 'static,
    failed: impl FnOnce(String) + Send + 'static,
  ) -> Self {
    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = stop.clone();
    let thread = std::thread::Builder::new()
      .name("cow-ndi-app-audio".into())
      .spawn(move || {
        if let Err(error) = record(&thread_stop, &sink) {
          if !thread_stop.load(Ordering::Acquire) {
            failed(error.message().to_string());
          }
        }
      })
      .ok();
    Self { stop, thread }
  }
}

impl Drop for AppAudioCapture {
  fn drop(&mut self) {
    self.stop.store(true, Ordering::Release);
    if let Some(thread) = self.thread.take() {
      let _ = thread.join();
    }
  }
}

fn record(stop: &AtomicBool, sink: &dyn Fn(AudioFrame)) -> windows::core::Result<()> {
  let _com = Com::init()?;
  let channels = CHANNELS as usize;
  win_audio::record(&win_audio::Source::ThisApp, stop, || {}, |samples, count| {
    let mut planar = vec![0f32; count * channels];
    if let Some(interleaved) = samples {
      for (frame, frame_samples) in interleaved.chunks_exact(channels).enumerate() {
        for (channel, sample) in frame_samples.iter().enumerate() {
          planar[channel * count + frame] = *sample;
        }
      }
    }
    // NDI and the sender take at most 8192 samples a block.
    for start in (0..count).step_by(8192) {
      let len = (count - start).min(8192);
      let mut block = Vec::with_capacity(len * channels);
      for channel in 0..channels {
        block.extend_from_slice(&planar[channel * count + start..channel * count + start + len]);
      }
      sink(AudioFrame { rate: RATE, channels: channels as u32, samples: len as u32, data: block });
    }
  })
}
