//! In-process hardware H.264/HEVC encoding with Media Foundation (Windows).
//!
//! The Windows twin of `vt_encoder`. The GPU's video processor scales and
//! converts each captured frame straight into one of this encoder's own NV12
//! textures (see `d3d_nv12::Nv12Converter::blit_into`), and the GPU's hardware
//! encoder (Intel Quick Sync, NVIDIA NVENC or AMD VCE, through their Media
//! Foundation transforms) reads that texture where it is. Nothing is copied
//! back to the CPU and no raw frames cross a pipe: only the compressed stream,
//! a few hundred KB a second, goes to FFmpeg, which muxes it with the audio.
//!
//! Hardware encoders are asynchronous transforms. They announce, through
//! their event queue, when they can take a frame (`METransformNeedInput`) and
//! when one is encoded (`METransformHaveOutput`). One thread here waits on
//! those events and collects the output; the pacer submits frames, waiting
//! for the encoder's go-ahead. Frames are stamped with the pacer's ticks at the
//! tier's rate and keep them all the way to FFmpeg, and low-latency mode keeps
//! B-frames out.

use std::ffi::c_void;
use std::io::Write;
use std::mem::ManuallyDrop;
use std::process::ChildStdin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::core::{Interface, GUID, PWSTR};
use windows::Win32::Foundation::LUID;
use windows::Win32::Graphics::Direct3D11::{
  ID3D11Device, ID3D11Multithread, ID3D11Texture2D, D3D11_BIND_RENDER_TARGET,
  D3D11_BIND_SHADER_RESOURCE, D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_NV12, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};
use windows::Win32::System::Variant::VARIANT;

use super::super::quality::Codec;
use super::super::StreamQuality;
use super::timed_video::{self, KeyframeTimer, PendingFrames};
use super::{encoded_format, EncodedFrame, FailHandler};

/// Encoder input textures. The encoder can hold a few frames at once in
/// low-latency mode; the rest let a new picture land while those are read.
const POOL_SIZE: usize = 6;
/// 100-nanosecond units, Media Foundation's clock.
const HNS_PER_SECOND: i64 = 10_000_000;
/// How long the pacer waits for the encoder to accept a frame before giving
/// the stream up as stuck.
const STALL_LIMIT: Duration = Duration::from_secs(3);

/// A hardware encoder transform with its D3D11 device. Media Foundation's
/// hardware transforms are free-threaded, and the device is put in
/// multithread-protected mode before anything shares it.
pub struct MfEncoder {
  transform: IMFTransform,
  codec_api: ICodecAPI,
  /// Keeps the device bound to the transform for its lifetime.
  _manager: IMFDXGIDeviceManager,
  /// The encoder's input textures, written by the GPU video processor.
  pool: Vec<ID3D11Texture2D>,
  /// For each texture, the index of the last frame submitted from it, for
  /// picking the one unused longest.
  last_use: Mutex<Vec<Option<u64>>>,
  fps: u32,
  width: u32,
  height: u32,
  codec: Codec,
  name: String,
  /// Frames submitted so far, which is also the next frame's index.
  submitted: AtomicU64,
  keyframe_wanted: AtomicBool,
  keyframes: Mutex<KeyframeTimer>,
  shared: Arc<Shared>,
  events: Mutex<Option<Worker>>,
  writer: Mutex<Option<Worker>>,
}

// See the struct comment: the transform, codec API and device are free-threaded.
unsafe impl Send for MfEncoder {}
unsafe impl Sync for MfEncoder {}

/// State the event thread shares with the pacer.
struct Shared {
  /// Frames the encoder has said it can take and hasn't been given yet.
  credits: Mutex<u32>,
  credit_ready: Condvar,
  /// Frames encoded (or dropped by the encoder) so far.
  completed: AtomicU64,
  dropped: AtomicU64,
  fps: u32,
  /// The frames inside the encoder.
  pending: Mutex<PendingFrames>,
  /// A frame came out after one that belongs behind it (B-frames, although
  /// they are asked to be off).
  reordered: AtomicBool,
  failed: AtomicBool,
  /// Why it failed, for the pacer to pass on.
  reason: Mutex<Option<String>>,
  /// Encoded frames delivered to FFmpeg's stdin.
  written: AtomicU64,
  output: Mutex<Option<Output>>,
  /// The stream's parameter sets, repeated before every keyframe so a pusher
  /// that reconnects can start decoding there.
  parameter_sets: Mutex<Vec<u8>>,
  /// One access unit being assembled, reused so each frame doesn't allocate.
  scratch: Mutex<Vec<u8>>,
  #[cfg(test)]
  sink: Mutex<Vec<u8>>,
}

struct Output {
  frames: mpsc::SyncSender<EncodedFrame>,
  fail: FailHandler,
}

/// Where a failure came from: the GPU encoder itself, which streams then stop
/// using for the rest of the run, or what its output goes to (FFmpeg gone, a
/// pipe that stopped draining), which switching encoders wouldn't fix.
#[derive(Clone, Copy, PartialEq)]
enum Fault {
  Gpu,
  Output,
}

impl Shared {
  fn fail(&self, message: String, fault: Fault) {
    if self.failed.swap(true, Ordering::AcqRel) {
      return;
    }
    // Recorded before anyone hears of the failure, so the session that ends
    // because of it already knows to carry on without the GPU encoder.
    if fault == Fault::Gpu {
      mark_broken(&message);
    }
    log::warn!("stream: hardware encoder failed: {message}");
    *self.reason.lock().unwrap_or_else(|p| p.into_inner()) = Some(message.clone());
    if let Some(output) = self.output.lock().unwrap_or_else(|p| p.into_inner()).as_ref() {
      (output.fail)(message);
    }
    self.credit_ready.notify_all();
  }
}

/// Media Foundation is started once per process and left running.
fn startup() -> Result<(), String> {
  static STARTED: OnceLock<Result<(), String>> = OnceLock::new();
  STARTED
    .get_or_init(|| {
      unsafe { MFStartup(MF_VERSION, MFSTARTUP_LITE) }
        .map_err(|error| format!("Media Foundation is unavailable ({error})."))
    })
    .clone()
}

/// Joins the calling thread to the multithreaded COM apartment, which Media
/// Foundation needs on every thread that calls into it. Harmless if already
/// joined.
pub fn join_com() {
  unsafe {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
  }
}

