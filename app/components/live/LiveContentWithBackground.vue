<template>
  <div
    class="live-output w-[100%] rounded-md absolute inset-0 overflow-hidden border dark:border-primary-900 bg-cover bg-no-repeat transition-all bg-black isolate"
    :class="{ 'template-canvas-frame': usesTemplateCanvas(slide) }"
    :style="backgroundStyle"
  >
    <!-- PRESENTATION SLIDE: render the current page as a fullscreen image -->
    <div
      v-if="slide?.type === slideTypes.presentation"
      class="absolute inset-0"
    >
      <!-- `object-cover`, not `contain`. This component only ever draws
           thumbnails (DeferredSlidePreview and TemplateCard) — the projector
           goes through LiveProjectionOnly, which keeps `contain` so a deck page
           is never cropped on screen. Cover fills the thumbnail for 4:3 and
           other page sizes. -->
      <img
        v-if="currentPresentationPageUrl"
        :src="currentPresentationPageUrl"
        class="w-full h-full object-cover"
        alt="Presentation page"
      />
    </div>

    <!-- CAMERA: thumbnails never open the camera -->
    <CameraPlaceholder
      v-if="slide?.type === slideTypes.camera"
      :subtitle="(slide?.data as CameraSlideData)?.deviceLabel"
    />

    <!-- EXTERNAL VIDEO PLACEHOLDER -->
    <div
      v-if="
        slide?.type === slideTypes.media &&
        ((slide?.data as any)?.type === 'youtube' ||
          (slide?.data as any)?.type === 'vimeo')
      "
      class="absolute inset-0 bg-primary-950"
    >
      <!-- Thumbnail Background -->
      <div v-if="(slide?.data as any)?.thumbnail" class="absolute inset-0">
        <img
          :src="(slide?.data as any)?.thumbnail"
          :alt="(slide?.data as any)?.name"
          class="w-full h-full object-cover opacity-100"
        />
      </div>
    </div>

    <!-- VIDEO BACKGROUND — mounted only for video backgrounds. Every thumbnail
         used to carry a hidden <video>, even image slides (fed the image URL),
         and each one is a media player of its own. Thumbnails never play, so
         `metadata` loads just enough for the first frame instead of letting
         WebKit (Safari, the macOS desktop app) buffer the whole file. -->
    <BackgroundVideo
      v-if="
        slide?.backgroundType === backgroundTypes.video &&
        !slide?.slideStyle?.transparentBackground &&
        (slide?.data as ExternalVideo)?.type !== 'youtube' &&
        (slide?.data as ExternalVideo)?.type !== 'vimeo'
      "
      :source="slide?.background"
      :repeat="slide?.slideStyle?.repeatMedia ?? false"
      :visible="true"
      preload="metadata"
    />

    <!-- MAIN FOREGROUND CONTENT -->
    <LiveContent
      content-visible
      :slide="slide"
      :padding="{ top: 0, right: 0, bottom: 0, left: 0 }"
      :style="
        slide?.slideStyle?.transparentBackground ||
        slide?.type === slideTypes.media ||
        slide?.type === slideTypes.presentation ||
        slide?.type === slideTypes.camera
          ? ''
          : foregroundDimStyle
      "
    />
  </div>
</template>

<script setup lang="ts">
import { showsDesignedBackground, usesTemplateCanvas } from "~/utils/templates/apply"
import type { CameraSlideData, Slide, SlideStyle } from "~/types"
const appMounted = ref<boolean>(false)
const foregroundContentVisible = ref<boolean>(true)

const props = defineProps<{
  slide: Slide
  slideStyles: SlideStyle
}>()

const currentPresentationPageUrl = computed(() => {
  const idx = props.slide?.presentationPageIndex ?? 0
  return props.slide?.presentationObjects?.[idx]?.imageUrl ?? null
})

const backgroundStyle = computed(() => useSlideBackground(props.slide))

// Blur and dim the background behind the words. A backdrop filter re-reads
// and re-filters everything behind it whenever the window redraws, and the
// schedule shows dozens of these thumbnails, so it is kept for what only it
// can draw:
// * Dimming is a flat black layer instead. Over any background, black at
//   (1 - b) opacity gives exactly what brightness(b) does for b <= 100%.
// * A blur of 1px or less (the default is 0.5px) can't be seen at thumbnail
//   size, so it is left out; a stronger one still blurs.
// "Reduce visual effects" drops the blur altogether.
const THUMBNAIL_MIN_BLUR = 1
const { settings: performanceSettings } = usePerformanceSettings()
const foregroundDimStyle = computed(() => {
  if (showsDesignedBackground(props.slide)) return ""
  const brightness = props.slideStyles.brightness ?? 100
  const blur = performanceSettings.value.reduceEffects
    ? 0
    : props.slideStyles.blur ?? 0
  const backdrop = [
    blur > THUMBNAIL_MIN_BLUR ? `blur(${blur}px)` : "",
    brightness > 100 ? `brightness(${brightness}%)` : "",
  ]
    .filter(Boolean)
    .join(" ")
  const dim = Math.min(1, Math.max(0, 1 - brightness / 100))
  return [
    dim > 0 ? `background-color: rgba(0, 0, 0, ${dim});` : "",
    backdrop ? `backdrop-filter: ${backdrop};` : "",
  ].join(" ")
})

watch(
  () => props.slide,
  (newVal, oldVal) => {
    if (appMounted) {
      if (oldVal?.id !== newVal?.id || oldVal?.updatedAt !== newVal?.updatedAt) {
        foregroundContentVisible.value = false
        setTimeout(() => {
          foregroundContentVisible.value = true
        }, 100)
      }
    }
  }
)
</script>

<style scoped></style>
