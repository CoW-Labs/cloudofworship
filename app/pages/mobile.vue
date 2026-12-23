<template>
  <div
    class="mobile-operator relative flex h-full min-h-0 flex-col overflow-hidden px-2 pt-2"
    :class="{ 'mobile-operator--transcribing': showTranscribingBar }"
  >
    <!-- CONTENT AREA — the grid and the tabs share it, one at a time.
         The tabs render inside it rather than over the whole viewport, so the
         action bar below and the app navbar above stay on screen and switching
         tabs never feels like leaving the app. -->
    <div class="mobile-content relative flex-1 min-w-0 min-h-0">
      <!-- DEFAULT VIEW: the slide grid. It is both the schedule and the way in
           to every slide, so it holds the screen and nothing is layered over it
           until the operator asks for something. -->
      <PreviewContent
        mobile
        class="h-full min-w-0 min-h-0"
        :transcribing="isTranscribing"
        @slide-created="onSlideCreated"
        @editor-visibility="mobileEditorOpen = $event"
        @open-transcript="openTranscribe"
      />

      <!-- FIRST RUN: a new signup's first Sunday, over the grid. Only while no
           tab is open, so the panels it sends them to are the real ones and
           coming back to the grid is what brings the next step up. -->
      <Transition name="fade-sm">
        <div
          v-if="showFirstRun && activeTab === null"
          class="absolute inset-x-0 bottom-0 z-10 p-1"
        >
          <LazyMobileFirstRun
            @open-action="openQuickAction"
            @finish="firstRunClosed = true"
          />
        </div>
      </Transition>

      <!-- INSTALL: offered once there is something worth coming back to, and
           never again after it is closed. Still in the account menu. -->
      <Transition name="fade-sm">
        <div
          v-if="showInstallCard"
          class="absolute inset-x-0 bottom-0 z-10 p-1"
        >
          <LazyMobileInstallCard @dismiss="installCardClosed = true" />
        </div>
      </Transition>

      <!-- QUICK ACTIONS: the same pane as the desktop left column, given the
           whole screen. Its own sub-pages (Bible, songs, hymns, media, library,
           templates, countdown, PDF import) already take over the pane on
           desktop, so they fill the sheet here without any special casing. -->
      <MobileSheet
        :model-value="activeTab === 'quick-actions'"
        title="Quick Actions"
        inline
        headerless
        @update:model-value="activeTab = null"
      >
        <QuickActions mobile class="h-full" />
      </MobileSheet>

      <!-- LIVE: the desktop console's right column, the live preview on top,
           the slide schedule under it, and the live-output menu (livestream link,
           blank) in its header. Unchanged apart from `mobile`, which swaps the
           draggable preview height for a fixed 16:9. -->
      <MobileSheet
        :model-value="activeTab === 'live'"
        title="Live"
        inline
        headerless
        @update:model-value="activeTab = null"
      >
        <LiveOutput mobile class="h-full min-h-0" @edit-slide="activeTab = null" />
      </MobileSheet>

      <!-- TRANSCRIBE: the desktop console's transcript panel, given the screen.
           Headerless like the other tabs — the panel carries its own title,
           session controls and "Close panel" action, so a sheet header would
           only repeat them. It is the one tab that stays mounted once opened:
           the panel owns the microphone and stops the session when it is torn
           down, and a sermon transcript has to survive the operator stepping
           away to take a slide live. -->
      <MobileSheet
        :model-value="activeTab === 'transcribe'"
        title="Transcribe"
        inline
        headerless
        :keep-mounted="transcribeOpened"
        @update:model-value="activeTab = null"
      >
        <TranscriptsPanel
          mobile
          :visible="activeTab === 'transcribe'"
          class="h-full min-h-0"
          @session="isTranscribing = $event"
          @close="activeTab = null"
        />
      </MobileSheet>

      <!-- SCHEDULES: switching which service you are working on. -->
      <MobileSheet
        :model-value="activeTab === 'schedules'"
        title="Schedules"
        inline
        headerless
        @update:model-value="activeTab = null"
      >
        <AppSection heading="Schedules" class="h-full min-h-0">
          <template #actions>
            <CowButton
              variant="primary"
              size="sm"
              class="min-h-10"
              @click="createScheduleFromList"
            >
              <PlusIcon class="size-4" aria-hidden="true" />
              Create schedule
            </CowButton>
          </template>
          <SchedulesList
            class="flex-1 min-h-0"
            @close="activeTab = null"
          />
        </AppSection>
      </MobileSheet>
    </div>

    <!-- A running session is invisible once the transcribe tab is closed, and a
         hot microphone that nobody can see is the wrong thing to leave on a
         phone. This is both the indicator and the way back into it. -->
    <Transition name="fade-sm">
      <button
        v-if="showTranscribingBar"
        type="button"
        class="transcribing-bar absolute inset-x-2 z-40 flex items-center justify-center gap-2 px-3 rounded-xl bg-red-50 dark:bg-[#2a1a1f] shadow-md text-red-600 dark:text-red-400 text-xs font-medium"
        @click="activeTab = 'transcribe'"
      >
        <span class="relative flex h-2 w-2 shrink-0">
          <span
            class="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 motion-safe:animate-ping"
          />
          <span class="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
        </span>
        Transcribing · tap to return
      </button>
    </Transition>

    <MobileActionBar
      :active-tab="activeTab"
      @open-quick-actions="toggleTab('quick-actions')"
      @open-schedules="toggleTab('schedules')"
      @open-live="toggleTab('live')"
    />
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from "~/store/app"
import { appWideActions } from "~/utils/constants"
import type { Song } from "~/types"
import type { Emitter } from "mitt"
import { useLocalStorage, useWakeLock } from "@vueuse/core"
import { isInstalledDisplay } from "~/utils/installPlatform"

