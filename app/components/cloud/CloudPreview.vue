<template>
  <div
    ref="root"
    class="cloud-preview"
    role="group"
    :aria-label="`Preview of ${item.name}`"
    tabindex="-1"
    @keydown.esc.stop="emit('close')"
    @keydown.left="onArrow($event, -1)"
    @keydown.right="onArrow($event, 1)"
  >
    <div class="flex items-center gap-3 p-4">
      <div class="min-w-0 flex-1">
        <p class="truncate text-[15px] font-semibold" :title="item.name">{{ item.name }}</p>
        <p class="truncate text-[13px] text-[#a7afbd]">{{ details }}</p>
      </div>
      <CowTooltip text="Delete">
        <button type="button" class="cloud-preview__button" :aria-label="`Delete ${item.name}`" @click="emit('delete')">
          <DeleteIcon class="h-4 w-4" />
        </button>
      </CowTooltip>
      <button type="button" class="cloud-preview__button" aria-label="Close preview" @click="emit('close')">
        <CloseIcon class="h-4 w-4" />
      </button>
    </div>

    <div class="relative min-h-0 flex-1">
      <div ref="frame" class="absolute inset-0">
        <!-- The tile's own small picture, so there is something to see at once. -->
        <canvas
          ref="poster"
          width="0"
          height="0"
          class="cloud-preview__media cloud-preview__poster"
          :class="{ 'is-done': loaded || failed }"
          aria-hidden="true"
        />
        <p v-if="failed || !url || item.kind === 'other'" class="grid h-full place-items-center text-[15px] text-[#a7afbd]">
          {{ failed ? "Couldn't load this one." : "No preview for this file." }}
        </p>
        <!-- Never plays by itself: this laptop may be feeding the church speakers. -->
        <video
          v-else-if="item.kind === 'video'"
          :key="`video-${url}`"
          ref="video"
          :src="url"
          class="cloud-preview__media"
          controls
          playsinline
          preload="metadata"
          @loadeddata="loaded = true"
          @error="onFailed"
        />
        <img
          v-else
          :key="url"
          :src="url"
          :alt="item.name"
          class="cloud-preview__media cloud-preview__image"
          :class="{ 'is-in': loaded }"
          decoding="async"
          @load="onLoaded"
          @error="onFailed"
        />
      </div>

      <button
        v-if="page > 0 || hasPrevious"
        type="button"
        class="cloud-preview__button cloud-preview__step left-4"
        aria-label="Previous"
        @click="step(-1)"
      >
        <ArrowRightIcon class="h-4 w-4 rotate-180" />
      </button>
      <button
        v-if="page < urls.length - 1 || hasNext"
        type="button"
        class="cloud-preview__button cloud-preview__step right-4"
        aria-label="Next"
        @click="step(1)"
      >
        <ArrowRightIcon class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * One upload at full size. The arrows turn a presentation's pages, then move on.
 *
 * It grows out of its tile and shrinks back into it. Everything moves by
 * transform and opacity, sizes are read once per move, and nothing runs at rest.
 */
const props = defineProps<{
  item: CloudUpload
  hasPrevious: boolean
  hasNext: boolean
  /** The picture in the grid that belongs to an upload. */
  thumb: (id: string) => HTMLElement | null
}>()
const emit = defineEmits<{ step: [by: 1 | -1]; close: []; delete: [] }>()

const root = ref<HTMLElement | null>(null)
const video = ref<HTMLVideoElement | null>(null)
const page = ref(0)
const failed = ref(false)
const loaded = ref(false)
const frame = ref<HTMLElement | null>(null)
const poster = ref<HTMLCanvasElement | null>(null)

const GROW_MS = 320
const SHRINK_MS = 220
const STEP_MS = 220

const urls = computed(() => props.item.urls ?? (props.item.previewUrl ? [props.item.previewUrl] : []))
const url = computed(() => urls.value[page.value])
const details = computed(() =>
  [
    urls.value.length > 1 && `Page ${page.value + 1} of ${urls.value.length}`,
    formatCloudSize(props.item.size),
    formatCloudDay(props.item.createdAt),
  ]
    .filter(Boolean)
    .join(", ")
)

const drawPoster = () => {
  const canvas = poster.value
  if (!canvas) return
  const small = page.value === 0 ? props.thumb(props.item.id)?.querySelector("canvas") : null
  // Setting the size also clears the last one.
  canvas.width = small?.width ?? 0
  canvas.height = small?.height ?? 0
  if (small?.width && small.height) canvas.getContext("2d")?.drawImage(small, 0, 0)
}

