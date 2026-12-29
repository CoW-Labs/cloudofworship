<template>
  <AppSection
    heading="Transcribe"
    class="transcripts-panel min-h-0"
    slot-ctn-styles="!px-0 !pb-0 overflow-hidden"
  >
    <!-- Inline header actions: session controls + more menu -->
    <template #actions>
      <div class="flex items-center gap-1">
        <!-- Mic control — collapses to a single button when idle, expands into
             a pill with pause/stop/timer once a session is running -->
        <div
          class="mic-control flex items-center rounded-full p-0.5"
          :class="[sessionPillClasses, { 'is-running': isTranscribing }]"
        >
          <UTooltip v-if="!isTranscribing" text="Start transcription">
            <UButton
              icon="i-bx-microphone"
              color="primary"
              variant="ghost"
              class="session-button"
              :class="{ 'mic-idle-pulse': !isConnecting && !isOutOfTime }"
              :loading="isConnecting"
              :disabled="isOutOfTime"
              @click.stop="onMicClick"
            />
          </UTooltip>

          <!-- Session controls slide open/closed on a single width transition -->
          <div
            class="session-controls grid"
            :class="
              isTranscribing
                ? 'grid-cols-[1fr] opacity-100'
                : 'grid-cols-[0fr] opacity-0 pointer-events-none'
            "
            :aria-hidden="!isTranscribing"
          >
            <div class="min-w-0 overflow-hidden">
              <div class="flex items-center whitespace-nowrap pr-1.5">
                <UTooltip
                  :text="
                    isPaused ? 'Resume transcription' : 'Pause transcription'
                  "
                >
                  <UButton
                    :icon="isPaused ? 'i-bx-play' : 'i-bx-pause'"
                    :color="isPaused ? 'primary' : 'gray'"
                    variant="ghost"
                    class="session-button"
                    :aria-label="
                      isPaused ? 'Resume transcription' : 'Pause transcription'
                    "
                    @click.stop="
                      isPaused ? resumeTranscription() : pauseTranscription()
                    "
                  />
                </UTooltip>

                <ConfirmDialog
                  header="Stop transcription"
                  label="Ending now summarises the transcript as it stands. Pause instead if this is just a short break."
                  button-icon="i-bx-stop"
                  button-color="red"
                  button-variant="ghost"
                  button-styles="session-button"
                  destructive
                  @confirm="stopTranscription"
                />

                <!-- Scripture search in-progress indicator -->
                <UIcon
                  v-if="isScriptureSearching"
                  name="i-bx-loader-alt"
                  class="ml-1 text-xs text-primary-400 animate-spin"
                />

                <!-- Timer / paused label — the two states cross-blur in place,
                     stacked in one grid cell so the pill never jumps width -->
                <span
                  class="session-status ml-1.5 grid"
                  :class="{
                    'has-timer': useDeepgramEngine && remainingSeconds !== null,
                  }"
                >
                  <Transition
                    enter-active-class="transition-[opacity,filter] duration-300 ease-out"
                    enter-from-class="opacity-0 blur-[3px]"
                    enter-to-class="opacity-100 blur-none"
                    leave-active-class="transition-[opacity,filter] duration-200 ease-in"
                    leave-from-class="opacity-100 blur-none"
                    leave-to-class="opacity-0 blur-[3px]"
                  >
                    <span
                      v-if="isReconnecting"
                      key="reconnecting"
                      class="text-amber-600 dark:text-amber-400"
                    >
                      Reconnecting…
                    </span>
                    <span
                      v-else-if="isPaused"
                      key="paused"
                      class="text-gray-600 dark:text-gray-300"
                    >
                      Paused
                    </span>
                    <span
                      v-else-if="useDeepgramEngine && remainingSeconds !== null"
                      key="remaining"
                      :class="
                        isLowOnTime
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-primary-700 dark:text-primary-300'
                      "
                    >
                      {{ remainingMinutes }}m{{ isFreeAllowance ? " free" : "" }}
                      left
                    </span>
                  </Transition>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div v-if="showHeaderAutoActions" class="flex items-center gap-2 px-1">
          <HandsFreeInfo />
          <CowToggle
            bare
            class="header-auto-toggle"
            label="Automatic transcription actions"
            true-label="On"
            false-label="Off"
            :model-value="appStore.currentState.settings.transcriptionAutoActions ?? true"
            @update:model-value="setAutoActions"
          />
        </div>

        <!-- More actions menu -->
        <MoreActionsMenu v-slot="{ close }" flush>
          <div v-if="!showHeaderAutoActions" class="flex items-center justify-between gap-3 px-4 py-2">
            <HandsFreeInfo />
            <CowToggle
              bare
              label="Automatic transcription actions"
              true-label="On"
              false-label="Off"
              :model-value="appStore.currentState.settings.transcriptionAutoActions ?? true"
              @update:model-value="setAutoActions"
            />
          </div>
          <UButton
            color="gray"
            variant="ghost"
            block
            :disabled="segments.length === 0"
            @click="
              () => {
                handleClear()
                close()
              }
            "
          >
            <template #leading><DeleteIcon class="w-4 h-4" /></template>
            Clear transcript
          </UButton>
          <UButton
            v-if="!isGuest && !isTranscribing && !isConnecting"
            color="gray"
            variant="ghost"
            block
            @click="close(); micCheckOpen = true"
          >
            <template #leading><Icon name="i-bx-microphone" class="w-4 h-4" /></template>
            Check microphone
          </UButton>
          <!-- The settings modal lives in the operator window only. -->
          <UButton
            v-if="!mobile"
            color="gray"
            variant="ghost"
            block
            @click="
              () => {
                openMicSettings()
                close()
              }
            "
          >
            <template #leading><SettingsIcon class="w-4 h-4" /></template>
            Audio/Video settings
          </UButton>
          <UButton
            color="gray"
            variant="ghost"
            block
            :disabled="isTranscribing"
            @click="
              () => {
                if (isTranscribing) return
                emit('close')
                close()
              }
            "
          >
            <template #leading><CloseIcon class="w-4 h-4" /></template>
            {{ isTranscribing ? "Stop session to close" : "Close panel" }}
          </UButton>
        </MoreActionsMenu>
      </div>
    </template>

    <div ref="panelBody" class="relative flex h-full min-h-0 flex-col overflow-hidden">
      <UTabs
        :items="panelTabs"
        :model-value="activeTabIndex"
        class="px-1 bg-gray-100 dark:bg-[#222938] shrink-0"
        :ui="{
          list: {
            background: 'bg-transparent dark:bg-transparent',
            shadow: '',
            tab: {
              base: 'relative inline-flex items-center justify-center gap-1 flex-shrink-0 w-full font-medium text-xs h-7',
              active: 'text-primary-600 dark:text-primary-300',
              inactive: 'text-gray-500 dark:text-[#9aa3b2]',
            },
          },
        }"
        @change="activeTabIndex = $event"
      >
        <template #scriptures-label>
          <span>Scriptures</span>
          <span
            v-if="scriptureResults.length > 0"
            class="inline-flex items-center justify-center w-4 h-4 text-[10px] font-bold rounded-full bg-primary-200 dark:bg-[#384155] text-primary-700 dark:text-primary-300"
          >
            {{ scriptureResults.length > 99 ? "99+" : scriptureResults.length }}
          </span>
        </template>
      </UTabs>
      <div class="relative shrink-0">
        <div v-if="micWarning" role="status" class="px-3 py-2 text-xs bg-amber-100 text-amber-950">
          {{ micWarning }}
          <button type="button" class="underline" @click="openMicSettings">Check audio settings</button>
        </div>
        <AudioWaveform
          :active="isTranscribing && !isPaused"
          :mic-level="micLevel"
          class="px-3 pb-1.5 bg-gray-100 dark:bg-[#222938] w-full"
        />
      </div>

      <!-- A phone suspends the microphone when the screen locks or the browser
           is sent to the background, and neither is something this panel can
           recover from silently. The wake lock below covers the first; the
           operator has to be told about the second. -->
      <div v-if="mobile" class="shrink-0 px-3 pt-3">
        <Hint dismissible dismiss-key="mobile-transcribe-screen-lock">
          Keep this tab in front while transcribing. Your phone stops the
          microphone if you switch apps, and the transcript stops with it.
        </Hint>
      </div>

      <!-- ── Transcripts pane ── -->
      <div
        v-show="activeTabIndex === 0"
        ref="transcriptContainer"
        class="transcript-content flex-1 min-h-0 p-3 overflow-y-auto"
        @scroll.passive="onTranscriptScroll"
      >
        <!-- Empty state -->
        <div
          v-if="segments.length === 0 && !currentTranscript"
          class="text-center py-6 text-gray-500 dark:text-[#9aa3b2]"
        >
          <UIcon
            name="i-material-symbols-speech-to-text"
            class="text-3xl mb-2 opacity-50"
          />
          <div v-if="isOutOfTime && isFreeAllowance" class="mb-1 text-left">
            <CowTeamsPreviewNotice
              :feature="appWideActions.newTranscribe"
              title="Your free minutes are used"
            />
          </div>
          <div v-else-if="isOutOfTime" class="mb-1">
            <UAlert
              color="amber"
              variant="subtle"
              title="Weekly limit reached"
              :description="`You've used this week's ${limitMinutes} minutes. They reset on Monday.`"
              icon="i-bx-time"
            />
          </div>
          <div v-else-if="isFreeAllowance && !isTranscribing" class="mb-1">
            <CowTeamsPreviewNotice
              variant="text"
              :feature="appWideActions.newTranscribe"
              :title="freeMinutesTitle"
            />
          </div>
          <div
            v-else-if="!useDeepgramEngine && !isSpeechRecognitionSupported"
            class="mb-1"
          >
            <UAlert
              color="amber"
              variant="subtle"
              title="Browser not supported"
              description="Speech recognition requires Chrome, Edge, or Safari"
              icon="i-bx-error"
            />
          </div>
          <p v-if="isTranscribing" class="text-sm">
            {{
              isPaused ? "Paused. Press play to keep transcribing." : "Listening..."
            }}
          </p>
          <p class="text-xs mt-1 opacity-70">
            Bible references will be highlighted automatically
          </p>
        </div>

        <!-- Segments — oldest first, newest at bottom -->
        <div v-else class="space-y-3">
          <div
            v-for="segment in segments"
            :key="segment.id"
            class="segment group relative -mx-2 rounded-lg py-1 pl-2 text-sm leading-relaxed transition-colors hover:bg-gray-100 dark:hover:bg-[#222938]"
            :class="templatesEnabled && overlaysEnabled ? 'pr-24' : 'pr-[4.5rem]'"
          >
            <TranscriptText
              :text="segment.text"
              :bible-references="segment.bibleReferences"
              @reference-click="handleReferenceClick"
            />
            <!-- Pinned to the far right of the row, level with the line, while it is highlighted -->
            <div
              class="absolute right-2 top-1/2 flex -translate-y-1/2 gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"
              :class="{ '!opacity-100': copiedSegmentId === segment.id }"
            >
              <UTooltip v-if="templatesEnabled" text="Make a slide with a template">
                <UButton
                  icon="i-ph-palette-light"
                  color="gray"
                  variant="solid"
                  size="2xs"
                  aria-label="Make a slide with a template"
                  class="shadow-sm ring-1 ring-gray-200 dark:ring-[#2c3446]"
                  @click.stop="openTemplates(segment)"
                />
              </UTooltip>
              <UTooltip v-if="overlaysEnabled" text="Make an overlay">
                <UButton
                  icon="i-ph-stack"
                  color="gray"
                  variant="solid"
                  size="2xs"
                  aria-label="Make an overlay"
                  class="shadow-sm ring-1 ring-gray-200 dark:ring-[#2c3446]"
                  @click.stop="openOverlay(segment)"
                />
              </UTooltip>
              <UTooltip :text="copiedSegmentId === segment.id ? 'Copied' : 'Copy line'">
                <UButton
                  :icon="
                    copiedSegmentId === segment.id ? 'i-ph-check' : 'i-ph-copy'
                  "
                  color="gray"
                  variant="solid"
                  size="2xs"
                  aria-label="Copy line"
                  class="shadow-sm ring-1 ring-gray-200 dark:ring-[#2c3446]"
                  @click.stop="copySegment(segment)"
                />
              </UTooltip>
            </div>
          </div>
          <div
            v-if="currentTranscript"
            class="segment text-sm leading-relaxed text-gray-600 dark:text-[#9aa3b2] italic"
          >
            {{ currentTranscript }}
          </div>
          <!-- Three pulsing dots while the session is listening -->
          <div
            v-if="isTranscribing && !isPaused"
            class="flex items-center gap-1 py-1"
            role="status"
            aria-label="Listening"
          >
            <span class="listening-dot" />
            <span class="listening-dot listening-dot--mid" />
            <span class="listening-dot" />
          </div>
        </div>

        <!-- On mobile, anchor to the panel so the scroller's padding applies only to rows. -->
        <div
          v-if="!followLatest && (segments.length > 0 || currentTranscript)"
          class="flex justify-center"
          :class="mobile ? 'jump-to-latest-mobile pointer-events-none absolute inset-x-0 z-10' : 'sticky bottom-10 h-0'"
        >
          <div :class="mobile ? 'pointer-events-auto' : '-translate-y-full'">
            <CowButton
              variant="secondary"
              size="sm"
              aria-label="Jump to latest"
              title="Jump to latest"
              class="!h-10 !w-10 !p-0"
              @click="jumpToLatest"
            >
              <UIcon name="i-ph-arrow-down" class="h-5 w-5" />
            </CowButton>
          </div>
        </div>
      </div>

      <!-- ── Scriptures pane ── -->
      <div
        v-show="activeTabIndex === 1"
        ref="scripturesContainer"
        class="transcript-content flex-1 min-h-0 overflow-y-auto"
      >
        <!-- Empty state -->
        <div
          v-if="scriptureResults.length === 0"
          class="text-center py-6 text-gray-500 dark:text-[#9aa3b2]"
        >
          <UIcon name="i-bx-bible" class="text-3xl mb-2 opacity-50" />
          <p class="text-sm">
            {{
              isTranscribing && !isPaused
                ? "Listening for scriptures..."
                : "No scriptures detected yet"
            }}
          </p>
          <p class="text-xs mt-1 opacity-70">
            Scriptures matching transcripts will appear here
          </p>
        </div>

        <!-- Results — newest first, 20 at a time -->
        <div v-else class="divide-y divide-gray-100 dark:divide-[#171d2b]">
          <button
            v-for="result in visibleScriptureResults"
            :key="result._id"
            class="w-full text-left py-3 px-3 hover:bg-white dark:hover:bg-[#2b3242] transition-colors cursor-pointer group"
            @click="handleScriptureClick(result)"
          >
            <div class="flex items-center gap-1.5 mb-0.5">
              <UIcon
                name="i-bx-bible"
                class="text-primary-500 text-sm flex-shrink-0"
              />
              <span
                class="text-xs font-semibold text-primary-600 dark:text-primary-300 group-hover:underline"
                v-html="
                  highlightText(result.displayLabel, scriptureHighlightQuery)
                "
              />
            </div>
            <p
              class="text-xs text-gray-600 dark:text-[#9aa3b2] leading-relaxed line-clamp-2"
              v-html="highlightText(result.scripture, scriptureHighlightQuery)"
            />
          </button>

          <button
            v-if="scriptureResults.length > scriptureVisibleCount"
            class="w-full text-xs text-center py-1.5 text-primary-500 dark:text-primary-300 hover:underline"
            @click="scriptureVisibleCount += 20"
          >
            See
            {{ Math.min(20, scriptureResults.length - scriptureVisibleCount) }}
            more
          </button>
        </div>
      </div>

      <TranscriptMicCheckModal
        v-if="micCheckOpen"
        :skip="skipMicCheck"
        :disabled="isOutOfTime || isConnecting || isTranscribing"
        @cancel="micCheckOpen = false"
        @start="confirmMicCheck"
      />

      <!-- Feature Introduction Modal, shown once on first open -->
      <FeatureIntroductionModal
        ref="featureIntroModal"
        feature-key="transcribe-sermon"
        title="Transcribe Sermon"
        description="Turns the sermon into text and finds the verses."
        :points="[
          { title: 'Click a verse', body: 'Highlighted verses open as Bible slides.' },
          { title: 'Use a good mic', body: 'It works best in a quiet room.' },
        ]"
      >
        <template #hero>
          <TranscribeIntroAnimation />
        </template>
      </FeatureIntroductionModal>
    </div>
  </AppSection>
