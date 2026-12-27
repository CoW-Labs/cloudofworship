//! macOS: ScreenCaptureKit window capture. The window is found by its AppKit
//! window number, and off-screen windows are listed too: a full-screen live
//! window on its own desktop counts as "off screen" while the operator is on
//! another one.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

use core_foundation::base::TCFType;
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::number::CFNumber;
use core_foundation::string::{CFString, CFStringRef};
use objc2::runtime::AnyObject;
use screencapturekit::cm::{CMSampleBufferSCExt, SCFrameStatus};
use screencapturekit::cv::{CVPixelBuffer, CVPixelBufferLockFlags, CVPixelBufferPool};
use screencapturekit::prelude::*;
use screencapturekit::stream::delegate_trait::ErrorHandler;
use tauri::{AppHandle, Manager, WebviewWindow};

use super::vt_encoder::VtEncoder;
use super::{Sink, StreamQuality, Target, LIVE_WINDOW_LABEL};

/// ScreenCaptureKit scales into the configured size on the GPU, so frames come
/// out at the tier's size directly.

pub(super) struct NativeTarget {
  window: SCWindow,
  webview: WebviewWindow,
}

pub(super) struct NativeCapture {
  stream: SCStream,
  webview: WebviewWindow,
}

pub(super) fn source_height(app: &AppHandle) -> Option<u32> {
  app.get_webview_window(LIVE_WINDOW_LABEL)?.outer_size().ok().map(|size| size.height)
}

/// The picture is always the chosen quality's own size (1920x1080 for 1080p),
/// whatever shape the window is. A window that isn't 16:9 keeps its shape
/// inside it, with black bars, rather than changing the size we send.
pub(super) fn output_size(_app: &AppHandle, quality: StreamQuality) -> (u32, u32) {
  (quality.width_for(16.0 / 9.0), quality.height)
}

/// Four different patterned pictures, so encoding them in turn is real work.
pub(super) fn moving_pictures(width: u32, height: u32) -> Option<Vec<CVPixelBuffer>> {
  let pool = new_encoder_pool(width, height).ok()?;
  let mut pictures = Vec::new();
  for shade in 0..4u8 {
    let picture = allocate_frame(&pool).ok()??;
    {
      let mut planes = picture.lock_read_write().ok()?;
      for (plane, rows) in [(0, height as usize), (1, height as usize / 2)] {
        let stride = planes.bytes_per_row_of_plane(plane);
        let base = planes.base_address_of_plane_mut(plane)?;
        // The locked plane has rows * stride writable bytes.
        let bytes = unsafe { std::slice::from_raw_parts_mut(base, rows * stride) };
        for (index, byte) in bytes.iter_mut().enumerate() {
          *byte = ((index % stride) as u8).wrapping_mul(3).wrapping_add((index / stride) as u8 ^ (shade * 40));
        }
      }
    }
    pictures.push(picture);
  }
  Some(pictures)
}

/// Whether the hardware encoder is fast enough for `quality`, measured on a
/// second of moving test pictures. `None` when this Mac has none for the size,
/// or once `cancel` is set.
pub(super) fn keeps_up(width: u32, height: u32, quality: StreamQuality, cancel: &Arc<AtomicBool>) -> Option<bool> {
  let encoder = VtEncoder::new(width, height, quality).ok()?;
  let pictures = moving_pictures(width, height)?;
  let frames = quality.fps as u64;
  let started = Instant::now();
  for tick in 0..frames {
    if cancel.load(Ordering::Acquire) {
      return None;
    }
    encoder.encode(&pictures[tick as usize % pictures.len()], tick).ok()?;
  }
  encoder.finish();
  Some(quality.is_sustained_by(frames, started.elapsed()))
}

