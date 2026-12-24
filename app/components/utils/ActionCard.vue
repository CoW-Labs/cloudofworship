<template>
  <div
    ref="cardRow"
    class="action-card-row group relative"
    :class="
      compact
        ? 'border-t first:border-t-0 border-white/80 dark:border-[#171d2b]'
        : ''
    "
    @mouseenter="isCardHovered = true"
    @mouseleave="isCardHovered = false"
  >
    <button
      type="button"
      :aria-expanded="expanded"
      :aria-pressed="selected"
      class="action-card flex items-center gap-3 transition-colors cursor-pointer text-left w-[100%]"
      :class="[
        { 'pointer-events-none opacity-30': isActionDisabled },
        { 'pointer-events-none opacity-70': isFetchingSong },
        compact
          ? 'min-h-[54px] px-3 py-2.5 hover:bg-white/55 dark:hover:bg-[#2b3242]/60'
          : 'p-4 items-start rounded-lg hover:bg-white dark:hover:bg-[#2b3242]',
      ]"
      @click="handleActionClick"
    >
      <div
        class="icon-ctn relative shrink-0 text-gray-800 dark:text-[#a7afbd] group-hover:text-primary dark:group-hover:text-[#d5dae3] transition-colors"
        :class="{ 'mt-0.5': !compact, 'thin-action-icons': thinIcons }"
      >
        <div
          v-for="layer in actionIconLayers"
          :key="layer"
          :class="{ 'solid-action-icon text-gray-800 dark:text-inherit': layer === 'hover' }"
          aria-hidden="true"
        >
          <UIcon
            v-if="isFetchingSong"
            name="i-bx-loader-alt"
            class="block w-5 h-5 animate-spin text-primary"
          />
          <component :is="iconOverride" v-else-if="iconOverride" class="w-5 h-5" />
          <RecentClockIcon v-else-if="action?.recentSearch" class="w-5 h-5" />
          <UIcon
            v-else-if="thinActionIcon"
            :name="thinActionIcon"
            class="block w-5 h-5"
            dynamic
          />
          <component
            :is="customIconComponent"
            v-else-if="customIconComponent"
            class="w-5 h-5"
          />
          <IconWrapper
            v-else
            :name="action?.icon"
            :size="thinIcons ? '5' : undefined"
          />
        </div>
        <IconWrapper
          v-if="showTeamsBadge"
          name="i-bxs-award"
          class="inline-flex w-4 h-4 text-xs -bottom-1.5 -right-2 text-[#FF8980] absolute"
        />
      </div>
      <div class="texts min-w-0">
        <h4
          v-if="action?.searchableOnly"
          class="truncate text-gray-800 dark:text-[#a7afbd]"
          :class="compact ? 'text-sm font-medium' : 'text-base'"
        >
          <span class="font-light italic pr-1 capitalize">
            {{ action?.type || "Action" }}:
          </span>
          <span class="font-semibold">
            {{ action?.name || "" }}
            <span v-if="action?.type === slideTypes.bible">{{
              action?.bibleChapterAndVerse || ""
            }}</span>
          </span>
        </h4>
        <h4
          v-else
          class="flex items-center gap-1.5 font-medium text-sm text-gray-800 dark:text-[#a7afbd]"
        >
          <span :class="selected !== undefined ? 'break-words' : 'truncate'">{{ action?.name || "" }}</span>
          <span
            v-if="showNewBadge"
            class="shrink-0 text-[9px] font-bold leading-none tracking-wide bg-primary-500 text-white rounded px-1.5 py-[3px]"
          >
            NEW
          </span>
          <span
            v-if="action?.beta"
            class="shrink-0 text-[9px] font-bold leading-none tracking-wide border border-primary-500 text-primary-600 dark:text-primary-400 rounded px-1.5 py-[2px]"
          >
            BETA
          </span>
        </h4>
        <p
          v-if="!compact || showSubtext || matchedLine"
          class="font-light mt-1 text-gray-500 dark:text-[#7d8695]"
          :class="compact ? 'text-xs mt-0.5 truncate' : 'text-xs'"
        >
          <span
            v-if="matchedLine"
            class="italic"
            v-html="highlightText(matchedLine, highlightQuery || '')"
          />
          <slot v-else name="desc">{{ action?.desc || "" }}</slot>
        </p>
      </div>
      <UIcon
        v-if="hasSongTranslation"
        name="i-ph-translate"
        class="shrink-0 ml-auto self-end w-4 h-4 text-primary"
        title="Has a translation"
      />
    </button>

    <div
      v-if="$slots.actions"
      class="actions flex items-center absolute right-2"
      :class="actionsBottom ? 'bottom-1' : 'top-1/2 -translate-y-1/2'"
    >
      <slot name="actions" />
    </div>

    <Teleport to="body">
      <Transition name="preview-fade">
        <div
          v-if="canPreview && previewOpen"
          ref="previewEl"
          class="action-excerpt text-xs w-[300px] max-h-[260px] shadow-lg whitespace-pre-line z-[100] fixed"
          :style="previewPositionStyle"
          @mouseenter="isPreviewHovered = true"
          @mouseleave="isPreviewHovered = false"
        >
          <AppSection heading="Preview" :sub-heading="action?.name || ''">
            <div
              ref="previewScrollEl"
              class="rounded-xl bg-gray-100 dark:bg-[#2b3242] max-h-[190px] overflow-y-auto"
            >
              <p
                v-if="previewContent"
                class="px-3 py-3 whitespace-pre-line"
                v-html="previewHtml"
              />
              <p v-else class="px-3 py-3 whitespace-pre-line">
                {{ previewError ? "Preview unavailable" : "Loading..." }}
              </p>
            </div>
          </AppSection>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