</template>

<script setup lang="ts">
import type { BibleReference } from "~/types/transcript"
import type { ScriptureResult } from "~/composables/useScriptureSearch"
import { appWideActions } from "~/utils/constants"
import { highlightText } from "~/utils/highlightText"
import { useAppStore } from "~/store/app"
import TranscriptMicCheckModal from "../modals/TranscriptMicCheckModal.vue"
import { useLocalStorage, useResizeObserver, useWakeLock } from "@vueuse/core"
import HandsFreeInfo from "./HandsFreeInfo.vue"

const props = withDefaults(
  defineProps<{
    visible: boolean
    /**
     * Rendered as the mobile route's own tab rather than a column of the
     * desktop console. Adds the two things a phone needs: a screen wake lock
     * for the length of the session, and the warning that backgrounding the
     * browser still cuts the microphone.
     */
    mobile?: boolean
  }>(),
  { mobile: false }
)
const emit = defineEmits<{
  close: []
  /** Whether a session is running, so the route around the panel can say so
   * while the panel itself is off screen. */
  session: [active: boolean]
}>()
const appStore = useAppStore()
const setAutoActions = (value: boolean) => {
  appStore.setAppSettings({
    ...appStore.currentState.settings,
    transcriptionAutoActions: value,
  })
}

// ── Feature intro ──────────────────────────────────────────────────────────
const featureIntroModal = ref<{
  show: () => boolean
  hasBeenSeen: () => boolean
} | null>(null)
onMounted(() => {
  featureIntroModal.value?.show()
  usePosthogCapture("TRANSCRIPTION_PANEL_OPENED")
})

