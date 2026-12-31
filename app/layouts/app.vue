<template>
  <div
    class="app-ctn flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden bg-gray-100 text dark:bg-[#111722]"
    :style="{
      paddingTop: 'env(safe-area-inset-top)',
      paddingLeft: 'env(safe-area-inset-left)',
      paddingRight: 'env(safe-area-inset-right)',
    }"
  >
    <template v-if="!loadingResources">
      <!-- Hidden, not unmounted, while a mobile tab takes the whole screen:
           the navbar registers its listeners once when it mounts. `contents`
           keeps the wrapper out of the layout when it is showing. -->
      <div v-show="!mobileChromeHidden" class="contents">
        <Navbar :app-version="appVersion" :online="isAppOnline" />
        <ClientOnly><LazyGuestStrip v-if="isGuest" /></ClientOnly>
      </div>
      <TopBanner :hidden="mobileChromeHidden">
        <slot />
      </TopBanner>
      <FullScreenLoader v-if="fullScreenLoading" />
      <ClientOnly>
        <Transition name="fade-sm">
          <OfflineNotification
            v-show="isOfflineToastOpen"
            @close="isOfflineToastOpen = false"
          />
        </Transition>
        <Transition name="fade-sm">
          <UpdateNotification />
        </Transition>
        <Transition name="fade-sm">
          <SongDestinationPrompt />
        </Transition>
        <AdvertModal
          v-model="showAdvertModal"
          :active-advert="currentState?.activeAdvert"
        />
        <UpgradePlanModal />
        <SlideConflictModal />
        <StreamPreflightModal v-if="isTauriApp" />
        <OnboardingTour />
        <SatisfactionPromptModal v-if="!isGuest" ref="satisfactionPrompt" />
        <LazyGuestModeHost v-if="isGuest" />
        <LazyInstallGuideModal v-if="installGuideOpen" />
        <LazyPillarPanel
          v-if="pillarEnabled"
          :open-source="pillarOpenSource"
          @open-request-handled="pillarOpenSource = null"
        />
      </ClientOnly>
    </template>
    <Transition name="fade-sm">
      <div
        v-if="loadingResources"
        class="loading-ctn h-[100vh] w-[100vw] fixed inset-0 z-50 grid place-items-center bg-white px-6 text-[#131724] dark:bg-[#131724] dark:text-white"
        :class="{ 'christmas-splash-active': showChristmasSplash }"
      >
        <div v-if="showChristmasSplash" class="christmas-splash-art" aria-hidden="true">
          <div class="christmas-splash-lights"></div>
          <div class="christmas-splash-grove"><span></span><span></span><span></span></div>
          <div class="christmas-splash-grove"><span></span><span></span><span></span></div>
        </div>
        <div class="wrapper flex w-full max-w-[324px] flex-col items-center">
          <CoWSplashLogo class="w-[76px] shrink-0" />

          <div
            class="christmas-splash-progress bar mt-[34px] h-1 w-full overflow-hidden rounded-full bg-[#e6e8ef] dark:bg-[#222838]"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="overallLoadingProgress"
            :aria-label="loadingDetail || currentLoadingTask.description"
          >
            <div
              class="h-full rounded-full bg-current transition-[width] duration-500 ease-out"
              :style="{ width: `${Math.max(overallLoadingProgress, 3)}%` }"
            />
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { desktopLiveWindowBounds } from "~/utils/desktopLiveWindowBounds"
import { liveWindowMode, opensFullscreen } from "~/utils/liveWindowMode"
import { publicStylesheet } from "~/utils/publicStylesheet"
import posthog from "posthog-js"
import { isNewCampaignAccount } from "~/utils/campaignEligibility"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import type { Church } from "~/store/auth"
import type { Emitter } from "mitt"
import type { User } from "~/store/auth"
import type {
  BackgroundVideo,
  Schedule,
  SlideStyle,
  Advert,
  Slide,
  Hymn,
  AppSettings,
  Countdown,
} from "~/types"
import type { BackgroundThrottlingPolicy } from "@tauri-apps/api/window"
import { useOnline } from "@vueuse/core"
import { appWideActions, backgroundTypes, WEBVIEW2_WINDOW_OPTIONS } from "~/utils/constants"
import { isRetryableMediaDownloadError } from "~/utils/mediaDownloadErrors"
import { safeDBOperation } from "~/composables/useIndexedDB"
import { invalidateHymnCache } from "~/composables/useHymn"
import { guestStarterTemplate } from "~/utils/scheduleTemplates"
import { onSocketConnected } from "~/composables/useSocketIO"
import { cloneDurableSlide } from "~/utils/durableSlide"
import { stageTimerReading } from "~/utils/stageTimer"
import { isMajorOrMinorUpdate } from "~/utils/whatsNew"

// Shown through 31 December, the church's local time. Keep in step with the
// same date in app/spa-loading-template.html. Remove both, and the attribute
// in nuxt.config.ts, in January.
const CHRISTMAS_SPLASH_ENDS = new Date(2027, 0, 1).getTime()
const showChristmasSplash =
  document.documentElement.getAttribute("data-splash-theme") === "christmas" &&
  Date.now() < CHRISTMAS_SPLASH_ENDS

useHead({
  title: "Cloud of Worship",
  link: [{ rel: "stylesheet", href: publicStylesheet("/css/main.css") }],
})

// Lock the document while the operator shell is mounted. The shell owns its own
// height, so the page itself must never scroll — that is what makes the app read
// as a desktop window instead of a web page. Toggled imperatively rather than
// through useHead so it only ever adds to the classes colour mode manages.
onMounted(() => {
  document.documentElement.classList.add("app-shell-locked")
})
onUnmounted(() => {
  document.documentElement.classList.remove("app-shell-locked")
})
const props = defineProps({
  appVersion: String,
})

const online = useOnline()
// Online and allowed to talk to our API: false for a guest (see useGuestMode).
const apiSync = useApiSync()
const { isGuest, record: guestRecord } = useGuestMode()
const appStore = useAppStore()
const authStore = useAuthStore()
const nuxtApp = useNuxtApp()
const resumeGuestWork = () => {
  if (!guestRecord.value || !authStore.user?.churchId) return
  void nuxtApp.runWithContext(() => useGuestMigration().resumeIfNeeded())
}
const loadingResources = ref<boolean>(true)
watch(apiSync, (isOnline) => {
  if (isOnline && !loadingResources.value) resumeGuestWork()
})
const downloadStep = ref<number>(0)
const downloadResource = ref<string>("")
const downloadProgress = ref<string>("0")
const fullScreenLoading = ref<boolean>(false)
const cachedVideosURLs = ref<BackgroundVideo[]>()
const isOfflineToastOpen = ref<boolean>(false)
const config = useRuntimeConfig()
const { getToken } = useAuthToken()
// shallowRef, not ref: a deep ref wraps every element in reactive(), and
// building that proxy reads `__v_isReadonly`/`__v_skip` off the object. On a
// cross-origin popup window those reads throw SecurityError — which is exactly
// what the 250ms checkWindowClose poll below was hitting. Vue must never touch
// these Window handles, so we keep the ref shallow and always assign a new
// array (a shallowRef ignores in-place mutation of the same reference).
const windowRefs = shallowRef<any[]>([])
const db = useIndexedDB()
const localMedia = useLocalMediaStorage()
const { appInfo, fetchAppInfo, refreshAppInfoSoon } = useAppInfo()
const { refreshLibrary } = useLibrary()
const { fetchPlans } = useSubscriptionPlans()
const { fetchUserSettings } = useUserSettings()
const { hasAccessToFeature, requireFeatureAccess, requireStreamingAccess, isStreamingPlusOnly } = useSubscription()
// Invites a free church typed in at signup go out once it can invite.
const { sendHeldInvitesIfAllowed } = useHeldInvites()
watch(
  () => hasAccessToFeature(appWideActions.openInviteModal),
  (canInvite) => {
    if (canInvite) sendHeldInvitesIfAllowed()
  },
  { immediate: true }
)
const { enabled: ndiOnlySetting } = useNdiOnlyMode()
// Stage, Slides and NDI-only Go Live are behind `ndi-offscreen-outputs`.
// Off, NDI is Live only and captures the open live window, as it always did.
const ndiOffscreen = useNdiOffscreenOutputs()
const ndiOnly = computed(() => ndiOnlySetting.value && ndiOffscreen.enabled.value)
const ndiBroadcast = useNdiBroadcast()
const ndiStageBroadcast = useNdiBroadcast("stage")
const ndiSlidesBroadcast = useNdiBroadcast("slides")
const { enabled: ndiStageEnabled } = useNdiOutputPreference("stage")
const { enabled: ndiSlidesEnabled } = useNdiOutputPreference("slides")
const streamOutput = useStreamOutput()
useNdiSceneBridge()
// Track stream status app-wide (not only while Live Stream Settings is open), so
// the Go Live controls always show whether the stream is live.
onMounted(() => streamOutput.initialize())
// Set while a "Go live and stream" request is opening the live window.
let pendingStreamGoLive = false
// Set when the operator chose "Live window only" in the pre-flight check.
let skipStreamThisGoLive = false
const isTauriApp = useTauri().isTauri
const { guideOpen: installGuideOpen } = useInstallApp()
// The panel's code only downloads for churches the flag is on for.
const { isEnabled: pillarEnabled } = useFeatureFlags("pillar")
// Set by the mobile route while Quick Actions is open, so it can have the whole
// screen. Nothing else sets it.
const mobileChromeHidden = useState("mobile-chrome-hidden", () => false)
let liveGeneration = 0

const { currentState } = storeToRefs(appStore)

