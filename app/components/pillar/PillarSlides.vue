<template>
  <div v-if="built && current" class="mt-2 space-y-1.5">
    <div class="relative w-full overflow-hidden rounded" style="aspect-ratio: 16 / 9; container-type: inline-size">
      <DeferredSlidePreview
        :key="current.id"
        eager
        preview-class="slide-preview relative h-full w-full overflow-hidden text-white"
        :slide="current"
        :slide-label="current.name"
        :slide-styles="appStore.currentState.settings.slideStyles"
      />
    </div>
    <div class="flex items-center justify-between text-xs text-gray-500">
      <UButton
        size="2xs"
        variant="ghost"
        icon="i-bx-chevron-left"
        aria-label="Previous slide"
        :disabled="page === 0"
        @click="page--"
      />
      <span>
        <template v-if="built.firstOnly">First slide only. The rest arrive when you apply.</template>
        <template v-else>Slide {{ page + 1 }} of {{ built.slides.length }}</template>
      </span>
      <UButton
        size="2xs"
        variant="ghost"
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

const props = defineProps<{ item: any }>()

const appStore = useAppStore()
const { buildSongSlidePages } = useSlideCreation()
const built = ref<{ slides: Slide[]; firstOnly: boolean } | null>(null)
const page = ref(0)
const current = computed(() => built.value?.slides[page.value])

watch(
  () => props.item,
  async (item) => {
    page.value = 0
    built.value = await previewSlidesFor(item, async (song) => {
      const split = await useSong({ ...song } as any, undefined, { silent: true })
      return split ? buildSongSlidePages(split) : []
    })
  },
  { immediate: true }
)
</script>
