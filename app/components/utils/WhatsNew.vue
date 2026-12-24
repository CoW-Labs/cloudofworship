<template>
  <CoWPopover
    v-model:open="open"
    :boundary="boundary"
    :max-width="400"
    :max-height="680"
    fit-content
    :offset="12"
    transition-name="whats-new"
    panel-class="whats-new-panel"
    @update:open="onToggle"
  >
    <CowTooltip text="What's new" placement="bottom" class="hidden md:block" :prevent="open">
      <button
        type="button"
        class="whats-new-bell theme-toggle relative grid h-8 w-8 place-items-center rounded-full bg-gray-100 text-gray-500 hover:text-gray-900 dark:bg-[#171d2b] dark:text-gray-400 dark:hover:text-white"
        :class="{ 'is-open text-gray-900 dark:text-white': open }"
        :aria-label="unseenCount ? `What's new, ${unseenCount} you haven't seen` : 'What\'s new'"
        aria-haspopup="dialog"
        :aria-expanded="open"
      >
        <UIcon name="i-ph-bell-fill" class="whats-new-bell__icon h-4 w-4" />
        <span
          v-if="unseenCount"
          class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-primary-500 ring-2 ring-gray-100 dark:ring-[#111722]"
          aria-hidden="true"
        />
      </button>
    </CowTooltip>

    <!-- The app's modal look: a title row, then cards in a recessed well. -->
    <template #panel="{ close }">
      <div
        class="flex flex-col bg-white text-left dark:bg-[#1b2233]"
        style="max-height: inherit"
        role="dialog"
        aria-label="What's new"
      >
        <div class="flex h-[52px] shrink-0 items-center justify-between pl-5 pr-3">
          <h2 class="text-[15px] font-medium text-gray-700 dark:text-[#e8ebf2]">What's new</h2>
          <button
            type="button"
            class="whats-new-focus grid h-7 w-7 place-items-center rounded-lg text-gray-500 transition-colors hover:bg-black/[0.06] hover:text-gray-900 dark:text-[#9aa3b2] dark:hover:bg-white/[0.08] dark:hover:text-white"
            aria-label="Close"
            @click="close"
          >
            <CloseIcon class="h-4 w-4" />
          </button>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
          <div class="flex flex-col gap-3 pb-3">
            <template v-if="!top">
              <CowSkeleton v-if="loading" variant="block" :count="3" />
              <p v-else class="whats-new-rise px-6 py-10 text-center text-sm text-gray-500 dark:text-[#9aa3b2]">
                Nothing new to show right now.
              </p>
            </template>
            <WhatsNewFeature
              v-if="top"
              :item="top"
              :pinned="isPinned(top)"
              :unseen="unseenOnOpen.includes(top.id)"
              class="whats-new-rise"
              @open="openItem(top)"
            />
            <div
              v-if="others.length"
              class="whats-new-rise overflow-hidden rounded-[14px] bg-[#f1f3f6] dark:bg-[#232b3d]"
              style="--rise: 1"
            >
              <WhatsNewRow
                v-for="(item, index) in others"
                :key="item.id"
                :item="item"
                :unseen="unseenOnOpen.includes(item.id)"
                class="whats-new-rise"
                :style="{ '--rise': index + 2 }"
                @open="openItem(item)"
              />
            </div>
          </div>
        </div>

        <button
          type="button"
          class="whats-new-focus flex h-11 shrink-0 items-center justify-center gap-1.5 border-t border-gray-100 text-sm font-medium text-gray-600 transition-colors hover:text-primary-600 dark:border-white/[0.06] dark:text-[#a7afbd] dark:hover:text-white"
          @click="openChangelog"
        >
          See every update
          <UIcon name="i-ph-arrow-up-right" class="h-3.5 w-3.5" />
        </button>
      </div>
    </template>
  </CoWPopover>
</template>

<script setup lang="ts">
import type { Emitter } from "mitt"
import type { PostHog } from "posthog-js"
import CoWPopover from "~/components/cow/CoWPopover.vue"
import CowSkeleton from "~/components/cow/CowSkeleton.vue"
import CloseIcon from "~/components/svgs/CloseIcon.vue"
import WhatsNewFeature from "~/components/utils/WhatsNewFeature.vue"
import WhatsNewRow from "~/components/utils/WhatsNewRow.vue"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { appWideActions } from "~/utils/constants"
import { CHANGELOG_URL, isPinned, unseenWhatsNew, type WhatsNewItem } from "~/utils/whatsNew"

const SEEN_KEY = "cow_seen_whats_new"

const { $emitter, $posthog } = useNuxtApp()
const emitter = $emitter as Emitter<any>
const authStore = useAuthStore()
const appStore = useAppStore()
const { isGuest } = useGuestMode()
const { checkFlag } = useFeatureFlags()
const { canOpenQuickAction, openQuickAction } = useOpenQuickAction()
const { items: highlights, loading, refresh } = useWhatsNew()

const open = ref(false)
const boundary = shallowRef<HTMLElement | null>(null)

// Flags land after the bar mounts, and checkFlag isn't reactive.
const flagsVersion = ref(0)
const stopFlags = ($posthog as PostHog | undefined)?.onFeatureFlags(() => flagsVersion.value++)

// Whether this church and device can open what an item links to.
const canOpen = ({ type, target }: WhatsNewItem["link"]) => {
  if (type === "external") return /^https:\/\//.test(target)
  // Pillar opens from the bar itself, not from Quick Actions.
  if (target === appWideActions.openPillar) return checkFlag("pillar")
  return canOpenQuickAction(target)
}

const items = computed(() => {
  void flagsVersion.value
  return highlights.value.filter((item) => canOpen(item.link))
})
// A pinned item takes the top spot; otherwise the newest does.
const top = computed(() => items.value.find((item) => isPinned(item)) ?? items.value[0])
const others = computed(() => items.value.filter((item) => item !== top.value))

const seenKey = computed(() =>
  !isGuest.value && authStore.user?._id ? `${SEEN_KEY}:${authStore.user._id}` : null
)
const readSeen = (key: string): string[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) || "[]")
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []
  } catch {
    return []
  }
}
const seenIds = shallowRef<string[]>([])
const unseenOnOpen = ref<string[]>([])
watch(seenKey, (key) => {
  seenIds.value = key ? readSeen(key) : []
  unseenOnOpen.value = []
}, { immediate: true })

