<template>
  <Transition name="broadcast-bar" :css="!settings.reduceEffects">
    <div
      v-if="showStream || showNdi"
      class="flex shrink-0 items-center gap-4 border-t border-gray-200 bg-white px-4 py-2 text-xs [--bar-bg:#ffffff] dark:border-white/10 dark:bg-[#131a27] dark:[--bar-bg:#131a27]"
    >
      <!-- Only the readouts scroll, and fade at whichever edge has more past it.
           The mixer stays put on the right. -->
      <div class="relative min-w-0 flex-1">
        <div
          ref="scrollStrip"
          class="cow-scroll-strip cow-scroll-strip--bare overflow-x-auto"
        >
          <div class="flex w-max items-center gap-6">
            <div v-if="showStream" class="flex shrink-0 items-center gap-3">
              <!-- Each readout explains itself on hover. The tooltip slot wraps,
                   because CowTooltip's bubble is single-line by default. -->
              <CowTooltip>
                <span class="flex items-center gap-1.5 whitespace-nowrap font-semibold text-gray-900 dark:text-white">
                  <span class="h-2 w-2 shrink-0 rounded-full" :class="streamHealth.dot" />
                  {{ streamHealth.label }}
                  <!-- Fixed box so the readouts after it don't shift each second. -->
                  <span class="inline-block min-w-[4ch] font-normal tabular-nums text-gray-500 dark:text-[#9aa3b2]">{{ elapsed }}</span>
                </span>
                <template #text>
                  <span class="block w-max max-w-64 whitespace-normal leading-snug">
                    {{ explain.status }}
                  </span>
                </template>
              </CowTooltip>
              <CowTooltip v-if="isRecording && !isRecordOnly">
                <span class="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold text-red-600 dark:text-red-400">
                  <span class="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" />
                  REC
                </span>
                <template #text>
                  <span class="block w-max max-w-64 whitespace-normal leading-snug">
                    Keeping a copy on this computer for {{ elapsed }}, for the folks who missed it.
                  </span>
                </template>
              </CowTooltip>
              <CowTooltip v-if="liveWindowHidden">
                <span class="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold text-amber-600 dark:text-amber-400">
                  <Icon name="i-ph-warning" class="h-3.5 w-3.5 shrink-0" />
                  Live window hidden: video frozen
                </span>
                <template #text>
                  <span class="block w-max max-w-64 whitespace-normal leading-snug">
                    The live window wandered off to another desktop and froze. Bring it back to a screen.
                  </span>
                </template>
              </CowTooltip>
              <!-- Only the number boxes have a fixed width, so the words next to
                   them sit snug and nothing moves sideways as values change. -->
              <CowTooltip>
                <span class="whitespace-nowrap text-gray-500 dark:text-[#9aa3b2]">
                  <template v-if="streamStats">
                    <span class="inline-block w-[4ch] text-right tabular-nums">{{ kbpsParts(streamStats.bitrateKbps).value }}</span>{{ kbpsParts(streamStats.bitrateKbps).unit }}
                    <template v-if="!isRecordOnly">
                      <span class="text-gray-400 dark:text-[#6b7280]">/ {{ formatKbps(streamStats.targetKbps) }} target</span>
                    </template>
                  </template>
                  <template v-else>—</template>
                </span>
                <template #text>
                  <span class="block w-max max-w-64 whitespace-normal leading-snug">
                    {{ explain.bitrate }}
                  </span>
                </template>
              </CowTooltip>
              <CowTooltip>
                <span class="whitespace-nowrap text-gray-500 dark:text-[#9aa3b2]">
                  <span class="inline-block w-[2ch] text-right tabular-nums">{{ streamStats ? Math.round(streamStats.fps) : "—" }}</span> fps
                </span>
                <template #text>
                  <span class="block w-max max-w-64 whitespace-normal leading-snug">
                    {{ explain.fps }}
                  </span>
                </template>
              </CowTooltip>
              <CowTooltip>
                <span
                  class="whitespace-nowrap text-gray-500 dark:text-[#9aa3b2]"
                  :class="{ 'text-amber-600 dark:text-amber-400': (streamStats?.delayedPercent ?? 0) > 2 }"
                >
                  <span class="inline-block min-w-[2ch] text-right tabular-nums">{{ streamStats?.framesDelayed ?? 0 }}</span> delayed (<span class="inline-block w-[3ch] text-right tabular-nums">{{ (streamStats?.delayedPercent ?? 0).toFixed(1) }}</span>%)
                </span>
                <template #text>
                  <span class="block w-max max-w-64 whitespace-normal leading-snug">
                    {{ explain.delayed }}
                  </span>
                </template>
              </CowTooltip>
              <CowTooltip>
                <span class="flex w-[5.75rem] items-center gap-1.5 whitespace-nowrap text-gray-500 dark:text-[#9aa3b2]">
                  Audio
                  <span
                    v-if="streamStats?.audioDb === null || streamStats?.audioDb === undefined || streamStats.audioDb <= SILENT_DB"
                    class="text-gray-900 dark:text-white"
                  >
                    No sound
                  </span>
                  <span v-else class="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
                    <span
                      class="block h-full w-full origin-left rounded-full transition-transform duration-300"
                      :class="streamStats.audioDb > -6 ? 'bg-red-500' : 'bg-green-500'"
                      :style="{ transform: `scaleX(${audioPercent / 100})` }"
                    />
                  </span>
                </span>
                <template #text>
                  <span class="block w-max max-w-64 whitespace-normal leading-snug">
                    {{ explain.audio }}
                  </span>
                </template>
              </CowTooltip>
            </div>

            <div v-if="showStream && showNdi" class="h-4 w-px shrink-0 bg-gray-200 dark:bg-white/10" />

            <NdiBroadcastReadout
              v-for="output in activeNdiOutputs"
              :key="output.source"
              :label="output.label"
              :status="output.status.value"
            />
          </div>
        </div>
        <CowScrollFade :start="fadeStart" :end="fadeEnd" color="var(--bar-bg)" />
      </div>

      <template v-if="showMixer">
        <div class="h-4 w-px shrink-0 bg-gray-200 dark:bg-white/10" />
        <CoWPopover
          v-model:open="mixerOpen"
          placement="top"
          :boundary="boundary"
          :max-width="320"
          :max-height="480"
          class="shrink-0"
        >
          <CowButton variant="secondary" size="2xs" class="!px-3 !py-1 text-xs" aria-label="Open the audio mixer">
            <Icon name="i-ph-faders" class="h-3.5 w-3.5" />
            Mixer
          </CowButton>
          <template #panel>
            <div class="p-4">
              <AudioMixerPanel />
            </div>
          </template>
        </CoWPopover>
      </template>
    </div>
  </Transition>
