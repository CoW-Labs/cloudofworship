//! In-process hardware H.264 encoding with VideoToolbox (macOS).
//!
//! Capture copies NV12 frames into its own pixel buffer pool before sending
//! them to VideoToolbox. A separate writer delivers encoded frames to FFmpeg.
//!
//! The encoder is built for a fixed size and rate and fed one surface per tick
//! of the pacer. Presentation times are the pacer's ticks at the tier's rate,
//! and each frame keeps its tick all the way to FFmpeg. No B-frames.

use std::ffi::{c_char, c_void};
use std::io::Write;
use std::process::ChildStdin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use screencapturekit::cv::CVPixelBuffer;
use core_foundation::base::{CFRelease, CFTypeRef, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::number::CFNumber;
use core_foundation::string::{CFString, CFStringRef};

use super::super::quality::Codec;
use super::super::StreamQuality;
use super::{encoded_format, timed_video, EncodedFrame, FailHandler};

type OSStatus = i32;
type Session = *mut c_void;
type SampleBuffer = *const c_void;

/// `CMTime`, passed by value to VideoToolbox.
#[repr(C)]
#[derive(Clone, Copy)]
struct CMTime {
  value: i64,
  timescale: i32,
  flags: u32,
  epoch: i64,
}

const CM_TIME_VALID: u32 = 1;
const CODEC_H264: u32 = u32::from_be_bytes(*b"avc1");
const CODEC_HEVC: u32 = u32::from_be_bytes(*b"hvc1");
const INFO_FRAME_DROPPED: u32 = 1 << 1;

type OutputCallback = extern "C" fn(
  refcon: *mut c_void,
  frame_refcon: *mut c_void,
  status: OSStatus,
  info_flags: u32,
  sample: SampleBuffer,
);

#[link(name = "VideoToolbox", kind = "framework")]
extern "C" {
  fn VTCompressionSessionCreate(
    allocator: *const c_void,
    width: i32,
    height: i32,
    codec: u32,
    encoder_specification: CFDictionaryRef,
    source_attributes: CFDictionaryRef,
    compressed_allocator: *const c_void,
    callback: OutputCallback,
    refcon: *mut c_void,
    session_out: *mut Session,
  ) -> OSStatus;
  fn VTSessionSetProperty(session: Session, key: CFStringRef, value: CFTypeRef) -> OSStatus;
  fn VTCompressionSessionPrepareToEncodeFrames(session: Session) -> OSStatus;
  fn VTCompressionSessionEncodeFrame(
    session: Session,
    image: *mut c_void,
    pts: CMTime,
    duration: CMTime,
    frame_properties: CFDictionaryRef,
    frame_refcon: *mut c_void,
    info_flags_out: *mut u32,
  ) -> OSStatus;
  fn VTCompressionSessionCompleteFrames(session: Session, until: CMTime) -> OSStatus;
  fn VTCompressionSessionInvalidate(session: Session);

  static kVTEncodeFrameOptionKey_ForceKeyFrame: CFStringRef;
  static kVTCompressionPropertyKey_RealTime: CFStringRef;
  static kVTCompressionPropertyKey_AverageBitRate: CFStringRef;
  static kVTCompressionPropertyKey_DataRateLimits: CFStringRef;
  static kVTCompressionPropertyKey_ExpectedFrameRate: CFStringRef;
  static kVTCompressionPropertyKey_MaxKeyFrameInterval: CFStringRef;
  static kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration: CFStringRef;
  static kVTCompressionPropertyKey_AllowFrameReordering: CFStringRef;
  static kVTCompressionPropertyKey_ProfileLevel: CFStringRef;
  static kVTProfileLevel_H264_High_AutoLevel: CFStringRef;
  static kVTProfileLevel_HEVC_Main_AutoLevel: CFStringRef;
  static kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder: CFStringRef;
  static kVTCompressionPropertyKey_ColorPrimaries: CFStringRef;
  static kVTCompressionPropertyKey_TransferFunction: CFStringRef;
  static kVTCompressionPropertyKey_YCbCrMatrix: CFStringRef;
}

#[link(name = "CoreVideo", kind = "framework")]
extern "C" {
  static kCVImageBufferColorPrimaries_ITU_R_709_2: CFStringRef;
  static kCVImageBufferTransferFunction_ITU_R_709_2: CFStringRef;
  static kCVImageBufferYCbCrMatrix_ITU_R_709_2: CFStringRef;
}

#[link(name = "CoreMedia", kind = "framework")]
extern "C" {
  fn CMSampleBufferGetDataBuffer(sample: SampleBuffer) -> *const c_void;
  fn CMSampleBufferGetFormatDescription(sample: SampleBuffer) -> *const c_void;
  fn CMSampleBufferGetSampleAttachmentsArray(
    sample: SampleBuffer,
    create_if_necessary: u8,
  ) -> *const c_void;
  fn CMBlockBufferGetDataPointer(
    buffer: *const c_void,
    offset: usize,
    length_at_offset: *mut usize,
    total_length: *mut usize,
    data: *mut *mut c_char,
  ) -> OSStatus;
  fn CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
    description: *const c_void,
    index: usize,
    parameter_set: *mut *const u8,
    size: *mut usize,
    count: *mut usize,
    nal_header_length: *mut i32,
  ) -> OSStatus;
  fn CMVideoFormatDescriptionGetHEVCParameterSetAtIndex(
    description: *const c_void,
    index: usize,
    parameter_set: *mut *const u8,
    size: *mut usize,
    count: *mut usize,
    nal_header_length: *mut i32,
  ) -> OSStatus;

  static kCMSampleAttachmentKey_NotSync: CFStringRef;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
  fn CFArrayGetCount(array: *const c_void) -> isize;
  fn CFArrayGetValueAtIndex(array: *const c_void, index: isize) -> *const c_void;
  fn CFDictionaryContainsKey(dictionary: *const c_void, key: *const c_void) -> u8;
}

