<template>
  <div ref="triggerRef" class="inline-flex">
    <UButton
      size="xs"
      variant="ghost"
      color="gray"
      :class="['p-1', triggerClass]"
      :aria-label="triggerLabel"
      :aria-expanded="mobile ? open : undefined"
      @click.stop="toggle"
    >
      <UIcon v-if="mobile" name="i-tabler-dots-vertical" class="size-[22px] text-gray-700 dark:text-[#d5dae3]" aria-hidden="true" />
      <MoreIcon
        v-else
        :class="['w-5 h-5', iconClass || 'text-gray-500 dark:text-[#9aa3b2]']"
      />
    </UButton>

    <Teleport to="body">
      <div
        v-if="open"
        class="fixed inset-0 z-50"
        :class="{ 'pointer-events-none': suppressed }"
        @click="!suppressed && close()"
        @contextmenu.prevent="!suppressed && close()"
      />
      <Transition name="more-modal">
        <div
          v-if="open"
          ref="panelRef"
          class="more-modal fixed z-50 flex flex-col shadow-lg"
          :class="[
            flipped ? 'more-modal--up' : 'more-modal--down',
            { 'more-modal--mobile': mobile },
            { 'opacity-0 pointer-events-none': suppressed },
            flush
              ? 'more-modal--flush min-w-[158px] rounded-xl overflow-hidden bg-white dark:bg-[#131724] ring-1 ring-gray-100 dark:ring-[#0d0f1a]'
              : 'p-2 gap-1 min-w-[120px] rounded-lg bg-white dark:bg-[#222938]',
          ]"
          :style="panelStyle"
        >
          <slot :close="close" />
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
<script setup lang="ts">
import MoreIcon from "~/components/svgs/MoreIcon.vue"
import { escapePriority } from "~/composables/useEscapeKey"

const props = defineProps<{
  mobile?: boolean
  triggerLabel?: string
  // Full-bleed rows separated by dividers, instead of padded, spaced buttons
  flush?: boolean
  triggerClass?: string
  iconClass?: string
}>()

const emit = defineEmits(["update:open"])

const open = ref(false)
const flipped = ref(false)
// A row can open a modal (ConfirmDialog) that renders *under* this teleported
// menu when the menu itself lives inside a modal — stand down while it's open.
const suppressed = ref(false)
provide("more-actions-menu", {
  suppress: (value: boolean) => (suppressed.value = value),
})
const triggerRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})

const stopListeningForScroll = () => {
  window.removeEventListener("scroll", handleScroll, true)
}

const startListeningForScroll = () => {
  window.addEventListener("scroll", handleScroll, true)
}

// The desktop app zooms with native webview zoom (see useZoom), so the trigger
// rect and the fixed position written here share units at any zoom level.
const openMenu = async () => {
  const rect = triggerRef.value?.getBoundingClientRect()
  // Anchored by its right edge so `transform` stays free for the open animation
  if (rect) {
    flipped.value = false
    panelStyle.value = {
      top: `${rect.bottom + 4}px`,
      right: `${window.innerWidth - rect.right}px`,
    }
  }
  if (props.mobile && rect) {
    const viewport = window.visualViewport
    const top = viewport?.offsetTop ?? 0
    const bottom = top + (viewport?.height ?? window.innerHeight)
    const below = bottom - rect.bottom - 12
    const above = rect.top - top - 12
    flipped.value = below < 220 && above > below
    panelStyle.value = {
      right: `${window.innerWidth - rect.right}px`,
      ...(flipped.value
        ? { bottom: `${window.innerHeight - rect.top + 4}px` }
        : { top: `${rect.bottom + 4}px` }),
      maxHeight: `${Math.max(0, flipped.value ? above : below)}px`,
    }
  }
  open.value = true
  startListeningForScroll()
  emit("update:open", true)

  // Flip above the trigger when the panel would run past the viewport bottom.
  if (props.mobile) return
  await nextTick()
  const panelHeight = panelRef.value?.getBoundingClientRect().height
  if (rect && panelHeight && rect.bottom + 4 + panelHeight > window.innerHeight - 8) {
    flipped.value = true
    panelStyle.value = {
      top: `${Math.max(8, rect.top - 4 - panelHeight)}px`,
      right: `${window.innerWidth - rect.right}px`,
    }
  }
}

