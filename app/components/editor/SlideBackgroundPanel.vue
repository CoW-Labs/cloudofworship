<template>
  <div
    class="slide-background-panel flex flex-col h-full w-full overflow-hidden bg-gray-50 text-gray-800 dark:bg-[#131724] dark:text-[#F8F9FB]"
    :class="inline ? '!bg-transparent' : 'md:flex-row'"
  >
    <CowMobileEditorTabs
      v-if="inline"
      secondary
      class="mb-3"
      label="Background tools"
      :items="mobileSections"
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

    <section
      class="relative min-h-0 min-w-0 flex-1 overflow-y-auto"
      :class="inline ? '' : 'md:h-full md:overflow-hidden'"
    >
      <h3
        v-if="!inline"
        class="static px-3 pt-3 z-10 block text-[12px] font-normal leading-[17px] text-gray-800 dark:text-[#F8F9FB]"
        :class="inline ? '!mx-0' : 'md:absolute md:p-0 md:left-3 md:top-[13px]'"
      >
        {{ activeHeading }}
      </h3>

      <!-- A template's own background in another of the app's colour themes. -->
      <div
        v-if="activeSection === 'theme'"
        class="m-3"
        :class="inline ? '!mx-0' : 'md:m-0 md:absolute md:left-3 md:right-3 md:top-9'"
      >
        <CowThemeSwatches
          :model-value="templateArt?.themeId"
          original-name="Original"
          @update:model-value="$emit('select-theme', $event)"
        />
      </div>

      <template v-else-if="activeSection === 'image'">
        <div
          class="mx-3 mt-2 h-[220px] w-auto overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-gray-200/70 dark:bg-[#222838] dark:shadow-none dark:ring-0"
          :class="inline ? '!mx-0' : 'md:absolute md:left-3 md:top-9 md:m-0 md:h-[268px] md:w-[382px]'"
        >
          <BgImageSelection
            background-panel
            hide-upload
            :value="backgroundValue"
            :value-key="transparentBackground ? undefined : slide?.backgroundImageKey"
            @select="$emit('select', backgroundTypes.image, $event)"
            @loading-change="$emit('loading-change', $event)"
          >
            <template v-if="canSetTransparency" #first-option="{ cancelSelection }">
              <TransparentBackgroundOption
                thumbnail
                :selected="transparentBackground"
                @select="selectTransparentBackground(cancelSelection)"
              />
            </template>
          </BgImageSelection>
        </div>
        <FileDropzone
          background-panel
          class="m-3 h-[110px] w-auto"
          :class="inline ? '!mx-0' : 'md:absolute md:left-[414px] md:top-[14px] md:m-0 md:h-[285px] md:w-[169px]'"
          accept="image/*"
          icon="i-bx-image"
          description="Upload an Image or Drag & Drop here"
          :max-file-size="maxImageSize"
          @change="$emit('upload-files', $event, 'image')"
        />
      </template>

      <template v-else-if="activeSection === 'video'">
        <div
          class="mx-3 mt-2 h-[220px] w-auto overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-gray-200/70 dark:bg-[#222838] dark:shadow-none dark:ring-0"
          :class="inline ? '!mx-0' : 'md:absolute md:left-3 md:top-9 md:m-0 md:h-[268px] md:w-[382px]'"
        >
          <BgVideoSelection
            background-panel
            hide-upload
            :value="backgroundValue"
            :value-key="transparentBackground ? undefined : slide?.backgroundVideoKey"
            @select="$emit('select', backgroundTypes.video, $event)"
            @loading-change="$emit('loading-change', $event)"
          >
            <template v-if="canSetTransparency" #first-option="{ cancelSelection }">
              <TransparentBackgroundOption
                thumbnail
                :selected="transparentBackground"
                @select="selectTransparentBackground(cancelSelection)"
              />
            </template>
          </BgVideoSelection>
        </div>
        <FileDropzone
          background-panel
          class="m-3 h-[110px] w-auto"
          :class="inline ? '!mx-0' : 'md:absolute md:left-[414px] md:top-[14px] md:m-0 md:h-[285px] md:w-[169px]'"
          accept="video/*"
          icon="i-bx-film"
          description="Upload a Video or Drag & Drop here"
          :max-video-file-size="maxVideoSize"
          @change="$emit('upload-files', $event, 'video')"
        />
      </template>

      <template v-else-if="activeSection === 'colour'">
        <div
          v-if="inline"
          class="mb-3 grid shrink-0 grid-cols-3 gap-2.5"
          aria-label="Background colours"
        >
          <button
            v-for="colour in mobileBackgroundColours"
            :key="colour.value"
            type="button"
            class="flex min-h-[52px] items-end rounded-[14px] border-2 border-transparent px-2.5 pb-2 text-left text-[13px] font-medium text-white"
            :style="{ backgroundColor: colour.value }"
            :class="{ '!border-primary-400': slide?.backgroundType === backgroundTypes.solid && slide.background === colour.value }"
            :aria-pressed="slide?.backgroundType === backgroundTypes.solid && slide.background === colour.value"
            @click="$emit('select', backgroundTypes.solid, colour.value)"
          >
            {{ colour.label }}
          </button>
        </div>
        <BgColorSelection
          background-panel
          class="m-3"
          :class="inline ? '!mx-0 mobile-swatches' : 'md:m-0 md:absolute md:left-3 md:top-9'"
          :value="backgroundValue"
          @select="$emit('select', backgroundTypes.solid, $event.color)"
        >
          <template v-if="canSetTransparency" #first-option>
            <TransparentBackgroundOption
              :selected="transparentBackground"
              @select="selectTransparentBackground()"
            />
          </template>
        </BgColorSelection>
      </template>

      <BgGradientSelection
        v-else-if="activeSection === 'gradient'"
        background-panel
        class="m-3"
        :class="inline ? '!mx-0 mobile-swatches' : 'md:m-0 md:absolute md:left-3 md:top-9'"
        :value="backgroundValue"
        @select="$emit('select', backgroundTypes.gradient, $event.gradient)"
      >
        <template v-if="canSetTransparency" #first-option>
          <TransparentBackgroundOption
            :selected="transparentBackground"
            @select="selectTransparentBackground()"
          />
        </template>
      </BgGradientSelection>

      <BgStyle
        v-else
        background-panel
        :transparent-background="canSetTransparency ? transparentBackground : undefined"
        class="m-3"
        :class="inline ? '!mx-0' : 'md:m-0 md:absolute md:left-3 md:right-3 md:top-9'"
        @update:transparent-background="emit('update:transparent-background', $event)"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core"