</template>

<script setup lang="ts">
// Compact, always-visible digest of the two broadcast composables' state,
// shown at the bottom of the Control Center so an operator can see stream
// health without opening Settings. Mirrors the health/formatting logic in
// StreamStats.vue and DisplaySettings.vue's NDI card, just laid out
// as a single-line strip instead of a popover/settings panel.
import { useAudioMixer } from "~/composables/useAudioMixer"
import useScrollEdgeFade from "~/composables/useScrollEdgeFade"

const { isTauri } = useTauri()
const { settings } = usePerformanceSettings()
const { isStreaming, isRecording, isRecordOnly, stats: streamStats, status: streamStatus } = useStreamOutput()
// The readouts scroll when the window is narrow; their edges fade like the
// editor toolbars do.
const scrollStrip = ref<HTMLElement | null>(null)
const { start: fadeStart, end: fadeEnd } = useScrollEdgeFade(scrollStrip)
const ndiOutputs = [
  { source: "live", label: "Live", ...useNdiBroadcast() },
  { source: "stage", label: "Stage", ...useNdiBroadcast("stage") },
  { source: "slides", label: "Slides", ...useNdiBroadcast("slides") },
]
const activeNdiOutputs = computed(() => isTauri ? ndiOutputs.filter(({ status }) =>
  ["starting", "broadcasting", "error"].includes(status.value.phase)
) : [])

const showStream = computed(() => isTauri && isStreaming.value)

// A live window on another desktop is not painted by macOS, so the stream and
// the recording freeze. Ask every few seconds while a session runs, and say so.
const liveWindowHidden = ref(false)
const checkLiveWindow = async () => {
  try {
    const { invoke } = await import("@tauri-apps/api/core")
    const visible = await invoke<boolean | null>("stream_live_window_visible")
    liveWindowHidden.value = visible === false
  } catch {
    liveWindowHidden.value = false
  }
}
let liveWindowTimer: ReturnType<typeof setInterval> | undefined
watch(
  showStream,
  (streaming) => {
    clearInterval(liveWindowTimer)
    liveWindowHidden.value = false
    if (!streaming) return
    void checkLiveWindow()
    liveWindowTimer = setInterval(checkLiveWindow, 3000)
  },
  { immediate: true }
)
onBeforeUnmount(() => clearInterval(liveWindowTimer))
// The mixer only exists while a stream runs, and only where the desktop app
// has one (macOS and Windows); `active` comes from the app itself.
const mixerState = useAudioMixer()
const mixerOpen = ref(false)
// The popover opens upward from the bar and is kept inside the window.
const boundary = ref<HTMLElement | null>(null)
onMounted(() => {
  boundary.value = document.body
})
const showMixer = computed(() => showStream.value && mixerState.state.value.active)
watch(
  showStream,
  (streaming) => {
    if (streaming) void mixerState.refresh()
  },
  { immediate: true }
)

const showNdi = computed(
  () => activeNdiOutputs.value.length > 0
)

const SILENT_DB = -60
const SETTLE_SECS = 5
const MIN_HEALTHY_FPS_RATIO = 0.9
const MAX_HEALTHY_DELAYED_PERCENT = 2

