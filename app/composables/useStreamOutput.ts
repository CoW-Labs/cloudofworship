import { useAudioMixer } from "~/composables/useAudioMixer"
import type { PostHog } from "posthog-js"
import type { FeatureFlagKey } from "~/composables/useFeatureFlags"

// Frontend control for the desktop (Tauri) streaming feature (YouTube,
// Facebook or any RTMP server). Talks to
// the Rust `stream` module's stream_start/stream_stop/stream_status commands and
// listens on the `stream://status` event. Mirrors useNdiBroadcast's shape:
// module-shared reactive state (so the panel and any indicator stay in sync),
// desktop-only, dynamic Tauri imports so it's a no-op in the plain web build.
//
// The "live-window" source captures the live output window's real content.
// On macOS and Windows Rust captures it natively by window ID (no picker). Where that isn't
// available yet, the page captures it instead (getDisplayMedia — the OS window
// picker), records it with the chosen audio input (MediaRecorder) and streams
// the recording to Rust. Either way FFmpeg encodes and pushes it to the platform,
// and the capture follows the window, not a spot on the screen.

export type StreamPhase = "idle" | "live" | "reconnecting" | "error"
export type StreamSource = "live-window" | "screen" | "test"

export interface StreamStatus {
  phase: StreamPhase
  error: string | null
}

export interface AudioDevice {
  index: string
  name: string
}

// Live numbers emitted once a second while streaming (see stats.rs).
export interface StreamStats {
  uptimeSecs: number
  bitrateKbps: number
  targetKbps: number
  // What it would send on a fast enough upload; above targetKbps while the
  // picture is turned down for a slow one.
  fullKbps: number
  fps: number
  targetFps: number
  encoderDrops: number
  uploadStalls: number
  // Times about six seconds never reached viewers.
  uploadDrops: number
  framesDelayed: number
  delayedPercent: number
  windowFps: number
  reconnects: number
  // Loudness in dB (0 = loudest); null when no audio is arriving.
  audioDb: number | null
}

// One quality the operator can pick. `available` is false when this computer
// can't produce it yet, with `reason` saying why in plain words.
export interface StreamTier {
  id: string
  codec: "h264" | "hevc"
  height: number
  fps: number
  videoKbps: number
  available: boolean
  reason: string | null
}

// What the broadcast will be, shown in the pre-flight check.
export interface StreamPlan {
  quality: string
  height: number
  // 30 on a 60 fps tier when this computer can't keep up with 60.
  fps: number
  pickedFps: number
  videoKbps: number
  audioKbps: number
  encoder: string
  hardwareEncoder: boolean
  tiers: StreamTier[]
  // The live window's height in pixels, or null while it isn't open.
  sourceHeight: number | null
}

export const DEFAULT_STREAM_QUALITY = "720p30"

// Where the stream goes. YouTube and Facebook fill in their own server; Custom
// takes any RTMP or RTMPS server (Vimeo, Restream, Boxcast, Twitch, ...).
export type StreamDestination = "youtube" | "facebook" | "custom"

interface DestinationInfo {
  id: StreamDestination
  label: string
  // The platform's name in copy ("your connection to YouTube").
  platform: string
  // null: the backend's default (YouTube). Custom uses the operator's server.
  server: string | null
  keyPlaceholder: string
  keyHelp: string
  keyHelpUrl: string | null
}

export const STREAM_DESTINATIONS: DestinationInfo[] = [
  {
    id: "youtube",
    label: "YouTube",
    platform: "YouTube",
    server: null,
    keyPlaceholder: "xxxx-xxxx-xxxx-xxxx",
    keyHelp: "Find it in YouTube Studio under Go Live, then Stream settings.",
    keyHelpUrl: "https://cloudofworship.com/blog/what-is-a-youtube-stream-key-and-how-to-find-it",
  },
  {
    id: "facebook",
    label: "Facebook",
    platform: "Facebook",
    // Meta's ingest. It only takes RTMPS.
    server: "rtmps://live-api-s.facebook.com:443/rtmp/",
    keyPlaceholder: "FB-xxxxxxxxxxxx-x-xxxxxxxx",
    keyHelp: "Find it in Facebook's Live Producer: pick Streaming software, then copy the stream key.",
    keyHelpUrl: null,
  },
  {
    id: "custom",
    label: "Other (RTMP)",
    platform: "your server",
    server: null,
    keyPlaceholder: "Your stream key",
    keyHelp: "Copy the server URL and stream key from your streaming platform's settings.",
    keyHelpUrl: null,
  },
]

const destinationInfo = (id: StreamDestination) =>
  STREAM_DESTINATIONS.find((destination) => destination.id === id) ?? STREAM_DESTINATIONS[0]!

// Same rule the backend checks: an rtmp:// or rtmps:// URL with an address.
export const isValidStreamServer = (url: string) =>
  /^rtmps?:\/\/[^\s/]+/i.test(url.trim())

