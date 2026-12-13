<template>
  <div class="flex">
    <CowModal
      v-model="visible"
      :ui="{
        // The advert is a single fixed-aspect image, so the panel tracks the
        // viewport instead of demanding 700px — below that the old min-width
        // pushed the image (and its close button) off-screen with no way back.
        base: 'w-[94vw] max-w-[700px] sm:w-auto sm:min-w-[700px] max-h-[88dvh] rounded-[24px] overflow-hidden',
      }"
      prevent-close
      @escape="visible = false"
    >
      <button
        class="bg-primary-500 absolute p-1 text-white rounded-full top-2 right-2 z-10"
        @click="visible = false"
      >
        <CloseIcon class="p-2 text-white" />
      </button>
      <a
        :href="advertHref"
        target="_blank"
        rel="noopener noreferrer"
        class="block"
        @click.prevent="onAdvertClicked"
      >
        <img
          class="w-full max-h-[88dvh] object-contain scale-105"
          :src="activeAdvert?.image"
        />
      </a>
    </CowModal>
  </div>
</template>

<script setup lang="ts">
import type { Advert } from "~/types"

const props = defineProps<{
  activeAdvert: Advert | null
  modelValue: boolean
}>()

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
})

// A link saved without a scheme ("example.com/offer") is read as a path on this
// app, so the click lands on a page of ours instead of the advertiser's.
const advertHref = computed(() => {
  const url = props.activeAdvert?.url?.trim() || ""
  if (!url) return ""
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url.replace(/^\/+/, "")}`
})

// Open the link ourselves (the same path every other outbound link uses) so the
// click does not depend on the browser's default anchor handling.
const onAdvertClicked = () => {
  usePosthogCapture("ADVERT_CLICKED", {
    advertId: props.activeAdvert?._id,
    targeted: !!props.activeAdvert?.targeted,
  })
  if (advertHref.value) useOpenExternal(advertHref.value)
}
</script>
