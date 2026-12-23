<template>
  <div
    class="verse-switch button-group bg-white dark:bg-[#171d2b] rounded-full flex items-center gap-1 relative text-gray-700 dark:text-[#d5dae3]"
    :class="inline ? 'inline-verse-input min-w-0 flex-1' : 'ml-2 h-[34px] px-1'"
  >
    <CowTooltip v-if="!inline" text="Previous verse" :shortcut="shortcutIds.previousVerse">
      <UButton
        variant="ghost"
        color="gray"
        class="p-1 rounded-full text-gray-500 dark:text-[#7d8695]"
        icon="i-bx-chevron-left"
        @click="$emit('previous-verse')"
      />
    </CowTooltip>
    <div v-if="!inline" class="w-px h-4 bg-gray-200 dark:bg-white/10"></div>
    <UInput
      placeholder="Verse"
      aria-label="Scripture reference"
      size="xs"
      variant="none"
      id="bible-verse-input"
      :model-value="modelValue"
      autocomplete="off"
      :icon="inline ? 'i-tabler-search' : undefined"
      :enterkeyhint="inline ? 'go' : undefined"
      :inputClass="`bg-transparent border-0 shadow-none outline-none text-center text-gray-800 dark:text-white transition-all ${
        modelValue?.length > 20 ? 'px-1' : ''
      }`"
      :style="inline ? { width: '100%' } : `width: ${
        slide?.type === slideTypes.bible
          ? (modelValue?.replaceAll(' ', '').length || 10) + 3
          : (modelValue?.length || 10) + 2
      }ch`"
      @update:model-value="$emit('update:modelValue', $event)"
      @focus=";($event.target as HTMLInputElement).select()"
      @keydown.tab.prevent="$emit('predict', $event.target)"
      @keydown.arrow-right.prevent="$emit('predict', $event.target)"
      @keydown.enter="
        $emit('goto-verse')
        ;($event.target as HTMLInputElement).blur()
      "
      @keydown="
        (e: KeyboardEvent) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
            e.preventDefault()
            $emit('take-live')
          }
        }
      "
    />
    <div v-if="!inline" class="w-px h-4 bg-gray-200 dark:bg-white/10"></div>
    <CowTooltip v-if="!inline" text="Next verse" :shortcut="shortcutIds.nextVerse">
      <UButton
        variant="ghost"
        color="gray"
        class="p-1 rounded-full text-gray-500 dark:text-[#7d8695]"
        icon="i-bx-chevron-right"
        @click="$emit('next-verse')"
      />
    </CowTooltip>
  </div>
</template>

<script setup lang="ts">
import type { Slide } from "~/types"

defineProps<{
  // Current verse label (e.g. "John 3:16"). The parent owns this state since
  // it's shared with sibling pickers (GotoScripture, PreviewVerses, BibleAutoComplete).
  modelValue: string
  inline?: boolean
  // Only read for the input's width formula (Bible refs vs song/hymn verse labels).
  slide?: Slide
}>()

defineEmits<{
  (e: "update:modelValue", value: string): void
  (e: "previous-verse"): void
  (e: "next-verse"): void
  (e: "goto-verse"): void
  (e: "take-live"): void
  (e: "predict", target: EventTarget | null): void
}>()
</script>

<style scoped>
/* On the phone it has to read as a field you can type in. */
.inline-verse-input {
  background: var(--cow-m-surface);
}
.inline-verse-input:focus-within {
  box-shadow: 0 0 0 2px #9333ea;
}
.inline-verse-input :deep(input) {
  min-height: 44px;
  max-width: 100%;
  font-size: 16px;
}

/* The input's width is set inline, in `ch`, from the length of the reference it
   holds — "1 Thessalonians 5:23" asks for 21ch. That is fine in the desktop
   toolbar and ruinous on a phone: measured at 375px it took 223px of the 241px
   control strip, so the Bible version, Scripture and Background controls all
   started off-screen behind a scroll nobody would guess was there.
   `max-width` overrides the inline width without touching the sizing logic. */
@media (max-width: 767px) {
  .verse-switch:not(.inline-verse-input) :deep(input) {
    max-width: 9ch;
  }
}
</style>
