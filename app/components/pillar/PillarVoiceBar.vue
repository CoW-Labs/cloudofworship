<template>
  <div class="pillar-voice" :class="{ 'is-writing': !listening }">
    <div ref="body" class="pillar-voice-body" :style="{ clipPath: shape ? `path('${shape}')` : undefined }">
      <div class="pillar-voice-ground" aria-hidden="true">
        <span v-for="index in 4" :key="index" class="pillar-voice-drift" :class="`pillar-voice-drift-${index}`">
          <span :ref="(el) => (blobs[index - 1] = el as HTMLElement)" class="pillar-voice-blob" />
        </span>
        <span class="pillar-voice-sheen" />
      </div>
      <svg v-if="shape" class="pillar-voice-edge" :viewBox="`0 0 ${size.width} ${size.height}`" aria-hidden="true">
        <path :d="shape" />
      </svg>
      <button
        type="button"
        class="pillar-voice-stop"
        :disabled="!listening"
        aria-label="Stop speaking"
        title="Stop"
        @click="emit('stop')"
      >
        <span class="pillar-voice-stop-face">
          <UIcon :name="listening ? 'i-ph-stop-fill' : 'i-ph-spinner-gap'" class="size-3.5" :class="{ 'animate-spin': !listening }" aria-hidden="true" />
        </span>
      </button>
      <span class="pillar-voice-label" aria-live="polite">{{ listening ? "Listening" : "Writing it down" }}</span>
      <span v-if="listening" class="pillar-voice-time" aria-hidden="true">{{ elapsedLabel }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
// Pillar's listening state: the composer's lower bar turns into a squircle of
// moving light, all of it inside the bar. While it's quiet the four soft colour
// fields are almost still, only breathing a few percent. When a voice comes in, each
// field takes its own slice of it (low, low-mid, high-mid, high): it brightens,
// swells and wanders further and faster the louder that slice is, so the light
// moves around with the way someone speaks.
//
// Performance: the analyser is read every other frame, and only `transform`
// and `opacity` are written, on four elements. Nothing is blurred.
import { usePreferredReducedMotion, useResizeObserver } from "@vueuse/core"
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue"
import { squirclePath } from "~/utils/squircle"

const props = defineProps<{ analyser: AnalyserNode | null; listening: boolean }>()
const emit = defineEmits<{ stop: [] }>()

/** The bar's corner: half its height, as a superellipse. The send button beside it uses the same curve. */
const CORNER = 20
const SQUIRCLE = 4

const body = ref<HTMLElement | null>(null)
const blobs: (HTMLElement | null)[] = []
const size = reactive({ width: 0, height: 0 })
const shape = computed(() => (size.width && size.height ? squirclePath(size.width, size.height, CORNER, SQUIRCLE, 12) : ""))
useResizeObserver(body, ([entry]) => {
  if (!entry) return
  size.width = Math.round(entry.contentRect.width)
  size.height = Math.round(entry.contentRect.height)
})

const reducedMotion = usePreferredReducedMotion()

// Speech bins on a 512-point FFT at 44.1 to 48 kHz (about 90 Hz a bin).
const BANDS: [number, number][] = [
  [1, 4],
  [4, 9],
  [9, 22],
  [22, 54],
]
/** Below this (after the lift) the mic is hearing a room, not a voice. */
const NOISE_FLOOR = 0.22
const levels = [0, 0, 0, 0]
// Where each field is on its own wandering loop. Voice speeds the loop up.
const phases = [0, 1.7, 3.4, 5.1]
let frame = 0
let tick = 0

const paint = () => {
  const still = reducedMotion.value === "reduce"
  levels.forEach((level, index) => {
    const blob = blobs[index]
    if (!blob) return
    blob.style.opacity = String(0.55 + level * 0.45)
    if (still) return
    // Quiet: all but still. Speaking: the louder, the quicker and wider it moves.
    phases[index] = phases[index]! + level * 0.05
    const phase = phases[index]!
    const reach = 0.04 + level
    const x = Math.sin(phase * 1.3 + index) * 42 * reach
    const y = Math.cos(phase * 0.9 + index * 2) * 10 * reach
    const scale = 0.85 + level * 0.6
    blob.style.transform = `translate(${x.toFixed(1)}%, ${y.toFixed(1)}%) scale(${scale.toFixed(3)})`
  })
}

const listen = (node: AnalyserNode) => {
  const bins = new Uint8Array(node.frequencyBinCount)
  const loop = () => {
    frame = requestAnimationFrame(loop)
    // Read the mic every other frame; move the light every frame so it glides.
    if (tick++ % 2) return paint()
    node.getByteFrequencyData(bins)
    BANDS.forEach(([from, to], index) => {
      let sum = 0
      for (let bin = from; bin < to; bin++) sum += bins[bin]!
      // Speech sits low in the meter, so lift it; then gate out room noise and
      // breath, so the light only moves for real words. Quick to rise, slow to fall.
      const lifted = Math.min(1, ((sum / (to - from) / 255) * 1.7) ** 0.8)
      const target = Math.max(0, (lifted - NOISE_FLOOR) / (1 - NOISE_FLOOR)) ** 1.3
      const current = levels[index]!
      levels[index] = current + (target - current) * (target > current ? 0.45 : 0.08)
    })
    paint()
  }
  loop()
}

watch(
  () => props.analyser,
  (node) => {
    cancelAnimationFrame(frame)
    if (node) return listen(node)
    // Writing it down: a calm, even glow while the words come back.
    levels.fill(0.3)
    const idle = () => {
      frame = requestAnimationFrame(idle)
      paint()
    }
    idle()
  },
  { immediate: true, flush: "post" }
)

// How long this go has run, beside the label.
const elapsed = ref(0)
let clock: ReturnType<typeof setInterval> | undefined
watch(
  () => props.listening,
  (on) => {
    clearInterval(clock)
    if (!on) return
    elapsed.value = 0
    const started = Date.now()
    clock = setInterval(() => (elapsed.value = Math.floor((Date.now() - started) / 1000)), 1000)
  },
  { immediate: true }
)
const elapsedLabel = computed(() => `${Math.floor(elapsed.value / 60)}:${String(elapsed.value % 60).padStart(2, "0")}`)

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  clearInterval(clock)
})
</script>

