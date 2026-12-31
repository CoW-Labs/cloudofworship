//! Windows: Windows Graphics Capture of the live window by its HWND — the same
//! capture library the NDI output uses on Windows. WGC hands frames over as GPU
//! textures at the window's physical size; the GPU's video processor scales
//! them to the tier's size and converts them to NV12 (see `d3d_nv12`).
//!
//! Where the GPU has a hardware encoder that passes a short self-test, the
//! conversion writes straight into that encoder's input textures and the frame
//! never leaves the GPU (see `mf_encoder`). Otherwise the CPU copies each
//! finished frame to FFmpeg, which encodes it.

use std::ffi::c_void;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Weak};
use std::time::Duration;

use tauri::{AppHandle, Manager};
use windows_capture::capture::{CaptureControl, Context, GraphicsCaptureApiHandler};
use windows_capture::frame::Frame;
use windows_capture::graphics_capture_api::{GraphicsCaptureApi, InternalCaptureControl};
use windows_capture::settings::{
  ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
  MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
};
use windows_capture::window::Window;

use ::windows::Win32::Graphics::Direct3D11::ID3D11VideoProcessorOutputView;

use super::mf_encoder::{self, MfEncoder};
use super::super::quality::fit_inside;
use super::{FailHandler, Sink, StreamQuality, Target, LIVE_WINDOW_LABEL};
use crate::d3d_nv12::Nv12Converter;

pub(super) struct NativeTarget {
  window: Window,
}

pub(super) type NativeCapture = CaptureControl<FrameHandler, String>;

pub(super) fn source_height(app: &AppHandle) -> Option<u32> {
  app.get_webview_window(LIVE_WINDOW_LABEL)?.outer_size().ok().map(|size| size.height)
}

/// Always 16:9, like macOS: a window of another shape (full screen on a 16:10
/// or 4:3 projector) keeps its shape inside it, with black bars, rather than
/// changing the size we send.
pub(super) fn output_size(_app: &AppHandle, quality: StreamQuality) -> (u32, u32) {
  (quality.width_for(16.0 / 9.0), quality.height)
}

/// Whether the GPU encoder is fast enough for `quality`; `None` when streams
/// would encode in FFmpeg instead, or once `cancel` is set.
pub(super) fn keeps_up(width: u32, height: u32, quality: StreamQuality, cancel: &Arc<AtomicBool>) -> Option<bool> {
  mf_encoder::keeps_up(width, height, quality, cancel)
}

pub(super) fn locate(app: &AppHandle, quality: StreamQuality) -> Result<Target, String> {
  if !GraphicsCaptureApi::is_supported().unwrap_or(false) {
    return Err("Streaming the live window needs Windows 10 version 1903 or newer.".into());
  }
  let webview = app
    .get_webview_window(LIVE_WINDOW_LABEL)
    .ok_or("Open the live output window first, then go live.")?;
  let hwnd = webview
    .hwnd()
    .map_err(|e| format!("Could not access the live window ({e})."))?;
  square_corners(hwnd.0 as *mut c_void);
  let window = Window::from_raw_hwnd(hwnd.0 as *mut c_void);
  if !window.is_valid() {
    return Err("The live output window isn't available for capture.".into());
  }
  let size = webview
    .outer_size()
    .map_err(|e| format!("Could not read the live window size ({e})."))?;
  // The GPU scales to the tier's size whatever the window's size (a smaller
  // window is upscaled, which the picker warns about).
  let (width, height) = output_size(app, quality);
  let hardware = match mf_encoder::available(width, height, quality) {
    Ok(name) => {
      log::info!("stream: {name} ready for {width}x{height} @ {} fps; frames stay on the GPU", quality.fps);
      true
    }
    Err(reason) => {
      log::warn!("stream: in-process encoder unavailable ({reason}); encoding in FFmpeg");
      false
    }
  };
  log::info!(
    "capturing live window {}x{} → {width}x{height} NV12 on the GPU",
    size.width,
    size.height
  );
  Ok(Target { native: NativeTarget { window }, width, height, hardware })
}