/// Where encoded frames go, and who hears about a failure.
struct Output {
  frames: mpsc::SyncSender<EncodedFrame>,
  fail: FailHandler,
}

/// Shared with VideoToolbox's output callback, which runs on its own thread.
struct CallbackState {
  codec: Codec,
  output: Mutex<Option<Output>>,
  /// One access unit being assembled, reused so each frame doesn't allocate.
  scratch: Mutex<Vec<u8>>,
  /// Where encoded frames go when nothing is attached (the self-test).
  #[cfg(test)]
  sink: Mutex<Vec<u8>>,
  failed: AtomicBool,
  /// Frames VideoToolbox discarded (status error or rate-control drop).
  dropped: AtomicU64,
  frames_out: AtomicU64,
}

pub struct VtEncoder {
  session: Session,
  state: *mut CallbackState,
  fps: i32,
  width: u32,
  height: u32,
  codec: Codec,
  /// Frames submitted so far.
  submitted: AtomicU64,
  /// The next frame must be a keyframe (a viewer or pusher just joined).
  keyframe_wanted: AtomicBool,
  writer: Mutex<Option<JoinHandle<()>>>,
  // Count completions at the pipe, not at the hardware callback. Reserving
  // space before submission keeps the callback nonblocking even in a burst.
  written: Arc<AtomicU64>,
  capacity: AtomicU64,
}

// The session is documented as safe to drive from any thread, and the callback
// state is only reached through its own locks and atomics.
unsafe impl Send for VtEncoder {}
unsafe impl Sync for VtEncoder {}

impl VtEncoder {
  /// Builds a hardware encoder for `width`×`height` at `quality`'s rate, or
  /// explains why this Mac can't (so the caller can fall back to FFmpeg).
  pub fn new(width: u32, height: u32, quality: StreamQuality) -> Result<Self, String> {
    let state = Box::into_raw(Box::new(CallbackState {
      codec: quality.codec,
      output: Mutex::new(None),
      scratch: Mutex::new(Vec::with_capacity(1 << 20)),
      #[cfg(test)]
      sink: Mutex::new(Vec::new()),
      failed: AtomicBool::new(false),
      dropped: AtomicU64::new(0),
      frames_out: AtomicU64::new(0),
    }));

    // The hardware encoder is required, not just preferred: VideoToolbox's
    // software fallback can't keep up at these sizes, and a clear failure here
    // lets the caller pick the FFmpeg path instead.
    let specification = unsafe {
      CFDictionary::from_CFType_pairs(&[(
        CFString::wrap_under_get_rule(
          kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder,
        ),
        CFBoolean::true_value(),
      )])
    };
    let mut session: Session = std::ptr::null_mut();
    let status = unsafe {
      VTCompressionSessionCreate(
        std::ptr::null(),
        width as i32,
        height as i32,
        match quality.codec {
          Codec::H264 => CODEC_H264,
          Codec::Hevc => CODEC_HEVC,
        },
        specification.as_concrete_TypeRef(),
        std::ptr::null(),
        std::ptr::null(),
        on_encoded,
        state.cast(),
        &mut session,
      )
    };
    if status != 0 || session.is_null() {
      drop(unsafe { Box::from_raw(state) });
      return Err(format!(
        "VideoToolbox can't create a {width}x{height} hardware H.264 encoder (error {status})."
      ));
    }

    let encoder = Self {
      session,
      state,
      fps: quality.fps as i32,
      width,
      height,
      codec: quality.codec,
      submitted: AtomicU64::new(0),
      keyframe_wanted: AtomicBool::new(false),
      writer: Mutex::new(None),
      written: Arc::new(AtomicU64::new(0)),
      capacity: AtomicU64::new(0),
    };
    encoder.configure(quality)?;
    let status = unsafe { VTCompressionSessionPrepareToEncodeFrames(session) };
    if status != 0 {
      return Err(format!("VideoToolbox couldn't prepare the encoder (error {status})."));
    }
    Ok(encoder)
  }