const close = () => {
  if (!open.value) return
  open.value = false
  stopListeningForScroll()
  emit("update:open", false)
}

const toggle = () => {
  open.value ? close() : openMenu()
}

// Escape closes the menu. Suppressed while a row's own dialog is open, so that
// press dismisses the dialog instead.
useEscapeKey(
  () => {
    if (!open.value || suppressed.value) return false
    close()
    return true
  },
  { priority: escapePriority.popover }
)

// Close instead of tracking scroll offsets — avoids the menu drifting out of
// sync with its trigger when the (often virtualized) list underneath it scrolls.
const handleScroll = (event: Event) => {
  if (props.mobile && event.target instanceof Node && panelRef.value?.contains(event.target)) return
  // Closing unmounts the row's dialog, so a scroll while it is open (the
  // modal's own scroll lock, a list re-layout) must not take it down.
  if (suppressed.value) return
  close()
}

onUnmounted(() => {
  stopListeningForScroll()
})

defineExpose({ close, open: openMenu })
</script>

<!-- Not scoped: the panel is teleported and its rows come from the parent's slot -->
<style>
/* A phone's menu looks like the slide card's. It only scrolls, and its rows
   are tall enough to tap. */
.more-modal.more-modal--mobile {
  width: 210px;
  max-width: calc(100vw - 1rem);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.more-modal--mobile.more-modal--flush > button,
.more-modal--mobile.more-modal--flush > * > button {
  min-height: 44px;
  flex-shrink: 0;
}

/* Expand out of the corner nearest the trigger */
.more-modal--down {
  transform-origin: top right;
}

.more-modal--up {
  transform-origin: bottom right;
}

.more-modal-enter-active {
  transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform, opacity;
}

.more-modal-leave-active {
  transition: transform 0.16s cubic-bezier(0.4, 0, 1, 1),
    opacity 0.14s cubic-bezier(0.4, 0, 1, 1);
  will-change: transform, opacity;
}

.more-modal-enter-from,
.more-modal-leave-to {
  opacity: 0;
  transform: scale(0.9);
}

.more-modal-enter-to,
.more-modal-leave-from {
  opacity: 1;
  transform: scale(1);
}

@media (prefers-reduced-motion: reduce) {
  .more-modal-enter-active,
  .more-modal-leave-active {
    transition: opacity 0.1s linear;
  }

  .more-modal-enter-from,
  .more-modal-leave-to {
    transform: none;
  }
}

.more-modal--flush > * {
  width: 100%;
}

.more-modal--flush > * + * {
  border-top: 1px solid rgb(243 244 246);
}

:is(html.dark .more-modal--flush, .more-modal--flush.dark) > * + * {
  border-top-color: #0d0f1a;
}

/* Uniform rows, whether the item is a bare button or one wrapped by ConfirmDialog */
.more-modal--flush > button,
.more-modal--flush > * > button {
  width: 100%;
  height: 2.25rem;
  justify-content: flex-start;
  padding: 0 1rem;
  border-radius: 0;
  font-size: 0.75rem;
  font-weight: 400;
  color: #4b5563;
}

:is(html.dark .more-modal--flush, .more-modal--flush.dark) > button,
:is(html.dark .more-modal--flush, .more-modal--flush.dark) > * > button {
  color: #9ba3b2;
}

.more-modal--flush > button:hover,
.more-modal--flush > * > button:hover {
  background-color: #f3f4f6;
}

:is(html.dark .more-modal--flush, .more-modal--flush.dark) > button:hover,
:is(html.dark .more-modal--flush, .more-modal--flush.dark) > * > button:hover {
  background-color: #2b3140;
}

.more-modal--flush > button:disabled,
.more-modal--flush > * > button:disabled {
  opacity: 0.5;
}

.more-modal--flush > button:disabled:hover,
.more-modal--flush > * > button:disabled:hover {
  background-color: transparent;
}

/* Destructive rows keep their red text (beats the row rule on specificity) */
.more-modal--flush .more-item-danger,
:is(html.dark .more-modal--flush, .more-modal--flush.dark) .more-item-danger {
  color: #ef4444;
}
</style>
