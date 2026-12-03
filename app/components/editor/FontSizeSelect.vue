<template>
  <div
    class="button-group flex items-center gap-1 rounded-full bg-gray-100 p-1 dark:bg-[#222938]"
  >
    <CowTooltip
      text="Decrease font size"
      :shortcut="shortcutIds.fontSizeDecrease"
    >
      <UButton
        :disabled="fontSize <= MIN_FONT_SIZE"
        @pointerdown="decreaseHold.onPointerdown"
        @click="decreaseHold.onClick"
        @contextmenu.prevent
        class="grid h-8 w-8 shrink-0 touch-manipulation select-none place-items-center rounded-full p-0 text-gray-600 hover:bg-gray-100 disabled:opacity-40 dark:text-[#a7afbd] dark:hover:bg-[#2b3242] dark:hover:text-[#d5dae3]"
        variant="ghost"
        color="gray"
      >
        <MinusIcon class="h-4 w-4" />
      </UButton>
    </CowTooltip>
    <div class="w-px h-4 bg-gray-200 dark:bg-white/10"></div>
    <UInput
      v-model="fontSize"
      disabled
      size="xs"
      variant="none"
      class="w-[5ch]"
      inputClass="bg-transparent border-0 shadow-none outline-none px-0 text-center text-gray-800 dark:text-white font-medium tabular-nums"
    />
    <div class="w-px h-4 bg-gray-200 dark:bg-white/10"></div>
    <CowTooltip
      text="Increase font size"
      :shortcut="shortcutIds.fontSizeIncrease"
    >
      <UButton
        :disabled="fontSize >= MAX_FONT_SIZE"
        @pointerdown="increaseHold.onPointerdown"
        @click="increaseHold.onClick"
        @contextmenu.prevent
        class="grid h-8 w-8 shrink-0 touch-manipulation select-none place-items-center rounded-full p-0 text-gray-600 hover:bg-gray-100 disabled:opacity-40 dark:text-[#a7afbd] dark:hover:bg-[#2b3242] dark:hover:text-[#d5dae3]"
        variant="ghost"
        color="gray"
      >
        <PlusIcon class="h-4 w-4" />
      </UButton>
    </CowTooltip>
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"
import type { Slide } from "~/types"

const MIN_FONT_SIZE = 50
const MAX_FONT_SIZE = 150

const props = defineProps<{
  slide: Slide
}>()

const emit = defineEmits<{
  (e: "update-style", value: Slide["slideStyle"]): void
}>()

const appStore = useAppStore()
const { currentState } = storeToRefs(appStore)

const fontSize = ref<number>(
  props.slide.slideStyle?.fontSizePercent ||
    currentState.value.settings.slideStyles.fontSizePercent ||
    100
)

// While a hold is running the readout is ahead of what has been saved, so a
// re-sync from the slide would snap it back. The release commits the final
// value, and the slide then catches up to it.
const syncFromSlide = () => {
  if (decreaseHold.active.value || increaseHold.active.value) return
  fontSize.value = props.slide?.slideStyle?.fontSizePercent || 100
}

const FONT_SIZE_STEP = 5

const stepBy = (delta: number) => {
  const next = Math.min(
    Math.max(fontSize.value + delta, MIN_FONT_SIZE),
    MAX_FONT_SIZE
  )
  if (next === fontSize.value) return false
  fontSize.value = next
  return true
}

const commit = () => {
  emit("update-style", {
    ...props.slide.slideStyle,
    fontSizePercent: fontSize.value,
  })
}

// Press and hold keeps stepping, so going from 100% to 150% is one long press
// instead of ten clicks.
const decreaseHold = useHoldRepeat({
  step: () => stepBy(-FONT_SIZE_STEP),
  commit,
})
const increaseHold = useHoldRepeat({
  step: () => stepBy(FONT_SIZE_STEP),
  commit,
})

watch(() => props.slide, syncFromSlide, { immediate: true })

const decrease = () => {
  if (stepBy(-FONT_SIZE_STEP)) commit()
}

const increase = () => {
  if (stepBy(FONT_SIZE_STEP)) commit()
}

// Cmd/Ctrl+Shift+> and +< are what Word and Google Docs train people on. This
// control is only mounted for slide types that support text sizing, so the
// binding is already scoped; the handlers just refuse at the clamp.
const shortcutCleanups: Array<() => void> = []

onMounted(() => {
  shortcutCleanups.push(
    useRegisteredShortcut(shortcutIds.fontSizeIncrease, () => {
      if (fontSize.value >= MAX_FONT_SIZE) return false
      increase()
      return true
    })
  )
  shortcutCleanups.push(
    useRegisteredShortcut(shortcutIds.fontSizeDecrease, () => {
      if (fontSize.value <= MIN_FONT_SIZE) return false
      decrease()
      return true
    })
  )
})

onBeforeUnmount(() => {
  shortcutCleanups.splice(0).forEach((cleanup) => cleanup())
})
</script>