// "720p 30 fps"; 2160 reads as 4K. The bitrate lives in the pre-flight hint,
// not in the label.
export const tierLabel = (tier: StreamTier) =>
  `${tier.height === 2160 ? "4K" : `${tier.height}p`} ${tier.fps} fps`

// The operator's answer to the pre-flight check.
export type PreflightChoice = "stream" | "window-only" | "cancel"

const idleStatus = (): StreamStatus => ({ phase: "idle", error: null })

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent)

const messageOf = (error: unknown): string =>
  typeof error === "string"
    ? error
    : error instanceof Error
      ? error.message
      : "Streaming failed unexpectedly."

// One shared status listener across all callers (the event is app-wide).
let sharedStatusListener: Promise<void> | null = null

// Resolves the pending pre-flight check when the operator answers it.
let resolvePreflightChoice: ((choice: PreflightChoice) => void) | null = null

// How much faster than the stream the upload should be. Other devices share
// the church's connection, and it's rarely as quick for hours as for seconds.
export const UPLOAD_HEADROOM = 1.25

// The best quality an upload of `mbps` can carry when `plan` is too much for
// it, or null when the plan is fine or there is nothing lower to offer.
export const tierForUpload = (
  tiers: StreamTier[],
  plan: Pick<StreamPlan, "videoKbps" | "audioKbps">,
  mbps: number
): StreamTier | null => {
  const fits = (videoKbps: number) =>
    mbps * 1000 >= (videoKbps + plan.audioKbps) * UPLOAD_HEADROOM
  if (fits(plan.videoKbps)) return null
  const lower = tiers
    .filter((tier) => tier.videoKbps < plan.videoKbps)
    .sort((a, b) => b.videoKbps - a.videoKbps)
  return lower.find((tier) => fits(tier.videoKbps)) ?? lower.at(-1) ?? null
}

// The upload test posts throwaway bytes to Cloudflare's public speed-test
// endpoint (the one speed.cloudflare.com uses); nothing else is sent.
const UPLOAD_TEST_URL = "https://speed.cloudflare.com/__up"
const UPLOAD_TEST_DURATION_MS = 3000
const UPLOAD_TEST_MAX_CHUNK = 16 * 1024 * 1024

// The operator's stream setup survives restarts. It stays on this device only
// (the settings panel says so) — never synced to the account.
const SETTINGS_KEY = "cow-stream-settings"
const LEGACY_SETTINGS_KEY = "cow-youtube-stream-settings"
interface SavedSettings {
  streamKey?: string
  streamKeys?: Record<string, string>
  destination?: StreamDestination
  customServer?: string
  streamOnGoLive?: boolean
  audioDevice?: string | null
  source?: StreamSource
  checkBeforeStreaming?: boolean
  quality?: string
  recordLocally?: boolean
}
// A custom path can select a different account on the same host.
// Keep the complete URL (including case-sensitive path and query) as the scope.
export const streamKeyScope = (destination: StreamDestination, server: string) =>
  destination === "custom" ? `custom:${server.trim()}` : destination

export const savedStreamKeys = (saved: SavedSettings): Record<string, string> => {
  if (saved.streamKeys && typeof saved.streamKeys === "object") {
    return Object.fromEntries(Object.entries(saved.streamKeys).filter(([, key]) => typeof key === "string"))
  }
  // Only pre-destination settings have unambiguous provenance. An old shared
  // key may belong to a different server, so require one fresh entry there.
  return !saved.destination && typeof saved.streamKey === "string" ? { youtube: saved.streamKey } : {}
}

let settingsHydrated = false

export const readSavedStreamSettings = (): SavedSettings => {
  try {
    const current = localStorage.getItem(SETTINGS_KEY)
    const legacy = current === null ? localStorage.getItem(LEGACY_SETTINGS_KEY) : null
    const saved = JSON.parse(current ?? legacy ?? "{}") as SavedSettings
    if (legacy !== null) {
      try { localStorage.setItem(SETTINGS_KEY, legacy) } catch {}
    }
    return saved
  } catch {
    return {}
  }
}

// "First available" undersold it: the backend skips a virtual NDI audio
// device when picking this, so it's not always literally the first one.
const AUDIO_DEFAULT_LABEL = "Default"
const AUDIO_NONE_LABEL = "No audio"

// The running in-page capture (one per app), kept outside reactive state.
interface Capture {
  recorder: MediaRecorder
  tracks: MediaStreamTrack[]
}
let capture: Capture | null = null
// What the operator has been told about the upload during this stream.
let uploadNotices = { quality: DEFAULT_STREAM_QUALITY, lowered: false, behind: false }
let captureGeneration = 0

const stopCapture = () => {
  const current = capture
  capture = null
  if (!current) return
  try {
    if (current.recorder.state !== "inactive") current.recorder.stop()
  } catch (error) {
    console.warn("Could not stop the window recorder:", error)
  } finally {
    current.tracks.forEach((track) => track.stop())
  }
}

// WebKit records fragmented MP4 (hardware H.264); Chromium-based webviews
// (Windows) record WebM. FFmpeg autodetects either.
const RECORDING_TYPES = [
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp8,opus",
  "video/webm",
]

