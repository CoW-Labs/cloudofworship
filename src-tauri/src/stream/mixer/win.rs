//! The Windows sources, both read in-process with WASAPI (see `win_audio`):
//! the microphone, and this app's own sound through process loopback. Nothing
//! runs beside the encoder, so the mixer costs no more than the plain
//! microphone input did: two event-driven threads that sleep between packets.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::win_audio::{self, Com, Source};

use super::{run_mic_ffmpeg, AppAudio, Mixer, APP, MIC};

/// How long Windows gets to open the app audio before the stream goes on
/// without it.
const OPEN_TIMEOUT: Duration = Duration::from_secs(6);

/// The running app audio capture.
pub(super) struct AppCapture {
  stop: Arc<AtomicBool>,
  thread: Option<JoinHandle<()>>,
}

impl AppCapture {
  pub(super) fn stop(mut self) {
    self.stop.store(true, Ordering::Release);
    if let Some(thread) = self.thread.take() {
      let _ = thread.join();
    }
  }
}

/// Feeds `samples` (or `count` frames of silence) to one mixer source.
/// `silence` is a reused buffer, so a quiet source allocates nothing.
fn feed(mixer: &Mixer, index: usize, samples: Option<&[f32]>, count: usize, silence: &mut Vec<f32>) {
  match samples {
    Some(samples) => mixer.push(index, samples),
    None => {
      silence.resize(count * 2, 0.0);
      mixer.push(index, &silence[..count * 2]);
    }
  }
}

/// Starts recording this app's own sound, and waits until Windows has opened
/// it so a failure can be shown in the panel.
pub(super) fn start_app_capture(mixer: &Arc<Mixer>) -> Result<AppCapture, String> {
  let stop = Arc::new(AtomicBool::new(false));
  let (opened, open_result) = mpsc::sync_channel::<Result<(), String>>(1);
  let thread = {
    let mixer = mixer.clone();
    let stop = stop.clone();
    std::thread::Builder::new()
      .name("cow-audio-app".into())
      .spawn(move || {
        let _com = match Com::init() {
          Ok(com) => com,
          Err(e) => {
            let _ = opened.send(Err(e.message().to_string()));
            return;
          }
        };
        let mut silence = Vec::new();
        let mut did_open = false;
        let result = win_audio::record(
          &Source::ThisApp,
          &stop,
          || {
            did_open = true;
            let _ = opened.send(Ok(()));
          },
          |samples, count| {
            mixer.app_packets.fetch_add(1, Ordering::Relaxed);
            feed(&mixer, APP, samples, count, &mut silence);
          },
        );
        if let Err(error) = result {
          // Before it opened: the caller reports it. After: say so here.
          if !did_open {
            let _ = opened.send(Err(error.message().to_string()));
          } else if !stop.load(Ordering::Acquire) {
            log::warn!("audio mixer: app audio stopped ({})", error.message());
            mixer.sources[APP].present.store(false, Ordering::Relaxed);
            *mixer.app_audio.lock().unwrap_or_else(|p| p.into_inner()) =
              AppAudio::Unavailable("Windows stopped sending this app's sound.".into());
          }
        }
      })
      .map_err(|e| format!("Could not start app audio capture ({e})."))?
  };
  let capture = AppCapture { stop, thread: Some(thread) };
  match open_result.recv_timeout(OPEN_TIMEOUT) {
    Ok(Ok(())) => Ok(capture),
    Ok(Err(reason)) => {
      capture.stop();
      Err(format!(
        "Windows could not record this app's sound ({reason}). It needs Windows 10 version 2004 or newer."
      ))
    }
    Err(_) => {
      capture.stop();
      Err("Windows did not open this app's sound in time.".into())
    }
  }
}

/// Reads the microphone with WASAPI, restarting it if the device drops out
/// (it is looked up by name each time, so unplugging and replugging works).
/// If Windows has no input by that name, falls back to the FFmpeg reader.
pub(super) fn run_mic(mixer: Arc<Mixer>, device: String) {
  let _com = match Com::init() {
    Ok(com) => com,
    Err(e) => {
      log::warn!("audio mixer: COM unavailable for the microphone ({}); using FFmpeg", e.message());
      return run_mic_ffmpeg(mixer, device);
    }
  };
  let source = Source::Input(device.clone());
  let mut silence = Vec::new();
  let mut ever_opened = false;
  let mut failures = 0;
  while !mixer.stop.load(Ordering::Acquire) {
    let started = Instant::now();
    let mut opened = false;
    let result = win_audio::record(
      &source,
      &mixer.stop,
      || opened = true,
      |samples, count| feed(&mixer, MIC, samples, count, &mut silence),
    );
    if mixer.stop.load(Ordering::Acquire) {
      break;
    }
    let reason = match &result {
      Ok(()) => "ended".to_string(),
      Err(e) => e.message().to_string(),
    };
    if !opened && !ever_opened {
      log::warn!("audio mixer: WASAPI could not open the microphone ({reason}); using FFmpeg");
      return run_mic_ffmpeg(mixer, device);
    }
    ever_opened |= opened;
    failures = if started.elapsed() > Duration::from_secs(10) { 1 } else { failures + 1 };
    if failures >= 5 {
      log::warn!("audio mixer: the microphone keeps dropping out; giving up on it");
      mixer.sources[MIC].present.store(false, Ordering::Relaxed);
      break;
    }
    log::warn!("audio mixer: the microphone input stopped ({reason}); restarting it");
    std::thread::sleep(Duration::from_secs(1));
  }
}