const loadingTasks = [
  {
    id: "startup",
    label: "Account and app settings",
    description: "Checking your saved session and refreshing app settings.",
    icon: "i-lucide-user-check",
  },
  {
    id: "videos",
    label: "Background videos",
    description:
      "Preparing cached motion backgrounds without blocking the app.",
    icon: "i-lucide-video",
  },
  {
    id: "schedules",
    label: "Schedules and slides",
    description: "Merging online schedules with your local presentation data.",
    icon: "i-lucide-calendar-days",
  },
  {
    id: "bible",
    label: "Bible versions",
    description: "Making sure the default Bible text is available offline.",
    icon: "i-lucide-book-open",
  },
  {
    id: "hymns",
    label: "Hymns",
    description:
      "Checking the local hymn library and refreshing when possible.",
    icon: "i-lucide-music",
  },
  {
    id: "display",
    label: "Display setup",
    description: "Finding the best screen for live projection.",
    icon: "i-lucide-monitor-play",
  },
  {
    id: "ready",
    label: "Ready",
    description: "Finalizing your workspace.",
    icon: "i-lucide-check-circle",
  },
] as const

type LoadingTaskId = (typeof loadingTasks)[number]["id"]

const loadingTaskId = ref<LoadingTaskId>("startup")
const loadingDetail = ref<string>("Checking your saved workspace.")

const currentLoadingTaskIndex = computed(() => {
  const index = loadingTasks.findIndex(
    (task) => task.id === loadingTaskId.value
  )
  return Math.max(index, 0)
})

const currentLoadingTask = computed(() => {
  return loadingTasks[currentLoadingTaskIndex.value] || loadingTasks[0]
})

const currentTaskProgress = computed(() => {
  const progress = Number.parseInt(downloadProgress.value || "0", 10)
  return Number.isFinite(progress) ? Math.min(Math.max(progress, 0), 100) : 0
})

const overallLoadingProgress = computed(() => {
  const completedSteps = currentLoadingTaskIndex.value
  const currentStepRatio = currentTaskProgress.value / 100
  return Math.min(
    100,
    Math.round(
      ((completedSteps + currentStepRatio) / loadingTasks.length) * 100
    )
  )
})

const setLoadingTask = (
  taskId: LoadingTaskId,
  detail?: string,
  progress = 0
) => {
  loadingTaskId.value = taskId
  downloadStep.value = currentLoadingTaskIndex.value
  downloadResource.value =
    loadingTasks.find((task) => task.id === taskId)?.label || ""
  loadingDetail.value =
    detail || loadingTasks.find((task) => task.id === taskId)?.description || ""
  downloadProgress.value = `${progress}`
}

const isAppOnline = computed(() => {
  // TODO: Track WS requests if any fails up to 5 times concurrently, change to offline
  // if() {}
  isOfflineToastOpen.value = !online.value
  return online.value
})

const inaccessibleDateRemaining = computed(() => {
  const inaccessibleDate = new Date("2024-12-13T00:00:00.000Z")
  const now = new Date()
  const diff = inaccessibleDate.getTime() - now.getTime()
  return Math.floor(diff / (1000 * 60 * 60 * 24))
})

provide("windowRefs", windowRefs)

// Owning a live output window is what makes this device eligible to be driven
// from a phone — and, just as importantly, what makes every other device
// ineligible. useLiveOutputControl reads nothing else to decide it.
const localOutputPresent = useLocalOutputPresence()
watch(
  [windowRefs, () => ndiBroadcast.status.value.phase, () => ndiSlidesBroadcast.status.value.phase],
  ([refs, livePhase, slidesPhase]) => {
    localOutputPresent.value = (refs?.length ?? 0) > 0 || livePhase === "broadcasting" || slidesPhase === "broadcasting"
  },
  { immediate: true }
)

const fetchUser = async () => {
  const { data, error } = await useAPIFetch(`/user/auth`)
  if (data.value) {
    const user = data.value as unknown as User
    authStore.setUser(user)
    return user
  }
  return null
}

// Get Church Info and see if registered
const fetchChurch = async () => {
  const churchId = authStore.user?.churchId
  if (churchId) {
    const { data, error } = await useAPIFetch(
      `/church/${churchId}?teammates=true`
    )
    if (data.value) {
      const church = data.value as unknown as Church
      authStore.setChurch(church)
      // Song catalog syncs (non-destructively) via refreshLibrary() in the
      // Phase 2 background init — no separate fetch needed here.
    }
    if (error.value) {
      console.warn("Unable to refresh church information:", error.value)
    }
  } else {
    if (!authStore.user?._id) {
      navigateTo("/login")
      return
    }
    console.warn("No church ID available; keeping local app state.")
  }
}

/**
 * Keep the cached subscription plan fresh while the app is open.
 *
 * Every paid gate reads the plan out of persisted state, and that copy is only
 * trusted for PLAN_GRACE_PERIOD_MS after the API last confirmed it. Boot alone
 * is not enough: an operator leaves this window open across a whole service,
 * and often across an upgrade they just paid for on their phone. Refreshing on
 * focus, and when the connection comes back, picks up an upgrade and a
 * downgrade alike — without putting a network call on the gate itself, which
 * would break the app for the offline services we support.
 *
 * Throttled, because focus fires on every alt-tab between this window and the
 * live output, which during a service is constant.
 */
const { refreshSubscriptionDetails } = useSubscriptionDetails()
const PLAN_REVALIDATE_INTERVAL_MS = 5 * 60 * 1000
// Seeded at setup so the boot fetch counts as the first confirmation.
let lastPlanRevalidateAt = Date.now()

const revalidateChurchPlan = () => {
  if (!apiSync.value) return
  if (!authStore.user?.churchId) return
  if (Date.now() - lastPlanRevalidateAt < PLAN_REVALIDATE_INTERVAL_MS) return

  lastPlanRevalidateAt = Date.now()
  // Not awaited: the plan check never blocks the window. Details follow the
  // church so a plan that just changed decides whether they are fetched.
  void fetchChurch().then(() => refreshSubscriptionDetails())
}

onMounted(() => {
  window.addEventListener("focus", revalidateChurchPlan)
})
onUnmounted(() => {
  window.removeEventListener("focus", revalidateChurchPlan)
})

// Schedule links: opened from the URL during boot, or pasted into the app (the
// desktop app has no address bar, so pasting is how a link gets in there).
const { takeOpeningScheduleLink, resolveLinkedSchedule, onSchedulePaste } =
  useScheduleLink()
onMounted(() => {
  window.addEventListener("paste", onSchedulePaste)
})
onUnmounted(() => {
  window.removeEventListener("paste", onSchedulePaste)
})

watch(online, (isOnline) => {
  // Coming back from a dropout is the other moment the cached plan is most
  // likely to be out of date.
  if (isOnline) revalidateChurchPlan()
})

// Media that was saved on this device but never reached the cloud (a dropped
// upload, or added offline) is re-uploaded when the connection returns and
// whenever a schedule finishes loading. A short delay keeps it out of the way
// of the loads that matter first.
const { retryActiveScheduleUploads } = useCloudUploadRetry()
let cloudRetryTimer: ReturnType<typeof setTimeout> | undefined
// Held until the timer fires, so a schedule load landing in the same 5s does
// not cancel a reconnect's shortcut past the backoff.
let cloudRetryAfterReconnect = false
const scheduleCloudRetry = (reconnected = false) => {
  cloudRetryAfterReconnect ||= reconnected
  clearTimeout(cloudRetryTimer)
  cloudRetryTimer = setTimeout(() => {
    const afterReconnect = cloudRetryAfterReconnect
    cloudRetryAfterReconnect = false
    if (!apiSync.value) return
    retryActiveScheduleUploads({ reconnected: afterReconnect }).catch((err) =>
      console.error("Cloud upload retry sweep failed:", err)
    )
  }, 5000)
}
watch(online, (isOnline) => {
  if (isOnline) scheduleCloudRetry(true)
})
// A socket reconnect is the signal for a flaky connection recovering while
// the browser still reports online, which the watcher above never sees.
const stopCloudRetryOnConnect = onSocketConnected(() => scheduleCloudRetry(true))
watch(
  () => appStore.currentState.slidesLoading,
  (loading, wasLoading) => {
    if (wasLoading && !loading) scheduleCloudRetry()
  }
)
onUnmounted(() => {
  clearTimeout(cloudRetryTimer)
  stopCloudRetryOnConnect()
})

const fetchHymns = async () => {
  if (isGuest.value) {
    await loadBundledHymns()
    return
  }
  if (!online.value) {
    setLoadingTask(
      "hymns",
      "Offline: using hymns already saved on this device.",
      100
    )
    return
  }

  try {
    setLoadingTask("hymns", "Checking the local hymn library.", 10)
    let hymnCount: any
    const hymns = await db.bibleAndHymns.get("hymns")
    const tokenValue = getToken()

    hymnCount = await fetch(`${config.public.BASE_URL}/hymn/count`, {
      headers: {
        Authorization: `Bearer ${tokenValue}`,
        ...(config.public.NODE_ENV === "development"
          ? { "x-dev-token": config.public.DEV_TOKEN }
          : {}),
      },
    })
    hymnCount = await hymnCount.json()

    if (hymns?.data?.length !== hymnCount) {
      await db.bibleAndHymns
        .delete("hymns")
        .catch((err) => console.error("Failed to delete hymns:", err))
      setLoadingTask("hymns", "Downloading the latest hymn library.", 0)
      let hymns = await useDetailedFetch(
        `${config.public.BASE_URL}/hymn`,
        downloadProgress,
        {
          headers: {
            Authorization: `Bearer ${tokenValue}`,
          },
        }
      )
      hymns = await hymns.json()
      await safeDBOperation((d) => d.bibleAndHymns.put(tempBibleVersion("hymns", hymns)))
      // The lookup index is built once per window from the old record
      invalidateHymnCache()
      // Quick search and the hymn panel read their copy when they mount, which
      // on a device's first session is before this download lands.
      useGlobalEmit(appWideActions.hymnsUpdated)
    } else {
      setLoadingTask("hymns", "Hymns are already available offline.", 100)
    }
  } catch (err) {
    console.warn(
      "Failed to refresh hymns; using local cache if available:",
      err
    )
    setLoadingTask(
      "hymns",
      "Unable to refresh hymns. Local cache will be used.",
      100
    )
  }
}