/** The transform that lays the shown picture over its tile. */
const overTile = () => {
  const tile = props.thumb(props.item.id)?.getBoundingClientRect()
  const media = poster.value
  const box = frame.value?.getBoundingClientRect()
  if (!tile?.width || !media || !box?.width) return null
  const image = frame.value?.querySelector("img")
  const width = image?.naturalWidth || video.value?.videoWidth || media.width || 16
  const height = image?.naturalHeight || video.value?.videoHeight || media.height || 10
  const style = getComputedStyle(media)
  const left = parseFloat(style.paddingLeft)
  const bottom = parseFloat(style.paddingBottom)
  // How large the picture is drawn inside the frame, then how far to shrink it.
  const fit = Math.min((box.width - left * 2) / width, (box.height - bottom) / height)
  const scale = Math.max(tile.width / (width * fit), tile.height / (height * fit))
  const x = tile.left + tile.width / 2 - (box.left + box.width / 2)
  // The picture sits above the frame's middle by half the bottom padding.
  const y = tile.top + tile.height / 2 - (box.top + box.height / 2) + (bottom / 2) * scale
  return `translate(${x}px, ${y}px) scale(${scale})`
}

let moving: Animation | undefined
const move = (from: Keyframe, to: Keyframe, duration: number) => {
  moving?.cancel()
  moving = frame.value?.animate([from, to], { duration, easing: EASE_OUT })
}

let leaving = false
/** Shrinks back into the tile. Resolves once it's safe to remove. */
const leave = async () => {
  if (leaving) return
  leaving = true
  video.value?.pause()
  if (motionReduced() || !root.value) return
  const target = overTile()
  // Its last place holds until it's gone, so it can't flash back to full size.
  const options = { duration: SHRINK_MS, easing: EASE_OUT, fill: "forwards" } as const
  moving?.cancel()
  if (target) frame.value?.animate([{ transform: "none" }, { transform: target }], options)
  await root.value
    .animate([{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], options)
    .finished.catch(() => {})
}
defineExpose({ leave })

let cameBack = false
let direction: 1 | -1 = 1
const step = (by: 1 | -1) => {
  if (leaving) return
  direction = by
  if (urls.value[page.value + by]) {
    page.value += by
    return
  }
  if (by === 1 ? !props.hasNext : !props.hasPrevious) return
  cameBack = by === -1
  emit("step", by)
  // The arrow that was pressed may be gone on the last one.
  root.value?.focus({ preventScroll: true })
}
// Going back lands on the last page of a presentation, not its first.
watch(
  () => props.item.id,
  () => {
    page.value = cameBack ? Math.max(0, urls.value.length - 1) : 0
    cameBack = false
  },
  { flush: "sync" }
)
watch(
  url,
  () => {
    failed.value = false
    loaded.value = false
  },
  { flush: "sync" }
)
// The next one slides in from the side it was asked for.
watch(
  [() => props.item.id, page],
  () => {
    drawPoster()
    if (motionReduced()) return
    move({ transform: `translateX(${direction * 40}px)`, opacity: 0 }, { transform: "none", opacity: 1 }, STEP_MS)
  },
  { flush: "post" }
)

/** Shown only once decoded, which happens off the main thread. */
const onLoaded = async (event: Event) => {
  const image = event.target as HTMLImageElement
  const shown = url.value
  await image.decode().catch(() => {})
  if (url.value === shown) loaded.value = true
}

const onArrow = (event: KeyboardEvent, by: 1 | -1) => {
  // In a video the arrows skip through it.
  if (event.target instanceof HTMLVideoElement) return
  event.preventDefault()
  step(by)
}
const onFailed = () => {
  failed.value = true
  usePosthogCapture("CLOUD_FILE_PREVIEW_FAILED", { fileType: props.item.kind })
}

onMounted(() => {
  root.value?.focus({ preventScroll: true })
  drawPoster()
  if (motionReduced()) return
  const from = overTile()
  root.value?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140 })
  if (from) move({ transform: from }, { transform: "none" }, GROW_MS)
})
onBeforeUnmount(() => video.value?.pause())
</script>

<style scoped>
.cloud-preview {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  border-radius: 1rem;
  overflow: hidden;
  color: #fff;
  background: #0c0f19;
}
.cloud-preview:focus {
  outline: none !important;
}
.cloud-preview__media {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0 1rem 1rem;
  object-fit: contain;
}
.cloud-preview__image {
  opacity: 0;
  transition: opacity 0.18s;
}
.cloud-preview__image.is-in {
  opacity: 1;
}
/* Goes once the real one covers it, or it would show through a clear PNG. */
.cloud-preview__poster.is-done {
  opacity: 0;
  transition: opacity 0s 0.18s;
}
.cloud-preview__button {
  display: grid;
  flex: none;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 999px;
  background: #2b3242;
  transition: background-color 0.15s;
}
.cloud-preview__button:hover {
  background: var(--ds-purple-700);
}
.cloud-preview__step {
  position: absolute;
  top: calc(50% - 28px);
}
</style>
