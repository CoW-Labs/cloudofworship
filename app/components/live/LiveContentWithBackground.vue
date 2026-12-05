<template>
  <div
    class="live-output w-[100%] rounded-md absolute inset-0 overflow-hidden border dark:border-primary-900 bg-cover bg-no-repeat transition-all backdrop-blur-0 bg-black"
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
           is never cropped on screen. Here the box is 3:2 while pages are 16:9
           or 4:3, so `contain` left black bars that are invisible against the
           dark schedule row: a deck slide read as a shorter thumbnail than the
           text and Bible slides around it. Cover matches the `bg-cover` every
           other slide type already gets in this same component. -->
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

// Blur and dim the background behind the words. With "Reduce visual effects"
// the blur is dropped and the dim becomes a flat colour, which costs nothing
// per frame (a backdrop filter re-reads everything behind it).
const { settings: performanceSettings } = usePerformanceSettings()
const foregroundDimStyle = computed(() =>
  showsDesignedBackground(props.slide)
    ? ""
    : performanceSettings.value.reduceEffects
    ? `background-color: rgba(0, 0, 0, ${Math.min(
        1,
        Math.max(0, 1 - (props.slideStyles.brightness ?? 100) / 100)
      )});`
    : `backdrop-filter: blur(${props.slideStyles.blur}px) brightness(${props.slideStyles.brightness}%);`
)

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