// A guest cannot reach the hymn API, so the copy shipped with the app is used.
const loadBundledHymns = async () => {
  try {
    const db = useIndexedDB()
    if ((await db.bibleAndHymns.get("hymns"))?.data?.length) return
    const hymns = await $fetch<any[]>("/hymns.json")
    await safeDBOperation((d) => d.bibleAndHymns.put(tempBibleVersion("hymns", hymns)))
    invalidateHymnCache()
    useGlobalEmit(appWideActions.hymnsUpdated)
  } catch (err) {
    console.warn("Failed to load bundled hymns:", err)
  }
}

// LISTEN TO EVENTS
const emitter = useNuxtApp().$emitter as Emitter<any>

// Keep the request in the layout while the panel's chunk is loading.
const pillarOpenSource = ref<string | null>(null)
const requestPillarOpen = (source = "event") => {
  if (pillarEnabled.value && currentState.value.activeSchedule?._id) {
    pillarOpenSource.value = source
  }
}
emitter.on(appWideActions.openPillar, requestPillarOpen)
onScopeDispose(() => emitter.off(appWideActions.openPillar, requestPillarOpen))

emitter.on("app-loading", (loading) => {
  fullScreenLoading.value = loading
})

// PWA install/refresh/cancel logic removed

emitter.on("close-offline-toast", () => {
  isOfflineToastOpen.value = false
})

emitter.on("selected-schedule", (schedule: Schedule) => {
  appStore.setSlidesLoading(true)
  // Anything that still escapes must not leave the schedule stuck loading.
  retrieveAllMediaFilesFromDB().catch((error) => {
    console.error("Media rehydration failed:", error)
    appStore.setSlidesLoading(false)
  })
})

emitter.on("go-live", async (options?: { stream?: boolean }) => {
  const { isTauri } = useTauri()
  // Asked to stream without Teams Plus: the upgrade modal, and nothing opens.
  if (options?.stream && !(await requireStreamingAccess())) return
  // "Go live and stream" in the Go Live menu streams this once; the settings
  // toggle streams on every Go Live.
  pendingStreamGoLive = options?.stream === true
  skipStreamThisGoLive = false

  // A stream was asked for but the saved rule says no. Re-read it before
  // anything below decides, in case an admin has since opened streaming up.
  // Waits a moment at most, and only on this path.
  if (isStreamRequested() && !hasAccessToFeature(DIRECT_STREAMING)) {
    await refreshAppInfoSoon()
  }

  // Check the connection and sound first, unless the operator turned that off.
  if (willStreamOnGoLive() && streamOutput.checkBeforeStreaming.value) {
    const choice = await streamOutput.requestPreflight()
    if (choice === "cancel") {
      pendingStreamGoLive = false
      return
    }
    skipStreamThisGoLive = choice === "window-only"
  }

  let browserLiveOpening: Promise<void> | undefined
  if (isTauri && ndiOnly.value && !willStreamOnGoLive()) {
    if (!appStore.currentState.settings.ndiEnabled && !ndiStageEnabled.value && !ndiSlidesEnabled.value) {
      useToast().add({title:"Enable an NDI output in NDI / Live Stream Settings first",icon:"i-ph-info",color:"amber"})
    } else await startConfiguredNdiOutputs()
    pendingStreamGoLive = false
    skipStreamThisGoLive = false
    usePosthogCapture("GO_LIVE_BUTTON_CLICKED", { outputMode: "ndi" })
    return
  }
  if (isTauri) {
    await openTauriLiveWindow()
  } else {
    browserLiveOpening = openWindows()
  }

  // Go Live is unchanged unless a screen is assigned to the slides-only
  // display. Only then wait for the live window, which owns the screen prompt.
  if (appStore.currentState.slidesDisplayLabel) {
    await browserLiveOpening
    await openSlidesOutput()
  }

  // One flow: once the live window is up, also start the online stream if the
  // operator asked for it and entered a key.
  await startYoutubeForLiveWindow()
  tellStreamingNeedsPlus()
  pendingStreamGoLive = false
  skipStreamThisGoLive = false

  usePosthogCapture("GO_LIVE_BUTTON_CLICKED")
})

emitter.on("close-live-window", async () => {
  await closeAllWindows()
  usePosthogCapture("CLOSE_LIVE_WINDOW_BUTTON_CLICKED")
})

emitter.on(appWideActions.openStageDisplay, async () => {
  const { isTauri } = useTauri()

  if (isTauri) {
    await openTauriStageWindow()
  } else {
    await openStageDisplayWindow()
  }

  usePosthogCapture("STAGE_DISPLAY_OPENED")
})

// The operator's copy of the stage timer. `useStageTimerSync` keeps it level
// with the stage display windows, so the quick actions below drive the clock
// the band is reading even though this window never shows it.
const stageTimer = useStageTimerSync()

const announceStageTimer = (
  command: "start" | "stop" | "restart" | "countdown" | "clear-countdown",
  title: string,
  description: string
) => {
  useToast().add({
    title,
    description,
    icon: "i-bx-stopwatch",
    timeout: 3000,
  })
  usePosthogCapture("STAGE_TIMER_CONTROLLED", { command })
}

emitter.on(appWideActions.startStageTimer, () => {
  const isCountdown = stageTimer.isCountdown.value
  const wasRunning = stageTimer.isRunning.value
  const started = stageTimer.start()
  const reading = useMilliToTimeString(stageTimerReading(started))

  announceStageTimer(
    "start",
    isCountdown
      ? wasRunning
        ? "Stage countdown is already running"
        : "Stage countdown started"
      : wasRunning
      ? "Stage timer is already running"
      : "Stage timer started",
    isCountdown
      ? wasRunning
        ? `${reading} remaining on the stage display.`
        : `Counting down from ${reading} on the stage display.`
      : wasRunning || reading === "00:00:00"
      ? "Counting up on the stage display."
      : `Resumed from ${reading}.`
  )
})

emitter.on(appWideActions.stopStageTimer, () => {
  const isCountdown = stageTimer.isCountdown.value
  const wasRunning = stageTimer.isRunning.value
  const stopped = stageTimer.stop()
  const reading = useMilliToTimeString(stageTimerReading(stopped))

  announceStageTimer(
    "stop",
    isCountdown
      ? wasRunning
        ? "Stage countdown paused"
        : "Stage countdown is already paused"
      : wasRunning
      ? "Stage timer stopped"
      : "Stage timer is not running",
    `Holding at ${reading}${isCountdown ? " remaining" : ""}.`
  )
})

emitter.on(appWideActions.restartStageTimer, () => {
  stageTimer.restart()

  announceStageTimer(
    "restart",
    stageTimer.isCountdown.value
      ? "Stage countdown restarted"
      : "Stage timer restarted",
    `Back to ${useMilliToTimeString(
      stageTimer.timer.value.mode === "countdown"
        ? stageTimer.timer.value.durationMs
        : 0
    )} and counting.`
  )
})

// A payload is a countdown to run; without one the quick action is just
// asking for the panel, which QuickActions opens on the stage tab.
emitter.on(appWideActions.newStageCountdown, (countdown?: Countdown) => {
  if (!countdown?.time) return
  stageTimer.startCountdown(countdown)

  announceStageTimer(
    "countdown",
    "Stage countdown started",
    `${useMilliToTimeString(
      useTimeStringToMilli(countdown.time)
    )} on the stage display. The congregation's screen is untouched.`
  )
})

emitter.on(appWideActions.clearStageCountdown, () => {
  if (!stageTimer.isCountdown.value) {
    announceStageTimer(
      "clear-countdown",
      "No stage countdown to clear",
      "The stage clock is unchanged."
    )
    return
  }
  stageTimer.clearCountdown()

  announceStageTimer(
    "clear-countdown",
    "Stage countdown cleared",
    "The stage display is back to the service timer."
  )
})

const saveAllBackgroundVideos = async (options?: { wait?: boolean }) => {
  const videoIds = [1, 2, 3, 4, 5, 6, 9, 10]
  const savedKeys = new Set(
    (await localMedia.listRecords()).map((record) => record.key)
  )
  const missingVideoIds = videoIds.filter(
    (id) => !savedKeys.has(`/video-bg-${id}.mp4`)
  )

  if (missingVideoIds.length === 0) {
    setLoadingTask("videos", "Background videos are already cached.", 100)
    return
  }

  setLoadingTask(
    "videos",
    `Caching ${missingVideoIds.length} background videos in the background.`,
    100
  )

  const downloadMissingVideos = async () => {
    const downloadVideo = async (id: number) => {
      try {
        const url = await backgroundVideoAssetUrl(id)
        await localMedia.downloadToLocal({
          key: `/video-bg-${id}.mp4`,
          groupId: `/video-bg-${id}.mp4`,
          category: "preset",
          kind: "video",
          url,
          mimeType: "video/mp4",
          recoverable: true,
          onProgress: (fraction) => {
            if (options?.wait && Number.isFinite(fraction)) {
              downloadProgress.value = (fraction * 100).toFixed(2)
            }
          },
        })
      } catch (err) {
        console.warn(`Failed to download video-bg-${id} (offline?):`, err)
      }
    }

    const batchSize = 2
    for (let i = 0; i < missingVideoIds.length; i += batchSize) {
      await Promise.all(missingVideoIds.slice(i, i + batchSize).map(downloadVideo))
    }
  }

  if (options?.wait) {
    await downloadMissingVideos()
  } else {
    downloadMissingVideos().catch((err) => {
      console.warn("Failed to cache background videos:", err)
    })
  }
}

const tempBibleVersion = (version: string, data: any) => ({
  id: version,
  data,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
})

