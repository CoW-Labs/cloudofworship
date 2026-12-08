//! One shared, windowless Chromium helper for every NDI source. Each source is
//! an offscreen window inside that one process, so a second or third output
//! costs a renderer window, not another Chromium with its own GPU and network
//! processes. Only binary video and PCM audio cross the process boundary;
//! rendering state is JSON on stdin.
use super::capture::{ActiveCapture, CaptureContext, CaptureStarted};
use super::pipeline::AudioFrame;
use super::source::NdiSource;
use super::status::{CapturePermission, NdiErrorCode, NdiErrorInfo};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::{
  atomic::{AtomicBool, AtomicU64, Ordering},
  mpsc, Arc, Mutex,
};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

#[derive(Default)]
struct SceneState {
  revision: u64,
  value: serde_json::Value,
}

/// One open output. `session` changes on every open, and the helper stamps it
/// on every packet, so frames an old window already wrote to the pipe never
/// reach a restarted output with a new size.
#[derive(Clone)]
struct Route {
  session: u64,
  context: Arc<CaptureContext>,
}

type Routes = Arc<Mutex<[Option<Route>; 3]>>;

struct HostProcess {
  child: Arc<Mutex<Child>>,
  commands: mpsc::Sender<String>,
  routes: Routes,
  stop: Arc<AtomicBool>,
  dead: Arc<AtomicBool>,
  workers: Vec<JoinHandle<()>>,
}

/// Owns the shared helper. It starts with the first NDI output and exits when
/// the last one stops, so churches that never use NDI never run it.
#[derive(Clone, Default)]
pub struct RendererHost {
  scene: Arc<Mutex<SceneState>>,
  process: Arc<Mutex<Option<HostProcess>>>,
  sessions: Arc<AtomicU64>,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(|p| p.into_inner())
}

impl RendererHost {
  pub fn update_scene(&self, value: serde_json::Value) {
    let mut scene = lock(&self.scene);
    scene.revision = scene.revision.wrapping_add(1);
    scene.value = value;
  }

  pub fn attach(&self, context: CaptureContext) -> Result<CaptureStarted, NdiErrorInfo> {
    let source = context.source;
    let quality = context.quality;
    let mut process = lock(&self.process);
    let exited = match process.as_mut() {
      Some(host) => host.dead.load(Ordering::Acquire) || !matches!(lock(&host.child).try_wait(), Ok(None)),
      None => false,
    };
    if exited {
      if let Some(host) = process.take() {
        shutdown(host);
      }
    }
    if process.is_none() {
      *process = Some(spawn(&context.app, self.scene.clone())?);
    }
    let host = process.as_mut().expect("renderer host");
    let session = self.sessions.fetch_add(1, Ordering::Relaxed) + 1;
    lock(&host.routes)[source.index()] = Some(Route { session, context: Arc::new(context) });
    let open = serde_json::json!({
      "kind":"open", "source":source, "session":session,
      "width":quality.max_width, "height":quality.max_height, "fps":quality.fps,
    });
    if host.commands.send(open.to_string()).is_err() {
      lock(&host.routes)[source.index()] = None;
      return Err(NdiErrorInfo::new(NdiErrorCode::CaptureStartFailed, "The NDI renderer stopped before it could open this output.", true));
    }
    Ok(CaptureStarted {
      handle: Box::new(RendererCapture { host: self.clone(), source, session, attached: true }),
      permission: CapturePermission::NotRequired,
    })
  }

  fn detach(&self, source: NdiSource, session: u64) {
    let mut process = lock(&self.process);
    let Some(host) = process.as_mut() else { return };
    let empty = {
      let mut routes = lock(&host.routes);
      // A newer open of this source owns the slot now; leave it alone.
      if routes[source.index()].as_ref().is_some_and(|route| route.session == session) {
        routes[source.index()] = None;
      }
      routes.iter().all(Option::is_none)
    };
    if empty {
      if let Some(host) = process.take() {
        shutdown(host);
      }
    } else {
      let _ = host.commands.send(serde_json::json!({"kind":"close","source":source,"session":session}).to_string());
    }
  }
}

struct RendererCapture {
  host: RendererHost,
  source: NdiSource,
  session: u64,
  attached: bool,
}
impl ActiveCapture for RendererCapture {
  fn stop(&mut self) -> Result<(), NdiErrorInfo> {
    if std::mem::take(&mut self.attached) {
      self.host.detach(self.source, self.session);
    }
    Ok(())
  }
}
impl Drop for RendererCapture {
  fn drop(&mut self) {
    let _ = self.stop();
  }
}

