use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use tauri::{Manager, WindowEvent};

#[cfg(target_os = "windows")]
mod d3d_nv12;
mod ndi;
mod desktop_update;
mod easyworship;
mod stream;
#[cfg(target_os = "windows")]
mod win_audio;

/// WebView2 flags for every window of the app. They must be the same on all
/// of them: windows with different flags get separate browser processes, and
/// the in-app NDI renderer relies on sharing one (so a camera is opened once).
/// Keep in step with `additionalBrowserArgs` in tauri.conf.json and
/// `WEBVIEW2_BROWSER_ARGS` in app/utils/constants.ts.
///
/// The first three and the autoplay switch are wry's defaults, which a custom
/// value replaces. `CalculateNativeWinOcclusion` is turned off so a window
/// parked off-screen (each NDI output) still draws.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) const WEBVIEW2_BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --autoplay-policy=no-user-gesture-required";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaStorageStats {
  free_bytes: u64,
  total_bytes: u64,
  media_bytes: u64,
}

fn directory_size(path: &Path) -> u64 {
  let Ok(entries) = std::fs::read_dir(path) else {
    return 0;
  };

  entries
    .filter_map(Result::ok)
    .map(|entry| {
      let path = entry.path();
      match entry.metadata() {
        Ok(metadata) if metadata.is_dir() => directory_size(&path),
        Ok(metadata) => metadata.len(),
        Err(_) => 0,
      }
    })
    .sum()
}

fn managed_media_path(app_local_data: &Path, relative_path: &Path) -> Result<PathBuf, String> {
  if relative_path.is_absolute()
    || relative_path
      .components()
      .any(|component| !matches!(component, Component::Normal(_)))
  {
    return Err("invalid managed media path".into());
  }

  let components: Vec<_> = relative_path.components().collect();
  if components.len() < 2
    || components[0].as_os_str() != "cow-media"
    || components[1].as_os_str() != "v1"
  {
    return Err("path is outside the managed media root".into());
  }

  Ok(app_local_data.join(relative_path))
}

fn media_storage_stats_for(app_local_data: &Path) -> Result<MediaStorageStats, String> {
  let media_dir = managed_media_path(app_local_data, Path::new("cow-media/v1"))?;
  std::fs::create_dir_all(&media_dir).map_err(|error| error.to_string())?;

  Ok(MediaStorageStats {
    free_bytes: fs2::available_space(&media_dir).map_err(|error| error.to_string())?,
    total_bytes: fs2::total_space(&media_dir).map_err(|error| error.to_string())?,
    media_bytes: directory_size(&media_dir),
  })
}

/// Writes a webview's errors and warnings into the app log, so a window that
/// fails at a church (a blank live output, say) can be diagnosed afterwards.
/// Messages are capped so one noisy page can't flood the 5 MB log.
#[tauri::command]
fn frontend_log(window: tauri::WebviewWindow, level: String, message: String) {
  let message: String = message.chars().take(2000).collect();
  let label = window.label();
  match level.as_str() {
    "error" => log::error!(target: "webview", "[{label}] {message}"),
    "warn" => log::warn!(target: "webview", "[{label}] {message}"),
    _ => log::info!(target: "webview", "[{label}] {message}"),
  }
}

/// Report capacity only for the volume containing Cloud of Worship's managed
/// media directory. The frontend cannot supply a path, so this command cannot
/// be used to inspect arbitrary locations.
#[tauri::command]
async fn media_storage_stats(app: tauri::AppHandle) -> Result<MediaStorageStats, String> {
  let app_local_data = app
    .path()
    .app_local_data_dir()
    .map_err(|error| error.to_string())?;
  tauri::async_runtime::spawn_blocking(move || media_storage_stats_for(&app_local_data))
    .await
    .map_err(|error| error.to_string())?
}

/// Capacity checks run before every media write. They do not need a directory
/// traversal, which is reserved for the storage settings usage report.
#[tauri::command]
async fn media_storage_capacity(app: tauri::AppHandle) -> Result<MediaStorageStats, String> {
  let directory = app.path().app_local_data_dir().map_err(|error| error.to_string())?;
  tauri::async_runtime::spawn_blocking(move || {
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    Ok(MediaStorageStats {
      free_bytes: fs2::available_space(&directory).map_err(|error| error.to_string())?,
      total_bytes: fs2::total_space(&directory).map_err(|error| error.to_string())?,
      media_bytes: 0,
    })
  }).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::time::{SystemTime, UNIX_EPOCH};

  fn temporary_app_data() -> PathBuf {
    let suffix = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .expect("clock should be valid")
      .as_nanos();
    std::env::temp_dir().join(format!("cow-media-test-{}-{suffix}", std::process::id()))
  }

  #[test]
  fn resolves_only_managed_media_paths() {
    let base = Path::new("/private/app-data");
    let resolved =
      managed_media_path(base, Path::new("cow-media/v1/slide/hash/file")).unwrap();
    assert_eq!(
      resolved,
      base.join("cow-media/v1/slide/hash/file")
    );
  }

  #[test]
  fn rejects_path_traversal_and_paths_outside_the_root() {
    let base = Path::new("/private/app-data");
    assert!(managed_media_path(base, Path::new("../secret")).is_err());
    assert!(managed_media_path(base, Path::new("cow-media/v1/../../secret")).is_err());
    assert!(managed_media_path(base, Path::new("other/file")).is_err());
    assert!(managed_media_path(base, Path::new("/absolute/file")).is_err());
  }

  #[test]
  fn reports_managed_usage_and_volume_capacity() {
    let base = temporary_app_data();
    let media_dir = base.join("cow-media/v1/slide/hash");
    std::fs::create_dir_all(&media_dir).unwrap();
    std::fs::write(media_dir.join("fixture"), vec![7_u8; 4096]).unwrap();

    let stats = media_storage_stats_for(&base).unwrap();
    assert_eq!(stats.media_bytes, 4096);
    assert!(stats.total_bytes > 0);
    assert!(stats.free_bytes <= stats.total_bytes);

    std::fs::remove_dir_all(&base).unwrap();
  }
}