<style scoped>
/* Light: pastel colour on a lavender white, ink text. Dark: glowing colour
   on deep violet, white text. Only these values change between them. */
.pillar-voice {
  --voice-ink: var(--ds-ink);
  --voice-ink-soft: var(--ds-ink-muted);
  --voice-blend: multiply;
  --voice-strength: 0.62;
  --voice-sheen: rgb(255 255 255 / 0.7);
  --voice-floor: rgb(255 255 255 / 0);
  --voice-edge: rgb(76 29 149 / 0.12);
  --voice-chip: rgb(255 255 255 / 0.75);
  --voice-chip-hover: #fff;
  --voice-chip-line: rgb(76 29 149 / 0.14);
  height: 40px;
  user-select: none;
}

:global(.dark) .pillar-voice {
  --voice-ink: rgb(255 255 255 / 0.9);
  --voice-ink-soft: rgb(255 255 255 / 0.6);
  --voice-blend: screen;
  --voice-strength: 1;
  --voice-sheen: rgb(255 255 255 / 0.14);
  --voice-floor: rgb(8 6 20 / 0.35);
  --voice-edge: rgb(255 255 255 / 0.16);
  --voice-chip: rgb(255 255 255 / 0.16);
  --voice-chip-hover: rgb(255 255 255 / 0.26);
  --voice-chip-line: rgb(255 255 255 / 0.14);
}

.pillar-voice-body {
  position: relative;
  display: flex;
  align-items: center;
  height: 100%;
  border-radius: 20px;
  overflow: hidden;
  background: var(--ds-voice-ground);
  isolation: isolate;
}

.pillar-voice-ground {
  position: absolute;
  inset: 0;
  z-index: -1;
  opacity: var(--voice-strength);
}

