<template>
  <!-- An `inline` sheet stays in the page, so the bottom action bar and the
       app navbar it is laid out between keep their place and the sheet reads as
       a tab rather than something stacked over the app. -->
  <Teleport to="body" :disabled="inline">
    <Transition
      :name="fitViewport ? 'sheet-rise' : 'fade-sm'"
      @before-enter="setSheetInert($event, false)"
      @before-leave="setSheetInert($event, true)"
    >
      <div
        v-if="modelValue || keepMounted"
        v-show="modelValue"
        class="mobile-sheet flex flex-col bg-gray-100 dark:bg-[#111722]"
        :class="inline ? 'absolute inset-0 z-30' : 'fixed inset-0 z-40'"
        :style="sheetStyle"
        role="dialog"
        :inert="!modelValue"
        aria-modal="true"
        :aria-label="title"
      >
        <!-- HEADER — mirrors AppSection's heading row (same type scale and
             muted colour) so a sheet reads as the same kind of surface as the
             panels it replaces on desktop. -->
        <header
          v-if="!headerless"
          class="sheet-header flex items-center gap-2 shrink-0 px-4 pb-3 border-b border-white/80 dark:border-[#202838] bg-white dark:bg-[#171d2b]"
          :style="{ paddingTop: headerPaddingTop }"
        >
          <button
            type="button"
            class="close-btn -ml-2 p-2 rounded-lg text-gray-700 dark:text-[#a7afbd] hover:bg-gray-100 dark:hover:bg-[#222938] transition-colors"
            aria-label="Close"
            @click="close"
          >
            <CloseIcon class="w-5 h-5" />
          </button>
          <h2
            class="font-medium text-sm text-gray-700 dark:text-[#a7afbd] truncate min-w-0 flex-1"
          >
            {{ title }}
          </h2>
          <slot name="header-actions" />
        </header>

        <!-- BODY — owns no padding of its own. The panels dropped in here
             (QuickActions, SchedulesList) already carry an AppSection with its
             own chrome, and double padding would inset them twice. -->
        <div
          class="sheet-body flex-1 min-h-0 overflow-hidden"
          :class="inline || fitViewport ? '' : 'p-2'"
        >
          <slot />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { escapePriority } from "~/composables/useEscapeKey"

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title: string
    /**
     * Renders in place of the page content instead of over the whole viewport,
     * so the action bar under it and the navbar above it stay on screen. Used
     * by the mobile route's tabs (Quick Actions, Live, Schedules), which are
     * places you switch between rather than things layered over the grid.
     */
    inline?: boolean
    /** Drops the title/close row. A tab does not need either: the bar it was
     * opened from is still on screen and still says where you are. */
    headerless?: boolean
    /**
     * Full-viewport sheet that stops below the app navbar rather than covering
     * it, so the way out of the app is never hidden behind the sheet.
     */
    belowNavbar?: boolean
    /** Lets a full-screen editor follow the viewport when the keyboard opens. */
    fitViewport?: boolean
    /**
     * Keeps the sheet in the DOM while it is closed (hidden with `v-show`
     * instead of torn down). For sheets whose contents own something that must
     * outlive the sheet being dismissed — the transcription session's
     * microphone, in particular, which its panel stops on unmount.
     */
    keepMounted?: boolean
  }>(),
  { inline: false, headerless: false, belowNavbar: false, keepMounted: false }
)

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void
}>()

const close = () => emit("update:modelValue", false)
const setSheetInert = (element: Element, inert: boolean) => {
  ;(element as HTMLElement).inert = inert
}

// Registered once for the life of the component rather than on open, so the
// sheet never has to be re-created to re-enter the stack. Returning false while
// closed lets the press fall through to whatever is underneath, which is the
// contract the shared stack expects.
useEscapeKey(
  () => {
    if (!props.modelValue) return false
    close()
    return true
  },
  { priority: escapePriority.modal }
)

// A sheet covers the whole viewport, so the page behind it must not scroll with
// it — on iOS that shows up as the sheet's own scroll "handing off" to the page
// and dragging the address bar around mid-list.
watch(
  () => props.modelValue,
  (open) => {
    if (typeof document === "undefined") return
    document.body.style.overflow = open ? "hidden" : ""
    if (open) measureNavbar()
  }
)

// `belowNavbar` is measured rather than hard-coded: the navbar is 50px tall but
// drops to 42px on short viewports, and on a notched phone it sits below the
// safe-area inset as well. Its bottom edge is the one number that covers both.
const navbarOffset = ref<number>(0)
const measureNavbar = () => {
  if (typeof document === "undefined" || !props.belowNavbar) return
  nextTick(() => {
    const navbar = document.querySelector(".navbar-ctn")
    navbarOffset.value = navbar?.getBoundingClientRect().bottom ?? 0
  })
}

// Only a full-screen sheet owns the top of the viewport. An `inline` one sits
// inside the page, below a navbar the `app` layout has already padded by the
// safe-area inset, so repeating the inset here would open a second notch-sized
// gap under the navbar.
const headerPaddingTop = computed(() =>
  props.inline ? "0.75rem" : "max(0.75rem, env(safe-area-inset-top))"
)

const viewport = ref<{ height: number; top: number }>()
const updateViewport = () => {
  const visual = window.visualViewport
  if (!visual || visual.scale !== 1) {
    viewport.value = undefined
    return
  }
  viewport.value = { height: visual.height, top: visual.offsetTop }
}
if (props.fitViewport) {
  onMounted(() => {
    updateViewport()
    window.visualViewport?.addEventListener("resize", updateViewport)
    window.visualViewport?.addEventListener("scroll", updateViewport)
  })
  onUnmounted(() => {
    window.visualViewport?.removeEventListener("resize", updateViewport)
    window.visualViewport?.removeEventListener("scroll", updateViewport)
  })
}
const sheetStyle = computed(() => {
  if (props.fitViewport && viewport.value) {
    return { top: `${viewport.value.top}px`, height: `${viewport.value.height}px`, bottom: "auto" }
  }
  return props.belowNavbar && navbarOffset.value > 0
    ? { top: `${navbarOffset.value}px` }
    : undefined
})

onUnmounted(() => {
  if (typeof document !== "undefined") document.body.style.overflow = ""
})
</script>

<style scoped>
.mobile-sheet.fade-sm-leave-active,
.mobile-sheet.sheet-rise-leave-active {
  pointer-events: none;
}
/* The editor comes up from the grid and drops back into it. */
.mobile-sheet.sheet-rise-enter-active {
  transition: opacity 0.2s ease, transform 0.34s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.mobile-sheet.sheet-rise-leave-active {
  transition: opacity 0.18s ease, transform 0.2s ease-in;
}
.mobile-sheet.sheet-rise-enter-from,
.mobile-sheet.sheet-rise-leave-to {
  opacity: 0;
  transform: translateY(40px);
}
@media (prefers-reduced-motion: reduce) {
  .mobile-sheet.sheet-rise-enter-from,
  .mobile-sheet.sheet-rise-leave-to {
    transform: none;
  }
}
</style>
