<template>
  <canvas ref="canvas" class="pillar-waveform h-5 w-14" aria-hidden="true" />
</template>

<script setup lang="ts">
// The mic's level as a short scrolling waveform beside the mic button. It
// draws in the text colour, reads the analyser Pillar's dictation hands it,
// and stops drawing as soon as the analyser goes away.
import { onBeforeUnmount, ref, watch } from "vue"

const props = defineProps<{ analyser: AnalyserNode | null }>()

const BARS = 14
const canvas = ref<HTMLCanvasElement | null>(null)
let frame = 0
let tick = 0

const draw = (node: AnalyserNode) => {
  const el = canvas.value
  const context = el?.getContext("2d")
  if (!el || !context) return
  const ratio = window.devicePixelRatio || 1
  el.width = el.clientWidth * ratio
  el.height = el.clientHeight * ratio
  context.scale(ratio, ratio)
  const width = el.clientWidth
  const height = el.clientHeight
  const color = getComputedStyle(el).color
  const samples = new Uint8Array(node.fftSize)
  const levels: number[] = new Array(BARS).fill(0)
  const gap = 2
  const bar = (width - gap * (BARS - 1)) / BARS

  const loop = () => {
    frame = requestAnimationFrame(loop)
    // Every other frame is plenty for a level meter, and halves the work.
    if (tick++ % 2) return
    node.getByteTimeDomainData(samples)
    let sum = 0
    for (let i = 0; i < samples.length; i++) {
      const value = (samples[i]! - 128) / 128
      sum += value * value
    }
    // Speech sits low, so lift quiet levels to keep the bars readable.
    const level = Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length)) * 1.6)
    levels.shift()
    levels.push(level)
    context.clearRect(0, 0, width, height)
    context.fillStyle = color
    levels.forEach((value, index) => {
      const h = Math.max(2, value * height)
      context.globalAlpha = 0.35 + 0.65 * (index / (BARS - 1))
      context.beginPath()
      context.roundRect(index * (bar + gap), (height - h) / 2, bar, h, bar / 2)
      context.fill()
    })
  }
  loop()
}

watch(
  () => [props.analyser, canvas.value] as const,
  ([node, el]) => {
    cancelAnimationFrame(frame)
    if (node && el) draw(node)
  },
  { immediate: true, flush: "post" }
)

onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>