const pickRecordingType = () =>
  RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type))

// getDisplayMedia must come from a click; when Go Live's window opening has
// used up that click, the caller offers a button instead (see needsPicker).
const isGestureError = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === "InvalidAccessError" || /gesture/i.test(error.message))

export const useStreamOutput = () => {
  const { isTauri } = useTauri()
  const isDesktop = isTauri && import.meta.client
  // Events fire after awaits, where Nuxt's context is gone, so each capture
  // runs inside the app's context.
  const nuxtApp = useNuxtApp()
  const track = (event: string, properties?: Record<string, unknown>) =>
    nuxtApp.runWithContext(() => usePosthogCapture(event, properties))
  // A PostHog flag read at go-live. False when PostHog isn't running.
  const checkFeatureFlag = (key: FeatureFlagKey): boolean =>
    (nuxtApp.$posthog as PostHog | undefined)?.isFeatureEnabled(key) === true

  const status = useState<StreamStatus>("stream-status", idleStatus)
  const isInvoking = useState<boolean>("stream-pending", () => false)
  const streamKeys = useState<Record<string, string>>("stream-keys", () => ({}))
  const destination = useState<StreamDestination>("stream-destination", () => "youtube")
  // The operator's own server, used when the destination is Custom.
  const customServer = useState<string>("stream-custom-server", () => "")
  const keyScope = computed(() => streamKeyScope(destination.value, customServer.value))
  const streamKey = computed({
    get: () => streamKeys.value[keyScope.value] ?? "",
    set: (key: string) => {
      const next = { ...streamKeys.value }
      if (key.trim()) next[keyScope.value] = key
      else delete next[keyScope.value]
      streamKeys.value = next
    },
  })
  const source = useState<StreamSource>("stream-source", () => "live-window")
  // When true, going live (opening the projection window) also starts the
  // stream automatically — one action, no separate trip to the panel.
  const streamOnGoLive = useState<boolean>("stream-on-go-live", () => false)
  const audioDevices = useState<AudioDevice[]>("stream-audio-devices", () => [])
  // The chosen audio input's index; "" means "no audio", null means "default".
  const audioDevice = useState<string | null>("stream-audio-device", () => null)
  // True when starting failed only because the window picker needs a fresh
  // click; the UI then shows a "choose the live window" button.
  const needsPicker = useState<boolean>("stream-needs-picker", () => false)
  const stats = useState<StreamStats | null>("stream-stats", () => null)
  // The pre-flight meter's latest reading (dB), null when nothing's arriving.
  const meterDb = useState<number | null>("stream-meter-db", () => null)
  // Show the pre-flight check before each stream.
  const checkBeforeStreaming = useState<boolean>("stream-check-first", () => true)
  // Keep a copy of the broadcast on this computer (Movies/Cloud of Worship).
  const recordLocally = useState<boolean>("stream-record-locally", () => false)
  // True while the running session is also saving a copy on this computer.
  const isRecording = useState<boolean>("stream-recording-active", () => false)
  // True when the session only records: the live window is captured and saved,
  // and nothing is sent online.
  const isRecordOnly = useState<boolean>("stream-record-only", () => false)
  const preflightOpen = useState<boolean>("stream-preflight-open", () => false)
  // The chosen quality tier, an id the backend knows (e.g. "1080p60").
  const quality = useState<string>("stream-quality", () => DEFAULT_STREAM_QUALITY)
  // A lower tier for the next stream only, because the upload test found the
  // chosen one too much. The saved choice stays for a day with better internet.
  const uploadQuality = useState<string | null>("stream-upload-quality", () => null)
  const streamQuality = computed(() => uploadQuality.value ?? quality.value)
  // The tiers this computer offers, and the live window's height, from the
  // backend's plan. Empty until the plan has been read once.
  const tiers = useState<StreamTier[]>("stream-tiers", () => [])
  const sourceHeight = useState<number | null>("stream-source-height", () => null)

  if (isDesktop && !settingsHydrated) {
    settingsHydrated = true
    const saved = readSavedStreamSettings()
    streamKeys.value = savedStreamKeys(saved)
    if (STREAM_DESTINATIONS.some((d) => d.id === saved.destination)) {
      destination.value = saved.destination!
    }
    if (typeof saved.customServer === "string") customServer.value = saved.customServer
    if (typeof saved.streamOnGoLive === "boolean") streamOnGoLive.value = saved.streamOnGoLive
    if (saved.audioDevice !== undefined) audioDevice.value = saved.audioDevice
    if (saved.source === "live-window" || saved.source === "test") source.value = saved.source
    if (typeof saved.checkBeforeStreaming === "boolean") {
      checkBeforeStreaming.value = saved.checkBeforeStreaming
    }
    if (typeof saved.quality === "string") quality.value = saved.quality
    if (typeof saved.recordLocally === "boolean") recordLocally.value = saved.recordLocally
    watch([streamKeys, destination, customServer, streamOnGoLive, audioDevice, source, checkBeforeStreaming, quality, recordLocally], () => {
      try {
        localStorage.setItem(
          SETTINGS_KEY,
          JSON.stringify({
            streamKeys: streamKeys.value,
            destination: destination.value,
            customServer: customServer.value,
            streamOnGoLive: streamOnGoLive.value,
            audioDevice: audioDevice.value,
            source: source.value,
            checkBeforeStreaming: checkBeforeStreaming.value,
            quality: quality.value,
            recordLocally: recordLocally.value,
          } satisfies SavedSettings)
        )
      } catch {
        // Storage can be unavailable; the settings then last for this session.
      }
    })
  }

  const destinationDetails = computed(() => destinationInfo(destination.value))
  // The platform's name for copy: "YouTube", "Facebook" or "your server".
  const platformName = computed(() => destinationDetails.value.platform)
  // The server sent to the backend; null means YouTube's.
  const serverUrl = computed(() =>
    destination.value === "custom" ? customServer.value.trim() : destinationDetails.value.server
  )
  const serverIsValid = computed(
    () => destination.value !== "custom" || isValidStreamServer(customServer.value)
  )
  // Ready to stream: a key, and for Custom a server that looks right.
  const hasStreamKey = computed(() => !!streamKey.value.trim() && serverIsValid.value)

  // HEVC over RTMP is a YouTube extension; Facebook and most other servers
  // refuse it, so its tiers are YouTube only.
  const tierFitsDestination = (tier: StreamTier) =>
    tier.codec !== "hevc" || destination.value === "youtube"
  const tierUsable = (tier: StreamTier) => tier.available && tierFitsDestination(tier)
  // The best tier this destination takes, for when the saved one doesn't fit.
  const fallbackTier = () =>
    [...tiers.value].reverse().find((tier) => tier.codec === "h264" && tier.available && tier.height <= 1080)
      ?.id ?? DEFAULT_STREAM_QUALITY

  const setDestination = (id: StreamDestination) => {
    if (id === destination.value) return
    destination.value = id
    const tier = tiers.value.find((candidate) => candidate.id === quality.value)
    if (tier && !tierFitsDestination(tier)) quality.value = fallbackTier()
    track("STREAM_DESTINATION_CHANGED", { destination: id })
  }

  // The audio dropdown shows device *names* but stores the tri-state
  // audioDevice: null = default (first), "" = no audio, else a device index.
  const audioChoices = computed(() => [
    AUDIO_DEFAULT_LABEL,
    ...audioDevices.value.map((device) => device.name),
    AUDIO_NONE_LABEL,
  ])

  const audioChoice = computed(() => {
    if (audioDevice.value === null) return AUDIO_DEFAULT_LABEL
    if (audioDevice.value === "") return AUDIO_NONE_LABEL
    return (
      audioDevices.value.find((device) => device.index === audioDevice.value)?.name ??
      AUDIO_DEFAULT_LABEL
    )
  })

  const setAudioChoice = (label: string) => {
    if (label === AUDIO_NONE_LABEL) audioDevice.value = ""
    else if (label === AUDIO_DEFAULT_LABEL) audioDevice.value = null
    else {
      audioDevice.value =
        audioDevices.value.find((device) => device.name === label)?.index ?? null
    }
  }

  // The device that will actually be used, by name ("default" resolves to the
  // first input), or null for no audio.
  const audioDeviceName = computed(() => {
    if (audioDevice.value === "") return null
    if (audioDevice.value === null) return audioDevices.value[0]?.name ?? null
    return audioDevices.value.find((device) => device.index === audioDevice.value)?.name ?? null
  })

  // The quality dropdown shows labels; a tier this computer can't produce is
  // listed but marked, and picking it is refused.
  const UNAVAILABLE_NOTE = " (not available on this computer)"
  const YOUTUBE_ONLY_NOTE = " (YouTube only)"
  const qualityLabelFor = (tier: StreamTier) =>
    !tier.available
      ? `${tierLabel(tier)}${UNAVAILABLE_NOTE}`
      : tierFitsDestination(tier)
        ? tierLabel(tier)
        : `${tierLabel(tier)}${YOUTUBE_ONLY_NOTE}`

  const qualityChoices = computed(() => tiers.value.map(qualityLabelFor))

  const currentTier = computed(() => tiers.value.find((tier) => tier.id === streamQuality.value))

  const qualityChoice = computed(() => {
    const tier = currentTier.value ?? tiers.value.find((t) => t.id === DEFAULT_STREAM_QUALITY)
    return tier ? qualityLabelFor(tier) : ""
  })

  // True when the chosen tier is taller than the live window, so the stream
  // is an upscale of what the window really shows.
  const qualityIsUpscaled = computed(
    () =>
      !!currentTier.value &&
      sourceHeight.value !== null &&
      currentTier.value.height > sourceHeight.value
  )

  const setQualityChoice = (label: string) => {
    const tier = tiers.value.find((candidate) => qualityLabelFor(candidate) === label)
    if (!tier || !tierUsable(tier) || tier.id === streamQuality.value) return
    uploadQuality.value = null
    quality.value = tier.id
    track("STREAM_QUALITY_CHANGED", {
      quality: tier.id,
      codec: tier.codec,
      height: tier.height,
      fps: tier.fps,
    })
  }

  // Steps the next stream down to what the measured upload can carry. Returns
  // the label of the quality it was, or null when nothing needed to change.
  const fitQualityToUpload = (plan: StreamPlan, mbps: number) => {
    const tier = tierForUpload(tiers.value.filter(tierUsable), plan, mbps)
    const picked = currentTier.value
    if (!tier || !picked || tier.id === picked.id) return null
    uploadQuality.value = tier.id
    track("STREAM_QUALITY_LOWERED", {
      reason: "slow-upload",
      stage: "preflight",
      quality: picked.id,
      fromKbps: plan.videoKbps + plan.audioKbps,
      toKbps: tier.videoKbps + plan.audioKbps,
      uploadMbps: Math.round(mbps * 10) / 10,
    })
    return tierLabel(picked)
  }

  const forgetUploadQuality = () => {
    uploadQuality.value = null
  }

  // Tells the operator, once per stream each, that the picture was turned down
  // for a slow upload, or that even that wasn't enough.
  const onUploadStats = (now: StreamStats, before: StreamStats | null) => {
    const lowered = now.targetKbps < now.fullKbps
    if (lowered && !uploadNotices.lowered) {
      uploadNotices.lowered = true
      useToast().add({
        title: "Slow internet, softer picture",
        description: isRecording.value
          ? "We lowered the stream quality so it keeps up. The recording is softer too."
          : "We lowered the stream quality so it keeps up.",
        icon: "i-ph-wifi-low",
        color: "amber",
        timeout: 12000,
      })
      track("STREAM_QUALITY_LOWERED", {
        reason: "slow-upload",
        stage: "live",
        quality: uploadNotices.quality,
        fromKbps: now.fullKbps,
        toKbps: now.targetKbps,
      })
    }
    if (now.uploadDrops > (before?.uploadDrops ?? 0) && !uploadNotices.behind) {
      uploadNotices.behind = true
      useToast().add({
        title: "Viewers are missing parts of the stream",
        description: "The internet here is too slow right now. Pause other uploads, or switch to another connection.",
        icon: "i-ph-wifi-slash",
        color: "red",
        timeout: 0,
      })
      track("STREAM_UPLOAD_FELL_BEHIND", {
        quality: uploadNotices.quality,
        targetKbps: now.targetKbps,
        uptimeSecs: now.uptimeSecs,
      })
    }
  }

  // Reconnecting still counts as an active session (show Stop, not Go live).
  const isStreaming = computed(
    () => status.value.phase === "live" || status.value.phase === "reconnecting"
  )

  // Raw bytes (a Uint8Array) are sent as a binary IPC body, not JSON.
  const invokeTauri = async <T>(command: string, args?: Record<string, unknown> | Uint8Array) => {
    const { invoke } = await import("@tauri-apps/api/core")
    return invoke<T>(command, args)
  }

  const listAudioDevices = async () => {
    if (!isDesktop) return
    try {
      audioDevices.value = await invokeTauri<AudioDevice[]>("stream_audio_devices")
      // Drop a stale selection that no longer matches a connected device.
      if (
        audioDevice.value &&
        audioDevice.value !== "" &&
        !audioDevices.value.some((d) => d.index === audioDevice.value)
      ) {
        audioDevice.value = null
      }
    } catch (error) {
      console.error("Failed to list audio devices:", error)
    }
  }

  const initialize = async () => {
    if (!isDesktop) return
    try {
      if (!sharedStatusListener) {
        sharedStatusListener = import("@tauri-apps/api/event")
          .then(({ listen }) =>
            Promise.all([
              listen<StreamStatus>("stream://status", (message) => {
                status.value = message.payload
                // The backend ended the session (gave up, or the feed broke):
                // release the window capture and the microphone too.
                if (message.payload.phase === "idle" || message.payload.phase === "error") {
                  stopCapture()
                  stats.value = null
                  isRecording.value = false
                  isRecordOnly.value = false
                }
              }),
              listen<StreamStats>("stream://stats", (message) => {
                const before = stats.value
                stats.value = message.payload
                nuxtApp.runWithContext(() => onUploadStats(message.payload, before))
              }),
              listen<{ db: number }>("stream://audio-level", (message) => {
                meterDb.value = message.payload.db
              }),
              listen<{ path: string; incomplete?: boolean }>("stream://recording", (message) => {
                const saved = message.payload.path
                useToast().add({
                  title: message.payload.incomplete ? "Incomplete recording saved" : "Stream recording saved",
                  description: saved.replace(/^.*\/Movies\//, "Movies/"),
                  icon: "i-ph-record",
                  timeout: 10000,
                  actions: [
                    {
                      label: isMac ? "Show in Finder" : "Show in folder",
                      click: () => {
                        track("STREAM_RECORDING_REVEALED")
                        void invokeTauri("reveal_in_file_manager", { path: saved }).catch((error) =>
                          useToast().add({
                            title: "Couldn't open the folder",
                            description: messageOf(error),
                            icon: "i-bx-error",
                            color: "red",
                          })
                        )
                      },
                    },
                  ],
                })
                track("STREAM_RECORDING_SAVED")
              }),
              listen<string>("stream://recording-error", (message) => {
                isRecording.value = false
                useToast().add({
                  title: "Recording problem",
                  description: message.payload,
                  icon: "i-bx-error",
                  color: "red",
                  timeout: 0,
                })
              }),
            ])
          )
          .then(() => undefined)
          .catch((error) => {
            sharedStatusListener = null
            throw error
          })
      }
      await sharedStatusListener
      status.value = await invokeTauri<StreamStatus>("stream_status")
      await listAudioDevices()
      await getPlan().catch((error) => console.warn("Couldn't read the stream plan:", error))
    } catch (error) {
      console.error("Failed to initialize stream status:", error)
    }
  }

  // The selected input as a browser audio track. The picker lists FFmpeg's
  // device names, which match the browser's device labels, so map by name.
  const openAudio = async (): Promise<MediaStreamTrack | null> => {
    if (audioDevice.value === "") return null
    const constraints: MediaTrackConstraints = {
      // Worship audio is music: keep the browser's voice-call processing off.
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    }
    const wanted = audioDevices.value.find((d) => d.index === audioDevice.value)?.name
    if (wanted) {
      // Labels are only visible after a permission grant, so ask once first.
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true })
      probe.getTracks().forEach((track) => track.stop())
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === "audioinput"
      )
      const match =
        inputs.find((d) => d.label === wanted) ??
        inputs.find((d) => d.label.includes(wanted) || wanted.includes(d.label))
      if (match) constraints.deviceId = { exact: match.deviceId }
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints })
    return stream.getAudioTracks()[0] ?? null
  }

  // Captures the live window in-page and streams the recording to the backend.
  const startLiveWindowCapture = async (generation: number) => {
    const requestedScope = keyScope.value
    const recordingType = typeof MediaRecorder !== "undefined" && pickRecordingType()
    if (!recordingType || !navigator.mediaDevices?.getDisplayMedia) {
      throw new Error("This app version can't record the live window.")
    }

    let video: MediaStream
    try {
      video = await navigator.mediaDevices.getDisplayMedia({
        // A hint only: browsers still let the operator pick a whole screen.
        video: { frameRate: 30, displaySurface: "window" } as MediaTrackConstraints,
        audio: false,
      })
    } catch (error) {
      if (generation !== captureGeneration) return idleStatus()
      if (isGestureError(error)) {
        needsPicker.value = true
        throw new Error("Choose the live output window to start the stream.")
      }
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        throw new Error("Window sharing was cancelled, so the stream didn't start.")
      }
      throw error
    }
    // The operator can close the live window while an OS prompt is open.
    if (generation !== captureGeneration) {
      video.getTracks().forEach((track) => track.stop())
      return idleStatus()
    }
    // A whole-screen share streams everything the operator does (switching
    // desktops, other apps), so insist on the live window itself.
    const surface = (video.getVideoTracks()[0]?.getSettings() as { displaySurface?: string })
      ?.displaySurface
    if (surface === "monitor") {
      video.getTracks().forEach((track) => track.stop())
      needsPicker.value = true
      throw new Error(
        "That shared the whole screen. Choose the “Cloud of Worship - Live Output” window instead."
      )
    }
    needsPicker.value = false

    const tracks = [...video.getVideoTracks()]
    try {
      const audio = await openAudio()
      if (audio) tracks.push(audio)
    } catch (error) {
      tracks.forEach((track) => track.stop())
      throw new Error(`Couldn't open the audio input: ${messageOf(error)}`)
    }

    if (generation !== captureGeneration) {
      tracks.forEach((track) => track.stop())
      return idleStatus()
    }
    if (requestedScope !== keyScope.value || !hasStreamKey.value) {
      tracks.forEach((track) => track.stop())
      throw new Error("Streaming settings changed. Confirm the destination and start again.")
    }
    const started = await invokeTauri<StreamStatus>("stream_start", {
      streamKey: streamKey.value,
      serverUrl: serverUrl.value,
      source: "browser",
      audioDevice: null,
      quality: DEFAULT_STREAM_QUALITY,
    }).catch((error) => {
      tracks.forEach((track) => track.stop())
      throw error
    })

    if (generation !== captureGeneration) {
      tracks.forEach((track) => track.stop())
      return idleStatus()
    }
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(new MediaStream(tracks), {
        mimeType: recordingType,
        videoBitsPerSecond: 8_000_000,
        audioBitsPerSecond: 192_000,
      })
    } catch (error) {
      tracks.forEach((track) => track.stop())
      await invokeTauri("stream_stop")
      throw error
    }
    // Chunks must reach FFmpeg in order, so each send waits for the previous.
    let sending = Promise.resolve()
    // A congested IPC pipe must not retain a service's worth of Blob objects.
    // MediaRecorder chunks depend on earlier chunks, so never skip one.
    let pendingBytes = 0
    recorder.ondataavailable = (event) => {
      if (!event.data.size || capture?.recorder !== recorder) return
      pendingBytes += event.data.size
      if (pendingBytes > 8 * 1024 * 1024) {
        end()
        nuxtApp.runWithContext(() =>
          useToast().add({ title: "Window sharing fell behind. Restart the stream.", color: "red" })
        )
        return
      }
      sending = sending
        .then(async () => {
          if (capture?.recorder !== recorder) return
          const bytes = new Uint8Array(await event.data.arrayBuffer())
          if (capture?.recorder === recorder) await invokeTauri("stream_feed", bytes)
        })
        .catch((error) => {
          console.warn("Stream feed chunk failed:", error)
          if (capture?.recorder === recorder) end()
        })
        .finally(() => { pendingBytes -= event.data.size })
    }
    // The operator clicked "Stop sharing" in the OS: that ends the broadcast.
    video.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (capture?.recorder === recorder) end()
    })

    capture = { recorder, tracks }
    recorder.onerror = () => {
      if (capture?.recorder === recorder) end()
    }
    try {
      recorder.start(250)
    } catch (error) {
      stopCapture()
      await invokeTauri("stream_stop")
      throw error
    }
    return started
  }

  // Native capture by window ID; falls back to the in-page picker capture on
  // systems where the backend doesn't support it yet.
  const mixer = useAudioMixer()
  // "Cloud of Worship 2026-11-25 09-30", in the computer's own time.
  const recordingName = () => {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, "0")
    return `Cloud of Worship ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}-${now.getMilliseconds().toString().padStart(3, "0")}`
  }

  const startNativeWindowCapture = async (generation: number, recordOnly = false) => {
    try {
      const name = recordLocally.value || recordOnly ? recordingName() : null
      const started = await invokeTauri<StreamStatus>("stream_start", {
        streamKey: recordOnly ? "" : streamKey.value,
        serverUrl: serverUrl.value,
        source: "native-window",
        audioDevice: audioDevice.value,
        quality: streamQuality.value,
        mixerSettings: mixer.settingsForStart(),
        recordingName: name,
        // Remote off switch for in-process GPU encoding (Windows). An
        // unreachable flag reads as off, which keeps the GPU encoder.
        gpuEncoder: !checkFeatureFlag("disable-gpu-encoder"),
      })
      if (generation !== captureGeneration) return idleStatus()
      isRecording.value = Boolean(name)
      return started
    } catch (error) {
      if (generation !== captureGeneration) return idleStatus()
      if (recordOnly || !messageOf(error).includes("isn't available on this OS")) throw error
      if (recordLocally.value) {
        throw new Error("Local recording is not available for window sharing on this computer.")
      }
      return startLiveWindowCapture(generation)
    }
  }

  const start = async (options: { recordOnly?: boolean } = {}) => {
    if (!isDesktop || isInvoking.value || isStreaming.value) return status.value
    const generation = ++captureGeneration
    isInvoking.value = true
    const recordOnly = options.recordOnly === true
    // Nothing is uploaded when only recording, so the picked quality stands.
    if (recordOnly) forgetUploadQuality()
    const usedQuality = source.value === "live-window" ? streamQuality.value : DEFAULT_STREAM_QUALITY
    uploadNotices = { quality: usedQuality, lowered: false, behind: false }
    try {
      if (!recordOnly && !hasStreamKey.value) throw new Error("Enter a server and stream key for this destination.")
      stopCapture()
      let started: StreamStatus
      if (recordOnly) {
        started = await startNativeWindowCapture(generation, true)
      } else if (source.value === "live-window") {
        started = await startNativeWindowCapture(generation)
      } else {
        if (recordLocally.value) {
          throw new Error("Local recording is available for the live window, not the test pattern.")
        }
        started = await invokeTauri<StreamStatus>("stream_start", {
          streamKey: streamKey.value,
          serverUrl: serverUrl.value,
          source: source.value,
          audioDevice: audioDevice.value,
          quality: quality.value,
        })
      }
      if (generation !== captureGeneration) return status.value
      status.value = started
      isRecordOnly.value = recordOnly
      track("STREAM_STARTED", {
        recordOnly,
        destination: destination.value,
        source: source.value,
        quality: usedQuality,
        // Only the live window stream runs through the mixer.
        audioDelayMs: recordOnly || source.value === "live-window" ? mixer.settingsForStart().audioDelayMs : 0,
      })
    } catch (error) {
      if (generation !== captureGeneration) return status.value
      stopCapture()
      isRecording.value = false
      isRecordOnly.value = false
      status.value = { phase: "error", error: messageOf(error) }
      track("STREAM_FAILED", {
        source: source.value,
        destination: destination.value,
        quality: usedQuality,
        error: messageOf(error).slice(0, 120),
      })
    } finally {
      if (generation === captureGeneration) {
        isInvoking.value = false
        forgetUploadQuality()
      }
    }
    return status.value
  }

  const stop = async () => {
    if (!isDesktop) return status.value
    ++captureGeneration
    isInvoking.value = true
    needsPicker.value = false
    stopCapture()
    try {
      status.value = await invokeTauri<StreamStatus>("stream_stop")
    } catch (error) {
      status.value = { phase: "error", error: messageOf(error) }
    } finally {
      isInvoking.value = false
      isRecording.value = false
      isRecordOnly.value = false
    }
    return status.value
  }

  // Asks the operator to confirm the pre-flight check; resolves with their
  // choice. The check itself lives in StreamPreflightModal.
  const requestPreflight = () => {
    resolvePreflightChoice?.("cancel")
    preflightOpen.value = true
    return new Promise<PreflightChoice>((resolve) => {
      resolvePreflightChoice = resolve
    })
  }

  const answerPreflight = (choice: PreflightChoice) => {
    preflightOpen.value = false
    if (choice !== "stream") forgetUploadQuality()
    const resolve = resolvePreflightChoice
    resolvePreflightChoice = null
    resolve?.(choice)
  }

  // Reads what the broadcast would be at the chosen quality, and keeps the
  // tiers and the live window's size for the pickers. `checkSpeed` also measures
  // whether this computer can keep up with 60 fps (a second or so, once).
  const getPlan = async (checkSpeed = false) => {
    const plan = await invokeTauri<StreamPlan>("stream_plan", {
      quality: streamQuality.value,
      checkSpeed,
    })
    tiers.value = plan.tiers
    sourceHeight.value = plan.sourceHeight
    // A saved tier this computer can't produce falls back to the default.
    const saved = plan.tiers.find((tier) => tier.id === quality.value)
    if (saved && !saved.available) quality.value = DEFAULT_STREAM_QUALITY
    else if (saved && !tierFitsDestination(saved)) quality.value = fallbackTier()
    return plan
  }

  // Milliseconds to open a connection to the chosen platform's ingest server.
  const checkServer = () =>
    invokeTauri<number>("stream_check_ingest", { serverUrl: serverUrl.value })

  // Upload speed in Mbps: posts growing chunks for ~3 seconds and divides
  // what was sent by the time it took. The first (small) post only warms up
  // the connection, so it isn't counted.
  const measureUploadMbps = async () => {
    let size = 256 * 1024
    let bytes = 0
    let elapsed = 0
    let warmedUp = false
    while (elapsed < UPLOAD_TEST_DURATION_MS) {
      const body = new Uint8Array(size)
      const started = performance.now()
      const response = await fetch(UPLOAD_TEST_URL, {
        method: "POST",
        body,
        signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) throw new Error(`The speed test failed (${response.status}).`)
      const took = performance.now() - started
      if (warmedUp) {
        bytes += size
        elapsed += took
      }
      warmedUp = true
      if (took < 1000 && size < UPLOAD_TEST_MAX_CHUNK) size *= 2
    }
    return (bytes * 8) / (elapsed / 1000) / 1_000_000
  }

  // Starts the live level meter on the chosen audio input. Returns false when
  // "no audio" is selected.
  const startAudioMeter = async () => {
    meterDb.value = null
    if (!isDesktop) return false
    return invokeTauri<boolean>("stream_audio_meter_start", { audioDevice: audioDevice.value })
  }

  const stopAudioMeter = async () => {
    meterDb.value = null
    if (!isDesktop) return
    await invokeTauri("stream_audio_meter_stop").catch(() => undefined)
  }

  // Ending the broadcast is one action for the operator: it closes the live
  // window too, and closing the live window stops the stream (app layout).
  // A test-pattern run has no window to close, so it just stops.
  const end = () => {
    if (source.value === "test") return void stop()
    nuxtApp.runWithContext(() => useGlobalEmit(appWideActions.closeLiveWindow))
  }

  return {
    status: readonly(status),
    isInvoking: readonly(isInvoking),
    isStreaming,
    streamKey,
    hasStreamKey,
    destination: readonly(destination),
    setDestination,
    destinationDetails,
    platformName,
    customServer,
    serverIsValid,
    source,
    streamOnGoLive,
    audioDevices,
    audioDevice,
    audioChoices,
    audioChoice,
    setAudioChoice,
    audioDeviceName,
    needsPicker: readonly(needsPicker),
    stats: readonly(stats),
    meterDb: readonly(meterDb),
    checkBeforeStreaming,
    recordLocally,
    isRecording: readonly(isRecording),
    isRecordOnly: readonly(isRecordOnly),
    quality,
    streamQuality,
    fitQualityToUpload,
    forgetUploadQuality,
    qualityChoices,
    qualityChoice,
    setQualityChoice,
    qualityIsUpscaled,
    sourceHeight: readonly(sourceHeight),
    preflightOpen: readonly(preflightOpen),
    requestPreflight,
    answerPreflight,
    getPlan,
    checkServer,
    measureUploadMbps,
    startAudioMeter,
    stopAudioMeter,
    listAudioDevices,
    initialize,
    start,
    stop,
    end,
  }
}