import type { ExtendedFileT, Slide } from "~/types"
import CowThemeSwatches from "~/components/cow/CowThemeSwatches.vue"
import { slideArt } from "~/utils/templates/themes"

type SectionKey = "theme" | "image" | "video" | "colour" | "gradient" | "style"
type PanelSize = { width: number; height: number }

const props = defineProps<{
  inline?: boolean
  slide?: Slide
  showTransparency?: boolean
}>()

const emit = defineEmits<{
  (
    e: "select",
    type: string,
    data:
      | string
      | { image: string; key?: string }
      | { video: string; key?: string }
  ): void
  (e: "select-theme", themeId: string | null): void
  (e: "loading-change", loading: boolean): void
  (e: "update:transparent-background", enabled: boolean): void
  (e: "upload-files", files: File[], kind: "image" | "video"): void
  (e: "resize", size: PanelSize): void
  (e: "close"): void
}>()

const canSetTransparency = computed(() => props.showTransparency && !!props.slide)
const transparentBackground = computed(
  () => canSetTransparency.value && !!props.slide?.slideStyle?.transparentBackground
)
const backgroundValue = computed(() =>
  transparentBackground.value ? undefined : props.slide?.background
)

const selectTransparentBackground = (cancelSelection?: () => void) => {
  cancelSelection?.()
  emit("update:transparent-background", true)
}

const maxImageSize = computed(() => Infinity)
const maxVideoSize = computed(() => Infinity)

const isAudio = computed(() =>
  (props.slide?.data as ExtendedFileT)?.type?.includes("audio")
)

const { isEnabled: templatesEnabled } = useFeatureFlags("view-slide-templates")
const templateArt = computed(() =>
  templatesEnabled.value ? slideArt(props.slide) : null
)