impl MfEncoder {
  /// A hardware encoder for `width`×`height` frames at `quality`, reading
  /// textures on `device`, or the reason this computer can't have one (the
  /// caller then encodes in FFmpeg).
  pub fn new(device: &ID3D11Device, width: u32, height: u32, quality: StreamQuality) -> Result<Self, String> {
    startup()?;
    join_com();
    // The capture, the video processor and the encoder all use the device's
    // one immediate context from their own threads.
    unsafe {
      let context = device
        .GetImmediateContext()
        .map_err(|e| format!("The graphics card gave no device context ({e})."))?;
      let multithread: ID3D11Multithread =
        context.cast().map_err(|e| format!("This graphics driver can't share its device ({e})."))?;
      let _ = multithread.SetMultithreadProtected(true);
    }

    let (transform, name) = activate_encoder(device, quality.codec)?;
    let result = Self::configure(device, transform.clone(), name.clone(), width, height, quality);
    if result.is_err() {
      // An unlocked async transform must be shut down, or its worker threads
      // outlive it.
      if let Ok(shutdown) = transform.cast::<IMFShutdown>() {
        let _ = unsafe { shutdown.Shutdown() };
      }
    }
    result
  }

  fn configure(
    device: &ID3D11Device,
    transform: IMFTransform,
    name: String,
    width: u32,
    height: u32,
    quality: StreamQuality,
  ) -> Result<Self, String> {
    let codec_api: ICodecAPI = transform
      .cast()
      .map_err(|e| format!("{name} takes no encoder settings ({e})."))?;

    let mut token = 0u32;
    let mut manager = None;
    unsafe {
      MFCreateDXGIDeviceManager(&mut token, &mut manager)
        .map_err(|e| format!("Could not share the graphics card with the encoder ({e})."))?;
    }
    let manager = manager.ok_or("Media Foundation gave no device manager.")?;
    unsafe {
      manager
        .ResetDevice(device, token)
        .map_err(|e| format!("The encoder can't use this graphics card ({e})."))?;
      transform
        .ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER, manager.as_raw() as usize)
        .map_err(|e| format!("{name} won't read video from the graphics card ({e})."))?;
    }

    // Rate control and latency go in before the media types: several
    // encoders fix their buffering when the output type is set.
    let kbps = quality.video_kbps;
    let settings: [(&GUID, VARIANT, bool); 7] = [
      (&CODECAPI_AVEncCommonRateControlMode, VARIANT::from(eAVEncCommonRateControlMode_CBR.0 as u32), true),
      (&CODECAPI_AVEncCommonMeanBitRate, VARIANT::from(kbps * 1000), true),
      (&CODECAPI_AVEncCommonBufferSize, VARIANT::from(kbps * 2000), false),
      (&CODECAPI_AVEncCommonLowLatency, VARIANT::from(true), false),
      (&CODECAPI_AVEncMPVGOPSize, VARIANT::from(quality.keyframe_interval()), true),
      (&CODECAPI_AVEncMPVDefaultBPictureCount, VARIANT::from(0u32), false),
      (&CODECAPI_AVEncCommonQualityVsSpeed, VARIANT::from(50u32), false),
    ];
    for (key, value, required) in settings {
      if let Err(error) = unsafe { codec_api.SetValue(key, &value) } {
        if required {
          return Err(format!("{name} rejected a stream setting ({error})."));
        }
        log::info!("stream: {name} ignores an optional setting ({error})");
      }
    }

    let subtype = match quality.codec {
      Codec::H264 => MFVideoFormat_H264,
      Codec::Hevc => MFVideoFormat_HEVC,
    };
    unsafe {
      let output = video_type(&subtype, width, height, quality.fps)?;
      output.SetUINT32(&MF_MT_AVG_BITRATE, kbps * 1000).map_err(type_error)?;
      let profile = match quality.codec {
        Codec::H264 => eAVEncH264VProfile_High.0 as u32,
        Codec::Hevc => eAVEncH265VProfile_Main_420_8.0 as u32,
      };
      output.SetUINT32(&MF_MT_MPEG2_PROFILE, profile).map_err(type_error)?;
      transform
        .SetOutputType(0, &output, 0)
        .map_err(|e| format!("{name} can't encode {width}x{height} at {} fps ({e}).", quality.fps))?;
      let input = video_type(&MFVideoFormat_NV12, width, height, quality.fps)?;
      transform
        .SetInputType(0, &input, 0)
        .map_err(|e| format!("{name} won't take {width}x{height} NV12 ({e})."))?;
    }

    let pool = (0..POOL_SIZE)
      .map(|_| input_texture(device, width, height))
      .collect::<Result<Vec<_>, _>>()?;

    let shared = Arc::new(Shared {
      credits: Mutex::new(0),
      credit_ready: Condvar::new(),
      completed: AtomicU64::new(0),
      dropped: AtomicU64::new(0),
      fps: quality.fps.max(1),
      pending: Mutex::new(PendingFrames::default()),
      reordered: AtomicBool::new(false),
      failed: AtomicBool::new(false),
      reason: Mutex::new(None),
      written: AtomicU64::new(0),
      output: Mutex::new(None),
      parameter_sets: Mutex::new(Vec::new()),
      scratch: Mutex::new(Vec::with_capacity(1 << 20)),
      #[cfg(test)]
      sink: Mutex::new(Vec::new()),
    });

    let generator: IMFMediaEventGenerator = transform
      .cast()
      .map_err(|e| format!("{name} isn't an asynchronous encoder ({e})."))?;
    let events = {
      let (transform, shared, codec) = (SendTransform(transform.clone()), shared.clone(), quality.codec);
      let generator = SendGenerator(generator);
      Worker::spawn("cow-stream-mf-events", move || {
        let (transform, generator) = (transform, generator);
        run_events(&transform.0, &generator.0, &shared, codec)
      })
      .map_err(|e| format!("Could not start the encoder's event thread ({e})."))?
    };

