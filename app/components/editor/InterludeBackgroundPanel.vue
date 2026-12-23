<template>
  <div
    class="interlude-background-panel flex flex-col h-full w-full overflow-hidden bg-gray-50 text-gray-800 dark:bg-[#131724] dark:text-[#F8F9FB]"
    :class="inline ? '!bg-transparent' : 'md:flex-row'"
  >
    <CowMobileEditorTabs
      v-if="inline"
      secondary
      class="mb-3"
      label="Interlude tools"
      :items="sections"
      :model-value="sections.findIndex(section => section.key === activeSection)"
      @update:model-value="activeSection = sections[$event]!.key"
    />
    <aside
      v-else
      class="flex w-full h-auto shrink-0 border-b border-gray-200 bg-[#f1f3f6] dark:border-white/[0.06] dark:bg-[#131724] overflow-x-auto md:block md:w-[158px] md:h-full md:overflow-x-visible md:border-b-0 md:border-r"
    >
      <button
        v-for="section in sections"
        :key="section.key"
        type="button"
        class="flex w-auto shrink-0 items-center whitespace-nowrap border-b-0 border-gray-200 px-[15px] text-left text-[12px] font-normal leading-none transition-colors duration-150 dark:border-[#0D0F1A]"
        :class="[
          'h-9 md:w-full md:border-b',
          activeSection === section.key
            ? 'bg-white text-gray-900 dark:bg-[#2B3140] dark:text-[#F8F9FB]'
            : 'bg-[#f1f3f6] text-gray-500 hover:bg-white hover:text-gray-900 dark:bg-[#131724] dark:text-[#9BA3B2] dark:hover:bg-[#1a1f2d] dark:hover:text-[#F8F9FB]'
        ]"
        :aria-pressed="activeSection === section.key"
        @click="activeSection = section.key"
      >
        {{ section.label }}
      </button>
    </aside>

    <section class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 p-3">
      <h3
        class="shrink-0 text-[12px] font-normal leading-[17px] text-gray-800 dark:text-[#F8F9FB]"
      >
        {{ activeHeading }}
      </h3>

      <form
        v-if="activeSection === 'texts'"
        class="min-h-0 flex-1 overflow-y-auto flex flex-col gap-3 rounded-xl bg-white p-3 shadow-sm ring-1 ring-gray-200/70 dark:bg-[#222838] dark:shadow-none dark:ring-0"
        @submit.prevent="saveTexts"
      >
        <div class="flex flex-col gap-3"
    :class="inline ? '' : 'md:flex-row'">
          <CowInput
            v-model="draft.heading"
            label="Heading"
            size="sm"
            maxlength="60"
            class="flex-1"
          />
          <CowInput
            v-model="draft.subtitle"
            label="Sub text"
            size="sm"
            maxlength="70"
            class="flex-1"
          />
        </div>
        <!-- Some animations draw the heading themselves, with no block behind it. -->
        <CowDropdown
          v-if="!getInterludeVariant(value).drawsHeading"
          label="Text background"
          size="sm"
          :model-value="textBackgroundLabels[draft.textBackground]"
          :options="Object.values(textBackgroundLabels)"
          @update:model-value="onTextBackground"
        />
        <div class="mt-auto flex justify-end">
          <CowButton
            type="submit"
            variant="primary"
            :disabled="!canSave"
          >
            Save
          </CowButton>
        </div>
      </form>

      <!-- Each change applies straight away, like picking an animation. -->
      <div
        v-else-if="activeSection === 'style'"
        class="min-h-0 flex-1 overflow-y-auto rounded-xl bg-white p-3 shadow-sm ring-1 ring-gray-200/70 dark:bg-[#222838] dark:shadow-none dark:ring-0"
      >
        <InterludeStyleControls
          bare
          :model-value="styleOf()"
          size="sm"
          @update:model-value="$emit('save-style', $event)"
        />
      </div>

      <div
        v-else
        class="min-h-0 flex-1 overflow-y-auto rounded-xl bg-white p-3 shadow-sm ring-1 ring-gray-200/70 dark:bg-[#222838] dark:shadow-none dark:ring-0"
      >
        <div class="grid grid-cols-2 gap-[8.5px]"
    :class="inline ? '' : 'md:grid-cols-4'">
          <button
            v-for="variant in interludeVariants"
            :key="variant.id"
            type="button"
            class="min-w-0 text-left focus-visible:outline-none"
            :aria-pressed="variant.id === value"
            :aria-label="`Use ${variant.name} as background`"
            @click="$emit('select', variant.id)"
            @mouseenter="previewing = variant.id"
            @mouseleave="stopPreview(variant.id)"
            @focus="previewing = variant.id"
            @blur="stopPreview(variant.id)"
          >
            <div
              class="relative w-full overflow-hidden rounded-lg transition-shadow duration-150"
              :class="
                variant.id === value
                  ? 'ring-2 ring-[#E8D1F8]'
                  : 'hover:ring-2 hover:ring-gray-300 dark:hover:ring-white/20'
              "
              style="aspect-ratio: 16 / 9"
            >
              <InterludeView
                :slide="previewSlide(variant.id)"
                :mode="previewing === variant.id ? 'preview' : undefined"
              />
            </div>
            <span
              class="mt-1 block truncate text-[11px] leading-4 text-gray-600 dark:text-[#9BA3B2]"
              :title="variant.best"
            >
              {{ variant.name }}
            </span>
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core"
import type { InterludeSlideData, Slide } from "~/types"
import {
  getInterludeVariant,
  interludeVariants,
} from "~/utils/interlude/engine"
import { interludeModeKey } from "~/utils/interlude/context"
import { defaultInterludeData } from "~/utils/interlude/slide"
import type { InterludeStyle } from "~/components/interlude/InterludeStyleControls.vue"