/// Asks the helper to quit so Chromium can close its own child processes,
/// and only kills it if it has not gone within a few seconds.
fn shutdown(host: HostProcess) {
  let HostProcess { child, commands, stop, workers, .. } = host;
  stop.store(true, Ordering::Release);
  let _ = commands.send(serde_json::json!({"kind":"stop"}).to_string());
  drop(commands);
  let deadline = Instant::now() + Duration::from_secs(3);
  while matches!(lock(&child).try_wait(), Ok(None)) && Instant::now() < deadline {
    std::thread::sleep(Duration::from_millis(50));
  }
  {
    // Not held across the joins below: the reader thread may be waiting on it.
    let mut child = lock(&child);
    if matches!(child.try_wait(), Ok(None)) {
      let _ = child.kill();
    }
    let _ = child.wait();
  }
  for worker in workers {
    let _ = worker.join();
  }
}

fn renderer_root(app: &tauri::AppHandle) -> Result<std::path::PathBuf, NdiErrorInfo> {
  #[cfg(debug_assertions)]
  let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("ndi-renderer");
  #[cfg(not(debug_assertions))]
  let root = app
    .path()
    .resource_dir()
    .map_err(|e| NdiErrorInfo::internal(e.to_string()))?
    .join("ndi-renderer");
  let _ = app;
  Ok(plain_path(root))
}

/// Tauri hands out verbatim paths on Windows (`\\?\C:\...`). Electron cannot
/// load an app from one ("Unable to find Electron app"), and the helper builds
/// its file paths from these, so give it the ordinary form.
fn plain_path(path: std::path::PathBuf) -> std::path::PathBuf {
  #[cfg(windows)]
  {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\") {
      if let Some(share) = rest.strip_prefix(r"UNC\") {
        return std::path::PathBuf::from(format!(r"\\{share}"));
      }
      if rest.as_bytes().get(1) == Some(&b':') {
        return std::path::PathBuf::from(rest.to_string());
      }
    }
  }
  path
}

