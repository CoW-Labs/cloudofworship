<template>
  <!-- The app's colour themes. Interludes and slide templates share them, so a
       whole service can wear one. The first cell leaves the original colours. -->
  <div
    role="group"
    aria-label="Colour theme"
    class="grid grid-cols-3 gap-2 sm:grid-cols-4"
  >
    <button
      v-for="option in options"
      :key="option.key"
      type="button"
      class="group min-w-0 rounded-xl p-1.5 text-left ring-1 transition-shadow"
      :class="
        option.selected
          ? 'bg-white ring-2 ring-primary-500 dark:bg-[#222838]'
          : 'bg-white/70 ring-gray-200 hover:ring-gray-300 dark:bg-[#222838] dark:ring-white/10 dark:hover:ring-white/20'
      "
      :aria-pressed="option.selected"
      :aria-label="`${option.name} colours`"
      @click="pick(option)"
    >
      <span class="flex h-7 w-full overflow-hidden rounded-md">
        <span v-if="!option.colors.length" class="swatch--empty h-full w-full" />
        <span
          v-for="(colour, i) in option.colors"
          :key="i"
          class="h-full flex-1"
          :style="{ backgroundColor: colour }"
        />
      </span>
      <span
        class="mt-1 block truncate px-0.5 text-[11px] leading-4 text-gray-700 dark:text-[#d4d9e3]"
      >
        {{ option.name }}
      </span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { interludeThemes } from "~/utils/interlude/themes"

const props = defineProps<{
  /** The theme picked, or null for the original colours. */
  modelValue?: string | null
  /** What the first cell, the original colours, is called. */
  originalName: string
  /** A single colour an older interlude was saved with, shown as its own cell. */
  customColour?: string | null
}>()

const emit = defineEmits<{
  (e: "update:modelValue", value: string | null): void
}>()

const options = computed(() => [
  {
    key: "original",
    id: null as string | null,
    name: props.originalName,
    colors: [] as string[],
    selected: !props.modelValue && !props.customColour,
  },
  ...(props.customColour
    ? [
        {
          key: "custom",
          id: null as string | null,
          name: "Custom colour",
          colors: [props.customColour],
          selected: true,
        },
      ]
    : []),
  ...interludeThemes.map((theme) => ({
    key: theme.id,
    id: theme.id as string | null,
    name: theme.name,
    colors: [...theme.colors] as string[],
    selected: props.modelValue === theme.id,
  })),
])

const pick = (option: { id: string | null; selected: boolean }) => {
  if (!option.selected) emit("update:modelValue", option.id)
}
</script>

<style scoped>
/* No colour yet: a diagonal slash, like an empty swatch. */
.swatch--empty {
  background: linear-gradient(
      to top right,
      transparent calc(50% - 1px),
      #ef4444 calc(50% - 1px),
      #ef4444 calc(50% + 1px),
      transparent calc(50% + 1px)
    ),
    #ffffff;
}
</style>