<script setup lang="ts">
import type { Component } from "vue"
import type { QuickAction } from "~/types"
import type { FeatureFlagKey } from "~/composables/useFeatureFlags"
import BibleIcon from "~/components/svgs/BibleIcon.vue"
import SearchIcon from "~/components/svgs/SearchIcon.vue"
import AddSongIcon from "~/components/svgs/AddSongIcon.vue"
import LibraryIcon from "~/components/svgs/LibraryIcon.vue"
import SongsIcon from "~/components/svgs/SongsIcon.vue"
import MediaIcon from "~/components/svgs/MediaIcon.vue"
import PptIcon from "~/components/svgs/PptIcon.vue"
import PdfIcon from "~/components/svgs/PDFIcon.vue"
import BannersAndAlertsIcon from "~/components/svgs/BannersAndAlertsIcon.vue"
import CountdownIcon from "~/components/svgs/CountdownIcon.vue"
import SchedulesIcon from "~/components/svgs/SchedulesIcon.vue"
import YouTubeIcon from "~/components/svgs/YouTubeIcon.vue"
import VimeoIcon from "~/components/svgs/VimeoIcon.vue"
import SettingsIcon from "~/components/svgs/SettingsIcon.vue"
import TranscribeSermonIcon from "~/components/svgs/TranscribeSermonIcon.vue"
import TextSlideIcon from "~/components/svgs/TextSlideIcon.vue"
import SongSetlistIcon from "~/components/svgs/SongSetlistIcon.vue"
import HymnIcon from "~/components/svgs/HymnIcon.vue"
import TemplatesIcon from "~/components/svgs/TemplatesIcon.vue"
import RecentClockIcon from "~/components/svgs/RecentClockIcon.vue"
import TimeIcon from "~/components/svgs/TimeIcon.vue"
import InterludeIcon from "~/components/svgs/InterludeIcon.vue"
import CameraIcon from "~/components/svgs/CameraIcon.vue"
import { isSongPending } from "~/composables/useSongs"
import { getSongTranslation } from "~/utils/songTranslation"

const props = withDefaults(defineProps<{
  action: QuickAction
  actionSuffix?: String
  compact?: boolean
  thinIcons?: boolean
  // Sit the actions on the card's bottom edge instead of its middle.
  actionsBottom?: boolean
  showSubtext?: boolean
  iconOverride?: Component
  active?: boolean
  // Search query to highlight in the hover preview; the preview also scrolls
  // to the first match so the operator can see where and how it matched.
  highlightQuery?: string
  // Let an embedded card control its own disclosure instead of running a global action.
  expanded?: boolean
  // Selection cards are controlled by their parent and do not run global actions.
  selected?: boolean
}>(), {
  // Left undefined on purpose: Vue turns an omitted Boolean prop into false,
  // and handleActionClick tells embedded cards apart by `!== undefined`.
  expanded: undefined,
  selected: undefined,
})
const emit = defineEmits<{ select: [] }>()