  /// Sets the average and peak bitrate. Works while encoding too.
  pub fn set_bitrate(&self, video_kbps: u32) -> Result<(), String> {
    let bits_per_second = video_kbps as i64 * 1000;
    // Peak: 1.5x the average over any two seconds. A tighter cap made rate
    // control drop frames on every crossfade or video cut, and each drop is a
    // visible stutter; this still keeps a burst well inside what the uplink
    // buffer absorbs, and YouTube accepts it.
    let peak_bytes = bits_per_second * 3 / 2 / 8 * 2;
    unsafe {
      self.set(
        kVTCompressionPropertyKey_AverageBitRate,
        CFNumber::from(bits_per_second).as_CFTypeRef(),
      )?;
      let limits = core_foundation::array::CFArray::from_CFTypes(&[
        CFNumber::from(peak_bytes),
        CFNumber::from(2i64),
      ]);
      self.set(kVTCompressionPropertyKey_DataRateLimits, limits.as_CFTypeRef())
    }
  }

  fn configure(&self, quality: StreamQuality) -> Result<(), String> {
    unsafe {
      self.set(kVTCompressionPropertyKey_RealTime, CFBoolean::true_value().as_CFTypeRef())?;
      let profile = match quality.codec {
        Codec::H264 => kVTProfileLevel_H264_High_AutoLevel,
        Codec::Hevc => kVTProfileLevel_HEVC_Main_AutoLevel,
      };
      self.set(kVTCompressionPropertyKey_ProfileLevel, profile as CFTypeRef)?;
      // Live video is never reordered, so presentation order is decode order.
      self.set(
        kVTCompressionPropertyKey_AllowFrameReordering,
        CFBoolean::false_value().as_CFTypeRef(),
      )?;
      self.set_bitrate(quality.video_kbps)?;
      self.set(
        kVTCompressionPropertyKey_ExpectedFrameRate,
        CFNumber::from(quality.fps as i64).as_CFTypeRef(),
      )?;
      // A keyframe every two seconds, as YouTube asks.
      self.set(
        kVTCompressionPropertyKey_MaxKeyFrameInterval,
        CFNumber::from(quality.keyframe_interval() as i64).as_CFTypeRef(),
      )?;
      self.set(
        kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration,
        CFNumber::from(2i64).as_CFTypeRef(),
      )?;
      // Declare BT.709 in the stream itself. Left to the capture surfaces'
      // attachments, VideoToolbox wrote HEVC streams tagged as an identity
      // (GBR) matrix with unknown primaries, which a player or YouTube's
      // transcoder that honours the tag would turn into wrong colours.
      self.set(
        kVTCompressionPropertyKey_ColorPrimaries,
        kCVImageBufferColorPrimaries_ITU_R_709_2 as CFTypeRef,
      )?;
      self.set(
        kVTCompressionPropertyKey_TransferFunction,
        kCVImageBufferTransferFunction_ITU_R_709_2 as CFTypeRef,
      )?;
      self.set(kVTCompressionPropertyKey_YCbCrMatrix, kCVImageBufferYCbCrMatrix_ITU_R_709_2 as CFTypeRef)?;
    }
    Ok(())
  }

  unsafe fn set(&self, key: CFStringRef, value: CFTypeRef) -> Result<(), String> {
    let status = VTSessionSetProperty(self.session, key, value);
    if status != 0 {
      let name = CFString::wrap_under_get_rule(key).to_string();
      return Err(format!("VideoToolbox rejected the {name} setting (error {status})."));
    }
    Ok(())
  }

  /// Up to one second of compressed frames, with no extra latency when the
  /// writer is healthy. Never discard a reference frame to make room.
  pub fn attach(&self, stdin: Arc<Mutex<Option<ChildStdin>>>, fail: FailHandler) -> Result<(), String> {
    let capacity = self.fps as usize;
    let (frames, pending) = mpsc::sync_channel::<EncodedFrame>(capacity);
    let written = self.written.clone();
    let on_failure = fail.clone();
    let mut header =
      timed_video::stream_header(encoded_format(self.codec), self.width, self.height, self.fps as u32);
    let writer = std::thread::Builder::new()
      .name("cow-stream-video-writer".into())
      .spawn(move || {
        for frame in pending {
          let mut slot = stdin.lock().unwrap_or_else(|p| p.into_inner());
          let Some(pipe) = slot.as_mut() else { return };
          header.extend(timed_video::frame_header(frame.tick, frame.keyframe, frame.data.len()));
          let sent = pipe.write_all(&header).and_then(|_| pipe.write_all(&frame.data));
          header.clear();
          if sent.is_err() {
            drop(slot);
            on_failure("The stream encoder stopped accepting video.".into());
            return;
          }
          written.fetch_add(1, Ordering::Release);
        }
      })
      .map_err(|error| format!("Could not start the video writer ({error})."))?;
    *self.writer.lock().unwrap_or_else(|p| p.into_inner()) = Some(writer);
    let state = unsafe { &*self.state };
    self.capacity.store(capacity as u64, Ordering::Release);
    *state.output.lock().unwrap_or_else(|p| p.into_inner()) = Some(Output { frames, fail });
    Ok(())
  }

