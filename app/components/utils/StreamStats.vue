<template>
  <div class="w-64 text-sm">
    <div class="flex items-center justify-between gap-3">
      <span
        v-if="!hideStatus"
        class="flex items-center gap-2 font-semibold text-gray-900 dark:text-white"
      >
        <span class="h-2 w-2 rounded-full" :class="health.dot" />
        {{ health.label }}
      </span>
      <span v-else class="text-xs font-medium text-gray-500 dark:text-[#9aa3b2]">Stream health</span>
      <span
        v-if="stats"
        class="flex items-center gap-1 tabular-nums text-xs text-gray-500 dark:text-[#9aa3b2]"
      >
        <Icon name="i-ph-clock" class="w-3.5 h-3.5" />
        {{ formatUptime(stats.uptimeSecs) }}
      </span>
    </div>
    <p
      v-if="health.hint"
      class="mt-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200"
    >
      {{ health.hint }}
    </p>

    <div
      v-if="stats"
      class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-gray-50 p-3 text-xs dark:bg-[#0d1420]"
    >
      <div>
        <span class="text-gray-500 dark:text-[#9aa3b2]">Frame rate</span>
        <p class="font-medium tabular-nums" :class="{ 'text-amber-600 dark:text-amber-400': !fpsOk }">
          {{ Math.round(stats.fps) }} / {{ stats.targetFps }} fps
        </p>
      </div>
      <div title="Drops on still slides. That's normal: only changes cost data.">
        <span class="text-gray-500 dark:text-[#9aa3b2]">Sending</span>
        <p class="font-medium tabular-nums">{{ formatKbps(stats.bitrateKbps) }}</p>
      </div>
      <div v-for="item in counters" :key="item.label" :title="item.tip">
        <span class="text-gray-500 dark:text-[#9aa3b2]">{{ item.label }}</span>
        <p class="font-medium tabular-nums" :class="{ 'text-amber-600 dark:text-amber-400': item.bad }">
          {{ item.value }}
        </p>
      </div>
      <div class="col-span-2">
        <span class="text-gray-500 dark:text-[#9aa3b2]">Audio</span>
        <p v-if="stats.audioDb === null || stats.audioDb <= SILENT_DB" class="font-medium">No sound</p>
        <div v-else class="mt-1 flex items-center gap-2">
          <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200 dark:bg-white/10">
            <span
              class="block h-full rounded-full transition-[width] duration-300"
              :class="stats.audioDb > -6 ? 'bg-red-500' : 'bg-green-500'"
              :style="{ width: `${audioPercent}%` }"
            />
          </span>
          <span class="font-medium tabular-nums">{{ Math.round(stats.audioDb) }} dB</span>
        </div>
      </div>
    </div>
    <CowSkeleton v-else variant="block" class="mt-3" />
  </div>
</template>

<script setup lang="ts">
// Live numbers for the running stream (emitted once a second by the
// desktop app's stats reporter). Encoder output drops well below the target on still
// slides, which is normal: the encoder only spends data on what changes, so
// health is judged by frame rate, delayed frames and reconnects instead.
defineProps<{ hideStatus?: boolean }>()
const { stats, status } = useStreamOutput()

// Quieter than this reads as silence.
const SILENT_DB = -60
// Ignore the first seconds while the encoder and connection settle.
const SETTLE_SECS = 5
const MIN_HEALTHY_FPS_RATIO = 0.9
const MAX_HEALTHY_DELAYED_PERCENT = 2

const health = computed(() => {
  if (status.value.phase === "reconnecting") {
    return {
      label: "Reconnecting",
      dot: "bg-amber-500 animate-pulse",
      hint: "The stream connection dropped. Retrying automatically.",
    }
  }
  const current = stats.value
  if (current && current.uptimeSecs > SETTLE_SECS) {
    if (current.fps < current.targetFps * MIN_HEALTHY_FPS_RATIO || current.delayedPercent > MAX_HEALTHY_DELAYED_PERCENT) {
      return {
        label: "Struggling",
        dot: "bg-amber-500",
        hint: "Frames are arriving late. Viewers may see stutter; close other heavy apps.",
      }
    }
  }
  if (current && current.targetKbps < current.fullKbps) {
    return {
      label: "Live",
      dot: "bg-amber-500",
      hint: "Slow internet, so the picture is softer for now.",
    }
  }
  return { label: "Live", dot: "bg-green-500", hint: "" }
})

const audioPercent = computed(() => {
  const db = stats.value?.audioDb
  if (db === null || db === undefined) return 0
  return Math.round(Math.min(1, Math.max(0, (db - SILENT_DB) / -SILENT_DB)) * 100)
})

const formatKbps = (kbps: number) =>
  kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`

const fpsOk = computed(() => {
  const current = stats.value
  return !current || current.uptimeSecs <= SETTLE_SECS || current.fps >= current.targetFps * MIN_HEALTHY_FPS_RATIO
})

const counters = computed(() => {
  const current = stats.value
  if (!current) return []
  return [
    { label: "Late frames", value: `${current.delayedPercent.toFixed(1)}%`, bad: current.delayedPercent > MAX_HEALTHY_DELAYED_PERCENT, tip: `${current.framesDelayed} frames arrived late` },
    { label: "Dropped", value: current.encoderDrops, bad: current.encoderDrops > 0, tip: "Frames the encoder skipped" },
    { label: "Upload stalls", value: current.uploadStalls, bad: current.uploadStalls > 0, tip: "Times the upload couldn't keep up" },
    { label: "Reconnects", value: current.reconnects, bad: current.reconnects > 0, tip: "Times the connection dropped and came back" },
  ]
})

const formatUptime = (total: number) => {
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = (value: number) => String(value).padStart(2, "0")
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`
}
</script>