definePageMeta({
  layout: "app",
})

useHead({
  title: "Cloud of Worship",
  link: [{ rel: "manifest", href: "/manifest.json" }],
  // `viewport-fit=cover` is what puts `env(safe-area-inset-*)` in play, which
  // the sheet header and the action bar use to clear the notch and the home
  // indicator. Pinch-zoom is deliberately left enabled, because `maximum-scale=1`
  // would block it, and someone reading small lyrics text on a phone is exactly
  // who needs it. iOS's own zoom-on-focus is handled in CSS below instead.
  meta: [
    {
      name: "viewport",
      content: "width=device-width, initial-scale=1, viewport-fit=cover",
    },
  ],
})

// One tab at a time, or none — the slide grid is what a closed tab returns to.
// Tapping the tab you are already on closes it, which is the only way back to
// the grid now that the tabs have no close button of their own.
type MobileTab = "quick-actions" | "schedules" | "live" | "transcribe"
const activeTab = ref<MobileTab | null>(null)
const mobileEditorOpen = ref(false)
// Quick Actions takes the whole screen, so the app navbar steps aside for it.
// The layout owns the navbar and reads this flag.
const mobileChromeHidden = useState("mobile-chrome-hidden", () => false)
watch(
  [activeTab, mobileEditorOpen],
  ([tab, editorOpen]) => {
    mobileChromeHidden.value = editorOpen || tab === "quick-actions"
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  mobileChromeHidden.value = false
})
const toggleTab = (tab: MobileTab) => {
  activeTab.value = activeTab.value === tab ? null : tab
}

// The Live tab is the preview of remote control for a Starter church: it sees
// the screens it could drive. Counted the same way as every other previewable
// Teams panel. openFeatureOrUpgrade only records the preview here, since the
// action is previewable; connecting is gated in LiveOutput.
const { openFeatureOrUpgrade, isTeamsPlan, isPlanKnown } = useSubscription()
watch(activeTab, (tab) => {
  // Before the plan loads every church reads as Starter; don't count a Teams
  // church's cold start as a preview.
  if (tab === "live" && isPlanKnown.value) {
    openFeatureOrUpgrade("mobile-remote-control")
  }
})

// "Transcribe Sermon" is a Quick Action rather than a bar tab — it is opened
// once at the start of a sermon, not switched between. The panel it opens is
// the desktop console's, which on desktop lives in the live column; here it
// needs the whole screen, so the route takes the action and opens its own tab
// instead (LiveOutput ignores the event when it is mobile).
const emitter = useNuxtApp().$emitter as Emitter<any>
const route = useRoute()
const createScheduleFromList = () => {
  activeTab.value = null
  emitter.emit(appWideActions.openScheduleModal)
}
const transcribeOpened = ref(false)
const isTranscribing = ref(false)
const showTranscribingBar = computed(
  () => isTranscribing.value && activeTab.value !== "transcribe"
)
const openTranscribe = () => {
  transcribeOpened.value = true
  activeTab.value = "transcribe"
}
emitter.on(appWideActions.newTranscribe, openTranscribe)
onBeforeUnmount(() => emitter.off(appWideActions.newTranscribe, openTranscribe))

// First run on a phone, for a new signup (`?newUser=1` survives the trip from
// signup and verify). Once started it carries on across reloads until they
// close it, even after the query is gone.
const firstRunProgress = useMobileFirstRunProgress()
const firstRunClosed = ref(false)
const showFirstRun = computed(
  () =>
    !firstRunClosed.value &&
    !firstRunProgress.value.finished &&
    (route.query.newUser === "1" || firstRunProgress.value.shown)
)

// Opens a Quick Actions panel by action name. QuickActions only exists while
// its tab is open, so the event is sent once it has mounted and is listening.
const openQuickAction = (action: string, payload?: unknown) => {
  const wasMounted = activeTab.value === "quick-actions"
  activeTab.value = "quick-actions"
  if (wasMounted) emitter.emit(action, payload)
  else nextTick(() => emitter.emit(action, payload))
}