// ── Transcription ──────────────────────────────────────────────────────────
const {
  isTranscribing,
  isConnecting,
  isPaused,
  isReconnecting,
  segments,
  currentTranscript,
  isSpeechRecognitionSupported,
  startTranscription,
  stopTranscription,
  pauseTranscription,
  resumeTranscription,
  clearTranscript,
  remainingMinutes,
  remainingSeconds,
  usagePeriod,
  limitSeconds,
  isTeamsPlan,
  useDeepgramEngine,
  micLevel,
  transcriptionSessionId,
} = useSermonTranscription()
const micCheckOpen = ref(false)
const skipMicCheck = useLocalStorage("cow:transcription:skip-mic-check", false)
watch(() => props.visible, visible => {
  if (!visible) micCheckOpen.value = false
})
const confirmMicCheck = (skip: boolean) => {
  if (!micCheckOpen.value || isConnecting.value || isTranscribing.value || isOutOfTime.value) return
  micCheckOpen.value = false
  skipMicCheck.value = skip
  startTranscription()
}

const micWarning = ref("")
let heardAt = 0
let speechAt = 0
let firstAudio = false
let firstSpeech = false
watch(isTranscribing, () => { firstAudio = firstSpeech = false })
watch(micLevel, level => {
  if (!isTranscribing.value || level <= 0) return
  heardAt = Date.now()
  if (!firstAudio) usePosthogCapture("TRANSCRIPTION_FIRST_AUDIO_RECEIVED", { transcriptionSessionId: transcriptionSessionId.value })
  firstAudio = true
})
watch(() => segments.value.at(-1)?.id, id => {
  if (!id || !isTranscribing.value) return
  speechAt = Date.now()
  micWarning.value = ""
  if (!firstSpeech) usePosthogCapture("TRANSCRIPTION_FIRST_SEGMENT_RECEIVED", { transcriptionSessionId: transcriptionSessionId.value })
  firstSpeech = true
})
watch(() => isTranscribing.value && !isPaused.value && !isReconnecting.value,
  (active, _, onCleanup) => {
    micWarning.value = ""
    if (!active) return
    heardAt = speechAt = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      const silent = now - heardAt >= 10000 && !micLevel.value && now - speechAt >= 10000
      const noSpeech = now - speechAt >= 20000 && !currentTranscript.value
      const warning = silent ? "No microphone signal for 10 seconds."
        : noSpeech ? "No speech recognised for 20 seconds." : ""
      if (warning && !micWarning.value) usePosthogCapture("TRANSCRIPTION_SILENCE_DETECTED", { silent, transcriptionSessionId: transcriptionSessionId.value })
      micWarning.value = warning
    }, 1000)
    onCleanup(() => clearInterval(timer))
  }, { immediate: true })

