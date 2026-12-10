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
import { previewSlidesFor } from "~/utils/pillar"
import type { PillarPreviewItem } from "~/utils/pillar"

const props = defineProps<{ item: PillarPreviewItem }>()

const appStore = useAppStore()
const { buildSongSlidePages } = useSlideCreation()
const built = ref<{ slides: Slide[]; firstOnly: boolean } | null>(null)
const page = ref(0)
const current = computed(() => built.value?.slides[page.value])

watch(
  () => props.item,
  async (item, _, onCleanup) => {
    let currentItem = true
    onCleanup(() => { currentItem = false })
    page.value = 0
    built.value = null
    const slides = await previewSlidesFor(item, async (song) => {
      const split = await useSong({ ...song } as any, undefined, { silent: true })
      return split ? buildSongSlidePages(split) : []
    })
    if (currentItem) built.value = slides
  },
  { immediate: true }
)
</script>