const ensureKjvBible = async () => {
  const db = useIndexedDB()
  if (await db.bibleAndHymns.get("KJV")) return
  try {
    let kjvBible = await useDetailedFetch(
      await bibleVersionAssetUrl("KJV"),
      downloadProgress
    )
    kjvBible = await kjvBible.json()
    await safeDBOperation((d) => d.bibleAndHymns.put(tempBibleVersion("KJV", kjvBible)))
  } catch (err) {
    console.warn("Failed to download KJV Bible:", err)
  }
}

/**
 * A guest's first visit opens on a ready service instead of a blank page:
 * a countdown, a welcome and John 3:16, all on this device only. Later
 * visits keep whatever they have.
 */
const ensureGuestStarterSchedule = async () => {
  if (appStore.currentState.schedules?.length) return
  setLoadingTask("startup", "Setting up your first service.", 90)
  await useScheduleTemplates().createScheduleFromTemplate(
    guestStarterTemplate,
    "Sunday Service"
  )
}

const showAdvertModal = ref(false)
const SHOWN_ADVERTS_KEY = "cow-shown-advert-ids"

const getShownAdvertIds = (): string[] =>
  JSON.parse(localStorage.getItem(SHOWN_ADVERTS_KEY) || "[]")

const markAdvertAsShown = (id: string) => {
  const shownIds = getShownAdvertIds()
  if (!shownIds.includes(id)) {
    shownIds.push(id)
    localStorage.setItem(SHOWN_ADVERTS_KEY, JSON.stringify(shownIds))
  }
}

const fetchActiveAdvert = async () => {
  const history = getShownAdvertIds()
  const exclusionLimit = 200
  const exclude = history.slice(-exclusionLimit).join(",")
  // Keep the URL bounded and use ranked candidates when some of the history
  // can only be checked on this device.
  const { data } = await useAPIFetch<Advert | Advert[]>("/advert/active", {
    query: {
      exclude: exclude || undefined,
      ranked: history.length > exclusionLimit ? "true" : undefined,
    },
  })
  const candidates = Array.isArray(data.value) ? data.value : [data.value]
  const shownIds = new Set(getShownAdvertIds())
  const advert = candidates.find(candidate => candidate && !shownIds.has(candidate._id)) ?? null
  appStore.setActiveAdvert(advert)
  return advert
}

const downloadEssentialResources = async () => {
  const db = useIndexedDB()
  loadingResources.value = true

  // ── Phase 1: Critical path ────────────────────────────────────────────────
  // Only what the workspace needs to render. Everything else runs in the
  // background after the loading screen is dismissed.
  setLoadingTask("startup", "Refreshing account, church, and schedules.", 5)

  if (apiSync.value) {
    // fetchChurch() and retrieveSchedules() read churchId out of the store
    // rather than taking it as an argument, so they can only run alongside
    // fetchUser() once something has already put it there. After the first
    // successful load it is in persisted state, and the three calls have no
    // real ordering dependency — sharing one round trip instead of two.
    //
    // On a cold device they stay behind fetchUser(): fetchChurch() with no
    // user in the store takes its no-churchId branch and redirects a
    // perfectly valid session to /login.
    const cachedChurchId = authStore.user?.churchId || authStore.church?._id

    const userRequest = fetchUser()
    const warmRequest = cachedChurchId
      ? Promise.allSettled([fetchChurch(), retrieveSchedules()])
      : null

    const user = await userRequest

    if (!user && !authStore.user?._id) {
      loadingResources.value = false
      navigateTo("/login")
      return
    }

    if (authStore.user?.emailVerified === false) {
      loadingResources.value = false
      navigateTo("/verify")
      return
    }

    if (warmRequest) {
      await warmRequest

      // The warm pass keyed off the cached church. If the account has since
      // been moved to a different one, it fetched the wrong church's data and
      // has to be redone against the identity the server just confirmed.
      if (user?.churchId && user.churchId !== cachedChurchId) {
        await Promise.allSettled([fetchChurch(), retrieveSchedules()])
      }
    } else {
      await Promise.allSettled([fetchChurch(), retrieveSchedules()])
    }
  } else if (isGuest.value) {
    await ensureGuestStarterSchedule()
  } else {
    setLoadingTask("startup", "Offline: using saved account and app settings.", 100)
    await retrieveSchedules()
  }

  // A schedule link (`/?schedule=<id>`) opens that schedule instead of the one
  // last used on this device. The list was just fetched, so this is a lookup,
  // and it lands before the workspace shows so the old schedule never flashes.
  const linkedScheduleId = takeOpeningScheduleLink()
  if (linkedScheduleId) {
    const linkedSchedule = await resolveLinkedSchedule(linkedScheduleId, {
      refresh: false,
    })
    if (linkedSchedule) {
      appStore.setActiveSchedule(linkedSchedule)
      usePosthogCapture("SCHEDULE_OPENED_FROM_LINK", {
        scheduleId: linkedSchedule._id,
        scheduleName: linkedSchedule.name,
        source: "url",
      })
    }
  }

  setLoadingTask("ready", "Opening your workspace.", 100)
  loadingResources.value = false

  await nextTick()
  useGlobalEmit(
    appWideActions.selectedSchedule,
    appStore.currentState.activeSchedule?._id
  )
  overrideAppSettings()
  if (apiSync.value && authStore.user?.churchId) resumeGuestWork()

  // ── Phase 2: Background ───────────────────────────────────────────────────
  // These run after the workspace is visible. Errors are isolated and non-fatal.
  if (online.value) {
    Promise.allSettled([
      // App info then populate Bible version options (chained dependency)
      fetchAppInfo().then(async () => {
        const { populateBibleVersionOptions } = useBibleVersionManager()
        await populateBibleVersionOptions(
          appInfo.value?.bibleVersions?.length
            ? appInfo.value.bibleVersions
            : undefined
        )
      }),
      apiSync.value ? refreshLibrary() : null,
      apiSync.value ? fetchPlans() : null,
      // Feeds the expiry banner. Background only, never awaited by the UI.
      apiSync.value ? refreshSubscriptionDetails() : null,
      saveAllBackgroundVideos(),
      // KJV Bible — only downloads once per device
      ensureKjvBible(),
      fetchHymns(),
      // User settings + preferred non-KJV Bible version
      (async () => {
        if (!authStore.user?._id) return
        const userSettings = await fetchUserSettings()
        const preferredVersion =
          userSettings?.defaultBibleVersion ||
          appStore.currentState.settings.defaultBibleVersion
        if (preferredVersion && preferredVersion !== "KJV") {
          const { isBibleVersionDownloaded, downloadBibleVersion } =
            useBibleVersionManager()
          const alreadyDownloaded = await isBibleVersionDownloaded(preferredVersion)
          if (!alreadyDownloaded) {
            try {
              await downloadBibleVersion(preferredVersion)
            } catch (err) {
              console.error(`Failed to auto-download ${preferredVersion}:`, err)
            }
          }
        }
      })(),
    ])

    // Secondary display detection — fire and forget, go-live flows self-detect
    useAutoDetectSecondaryDisplay()
  }
}

let whatsNewTimer: ReturnType<typeof setTimeout>
onBeforeUnmount(() => clearTimeout(whatsNewTimer))

const overrideAppSettings = async () => {
  const currentAppSettings = appStore.currentState.settings
  // Override App Settings if current app version mismatches appVersion in state
  // TODO: When appSettings is editable by user, it must take preference over system settings and override
  if (props.appVersion && currentAppSettings.appVersion !== props.appVersion) {
    clearTimeout(whatsNewTimer)
    if (currentAppSettings.appVersion && isMajorOrMinorUpdate(currentAppSettings.appVersion, props.appVersion)) {
      whatsNewTimer = setTimeout(() => {
        useGlobalEmit(appWideActions.showChangelog, "version-update")
      }, 2000)
    }

    // Any setting added here overrides user and previous system setting
    // Remove setting property here if it is defined by the user.
    appStore.setAppSettings({
      ...currentAppSettings,
      appVersion: props.appVersion,
      // TODO: Remove commented settings and TODO above if all checks out - after upload
      // defaultBackground: {
      //   hymn: {
      //     backgroundType: "video",
      //     background: cachedVideosURLs.value?.[0].url!!,
      //     backgroundVideoKey: "/video-bg-1.mp4",
      //   },
      //   bible: {
      //     backgroundType: "video",
      //     background: cachedVideosURLs.value?.[0].url!!,
      //     backgroundVideoKey: "/video-bg-3.mp4",
      //   },
      //   text: {
      //     backgroundType: "video",
      //     background: cachedVideosURLs.value?.[0].url!!,
      //     backgroundVideoKey: "/video-bg-4.mp4",
      //   },
      // },
      // slideStyles: {
      //   blur: 0.5,
      //   brightness: 50,
      //   linesPerSlide: 4,
      //   alignment: "center",
      //   windowPadding: { left: 24, right: 24, top: 24, bottom: 24 },
      // } as SlideStyle,
    })
  }
}

const retrieveSchedules = async () => {
  const churchId = authStore.user?.churchId || authStore.church?._id
  if (!apiSync.value) {
    setLoadingTask(
      "schedules",
      "Offline: using schedules saved on this device.",
      100
    )
    return
  }

  if (!churchId) {
    setLoadingTask(
      "schedules",
      "No church ID found. Keeping local schedules.",
      100
    )
    return
  }

  downloadProgress.value = "0"
  const { data } = await useAPIFetch(`/church/${churchId}/schedules`)

  const schedules = data.value ? (data.value as unknown as Schedule[]) : []
  const mergedSchedules = mergeSchedulesWithGuestDrafts(
    [...schedules],
    appStore.currentState.schedules
  )

  mergedSchedules?.sort(
    (scheduleA, scheduleB) =>
      (scheduleActivityTime(scheduleB) || 0) - (scheduleActivityTime(scheduleA) || 0)
  )
  appStore.setSchedules(mergedSchedules)
  setLoadingTask("schedules", "Schedules and slides are ready.", 100)
}

