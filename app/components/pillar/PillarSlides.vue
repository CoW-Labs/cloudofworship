<template>
  <div v-if="built" class="mt-2 space-y-1">
    <div class="grid grid-cols-2 gap-1.5">
      <div
        v-for="slide in built.slides"
        :key="slide.id"
        class="relative w-full overflow-hidden rounded"
        style="aspect-ratio: 16 / 9; container-type: inline-size"
      >
        <DeferredSlidePreview
          eager
          preview-class="slide-preview relative h-full w-full overflow-hidden text-white"
          :slide="slide"
          :slide-label="slide.name"
          :slide-styles="appStore.currentState.settings.slideStyles"
        />
      </div>
    </div>
    <p class="text-xs text-gray-500">
      {{ built.firstOnly ? "First slide only. The rest arrive when you apply." : `${built.slides.length} ${built.slides.length === 1 ? "slide" : "slides"}` }}
    </p>
  </div>
  <slot v-else />
</template>

<script setup lang="ts">
// Shows a preview item as the slides it will make, built by the same code
// Apply uses (useSong to split the lyrics, then the song slide builder), so
// what you see is what goes in the schedule. Falls back to the slot (the
// text) when the slides can't be built.
import { ref, watch } from "vue"
import type { Slide } from "~/types"
import { useAppStore } from "~/store/app"
import { previewSlidesFor } from "~/utils/pillar"

const props = defineProps<{ item: any }>()

const appStore = useAppStore()
const { buildSongSlidePages } = useSlideCreation()
const built = ref<{ slides: Slide[]; firstOnly: boolean } | null>(null)

watch(
  () => props.item,
  async (item) => {
    built.value = await previewSlidesFor(item, async (song) => {
      const split = await useSong({ ...song } as any, undefined, { silent: true })
      return split ? buildSongSlidePages(split) : []
    })
  },
  { immediate: true }
)
</script>