const sections = computed(() => [
  ...(templateArt.value
    ? [{ key: "theme" as SectionKey, label: "Colour theme" }]
    : []),
  { key: "image" as SectionKey, label: "Add Image" },
  ...(isAudio.value
    ? []
    : [{ key: "video" as SectionKey, label: "Add Video" }]),
  { key: "colour" as SectionKey, label: "Add Colour" },
  { key: "gradient" as SectionKey, label: "Add Gradient" },
  { key: "style" as SectionKey, label: "Background style" },
])

const mobileBackgroundColours = [
  { label: "Green", value: "#3d7a4a" },
  { label: "Purple", value: "#581c87" },
  { label: "Blue", value: "#1e3a8a" },
  { label: "Red", value: "#7f1d1d" },
  { label: "Slate", value: "#334155" },
  { label: "Black", value: "#050505" },
]
const mobileLabels: Record<SectionKey, string> = {
  theme: "Theme", image: "Image", video: "Video",
  colour: "Colour", gradient: "Gradient", style: "Style",
}
const mobileSections = computed(() => sections.value.map(({ key }) => ({ label: mobileLabels[key] })))

const headings: Record<SectionKey, string> = {
  theme: "Pick a Colour Theme",
  image: "Add Background Image",
  video: "Add Background Video",
  colour: "Add Background Colour",
  gradient: "Add Background Gradient",
  style: "Adjust Style",
}

// Desktop sizes. The panel lays its pieces out at fixed offsets side by side,
// so these are the box that layout needs.
const panelSizes: Record<SectionKey, PanelSize> = {
  // Tall enough for all six sections in the menu beside it.
  theme: { width: 640, height: 220 },
  image: { width: 753, height: 314 },
  video: { width: 753, height: 314 },
  colour: { width: 401, height: props.showTransparency ? 234 : 200 },
  gradient: { width: 401, height: props.showTransparency ? 234 : 200 },
  style: { width: 440, height: props.showTransparency ? 240 : 192 },
}

const initialSection = (): SectionKey => {
  if (templateArt.value) return "theme"
  switch (props.slide?.backgroundType) {
    case backgroundTypes.video:
      return isAudio.value ? "image" : "video"
    case backgroundTypes.solid:
      return "colour"
    case backgroundTypes.gradient:
      return "gradient"
    default:
      return "image"
  }
}

// Mobile stacks the same pieces instead, which needs a different box: taller
// (the picker and its dropzone sit one above the other rather than beside each
// other) and as wide as the screen allows rather than a desktop panel's 401px.
// CoWPopover fixes the popover to whatever height it is given, so these are
// sized to the stacked content — asking for a flat, generous height instead
// just reserves dead space under the swatches.
const mobilePanelSizes: Record<SectionKey, PanelSize> = {
  theme: { width: 9999, height: 280 },
  image: { width: 9999, height: 430 },
  video: { width: 9999, height: 430 },
  colour: { width: 9999, height: 300 },
  gradient: { width: 9999, height: 300 },
  style: { width: 9999, height: 250 },
}

const isNarrowViewport = useMediaQuery("(max-width: 767px)")

const activeSection = ref<SectionKey>(initialSection())
// A photo picked for the slide ends its template's art, and the section with it.
watch(templateArt, (art) => {
  if (!art && activeSection.value === "theme") activeSection.value = "image"
})
const activeHeading = computed(() => headings[activeSection.value])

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

<style scoped>
/* Phone: the swatches span the panel, six to a row, with "Transparent" on a
   row of its own so no swatch is left over. */
.mobile-swatches {
  width: 100%;
  height: auto;
  grid-auto-rows: auto;
}
.mobile-swatches :deep(button) {
  width: 100%;
  height: 28px;
}
.mobile-swatches :deep(.transparent-background-option) {
  grid-column: 1 / -1;
}
.mobile-swatches :deep(.transparent-background-option)::after {
  content: "Transparent";
  border-radius: 9999px;
  background: rgba(0, 0, 0, 0.7);
  padding: 2px 10px;
  color: white;
  font-size: 12px;
  font-weight: 600;
}
</style>