const openRequestedQuickAction = ({ action, payload }: { action: string; payload?: unknown }) =>
  openQuickAction(action, payload)
emitter.on(appWideActions.openQuickActionPanel, openRequestedQuickAction)
onBeforeUnmount(() => emitter.off(appWideActions.openQuickActionPanel, openRequestedQuickAction))

// "Edit song in library" on a song (or song-setlist) slide opens the library's
// add-song form, which lives inside QuickActions. On this route QuickActions
// only exists while its tab is open, so the slide menu was emitting into
// nothing: the tab has to be opened first, and the event replayed once the
// panel is mounted and listening. The guard keeps the replay from re-entering
// this handler.
let replayingAddSong = false
const openAddSong = (song?: Song) => {
  if (replayingAddSong) return
  const wasMounted = activeTab.value === "quick-actions"
  activeTab.value = "quick-actions"
  if (wasMounted) return
  nextTick(() => {
    replayingAddSong = true
    try {
      emitter.emit(appWideActions.addSong, song)
    } finally {
      replayingAddSong = false
    }
  })
}
emitter.on(appWideActions.addSong, openAddSong)
onBeforeUnmount(() => emitter.off(appWideActions.addSong, openAddSong))

// Creating a slide steps out of the tab it was created from, so the editor is
// not left stacked behind it. Transcribe is the exception: it is a session the
// operator is watching, and a scripture it detected becoming a slide is not a
// reason to throw them out of it.
const onSlideCreated = () => {
  if (activeTab.value === "transcribe") return
  activeTab.value = null
}

// One open per page load, sent once the plan is known so the Starter vs Teams
// breakdown is real rather than the "free" that getCurrentPlan falls back to
// before the church lands.
const stopOpenedWatch = watch(
  isPlanKnown,
  (known) => {
    if (!known) return
    usePosthogCapture("MOBILE_APP_OPENED", {
      plan: isTeamsPlan.value ? "teams" : "free",
      newUser: route.query.newUser === "1",
      installed: isInstalledDisplay(),
    })
    queueMicrotask(() => stopOpenedWatch())
  },
  { immediate: true }
)

// The realtime session, identical to the desktop console's. A phone in a
// service is a full member of the schedule: its slides reach everyone else's
// grid, and theirs reach its own.
useOperatorSession()

// Schedules are switched from a sheet, so the sheet has to get out of the way
// once the switch lands, or the operator is left staring at the list while the
// grid behind it reloads.
const appStore = useAppStore()
watch(
  () => appStore.currentState.activeSchedule?._id,
  () => {
    if (activeTab.value === "schedules") activeTab.value = null
  }
)

const { canInstall, method: installMethod } = useInstallApp()
const installCardClosed = useLocalStorage("cow-install-card-closed", false)
const showInstallCard = computed(
  () =>
    canInstall.value &&
    !installCardClosed.value &&
    !showFirstRun.value &&
    activeTab.value === null &&
    !!appStore.currentState.activeSlides?.length
)
let installCardSeen = false
watch(
  showInstallCard,
  (shown) => {
    if (!shown || installCardSeen) return
    installCardSeen = true
    usePosthogCapture("INSTALL_PROMPT_SHOWN", {
      source: "mobile-card",
      method: installMethod.value,
    })
  },
  { immediate: true }
)

// A phone that locks itself mid-song is no remote. Stay awake while the Live
// tab is open or this phone is driving a screen; the rest of the time the
// battery wins.
const { isControllingRemoteHost } = useLiveOutputControl()
const { request: requestWakeLock, release: releaseWakeLock } = useWakeLock()
const keepAwake = computed(
  () => activeTab.value === "live" || isControllingRemoteHost.value
)
const letSleep = () => releaseWakeLock().catch(() => {})
let leftPage = false
watch(
  keepAwake,
  async (awake) => {
    if (!awake) return letSleep()
    // Refused in low power mode, which is the phone's call to make.
    await requestWakeLock("screen").catch(() => {})
    // The tab can close before the phone answers.
    if (leftPage || !keepAwake.value) letSleep()
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  leftPage = true
  letSleep()
})

// Settings, upgrade prompts and the shortcuts modal are owned by the `app`
// layout, which this route shares, so there is nothing to mount here.
</script>

<style scoped>
.mobile-operator {
  --mobile-bar-bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px));
  --mobile-bar-height: 3.75rem;
  --mobile-bar-top: calc(var(--mobile-bar-bottom) + var(--mobile-bar-height));
  --transcribing-bar-bottom: calc(var(--mobile-bar-top) + 0.75rem);
  --transcribing-bar-height: 2.25rem;
  padding-bottom: calc(var(--mobile-bar-top) + 1rem);
}

.mobile-operator--transcribing {
  padding-bottom: calc(var(--transcribing-bar-bottom) + var(--transcribing-bar-height) + 1rem);
}

.transcribing-bar {
  bottom: var(--transcribing-bar-bottom);
  min-height: var(--transcribing-bar-height);
}

</style>