    let encoder = Self {
      transform,
      codec_api,
      _manager: manager,
      pool,
      last_use: Mutex::new(vec![None; POOL_SIZE]),
      fps: quality.fps,
      width,
      height,
      codec: quality.codec,
      name,
      submitted: AtomicU64::new(0),
      keyframe_wanted: AtomicBool::new(false),
      keyframes: Mutex::new(KeyframeTimer::new(quality.keyframe_interval())),
      shared,
      events: Mutex::new(Some(events)),
      writer: Mutex::new(None),
    };
    unsafe {
      encoder
        .transform
        .ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)
        .and_then(|_| encoder.transform.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0))
        .map_err(|e| format!("{} wouldn't start ({e}).", encoder.name))?;
    }
    Ok(encoder)
  }

  /// The encoder's name, for the log.
  pub fn name(&self) -> &str {
    &self.name
  }

  /// The encoder's input textures; the capture converts frames into these.
  pub fn textures(&self) -> &[ID3D11Texture2D] {
    &self.pool
  }

  /// A texture the encoder isn't reading, to convert the next picture into,
  /// or `None` while every one of them is still queued in the encoder (the
  /// caller keeps showing the previous picture).
  pub fn free_texture(&self) -> Option<usize> {
    let last_use = self.last_use.lock().unwrap_or_else(|p| p.into_inner());
    let pending = self.shared.pending.lock().unwrap_or_else(|p| p.into_inner());
    // Least recently used first, so a texture just handed over is never the
    // one overwritten.
    (0..self.pool.len())
      .filter(|&slot| !pending.uses(slot))
      .min_by_key(|&slot| last_use[slot].map_or(-1, |frame| frame as i64))
  }

  /// Sends encoded frames to `stdin` from a writer thread of their own, so a
  /// slow pipe never holds up the encoder.
  pub fn attach(&self, stdin: Arc<Mutex<Option<ChildStdin>>>, fail: FailHandler) -> Result<(), String> {
    let (frames, pending) = mpsc::sync_channel::<EncodedFrame>(self.fps as usize);
    let shared = self.shared.clone();
    let mut header =
      timed_video::stream_header(encoded_format(self.codec), self.width, self.height, self.fps);
    let writer = Worker::spawn("cow-stream-video-writer", move || {
        for frame in pending {
          let mut slot = stdin.lock().unwrap_or_else(|p| p.into_inner());
          let Some(pipe) = slot.as_mut() else { return };
          header.extend(timed_video::frame_header(frame.tick, frame.keyframe, frame.data.len()));
          let sent = pipe.write_all(&header).and_then(|_| pipe.write_all(&frame.data));
          header.clear();
          if sent.is_err() {
            drop(slot);
            shared.fail("The stream encoder stopped accepting video.".into(), Fault::Output);
            return;
          }
          shared.written.fetch_add(1, Ordering::Release);
        }
      })
      .map_err(|e| format!("Could not start the video writer ({e})."))?;
    *self.writer.lock().unwrap_or_else(|p| p.into_inner()) = Some(writer);
    *self.shared.output.lock().unwrap_or_else(|p| p.into_inner()) = Some(Output { frames, fail });
    Ok(())
  }

  /// The next frame will be a keyframe (the pusher reconnected).
  pub fn request_keyframe(&self) {
    self.keyframe_wanted.store(true, Ordering::Release);
  }

  /// Encodes the picture in `slot` as the frame at `tick`. Ticks only go up.
  pub fn encode(&self, slot: usize, tick: u64) -> Result<(), String> {
    let asked = self.keyframe_wanted.swap(false, Ordering::AcqRel);
    let force = self.keyframes.lock().unwrap_or_else(|p| p.into_inner()).wants(tick, asked);
    self.submit(slot, tick, force).map_err(|error| {
      // Anything not already put down to the output is the encoder's own.
      self.shared.fail(error.clone(), Fault::Gpu);
      error
    })
  }

  /// Changes the bitrate while encoding. Not every driver allows it, and some
  /// accept it without effect, which `bitrate` notices from the output.
  pub fn set_bitrate(&self, video_kbps: u32) -> Result<(), String> {
    unsafe {
      self
        .codec_api
        .SetValue(&CODECAPI_AVEncCommonMeanBitRate, &VARIANT::from(video_kbps * 1000))
        .map_err(|e| format!("{} refused ({e})", self.name))?;
      // Optional, as when the encoder was set up.
      let _ = self.codec_api.SetValue(&CODECAPI_AVEncCommonBufferSize, &VARIANT::from(video_kbps * 2000));
    }
    Ok(())
  }

  fn submit(&self, slot: usize, tick: u64, keyframe: bool) -> Result<(), String> {
    self.wait_for_room()?;
    let index = self.submitted.fetch_add(1, Ordering::AcqRel);
    {
      // Before the encoder has it: the frame can come out on the event thread
      // before `ProcessInput` returns, and the capture mustn't take its texture.
      let mut last_use = self.last_use.lock().unwrap_or_else(|p| p.into_inner());
      self.shared.pending.lock().unwrap_or_else(|p| p.into_inner()).push(tick, slot);
      last_use[slot] = Some(index);
    }
    let duration = HNS_PER_SECOND / self.fps.max(1) as i64;
    unsafe {
      let buffer = MFCreateDXGISurfaceBuffer(&ID3D11Texture2D::IID, &self.pool[slot], 0, false)
        .map_err(|e| format!("Could not hand a frame to the encoder ({e})."))?;
      if let Ok(planes) = buffer.cast::<IMF2DBuffer>() {
        if let Ok(length) = planes.GetContiguousLength() {
          let _ = buffer.SetCurrentLength(length);
        }
      }
      let sample = MFCreateSample().map_err(|e| format!("Could not create a video sample ({e})."))?;
      sample.AddBuffer(&buffer).map_err(|e| format!("Could not fill a video sample ({e})."))?;
      sample.SetSampleTime(tick_time(tick, self.fps)).map_err(|e| format!("Could not time a frame ({e})."))?;
      sample.SetSampleDuration(duration).map_err(|e| format!("Could not time a frame ({e})."))?;
      if keyframe {
        let _ = self.codec_api.SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &VARIANT::from(1u32));
      }
      self.transform.ProcessInput(0, &sample, 0).map_err(|e| {
        let message = format!("{} stopped accepting frames ({e}).", self.name);
        self.shared.fail(message.clone(), Fault::Gpu);
        message
      })?;
    }
    Ok(())
  }

  /// Waits until the encoder has asked for a frame and the writer isn't more
  /// than a second behind. Only the pacer waits here; the encoder and the
  /// writer keep draining meanwhile.
  fn wait_for_room(&self) -> Result<(), String> {
    let started = Instant::now();
    let backlog_limit = self.fps as u64;
    loop {
      if self.shared.failed.load(Ordering::Acquire) {
        let reason = self.shared.reason.lock().unwrap_or_else(|p| p.into_inner()).clone();
        return Err(reason.unwrap_or_else(|| "The stream encoder stopped accepting video.".into()));
      }
      let attached = self.shared.output.lock().unwrap_or_else(|p| p.into_inner()).is_some();
      let in_flight = self
        .submitted
        .load(Ordering::Acquire)
        .saturating_sub(self.shared.written.load(Ordering::Acquire))
        .saturating_sub(self.shared.dropped.load(Ordering::Relaxed));
      let waiting_on_output = attached && in_flight >= backlog_limit;
      if !waiting_on_output {
        let mut credits = self.shared.credits.lock().unwrap_or_else(|p| p.into_inner());
        if *credits > 0 {
          *credits -= 1;
          return Ok(());
        }
        let (guard, _) = self
          .shared
          .credit_ready
          .wait_timeout(credits, Duration::from_millis(20))
          .unwrap_or_else(|p| p.into_inner());
        drop(guard);
      } else {
        std::thread::sleep(Duration::from_millis(2));
      }
      if started.elapsed() >= STALL_LIMIT {
        let (message, fault) = if waiting_on_output {
          ("The stream encoder stopped accepting video.".to_string(), Fault::Output)
        } else {
          (format!("{} stopped taking frames for three seconds.", self.name), Fault::Gpu)
        };
        self.shared.fail(message.clone(), fault);
        return Err(message);
      }
    }
  }

  /// Frames the encoder dropped so far.
  pub fn dropped(&self) -> u64 {
    self.shared.dropped.load(Ordering::Relaxed)
  }

  #[cfg(test)]
  fn completed(&self) -> u64 {
    self.shared.completed.load(Ordering::Acquire)
  }

  #[cfg(test)]
  fn take_output(&self) -> Vec<u8> {
    std::mem::take(&mut *self.shared.sink.lock().unwrap())
  }

  #[cfg(test)]
  fn codec(&self) -> Codec {
    self.codec
  }
}