.pillar-voice-drift {
  position: absolute;
  /* Taller than the bar and centred on it, so only each field's bright
     middle shows. (A percentage margin would follow the width, not this.) */
  top: -120%;
  width: 62%;
  height: 340%;
  mix-blend-mode: var(--voice-blend);
  will-change: transform;
}
.pillar-voice-drift-1 { left: -14%; }
.pillar-voice-drift-2 { left: 14%; }
.pillar-voice-drift-3 { left: 40%; }
.pillar-voice-drift-4 { left: 62%; }

.pillar-voice-blob {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  opacity: 0.55;
  transform: scale(0.85);
  transition: opacity 90ms linear;
  will-change: transform, opacity;
}
.pillar-voice-drift-1 .pillar-voice-blob { background: radial-gradient(closest-side, var(--ds-voice-blue), transparent); }
.pillar-voice-drift-2 .pillar-voice-blob { background: radial-gradient(closest-side, var(--ds-purple-500), transparent); }
.pillar-voice-drift-3 .pillar-voice-blob { background: radial-gradient(closest-side, var(--ds-voice-pink), transparent); }
.pillar-voice-drift-4 .pillar-voice-blob { background: radial-gradient(closest-side, var(--ds-purple-400), transparent); }

/* A glassy top light and a darker floor, so the bar reads as lit from above. */
.pillar-voice-sheen {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(180deg, var(--voice-sheen), rgb(255 255 255 / 0) 46%),
    linear-gradient(0deg, var(--voice-floor), rgb(255 255 255 / 0) 55%);
}

.pillar-voice-edge {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}
.pillar-voice-edge path {
  fill: none;
  stroke: var(--voice-edge);
  stroke-width: 2;
}

.pillar-voice-stop {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 20px;
  color: var(--voice-ink);
}
.pillar-voice-stop:disabled { cursor: default; }
.pillar-voice-stop-face {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--voice-chip);
  box-shadow: inset 0 0 0 1px var(--voice-chip-line);
  transition: background-color 120ms, transform 120ms;
}
.pillar-voice-stop:hover:enabled .pillar-voice-stop-face { background: var(--voice-chip-hover); }
.pillar-voice-stop:active:enabled .pillar-voice-stop-face { transform: scale(0.92); }
/* The bar clips anything outside it, so the focus ring sits inside. */
.pillar-voice-stop:focus-visible { outline: 2px solid var(--voice-ink); outline-offset: -4px; }

.pillar-voice-label {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: var(--voice-ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pillar-voice-time {
  padding-right: 16px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--voice-ink-soft);
}

@media (prefers-reduced-motion: no-preference) {
  /* The words arrive once the bar has opened out of the mic. */
  .pillar-voice-stop,
  .pillar-voice-label,
  .pillar-voice-time { animation: pillar-voice-content 260ms cubic-bezier(.2, .7, .2, 1) 240ms both; }
  /* At rest the light only breathes: a few percent over twenty-odd seconds. */
  .pillar-voice-drift-1 { animation: pillar-voice-drift-a 22s ease-in-out infinite alternate; }
  .pillar-voice-drift-2 { animation: pillar-voice-drift-b 26s ease-in-out infinite alternate; }
  .pillar-voice-drift-3 { animation: pillar-voice-drift-a 30s ease-in-out -9s infinite alternate-reverse; }
  .pillar-voice-drift-4 { animation: pillar-voice-drift-b 24s ease-in-out -14s infinite alternate-reverse; }
  /* Writing it down: the same small drift, a little quicker, as if thinking. */
  .is-writing .pillar-voice-drift { animation-duration: 8s; }
  .is-writing .pillar-voice-label { animation: pillar-voice-breathe 1.6s ease-in-out infinite; }
}

@keyframes pillar-voice-drift-a {
  from { transform: translate(-4%, -2%); }
  to { transform: translate(5%, 2%); }
}
@keyframes pillar-voice-drift-b {
  from { transform: translate(4%, 2%); }
  to { transform: translate(-5%, -2%); }
}
@keyframes pillar-voice-content {
  from { opacity: 0; transform: translateX(-6px); }
}
@keyframes pillar-voice-breathe {
  50% { opacity: 0.55; }
}
</style>