const panelBody = ref<HTMLElement | null>(null)
const panelWidth = ref(0)
useResizeObserver(panelBody, ([entry]) => {
  if (entry) panelWidth.value = entry.contentRect.width
})
const showHeaderAutoActions = computed(() =>
  panelWidth.value >= (isTranscribing.value ? 470 : 350)
)

// A guest has no church to listen for; ask them to sign up instead.
const { isGuest } = useGuestMode()
const onMicClick = () => {
  if (isGuest.value) {
    useGlobalEmit(appWideActions.showGuestSignup, {
      reason: "transcription",
      feature: "sermon-transcription",
    })
    return
  }
  if (skipMicCheck.value) startTranscription()
  else micCheckOpen.value = true
}

// The panel is the only thing holding the session — on mobile it can be hidden
// behind another tab while it runs, so the route needs to know it is still on.
watch(isTranscribing, (active) => emit("session", active), { immediate: true })

// A locked screen suspends the microphone, and the transcript stops without
// saying so. Held only while a session is actually running, and only on the
// mobile route: a desktop operator's screen is already awake and the lock would
// be one more thing to release. Unsupported browsers (iOS Safari below 16.4)
// no-op, which is what the hint above is there for.
const { request: requestWakeLock, release: releaseWakeLock } = useWakeLock()
watch(isTranscribing, (active) => {
  if (!props.mobile) return
  if (active) {
    // Rejected when the tab is not visible — the panel is on screen when a
    // session starts, so a rejection here is not worth surfacing.
    requestWakeLock("screen").catch(() => {})
  } else {
    releaseWakeLock().catch(() => {})
  }
})
onBeforeUnmount(() => {
  if (props.mobile) releaseWakeLock().catch(() => {})
})