pub(super) fn locate(app: &AppHandle, quality: StreamQuality) -> Result<Target, String> {
  let window = app
    .get_webview_window(LIVE_WINDOW_LABEL)
    .ok_or("Open the live output window first, then go live.")?;
  let number = appkit_window_number(&window)? as u32;

  let content = SCShareableContent::create()
    .with_on_screen_windows_only(false)
    .get()
    .or_else(|_| SCShareableContent::current_process())
    .map_err(|e| {
      format!(
        "macOS refused to list windows for capture ({e}). Allow Cloud of Worship in \
         System Settings → Privacy & Security → Screen Recording, then restart the app."
      )
    })?;
  let windows = content.windows();
  let Some(found) = windows.iter().find(|w| w.window_id() == number) else {
    let pid = std::process::id() as i32;
    let ours: Vec<String> = windows
      .iter()
      .filter(|w| w.owning_application().is_some_and(|a| a.process_id() == pid))
      .map(|w| format!("#{} {:?} on_screen={}", w.window_id(), w.title(), w.is_on_screen()))
      .collect();
    log::warn!(
      "live window #{number} not in ScreenCaptureKit's list ({} windows; ours: {ours:?})",
      windows.len()
    );
    return Err(
      "macOS didn't offer the live output window for capture. Check Screen Recording \
       permission for Cloud of Worship, then try again."
        .into(),
    );
  };
  let frame = found.frame();
  log::info!(
    "capturing live window #{number} {:?} {}x{} on_screen={}",
    found.title(),
    frame.size.width,
    frame.size.height,
    found.is_on_screen()
  );

  let (width, height) = output_size(app, quality);

  // Prefer encoding on the GPU straight from capture surfaces. If this Mac
  // can't (no hardware encoder for the size), FFmpeg encodes from raw frames
  // instead, which is fine up to 1080p but not beyond.
  let encoder = match VtEncoder::new(width, height, quality) {
    Ok(encoder) => {
      log::info!("stream: hardware encoder ready for {width}x{height} @ {} fps", quality.fps);
      Some(Arc::new(encoder))
    }
    Err(reason) => {
      log::warn!("stream: in-process encoder unavailable ({reason}); encoding in FFmpeg");
      None
    }
  };
  if encoder.is_none() && height > 1080 {
    return Err(format!(
      "This Mac's hardware encoder can't take {width}x{height}. Choose 1080p or lower."
    ));
  }
  Ok(Target { native: NativeTarget { window: found.clone(), webview: window }, width, height, encoder })
}

pub(super) fn start(target: NativeTarget, sink: Arc<Sink>) -> Result<NativeCapture, String> {
  let (width, height) = (sink.width, sink.height);
  let filter = SCContentFilter::create()
    .with_window(&target.window)
    .try_build()
    .map_err(|e| format!("Could not set up live window capture ({e})."))?;
  // Capture faster than the stream's rate where the Mac can, so the pacer
  // always finds a picture less than half a frame old. Two clocks at exactly
  // the same rate drift against each other and turn smooth motion into
  // occasional doubled and skipped frames. A copy is made per output frame,
  // not per captured frame, so this costs the window server a little and the
  // CPU nothing.
  let capture_fps = if sink.fps <= 30 { sink.fps * 2 } else { sink.fps };
  let interval = CMTime::new(1, capture_fps as i32);
  let pixel_format = if sink.hardware { PixelFormat::YCbCr_420v } else { PixelFormat::BGRA };
  let mut configuration = SCStreamConfiguration::new()
    .with_width(width)
    .with_height(height)
    .with_pixel_format(pixel_format)
    .with_scales_to_fit(true)
    .with_preserves_aspect_ratio(true)
    .with_shows_cursor(false)
    .with_ignores_shadows_single_window(true)
    .with_queue_depth(4)
    .with_minimum_frame_interval(&interval);
  if sink.hardware {
    // The encoder tags its output from the surfaces, and players assume
    // BT.709 for HD video, so say so rather than rely on a default.
    configuration.set_color_matrix("ITU_R_709_2");
  }

  let delegate = {
    let sink = sink.clone();
    ErrorHandler::new(move |error| {
      sink.fail(format!("Live window capture stopped unexpectedly ({error})."));
    })
  };
  let mut stream = SCStream::new_with_delegate(&filter, &configuration, delegate);
  let handler = stream.add_output_handler(
    move |sample: CMSampleBuffer, output_type: SCStreamOutputType| {
      if output_type != SCStreamOutputType::Screen || sink.stop.load(Ordering::Acquire) {
        return;
      }
      // Idle/blank/suspended callbacks carry no new picture. Anything else with
      // pixels is usable — including frames whose status attachment is
      // missing, which is what macOS 26 sends for every frame.
      let status = sample.frame_status();
      if matches!(
        status,
        Some(SCFrameStatus::Idle | SCFrameStatus::Blank | SCFrameStatus::Suspended | SCFrameStatus::Stopped)
      ) {
        sink.reject(format!("{status:?}"));
        return;
      }
      let Some(buffer) = sample.image_buffer() else {
        sink.reject(format!("{status:?} without pixels"));
        return;
      };
      if sink.hardware {
        if buffer.width() as u32 != width || buffer.height() as u32 != height {
          sink.reject(format!("{}x{} (want {width}x{height})", buffer.width(), buffer.height()));
          return;
        }
        // Only the newest surface is kept (one at a time); the pacer copies it
        // into the app's own pool when it is new, so the encoder never holds
        // the capture's surfaces.
        sink.publish_surface(buffer);
        return;
      }
      let Ok(guard) = buffer.lock(CVPixelBufferLockFlags::READ_ONLY) else {
        sink.reject(format!("{status:?} lock failed"));
        return;
      };
      if guard.width() as u32 != width || guard.height() as u32 != height {
        sink.reject(format!("{}x{} (want {width}x{height})", guard.width(), guard.height()));
        return;
      }
      let row = width as usize * 4;
      let stride = guard.bytes_per_row();
      let data = guard.as_slice();
      let mut packed = sink.buffer();
      packed.clear();
      packed.reserve(row * height as usize);
      if stride == row {
        packed.extend_from_slice(&data[..row * height as usize]);
      } else {
        for y in 0..height as usize {
          packed.extend_from_slice(&data[y * stride..y * stride + row]);
        }
      }
      sink.publish(packed);
    },
    SCStreamOutputType::Screen,
  );
  if handler.is_none() {
    return Err("macOS rejected the live window capture output.".into());
  }
  stream
    .start_capture()
    .map_err(|e| format!("Could not start live window capture ({e})."))?;
  set_occlusion_detection(&target.webview, false);
  Ok(NativeCapture { stream, webview: target.webview })
}