/// Shows a file in Finder (macOS), File Explorer (Windows) or the file manager
/// (Linux). Only an existing file is accepted, and the path is passed as an
/// argument, never through a shell.
#[tauri::command]
fn reveal_in_file_manager(path: String) -> Result<(), String> {
  let target = std::path::PathBuf::from(&path);
  if !target.exists() {
    return Err("That file isn't there any more.".into());
  }
  #[cfg(target_os = "macos")]
  let result = std::process::Command::new("open").arg("-R").arg(&target).spawn();
  #[cfg(target_os = "windows")]
  let result = std::process::Command::new("explorer").arg(format!("/select,{}", target.display())).spawn();
  #[cfg(not(any(target_os = "macos", target_os = "windows")))]
  let result = std::process::Command::new("xdg-open")
    .arg(target.parent().unwrap_or(&target))
    .spawn();
  result.map(|_| ()).map_err(|e| format!("Could not open the file manager ({e})."))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();

  // Must be the first plugin. A second launch (e.g. the OS opening a
  // cloudofworship:// sign-in link on Windows/Linux) hands its URL to the
  // running app through the deep-link plugin, then exits.
  #[cfg(desktop)]
  let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
    if let Some(window) = app.get_webview_window("main") {
      let _ = window.unminimize();
      let _ = window.show();
      let _ = window.set_focus();
    }
  }));

  builder
    .plugin(tauri_plugin_deep_link::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_shell::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .setup(|app| {
      // macOS registers the scheme from the bundle's Info.plist. Linux (and
      // Windows in dev, where no installer ran) register it at runtime.
      #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
      {
        use tauri_plugin_deep_link::DeepLinkExt;
        app.deep_link().register_all()?;
      }
      app.manage(ndi::NdiBridge::new(app.handle().clone()));
      app.manage(stream::StreamBridge::new(app.handle().clone()));
      app.manage(desktop_update::DesktopUpdateState::default());
      // Release builds log to a file too (Library/Logs on macOS), so a stream
      // that misbehaves at a church can be diagnosed afterwards. FFmpeg's output
      // has the stream key replaced before it is logged. The file is capped:
      // when it reaches 5 MB the previous one is replaced.
      app.handle().plugin(
        tauri_plugin_log::Builder::default()
          .level(log::LevelFilter::Info)
          .max_file_size(5_000_000)
          .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepOne)
          .build(),
      )?;
      Ok(())
    })
    .on_window_event(|window, event| {
      // An NDI output's hidden window closes only when its output stops.
      if let WindowEvent::CloseRequested { api, .. } = event {
        if ndi::NdiSource::ALL.iter().any(|source| source.renderer_label() == window.label()) {
          api.prevent_close();
          return;
        }
      }
      // Never let an FFmpeg stream outlive the app: stop it when the main
      // window closes.
      if window.label() == "main" && matches!(event, WindowEvent::Destroyed) {
        // The projection windows and the stage display belong to the control
        // center: close them with it. Each one silences its own players on
        // close-requested.
        for label in ["live-output", "slides-output", "stage-display"] {
          if let Some(projection) = window.app_handle().get_webview_window(label) {
            let _ = projection.close();
          }
        }
        let bridge = window.state::<stream::StreamBridge>().inner().clone();
        tauri::async_runtime::spawn_blocking(move || {
          bridge.stop_blocking();
          bridge.stop_audio_meter();
        });
      }
      if matches!(event, WindowEvent::Destroyed) {
        let bridge = window.state::<ndi::NdiBridge>().inner().clone();
        let label = window.label().to_string();
        tauri::async_runtime::spawn_blocking(move || bridge.stop_window(&label));
      }
    })
    .invoke_handler(tauri::generate_handler![
      frontend_log,
      media_storage_stats,
      media_storage_capacity,
      easyworship::import_easyworship_songs,
      desktop_update::desktop_stage_update,
      desktop_update::desktop_cancel_update,
      desktop_update::desktop_install_update,
      ndi::ndi_start,
      ndi::ndi_update_scene,
      ndi::ndi_stop,
      ndi::ndi_status,
      ndi::ndi_open_capture_settings,
      ndi::ndi_tiers,
      ndi::ndi_scene_snapshot,
      ndi::ndi_playback,
      ndi::ndi_audio,
      ndi::ndi_audio_error,
      ndi::ndi_embed_live,
      stream::stream_start,
      stream::stream_stop,
      stream::stream_status,
      stream::stream_mixer_state,
      stream::stream_mixer_set,
      stream::stream_mixer_delay,
      stream::stream_mixer_levels,
      stream::stream_audio_devices,
      stream::stream_live_window_visible,
      reveal_in_file_manager,
      stream::stream_feed,
      stream::stream_audio_meter_start,
      stream::stream_audio_meter_stop,
      stream::stream_plan,
      stream::stream_check_ingest
    ])
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|handle, event| {
      if matches!(event, tauri::RunEvent::Exit) {
        // Stop render helpers synchronously before the runtime shuts down.
        handle.state::<ndi::NdiBridge>().stop_window("main");
      }
    });
}