fn spawn(app: &tauri::AppHandle, scene: Arc<Mutex<SceneState>>) -> Result<HostProcess, NdiErrorInfo> {
  let root = renderer_root(app)?;
  #[cfg(target_os = "macos")]
  let executable = root.join("runtime/Electron.app/Contents/MacOS/Electron");
  #[cfg(target_os = "windows")]
  let executable = root.join("runtime/electron.exe");
  if !executable.is_file() {
    return Err(
      NdiErrorInfo::new(
        NdiErrorCode::RendererUnavailable,
        "The offscreen NDI renderer is not installed.",
        true,
      )
      .hint("Run npm run ndi:prepare, then restart the desktop app."),
    );
  }
  let data_root = plain_path(
    app
      .path()
      .app_local_data_dir()
      .map_err(|e| NdiErrorInfo::internal(e.to_string()))?,
  );
  let profile_root = data_root.join("ndi-renderer");
  std::fs::create_dir_all(&profile_root).map_err(|e| NdiErrorInfo::internal(e.to_string()))?;
  let mut child = Command::new(executable)
    .arg(&root)
    .env_remove("ELECTRON_RUN_AS_NODE")
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| NdiErrorInfo::internal(format!("Could not launch the NDI renderer: {e}")))?;
  let mut input = child.stdin.take().expect("piped stdin");
  let output = child.stdout.take().expect("piped stdout");
  let errors = child.stderr.take().expect("piped stderr");
  let mut config = serde_json::json!({
    "kind":"config",
    "mediaRoot":data_root.join("cow-media"), "profileRoot":profile_root,
    "frontendRoot":root.join("frontend"),
  });
  #[cfg(debug_assertions)]
  {
    config["devUrl"] = serde_json::json!(app.config().build.dev_url.as_ref().map(|url| url.as_str()));
  }
  if let Err(error) = writeln!(input, "{config}") {
    let _ = child.kill();
    let _ = child.wait();
    return Err(NdiErrorInfo::internal(error.to_string()));
  }

  let child = Arc::new(Mutex::new(child));
  let routes: Routes = Arc::new(Mutex::new([None, None, None]));
  let stop = Arc::new(AtomicBool::new(false));
  let dead = Arc::new(AtomicBool::new(false));
  let (commands, inbox) = mpsc::channel::<String>();
  let mut workers = Vec::new();

  // Writer: commands in order, then receiver counts and the latest scene.
  // It ends when the host drops its command sender or the pipe breaks.
  let writer_routes = routes.clone();
  workers.push(std::thread::spawn(move || {
    let mut receivers = [u32::MAX; 3];
    let mut revision = u64::MAX;
    loop {
      match inbox.recv_timeout(Duration::from_millis(20)) {
        Ok(line) => {
          if writeln!(input, "{line}").is_err() {
            break;
          }
          continue;
        }
        Err(mpsc::RecvTimeoutError::Timeout) => {}
        Err(mpsc::RecvTimeoutError::Disconnected) => break,
      }
      let counts: [Option<u32>; 3] = {
        let routes = lock(&writer_routes);
        std::array::from_fn(|i| routes[i].as_ref().map(|route| route.context.status.current().connection_count))
      };
      let mut broken = false;
      for source in NdiSource::ALL {
        let index = source.index();
        match counts[index] {
          // Resend after a reopen, which starts the window at 1 fps.
          None => receivers[index] = u32::MAX,
          Some(count) if count != receivers[index] => {
            receivers[index] = count;
            let line = serde_json::json!({"kind":"receivers","source":source,"count":count});
            broken |= writeln!(input, "{line}").is_err();
          }
          Some(_) => {}
        }
      }
      let update = {
        let current = lock(&scene);
        if current.revision == revision || current.value.is_null() {
          None
        } else {
          revision = current.revision;
          Some(serde_json::json!({"kind":"scene","scene":current.value}).to_string())
        }
      };
      if let Some(update) = update {
        broken |= writeln!(input, "{update}").is_err();
      }
      if broken {
        break;
      }
    }
  }));

  // The last few lines the helper wrote to stderr. If it dies, these are the
  // only clue to why (a missing DLL, a GPU crash), so they travel with the error.
  let tail: Arc<Mutex<VecDeque<String>>> = Arc::new(Mutex::new(VecDeque::new()));
  let log_stop = stop.clone();
  let log_tail = tail.clone();
  workers.push(std::thread::spawn(move || {
    for line in BufReader::new(errors).lines() {
      if log_stop.load(Ordering::Acquire) {
        break;
      }
      if let Ok(line) = line {
        let line: String = line.chars().take(300).collect();
        log::debug!("NDI renderer: {line}");
        let mut tail = lock(&log_tail);
        if tail.len() >= STDERR_TAIL_LINES {
          tail.pop_front();
        }
        tail.push_back(line);
      }
    }
  }));

  let reader_routes = routes.clone();
  let reader_stop = stop.clone();
  let reader_dead = dead.clone();
  let reader_child = child.clone();
  let reader_tail = tail.clone();
  let app = app.clone();
  workers.push(std::thread::spawn(move || {
    let result = read_packets(BufReader::new(output), &app, &reader_routes);
    reader_dead.store(true, Ordering::Release);
    if reader_stop.load(Ordering::Acquire) {
      return;
    }
    let message = result
      .err()
      .map(|e| e.to_string())
      .unwrap_or_else(|| "The NDI renderer exited.".into());
    let detail = exit_detail(&reader_child, &reader_tail);
    for route in lock(&reader_routes).iter_mut().filter_map(Option::take) {
      fail_route(&route.context, message.clone(), Some(detail.clone()));
    }
  }));

  Ok(HostProcess { child, commands, routes, stop, dead, workers })
}

const STDERR_TAIL_LINES: usize = 6;

/// How the helper ended and what it last said. The exit code is polled for a
/// moment, since the pipe closes slightly before the process is reaped.
fn exit_detail(child: &Mutex<Child>, tail: &Mutex<VecDeque<String>>) -> String {
  let deadline = Instant::now() + Duration::from_millis(500);
  let status = loop {
    match lock(child).try_wait() {
      Ok(Some(status)) => break match status.code() {
        Some(code) => format!("exit code {code} ({:#x})", code as u32),
        None => format!("{status}"),
      },
      Ok(None) if Instant::now() < deadline => {}
      Ok(None) => break "still running".to_string(),
      Err(error) => break format!("exit unknown: {error}"),
    }
    std::thread::sleep(Duration::from_millis(25));
  };
  let lines: Vec<String> = lock(tail).iter().cloned().collect();
  if lines.is_empty() {
    format!("{status}; no helper output")
  } else {
    format!("{status}; last output: {}", lines.join(" | "))
  }
}

fn fail_route(route: &CaptureContext, message: String, detail: Option<String>) {
  if route.stop.load(Ordering::Acquire) {
    return;
  }
  let mut error = NdiErrorInfo::new(NdiErrorCode::CaptureStopped, message, true);
  error.detail = detail;
  route.status.fail(error);
  route.stop.store(true, Ordering::Release);
  route.mailbox.close();
}