#[link(name = "CoreVideo", kind = "framework")]
extern "C" {
  static kCVPixelBufferPoolAllocationThresholdKey: CFStringRef;
  fn CVPixelBufferPoolCreatePixelBufferWithAuxAttributes(
    allocator: *const c_void,
    pool: *mut c_void,
    attributes: CFDictionaryRef,
    buffer: *mut *mut c_void,
  ) -> i32;
  fn CVBufferPropagateAttachments(source: *mut c_void, destination: *mut c_void);
}

/// The app-owned buffers the encoder reads from, capped by the copy below.
pub(super) fn new_encoder_pool(width: u32, height: u32) -> Result<CVPixelBufferPool, String> {
  CVPixelBufferPool::create(width as usize, height as usize, u32::from_be_bytes(*b"420v"), 0)
    .map_err(|error| format!("Could not create the video encoder buffer pool ({error})."))
}

/// Copies `source` into a new app-owned buffer, or `None` while the encoder
/// still holds all eight. A VideoToolbox pixel transfer was measured against
/// this plain copy and was no faster (0.26 ms vs 0.24 ms per 4K frame on an M2
/// Pro), so the simpler CPU copy stays.
pub(super) fn copy_encoder_frame(
  pool: &CVPixelBufferPool,
  source: &CVPixelBuffer,
) -> Result<Option<CVPixelBuffer>, String> {
  let Some(frame) = allocate_frame(pool)? else { return Ok(None) };
  copy_planes(source, &frame)?;
  unsafe { CVBufferPropagateAttachments(source.as_ptr(), frame.as_ptr()) };
  Ok(Some(frame))
}

/// One buffer from the pool, or `None` when all eight are still in use.
fn allocate_frame(pool: &CVPixelBufferPool) -> Result<Option<CVPixelBuffer>, String> {
  const MAX_ENCODER_BUFFERS: i32 = 8;
  const WOULD_EXCEED_ALLOCATION_THRESHOLD: i32 = -6689;

  // Core Video applies the threshold to allocations, including buffers still
  // held by VideoToolbox. The wrapper's max_buffers argument only sets a minimum.
  let threshold = unsafe { CFString::wrap_under_get_rule(kCVPixelBufferPoolAllocationThresholdKey) };
  let attributes = CFDictionary::from_CFType_pairs(&[(threshold, CFNumber::from(MAX_ENCODER_BUFFERS))]);
  let mut frame = std::ptr::null_mut();
  let status = unsafe {
    CVPixelBufferPoolCreatePixelBufferWithAuxAttributes(
      std::ptr::null(), pool.as_ptr(), attributes.as_concrete_TypeRef(), &mut frame,
    )
  };
  if status == WOULD_EXCEED_ALLOCATION_THRESHOLD {
    return Ok(None);
  }
  CVPixelBuffer::from_raw(frame)
    .filter(|_| status == 0)
    .map(Some)
    .ok_or_else(|| format!("Could not allocate an encoder frame ({status})."))
}

/// The CPU fallback: copies both NV12 planes row by row.
fn copy_planes(source: &CVPixelBuffer, frame: &CVPixelBuffer) -> Result<(), String> {
  let input = source.lock_read_only().map_err(|error| format!("Could not read capture frame ({error})."))?;
  let mut output = frame.lock_read_write().map_err(|error| format!("Could not write encoder frame ({error})."))?;
  let width = input.width();
  for (plane, rows) in [(0, input.height()), (1, input.height() / 2)] {
    let input_stride = input.bytes_per_row_of_plane(plane);
    let output_stride = output.bytes_per_row_of_plane(plane);
    if input_stride < width || output_stride < width {
      return Err("Invalid NV12 frame stride.".into());
    }
    let input_bytes = input.plane_data(plane).ok_or("Missing capture frame plane.")?;
    let output_base = output.base_address_of_plane_mut(plane).ok_or("Missing encoder frame plane.")?;
    if input_bytes.len() < input_stride * rows || frame.height_of_plane(plane) != rows {
      return Err("Invalid NV12 frame plane height.".into());
    }
    // The locked destination plane has rows * output_stride writable bytes.
    let output_bytes = unsafe { std::slice::from_raw_parts_mut(output_base, rows * output_stride) };
    for (src, dst) in input_bytes.chunks_exact(input_stride).zip(output_bytes.chunks_exact_mut(output_stride)) {
      dst[..width].copy_from_slice(&src[..width]);
    }
  }
  Ok(())
}