// Maps an action name to a custom line-icon component. Actions without an entry
// keep their original iconify icon (rendered via IconWrapper).
const actionIconComponentMap: Record<string, Component> = {
  "new-bible": BibleIcon,
  "update-or-create-bible": BibleIcon,
  "new-search-bible": SearchIcon,
  "new-hymn": HymnIcon,
  "new-hymn-search": HymnIcon,
  "new-transcribe": TranscribeSermonIcon,
  "add-song": AddSongIcon,
  "new-library": LibraryIcon,
  "new-song": SongsIcon,
  "new-song-search": SongsIcon,
  "new-song-setlist": SongSetlistIcon,
  "new-slide": TextSlideIcon,
  "new-media": MediaIcon,
  "new-youtube-video": YouTubeIcon,
  "new-vimeo-video": VimeoIcon,
  "new-templates": TemplatesIcon,
  "new-alert": BannersAndAlertsIcon,
  "new-countdown": CountdownIcon,
  "new-time-slide": TimeIcon,
  "new-interlude": InterludeIcon,
  "new-camera": CameraIcon,
  "new-presentation": PptIcon,
  "new-presentation-from-pdf": PdfIcon,
  "open-schedule-modal": SchedulesIcon,
  "new-schedules-list": SchedulesIcon,
  "open-settings": SettingsIcon,
}

// Phosphor Light matches Display Bible's stroke-to-viewBox ratio.
const thinActionIcons: Record<string, string> = {
  "i-bx-clock": "i-ph-clock-light",
  "i-ph-coffee": "i-ph-coffee-light",
  "i-bx-video": "i-ph-video-camera-light",
  "i-bx-trash": "i-ph-trash-light",
  "i-bx-moon": "i-ph-moon-light",
  "i-bx-user-plus": "i-ph-user-plus-light",
  "i-bxs-keyboard": "i-ph-keyboard-light",
  "i-bx-checkbox-multiple": "i-ph-checks-light",
  "i-bx-log-out": "i-ph-sign-out-light",
  "i-ph-presentation-chart-slash": "i-ph-x-square-light",
  "i-ph-picture-in-picture": "i-ph-picture-in-picture-light",
  "i-ph-stack": "i-ph-stack-light",
  "i-ph-cloud": "i-ph-cloud-light",
  "i-ph-images": "i-ph-images-light",
  "i-ph-microphone-stage": "i-ph-microphone-stage-light",
  "i-ph-chart-pie-slice": "i-ph-chart-pie-slice-light",
  "i-ph-file-zip": "i-ph-file-zip-light",
  "i-ph-presentation-chart": "i-ph-presentation-chart-light",
  "i-ph-monitor-play": "i-ph-monitor-play-light",
  "i-ph-timer": "i-ph-timer-light",
  "i-ph-x-circle": "i-ph-x-circle-light",
  "i-ph-play-circle": "i-ph-play-circle-light",
  "i-ph-pause-circle": "i-ph-pause-circle-light",
  "i-ph-arrow-counter-clockwise": "i-ph-arrow-counter-clockwise-light",
  "i-ph-arrow-circle-up": "i-ph-arrow-circle-up-light",
  "i-ph-arrows-clockwise": "i-ph-arrows-clockwise-light",
  "i-ph-cloud-arrow-up": "i-ph-cloud-arrow-up-light",
  "i-ph-newspaper": "i-ph-newspaper-light",
  "i-ph-users-three": "i-ph-users-three-light",
  "i-ph-rocket-launch": "i-ph-rocket-launch-light",
  "i-ph-user-circle": "i-ph-user-circle-light",
  "i-ph-monitor": "i-ph-monitor-light",
  "i-ph-book-open": "i-ph-book-open-light",
  "i-ph-camera": "i-ph-camera-light",
  "i-ph-layout": "i-ph-layout-light",
  "i-ph-image": "i-ph-image-light",
  "i-ph-hard-drive": "i-ph-hard-drive-light",
  "i-ph-credit-card": "i-ph-credit-card-light",
  "i-ph-square-half": "i-ph-square-half-light",
  "i-ph-dots-three-circle": "i-ph-dots-three-circle-light",
}

const thinActionIcon = computed(() =>
  props.thinIcons ? thinActionIcons[props.action?.icon ?? ""] : undefined
)

// A picked song spins in place of its icon until it lands on the schedule
// (PreviewContent marks it pending for the whole pick, claim included).
const isFetchingSong = computed(
  () =>
    props.action?.type === slideTypes.song &&
    isSongPending((props.action?.songData as any)?._id)
)