impl Drop for MfEncoder {
  fn drop(&mut self) {
    unsafe {
      let _ = self.transform.ProcessMessage(MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0);
      // Shutting the transform down ends its event queue, which ends the
      // event thread; nothing in flight is wanted once the stream stops.
      if let Ok(shutdown) = self.transform.cast::<IMFShutdown>() {
        let _ = shutdown.Shutdown();
      }
    }
    if let Some(events) = self.events.get_mut().unwrap_or_else(|p| p.into_inner()).take() {
      events.finish(Duration::from_secs(2));
    }
    // Closing the channel ends the writer once it has sent what it holds.
    self.shared.output.lock().unwrap_or_else(|p| p.into_inner()).take();
    if let Some(writer) = self.writer.get_mut().unwrap_or_else(|p| p.into_inner()).take() {
      writer.finish(Duration::from_secs(2));
    }
  }
}

/// A helper thread and a way to tell it has ended, so stopping waits for it
/// only so long: a driver that never returns must not freeze go-live or stop.
struct Worker {
  handle: JoinHandle<()>,
  ended: mpsc::Receiver<()>,
}

impl Worker {
  fn spawn(name: &str, body: impl FnOnce() + Send + 'static) -> std::io::Result<Self> {
    let (done, ended) = mpsc::channel::<()>();
    let handle = std::thread::Builder::new().name(name.into()).spawn(move || {
      let _done = done; // dropped when the thread ends, however it ends
      body();
    })?;
    Ok(Self { handle, ended })
  }

  fn finish(self, within: Duration) {
    match self.ended.recv_timeout(within) {
      Err(mpsc::RecvTimeoutError::Timeout) => {
        log::warn!("stream: {} did not stop in time; leaving it", self.handle.thread().name().unwrap_or("encoder thread"));
      }
      _ => {
        let _ = self.handle.join();
      }
    }
  }
}

struct SendTransform(IMFTransform);
unsafe impl Send for SendTransform {}
struct SendGenerator(IMFMediaEventGenerator);
unsafe impl Send for SendGenerator {}

/// Waits on the transform's events: counts its requests for input and
/// collects each encoded frame as it is announced.
fn run_events(
  transform: &IMFTransform,
  generator: &IMFMediaEventGenerator,
  shared: &Shared,
  codec: Codec,
) {
  join_com();
  loop {
    let event = match unsafe { generator.GetEvent(MEDIA_EVENT_GENERATOR_GET_EVENT_FLAGS(0)) } {
      Ok(event) => event,
      Err(error) => {
        if error.code() != MF_E_SHUTDOWN {
          shared.fail(format!("The hardware encoder stopped ({error})."), Fault::Gpu);
        }
        return;
      }
    };
    let Ok(kind) = (unsafe { event.GetType() }) else { continue };
    #[allow(non_upper_case_globals)]
    match MF_EVENT_TYPE(kind as i32) {
      METransformNeedInput => {
        *shared.credits.lock().unwrap_or_else(|p| p.into_inner()) += 1;
        shared.credit_ready.notify_all();
      }
      METransformHaveOutput => {
        if let Err(error) = collect_output(transform, shared, codec) {
          shared.fail(error, Fault::Gpu);
          return;
        }
      }
      MEError => {
        let status = unsafe { event.GetStatus() }.map(|s| s.0).unwrap_or(0);
        shared.fail(format!("The hardware encoder reported an error ({status:#x})."), Fault::Gpu);
        return;
      }
      _ => {}
    }
  }
}

/// Takes one encoded frame from the transform and sends it on as an Annex B
/// access unit. An asynchronous transform allows exactly one `ProcessOutput`
/// per `METransformHaveOutput` (a second fails with E_UNEXPECTED), so this
/// never asks twice.
fn collect_output(transform: &IMFTransform, shared: &Shared, codec: Codec) -> Result<(), String> {
  // Asked each time: a format change can alter who allocates output.
  let info = unsafe { transform.GetOutputStreamInfo(0) }.ok();
  let provides_samples =
    info.is_none_or(|info| info.dwFlags & MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 as u32 != 0);
  let sample = if provides_samples {
    None
  } else {
    let size = info.map_or(0, |info| info.cbSize).max(1 << 20);
    unsafe {
      let sample = MFCreateSample().map_err(|e| format!("Could not create an output sample ({e})."))?;
      let buffer = MFCreateMemoryBuffer(size).map_err(|e| format!("Could not create an output buffer ({e})."))?;
      sample.AddBuffer(&buffer).map_err(|e| format!("Could not fill an output sample ({e})."))?;
      Some(sample)
    }
  };
  let mut buffers = [MFT_OUTPUT_DATA_BUFFER {
    dwStreamID: 0,
    pSample: ManuallyDrop::new(sample),
    dwStatus: 0,
    pEvents: ManuallyDrop::new(None),
  }];
  let mut status = 0u32;
  let result = unsafe { transform.ProcessOutput(0, &mut buffers, &mut status) };
  let sample = unsafe { ManuallyDrop::take(&mut buffers[0].pSample) };
  unsafe { ManuallyDrop::drop(&mut buffers[0].pEvents) };
  match result {
    Ok(()) => {}
    Err(error) if error.code() == MF_E_TRANSFORM_STREAM_CHANGE => {
      // The encoder settled its output format (Intel's does on the first
      // frame): accept what it offers. The frame follows with its own
      // METransformHaveOutput.
      unsafe {
        let offered = transform
          .GetOutputAvailableType(0, 0)
          .map_err(|e| format!("The encoder changed format without saying how ({e})."))?;
        transform
          .SetOutputType(0, &offered, 0)
          .map_err(|e| format!("Could not follow the encoder's format change ({e})."))?;
      }
      return Ok(());
    }
    Err(error) if error.code() == MF_E_TRANSFORM_NEED_MORE_INPUT => return Ok(()),
    Err(error) => return Err(format!("The hardware encoder failed to deliver a frame ({error}).")),
  }
  let reported = sample
    .as_ref()
    .and_then(|sample| unsafe { sample.GetSampleTime() }.ok())
    .map(|time| time_tick(time, shared.fps));
  let finished = shared.pending.lock().unwrap_or_else(|p| p.into_inner()).finish(reported);
  let Some(timed_video::FinishedFrame { tick, lost, reordered }) = finished else {
    return Err("The hardware encoder produced a frame it wasn't given.".into());
  };
  // FFmpeg puts these right as long as each keeps its own time.
  if reordered && !shared.reordered.swap(true, Ordering::AcqRel) {
    log::warn!("stream: the hardware encoder sends frames out of order");
  }
  if lost > 0 {
    shared.dropped.fetch_add(lost, Ordering::Relaxed);
    shared.completed.fetch_add(lost, Ordering::AcqRel);
  }
  let Some(sample) = sample else {
    shared.dropped.fetch_add(1, Ordering::Relaxed);
    shared.completed.fetch_add(1, Ordering::AcqRel);
    return Ok(());
  };
  let keyframe = unsafe { sample.GetUINT32(&MFSampleExtension_CleanPoint) }.unwrap_or(0) != 0;
  let mut scratch = shared.scratch.lock().unwrap_or_else(|p| p.into_inner());
  unsafe {
    let buffer = sample
      .ConvertToContiguousBuffer()
      .map_err(|e| format!("Could not read an encoded frame ({e})."))?;
    let mut data = std::ptr::null_mut();
    let mut length = 0u32;
    buffer
      .Lock(&mut data, None, Some(&mut length))
      .map_err(|e| format!("Could not read an encoded frame ({e})."))?;
    let bytes = std::slice::from_raw_parts(data, length as usize);
    let mut parameter_sets = shared.parameter_sets.lock().unwrap_or_else(|p| p.into_inner());
    access_unit(bytes, codec, keyframe, &mut parameter_sets, &mut scratch);
    let _ = buffer.Unlock();
  }
  shared.completed.fetch_add(1, Ordering::AcqRel);

  #[cfg(test)]
  shared.sink.lock().unwrap().extend_from_slice(&scratch);

  let guard = shared.output.lock().unwrap_or_else(|p| p.into_inner());
  if let Some(output) = guard.as_ref() {
    let frame = EncodedFrame { tick, keyframe, data: scratch.clone() };
    if output.frames.try_send(frame).is_err() {
      drop(guard);
      shared.fail("The stream encoder could not keep up with the video output.".into(), Fault::Output);
    }
  }
  Ok(())
}