pub(super) fn start(target: NativeTarget, sink: Arc<Sink>) -> Result<NativeCapture, String> {
  let cursor = if GraphicsCaptureApi::is_cursor_settings_supported().unwrap_or(false) {
    CursorCaptureSettings::WithoutCursor
  } else {
    CursorCaptureSettings::Default
  };
  let border = if GraphicsCaptureApi::is_border_settings_supported().unwrap_or(false) {
    DrawBorderSettings::WithoutBorder
  } else {
    DrawBorderSettings::Default
  };
  let secondary = if GraphicsCaptureApi::is_secondary_windows_supported().unwrap_or(false) {
    SecondaryWindowSettings::Exclude
  } else {
    SecondaryWindowSettings::Default
  };
  let interval = if GraphicsCaptureApi::is_minimum_update_interval_supported().unwrap_or(false) {
    MinimumUpdateIntervalSettings::Custom(Duration::from_secs_f64(1.0 / sink.fps.max(1) as f64))
  } else {
    MinimumUpdateIntervalSettings::Default
  };
  let hwnd = target.window.as_raw_hwnd() as usize;
  let settings = Settings::new(
    target.window,
    cursor,
    border,
    secondary,
    interval,
    DirtyRegionSettings::Default,
    ColorFormat::Bgra8,
    (sink, hwnd),
  );
  FrameHandler::start_free_threaded(settings)
    .map_err(|e| format!("Could not start live window capture ({e})."))
}

pub(super) fn stop(control: NativeCapture) {
  let _ = control.stop();
}

pub(super) struct FrameHandler {
  sink: Arc<Sink>,
  /// The live window's HWND, to find its page area inside the captured frame.
  window: usize,
  /// Rebuilt when the window's size changes (a resize or a display-scale
  /// change alters the physical size WGC delivers).
  converter: Option<Nv12Converter>,
  /// The hardware encoder, built on the first frame on the capture's device.
  encoder: Option<Arc<MfEncoder>>,
  /// The converter's views of the encoder's input textures, one per texture;
  /// rebuilt with the converter.
  views: Vec<ID3D11VideoProcessorOutputView>,
}

impl GraphicsCaptureApiHandler for FrameHandler {
  /// The sink, and the captured window's handle (as an address, to be Send).
  type Flags = (Arc<Sink>, usize);
  type Error = String;

  fn new(context: Context<Self::Flags>) -> Result<Self, Self::Error> {
    let (sink, window) = context.flags;
    Ok(Self { sink, window, converter: None, encoder: None, views: Vec::new() })
  }

  fn on_frame_arrived(
    &mut self,
    frame: &mut Frame,
    _capture_control: InternalCaptureControl,
  ) -> Result<(), Self::Error> {
    let (source_width, source_height) = (frame.width(), frame.height());
    if source_width < 2 || source_height < 2 {
      self.sink.reject(format!("empty frame {source_width}x{source_height}"));
      return Ok(());
    }
    if self.converter.as_ref().is_none_or(|c| !c.takes(source_width, source_height)) {
      match Nv12Converter::new(
        frame.device(),
        frame.device_context(),
        source_width,
        source_height,
        self.sink.width,
        self.sink.height,
        self.sink.fps,
      ) {
        Ok(converter) => {
          let area = page_area(self.window as *mut c_void, source_width, source_height);
          if let Some(area) = area {
            converter.crop_source(area);
          }
          // Rebuilt whenever the window changes size, so going full screen
          // mid-stream changes the bars and never stretches the picture.
          let (left, top, right, bottom) = area.unwrap_or((0, 0, source_width, source_height));
          converter.place_output(fit_inside(
            (right - left, bottom - top),
            (self.sink.width, self.sink.height),
          ));
          self.converter = Some(converter);
          self.views.clear();
        }
        Err(error) => {
          self.sink.fail(error);
          return Ok(());
        }
      }
    }
    if self.sink.hardware {
      if let Err(error) = self.encode_on_gpu(frame) {
        self.sink.reject(error);
      }
      return Ok(());
    }
    let Some(converter) = self.converter.as_mut() else { return Ok(()) };
    let mut packed = self.sink.buffer();
    let converted = converter
      .convert(frame.as_raw_texture())
      .and_then(|_| converter.read_packed(&mut packed));
    match converted {
      Ok(()) => self.sink.publish(packed),
      Err(error) => self.sink.reject(error),
    }
    Ok(())
  }

  fn on_closed(&mut self) -> Result<(), Self::Error> {
    // The encoder's threads hold nothing of the capture's; release it here,
    // on the thread that made it.
    self.views.clear();
    self.encoder = None;
    self.sink.fail("Windows stopped capturing the live output window.".into());
    Ok(())
  }
}