/**
 * Drop a media key that will never resolve again, so the next launch stops
 * reaching for it. The resolved URL is deliberately left alone: it is what the
 * background still renders from, and a key with no file behind it is the only
 * part that is wrong.
 */
const forgetSettingsBackgroundKey = (
  label: "default-background" | "intermission"
) => {
  if (label === "default-background") {
    const current = appStore.currentState.settings.defaultBackground?.default
    appStore.setDefaultSlideBackground(
      current?.backgroundType || backgroundTypes.image,
      current?.background || "",
      current?.backgroundVideoKey ?? null,
      null
    )
    return
  }

  const blank = appStore.currentState.settings.intermission
  appStore.setBlankSettings({
    ...blank,
    mode: blank?.mode || "default",
    backgroundImageKey: null,
  })
}

// The two settings backgrounds are fetched before any slide is rehydrated.
// When the hosted file is gone (deleted from the media library while still
// set as a background — S3 answers 403, not 404, for a missing key) the
// download threw straight out of `retrieveAllMediaFilesFromDB`, so no slide
// was rehydrated and the schedule stayed in its loading state for the whole
// service. Keep the remote URL, report once, and move on.
//
// "Once" has to mean once: a deleted file fails identically on every launch,
// so without forgetting the key the same church re-reports the same dead
// background for the rest of the account's life. Only permanent failures are
// forgotten — an offline launch must still find the key waiting for it.
const ensureSettingsBackgroundLocal = async (
  label: "default-background" | "intermission",
  key: string,
  url: string | undefined
) => {
  const mediaStorage = useLocalMediaStorage()
  try {
    return await mediaStorage.ensureLocal(key, {
      url,
      category: "background",
      kind: "image",
      groupId: key,
    })
  } catch (error) {
    console.warn(`Settings ${label} could not be made local:`, error)

    if (isRetryableMediaDownloadError(error)) {
      // No status means the request never got through: the church's connection,
      // not a fault in the app.
      const status = (error as { status?: number })?.status
      if (status) {
        posthog.captureException?.(error as Error, {
          source: "retrieveAllMediaFilesFromDB",
          setting: label,
          media_key: key,
          status,
        })
      }
      return null
    }

    forgetSettingsBackgroundKey(label)
    return null
  }
}

const retrieveAllMediaFilesFromDB = async () => {
  const db = useIndexedDB()

  const defaultBackground =
    appStore.currentState.settings.defaultBackground.default
  if (defaultBackground?.backgroundImageKey) {
    const url = await ensureSettingsBackgroundLocal(
      "default-background",
      defaultBackground.backgroundImageKey,
      defaultBackground.background
    )
    if (url) defaultBackground.background = url
  }

  const blank = appStore.currentState.settings.intermission
  if (blank?.backgroundImageKey) {
    const url = await ensureSettingsBackgroundLocal(
      "intermission",
      blank.backgroundImageKey,
      blank.background
    )
    if (url) blank.background = url
  }

  // For active slides - use Promise.all instead of forEach
  const slides = [...appStore.activeSlides]

  // Rehydrate each slide through the active platform media backend.
  // Local-only here (allowDownload: false) so startup stays cheap; missing
  // copies are pulled later by the non-blocking prefetch below. The helper is
  // Local-first, so a slide whose durable `background` is now a hosted
  // https URL still plays from its local copy instead of streaming.
  const { rehydrateSlideMedia, prefetchScheduleMedia } = useSlideMediaCache()

  // Process slides in parallel but in small batches to avoid blocking
  const processSlidesInBatches = async (
    slidesToProcess: Slide[],
    batchSize = 5
  ) => {
    for (let i = 0; i < slidesToProcess.length; i += batchSize) {
      const batch = slidesToProcess.slice(i, i + batchSize)
      await Promise.all(
        batch.map((slide: Slide) =>
          rehydrateSlideMedia(slide, { allowDownload: false })
        )
      )
    }
  }

  await processSlidesInBatches(slides)
  // `slides` holds the store's own slide objects, and rehydration rewrites
  // their URLs in place, so the store is already current. Writing the snapshot
  // back would also undo anything that landed while this pass was awaiting —
  // a schedule the server refreshed, or a slide another window added.
  appStore.setSlidesLoading(false)

  // Idle prefetch: prepare all downloadable schedule media without blocking
  // startup.
  prefetchScheduleMedia(slides, appStore.currentState.liveSlideId).catch((err) =>
    console.warn("Background media prefetch failed:", err)
  )

  // For saved slides - process asynchronously without blocking
  db.library
    .where("type")
    .equals("slide")
    .toArray()
    .then((savedSlides) => {
      // Process saved slides in background
      savedSlides?.forEach(async (item) => {
        const content = item.content as Slide
        const rehydrated = await rehydrateSlideMedia(content, {
          allowDownload: false,
        })
        // Store the recoverable form, never the resolved one. Writing the
        // rehydrated slide straight back baked this session's blob:/asset:
        // URLs into the row, and those are dead on the next launch — the
        // library kept a permanent pointer to nothing.
        await db.library.update(item.id, {
          ...item,
          content: await cloneDurableSlide(rehydrated),
        })
      })
    })
    .catch((err) => console.error("Failed to get saved slides:", err))

  setCachedVideosURL()
}

const setCachedVideosURL = async () => {
  const cachedVideos = await useBackgroundVideos()
  cachedVideosURLs.value = cachedVideos
  appStore.setBackgroundVideos(cachedVideos)
}

// WINDOW MANAGEMENT CODE STARTS HERE

// Tauri window management for desktop app
async function startConfiguredNdiOutputs() {
  const offscreen = ndiOffscreen.check()
  const outputs = [
    { enabled: appStore.currentState.settings.ndiEnabled, broadcast: ndiBroadcast },
    { enabled: offscreen && ndiStageEnabled.value && hasAccessToFeature("open-stage-display"), broadcast: ndiStageBroadcast },
    { enabled: offscreen && ndiSlidesEnabled.value, broadcast: ndiSlidesBroadcast },
  ]
  await Promise.all(outputs.filter((output) => output.enabled).map(async ({ broadcast }) => {
    try { await broadcast.start() }
    catch (error: any) {
      useToast().add({ title: "An NDI output could not start", description: error?.message, icon: "i-bx-info-circle", color: "amber" })
    }
  }))
}

// Mirrors startConfiguredNdiOutputs: when the operator has turned on "stream when I go live"
// and entered a key, start the broadcast once
// the live window is open (it is captured by window ID; see useStreamOutput).
function willStreamOnGoLive() {
  return isStreamRequested() && hasAccessToFeature(DIRECT_STREAMING)
}

/** Whether this Go Live should stream, before asking if the plan allows it. */
function isStreamRequested() {
  return (
    useTauri().isTauri &&
    !skipStreamThisGoLive &&
    (pendingStreamGoLive || streamOutput.streamOnGoLive.value) &&
    streamOutput.hasStreamKey.value
  )
}

// "Stream when I go live" is still on from before streaming moved to Teams
// Plus. The live window opens as always, mid-service or not; this only says why
// nothing is being streamed, once per session.
let toldStreamingNeedsPlus = false
function tellStreamingNeedsPlus() {
  if (
    toldStreamingNeedsPlus ||
    !useTauri().isTauri ||
    !streamOutput.streamOnGoLive.value ||
    !streamOutput.hasStreamKey.value ||
    hasAccessToFeature(DIRECT_STREAMING)
  )
    return
  toldStreamingNeedsPlus = true
  useToast().add({
    title: "Live window opened, without the stream",
    description: isStreamingPlusOnly.value
      ? "Streaming straight from the app is part of Teams Plus. You can still stream with OBS or vMix using your livestream link."
      : "Streaming straight from the app is part of Teams. Upgrade to stream without other software.",
    icon: "i-bxs-award",
    color: "amber",
    timeout: 12000,
    actions: [
      {
        label: isStreamingPlusOnly.value ? "See Teams Plus" : "See Teams",
        click: () => requireFeatureAccess(DIRECT_STREAMING),
      },
    ],
  })
}

async function startYoutubeForLiveWindow() {
  // "Live window only" with the recording box ticked: save a copy of the live
  // window without sending anything online.
  const recordOnly =
    skipStreamThisGoLive &&
    streamOutput.recordLocally.value &&
    useTauri().isTauri
  const streaming = willStreamOnGoLive()
  if (!streaming && !recordOnly) return
  const generation = liveGeneration
  // Let the freshly opened live window finish its full-screen transition
  // before capturing it, so the capture picks up its final shape. The stream
  // rule is re-read meanwhile, so a switch flipped since this window opened
  // is seen without slowing Go Live.
  await Promise.all([
    new Promise((resolve) => setTimeout(resolve, 2000)),
    streaming ? refreshAppInfoSoon() : null,
  ])
  if (generation !== liveGeneration || !windowRefs.value.length) return
  if (!recordOnly && !willStreamOnGoLive()) return
  const status = await streamOutput.start({ recordOnly })
  if (status.phase === "error" && streamOutput.needsPicker.value) {
    offerStreamWindowPicker(status.error)
    return
  }
  if (status.phase === "error") showYoutubeStartError(status.error)
}

// The window picker needs its own click (and a retry after a wrong pick); this
// toast's button provides it.
function offerStreamWindowPicker(reason: string | null) {
  const generation = liveGeneration
  useToast().add({
    title: "Start the stream",
    description:
      reason ||
      "Click below, then choose the “Cloud of Worship - Live Output” window (not the whole screen).",
    icon: "i-bx-broadcast",
    timeout: 0,
    actions: [
      {
        label: "Choose live window",
        click: () => {
          if (generation !== liveGeneration || !windowRefs.value.length) return
          void streamOutput.start().then((retry) => {
            if (retry.phase !== "error") return
            // Wrong pick again (e.g. a whole screen): offer the picker again.
            if (streamOutput.needsPicker.value) offerStreamWindowPicker(retry.error)
            else showYoutubeStartError(retry.error)
          })
        },
      },
    ],
  })
}