/// A tick as Media Foundation time, and back.
fn tick_time(tick: u64, fps: u32) -> i64 {
  (tick as i64 * HNS_PER_SECOND) / fps.max(1) as i64
}

fn time_tick(time: i64, fps: u32) -> u64 {
  ((time.max(0) as u128 * fps as u128 + HNS_PER_SECOND as u128 / 2) / HNS_PER_SECOND as u128) as u64
}

/// The NAL unit types that matter here, per codec.
struct NalKinds {
  delimiter: u8,
  parameter_sets: &'static [u8],
}

fn nal_kinds(codec: Codec) -> NalKinds {
  match codec {
    Codec::H264 => NalKinds { delimiter: 9, parameter_sets: &[7, 8] },
    Codec::Hevc => NalKinds { delimiter: 35, parameter_sets: &[32, 33, 34] },
  }
}

fn nal_type(codec: Codec, nal: &[u8]) -> u8 {
  match (codec, nal.first()) {
    (Codec::H264, Some(byte)) => byte & 0x1F,
    (Codec::Hevc, Some(byte)) => (byte >> 1) & 0x3F,
    (_, None) => 0xFF,
  }
}

/// Splits an Annex B byte stream into its NAL units (without start codes).
fn nal_units(stream: &[u8]) -> Vec<&[u8]> {
  let mut starts = Vec::new();
  let mut i = 0;
  while i + 3 <= stream.len() {
    if stream[i] == 0 && stream[i + 1] == 0 && stream[i + 2] == 1 {
      starts.push(i + 3);
      i += 3;
    } else {
      i += 1;
    }
  }
  let mut units = Vec::with_capacity(starts.len());
  for (n, &start) in starts.iter().enumerate() {
    let mut end = starts.get(n + 1).map_or(stream.len(), |next| next - 3);
    // A four-byte start code leaves its leading zero on the previous unit.
    while end > start && stream[end - 1] == 0 && n + 1 < starts.len() {
      end -= 1;
    }
    if end > start {
      units.push(&stream[start..end]);
    }
  }
  units
}

/// Writes one encoded frame as an Annex B access unit, the shape `vt_encoder`
/// sends: a delimiter, the parameter sets on keyframes (remembered from the
/// first keyframe that carried them), then the frame's own NAL units.
fn access_unit(encoded: &[u8], codec: Codec, keyframe: bool, parameter_sets: &mut Vec<u8>, out: &mut Vec<u8>) {
  const START: [u8; 4] = [0, 0, 0, 1];
  let kinds = nal_kinds(codec);
  let units = nal_units(encoded);
  let carries_sets = units.iter().any(|nal| kinds.parameter_sets.contains(&nal_type(codec, nal)));
  if carries_sets {
    parameter_sets.clear();
    for nal in units.iter().filter(|nal| kinds.parameter_sets.contains(&nal_type(codec, nal))) {
      parameter_sets.extend_from_slice(&START);
      parameter_sets.extend_from_slice(nal);
    }
  }
  out.clear();
  out.extend_from_slice(&START);
  match codec {
    Codec::H264 => out.extend_from_slice(&[0x09, 0xF0]),
    Codec::Hevc => out.extend_from_slice(&[0x46, 0x01, 0x50]),
  }
  if keyframe && !carries_sets {
    out.extend_from_slice(parameter_sets);
  }
  for nal in units.iter().filter(|nal| nal_type(codec, nal) != kinds.delimiter) {
    out.extend_from_slice(&START);
    out.extend_from_slice(nal);
  }
}

/// A video media type with the size, rate and colour every stream here has:
/// progressive, square pixels, BT.709 studio range (what `d3d_nv12` produces).
unsafe fn video_type(subtype: &GUID, width: u32, height: u32, fps: u32) -> Result<IMFMediaType, String> {
  unsafe {
    let media_type = MFCreateMediaType().map_err(type_error)?;
    media_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(type_error)?;
    media_type.SetGUID(&MF_MT_SUBTYPE, subtype).map_err(type_error)?;
    media_type.SetUINT64(&MF_MT_FRAME_SIZE, ((width as u64) << 32) | height as u64).map_err(type_error)?;
    media_type.SetUINT64(&MF_MT_FRAME_RATE, ((fps as u64) << 32) | 1).map_err(type_error)?;
    media_type.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1).map_err(type_error)?;
    media_type
      .SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)
      .map_err(type_error)?;
    let _ = media_type.SetUINT32(&MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709.0 as u32);
    let _ = media_type.SetUINT32(&MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709.0 as u32);
    let _ = media_type.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32);
    let _ = media_type.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32);
    Ok(media_type)
  }
}