type SectionKey = "animation" | "texts" | "style"
type PanelSize = { width: number; height: number }
type InterludeTexts = Pick<
  InterludeSlideData,
  "heading" | "subtitle" | "textBackground"
>

const props = defineProps<{
  inline?: boolean
  slide?: Slide
}>()

const emit = defineEmits<{
  (e: "select", variant: string): void
  (e: "save-texts", texts: InterludeTexts): void
  (e: "save-style", style: InterludeStyle): void
  (e: "resize", size: PanelSize): void
  (e: "close"): void
}>()

const slideData = computed(() => ({
  ...defaultInterludeData(),
  ...(props.slide?.data as InterludeSlideData | undefined),
}))
const value = computed(() => slideData.value.variant)

const sections: { key: SectionKey; label: string }[] = [
  { key: "animation", label: "Animation" },
  { key: "texts", label: "Texts" },
  { key: "style", label: "Style" },
]

const headings: Record<SectionKey, string> = {
  animation: "Choose Background Animation",
  texts: "Edit Texts",
  style: "Colour, Size and Speed",
}

const panelSizes: Record<SectionKey, PanelSize> = {
  animation: { width: 753, height: 330 },
  texts: { width: 640, height: 240 },
  style: { width: 640, height: 330 },
}

const mobilePanelSizes: Record<SectionKey, PanelSize> = {
  animation: { width: 9999, height: 460 },
  texts: { width: 9999, height: 380 },
  style: { width: 9999, height: 460 },
}

// Texts are edited as a draft and applied together on Save, so the live slide
// and every teammate see one change rather than one per keystroke.
const textsOf = (): InterludeTexts => ({
  heading: slideData.value.heading,
  subtitle: slideData.value.subtitle,
  textBackground: slideData.value.textBackground,
})
const draft = reactive<InterludeTexts>(textsOf())
const styleOf = (): InterludeStyle => ({
  themeId: slideData.value.themeId,
  color: slideData.value.color,
  tone: slideData.value.tone,
  size: slideData.value.size,
  speed: slideData.value.speed,
})
watch(
  () => props.slide?.id,
  () => Object.assign(draft, textsOf())
)

const textBackgroundLabels: Record<
  InterludeTexts["textBackground"],
  string
> = {
  auto: "Animation default",
  on: "Always on",
  off: "Off",
}

const onTextBackground = (label: string) => {
  const entry = Object.entries(textBackgroundLabels).find(
    ([, text]) => text === label
  )
  if (entry)
    draft.textBackground = entry[0] as InterludeTexts["textBackground"]
}

const canSave = computed(() => {
  if (!draft.heading.trim()) return false
  const saved = textsOf()
  return (
    draft.heading !== saved.heading ||
    draft.subtitle !== saved.subtitle ||
    draft.textBackground !== saved.textBackground
  )
})

const saveTexts = () => {
  if (!canSave.value) return
  emit("save-texts", {
    heading: draft.heading.trim(),
    subtitle: draft.subtitle.trim(),
    textBackground: draft.textBackground,
  })
}

const isNarrowViewport = useMediaQuery("(max-width: 767px)")

const activeSection = ref<SectionKey>("animation")
const activeHeading = computed(() => headings[activeSection.value])

// Thumbnails are still frames, even inside the animated editor. Only the one
// under the pointer (or keyboard focus) animates, so at most one runs at once.
provide(interludeModeKey, "static")
const previewing = ref<string | null>(null)
const stopPreview = (id: string) => {
  if (previewing.value === id) previewing.value = null
}

// Each tile carries this slide's own text, so it previews what the slide would
// actually look like on that animation.
const previewSlide = (variant: string) =>
  ({
    id: `interlude-preview-${variant}`,
    data: { ...slideData.value, id: variant, variant },
  }) as unknown as Slide

watch(
  [activeSection, isNarrowViewport],
  () =>
    emit(
      "resize",
      (isNarrowViewport.value ? mobilePanelSizes : panelSizes)[
        activeSection.value
      ]
    ),
  { immediate: true }
)
</script>