// A free church's one-off allowance, as opposed to Teams' weekly one.
const isFreeAllowance = computed(() => usagePeriod.value === "lifetime")
const limitMinutes = computed(() =>
  limitSeconds.value ? Math.round(limitSeconds.value / 60) : null
)

// Picked once per mount so the line doesn't reshuffle as the minutes tick.
const minutesQuip = pickOne(["Preach on.","Let the Word go forth."])
const freeMinutesTitle = computed(() =>
  (remainingMinutes.value ?? 0) <= 2
    ? `${remainingMinutes.value} minute${remainingMinutes.value === 1 ? "" : "s"} left. Speak quickly, with conviction.`
    : `${remainingMinutes.value} of ${limitMinutes.value} free minutes left. ${minutesQuip}`
)

// Below this threshold the session pill switches to a warning tint: 5 minutes
// of a weekly allowance, 2 of the 10 free ones (5 would be half of them).
const isLowOnTime = computed(
  () =>
    remainingSeconds.value !== null &&
    remainingSeconds.value <= (isFreeAllowance.value ? 120 : 300)
)

const isOutOfTime = computed(
  () =>
    useDeepgramEngine.value &&
    remainingSeconds.value !== null &&
    remainingSeconds.value <= 0
)

// Idle = bare button, running = tinted pill (muted while paused, red when the
// weekly allowance is nearly spent).
const sessionPillClasses = computed(() => {
  if (!isTranscribing.value) return ""
  if (isPaused.value)
    return "bg-gray-500/10 ring-1 ring-gray-500/20 dark:bg-white/5 dark:ring-white/10"
  if (isLowOnTime.value)
    return "bg-red-500/10 ring-1 ring-red-500/20 dark:bg-red-400/10 dark:ring-red-400/20"
  return "bg-primary-500/10 ring-1 ring-primary-500/20 dark:bg-primary-400/10 dark:ring-primary-400/25"
})