  /// Makes the next frame a keyframe, so a pusher that just reconnected can
  /// start decoding within a frame instead of waiting up to two seconds.
  pub fn request_keyframe(&self) {
    self.keyframe_wanted.store(true, Ordering::Release);
  }

  /// Submits one picture as the frame at `tick`. If rate control drops it (a
  /// scene change that outruns the bitrate cap), the stream simply has no
  /// frame at that tick; the ones after it keep their own times.
  pub fn encode(&self, surface: &CVPixelBuffer, tick: u64) -> Result<(), String> {
    let force = self.keyframe_wanted.swap(false, Ordering::AcqRel);
    self.submit(surface, tick, force)?;
    if unsafe { &*self.state }.failed.load(Ordering::Acquire) {
      return Err("The stream encoder stopped accepting video.".into());
    }
    Ok(())
  }

  fn submit(&self, surface: &CVPixelBuffer, tick: u64, force_keyframe: bool) -> Result<(), String> {
    let capacity = self.capacity.load(Ordering::Acquire);
    if capacity > 0 {
      // Only the pacer waits. The writer and VideoToolbox remain free to
      // drain. A permanently wedged pipe must still report a terminal error.
      let state = unsafe { &*self.state };
      let started = Instant::now();
      while self.submitted.load(Ordering::Relaxed)
        .saturating_sub(self.written.load(Ordering::Acquire))
        .saturating_sub(state.dropped.load(Ordering::Relaxed)) >= capacity
      {
        if state.failed.load(Ordering::Acquire) || started.elapsed() >= Duration::from_secs(3) {
          return Err("The video writer stopped draining for three seconds.".into());
        }
        std::thread::sleep(Duration::from_millis(2));
      }
    }
    self.submitted.fetch_add(1, Ordering::Relaxed);
    let pts = CMTime { value: tick as i64, timescale: self.fps, flags: CM_TIME_VALID, epoch: 0 };
    let duration = CMTime { value: 1, timescale: self.fps, flags: CM_TIME_VALID, epoch: 0 };
    let mut info = 0u32;
    let properties = force_keyframe.then(|| unsafe {
      CFDictionary::from_CFType_pairs(&[(
        CFString::wrap_under_get_rule(kVTEncodeFrameOptionKey_ForceKeyFrame),
        CFBoolean::true_value(),
      )])
    });
    let status = unsafe {
      VTCompressionSessionEncodeFrame(
        self.session,
        surface.as_ptr(),
        pts,
        duration,
        properties.as_ref().map_or(std::ptr::null(), |p| p.as_concrete_TypeRef()),
        // Handed back with the encoded frame.
        tick as usize as *mut c_void,
        &mut info,
      )
    };
    if status != 0 {
      return Err(format!("The hardware encoder stopped accepting frames (error {status})."));
    }
    Ok(())
  }

  /// Waits until every submitted frame has come out.
  pub fn finish(&self) {
    let everything = CMTime { value: 0, timescale: 0, flags: 0, epoch: 0 };
    unsafe { VTCompressionSessionCompleteFrames(self.session, everything) };
  }

  /// Frames the encoder has produced so far.
  #[cfg(test)]
  fn frames_out(&self) -> u64 {
    unsafe { &*self.state }.frames_out.load(Ordering::Relaxed)
  }

  /// Frames rate control discarded so far.
  pub fn dropped(&self) -> u64 {
    unsafe { &*self.state }.dropped.load(Ordering::Relaxed)
  }

  #[cfg(test)]
  fn take_output(&self) -> Vec<u8> {
    std::mem::take(&mut *unsafe { &*self.state }.sink.lock().unwrap())
  }
}

impl Drop for VtEncoder {
  fn drop(&mut self) {
    // Flush what's in flight, then tear the session down. The callback can't
    // fire again after Invalidate returns, so the state is freed after it.
    self.finish();
    unsafe {
      VTCompressionSessionInvalidate(self.session);
      CFRelease(self.session as CFTypeRef);
      drop(Box::from_raw(self.state));
    }
    if let Some(writer) = self.writer.get_mut().unwrap_or_else(|p| p.into_inner()).take() {
      let _ = writer.join();
    }
  }
}