const streamHealth = computed(() => {
  if (streamStatus.value.phase === "reconnecting") {
    return { label: "Retrying", dot: "bg-amber-500 animate-pulse" }
  }
  const current = streamStats.value
  if (current && current.uptimeSecs > SETTLE_SECS) {
    if (current.fps < current.targetFps * MIN_HEALTHY_FPS_RATIO || current.delayedPercent > MAX_HEALTHY_DELAYED_PERCENT) {
      return { label: "Struggling", dot: "bg-amber-500" }
    }
  }
  return { label: isRecordOnly.value ? "Recording" : "Live", dot: "bg-green-500" }
})

const audioPercent = computed(() => {
  const db = streamStats.value?.audioDb
  if (db === null || db === undefined) return 0
  return Math.round(Math.min(1, Math.max(0, (db - SILENT_DB) / -SILENT_DB)) * 100)
})

// How long this session has run, as 4:05 or 1:02:09. A recording starts with
// the stream, so the one clock covers both.
const elapsed = computed(() => {
  const secs = Math.max(0, Math.floor(streamStats.value?.uptimeSecs ?? 0))
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const ss = String(secs % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
})

// Tooltip text for each readout, built from the live numbers so it says what
// is happening now rather than what the readout means in general.
const LOUD_DB = -6
const explain = computed(() => {
  const s = streamStats.value
  if (!s) {
    return { status: "Warming up the cameras… well, the window.", bitrate: "Counting the first bytes.", fps: "Frames are on their way.", delayed: "Nothing late yet. Nothing on time yet either.", audio: "Listening for the first note." }
  }
  const fps = Math.round(s.fps)
  const fpsLow = s.fps < s.targetFps * MIN_HEALTHY_FPS_RATIO
  const delayedHigh = s.delayedPercent > MAX_HEALTHY_DELAYED_PERCENT
  const bitrateLow = !isRecordOnly.value && s.bitrateKbps < s.targetKbps * 0.7

  let status: string
  if (streamStatus.value.phase === "reconnecting") status = "The internet blinked. Reconnecting, no need to panic."
  else if (streamHealth.value.label === "Struggling") {
    status = delayedHigh
      ? `${s.delayedPercent.toFixed(1)}% of frames running late. A lower quality will help them keep up.`
      : `Only ${fps} of ${s.targetFps} fps. A lower quality lightens the load.`
  } else if (isRecordOnly.value) status = `Recording for ${elapsed.value}. Just you and this computer, nothing goes online.`
  else status = `On air for ${elapsed.value}, smooth as a well-rehearsed choir.`

  const audio = s.audioDb === null || s.audioDb <= SILENT_DB
    ? "Silence, and not the reverent kind. Check the mixer."
    : s.audioDb > LOUD_DB
      ? `Peaking at ${Math.round(s.audioDb)} dB. Joyful noise, a bit too joyful. Turn it down.`
      : `Peaking at ${Math.round(s.audioDb)} dB. Loud enough to hear, quiet enough to enjoy.`

  return {
    status,
    bitrate: isRecordOnly.value
      ? `Saving ${formatKbps(s.bitrateKbps)} to disk. The hard drive has room.`
      : bitrateLow
        ? `Sending ${formatKbps(s.bitrateKbps)} of ${formatKbps(s.targetKbps)}. The upload is squeezing through a straw.`
        : `Sending ${formatKbps(s.bitrateKbps)}. Right on target.`,
    fps: fpsLow ? `${fps} of ${s.targetFps} fps. Things may look a little jumpy.` : `${fps} of ${s.targetFps} fps. Butter.`,
    delayed: s.framesDelayed === 0
      ? "Every frame on time. Better than most Sunday mornings."
      : delayedHigh
        ? `${s.framesDelayed} frames late (${s.delayedPercent.toFixed(1)}%). This computer has too much on its plate.`
        : `${s.framesDelayed} frames late (${s.delayedPercent.toFixed(1)}%). Fashionably late is fine under 2%.`,
    audio,
  }
})

const formatKbps = (kbps: number) =>
  kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`

// The number and its unit apart, so only the number needs a fixed box.
const kbpsParts = (kbps: number) =>
  kbps >= 1000
    ? { value: (kbps / 1000).toFixed(1), unit: " Mbps" }
    : { value: String(Math.round(kbps)), unit: " kbps" }

</script>

<style scoped>
/* Slides up from the bottom edge. Only transform and opacity move, so the
   browser animates it on the GPU and never re-lays-out the three panels per
   frame. With Reduce effects on, the script turns the classes off; with the
   system's reduced-motion setting, the media query below does. */
.broadcast-bar-enter-active {
  transition:
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 160ms ease-out;
}
.broadcast-bar-leave-active {
  transition:
    transform 160ms ease-in,
    opacity 120ms ease-in;
}
.broadcast-bar-enter-from,
.broadcast-bar-leave-to {
  transform: translateY(100%);
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .broadcast-bar-enter-active,
  .broadcast-bar-leave-active {
    transition: none;
  }
}
</style>