// ── Tabs ───────────────────────────────────────────────────────────────────
const panelTabs = [
  { label: "Transcripts", key: "transcripts" },
  { label: "Scriptures", key: "scriptures" },
]
const activeTabIndex = ref(0)

// ── Scripture search ───────────────────────────────────────────────────────
// Search the exact transcript segments rendered in the panel for both engines.
// (The Deepgram backend still pushes its own scripture matches, but the client
// ignores them — the panel keeps segment boundaries authoritative by querying
// with each displayed segment instead.)
const {
  results: httpScriptureResults,
  isSearching: isScriptureSearching,
  search: searchScriptures,
  clearResults: clearHttpScriptureResults,
} = useScriptureSearch()

const scriptureResults = computed(() => {
  const corrected = segments.value.at(-1)?.superseded
  return corrected ? httpScriptureResults.value.filter(item => item.shortLabel !== corrected) : httpScriptureResults.value
})

const scriptureVisibleCount = ref(20)
const visibleScriptureResults = computed(() =>
  scriptureResults.value.slice(0, scriptureVisibleCount.value)
)

// Highlight query: last 8 words from the most recent transcript segment
const scriptureHighlightQuery = computed(() => {
  const lastSegment = segments.value.at(-1)
  if (!lastSegment?.text) return ""
  return lastSegment.text?.trim().split(/\s+/).slice(-8).join(" ")
})

// Track which segment ids have already been parsed so we only process new ones
const parsedSegmentIds = new Set<string>()
let lastLocalAutoLiveAt = 0
let lastLocalAutoLiveReference: string | null = null
const LOCAL_AUTO_LIVE_COOLDOWN_MS = 1500

const maybeAutoOpenLocalReference = (reference: BibleReference) => {
  if (!(appStore.currentState.settings.transcriptionAutoActions ?? true)) return
  // A chapter-only mention, or a verse placed from context, is a click target,
  // never an automatic go-live
  if (reference.chapterOnly || reference.inferred) return
  if (reference.shortLabel === lastLocalAutoLiveReference) return

  const now = Date.now()
  if (now - lastLocalAutoLiveAt < LOCAL_AUTO_LIVE_COOLDOWN_MS) return

  lastLocalAutoLiveAt = now
  lastLocalAutoLiveReference = reference.shortLabel
  useGlobalEmit(appWideActions.updateOrCreateBible, reference.shortLabel)
}

// Watch the newest line's id, not the count: the list is capped, so once it is
// full the length never changes while new lines keep arriving.
watch(
  () => segments.value.at(-1)?.id,
  () => {
    // Forget lines that have dropped off the capped list.
    if (parsedSegmentIds.size > segments.value.length * 2) {
      const live = new Set(segments.value.map((segment) => segment.id))
      for (const id of parsedSegmentIds) if (!live.has(id)) parsedSegmentIds.delete(id)
    }
    for (const segment of segments.value) {
      if (parsedSegmentIds.has(segment.id)) continue
      parsedSegmentIds.add(segment.id)

      if (segment.bibleReferences.length > 0) {
        const firstReference = segment.bibleReferences[0]
        if (
          firstReference &&
          isTranscribing.value &&
          !useDeepgramEngine.value
        ) {
          maybeAutoOpenLocalReference(firstReference)
        }
      }

      // Replace the visible scriptures with this segment's matches. The parsed
      // references are passed in so they merge into the same atomic update
      // (shown ahead of fuzzy matches) instead of being clobbered by the async
      // response.
      if (segment.text?.trim() || segment.bibleReferences.length > 0) {
        searchScriptures(segment.text ?? "", segment.bibleReferences)
      }
    }
  },
  { immediate: true }
)