/// VideoToolbox calls this once per encoded frame, in order, on its own thread.
extern "C" fn on_encoded(
  refcon: *mut c_void,
  frame_refcon: *mut c_void,
  status: OSStatus,
  info_flags: u32,
  sample: SampleBuffer,
) {
  let state = unsafe { &*(refcon as *const CallbackState) };
  if status != 0 || sample.is_null() || info_flags & INFO_FRAME_DROPPED != 0 {
    state.dropped.fetch_add(1, Ordering::Relaxed);
    return;
  }
  let mut scratch = state.scratch.lock().unwrap_or_else(|p| p.into_inner());
  scratch.clear();
  let Some(keyframe) = (unsafe { access_unit(sample, state.codec, &mut scratch) }) else {
    state.failed.store(true, Ordering::Release);
    return;
  };
  state.frames_out.fetch_add(1, Ordering::Relaxed);

  #[cfg(test)]
  state.sink.lock().unwrap().extend_from_slice(&scratch);

  let guard = state.output.lock().unwrap_or_else(|p| p.into_inner());
  let Some(output) = guard.as_ref() else { return };
  let frame = EncodedFrame { tick: frame_refcon as usize as u64, keyframe, data: scratch.clone() };
  if !state.failed.load(Ordering::Acquire)
    && output.frames.try_send(frame).is_err()
    && !state.failed.swap(true, Ordering::AcqRel)
  {
    (output.fail)("The stream encoder could not keep up with the video output.".into());
  }
}

/// Writes one frame as an Annex B access unit: a delimiter, the parameter sets
/// on keyframes (so a pusher that reconnects mid-stream can start decoding),
/// then the frame's NAL units with start codes in place of VideoToolbox's
/// length prefixes. Returns whether it is a keyframe.
unsafe fn access_unit(sample: SampleBuffer, codec: Codec, out: &mut Vec<u8>) -> Option<bool> {
  const START: [u8; 4] = [0, 0, 0, 1];
  out.extend_from_slice(&START);
  match codec {
    // access unit delimiter, any slice type
    Codec::H264 => out.extend_from_slice(&[0x09, 0xF0]),
    Codec::Hevc => out.extend_from_slice(&[0x46, 0x01, 0x50]),
  }
  let parameter_set = match codec {
    Codec::H264 => CMVideoFormatDescriptionGetH264ParameterSetAtIndex,
    Codec::Hevc => CMVideoFormatDescriptionGetHEVCParameterSetAtIndex,
  };

  let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, 0);
  let keyframe = attachments.is_null()
    || CFArrayGetCount(attachments) == 0
    || CFDictionaryContainsKey(
      CFArrayGetValueAtIndex(attachments, 0),
      kCMSampleAttachmentKey_NotSync as *const c_void,
    ) == 0;

  let description = CMSampleBufferGetFormatDescription(sample);
  let mut header_length = 4i32;
  if !description.is_null() {
    let mut count = 0usize;
    let mut set: *const u8 = std::ptr::null();
    let mut size = 0usize;
    if parameter_set(
      description,
      0,
      &mut set,
      &mut size,
      &mut count,
      &mut header_length,
    ) == 0
      && keyframe
    {
      for index in 0..count {
        if parameter_set(
          description,
          index,
          &mut set,
          &mut size,
          std::ptr::null_mut(),
          std::ptr::null_mut(),
        ) == 0
        {
          out.extend_from_slice(&START);
          out.extend_from_slice(std::slice::from_raw_parts(set, size));
        }
      }
    }
  }

  let block = CMSampleBufferGetDataBuffer(sample);
  if block.is_null() {
    return None;
  }
  let (mut contiguous, mut total) = (0usize, 0usize);
  let mut data: *mut c_char = std::ptr::null_mut();
  if CMBlockBufferGetDataPointer(block, 0, &mut contiguous, &mut total, &mut data) != 0
    || data.is_null()
    || contiguous < total
  {
    return None;
  }
  let bytes = std::slice::from_raw_parts(data as *const u8, total);
  let header = header_length.clamp(1, 4) as usize;
  let mut at = 0usize;
  while at + header <= bytes.len() {
    let length = bytes[at..at + header].iter().fold(0usize, |n, b| (n << 8) | *b as usize);
    at += header;
    if length == 0 || at + length > bytes.len() {
      break;
    }
    out.extend_from_slice(&START);
    out.extend_from_slice(&bytes[at..at + length]);
    at += length;
  }
  Some(keyframe)
}

#[cfg(test)]
pub(super) mod tests {
  use super::*;
  use screencapturekit::cm as apple_cf_surface;

  /// NV12 at 3840x2160 is what ScreenCaptureKit hands over.
  const NV12: u32 = u32::from_be_bytes(*b"420v");