fn read_packets(
  mut reader: impl Read,
  app: &tauri::AppHandle,
  routes: &Routes,
) -> Result<(), Box<dyn std::error::Error>> {
  // electron.exe is a GUI program, and Windows writes a bare "\r\n" to the
  // piped stdout before any script runs. Drop it so the first packet length is
  // read from the right place; any other first bytes are kept as the length.
  #[cfg(windows)]
  let mut reader = {
    let mut start = [0u8; 2];
    reader.read_exact(&mut start)?;
    let kept = if &start == b"\r\n" { Vec::new() } else { start.to_vec() };
    std::io::Cursor::new(kept).chain(reader)
  };
  loop {
    let mut length = [0u8; 4];
    reader.read_exact(&mut length)?;
    let length = u32::from_le_bytes(length) as usize;
    if length == 0 || length > 65536 {
      return Err("Invalid renderer packet header".into());
    }
    let mut header = vec![0u8; length];
    reader.read_exact(&mut header)?;
    let header: serde_json::Value = serde_json::from_slice(&header)?;
    let bytes = header["bytes"].as_u64().ok_or("Missing packet size")? as usize;
    if bytes > 3840 * 2160 * 4 {
      return Err("Renderer packet exceeds 4K frame limit".into());
    }
    let source = serde_json::from_value::<NdiSource>(header["source"].clone()).ok();
    let session = header["session"].as_u64();
    // Only the output's current session; anything older is dropped below.
    let route = source
      .and_then(|source| lock(routes)[source.index()].clone())
      .filter(|route| Some(route.session) == session)
      .map(|route| route.context);
    let mut buffer = match (&route, header["kind"].as_str()) {
      (Some(route), Some("video")) => route.mailbox.take_buffer(),
      _ => Vec::new(),
    };
    buffer.resize(bytes, 0);
    reader.read_exact(&mut buffer)?;
    let kind = header["kind"].as_str();
    // A whole-process error has no source; it ends every output.
    if kind == Some("error") && source.is_none() {
      return Err(header["message"].as_str().unwrap_or("Renderer error").to_string().into());
    }
    // A packet for an output that just closed is dropped.
    let Some(route) = route else { continue };
    match kind {
      Some("video") => {
        let width = header["width"].as_u64().ok_or("Missing width")? as u32;
        let height = header["height"].as_u64().ok_or("Missing height")? as u32;
        if width != route.quality.max_width
          || height != route.quality.max_height
          || bytes != width as usize * height as usize * 4
        {
          fail_route(&route, format!(
            "The NDI renderer drew {width}x{height}, not the selected {}x{}.",
            route.quality.max_width, route.quality.max_height
          ), None);
          continue;
        }
        route.mailbox.publish_owned_bgra(width, height, buffer);
      }
      Some("audio") => {
        let channels = header["channels"].as_u64().ok_or("Missing channel count")? as usize;
        let samples = header["samples"].as_u64().ok_or("Missing sample count")? as usize;
        let rate = header["sampleRate"].as_u64().ok_or("Missing sample rate")? as u32;
        if channels == 0
          || channels > 8
          || samples == 0
          || samples > 8192
          || bytes != channels * samples * 4
          || !(8000..=192000).contains(&rate)
        {
          return Err("Invalid PCM frame".into());
        }
        let data = buffer
          .chunks_exact(4)
          .map(|chunk| f32::from_le_bytes(chunk.try_into().unwrap()))
          .collect();
        route.mailbox.publish_audio(AudioFrame { rate, channels: channels as u32, samples: samples as u32, data });
      }
      Some("playback") => {
        let _ = app.emit(
          "ndi://playback",
          &serde_json::json!({"source":route.source,"payload":header["payload"]}),
        );
      }
      Some("warning") => {
        route
          .status
          .update(|value| value.warning = header["message"].as_str().map(str::to_string));
      }
      Some("error") => {
        fail_route(&route, header["message"].as_str().unwrap_or("Renderer error").to_string(), None);
      }
      _ => return Err("Unknown renderer packet".into()),
    }
  }
}

#[cfg(all(test, windows))]
mod tests {
  use super::plain_path;
  use std::path::PathBuf;

  #[test]
  fn verbatim_paths_become_ordinary_paths_for_electron() {
    let plain = |s: &str| plain_path(PathBuf::from(s)).to_string_lossy().into_owned();
    assert_eq!(plain(r"\\?\C:\Users\me\AppData\Local\Cloud of Worship\ndi-renderer"), r"C:\Users\me\AppData\Local\Cloud of Worship\ndi-renderer");
    assert_eq!(plain(r"\\?\UNC\server\share\ndi-renderer"), r"\\server\share\ndi-renderer");
    assert_eq!(plain(r"C:\already\plain"), r"C:\already\plain");
    // A verbatim path that is not a drive or UNC path is left alone.
    assert_eq!(plain(r"\\?\Volume{1234}\x"), r"\\?\Volume{1234}\x");
  }
}