// ── DOM refs ───────────────────────────────────────────────────────────────
// Copy one transcript line; the button shows a tick for a moment afterwards.
const copiedSegmentId = ref<string | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
const copySegment = async (segment: { id: string; text: string }) => {
  try {
    await navigator.clipboard.writeText(segment.text)
  } catch {
    const el = document.createElement("textarea")
    el.value = segment.text
    document.body.appendChild(el)
    el.select()
    document.execCommand("copy")
    document.body.removeChild(el)
  }
  copiedSegmentId.value = segment.id
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copiedSegmentId.value = null), 1500)
}
onBeforeUnmount(() => clearTimeout(copiedTimer))

// Opens a Quick Actions panel. On a phone those sit in another tab, which has
// to be opened first or nothing is listening.
const openQuickActionPanel = (action: string, payload: Record<string, string>) => {
  if (props.mobile) useGlobalEmit(appWideActions.openQuickActionPanel, { action, payload })
  else useGlobalEmit(action, payload)
}

// The palette sends the line to the templates gallery, which makes a slide
// with it as the main text.
const { isEnabled: templatesEnabled } = useFeatureFlags("view-slide-templates")
const openTemplates = (segment: { id: string; text: string }) => {
  openQuickActionPanel(appWideActions.newTemplates, { text: segment.text })
  usePosthogCapture("TRANSCRIPT_LINE_TEMPLATE_OPENED")
}

// The overlay button opens the overlay panel with the line as its text.
const { isEnabled: overlaysEnabled } = useFeatureFlags("overlays-v2")
const openOverlay = (segment: { id: string; text: string }) => {
  openQuickActionPanel(appWideActions.newOverlay, {
    type: "text",
    source: "transcript",
    text: segment.text,
  })
  usePosthogCapture("TRANSCRIPT_LINE_OVERLAY_OPENED")
}

const transcriptContainer = ref<HTMLElement | null>(null)
const scripturesContainer = ref<HTMLElement | null>(null)

// ── Smart auto-scroll ──────────────────────────────────────────────────────
// Follows the newest text like a chat reply being written. Scrolling up is
// read as "I am reading this", so following stops until the operator scrolls
// back to the bottom or presses "Jump to latest".
const BOTTOM_THRESHOLD_PX = 32
const followLatest = ref(true)
let lastScrollTop = 0
let followFrame = 0

const onTranscriptScroll = () => {
  const el = transcriptContainer.value
  if (!el || el.clientHeight === 0) return
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  if (distanceFromBottom <= BOTTOM_THRESHOLD_PX) {
    followLatest.value = true
  } else if (el.scrollTop < lastScrollTop) {
    // Moving up and away from the bottom. New text growing the page never
    // lowers scrollTop, so only a real scroll up lands here.
    followLatest.value = false
  }
  lastScrollTop = el.scrollTop
}

const scrollTranscriptToBottom = () => {
  const el = transcriptContainer.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  lastScrollTop = el.scrollTop
}

// Interim text changes several times a second, so the jump is batched to one
// per frame and only made while following.
const followTranscript = () => {
  if (!followLatest.value || followFrame) return
  followFrame = requestAnimationFrame(() => {
    followFrame = 0
    scrollTranscriptToBottom()
  })
}

const jumpToLatest = () => {
  followLatest.value = true
  scrollTranscriptToBottom()
}

watch(() => segments.value.at(-1)?.id, () => nextTick(followTranscript))
watch(currentTranscript, () => nextTick(followTranscript))
// A fresh or cleared transcript starts at the bottom again.
watch(
  () => segments.value.length === 0,
  () => {
    followLatest.value = true
  }
)
watch(isTranscribing, (active) => {
  if (active) followLatest.value = true
})
// The pane is hidden (v-show) while the Scriptures tab is open, so catch up
// when it comes back.
watch(activeTabIndex, (index) => {
  if (index === 0) nextTick(followTranscript)
})
onBeforeUnmount(() => {
  if (followFrame) cancelAnimationFrame(followFrame)
})

// ── Actions ────────────────────────────────────────────────────────────────
const openMicSettings = () => {
  usePosthogCapture("TRANSCRIPTION_MIC_SETTINGS_OPENED", {
    isTranscribing: isTranscribing.value,
  })
  useGlobalEmit(appWideActions.openSettings, "Audio/Video Settings")
}

const handleClear = () => {
  // `clearTranscript()` from useSermonTranscription clears both segments AND
  // the Deepgram-path scripture results (handled inside the composable).
  clearTranscript()
  // Also reset the HTTP-path scripture results used by the free / Web Speech path.
  clearHttpScriptureResults()
  parsedSegmentIds.clear()
  lastLocalAutoLiveAt = 0
  lastLocalAutoLiveReference = null
  scriptureVisibleCount.value = 20
}