function showYoutubeStartError(error: string | null) {
  useToast().add({
    title: "Live window opened, but streaming didn't start",
    description: error || "Open NDI / Live Stream Settings to check the stream.",
    icon: "i-bx-info-circle",
    color: "amber",
  })
}

/**
 * Reattach a Tauri live window to this control-center session. This also
 * handles the refresh case, where the native window survives but `windowRefs`
 * is recreated empty in the new JavaScript context.
 */
async function trackTauriLiveWindow(liveWindow: any) {
  if (windowRefs.value.length) return
  const generation = ++liveGeneration
  windowRefs.value = [liveWindow]
  try {
    // /live owns close-requested so it can silence its own players first.
    // Also handle a native close or a forced destruction outside the app.
    await liveWindow.once("tauri://destroyed", () => {
      if (generation !== liveGeneration) return
      ++liveGeneration
      windowRefs.value = []
      void stopLiveOutputs()
    })
  } catch (error) {
    windowRefs.value = []
    throw error
  }
}

async function restoreExistingTauriLiveWindow() {
  try {
    const { getAllWebviewWindows } = await import(
      "@tauri-apps/api/webviewWindow"
    )
    const existingLiveWindow = (await getAllWebviewWindows()).find(
      (window: any) => window.label === "live-output"
    )
    if (!existingLiveWindow) return

    await trackTauriLiveWindow(existingLiveWindow)
    await startConfiguredNdiOutputs()
  } catch (error) {
    console.warn("Could not restore the existing live window:", error)
  }
}

/**
 * A display was plugged in while the app was running (Windows never tells a
 * running app this, so useDisplayHotplug polls for it). Point the live output
 * at it and open the live window there, unless one is already open.
 */
const displayHotplug = useDisplayHotplug(async (added, all) => {
  try {
    const { getAllWebviewWindows } = await import(
      "@tauri-apps/api/webviewWindow"
    )
    const liveWindowOpen = (await getAllWebviewWindows()).some(
      (w: any) => w.label === "live-output"
    )

    usePosthogCapture("NEW_DISPLAY_DETECTED", {
      monitorCount: all.length,
      liveWindowAlreadyOpen: liveWindowOpen,
    })

    if (liveWindowOpen) return

    // Keep the operator's chosen display if it is connected; otherwise (first
    // plug-in, or the saved screen was swapped) take the one that just arrived.
    const savedLabel = appStore.currentState.mainDisplayLabel
    const savedStillConnected =
      !!savedLabel && all.some((m: any) => useScreenId(m) === savedLabel)
    if (!savedStillConnected) {
      await useAutoDetectSecondaryDisplay(true, added[0]?.name)
    }

    useToast().add({
      title: "New display detected",
      description: "Opening the live output on it",
      icon: "i-lucide-monitor-check",
    })
    await openTauriLiveWindow()
    usePosthogCapture("NEW_DISPLAY_LIVE_WINDOW_OPENED", {
      usedSavedDisplay: savedStillConnected,
    })
  } catch (error) {
    console.warn("Could not open the live window on the new display:", error)
    usePosthogCapture("NEW_DISPLAY_LIVE_WINDOW_FAILED", {
      reason: error instanceof Error ? error.message : "unknown",
    })
  }
})

onBeforeUnmount(() => displayHotplug.stop())

/**
 * A window created with `fullscreen: true` goes full screen on the screen the
 * app is on, whatever x/y it was given (macOS), so output windows are created
 * windowed on their screen and made full screen from there.
 */
async function fullscreenOnScreen(win: any, x: number, y: number) {
  try {
    const { LogicalPosition } = await import("@tauri-apps/api/dpi")
    await win.setPosition(new LogicalPosition(x, y))
    await win.setFullscreen(true)
  } catch (error) {
    console.warn("Could not make the output window full screen:", error)
  }
}

async function openTauriLiveWindow() {
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow")

    // Get available monitors
    const { availableMonitors, currentMonitor } = await import(
      "@tauri-apps/api/window"
    )
    const monitors = await availableMonitors()
    const current = await currentMonitor()

    console.log("Available monitors:", monitors)
    console.log("Current monitor:", current)
    console.log(
      "Saved mainDisplayLabel:",
      appStore.currentState.mainDisplayLabel
    )

    // Check if live window already exists
    const { getAllWebviewWindows } = await import(
      "@tauri-apps/api/webviewWindow"
    )
    const existingWindows = await getAllWebviewWindows()
    const existingLiveWindow = existingWindows.find(
      (w: any) => w.label === "live-output"
    )

    if (existingLiveWindow) {
      await trackTauriLiveWindow(existingLiveWindow)
      await existingLiveWindow.setFocus()
      useGlobalEmit(appWideActions.liveWindowOpened)
      await startConfiguredNdiOutputs()
      return
    }

    if (monitors.length === 1) {
      useToast().add({
        title:
          "Only one screen detected. Connect a second screen to project on another display",
        icon: "i-bx-info-circle",
      })
    }

    // If no display has been configured yet, attempt auto-detection now
    if (!appStore.currentState.mainDisplayLabel) {
      await useAutoDetectSecondaryDisplay(true)
    }

    // Find the target monitor based on saved settings
    let targetMonitor = monitors.find((monitor: any) => {
      const monitorId = useScreenId(monitor)
      console.log(
        "Checking monitor ID:",
        monitorId,
        "against saved:",
        appStore.currentState.mainDisplayLabel
      )
      return monitorId === appStore.currentState.mainDisplayLabel
    })

    // Fallback strategy: Select a monitor that's NOT the current monitor
    if (!targetMonitor) {
      console.log("Target monitor not found, using fallback strategy")

      // First try to use stored mainDisplayScreen position
      const savedScreen = appStore.currentState.mainDisplayScreen
      if (
        savedScreen?.availLeft !== undefined &&
        savedScreen?.availTop !== undefined
      ) {
        console.log(
          "Using saved mainDisplayScreen position:",
          savedScreen.availLeft,
          savedScreen.availTop
        )
        targetMonitor = monitors.find((monitor: any) => {
          return (
            monitor.position.x === savedScreen.availLeft &&
            monitor.position.y === savedScreen.availTop
          )
        })
        console.log("Found monitor by position:", targetMonitor)
      }

      // If still not found, get current monitor ID for comparison
      if (!targetMonitor) {
        const currentMonitorId = current ? useScreenId(current) : null
        console.log("Current monitor ID:", currentMonitorId)

        // Try to find a monitor that is NOT the current monitor
        if (current && monitors.length > 1) {
          targetMonitor = monitors.find((monitor: any) => {
            const monitorId = useScreenId(monitor)
            return monitorId !== currentMonitorId
          })
          console.log("Found non-current monitor:", targetMonitor)
        }
      }

      // Final fallback: use second monitor if available, otherwise first
      if (!targetMonitor) {
        targetMonitor = monitors.length > 1 ? monitors[1] : monitors[0]
        console.log("Using final fallback monitor:", targetMonitor)
      }
    }

    if (!targetMonitor) throw new Error("No displays detected")

    const isFullscreen = opensFullscreen(
      liveWindowMode(appStore.currentState.settings),
      targetMonitor,
      current
    )
    const bounds = desktopLiveWindowBounds(targetMonitor, isFullscreen)

    // Create new window on the target monitor
    const liveWindow = new WebviewWindow("live-output", {
      url: "/live",
      backgroundThrottling: "disabled" as BackgroundThrottlingPolicy,
      ...WEBVIEW2_WINDOW_OPTIONS,
      title: "Cloud of Worship - Live Output",
      alwaysOnTop: false,
      // No title bar, even windowed: the projector and the stream show only
      // the slide. Drag anywhere on it to move it (see /live).
      decorations: false,
      resizable: true,
      closable: true,
      // Full screen is applied once the window is on its screen (see
      // fullscreenOnScreen); asked for at creation, macOS ignores x/y.
      fullscreen: false,
      ...bounds,
    })

    // Capture can only resolve the native window after Tauri confirms creation.
    await new Promise<void>((resolve, reject) => {
      void liveWindow.once("tauri://error", (event) => reject(event.payload)).catch(reject)
      void liveWindow.once("tauri://created", () => resolve()).catch(reject)
    })
    await trackTauriLiveWindow(liveWindow)
    useGlobalEmit(appWideActions.liveWindowOpened)
    if (isFullscreen) await fullscreenOnScreen(liveWindow, bounds.x, bounds.y)
    await startConfiguredNdiOutputs()
  } catch (error) {
    console.error("Error opening Tauri window:", error)
    useToast().add({
      title: "Failed to open live window",
      description: "Please try again or check your display settings",
      icon: "i-bx-error-circle",
      color: "red",
    })
  }
}

function openWindow(
  left: number,
  top: number,
  width: number,
  height: number,
  url: string
) {
  const windowFeatures = `left=${left},top=${top},width=${width},height=${height}`
  const windowRef = window.open(
    url,
    "_blank", // needed for it to open in a new window
    windowFeatures
  )

  if (windowRef === null) {
    // If the browser is blocking popups, clear out any windows that were able to open
    useToast().add({
      title:
        "Popups are blocked. Ensure you are not blocking popups for this site.",
      icon: "i-bx-info-circle",
      color: "red",
    })
    closeAllWindows()
  } else {
    windowRefs.value = [...windowRefs.value, windowRef]
    useGlobalEmit(appWideActions.liveWindowOpened)
  }
}

async function stopLiveOutputs() {
  const tasks: Promise<unknown>[] = [streamOutput.stop(), closeSlidesOutput()]
  if (ndiOnly.value) {
    tasks.push(ndiBroadcast.stop(), ndiStageBroadcast.stop(), ndiSlidesBroadcast.stop())
  } else if (!ndiOffscreen.check()) {
    tasks.push(ndiBroadcast.stop())
  }
  for (const result of await Promise.allSettled(tasks)) {
    if (result.status === "rejected") console.warn("Live output cleanup failed:", result.reason)
  }
}

