<template>
  <header class="mobile-editor-header flex shrink-0 items-center gap-1 px-2 text-gray-700 dark:text-[#d5dae3]">
    <UButton
      variant="ghost"
      color="gray"
      class="size-11 shrink-0 justify-center rounded-full"
      aria-label="Close slide editor"
      @click="$emit('close')"
    >
      <CloseIcon class="size-[22px]" aria-hidden="true" />
    </UButton>
    <h2 class="min-w-0 flex-1 text-[17px] font-semibold text-gray-900 dark:text-white">
      <button
        v-if="scripture"
        type="button"
        class="block min-h-11 w-full truncate rounded-lg text-left"
        :aria-expanded="scriptureOpen"
        :aria-label="`${title}, go to scripture`"
        @click="$emit('scripture')"
      >
        {{ title }}
      </button>
      <span v-else class="block truncate">{{ title }}</span>
    </h2>
    <!-- Phones have no Cmd+Z. Redo only shows up once there is something to redo. -->
    <Transition name="history">
      <UButton
        v-if="editing"
        variant="ghost"
        color="gray"
        class="size-11 shrink-0 justify-center rounded-full disabled:opacity-30"
        aria-label="Undo"
        :disabled="!canUndo"
        @click="onHistory($event, 'undo')"
      >
        <UndoIcon class="size-5" aria-hidden="true" />
      </UButton>
    </Transition>
    <Transition name="history">
      <UButton
        v-if="editing && canRedo"
        variant="ghost"
        color="gray"
        class="size-11 shrink-0 justify-center rounded-full"
        aria-label="Redo"
        @click="onHistory($event, 'redo')"
      >
        <RedoIcon class="size-5" aria-hidden="true" />
      </UButton>
    </Transition>
    <CowButton
      v-if="canEdit"
      variant="secondary"
      size="sm"
      class="min-h-11 shrink-0 !gap-2 !px-4 !text-sm"
      :aria-expanded="editing"
      @click="$emit('edit')"
    >
      <UIcon v-if="!editing" name="i-tabler-pencil" class="size-[18px]" aria-hidden="true" />
      {{ editing ? "Done" : "Edit" }}
    </CowButton>
    <slot />
  </header>
</template>

<script setup lang="ts">
import { EASE_OUT, haptic, motionReduced } from "~/utils/motion"

defineProps<{
  title: string
  scripture: boolean
  scriptureOpen: boolean
  canEdit: boolean
  editing: boolean
  canUndo?: boolean
  canRedo?: boolean
}>()

const emit = defineEmits<{
  close: []
  edit: []
  scripture: []
  undo: []
  redo: []
}>()

// The arrow winds back the way it points.
const onHistory = (event: MouseEvent, action: "undo" | "redo") => {
  haptic()
  const icon = (event.currentTarget as HTMLElement | null)?.querySelector("svg")
  if (icon && !motionReduced()) {
    icon.animate(
      [
        { transform: "none" },
        { transform: `rotate(${action === "undo" ? -50 : 50}deg)`, offset: 0.35 },
        { transform: "none" },
      ],
      { duration: 320, easing: EASE_OUT }
    )
  }
  if (action === "undo") emit("undo")
  else emit("redo")
}
</script>

<style scoped>
.mobile-editor-header {
  min-height: calc(60px + env(safe-area-inset-top));
  padding-top: env(safe-area-inset-top);
}
.history-enter-active,
.history-leave-active {
  transition: opacity 0.2s ease, scale 0.24s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.history-enter-from,
.history-leave-to {
  opacity: 0;
  scale: 0.6;
}
@media (prefers-reduced-motion: reduce) {
  .history-enter-from,
  .history-leave-to {
    scale: none;
  }
}
</style>