// A guest is new to all of it, so nothing is news.
const unseen = computed(() =>
  !seenKey.value || !authStore.user
    ? []
    : unseenWhatsNew(items.value, seenIds.value, authStore.user.createdAt)
)
const unseenCount = computed(() => unseen.value.length)
const markSeen = () => {
  const key = seenKey.value
  if (!key || !unseen.value.length) return
  // Keep the badges visible while the panel is open, including late arrivals.
  const newlySeen = unseen.value.map((item) => item.id)
  unseenOnOpen.value = [...unseenOnOpen.value, ...newlySeen]
  const listed = new Set(highlights.value.map((item) => item.id))
  seenIds.value = [...seenIds.value.filter((id) => listed.has(id)), ...newlySeen]
  try {
    localStorage.setItem(key, JSON.stringify(seenIds.value))
  } catch {
    // The panel still works when browser storage is unavailable.
  }
}

const onToggle = (isOpen: boolean, source = "navbar") => {
  if (!isOpen) return
  usePosthogCapture("WHATS_NEW_OPENED", { source, unseenCount: unseenCount.value })
  unseenOnOpen.value = []
  markSeen()
  void refresh()
}
watch(items, () => {
  if (open.value) markSeen()
})

const openItem = (item: WhatsNewItem) => {
  usePosthogCapture("WHATS_NEW_ITEM_SELECTED", { itemId: item.id, linkType: item.link.type })
  open.value = false
  if (item.link.type === "external") {
    void useOpenExternal(item.link.target)
    return
  }
  const action = item.link.target
  if (action === appWideActions.openPillar && !appStore.currentState.activeSchedule?._id) {
    // Pillar works on the open schedule, so pick one first.
    useGlobalEmit(appWideActions.openScheduleModal)
  } else if (action === appWideActions.openPillar) {
    useGlobalEmit(action, "whats-new")
  } else if (action === appWideActions.openCloud) {
    useGlobalEmit(action)
  } else {
    openQuickAction(action)
  }
}

const openChangelog = () => {
  usePosthogCapture("CHANGELOG_OPENED", { source: "whats-new" })
  open.value = false
  void useOpenExternal(CHANGELOG_URL)
}

const openFromEvent = (source?: string) => {
  if (open.value) return
  open.value = true
  onToggle(true, source === "version-update" ? source : "quick-action")
}

onMounted(() => {
  boundary.value = document.body
  emitter.on(appWideActions.showChangelog, openFromEvent)
})
onBeforeUnmount(() => {
  emitter.off(appWideActions.showChangelog, openFromEvent)
  stopFlags?.()
})
</script>

<style>
/* Not scoped: CoWPopover teleports the panel to <body>. */
body > .whats-new-panel.cow-popover-panel {
  transform-origin: var(--popover-x, 100%) var(--popover-y, 0);
  transition: none;
  will-change: auto;
}

/* Grows out of the bell, and goes back into it a little faster. */
body > .whats-new-panel.whats-new-enter-active {
  transition:
    transform 0.36s cubic-bezier(0.2, 0.7, 0.2, 1),
    opacity 0.14s linear;
}
body > .whats-new-panel.whats-new-leave-active {
  pointer-events: none;
  transition:
    transform 0.2s cubic-bezier(0.5, 0, 0.8, 0.3),
    opacity 0.14s linear 0.06s;
}
body > .whats-new-panel.whats-new-enter-from,
body > .whats-new-panel.whats-new-leave-to {
  opacity: 0;
  transform: scale(0.72);
}

/* The cards land one after another, just behind the panel. */
.whats-new-rise {
  animation: whats-new-rise 0.42s cubic-bezier(0.2, 0.7, 0.2, 1) both;
  animation-delay: calc(60ms + var(--rise, 0) * 40ms);
}
@keyframes whats-new-rise {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
}

/* The bell rings once as it opens. */
.whats-new-bell__icon {
  transform-origin: 50% 10%;
}
.whats-new-bell.is-open .whats-new-bell__icon {
  animation: whats-new-ring 0.6s ease-out;
}
@keyframes whats-new-ring {
  20% { transform: rotate(16deg); }
  45% { transform: rotate(-12deg); }
  70% { transform: rotate(6deg); }
}

.whats-new-bell:focus-visible,
.whats-new-focus:focus-visible {
  outline: 2px solid var(--ds-focus-ring);
  outline-offset: -2px;
}

/* Reduced motion, or the app's own "Reduce visual effects". */
html.cow-reduce-effects body > .whats-new-panel,
html.cow-reduce-effects .whats-new-rise,
html.cow-reduce-effects .whats-new-feature__image,
html.cow-reduce-effects .whats-new-bell__icon {
  animation: none !important;
  transition: none !important;
}
@media (prefers-reduced-motion: reduce) {
  body > .whats-new-panel,
  .whats-new-rise,
  .whats-new-feature__image,
  .whats-new-bell__icon {
    animation: none !important;
    transition: none !important;
  }
}
</style>
