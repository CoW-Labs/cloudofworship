<template>
  <div v-if="built && current" class="mx-auto mt-1 max-w-[21rem] space-y-2">
    <div class="relative w-full overflow-hidden rounded-lg" style="aspect-ratio: 16 / 9; container-type: inline-size">
      <DeferredSlidePreview
        :key="current.id"
        eager
        preview-class="slide-preview relative h-full w-full overflow-hidden text-white"
        :slide="current"
        :slide-label="current.name"
        :slide-styles="appStore.currentState.settings.slideStyles"
      />
    </div>
    <p v-if="built.firstOnly" class="text-center text-xs text-[var(--ds-ink-muted)]">First slide shown. The full song goes into the schedule.</p>
    <div v-else-if="built.slides.length > 1" class="flex items-center justify-between text-xs text-[var(--ds-ink-muted)]">
      <UButton
        size="2xs"
        variant="ghost"
        :ui="{ rounded: 'rounded-full' }"
        icon="i-bx-chevron-left"
        aria-label="Previous slide"
        :disabled="page === 0"
        @click="page--"
      />
      <span>Slide {{ page + 1 }} of {{ built.slides.length }}</span>
      <UButton
        size="2xs"
        variant="ghost"
        :ui="{ rounded: 'rounded-full' }"
        icon="i-bx-chevron-right"
        aria-label="Next slide"
        :disabled="page >= built.slides.length - 1"
        @click="page++"
      />
    </div>
  </div>
  <slot v-else />
</template>

<script setup lang="ts">
// Shows a preview item as the slides it will make, one at a time like the
// live screen, built by the same code Apply uses (useSong to split the
// lyrics, then the song slide builder), so what you see is what goes in the
// schedule. Falls back to the slot (the text) when the slides can't be built.
import { computed, ref, watch } from "vue"
import type { Slide } from "~/types"
import { useAppStore } from "~/store/app"
import { countdownTime, escapeHtml, previewSlidesFor, slideTitle, textSlideHtml } from "~/utils/pillar"
import { defaultInterludeData } from "~/utils/interlude/slide"
import { slideLayoutTypes } from "~/utils/constants"
import type { PillarPreviewItem } from "~/utils/pillar"

const props = defineProps<{ item: PillarPreviewItem }>()

const appStore = useAppStore()
const { buildSongSlidePages, createTextSlide, createCountdownSlide, createInterludeSlide } = useSlideCreation()
const built = ref<{ slides: Slide[]; firstOnly: boolean } | null>(null)
const page = ref(0)
const current = computed(() => built.value?.slides[page.value])

// Text, countdown and interlude slides are built by the same builders Apply
// uses, silently, so the preview is not counted as a slide created.
const buildSpecSlide = (item: PillarPreviewItem): Slide | null => {
  if (item.kind !== "slide") return null
  const spec = item.slide
  if (spec.kind === "text") {
    // Words Pillar couldn't read stay highlighted in the text view instead.
    if (spec.body?.includes("[unclear]")) return null
    const slide = createTextSlide({ silent: true })
    slide.layout = slideLayoutTypes.full_text
    slide.contents = ["", textSlideHtml(spec)]
    slide.name = slideTitle(spec)
    return slide
  }
  if (spec.kind === "countdown") {
    const time = countdownTime(spec.minutes)
    return createCountdownSlide({ id: "preview", time, timeLeft: time, content: escapeHtml(spec.label) } as any, { silent: true })
  }
  if (spec.kind === "interlude") {
    return createInterludeSlide({ ...defaultInterludeData(), heading: spec.heading, subtitle: spec.subtitle ?? "" }, { silent: true })
  }
  return null
}

watch(
  () => props.item,
  async (item, _, onCleanup) => {
    let currentItem = true
    onCleanup(() => { currentItem = false })
    page.value = 0
    built.value = null
    const spec = buildSpecSlide(item)
    if (spec) {
      built.value = { slides: [spec], firstOnly: false }
      return
    }
    const slides = await previewSlidesFor(item, async (song) => {
      const split = await useSong({ ...song } as any, undefined, { silent: true })
      return split ? buildSongSlidePages(split) : []
    })
    if (currentItem) built.value = slides
  },
  { immediate: true }
)
</script>