async function closeAllWindows() {
  const { isTauri } = useTauri()

  if (isTauri) {
    ++liveGeneration
    const tracked = windowRefs.value[0]
    windowRefs.value = []
    const cleanup = stopLiveOutputs()
    try {
      const live = tracked ?? await useTauriWindows().getLiveWindow()
      await live?.close()
    } catch (error) {
      console.warn("Failed to close live output:", error)
      await tracked?.destroy().catch(console.warn)
    }
    await cleanup
    return
  } else {
    windowRefs.value.forEach((windowRef: any) => {
      try {
        if (windowRef && !windowRef.closed) {
          windowRef.close()
        }
      } catch (error) {
        console.log("Error closing window:", error)
      }
    })
  }
  windowRefs.value = []
  // The physical slides window belongs to the local projection session.
  await closeSlidesOutput()
}

/**
 * The browser can't (or won't) place the live window on another display. Say
 * why, report it, and open it on the screen the operator is on so Go live
 * still does something.
 */
function openLiveOnCurrentScreen(reason: "unsupported" | "denied") {
  usePosthogCapture("DISPLAY_PLACEMENT_UNAVAILABLE", { reason })

  useToast().add(
    reason === "unsupported"
      ? {
          title: "This browser can't open on another display",
          description:
            "The live window opened on this screen. Use Chrome or Edge to open it on your projector automatically, or drag it across.",
          icon: "i-bx-info-circle",
          color: "amber",
        }
      : {
          title: "Display access is blocked",
          description:
            "The live window opened on this screen. To open it on your projector, click the lock icon next to the address, allow \"Window management\", then try again.",
          icon: "i-bx-info-circle",
          color: "amber",
        }
  )

  openWindow(
    window.screen.availLeft ?? 0,
    window.screen.availTop ?? 0,
    window.screen.availWidth,
    window.screen.availHeight,
    `${window.location.origin}/live`
  )
}

async function openWindows() {
  const screenAccess = await getScreenAccess()
  if (screenAccess === "unsupported" || screenAccess === "denied") {
    openLiveOnCurrentScreen(screenAccess)
    return
  }

  if ("getScreenDetails" in window) {
    let screenDetails: any
    try {
      screenDetails = await (window as any).getScreenDetails()
    } catch {
      // The user dismissed or refused the permission prompt just now
      openLiveOnCurrentScreen("denied")
      return
    }
    screenDetails.currentScreen.id = useScreenId(screenDetails?.currentScreen)
    screenDetails?.screens?.forEach((screen: any) => {
      screen.id = useScreenId(screen)
    })
    const noOfScreens = screenDetails.screens.length

    if (noOfScreens === 1) {
      // Only one screen — open live window on it directly
      const screen1 = screenDetails.screens[0]
      openWindow(
        screen1.availLeft,
        screen1.availTop,
        screen1.availWidth,
        screen1.availHeight,
        `${window.location.origin}/live`
      )
    } else {
      // Multiple screens — try saved label first, then auto-pick the non-primary
      let targetScreen = screenDetails.screens.find(
        (screen: any) => screen.id === appStore.currentState.mainDisplayLabel
      )

      // Saved label not found (e.g. monitor was swapped) — re-run auto-detection
      // and try again with the freshly picked screen
      if (!targetScreen) {
        await useAutoDetectSecondaryDisplay(true)
        targetScreen = screenDetails.screens.find(
          (screen: any) => screen.id === appStore.currentState.mainDisplayLabel
        )
      }

      // Last resort: pick any screen that isn't the current app screen
      if (!targetScreen) {
        const currentId = (screenDetails.currentScreen as any).id
        targetScreen =
          screenDetails.screens.find((s: any) => s.isPrimary === false) ||
          screenDetails.screens.find((s: any) => s.id !== currentId) ||
          screenDetails.screens[0]
      }

      if (targetScreen) {
        openWindow(
          targetScreen.availLeft,
          targetScreen.availTop,
          targetScreen.availWidth,
          targetScreen.availHeight,
          `${window.location.origin}/live`
        )
      } else {
        useToast().add({
          title: "Unable to find live display, update your display settings",
          icon: "i-bx-info-circle",
        })
      }
    }

    const closeMonitor = setInterval(checkWindowClose, 250)

    function checkWindowClose() {
      const isClosed = (windowRef: any) => {
        try {
          return Boolean(windowRef?.closed)
        } catch {
          // A window we can no longer read (navigated cross-origin, or torn
          // down mid-read) is one we can't manage either — treat it as gone.
          return true
        }
      }

      if (windowRefs.value.some(isClosed)) {
        closeAllWindows()
        clearInterval(closeMonitor)
      }
    }

    // Close popup windows when the operator tab closes, but only when the user
    // has opted into this behaviour (default is to leave the live window open)
    window.addEventListener("beforeunload", () => {
      if (appStore.currentState.settings.closeLiveWindowWithOperator) {
        closeAllWindows()
      }
    })

    screenDetails.addEventListener("screenschange", () => {
      // TODO: Action when screen count changes
    })
  } else {
    // Browser doesn't support Screen Details API — open live window in a new tab/window
    openWindow(
      0,
      0,
      window.screen.availWidth,
      window.screen.availHeight,
      `${window.location.origin}/live`
    )
  }
}
// ── STAGE DISPLAY ───────────────────────────────────────────────────────────
// Kept out of `windowRefs` on purpose: that array drives closeAllWindows() and
// the close-poller for the live output, so putting the stage window in it would
// make closing one tear down the other.

/**
 * Picks the screen the stage display should open on.
 *
 * The live output owns its screen outright — that's the one the congregation
 * sees — so the stage display never claims it, even when the live window isn't
 * open yet. An explicit assignment from Display Settings wins; failing that it
 * takes a spare screen (neither the control center's nor the live output's),
 * which only exists once more than two displays are connected. With nothing
 * spare it returns null and the caller opens a plain tab/window instead.
 *
 * Works for both browser screens and Tauri monitors — `id` is assigned by
 * `useScreenId` in either case.
 */
const pickStageTarget = <T extends { id: string }>(
  targets: T[],
  currentId: string | null,
  liveId: string
): T | null => {
  const savedId = appStore.currentState.stageDisplayLabel
  if (savedId) {
    const saved = targets.find((target) => target.id === savedId)
    if (saved && saved.id !== liveId) return saved
  }

  return (
    targets.find(
      (target) => target.id !== currentId && target.id !== liveId
    ) || null
  )
}

async function openTauriStageWindow() {
  try {
    const { WebviewWindow, getAllWebviewWindows } = await import(
      "@tauri-apps/api/webviewWindow"
    )

    // Already open — bring it forward rather than failing on a duplicate label
    const existing = (await getAllWebviewWindows()).find(
      (window: any) => window.label === "stage-display"
    )
    if (existing) {
      await existing.setFocus()
      return
    }

    const { availableMonitors, currentMonitor } = await import(
      "@tauri-apps/api/window"
    )
    const monitors = await availableMonitors()
    const current = await currentMonitor()

    const identified = (monitors || []).map((monitor: any) => ({
      id: useScreenId(monitor),
      monitor,
    }))
    const target = pickStageTarget(
      identified,
      current ? useScreenId(current) : null,
      appStore.currentState.mainDisplayLabel
    )

    // Positions are physical pixels while window options are logical units, so
    // the scale factor has to be divided out (same as the live window).
    const monitor = target?.monitor
    const scale = monitor?.scaleFactor || 1

    const stageWindow = new WebviewWindow("stage-display", {
      url: "/stage",
      ...WEBVIEW2_WINDOW_OPTIONS,
      title: "Cloud of Worship - Stage Display",
      alwaysOnTop: false,
      resizable: true,
      closable: true,
      // No screen of its own — open as an ordinary window the operator can
      // move, which is the desktop equivalent of the web build's new tab.
      ...(monitor
        ? {
            decorations: false,
            fullscreen: false,
            x: monitor.position.x / scale,
            y: monitor.position.y / scale,
            width: monitor.size.width / scale,
            height: monitor.size.height / scale,
          }
        : { decorations: true, fullscreen: false, width: 1280, height: 720 }),
    })
    if (monitor) {
      await stageWindow.once("tauri://created", () =>
        fullscreenOnScreen(
          stageWindow,
          monitor.position.x / scale,
          monitor.position.y / scale
        )
      )
    }

    await stageWindow.once("tauri://error", (event: any) => {
      console.error("Stage display window failed to open:", event)
    })
  } catch (error) {
    console.error("Error opening stage display window:", error)
    useToast().add({
      title: "Failed to open the stage display",
      description: "Please try again or check your display settings",
      icon: "i-bx-error-circle",
      color: "red",
    })
  }
}

async function openStageDisplayWindow() {
  const url = `${window.location.origin}/stage`
  const openInNewTab = () => window.open(url, "_blank")

  if (!("getScreenDetails" in window)) {
    openInNewTab()
    return
  }

  try {
    // prettier-ignore
    const screenDetails = await (window as any).getScreenDetails()
    const currentId = useScreenId(screenDetails?.currentScreen)
    const screens: any[] = (screenDetails?.screens || []).map(
      (screen: any) => {
        screen.id = useScreenId(screen)
        return screen
      }
    )

    const target = pickStageTarget(
      screens,
      currentId,
      appStore.currentState.mainDisplayLabel
    )
    if (!target) {
      openInNewTab()
      return
    }

    const features = `left=${target.availLeft},top=${target.availTop},width=${target.availWidth},height=${target.availHeight}`
    const stageWindow = window.open(url, "_blank", features)
    if (!stageWindow) {
      useToast().add({
        title:
          "Popups are blocked. Ensure you are not blocking popups for this site.",
        icon: "i-bx-info-circle",
        color: "red",
      })
    }
  } catch (error) {
    // Permission for the Screen Details API was denied or it failed outright —
    // a tab still gets the operator a stage display.
    console.warn("Could not place the stage display on a screen:", error)
    openInNewTab()
  }
}

