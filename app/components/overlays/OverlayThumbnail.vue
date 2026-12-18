<template>
  <canvas ref="tile" width="64" height="64" class="h-full w-full" aria-hidden="true" />
</template>

<script setup lang="ts">
const props = defineProps<{ src: string; video: boolean }>()
const tile = ref<HTMLCanvasElement>()

// Keep only a small still, including for GIFs. Detach the decoder as soon
// as its first frame is drawn or when a row scrolls out of the window.
watch(
  () => [tile.value, props.src, props.video] as const,
  ([canvas, src, video], _, onCleanup) => {
    const ctx = canvas?.getContext("2d")
    if (!ctx) return
    ctx.clearRect(0, 0, 64, 64)
    const media = video ? document.createElement("video") : new Image()
    const release = () => {
      media.onloadeddata = media.onload = media.onerror = null
      media.removeAttribute("src")
      if (media instanceof HTMLVideoElement) media.load()
    }
    const draw = () => {
      const w = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth
      const h = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight
      const side = Math.min(w, h)
      if (side) ctx.drawImage(media, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 64, 64)
      release()
    }
    if (media instanceof HTMLVideoElement) {
      media.muted = true
      media.playsInline = true
      media.onloadeddata = draw
    } else {
      media.decoding = "async"
      media.onload = draw
    }
    media.onerror = release
    media.src = video ? src + "#t=0.1" : src
    onCleanup(release)
  },
  { flush: "post" }
)
</script>