  /// An IOSurface-backed NV12 buffer, like the ones ScreenCaptureKit delivers
  /// (a plain `CVPixelBuffer::create` would make VideoToolbox copy it first).
  fn synthetic_surface(width: usize, height: usize, shade: u8) -> CVPixelBuffer {
    use apple_cf_surface::{IOSurface, PlaneProperties};
    let bytes_per_row = (width + 63) & !63;
    let luma = bytes_per_row * height;
    let chroma = bytes_per_row * (height / 2);
    let planes = [
      PlaneProperties {
        width,
        height,
        bytes_per_row,
        bytes_per_element: 1,
        offset: 0,
        size: luma,
      },
      PlaneProperties {
        width: width / 2,
        height: height / 2,
        bytes_per_row,
        bytes_per_element: 2,
        offset: luma,
        size: chroma,
      },
    ];
    let surface = IOSurface::create_with_properties(
      width,
      height,
      NV12,
      1,
      bytes_per_row,
      luma + chroma,
      Some(&planes),
    )
    .expect("IOSurface");
    let buffer = CVPixelBuffer::create_with_io_surface(&surface).expect("surface");
    assert!(buffer.is_backed_by_io_surface());
    {
      let mut guard = buffer.lock_read_write().expect("lock");
      for plane in 0..2 {
        let rows = if plane == 0 { height } else { height / 2 };
        let stride = guard.bytes_per_row_of_plane(plane);
        let base = guard.base_address_of_plane_mut(plane).expect("plane");
        for row in 0..rows {
          // A moving gradient, so the encoder has real work to do.
          let line = unsafe { std::slice::from_raw_parts_mut(base.add(row * stride), stride) };
          for (x, byte) in line.iter_mut().enumerate() {
            *byte = shade.wrapping_add((x as u8).wrapping_mul(3)).wrapping_add(row as u8);
          }
        }
      }
    }
    buffer
  }

  /// Simulate a muxer that stops reading across a scene cut. The old 16-frame
  /// queue ended the session. Exercise the real callback and OS pipe here.
  #[test]
  #[ignore = "requires a Mac hardware encoder"]
  fn writer_recovers_after_a_stalled_reader() {
    use std::process::{Command, Stdio};
    let quality = StreamQuality::by_id(Some("1080p30"));
    let encoder = VtEncoder::new(1920, 1080, quality).unwrap();
    let frames = [synthetic_surface(1920, 1080, 0), synthetic_surface(1920, 1080, 77)];
    let mut child = Command::new("sh")
      .args(["-c", "sleep 1.5; cat"])
      .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let input = Arc::new(Mutex::new(child.stdin.take()));
    let reader = std::thread::spawn(move || child.wait_with_output().unwrap());
    let failed = Arc::new(AtomicBool::new(false));
    let failure = failed.clone();
    encoder.attach(input.clone(), Arc::new(move |_| failure.store(true, Ordering::Release))).unwrap();
    for index in 0..90 {
      encoder.encode(&frames[index % 2], index as u64).unwrap();
    }
    encoder.finish();
    let expected = encoder.take_output();
    assert!(encoder.frames_out() >= 85);
    drop(encoder);
    input.lock().unwrap().take();
    let actual = reader.join().unwrap();
    assert!(actual.status.success());
    assert!(!failed.load(Ordering::Acquire));
    // The pipe carries the same frames, each with its time in front.
    const DELIMITER: &[u8] = &[0, 0, 0, 1, 0x09, 0xF0];
    let starts: Vec<usize> =
      expected.windows(DELIMITER.len()).enumerate().filter(|(_, w)| *w == DELIMITER).map(|(i, _)| i).collect();
    let mut rest = &actual.stdout[timed_video::stream_header(encoded_format(quality.codec), 1920, 1080, 30).len()..];
    for (n, &start) in starts.iter().enumerate() {
      let frame = &expected[start..starts.get(n + 1).copied().unwrap_or(expected.len())];
      let header = timed_video::frame_header(0, false, frame.len()).len();
      assert!(rest[header..].starts_with(frame), "frame {n} arrives whole and in order");
      rest = &rest[header + frame.len()..];
    }
    assert!(rest.is_empty());
  }

  /// A soft moving background with light grain, which is nearer to a camera
  /// or a video background than `synthetic_surface`: that one is so noisy that
  /// no bitrate setting holds it down.
  pub fn service_like_surface(width: usize, height: usize, step: usize) -> CVPixelBuffer {
    let buffer = synthetic_surface(width, height, 0);
    let mut seed = 0x9E37_79B9u32.wrapping_mul(step as u32 + 1);
    let mut guard = buffer.lock_read_write().expect("lock");
    for (plane, rows) in [(0, height), (1, height / 2)] {
      let stride = guard.bytes_per_row_of_plane(plane);
      let base = guard.base_address_of_plane_mut(plane).expect("plane");
      let bytes = unsafe { std::slice::from_raw_parts_mut(base, rows * stride) };
      for (index, byte) in bytes.iter_mut().enumerate() {
        let (x, y) = (index % stride, index / stride);
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        let wave = ((x + step * 6) as f32 / 90.0).sin() * 40.0 + ((y + step * 3) as f32 / 60.0).cos() * 30.0;
        *byte = if plane == 0 { (120.0 + wave) as u8 + (seed % 7) as u8 } else { 128 };
      }
    }
    drop(guard);
    buffer
  }