// ── SLIDES-ONLY DISPLAY ─────────────────────────────────────────────────────
// Opens at Go Live, but only on a screen the operator assigned it in Display
// Settings. With none assigned, or that screen unplugged, Go Live does exactly
// what it always did. It is not in `windowRefs` (closing it by hand must not
// close the live output), but it does close with the live output.
let slidesWindowRef: Window | null = null
const SLIDES_OUTPUT_PATH = "/live?output=slides"

async function openSlidesOutput() {
  const targetId = appStore.currentState.slidesDisplayLabel
  // The live output owns its screen outright, as it does for the stage display.
  if (!targetId || targetId === appStore.currentState.mainDisplayLabel) return

  const { isTauri } = useTauri()
  try {
    const opened = isTauri
      ? await openTauriSlidesWindow(targetId)
      : await openSlidesOutputWindow(targetId)
    if (opened) usePosthogCapture("SLIDES_OUTPUT_OPENED", { platform: isTauri ? "desktop" : "web" })
  } catch (error) {
    console.warn("Could not open the slides-only display:", error)
  }
}

async function openTauriSlidesWindow(targetId: string): Promise<boolean> {
  const { WebviewWindow, getAllWebviewWindows } = await import(
    "@tauri-apps/api/webviewWindow"
  )
  const existing = (await getAllWebviewWindows()).find(
    (window: any) => window.label === "slides-output"
  )
  if (existing) return false

  const { availableMonitors } = await import("@tauri-apps/api/window")
  const monitor: any = ((await availableMonitors()) || []).find(
    (candidate: any) => useScreenId(candidate) === targetId
  )
  if (!monitor) return false

  // Physical pixels in, logical units out, as for the live window.
  const scale = monitor.scaleFactor || 1
  const slidesWindow = new WebviewWindow("slides-output", {
    url: SLIDES_OUTPUT_PATH,
    ...WEBVIEW2_WINDOW_OPTIONS,
    title: "Cloud of Worship - Slides Display",
    alwaysOnTop: false,
    resizable: true,
    closable: true,
    decorations: false,
    fullscreen: false,
    x: monitor.position.x / scale,
    y: monitor.position.y / scale,
    width: monitor.size.width / scale,
    height: monitor.size.height / scale,
  })
  await slidesWindow.once("tauri://created", () =>
    fullscreenOnScreen(
      slidesWindow,
      monitor.position.x / scale,
      monitor.position.y / scale
    )
  )
  await slidesWindow.once("tauri://error", (event: any) => {
    console.error("Slides-only display window failed to open:", event)
  })
  return true
}

async function openSlidesOutputWindow(targetId: string): Promise<boolean> {
  // Placing a window on another screen needs the Window Management API, and
  // Go Live has just asked for it. Without it there is no screen to target.
  if ((await getScreenAccess()) !== "granted") return false
  if (slidesWindowRef && !slidesWindowRef.closed) return false

  const screenDetails = await (window as any).getScreenDetails()
  const target = (screenDetails?.screens || []).find(
    (screen: any) => useScreenId(screen) === targetId
  )
  if (!target) return false

  const features = `left=${target.availLeft},top=${target.availTop},width=${target.availWidth},height=${target.availHeight}`
  slidesWindowRef = window.open(
    `${window.location.origin}${SLIDES_OUTPUT_PATH}`,
    "_blank",
    features
  )
  if (!slidesWindowRef) {
    useToast().add({
      title:
        "The slides-only display was blocked. Allow popups for this site and go live again.",
      icon: "i-bx-info-circle",
      color: "red",
    })
    return false
  }
  return true
}

async function closeSlidesOutput() {
  const { isTauri } = useTauri()
  if (isTauri) {
    try {
      const { getAllWebviewWindows } = await import(
        "@tauri-apps/api/webviewWindow"
      )
      const existing = (await getAllWebviewWindows()).find(
        (window: any) => window.label === "slides-output"
      )
      await existing?.close()
    } catch (error) {
      console.log("Slides-only window already closed:", error)
    }
    return
  }
  try {
    if (slidesWindowRef && !slidesWindowRef.closed) slidesWindowRef.close()
  } catch (error) {
    console.log("Error closing the slides-only window:", error)
  }
  slidesWindowRef = null
}

// On desktop the live window and the stage display always close with the
// control center: nothing can change either screen once the operator is gone,
// the live window has no title bar of its own, and the stream stops with the
// operator anyway. The Rust side closes them too (see lib.rs), in case this
// handler never gets to run.
async function bindTauriLiveWindowLifecycle() {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window")

    await getCurrentWindow().onCloseRequested(async () => {
      const { getAllWebviewWindows } = await import("@tauri-apps/api/webviewWindow")
      const stage = (await getAllWebviewWindows()).find((w) => w.label === "stage-display")
      await Promise.allSettled([closeAllWindows(), stage?.close()])
    })
  } catch (error) {
    console.error("Failed to bind live window lifecycle:", error)
  }
}
// WINDOW MANAGEMENT CODE ENDS HERE

const satisfactionPrompt = ref<{
  show: () => boolean
  isWithinCooldown: () => boolean
} | null>(null)

// Asking on the very first launch reads as noise; by the tenth open the
// operator has run a service or two and has an opinion worth collecting.
const APP_OPENS_BEFORE_FEEDBACK = 15
const APP_OPENS_KEY = "cow_app_open_count"
const feedbackPromptTimers = new Set<ReturnType<typeof setTimeout>>()

const scheduleFeedbackPromptCheck = (callback: () => void, delay: number) => {
  const timer = setTimeout(() => {
    feedbackPromptTimers.delete(timer)
    callback()
  }, delay)
  feedbackPromptTimers.add(timer)
}

const isAnotherDialogOpen = () =>
  typeof document !== "undefined" &&
  document.querySelector('[role="dialog"]') !== null

/**
 * Count this launch and, once the operator has been around long enough, ask how
 * they're finding the app. The modal owns its own cadence from there.
 */
const maybeAskForFeedback = () => {
  let opens = 0
  try {
    opens = Number(localStorage.getItem(APP_OPENS_KEY) || 0) + 1
    localStorage.setItem(APP_OPENS_KEY, String(opens))
  } catch {
    // Ignore storage failures (e.g. private mode, quota, SecurityError).
    return
  }

  if (opens < APP_OPENS_BEFORE_FEEDBACK) return

  // Held back so it never lands on top of another dialog or the loading screen,
  // and never interrupts the first 30 seconds of setup. If the interface is
  // still busy when the timer fires, wait rather than stacking prompts.
  const attempt = (retriesLeft: number) => {
    if (
      showAdvertModal.value ||
      loadingResources.value ||
      isAnotherDialogOpen()
    ) {
      if (retriesLeft > 0) {
        scheduleFeedbackPromptCheck(() => attempt(retriesLeft - 1), 15000)
      }
      return
    }

    if (!satisfactionPrompt.value) {
      // Almost always a stale component registration: the dev server has to
      // rescan `app/components` before a newly added component resolves.
      console.warn(
        "[feedback prompt] SatisfactionPromptModal did not mount; restart the dev server if this persists."
      )
      return
    }

    satisfactionPrompt.value.show()
  }

  scheduleFeedbackPromptCheck(() => attempt(4), 30000)
}

if (import.meta.dev) {
  // Escape hatch for testing the prompt without five reloads and a 30s wait:
  // call `__cowAskFeedback()` from the console. `true` means it opened; `false`
  // means its cadence is still holding it back.
  onMounted(() => {
    ;(window as any).__cowAskFeedback = () => {
      if (!satisfactionPrompt.value) return "modal not mounted"
      return satisfactionPrompt.value.show()
    }
  })
}

onBeforeUnmount(() => {
  feedbackPromptTimers.forEach((timer) => clearTimeout(timer))
  feedbackPromptTimers.clear()
  if (import.meta.dev) delete (window as any).__cowAskFeedback
})

onMounted(async () => {
  // Step 1 of the slide-storage migration: create a verified IndexedDB copy
  // while Pinia remains the runtime source of truth. The legacy localStorage
  // payload is deliberately retained for rollback until the repository cutover
  // has shipped and proven stable.
  try {
    await runDataMigrations(appStore.activeSlides)
  } catch (error) {
    console.error(
      "Unable to prepare durable slide storage; continuing with legacy storage:",
      error
    )
  }

  const { isTauri } = useTauri()
  if (isTauri) {
    await Promise.all([ndiBroadcast.initialize(), ndiStageBroadcast.initialize(), ndiSlidesBroadcast.initialize()])
    await restoreExistingTauriLiveWindow()
    bindTauriLiveWindowLifecycle()
    displayHotplug.start()
  }

  useLocalMediaStorage()
    .reconcileOrphans()
    .catch((err) => console.warn("Local media reconciliation failed:", err))
  await downloadEssentialResources().catch((err) => {
    console.error("Failed to finish loading resources:", err)
    loadingResources.value = false
  })

  // The advert is not shown for another 10s, and is then usually discarded for
  // new accounts or adverts already seen. Fetching it alongside the calls that
  // gate the loading screen spent a connection on a payload nobody reads yet,
  // so the request now happens only when the modal is about to open.
  setTimeout(async () => {
    if (!apiSync.value || isNewCampaignAccount(authStore.user?.createdAt)) return

    try {
      const advert = await fetchActiveAdvert()
      if (!advert || getShownAdvertIds().includes(advert._id)) return

      showAdvertModal.value = true
      markAdvertAsShown(advert._id)
      usePosthogCapture("ADVERT_MODAL_OPENED", {
        advertId: advert._id,
        targeted: !!advert.targeted,
      })
    } catch (error) {
      console.warn("Unable to load the active advert:", error)
    }
  }, 10000)

  maybeAskForFeedback()

  if (location.hostname !== "localhost") {
    useGtag()
  }
})
</script>

<style scoped></style>