// A song found by its lyrics rather than its title shows the line it matched
// in place of the artist, so the operator can see why it came back.
const matchedLine = computed(() =>
  props.action?.type === slideTypes.song
    ? props.action?.songData?.matchedLine || ""
    : ""
)

// A song with a translation says so. A full song carries its translations; a
// preview (an unclaimed library song) carries only the languages they exist in.
const hasSongTranslation = computed(() => {
  if (props.action?.type !== slideTypes.song) return false
  const song = props.action?.songData
  return !!(getSongTranslation(song) || song?.translationLanguages?.length)
})

const actionIconLayers = computed(() =>
  props.thinIcons && !isFetchingSong.value && !props.iconOverride
    ? ["base", "hover"]
    : ["base"]
)

const customIconComponent = computed(
  () => actionIconComponentMap[props.action?.action || ""] || null
)

// Hover preview (hymn/bible/song) — shows lyrics/scripture excerpt on hover.
// Teleported to <body> and fixed-positioned via JS so it escapes the scrollable
// QuickActions panel instead of being clipped/scrolled inside it.
const previewOpen = ref(false)
const previewContent = ref("")
const previewError = ref(false)
const cardRow = ref<HTMLElement | null>(null)
const previewEl = ref<HTMLElement | null>(null)
const previewScrollEl = ref<HTMLElement | null>(null)
const previewPosition = ref({ top: 0, left: 0 })
const isCardHovered = ref(false)
const isPreviewHovered = ref(false)
const isSearchInputFocused = ref(false)

const previewPositionStyle = computed(() => ({
  top: `${previewPosition.value.top}px`,
  left: `${previewPosition.value.left}px`,
}))

// The preview is a pointer affordance: it opens *beside* the row the mouse is
// resting on. A phone has no pointer to rest — a tap fires the same synthetic
// `mouseenter`, so every tap on a hymn, verse or song would flash a floating
// card over a screen with no room for it, with no way to dismiss it, on the way
// to the slide the tap was actually for. The mobile route has no hover, so it
// has no preview.
const route = useRoute()
const isMobileRoute = computed(() => route.path === "/mobile")

const canPreview = computed(() => {
  if (isMobileRoute.value) return false
  if (props.action?.type === slideTypes.hymn && props.action?.hymnIndex)
    return true
  if (props.action?.type === slideTypes.bible && props.action?.bibleBookIndex)
    return true
  if (props.action?.type === slideTypes.song && props.action?.songData?.lyrics)
    return true
  return false
})

// Vue reuses ActionCard instances across re-renders when a list is keyed by
// position (e.g. search result index) rather than content identity — the
// `action` prop then changes under an existing instance. This identity lets
// us detect that and invalidate the cached preview instead of showing the
// previous item's content.
const previewIdentity = computed(() => {
  switch (props.action?.type) {
    case slideTypes.hymn:
      return `hymn:${props.action?.hymnIndex}`
    case slideTypes.bible:
      return `bible:${props.action?.bibleBookIndex}:${props.action?.bibleChapterAndVerse}`
    case slideTypes.song:
      return `song:${props.action?.songData?.lyrics}`
    default:
      return ""
  }
})

const previewWidth = 300
const margin = 8

const updatePreviewPosition = () => {
  const rowRect = cardRow.value?.getBoundingClientRect()
  if (!rowRect) return

  let left = rowRect.right + margin
  if (left + previewWidth + margin > window.innerWidth) {
    left = rowRect.left - previewWidth - margin
  }
  left = Math.min(
    Math.max(left, margin),
    window.innerWidth - previewWidth - margin
  )

  const previewHeight = previewEl.value?.getBoundingClientRect().height || 0
  let top = rowRect.top + rowRect.height / 2 - previewHeight / 2
  top = Math.min(
    Math.max(top, margin),
    window.innerHeight - previewHeight - margin
  )

  previewPosition.value = { top, left }
}

// Hover owns its own lifecycle so the teleported preview can remain open while
// the pointer crosses the small gap between the card and preview. `active` is
// reserved for keyboard navigation and is only honoured while the search input
// belonging to this action list actually has focus.
const isInputInThisActionList = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false
  if (!target.matches("input, textarea, [contenteditable='true']")) return false

  const actionsList = cardRow.value?.closest(".actions-ctn")
  const actionListContext = actionsList?.parentElement
  return !!actionListContext?.contains(target)
}