const handleReferenceClick = (reference: BibleReference) => {
  usePosthogCapture("TRANSCRIPTION_BIBLE_REFERENCE_CLICKED", {
    transcriptionSessionId: transcriptionSessionId.value,
    reference: reference.shortLabel,
    chapterOnly: !!reference.chapterOnly,
    inferred: !!reference.inferred,
  })
  useGlobalEmit(appWideActions.updateOrCreateBible, reference.shortLabel)
}

const handleScriptureClick = (result: ScriptureResult) => {
  usePosthogCapture("TRANSCRIPTION_SCRIPTURE_SUGGESTION_CLICKED", {
    transcriptionSessionId: transcriptionSessionId.value,
    reference: result.shortLabel,
    displayLabel: result.displayLabel,
  })
  useGlobalEmit(appWideActions.updateOrCreateBible, result.shortLabel)
}
</script>

<style scoped>
.header-auto-toggle :deep(.cow-toggle__switch) {
  width: 2.3rem;
  height: 1.25rem;
}
.header-auto-toggle :deep(.cow-toggle__thumb) {
  top: 0.15rem;
  left: 0.15rem;
  width: 0.95rem;
  height: 0.95rem;
}
.header-auto-toggle :deep(.cow-toggle__input:checked + .cow-toggle__switch .cow-toggle__thumb) {
  transform: translateX(1.05rem);
}

.listening-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
  color: rgb(var(--color-primary-500, 147 51 234));
  opacity: 0.35;
  animation: listening-pulse 1.2s ease-in-out infinite;
}
.listening-dot--mid {
  width: 8px;
  height: 8px;
  animation-delay: 0.2s;
}
.listening-dot:last-child {
  animation-delay: 0.4s;
}
@keyframes listening-pulse {
  0%,
  100% {
    opacity: 0.35;
    transform: scale(0.85);
  }
  50% {
    opacity: 1;
    transform: scale(1);
  }
}
@media (prefers-reduced-motion: reduce) {
  .listening-dot {
    animation: none;
    opacity: 0.7;
  }
}

/* Session controls open/close on a single width transition. Animating
   grid-template-columns from 0fr → 1fr lets the pill grow to whatever the
   buttons and timer actually measure, with no hardcoded width. */
.mic-control {
  --ease-session: cubic-bezier(0.32, 0.72, 0, 1);
  transition: background-color 320ms var(--ease-session),
    box-shadow 320ms var(--ease-session);
}

.session-controls {
  transition: grid-template-columns 380ms var(--ease-session),
    opacity 180ms var(--ease-session);
}

/* One geometry for every button in the pill (mic, pause, stop) so their round
   hover states are identical circles that sit inside the pill's ring. The stop
   trigger is rendered by ConfirmDialog, hence :deep(). */
.mic-control :deep(.session-button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 1.5rem;
  width: 1.5rem;
  padding: 0;
  border-radius: 9999px;
}

.mic-control :deep(.session-button > span) {
  height: 0.875rem;
  width: 0.875rem;
}

/* Timer and "Paused" share a single grid cell so they cross-blur in place
   instead of shifting the pill as one replaces the other. */
.session-status {
  justify-items: center;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  user-select: none;
}

.session-status > span {
  grid-area: 1 / 1;
}

/* Reserve the width of the widest countdown ("175m left") so the pill holds
   its size when the shorter "Paused" label takes over. */
.session-status.has-timer {
  min-width: 3.5rem;
}

/* Opening: let the pill start widening before the controls fade in.
   Closing: fade out first so nothing clips as the width collapses. */
.mic-control.is-running .session-controls {
  transition-delay: 0ms, 140ms;
}

/* Idle mic breathes a soft ring so the operator knows where to start. The
   ring is a pseudo-element moved only by transform and opacity, so it runs on
   the compositor instead of repainting the header every frame. */
.mic-control :deep(.mic-idle-pulse) {
  position: relative;
}

.mic-control :deep(.mic-idle-pulse)::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: 0 0 0 2px rgb(168 85 247 / 0.45);
  pointer-events: none;
  animation: mic-idle-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}

@keyframes mic-idle-pulse {
  0% {
    transform: scale(1);
    opacity: 1;
  }
  70%,
  100% {
    transform: scale(1.4);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mic-control :deep(.mic-idle-pulse)::after {
    display: none;
  }
  .mic-control,
  .session-controls {
    transition-duration: 0ms;
    transition-delay: 0ms;
  }
}

.transcript-content {
  scrollbar-width: thin;
}
.jump-to-latest-mobile {
  bottom: var(--mobile-bar-space, 1rem);
}
.transcript-content::-webkit-scrollbar {
  width: 4px;
}
.transcript-content::-webkit-scrollbar-thumb {
  background-color: rgba(0, 0, 0, 0.2);
  border-radius: 2px;
}
</style>
