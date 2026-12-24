<template>
  <div class="cloud-fill" aria-hidden="true">
    <div ref="liquid" class="cloud-fill__liquid">
      <div
        v-for="band in bands"
        :key="band.id"
        class="cloud-fill__band"
        :style="{
          color: band.color,
          transform: `translate3d(0, ${band.y}%, 0)`,
          opacity: lifted && lifted !== band.id ? 0.35 : 1,
        }"
      >
        <svg viewBox="0 0 800 14" preserveAspectRatio="none">
          <path :d="WAVE" fill="currentColor" />
        </svg>
        <span />
      </div>
    </div>
    <!-- The card's own colour with a cloud cut out of it. Covering the liquid
         costs nothing per frame, where a clip or mask would redraw it. -->
    <svg class="cloud-fill__cover" viewBox="0 0 404 230">
      <path fill-rule="evenodd" :d="`M-4 -4H408V234H-4Z${CLOUD_PATH}`" fill="currentColor" />
    </svg>
  </div>
</template>

<script setup lang="ts">
/**
 * The big cloud, filled with the church's storage in three layers.
 *
 * Every moving part is its own layer moved by transform and opacity, so the
 * browser never lays out or repaints while it moves, and nothing runs once it
 * has settled.
 */
const props = defineProps<{
  byType: Record<CloudKind, number>
  limit: number
  /** The kind being pointed at: its layer lifts and the others fade back. */
  lifted?: CloudKind | null
  /** False holds the cloud empty, so it can fill as the modal opens. */
  filled: boolean
}>()

const WAVE =
  "M0 7Q25 -2 50 7T100 7T150 7T200 7T250 7T300 7T350 7T400 7T450 7T500 7T550 7T600 7T650 7T700 7T750 7T800 7V14H0Z"

// Where a layer's top edge sits, in the drawing's own 230 units.
const EMPTY = 238
const FLOOR = 226
const HEIGHT = 214
const BAND_HEIGHT = 1.5 * 230

const bands = computed(() => {
  let below = 0
  const rows = CLOUD_KINDS.map(({ id, color }) => {
    below += props.byType[id]
    const share = props.limit > 0 ? Math.min(1, below / props.limit) : 0
    const isEmpty = !props.filled || below <= 0
    // A few files still show as a thin layer rather than an empty cloud.
    const top = isEmpty ? EMPTY : FLOOR - Math.max(0.035, share) * HEIGHT
    const lift = props.filled && props.lifted === id ? 16 : 0
    return { id, color, y: ((top - lift) / BAND_HEIGHT) * 100 }
  })
  // Painted back to front: the top layer first, the bottom one over it.
  return rows.reverse()
})

// The liquid leans as the pointer moves: one spring that stops once settled.
const liquid = ref<HTMLElement | null>(null)
const MAX_TILT = 5
let target = 0
let angle = 0
let velocity = 0
let frame = 0

const step = () => {
  velocity = (velocity + (target - angle) * 0.045) * 0.9
  angle += velocity
  const settled = Math.abs(velocity) < 0.004 && Math.abs(target - angle) < 0.01
  if (settled) angle = target
  if (liquid.value) liquid.value.style.transform = angle ? `rotate(${angle.toFixed(3)}deg)` : ""
  frame = settled ? 0 : requestAnimationFrame(step)
}

/** `x` runs from -1 (left) to 1 (right). `kick` starts it moving, for a splash. */
const tilt = (x: number, kick = 0) => {
  if (motionReduced()) return
  target = -x * MAX_TILT
  velocity += kick
  if (!frame) frame = requestAnimationFrame(step)
}
const stop = () => {
  cancelAnimationFrame(frame)
  frame = 0
}
onBeforeUnmount(stop)
defineExpose({ tilt, stop })
</script>

<style scoped>
.cloud-fill {
  position: relative;
  aspect-ratio: 404 / 230;
  width: 100%;
  overflow: hidden;
  contain: layout paint;
  user-select: none;
  background: var(--ds-purple-100);
}
.cloud-fill__liquid {
  position: absolute;
  inset: 0;
  transform-origin: 50% 57%;
}
.cloud-fill__band {
  position: absolute;
  inset: 0 -12% auto;
  height: 150%;
  display: flex;
  flex-direction: column;
  will-change: transform;
  transition:
    transform 1s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.2s;
}
.cloud-fill__band svg {
  display: block;
  width: 100%;
  height: 4.1%;
  flex: none;
}
.cloud-fill__band span {
  flex: 1;
  margin-top: -1px;
  background: currentColor;
}
.cloud-fill__cover {
  position: absolute;
  inset: -1px;
  width: calc(100% + 2px);
  height: calc(100% + 2px);
  /* The card's colour, so only the cloud shows through. */
  color: #fff;
}
</style>

<style>
html.dark .cloud-fill {
  background: var(--ds-night-card);
}
html.dark .cloud-fill__cover {
  color: #171d2b;
}
html.cow-reduce-effects .cloud-fill__band {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .cloud-fill .cloud-fill__band {
    transition: none;
  }
}
</style>