pub(super) fn stop(capture: NativeCapture) {
  set_occlusion_detection(&capture.webview, true);
  if let Err(error) = capture.stream.stop_capture() {
    log::warn!("Could not stop live window capture ({error}).");
  }
}

/// WebKit stops painting a window it thinks nobody can see (covered, or full
/// screen on another desktop). Static slides survive that, but a playing video
/// freezes in the stream. This opts the live window out of WebKit's occlusion
/// detection (a WebKit SPI, so it's checked before use).
fn set_occlusion_detection(window: &WebviewWindow, enabled: bool) {
  let result = window.with_webview(move |webview| {
    let view = unsafe { &*(webview.inner() as *const AnyObject) };
    let selector = objc2::sel!(_setWindowOcclusionDetectionEnabled:);
    let supported: bool = unsafe { objc2::msg_send![view, respondsToSelector: selector] };
    if supported {
      let _: () = unsafe { objc2::msg_send![view, _setWindowOcclusionDetectionEnabled: enabled] };
    }
    log::info!("live window occlusion detection set to {enabled}: {supported}");
  });
  if let Err(e) = result {
    log::warn!("could not reach the live window's web view ({e})");
  }
}

/// True when the live window is on the desktop (Space) that is showing.
pub(super) fn live_window_visible(app: &AppHandle) -> Option<bool> {
  let window = app.get_webview_window(LIVE_WINDOW_LABEL)?;
  let live = window.clone();
  let (sender, receiver) = mpsc::sync_channel(1);
  window
    .run_on_main_thread(move || {
      // A close can run before this task. Resolve the native handle here
      // instead of carrying an unretained NSWindow across the dispatch.
      let Ok(pointer) = live.ns_window() else { return };
      let object = unsafe { &*(pointer as *const AnyObject) };
      let on_active_space: bool = unsafe { objc2::msg_send![object, isOnActiveSpace] };
      let _ = sender.send(on_active_space);
    })
    .ok()?;
  receiver.recv_timeout(Duration::from_millis(500)).ok()
}

fn appkit_window_number(window: &tauri::WebviewWindow) -> Result<isize, String> {
  let live = window.clone();
  let (sender, receiver) = mpsc::sync_channel(1);
  window
    .run_on_main_thread(move || {
      // A close can run before this task. Resolve the native handle here
      // instead of carrying an unretained NSWindow across the dispatch.
      let Ok(pointer) = live.ns_window() else { return };
      let object = unsafe { &*(pointer as *const AnyObject) };
      let number: isize = unsafe { objc2::msg_send![object, windowNumber] };
      let _ = sender.send(number);
    })
    .map_err(|e| format!("Could not query the live window ({e})."))?;
  receiver
    .recv_timeout(Duration::from_secs(2))
    .map_err(|_| "The live window didn't respond.".to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn copies_nv12_into_a_bounded_pool_independent_of_capture() {
    let width = 128;
    let height = 64;
    let format = u32::from_be_bytes(*b"420v");
    let source = CVPixelBuffer::create(width, height, format).expect("source buffer");
    let pool = CVPixelBufferPool::create(width, height, format, 0).expect("encoder pool");

    {
      let mut input = source.lock_read_write().unwrap();
      for (plane, value) in [(0, 32), (1, 160)] {
        let start = input.base_address_of_plane_mut(plane).unwrap();
        unsafe { std::slice::from_raw_parts_mut(start, width) }.fill(value);
      }
    }

    let frames: Vec<_> = (0..8).map(|_| copy_encoder_frame(&pool, &source).unwrap().unwrap()).collect();
    assert_ne!(frames[0].as_ptr(), source.as_ptr());
    assert!(frames[0].is_backed_by_io_surface());
    assert!(copy_encoder_frame(&pool, &source).unwrap().is_none());
    {
      let frame = frames[0].lock_read_only().unwrap();
      assert_eq!(&frame.plane_row(0, 0).unwrap()[..width], &[32; 128]);
      assert_eq!(&frame.plane_row(1, 0).unwrap()[..width], &[160; 128]);
    }
    drop(frames);
    assert!(copy_encoder_frame(&pool, &source).unwrap().is_some());
  }
}