const handleDocumentFocusIn = (event: FocusEvent) => {
  isSearchInputFocused.value = isInputInThisActionList(event.target)
}

const handleDocumentFocusOut = (event: FocusEvent) => {
  isSearchInputFocused.value = isInputInThisActionList(event.relatedTarget)
}

const shouldShowPreview = computed(
  () =>
    canPreview.value &&
    (isCardHovered.value ||
      isPreviewHovered.value ||
      (!!props.active && isSearchInputFocused.value))
)

let previewTimeout: ReturnType<typeof setTimeout> | null = null
const clearPreviewTimeout = () => {
  if (previewTimeout) {
    clearTimeout(previewTimeout)
    previewTimeout = null
  }
}

watch(shouldShowPreview, (show) => {
  clearPreviewTimeout()
  if (show) {
    previewTimeout = setTimeout(
      async () => {
        updatePreviewPosition()
        previewOpen.value = true
        await nextTick()
        updatePreviewPosition()
      },
      previewOpen.value ? 0 : 200
    )
  } else {
    previewTimeout = setTimeout(() => {
      previewOpen.value = false
    }, 100)
  }
})

onMounted(() => {
  isSearchInputFocused.value = isInputInThisActionList(document.activeElement)
  document.addEventListener("focusin", handleDocumentFocusIn)
  document.addEventListener("focusout", handleDocumentFocusOut)
})

onUnmounted(() => {
  clearPreviewTimeout()
  document.removeEventListener("focusin", handleDocumentFocusIn)
  document.removeEventListener("focusout", handleDocumentFocusOut)
})

const fetchPreviewContent = async () => {
  if (!canPreview.value || previewContent.value) return

  if (props.action?.type === slideTypes.hymn) {
    const hymn = await useHymn(props.action?.hymnIndex || "")
    if (hymn) {
      const verses = [...(hymn.verses || [])]
      if (hymn.chorus && hymn.chorus !== "false")
        verses.splice(1, 0, hymn.chorus)
      previewContent.value = verses.join("\n\n").trim()
    } else {
      previewError.value = true
    }
  } else if (props.action?.type === slideTypes.bible) {
    const label = `${props.action?.bibleBookIndex}:${
      props.action?.bibleChapterAndVerse || "1:1"
    }`
    const scripture = await useScripture(label)
    previewContent.value = (scripture?.content as string) || ""
    if (!scripture) previewError.value = true
  } else if (props.action?.type === slideTypes.song) {
    previewContent.value = props.action?.songData?.lyrics?.trim() || ""
    if (!previewContent.value) previewError.value = true
  }
}

// Highlight the query throughout, and tag the line that matches it best so the
// preview can scroll there rather than to the first stray common word.
const previewHtml = computed(() => {
  const query = props.highlightQuery || ""
  const lines = previewContent.value.split("\n")
  const best = findBestMatchLine(lines, query)
  return lines
    .map((line, i) => {
      const html = highlightText(line, query)
      return i === best ? `<span data-best-match>${html}</span>` : html
    })
    .join("\n")
})

// Centre the best-matching line in the preview's scroll area.
const scrollPreviewToMatch = async () => {
  await nextTick()
  const container = previewScrollEl.value
  if (!container) return
  const bestLine = container.querySelector(
    "[data-best-match]"
  ) as HTMLElement | null
  // A long single-line excerpt (a Bible verse) is one "line", so aim at the
  // first highlight inside it rather than the start of the line.
  const target = (bestLine?.querySelector("mark") ||
    bestLine) as HTMLElement | null
  if (!target) {
    container.scrollTop = 0
    return
  }
  const targetRect = target.getBoundingClientRect()
  const offset = targetRect.top - container.getBoundingClientRect().top
  container.scrollTop +=
    offset - container.clientHeight / 2 + targetRect.height / 2
}

watch(previewOpen, async (open) => {
  if (!open) return
  await fetchPreviewContent()
  scrollPreviewToMatch()
})

watch([previewContent, () => props.highlightQuery], () => {
  if (previewOpen.value) scrollPreviewToMatch()
})

// The underlying action changed under this (reused) instance — drop the
// stale cached content and, if the preview is currently showing, refetch
// immediately instead of leaving last item's content on screen.
watch(previewIdentity, () => {
  previewContent.value = ""
  previewError.value = false
  if (previewOpen.value) fetchPreviewContent()
})

