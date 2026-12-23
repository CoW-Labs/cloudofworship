<template>
  <div>
    <!-- The controls, written once: shown in an accordion, or bare where a
         panel section already gives them a heading. -->
    <DefineControls>
      <div class="interlude-style-controls flex flex-col gap-4">
        <!-- Curated colour themes. Each recolours whichever animation is
             picked and keeps its light and shade, so any theme suits any
             animation. The first cell leaves the animation's own colours. -->
        <div>
          <p class="mb-1.5 text-[12px] leading-[17px] text-gray-500 dark:text-[#9BA3B2]">
            Colours
          </p>
          <CowThemeSwatches
            :model-value="modelValue.themeId"
            original-name="Animation's own"
            :custom-colour="legacyColour"
            @update:model-value="pickTheme"
          />
        </div>

        <CowDropdown
          label="Light / dark"
          :size="size"
          :model-value="toneLabels[modelValue.tone ?? 'mix']"
          :options="Object.values(toneLabels)"
          @update:model-value="onTone"
        />

        <div v-for="slider in sliders" :key="slider.key">
          <div
            class="mb-1.5 flex items-center justify-between text-[12px] leading-[17px] text-gray-500 dark:text-[#9BA3B2]"
          >
            <span>{{ slider.label }}</span>
            <span class="tabular-nums">{{ slider.format(local[slider.key]) }}</span>
          </div>
          <CoWSlider
            v-model="local[slider.key]"
            :min="slider.range.min"
            :max="slider.range.max"
            :aria-label="`Animation ${slider.label.toLowerCase()}`"
          />
        </div>
      </div>
    </DefineControls>

    <ReuseControls v-if="bare" />
    <CowAccordion
      v-else
      :items="[
        {
          label: 'Colour, size and speed',
          description: summary,
          slot: 'style',
        },
      ]"
    >
      <template #style>
        <ReuseControls />
      </template>
    </CowAccordion>
  </div>
</template>

<script setup lang="ts">
import { createReusableTemplate, watchDebounced } from "@vueuse/core"

const [DefineControls, ReuseControls] = createReusableTemplate()
import type { InterludeSlideData } from "~/types"
import CowThemeSwatches from "~/components/cow/CowThemeSwatches.vue"
import {
  INTERLUDE_SIZE,
  INTERLUDE_SPEED,
  interludeScale,
} from "~/utils/interlude/engine"
import { getInterludeTheme } from "~/utils/interlude/themes"

export type InterludeStyle = Pick<
  InterludeSlideData,
  "themeId" | "color" | "tone" | "size" | "speed"
>

const props = defineProps<{
  modelValue: InterludeStyle
  size?: "md" | "sm"
  /** Without the "Colour, size and speed" accordion around the controls. */
  bare?: boolean
}>()

const emit = defineEmits<{
  (e: "update:modelValue", value: InterludeStyle): void
}>()

const toneLabels: Record<NonNullable<InterludeStyle["tone"]>, string> = {
  mix: "Light and dark",
  light: "Light only",
  dark: "Dark only",
}


const percent = (v: number) => `${Math.round(v * 100)}%`
const times = (v: number) => `${+v.toFixed(2)}×`
const sliders = [
  { key: "size", label: "Size", range: INTERLUDE_SIZE, format: percent },
  { key: "speed", label: "Speed", range: INTERLUDE_SPEED, format: times },
] as const

const update = (patch: Partial<InterludeStyle>) =>
  emit("update:modelValue", { ...props.modelValue, ...patch })

// Sliders move a local copy and save once the drag settles, so the live slide
// and teammates get one update rather than one per step.
const scalesOf = () => ({
  size: interludeScale(props.modelValue.size, INTERLUDE_SIZE),
  speed: interludeScale(props.modelValue.speed, INTERLUDE_SPEED),
})
const local = reactive(scalesOf())
watch(
  () => [props.modelValue.size, props.modelValue.speed],
  () => Object.assign(local, scalesOf())
)
watchDebounced(
  () => ({ ...local }),
  (next) => {
    const saved = scalesOf()
    if (next.size !== saved.size || next.speed !== saved.speed) update(next)
  },
  { debounce: 250 }
)

// A slide saved with the old single colour keeps it, shown as its own cell
// until another is picked.
const legacyColour = computed(() =>
  !props.modelValue.themeId && props.modelValue.color
    ? props.modelValue.color
    : null
)

const pickTheme = (themeId: string | null) => {
  update({ themeId, color: null })
  usePosthogCapture("INTERLUDE_THEME_CHANGED", { themeId: themeId ?? "default" })
}

const summary = computed(() => {
  const parts: string[] = []
  const theme = getInterludeTheme(props.modelValue.themeId)
  if (theme) parts.push(theme.name)
  else if (legacyColour.value) parts.push("Custom colour")
  const tone = props.modelValue.tone ?? "mix"
  if (tone !== "mix") parts.push(toneLabels[tone])
  const { size, speed } = scalesOf()
  if (size !== INTERLUDE_SIZE.default) parts.push(`Size ${percent(size)}`)
  if (speed !== INTERLUDE_SPEED.default) parts.push(`Speed ${times(speed)}`)
  return parts.join(" · ") || "Animation default"
})

const onTone = (label: string) => {
  const entry = Object.entries(toneLabels).find(([, text]) => text === label)
  if (entry) update({ tone: entry[0] as InterludeStyle["tone"] })
}

</script>
