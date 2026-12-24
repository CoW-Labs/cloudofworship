<template>
  <div
    ref="root"
    class="relative grid place-items-center overflow-hidden bg-[#e6e7eb] dark:bg-[#2b3242]"
    style="aspect-ratio: 16 / 10"
  >
    <div v-if="skeleton && url && !drawn && !failed" class="cloud-thumb__wait absolute inset-0">
      <CowSkeleton variant="block" :count="1" />
    </div>
    <canvas
      v-if="url && !failed"
      ref="canvas"
      width="0"
      height="0"
      class="absolute inset-0 h-full w-full object-cover transition-opacity duration-200"
      :class="drawn ? 'opacity-100' : 'opacity-0'"
      aria-hidden="true"
    />
    <MediaIcon v-if="!url || failed" class="h-6 w-6 text-gray-500 dark:text-[#a7afbd]" />
  </div>
</template>

<script setup lang="ts">
import { useIntersectionObserver } from "@vueuse/core"

// A small preview that only exists while it is on screen: see utils/cloudThumbs.
const props = defineProps<{
  url: string | null
  video?: boolean
  /** Shimmers until drawn. For a few at a time: a gallery page of these is a lot of motion. */
  skeleton?: boolean
}>()

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const drawn = ref(false)
const failed = ref(false)
let controller: AbortController | null = null

const release = () => {
  controller?.abort()
  controller = null
  drawn.value = false
  // The connection may be back by the time this is on screen again.
  failed.value = false
  if (canvas.value) canvas.value.width = canvas.value.height = 0
}

const draw = async () => {
  if (!props.url || !canvas.value || controller) return
  const mine = (controller = new AbortController())
  const ok = await (props.video ? drawVideoThumb : drawThumb)(canvas.value, props.url, mine.signal)
  if (mine.signal.aborted) return
  drawn.value = ok
  failed.value = !ok
}

useIntersectionObserver(
  root,
  ([entry]) => (entry?.isIntersecting ? draw() : release()),
  { rootMargin: "200px" }
)
onBeforeUnmount(release)
</script>

<style scoped>
.cloud-thumb__wait > :deep(*) {
  height: 100% !important;
  margin-top: 0;
}
</style>