const {
  requiresTeams,
  hasAccessToFeature,
  openFeatureOrUpgrade,
  requireFeatureAccess,
} = useSubscription()

// Check if feature flag is enabled for this action
const { checkFlag } = useFeatureFlags()
const isFeatureFlagEnabled = computed(() => {
  if (!props.action?.featureFlag) return true // No flag required, enabled by default
  return checkFlag(props.action.featureFlag as FeatureFlagKey)
})

// Determine if action should be disabled
const isActionDisabled = computed(() => {
  // Disable if marked as unreleased and no feature flag is enabled
  if (props.action?.unreleased) {
    return true
  }
  // Disable if feature flag is specified but not enabled
  if (props.action?.featureFlag && !isFeatureFlagEnabled.value) {
    return true
  }
  return false
})

const emitParameter = computed(() => {
  switch (props.action?.type) {
    case slideTypes.bible:
      // A bare book ("Psalms") opens what its preview shows: chapter 1:1.
      if (!props.action?.bibleBookIndex) return ""
      return `${props.action.bibleBookIndex}:${
        props.action?.bibleChapterAndVerse || "1:1"
      }`
    case slideTypes.hymn:
      return `${props.action?.hymnIndex}`
    case slideTypes.song:
      return props.action?.songData || props.action?.actionArg || ""
    case slideTypes.countdown:
      return props.action?.countdownData || props.action?.actionArg || ""
    default:
      return props.action?.actionArg || ""
  }
})

// Show teams badge if the action requires teams subscription.
// `hasAccessToFeature` already returns true when the paywall is switched off
// app-wide, so no separate kill-switch clause is needed here.
// Hidden for now. Set SHOW_TEAMS_BADGE to true to bring the badge back.
const SHOW_TEAMS_BADGE = false
const showTeamsBadge = computed(() => {
  return (
    SHOW_TEAMS_BADGE &&
    requiresTeams(props.action?.action || "") &&
    !hasAccessToFeature(props.action?.action || "")
  )
})

// Recently shipped actions carry a "NEW" badge (see `newSince`).
const { isActionNew, introduceThen } = useFeatureIntros()
const showNewBadge = computed(
  () => !isActionDisabled.value && isActionNew(props.action)
)

const handleActionClick = () => {
  if (props.expanded !== undefined || props.selected !== undefined) {
    emit("select")
    return
  }
  // Check if action is disabled due to feature flag or unreleased status
  if (isActionDisabled.value) {
    return
  }

  // A new action introduces itself first; trying it carries on from here.
  introduceThen(props.action, runAction)
}

const runAction = () => {
  const actionName = props.action?.action || ""

  // Teams features with a panel open for a free church to try; the upgrade
  // modal waits for the step that delivers them. A card that carries its own
  // payload (e.g. "Start 5 minute countdown timer") creates on click, so the
  // click is that step — unless the payload only fills in the panel it opens.
  const gate =
    emitParameter.value && !props.action?.opensPanel
      ? requireFeatureAccess
      : openFeatureOrUpgrade
  if (!gate(actionName)) return

  // Execute the action normally
  useGlobalEmit(
    `${props.action?.action}${
      props.actionSuffix ? `-${props.actionSuffix}` : ""
    }`,
    emitParameter.value
  )
}
</script>

<style scoped>
/* Match Display Bible's stroke across both custom SVG viewBox sizes. */
.thin-action-icons :deep(svg[viewBox="0 0 24 24"] [stroke-width]) {
  stroke-width: 1.125;
}

.thin-action-icons :deep(svg[viewBox="0 0 32 32"] [stroke-width]) {
  stroke-width: 1.5;
}

/* Layer the same glyph in its original slot and animate only opacity. */
.solid-action-icon {
  display: none;
}

@media (hover: hover) {
  .solid-action-icon {
    display: block;
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    /* Filter the rendered glyph so Iconify's mask does not clip the effect. */
    clip-path: inset(0);
    filter: drop-shadow(0 0 0.55px currentColor)
      drop-shadow(0 0 0.55px currentColor);
  }

  .action-card:hover .solid-action-icon {
    opacity: 1;
  }
}

@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .solid-action-icon {
    transition: opacity 120ms ease-out;
  }
}

.preview-fade-enter-active,
.preview-fade-leave-active {
  transition: opacity 0.12s ease;
}
.preview-fade-enter-from,
.preview-fade-leave-to {
  opacity: 0;
}
</style>