fn type_error(error: windows::core::Error) -> String {
  format!("Could not describe the video format ({error}).")
}

/// An NV12 texture the video processor can write and the encoder can read.
fn input_texture(device: &ID3D11Device, width: u32, height: u32) -> Result<ID3D11Texture2D, String> {
  let desc = D3D11_TEXTURE2D_DESC {
    Width: width,
    Height: height,
    MipLevels: 1,
    ArraySize: 1,
    Format: DXGI_FORMAT_NV12,
    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
    Usage: D3D11_USAGE_DEFAULT,
    BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
    CPUAccessFlags: 0,
    MiscFlags: 0,
  };
  let mut texture = None;
  unsafe {
    device
      .CreateTexture2D(&desc, None, Some(&mut texture))
      .map_err(|e| format!("Could not allocate the encoder's frames ({e})."))?;
  }
  texture.ok_or_else(|| "The graphics card gave no encoder frame.".to_string())
}

/// The graphics adapter `device` runs on.
fn adapter_luid(device: &ID3D11Device) -> Option<LUID> {
  unsafe {
    let dxgi: IDXGIDevice = device.cast().ok()?;
    Some(dxgi.GetAdapter().ok()?.GetDesc().ok()?.AdapterLuid)
  }
}

/// Finds and unlocks the hardware encoder on the same graphics card as
/// `device` (a laptop with two GPUs lists both, and only the one that owns the
/// textures can read them).
fn activate_encoder(device: &ID3D11Device, codec: Codec) -> Result<(IMFTransform, String), String> {
  let subtype = match codec {
    Codec::H264 => MFVideoFormat_H264,
    Codec::Hevc => MFVideoFormat_HEVC,
  };
  let input = MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: MFVideoFormat_NV12 };
  let output = MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: subtype };
  let mut list: *mut Option<IMFActivate> = std::ptr::null_mut();
  let mut count = 0u32;
  unsafe {
    MFTEnumEx(
      MFT_CATEGORY_VIDEO_ENCODER,
      MFT_ENUM_FLAG(MFT_ENUM_FLAG_HARDWARE.0 | MFT_ENUM_FLAG_SORTANDFILTER.0),
      Some(&input),
      Some(&output),
      &mut list,
      &mut count,
    )
    .map_err(|e| format!("Could not list the hardware encoders ({e})."))?;
  }
  if list.is_null() || count == 0 {
    return Err(format!("This computer has no hardware {codec:?} encoder."));
  }
  // Take ownership of every entry so each is released, then free the array.
  let activates: Vec<IMFActivate> =
    unsafe { (0..count as usize).filter_map(|i| std::ptr::read(list.add(i))).collect() };
  unsafe { CoTaskMemFree(Some(list as *const c_void)) };

  let wanted = adapter_luid(device);
  let on_adapter = |activate: &IMFActivate| -> Option<bool> {
    let mut blob = [0u8; 8];
    unsafe { activate.GetBlob(&MFT_ENUM_ADAPTER_LUID, &mut blob, None) }.ok()?;
    let wanted = wanted?;
    let mut expected = [0u8; 8];
    expected[..4].copy_from_slice(&wanted.LowPart.to_le_bytes());
    expected[4..].copy_from_slice(&wanted.HighPart.to_le_bytes());
    Some(blob == expected)
  };
  // Encoders on this device's adapter first; ones that don't say which
  // adapter they belong to after them (older drivers); other adapters never.
  let mut ordered: Vec<&IMFActivate> =
    activates.iter().filter(|a| on_adapter(a) == Some(true)).collect();
  ordered.extend(activates.iter().filter(|a| on_adapter(a).is_none()));

  let mut reasons = Vec::new();
  for activate in ordered {
    let name = friendly_name(activate);
    let transform: IMFTransform = match unsafe { activate.ActivateObject() } {
      Ok(transform) => transform,
      Err(error) => {
        reasons.push(format!("{name}: {error}"));
        continue;
      }
    };
    let ready = unsafe {
      transform.GetAttributes().and_then(|attributes| {
        let d3d11 = attributes.GetUINT32(&MF_SA_D3D11_AWARE).unwrap_or(0) != 0;
        attributes.SetUINT32(&MF_TRANSFORM_ASYNC_UNLOCK, 1)?;
        Ok(d3d11)
      })
    };
    match ready {
      Ok(true) => return Ok((transform, name)),
      Ok(false) => reasons.push(format!("{name}: can't read graphics card textures")),
      Err(error) => reasons.push(format!("{name}: {error}")),
    }
    let _ = unsafe { activate.ShutdownObject() };
  }
  Err(format!("No hardware {codec:?} encoder on this graphics card could start ({}).", reasons.join("; ")))
}

fn friendly_name(activate: &IMFActivate) -> String {
  unsafe {
    let mut text = PWSTR::null();
    let mut length = 0u32;
    if activate.GetAllocatedString(&MFT_FRIENDLY_NAME_Attribute, &mut text, &mut length).is_err() {
      return "Hardware encoder".into();
    }
    let name = text.to_string().unwrap_or_else(|_| "Hardware encoder".into());
    CoTaskMemFree(Some(text.0 as *const c_void));
    name
  }
}

/// How long the self-test may take before the driver counts as hung.
const CHECK_LIMIT: Duration = Duration::from_secs(10);

const CANCELLED: &str = "the check was no longer needed";

type CheckKey = (u32, u32, u32, bool);
/// What the self-test found.
#[derive(Clone)]
struct Checked {
  name: String,
  /// Fast enough for the tier's frame rate (only measured above 30 fps).
  fast: bool,
}

/// Self-test results by size, rate and codec.
static CHECKED: Mutex<Option<std::collections::HashMap<CheckKey, Result<Checked, String>>>> =
  Mutex::new(None);

/// Whether this computer can hardware-encode `quality` at `width`×`height`,
/// checked once per size and rate by encoding a few frames on a device made
/// the way the window capture makes its own. Going live then either uses the
/// encoder for the whole session or never tries it.
pub fn available(width: u32, height: u32, quality: StreamQuality) -> Result<String, String> {
  check(width, height, quality, &Arc::new(AtomicBool::new(false))).map(|checked| checked.name)
}

/// Whether the encoder is fast enough for `quality`, or `None` when it can't be
/// used at all, or once `cancel` is set.
pub fn keeps_up(width: u32, height: u32, quality: StreamQuality, cancel: &Arc<AtomicBool>) -> Option<bool> {
  check(width, height, quality, cancel).ok().map(|checked| checked.fast)
}