  /// `cargo test --lib changes_bitrate_while_encoding -- --ignored --nocapture`
  #[test]
  #[ignore = "requires a Mac hardware encoder"]
  fn changes_bitrate_while_encoding() {
    let quality = StreamQuality::by_id(Some("1080p60"));
    let encoder = VtEncoder::new(1920, 1080, quality).unwrap();
    let surfaces: Vec<_> = (0..24).map(|step| service_like_surface(1920, 1080, step)).collect();
    let started = Instant::now();
    let mut tick = 0u64;
    // Paced like a stream: rate control in real-time mode expects it.
    let mut encode = |seconds: u64| {
      let size = || unsafe { &*encoder.state }.sink.lock().unwrap().len();
      let before = size();
      for _ in 0..seconds * 60 {
        let due = Duration::from_secs_f64(tick as f64 / 60.0);
        std::thread::sleep(due.saturating_sub(started.elapsed()));
        encoder.encode(&surfaces[tick as usize % surfaces.len()], tick).unwrap();
        tick += 1;
      }
      (size() - before) as f64 * 8.0 / 1000.0 / seconds as f64
    };
    let mut measure = |kbps: u32| {
      encoder.set_bitrate(kbps).unwrap();
      encode(2); // settling
      encode(3)
    };
    let (full, lowered, raised) = (measure(9_000), measure(3_000), measure(9_000));
    println!("{full:.0} -> {lowered:.0} -> {raised:.0} kbps, {} dropped", encoder.dropped());
    assert!((7_500.0..10_500.0).contains(&full), "{full:.0}");
    assert!((2_500.0..3_500.0).contains(&lowered), "{lowered:.0}");
    assert!((7_500.0..10_500.0).contains(&raised), "{raised:.0}");
  }

  /// Encodes ten seconds of 4K60 and reports whether the Mac kept up. Needs a
  /// real media engine, so it only runs on request:
  /// `cargo test --lib vt_encoder -- --ignored --nocapture`
  #[test]
  #[ignore]
  fn encodes_4k60_in_real_time() {
    let tier = std::env::var("VT_TIER").unwrap_or("2160p60".into());
    let quality = StreamQuality::by_id(Some(&tier));
    let (width, height) = (quality.width_for(16.0 / 9.0) as usize, quality.height as usize);
    let encoder = VtEncoder::new(width as u32, height as u32, quality).expect("hardware encoder");
    // Four distinct surfaces, cycled, so each frame differs from the last.
    // VT_STATIC=1 repeats one surface instead: a slide that isn't changing.
    let distinct = if std::env::var("VT_STATIC").is_ok() { 1 } else { 4 };
    let surfaces: Vec<_> = (0..distinct).map(|i| synthetic_surface(width, height, i * 40)).collect();

    let frames = 600u64;
    let started = Instant::now();
    let mut slowest = Duration::ZERO;
    for index in 0..frames {
      let begin = Instant::now();
      encoder.encode(&surfaces[(index % distinct as u64) as usize], index).expect("encode");
      slowest = slowest.max(begin.elapsed());
    }
    encoder.finish();
    let elapsed = started.elapsed();
    let bytes = encoder.take_output();
    let fps = frames as f64 / elapsed.as_secs_f64();
    println!(
      "{tier}: {frames} frames in {:.2}s = {fps:.1} fps (need {}), slowest submit {:?}, \
       {} frames out, {} dropped, {:.1} Mbps average",
      elapsed.as_secs_f64(),
      quality.fps,
      slowest,
      encoder.frames_out(),
      encoder.dropped(),
      bytes.len() as f64 * 8.0 / (frames as f64 / quality.fps as f64) / 1e6,
    );
    std::fs::write(std::env::var("VT_TEST_OUT").unwrap_or("/tmp/vt-4k60.h264".into()), &bytes)
      .unwrap();
    assert!(
      encoder.frames_out() + encoder.dropped() >= frames,
      "{} frames out for {frames} submitted",
      encoder.frames_out()
    );
    assert!(
      fps >= quality.fps as f64,
      "encoder fell behind real time: {fps:.1} fps (need {})",
      quality.fps
    );
  }

