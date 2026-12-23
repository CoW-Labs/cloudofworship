<template>
  <!-- A template drawn with plain elements: one background and a few boxes.
       It reads the same box styles the projector does, but mounts no slide
       component, no editor and no video, so a gallery of them stays cheap. -->
  <div class="template-preview relative w-full overflow-hidden" :style="frameStyle" aria-hidden="true">
    <!-- An <img> rather than a CSS background, because it says when it has
         loaded. Lazy, so a church's own photos wait until they are near. -->
    <img
      v-if="picture"
      ref="pictureEl"
      :key="picture"
      :src="picture"
      alt=""
      loading="lazy"
      draggable="false"
      class="absolute inset-0 h-full w-full object-cover"
      @load="pictureSettled = true"
      @error="pictureSettled = true"
    />
    <!-- The block skeleton carries an 8px top margin, hence -top-2; the frame
         clips the rest of its height. -->
    <div v-if="!ready" class="absolute inset-x-0 -top-2">
      <CowSkeleton variant="block" :count="1" :height="600" />
    </div>
    <!-- cqw resolves against the nearest container above an element, so the
         base size sits on this inner layer. Size and line height match the
         projector's text slide (3cqw, 1.5). -->
    <div v-show="ready" class="relative h-full w-full" :style="{ fontSize: '3cqw', lineHeight: 1.5 }">
      <div
        v-for="box in design.boxes"
        :key="box.id"
        class="slide-box absolute flex flex-col justify-center"
        :class="boxStyleClasses(box)"
        :style="boxFrameStyle(box)"
        v-html="box.html"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { TemplateDesign } from "~/types"
import { boxFrameStyle, boxStyleClasses } from "~/utils/textBoxes"

const props = defineProps<{ design: TemplateDesign }>()

const picture = computed(() =>
  props.design.backgroundType === "image" ? props.design.background : ""
)
// Loaded or failed: a missing picture still shows the template's words.
const pictureSettled = ref(false)
const pictureEl = ref<HTMLImageElement | null>(null)
const ready = computed(() => !picture.value || pictureSettled.value)

// A picture already in memory is complete at once, so no skeleton flashes.
const checkPicture = () => {
  pictureSettled.value = !!pictureEl.value?.complete
}
onMounted(checkPicture)
watch(picture, checkPicture, { flush: "post" })

const frameStyle = computed(() => {
  const { backgroundType, background } = props.design
  return {
    // Tailwind's aspect utilities emit no CSS in this project.
    aspectRatio: "16 / 9",
    containerType: "inline-size",
    ...(backgroundType === "solid" ? { backgroundColor: background } : {}),
    ...(backgroundType === "gradient" ? { backgroundImage: background } : {}),
  }
})
</script>

<style scoped>
.slide-box :deep(p) {
  margin: 0;
}
</style>