fn check(
  width: u32,
  height: u32,
  quality: StreamQuality,
  cancel: &Arc<AtomicBool>,
) -> Result<Checked, String> {
  if !ALLOWED.load(Ordering::Acquire) {
    return Err("turned off remotely".into());
  }
  // Before the cache: an encoder that passed its check can still fail later.
  if BROKEN.load(Ordering::Acquire) {
    return Err("it failed earlier in this run".into());
  }
  // Not the bitrate: it changes nothing about whether the encoder works, and a
  // stream restarted at a lower one shouldn't wait for another check.
  let key = (width, height, quality.fps, quality.codec == Codec::Hevc);
  if let Some(known) = CHECKED.lock().unwrap_or_else(|p| p.into_inner()).as_ref().and_then(|m| m.get(&key)) {
    return known.clone();
  }
  // On a thread of its own with a time limit: a driver that hangs costs the
  // operator a few seconds and the FFmpeg encoder, never a frozen Go Live.
  log::info!("stream: checking the GPU encoder for {width}x{height} @ {} fps", quality.fps);
  let started = Instant::now();
  let (sender, outcome) = mpsc::channel();
  let cancelled = cancel.clone();
  let spawned = std::thread::Builder::new().name("cow-stream-mf-check".into()).spawn(move || {
    join_com();
    let _ = sender.send(self_test(width, height, quality, &cancelled));
  });
  let result = match spawned {
    Err(error) => Err(format!("could not start the check ({error})")),
    Ok(_) => loop {
      match outcome.recv_timeout(Duration::from_millis(20)) {
        Ok(result) => break result,
        // Says nothing about the encoder. The thread sees the same flag and
        // stops at its next frame, unless the driver is hung.
        Err(_) if cancel.load(Ordering::Acquire) => {
          let _ = outcome.recv_timeout(Duration::from_millis(400));
          break Err(CANCELLED.into());
        }
        Err(mpsc::RecvTimeoutError::Timeout) if started.elapsed() < CHECK_LIMIT => {}
        Err(_) => {
          mark_broken("the check did not finish in time");
          break Err("the check did not finish in time".into());
        }
      }
    },
  };
  // A cancelled check has no answer worth keeping.
  if cancel.load(Ordering::Acquire) {
    return result;
  }
  log::info!("stream: GPU encoder check took {} ms", started.elapsed().as_millis());
  CHECKED
    .lock()
    .unwrap_or_else(|p| p.into_inner())
    .get_or_insert_with(Default::default)
    .insert(key, result.clone());
  result
}

/// Remembers that the encoder failed on this computer during a session, so
/// the next go-live encodes in FFmpeg instead of failing the same way.
pub fn mark_broken(reason: &str) {
  BROKEN.store(true, Ordering::Release);
  log::warn!("stream: hardware encoder disabled for this run ({reason})");
}

static BROKEN: AtomicBool = AtomicBool::new(false);
/// Cleared by the remote switch the app reads at each go-live (see
/// `set_allowed`), so a bad driver can be routed round without a new build.
static ALLOWED: AtomicBool = AtomicBool::new(true);

/// Turns GPU encoding on or off for the streams started from now on.
pub fn set_allowed(allowed: bool) {
  if ALLOWED.swap(allowed, Ordering::AcqRel) != allowed {
    log::info!("stream: GPU encoding {}", if allowed { "allowed" } else { "turned off remotely" });
  }
}

/// Whether a stream started now would try this encoder.
pub fn usable() -> bool {
  ALLOWED.load(Ordering::Acquire) && !broken()
}

/// Whether `mark_broken` was called in this run.
pub fn broken() -> bool {
  BROKEN.load(Ordering::Acquire)
}

fn self_test(
  width: u32,
  height: u32,
  quality: StreamQuality,
  cancel: &AtomicBool,
) -> Result<Checked, String> {
  // Enough for a driver that uses B-frames to show it.
  const FRAMES: usize = 16;
  let device = test_device()?;
  let encoder = MfEncoder::new(&device, width, height, quality)?;
  let name = encoder.name().to_string();
  log::info!("stream: {name} started; test-encoding a few frames");
  let started = Instant::now();
  for frame in 0..FRAMES {
    if cancel.load(Ordering::Acquire) {
      return Err(CANCELLED.into());
    }
    encoder.encode(frame % POOL_SIZE, frame as u64)?;
  }
  while encoder.shared.completed.load(Ordering::Acquire) == 0 {
    if cancel.load(Ordering::Acquire) {
      return Err(CANCELLED.into());
    }
    if encoder.shared.failed.load(Ordering::Acquire) || started.elapsed() > Duration::from_secs(3) {
      return Err(format!("{name} produced no video"));
    }
    std::thread::sleep(Duration::from_millis(5));
  }
  if encoder.shared.parameter_sets.lock().unwrap_or_else(|p| p.into_inner()).is_empty() {
    return Err(format!("{name} gave no stream headers"));
  }
  settle(&encoder, started, Duration::from_secs(3), cancel);
  let fast = quality.fps <= 30 || measure(&encoder, quality, cancel)?;
  if cancel.load(Ordering::Acquire) {
    return Err(CANCELLED.into());
  }
  // The stream could carry them, but it means the driver ignores what it is
  // told. FFmpeg's own encoders are the safer choice for a whole service.
  if encoder.shared.reordered.load(Ordering::Acquire) {
    return Err(format!("{name} sends frames out of order"));
  }
  Ok(Checked { name, fast })
}

/// Encodes a second of video as fast as the encoder will take it.
fn measure(encoder: &MfEncoder, quality: StreamQuality, cancel: &AtomicBool) -> Result<bool, String> {
  // Slower than this is far too slow; no need to see it through.
  const LIMIT: Duration = Duration::from_secs(3);
  let first = encoder.submitted.load(Ordering::Acquire);
  let before = encoder.shared.completed.load(Ordering::Acquire);
  let last = first + quality.fps as u64;
  let started = Instant::now();
  for tick in first..last {
    if started.elapsed() > LIMIT || cancel.load(Ordering::Acquire) {
      break;
    }
    encoder.encode(tick as usize % POOL_SIZE, tick)?;
  }
  let submitted = encoder.submitted.load(Ordering::Acquire);
  let elapsed = settle(encoder, started, LIMIT, cancel);
  let completed = encoder.shared.completed.load(Ordering::Acquire);
  // Any the check before this one left behind don't count.
  let frames = (completed - before).min(submitted - first);
  log::info!("stream: {} encoded {frames} frames in {} ms", encoder.name(), elapsed.as_millis());
  Ok(quality.is_sustained_by(frames, elapsed))
}

/// Waits for the submitted frames to come out, and returns when the last one
/// did, counted from `started`. Not all of them may: some drivers hold the final
/// one or two back until more arrive, which says nothing about their speed.
fn settle(encoder: &MfEncoder, started: Instant, limit: Duration, cancel: &AtomicBool) -> Duration {
  const QUIET: Duration = Duration::from_millis(250);
  let submitted = encoder.submitted.load(Ordering::Acquire);
  let mut completed = encoder.shared.completed.load(Ordering::Acquire);
  let mut last = started.elapsed();
  while completed < submitted
    && started.elapsed() < limit
    && started.elapsed() - last < QUIET
    && !cancel.load(Ordering::Acquire)
  {
    std::thread::sleep(Duration::from_millis(1));
    let now = encoder.shared.completed.load(Ordering::Acquire);
    if now != completed {
      completed = now;
      last = started.elapsed();
    }
  }
  last
}

