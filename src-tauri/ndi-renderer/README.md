# Offscreen NDI renderer

**macOS only.** On Windows, NDI draws `/ndi-output` in hidden windows of the
app itself and captures them with Windows Graphics Capture
(`src/ndi/inapp.rs`). Those windows share the app's WebView2 browser process,
so a camera slide opens the camera once for the preview, the projector and
NDI; many USB webcams on Windows serve only one process, which this helper,
a second process, could not share. Their sound comes from the page's own
media elements through Web Audio. While a YouTube or Vimeo slide is live,
Windows records the app's own sound instead (process loopback,
`src/ndi/app_audio.rs`, Windows 10 2004 or newer). Windows builds do not download or bundle Electron.

The desktop app has three independent Rust NDI sessions: Live, Stage, and Slides.
They share one Chromium helper (Electron 41.2.1), started with the first NDI
output and stopped with the last. Each source is its own offscreen window in its
own session inside that helper, so a second or third output costs a renderer
window, not another Chromium. The helper creates **no visible display window**,
renders `/ndi-output` with the
existing Vue projection/stage components, and sends raw frames to Rust over a
bounded binary pipe. Rust owns the NDI runtime, frame buffers, cadence, and sender.
Physical display windows remain independent of these sessions.

## Run locally

1. Run `npm run ndi:prepare` once with internet access. It downloads a pinned
   official Electron archive and verifies its SHA-256 checksum.
2. Run `npm run tauri:dev` (also prepares missing runtime files automatically).
3. Open Live Stream Settings. Enable the required NDI sources and turn on
   **NDI only when I go live** to keep Go Live from opening projection windows.
4. Select slides normally. In OBS, vMix, or NDI Video Monitor, select
   `CoW Live Output`, `CoW Stage Display`, or `CoW Slides Output`.
5. Test uploaded MP4/audio, a motion background, YouTube/Vimeo, play/pause,
   seeking, mute, looping, slide pairs, alerts, stage timer, and slide changes.
   Start at 1080p30 (stage defaults to 1080p15). Check picture/audio sync.

The NDI runtime is still installed separately. No Screen Recording permission
is needed for this path. Camera slides can still require camera permission.
Each source has its own local quality and enabled preference.

## Media and audio

The operator resolves local-media keys using the existing native storage/cache.
The helper serves only the `cow-media` folder over an authenticated loopback HTTP
server with range support. It does not receive account tokens or the whole
schedule. The Stage scene contains only NOW/NEXT visuals, text, and clock state.
YouTube uses the existing embed relay page; embedding/online availability still
apply. Local media, fonts and packaged pages work offline.

An isolated audio collector captures only its own renderer tab, including audio
from cross-origin embedded players. A worklet emits planar Float32 PCM; Rust
submits it through `NDIlib_send_send_audio_v2`. This does not capture system audio
or the microphone. Audio capture failure appears as a warning on that source.
Stage has no audio collector and is muted. The audio capture suppresses local
speaker echo; if capture fails, that source is muted so it never plays on top of
the live window.

## Performance and current limits

- Raw BGRA uses a GPU-to-CPU readback and a pipe; this is **not** a zero-copy GPU
  implementation. It avoids screenshot/JPEG/base64 encoding and avoids an extra
  Rust frame copy by moving owned buffers into a latest-frame mailbox.
- Backpressure retains one pending image and a small bounded audio queue.
  With no NDI receivers, Chromium frame output drops to 1 fps; playback state
  continues to advance. Connected streams run at the selected cadence.
- 1080p60 needs 6 CPU threads, 4K30 needs 8 and 4K60 needs 12. Below that the
  tier is greyed out, and `ndi_start` falls back to the source default.
- Three independent sources can decode the same video separately. Frame sharing
  and native GPU texture transport are further optimizations, not claims made
  by this implementation. Fan noise and 4K60 throughput are not guaranteed.
- Chromium can differ from the system WebView in font rasterization, codecs,
  camera IDs, and CSS rendering. Compare representative slides on your hardware.
- Rust compilation, transport/unit tests, and Vue compilation can be checked in
  the restricted workspace. End-to-end Chromium/NDI playback, tab-audio capture,
  and YouTube need local testing; they have not been verified here.
- Windows runtime playback and signed release packaging need testing. Nested
  Chromium helpers/frameworks must be signed/notarized in release distribution.
  The packaged runtime and duplicate frontend assets increase installer size.

## Packaging

The existing Tauri before-build hook generates the app and runs
`prepare-ndi-renderer.mjs --frontend`. Generated runtime/frontend files are
ignored by git and bundled as `ndi-renderer/` resources. Normal web builds do
not download or depend on Electron. The helper uses Node built-ins only; there
are no new npm or Cargo dependencies.