impl FrameHandler {
  /// Converts the frame straight into a free input texture of the hardware
  /// encoder and hands the pacer that texture. Builds the encoder on the first
  /// frame, on the capture's own device, which is the device the textures must
  /// live on.
  fn encode_on_gpu(&mut self, frame: &mut Frame) -> Result<(), String> {
    if self.encoder.is_none() {
      let sink = &self.sink;
      let encoder = match MfEncoder::new(frame.device(), sink.width, sink.height, sink.quality) {
        Ok(encoder) => Arc::new(encoder),
        Err(error) => {
          mf_encoder::mark_broken(&error);
          sink.fail(format!("The graphics card's video encoder couldn't start ({error})."));
          return Ok(());
        }
      };
      encoder.attach(sink.input.clone(), sink_failure(Arc::downgrade(sink)))?;
      log::info!("stream: encoding on the GPU with {}", encoder.name());
      *sink.encoder.lock().unwrap_or_else(|p| p.into_inner()) = Some(encoder.clone());
      self.encoder = Some(encoder);
    }
    let (Some(converter), Some(encoder)) = (self.converter.as_ref(), self.encoder.as_ref()) else {
      return Ok(());
    };
    if self.views.is_empty() {
      self.views = encoder
        .textures()
        .iter()
        .map(|texture| converter.output_view(texture))
        .collect::<Result<_, _>>()?;
    }
    // Every texture still queued in the encoder: keep the previous picture.
    let Some(slot) = encoder.free_texture() else {
      return Err("encoder busy".into());
    };
    converter.snapshot(frame.as_raw_texture());
    converter.blit_into(&self.views[slot])?;
    self.sink.publish_texture(slot);
    Ok(())
  }
}

/// Reports an encoder failure through the sink without keeping it alive (the
/// sink owns the encoder, which owns this handler).
fn sink_failure(sink: Weak<Sink>) -> FailHandler {
  Arc::new(move |message| {
    if let Some(sink) = sink.upgrade() {
      sink.fail(message);
    }
  })
}

/// Windows 11 rounds the corners of a window that isn't full screen and draws
/// a one-pixel border around it, and the capture records both: a grey line
/// round the edge of the stream and dark rounded corners. The live window is
/// a picture, not a dialog, so turn both off. Older Windows has neither and
/// ignores the request.
fn square_corners(hwnd: *mut c_void) {
  use ::windows::Win32::Foundation::HWND;
  use ::windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND,
  };
  let hwnd = HWND(hwnd);
  unsafe {
    let corners = DWMWCP_DONOTROUND;
    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_WINDOW_CORNER_PREFERENCE,
      &corners as *const _ as *const c_void,
      std::mem::size_of_val(&corners) as u32,
    );
    // Black rather than none: with none, Windows shows the frameless window's
    // white one-pixel resize edge along the top instead. `page_area` crops the
    // frame out of the stream anyway; this only matters if it can't.
    let border = 0u32; // COLORREF black
    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_BORDER_COLOR,
      &border as *const _ as *const c_void,
      std::mem::size_of_val(&border) as u32,
    );
  }
}

/// Where the page (the window's client area) sits in a captured frame of
/// `width`×`height`: WGC records the window with its frame, and a frameless
/// window still keeps a one-pixel resize edge along the top. `None` when the
/// window can't be measured or nothing needs cutting, so the whole frame is
/// used.
fn page_area(hwnd: *mut c_void, width: u32, height: u32) -> Option<(u32, u32, u32, u32)> {
  use ::windows::Win32::Foundation::{HWND, POINT, RECT};
  use ::windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
  use ::windows::Win32::Graphics::Gdi::ClientToScreen;
  use ::windows::Win32::UI::WindowsAndMessaging::GetClientRect;
  let hwnd = HWND(hwnd);
  let mut frame = RECT::default();
  let mut client = RECT::default();
  let mut origin = POINT::default();
  unsafe {
    DwmGetWindowAttribute(
      hwnd,
      DWMWA_EXTENDED_FRAME_BOUNDS,
      &mut frame as *mut _ as *mut c_void,
      std::mem::size_of::<RECT>() as u32,
    )
    .ok()?;
    GetClientRect(hwnd, &mut client).ok()?;
    if !ClientToScreen(hwnd, &mut origin).as_bool() {
      return None;
    }
  }
  // The frame bounds are what WGC captures; if they don't match the frame's
  // size the window moved between the two, and the next resize tries again.
  if (frame.right - frame.left) as u32 != width || (frame.bottom - frame.top) as u32 != height {
    return None;
  }
  let left = (origin.x - frame.left).clamp(0, width as i32) as u32;
  let top = (origin.y - frame.top).clamp(0, height as i32) as u32;
  let right = (left + client.right.max(0) as u32).min(width);
  let bottom = (top + client.bottom.max(0) as u32).min(height);
  let whole = (0, 0, width, height);
  let area = (left, top, right, bottom);
  // A page smaller than half the frame means the measurement is off.
  if area == whole || right - left < width / 2 || bottom - top < height / 2 {
    return None;
  }
  log::info!("stream: cropping the window frame: page is {area:?} of {width}x{height}");
  Some(area)
}