/// A device like the one `windows_capture` creates: default adapter, BGRA.
fn test_device() -> Result<ID3D11Device, String> {
  use windows::Win32::Foundation::HMODULE;
  use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
  use windows::Win32::Graphics::Direct3D11::{D3D11CreateDevice, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION};
  let mut device = None;
  unsafe {
    D3D11CreateDevice(
      None,
      D3D_DRIVER_TYPE_HARDWARE,
      HMODULE::default(),
      D3D11_CREATE_DEVICE_BGRA_SUPPORT,
      None,
      D3D11_SDK_VERSION,
      Some(&mut device),
      None,
      None,
    )
    .map_err(|e| format!("no Direct3D 11 device ({e})"))?;
  }
  device.ok_or_else(|| "no Direct3D 11 device".to_string())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::stream::quality::TIERS;

  #[test]
  fn splits_annex_b_with_three_and_four_byte_start_codes() {
    let stream = [0, 0, 0, 1, 0x67, 1, 2, 0, 0, 1, 0x68, 3, 0, 0, 0, 1, 0x65, 4, 5];
    let units = nal_units(&stream);
    assert_eq!(units, vec![&[0x67, 1, 2][..], &[0x68, 3][..], &[0x65, 4, 5][..]]);
  }

  #[test]
  fn keyframes_get_remembered_parameter_sets_and_one_delimiter() {
    let mut sets = Vec::new();
    let mut out = Vec::new();
    // First keyframe carries SPS/PPS and its own delimiter.
    access_unit(&[0, 0, 0, 1, 0x09, 0x10, 0, 0, 0, 1, 0x67, 7, 0, 0, 0, 1, 0x68, 8, 0, 0, 0, 1, 0x65, 9], Codec::H264, true, &mut sets, &mut out);
    assert_eq!(out, [0, 0, 0, 1, 0x09, 0xF0, 0, 0, 0, 1, 0x67, 7, 0, 0, 0, 1, 0x68, 8, 0, 0, 0, 1, 0x65, 9]);
    // A later keyframe without them gets them back; a delta frame doesn't.
    access_unit(&[0, 0, 0, 1, 0x65, 10], Codec::H264, true, &mut sets, &mut out);
    assert_eq!(out, [0, 0, 0, 1, 0x09, 0xF0, 0, 0, 0, 1, 0x67, 7, 0, 0, 0, 1, 0x68, 8, 0, 0, 0, 1, 0x65, 10]);
    access_unit(&[0, 0, 0, 1, 0x41, 11], Codec::H264, false, &mut sets, &mut out);
    assert_eq!(out, [0, 0, 0, 1, 0x09, 0xF0, 0, 0, 0, 1, 0x41, 11]);
  }

  /// After a failure mid-stream, the next start must use FFmpeg even though
  /// the encoder passed its check earlier in the run. (Only `available` reads
  /// the flag, so the other tests here are unaffected.)
  #[test]
  fn a_failure_outlasts_an_earlier_passed_check() {
    let quality = TIERS[0];
    let key = (1280, 720, quality.fps, false);
    CHECKED
      .lock()
      .unwrap()
      .get_or_insert_with(Default::default)
      .insert(key, Ok(Checked { name: "Earlier encoder".into(), fast: true }));
    assert!(available(1280, 720, quality).is_ok());
    mark_broken("test");
    assert!(available(1280, 720, quality).is_err());
    BROKEN.store(false, Ordering::Release);
  }

  fn hardware(width: u32, height: u32, quality: StreamQuality) -> Option<(ID3D11Device, MfEncoder)> {
    let device = test_device().ok()?;
    match MfEncoder::new(&device, width, height, quality) {
      Ok(encoder) => Some((device, encoder)),
      Err(reason) => {
        eprintln!("no hardware encoder here ({reason}); skipping");
        None
      }
    }
  }

  /// Encodes on this computer's real encoder and checks the stream FFmpeg will
  /// receive: parameter sets first, a keyframe on request, one access unit per
  /// frame submitted.
  #[test]
  fn encodes_annex_b_that_starts_with_parameter_sets() {
    let quality = TIERS[1]; // 1080p30 H.264
    let Some((_device, encoder)) = hardware(1920, 1080, quality) else { return };
    for frame in 0..10 {
      encoder.encode(frame % POOL_SIZE, frame as u64).unwrap();
    }
    encoder.request_keyframe();
    for frame in 10..15 {
      encoder.encode(frame % POOL_SIZE, frame as u64).unwrap();
    }
    let started = Instant::now();
    while encoder.completed() < 15 && started.elapsed() < Duration::from_secs(5) {
      std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(encoder.completed(), 15, "every submitted frame comes out");
    let stream = encoder.take_output();
    let units = nal_units(&stream);
    let kinds: Vec<u8> = units.iter().map(|nal| nal_type(encoder.codec(), nal)).collect();
    assert_eq!(&kinds[..3], &[9, 7, 8], "delimiter, SPS, PPS first: {kinds:?}");
    assert_eq!(kinds.iter().filter(|&&k| k == 9).count(), 15, "one access unit per frame");
    assert_eq!(kinds.iter().filter(|&&k| k == 5).count() >= 2, true, "the requested keyframe: {kinds:?}");
  }

  #[test]
  fn ticks_survive_media_foundation_time() {
    for fps in [30, 60] {
      assert!((0..500_000u64).step_by(7).all(|tick| time_tick(tick_time(tick, fps), fps) == tick));
    }
  }

  /// The pacer has 33 ms per frame at 1080p30; the encoder must keep well
  /// inside that on the GPU this runs on.
  #[test]
  #[ignore = "benchmark: run with --ignored on a machine with a GPU encoder"]
  fn keeps_up_with_1080p30_and_1080p60() {
    for quality in [TIERS[1], TIERS[2]] {
      let Some((_device, encoder)) = hardware(1920, 1080, quality) else { return };
      let frames = quality.fps as u64 * 3;
      let started = Instant::now();
      for frame in 0..frames {
        encoder.encode(frame as usize % POOL_SIZE, frame).unwrap();
      }
      while encoder.completed() < frames && started.elapsed() < Duration::from_secs(10) {
        std::thread::sleep(Duration::from_millis(2));
      }
      let rate = encoder.completed() as f64 / started.elapsed().as_secs_f64();
      eprintln!("{}: {} at {rate:.0} fps unpaced", encoder.name(), quality.id);
      assert!(rate > quality.fps as f64 * 1.5, "{} only managed {rate:.0} fps", quality.id);
    }
  }
}