  #[test]
  #[ignore]
  fn annex_b_starts_with_parameter_sets_on_the_first_frame() {
    let encoder = VtEncoder::new(1280, 720, StreamQuality::by_id(None)).expect("encoder");
    let surface = synthetic_surface(1280, 720, 10);
    for tick in 0..10 {
      encoder.encode(&surface, tick).expect("encode");
    }
    encoder.finish();
    let bytes = encoder.take_output();
    assert_eq!(&bytes[..6], &[0, 0, 0, 1, 0x09, 0xF0]);
    let types: Vec<u8> = bytes
      .windows(4)
      .enumerate()
      .filter(|(_, w)| *w == [0, 0, 0, 1])
      .map(|(i, _)| bytes[i + 4] & 0x1F)
      .take(5)
      .collect();
    // delimiter, SPS, PPS, then (after VideoToolbox's SEI) the IDR slice
    assert_eq!(types[..3], [9, 7, 8]);
    assert!(bytes.windows(5).any(|w| w[..4] == [0, 0, 0, 1] && w[4] & 0x1F == 5));
  }

  #[test]
  #[ignore]
  fn a_requested_keyframe_arrives_with_the_next_frame() {
    let encoder = VtEncoder::new(1280, 720, StreamQuality::by_id(None)).expect("encoder");
    let surface = synthetic_surface(1280, 720, 10);
    let idr_count = |bytes: &[u8]| {
      bytes.windows(5).filter(|w| w[..4] == [0, 0, 0, 1] && w[4] & 0x1F == 5).count()
    };
    for tick in 0..20 {
      encoder.encode(&surface, tick).expect("encode");
    }
    encoder.finish();
    // The default keyframe interval is two seconds, so 20 frames hold only the first.
    assert_eq!(idr_count(&encoder.take_output()), 1);
    encoder.request_keyframe();
    for tick in 20..25 {
      encoder.encode(&surface, tick).expect("encode");
    }
    encoder.finish();
    assert_eq!(idr_count(&encoder.take_output()), 1, "a keyframe within the next frames");
  }

  extern "C" {
    fn CVBufferCopyAttachment(
      buffer: *mut c_void,
      key: CFStringRef,
      mode: *mut u32,
    ) -> CFTypeRef;
    static kCVImageBufferYCbCrMatrixKey: CFStringRef;
    static kCVImageBufferColorPrimariesKey: CFStringRef;
    static kCVImageBufferTransferFunctionKey: CFStringRef;
  }

  /// Captures the main display for a moment the way both stream paths ask
  /// ScreenCaptureKit to (NV12, BT.709) and reports how the frames are tagged.
  /// Needs Screen Recording permission for the process running the test.
  /// `cargo test --lib screen_capture_colour_tags -- --ignored --nocapture`
  #[test]
  #[ignore]
  fn screen_capture_colour_tags() {
    use screencapturekit::cm::{CMSampleBufferSCExt, SCFrameStatus};
    use screencapturekit::prelude::*;
    use std::sync::mpsc;

    let display = SCShareableContent::get()
      .expect("Screen Recording permission")
      .displays()
      .into_iter()
      .next()
      .expect("a display");
    let filter = SCContentFilter::create().with_display(&display).with_excluding_windows(&[]).build();
    let configuration = SCStreamConfiguration::new()
      .with_width(1920)
      .with_height(1080)
      .with_pixel_format(PixelFormat::YCbCr_420v)
      .with_color_matrix("ITU_R_709_2");
    let (sender, receiver) = mpsc::channel::<String>();
    let mut stream = SCStream::new(&filter, &configuration);
    stream.add_output_handler(
      move |sample: CMSampleBuffer, kind: SCStreamOutputType| {
        if kind != SCStreamOutputType::Screen
          || matches!(sample.frame_status(), Some(SCFrameStatus::Idle | SCFrameStatus::Blank))
        {
          return;
        }
        let Some(buffer) = sample.image_buffer() else { return };
        let tag = |key: CFStringRef| unsafe {
          let value = CVBufferCopyAttachment(buffer.as_ptr(), key, std::ptr::null_mut());
          if value.is_null() {
            "none".to_string()
          } else {
            let text = CFString::wrap_under_create_rule(value as CFStringRef).to_string();
            text
          }
        };
        let described = unsafe {
          format!(
            "format {:#x}, {}x{}, matrix {}, primaries {}, transfer {}",
            buffer.pixel_format(),
            buffer.width(),
            buffer.height(),
            tag(kCVImageBufferYCbCrMatrixKey),
            tag(kCVImageBufferColorPrimariesKey),
            tag(kCVImageBufferTransferFunctionKey),
          )
        };
        let _ = sender.send(described);
      },
      SCStreamOutputType::Screen,
    );
    stream.start_capture().expect("start capture");
    let line = receiver.recv_timeout(Duration::from_secs(5)).expect("a frame within 5s");
    stream.stop_capture().ok();
    println!("ScreenCaptureKit frame: {line}");
  }
}
