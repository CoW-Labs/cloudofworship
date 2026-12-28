<template>
  <!-- The server refused this schedule: no slide will ever arrive, so the
       loader below would spin forever and the projection surface would stay
       black with nothing to explain it. -->
  <LivestreamUnavailable
    v-if="tierRestricted"
    :reason="tierRestrictionReason"
  />
  <template v-else>
    <!-- Same splash as the operator console (layouts/app.vue), so the hand-off
         from the pre-hydration boot screen carries on instead of jumping to a
         different loader. -->
    <Transition name="fade-sm">
      <div
        v-if="loadingResources"
        class="loading-ctn h-[100vh] w-[100vw] fixed inset-0 z-50 grid place-items-center bg-white px-6 text-[#131724] dark:bg-[#131724] dark:text-white"
      >
        <div class="wrapper flex w-full max-w-[324px] flex-col items-center">
          <CoWSplashLogo class="w-[76px] shrink-0" />

          <div
            class="bar mt-[34px] h-1 w-full overflow-hidden rounded-full bg-[#e6e8ef] dark:bg-[#222838]"
            role="status"
            aria-label="Loading livestream"
          >
            <div class="livestream-boot-fill h-full rounded-full bg-current" />
          </div>
        </div>
      </div>
    </Transition>
    <div
      v-if="!loadingResources"
      class="main relative max-h-[100vh] overflow-hidden min-h-[100vh]"
      :id="currentState.liveSlideId?.toString()"
      @dblclick="toggleFullScreen"
    >
      <!-- No banner here, unlike /live: this page is mostly an OBS / vMix
           browser source, which is never full screen, so any chrome drawn
           over the output ends up in the church's stream. Double click and
           the shortcut still toggle full screen for a plain browser tab. -->
      <div v-if="!livePayload" class="absolute inset-0 bg-black" />
      <DisplayConnectionStatus :status="connectionStatus" />

      <Transition name="cow-pair">
        <LivePairProjection
          v-if="livePairSlides"
          :slides="livePairSlides"
          transparent-output
          :full-screen="true"
          :slide-styles="currentState.settings.slideStyles"
        />
      </Transition>
      <Transition name="cow-single" :css="!pairCuts(livePairSlides)">
        <LiveProjectionOnly
          v-if="!livePairSlides && liveSlide"
          :content-visible="true"
          :id="liveSlide?.id"
          :full-screen="true"
          :slide="liveSlide!!"
          transparent-output
          :slide-label="false"
          :slide-styles="currentState.settings.slideStyles"
          :audio-muted="
              liveSlide?.slideStyle?.isMediaMuted!!
            "
        />
      </Transition>
      <!-- Overlays stay up between slides, when neither view above is drawn. -->
      <LiveOverlaysLayer v-if="!livePairSlides && !liveSlide" />
      <AlertView />
    </div>
  </template>
</template>
<script setup lang="ts">
import type { Emitter } from "mitt"
import type { BackgroundVideo, LivePayload, Slide } from "~/types"
import {
  continueAsSolo,
  pairCuts,
  isPairPayload,
  patchLivePayload,
} from "~/utils/slidePairs"
import { useAppStore } from "@/store/app"
import { isSessionMediaUrl } from "~/utils/mediaTransport"
import { until } from "@vueuse/core"
import {
  exitFullscreenSafely,
  requestFullscreenSafely,
} from "~/utils/browserSafety"
// The `live` layout is what loads /css/fonts.css and /css/main.css as real
// stylesheets, as it does for /live. Without it this page only had the
// global rel="prefetch" swap, which browsers without prefetch never apply.
definePageMeta({ layout: "live", middleware: "schedule-code" })

const appStore = useAppStore()
const { currentState } = storeToRefs(appStore)
// What is on screen: one slide, a slide pair's members, or null for blank.
const livePayload = ref<LivePayload>(null)
const liveSlide = computed<Slide | null>(() =>
  isPairPayload(livePayload.value) ? null : livePayload.value
)
const livePairSlides = computed<Slide[] | null>(() =>
  isPairPayload(livePayload.value) ? livePayload.value : null
)
const onScreenSlide = (slideId?: string | null) =>
  slideId
    ? (isPairPayload(livePayload.value)
        ? livePayload.value
        : livePayload.value
        ? [livePayload.value]
        : []
      ).find((slide) => slide.id === slideId)
    : undefined
const isFullScreen = ref(false)
const route = useRoute()
// The public livestream page is the "Online viewers" output for overlays.
// The livestream page shows what the projector shows, overlays included,
// like the YouTube stream (a capture of the projector window).
provide("overlayOutput", "projector")
// The church's verse number choice, sent along with each live slide.
const verseNumbers = ref(true)
provide("bibleVerseNumbers", verseNumbers)
// `/livestream/:code`; the schedule-code middleware has already resolved it.
const scheduleId = useScheduleCodeLookup().resolvedId(route.params.code)
const loadingResources = ref<boolean>(true)
const cachedVideosURLs = ref<BackgroundVideo[]>()
const localMedia = useLocalMediaStorage()
const { rehydrateSlideMediaWithStatus, prefetchScheduleMedia } =
  useSlideMediaCache()
const connectionStatus = ref<
  "connecting" | "connected" | "disconnected" | "failed"
>("connecting")
const showConnectionError = ref(false)
// Set by the server's `tier-restricted` event. Once refused, stay refused: the
// socket remains connected but empty, and flipping back would need a fresh
// connection, which is what a reload gives.
const tierRestricted = ref(false)
const tierRestrictionReason = ref<"plan" | "quota">("plan")

useHead({
  title: "Livestream - Cloud of Worship",
  htmlAttrs: { class: "livestream-browser-source" },
  // No manifest on purpose. A manifest has one fixed start_url, so installing
  // this page used to open the projector screen (/live) instead of the stream.
  // Without one, Add to Home Screen keeps the address the viewer is on.
})

const checkFullScreen = () => {
  if (document.fullscreenElement) {
    isFullScreen.value = true
  } else {
    isFullScreen.value = false
  }
}

const toggleFullScreen = () => {
  if (document.fullscreenElement) {
    exitFullscreenSafely()
  } else {
    requestFullscreenSafely(document.documentElement)
  }
}

let cleanupShortcut: (() => void) | null = null

onMounted(() => {
  window.addEventListener("fullscreenchange", checkFullScreen)
  window.addEventListener("webkitfullscreenchange", checkFullScreen)
  window.addEventListener("mozfullscreenchange", checkFullScreen)
  window.addEventListener("MSFullscreenChange", checkFullScreen)
  checkFullScreen()
  cleanupShortcut = useRegisteredShortcut(shortcutIds.fullscreen, toggleFullScreen)
})

// The slide on screen comes first: the presets below wait for its media, so
// they never compete with it for a weak connection.
let liveMediaDownload: Promise<unknown> = Promise.resolve()
let unmounted = false

// Keeps the preset background videos on this device, so a slide that uses one
// later plays from a local copy. Runs behind the stream and nothing waits on it.
const saveAllBackgroundVideos = async () => {
  const videoIds = [1, 2, 3, 4, 5, 6, 9, 10]
  const savedKeys = new Set(
    (await localMedia.listRecords()).map((record) => record.key)
  )
  const missingVideoIds = videoIds.filter(
    (id) => !savedKeys.has(`/video-bg-${id}.mp4`)
  )

  for (const id of missingVideoIds) {
    await liveMediaDownload
    if (unmounted || tierRestricted.value) return
    // A video that fails is left out; a slide that uses it still streams it.
    try {
      const key = `/video-bg-${id}.mp4`
      // `ensureLocal` shares one download with a live slide using this video.
      await localMedia.ensureLocal(key, {
        groupId: key,
        category: "preset",
        kind: "video",
        url: backgroundVideoAssetUrl(id),
        mimeType: "video/mp4",
        recoverable: true,
      })
    } catch (err) {
      console.warn(`Failed to download video-bg-${id}:`, err)
    }
  }
}

const setCachedVideosURL = async () => {
  const cachedVideos = await useBackgroundVideos()
  cachedVideosURLs.value = cachedVideos
  appStore.setBackgroundVideos(cachedVideos)
}

const updateBlobBackgroundURl = (slide: Slide) => {
  const updatedSlide = { ...slide }
  if (
    updatedSlide.background?.startsWith("blob:") &&
    updatedSlide.backgroundType === backgroundTypes.video
  ) {
    updatedSlide.background = currentState.value.backgroundVideos?.find(
      (video) => video.id === updatedSlide.backgroundVideoKey
    )?.url
  }
  // A preset that is not on this device yet, sent without its cloud address.
  if (!updatedSlide.background) {
    const presetId = updatedSlide.backgroundVideoKey?.match(
      /^\/video-bg-(\d+)\.mp4$/
    )?.[1]
    if (presetId) {
      updatedSlide.background = backgroundVideoAssetUrl(Number(presetId))
    }
  }
  return updatedSlide
}

const updateBlobBackgroundURls = (slides: Slide[]) => {
  if (!Array.isArray(slides)) return slides
  return slides?.map((slide) => updateBlobBackgroundURl(slide))
}

// Resolved once the background videos already on this device are registered on
// the store. That is a local lookup, not a download: the socket connects first,
// and a slide arriving early would otherwise resolve against an empty list.
let markResourcesReady: () => void = () => {}
const resourcesReady = new Promise<void>((resolve) => {
  markResourcesReady = resolve
})

// Swapping a playing video for its saved copy empties the picture for a moment,
// which would show as a blink on the church's stream. So a video that is playing
// well from the cloud is left alone, and the copy is for the next time.
const videoPlaying = (url?: string | null) =>
  url && !isSessionMediaUrl(url)
    ? [...document.querySelectorAll("video")].find(
        (video) =>
          video.src === new URL(url, location.href).href &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          !video.error
      )
    : undefined

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Calls `swap` if the cloud video later stalls for a second or fails, unless
// the screen has moved on to another video by then.
const swapWhenStalled = (video: HTMLVideoElement, swap: () => void) => {
  const url = video.src
  const stop = () => {
    video.removeEventListener("waiting", check)
    video.removeEventListener("error", check)
    video.removeEventListener("loadstart", check)
  }
  const check = async () => {
    if (video.src === url) await wait(1000)
    if (video.src !== url || !video.isConnected) return stop()
    if (video.error || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      stop()
      swap()
    }
  }
  video.addEventListener("waiting", check)
  video.addEventListener("error", check)
  video.addEventListener("loadstart", check)
}

/**
 * Resolves a slide for the screen without waiting for the network: media saved
 * on this device plays from the local copy, anything else from its cloud URL.
 * Call `saveMedia` once the slide is on screen to download what was missing;
 * `onSaved` hands back the slide with its local URLs, as /live does.
 */
const localizeSlide = async (
  slide: Slide,
  onSaved: (saved: Slide) => void
) => {
  await resourcesReady
  // Resolving writes into `data`, so each pass gets its own.
  const copy = (source: Slide): Slide => ({
    ...source,
    data:
      source.data && typeof source.data === "object"
        ? ({ ...(source.data as any) } as Slide["data"])
        : source.data,
  })
  const source = updateBlobBackgroundURl(slide)
  const { slide: localized, pendingKeys } = await rehydrateSlideMediaWithStatus(
    copy(source),
    { allowDownload: false }
  )

  const isVideo = source.backgroundType === backgroundTypes.video
  // An edit, or another slide with the same video, carries on with the stream.
  if (isVideo && videoPlaying(source.background)) {
    localized.background = source.background
    const data = localized.data as any
    if (data?.url && localized.type === slideTypes.media) {
      data.url = source.background
    }
  }

  const saveMedia = async () => {
    if (!pendingKeys.length) return
    // Let the video start before a download of it shares the connection.
    for (let i = 0; isVideo && i < 32 && !videoPlaying(source.background); i++) {
      await wait(250)
    }
    // A failed download is retried inside useSlideMediaCache, which calls
    // `onRecovered` once the bytes land.
    const { slide: saved } = await rehydrateSlideMediaWithStatus(copy(source), {
      allowDownload: true,
      onRecovered: onSaved,
    })
    onSaved(saved)
  }
  return { slide: localized, saveMedia }
}

// Recovered media only applies while that slide is still the one on screen.
// Its URLs are taken but the current slide is kept, so a page or verse the
// operator moved to during the download still wins.
const withRecoveredMedia = (current: Slide, recovered: Slide): Slide => ({
  ...current,
  background:
    recovered.type === slideTypes.presentation
      ? recovered.presentationObjects?.[current.presentationPageIndex ?? 0]
          ?.imageUrl || current.background
      : recovered.background,
  presentationObjects: recovered.presentationObjects,
  data:
    current.data && (recovered.data as any)?.url
      ? ({
          ...(current.data as any),
          url: (recovered.data as any).url,
        } as Slide["data"])
      : current.data,
})

// The operator may have picked another background while this one downloaded.
const hasSameBackground = (a: Slide, b: Slide) =>
  a.backgroundType === b.backgroundType &&
  (a.backgroundVideoKey || "") === (b.backgroundVideoKey || "") &&
  (a.backgroundImageKey || "") === (b.backgroundImageKey || "")

// A CSS background goes blank while a new address decodes, even a local one.
const decodeImage = async (slide: Slide) => {
  if (slide.backgroundType !== backgroundTypes.image || !slide.background) return
  const image = new Image()
  image.src = slide.background
  await image.decode().catch(() => {})
}

const applyRecoveredToLive = async (recovered: Slide, stalled = false) => {
  await decodeImage(recovered)
  const current = onScreenSlide(recovered.id)
  const playing =
    !stalled && current?.backgroundType === backgroundTypes.video
      ? videoPlaying(current.background)
      : undefined
  if (playing) {
    swapWhenStalled(playing, () => void applyRecoveredToLive(recovered, true))
    return
  }
  if (current && hasSameBackground(current, recovered)) {
    livePayload.value = patchLivePayload(
      livePayload.value,
      withRecoveredMedia(current, recovered)
    )
  }
}

const applyRecoveredToOverlay = async (recovered: Slide) => {
  await decodeImage(recovered)
  const overlay = appStore.currentState.activeOverlaySlide
  if (overlay?.id === recovered.id && hasSameBackground(overlay, recovered)) {
    appStore.setActiveOverlaySlide(withRecoveredMedia(overlay, recovered))
  }
}

// Resolving a slide's media is async, so a slow slide can finish after a
// quicker one sent later. As /live does with its broadcast timestamps,
// only the newest message may land: `liveSeq` moves on each `live-slide`,
// `updateSeq` orders edits to the slide on screen, `overlaySeq` the overlay.
let liveSeq = 0
let updateSeq = 0
let overlaySeq = 0

const showOverlaySlide = async (data: Slide | null) => {
  const seq = ++overlaySeq
  const resolved = data
    ? await localizeSlide({ ...data }, applyRecoveredToOverlay)
    : null
  if (seq !== overlaySeq) return
  appStore.setActiveOverlaySlide(resolved?.slide ?? null)
  void resolved?.saveMedia()
}

const handleWebSocketMessage = async (parsedData: any) => {
  const { data, action } = parsedData

  switch (action) {
    case "connected":
      // Only process if data contains slides array
      if (Array.isArray(data)) {
        await resourcesReady
        const slides = updateBlobBackgroundURls(data)
        await prefetchScheduleMedia(slides, currentState.value.liveSlideId)
      }
      break
    case "live-slide":
      // The operator changed what is on screen. This is the only thing that
      // seeds liveSlide — without it the page renders nothing at all.
      // A null payload means blank: clear the stream.
      // A slide pair arrives as its members' array, each localised on its own.
      {
        const seq = ++liveSeq
        const members: Slide[] = isPairPayload(data) ? data : data ? [data] : []
        const resolved = await Promise.all(
          members.map((member) =>
            localizeSlide({ ...member }, (saved) => applyRecoveredToLive(saved))
          )
        )
        if (seq !== liveSeq) break
        const payload: LivePayload = isPairPayload(data)
          ? resolved.map(({ slide }) => slide)
          : resolved[0]?.slide ?? null
        const sent = (Array.isArray(data) ? data[0] : data) as
          | { verseNumbers?: boolean }
          | null
        if (sent) verseNumbers.value = sent.verseNumbers !== false
        // One of the pair's own slides going on alone carries on in the
        // pair's place, so its video keeps playing (see continueAsSolo).
        livePayload.value =
          isPairPayload(livePayload.value) && payload && !isPairPayload(payload)
            ? continueAsSolo(livePayload.value, payload) ?? payload
            : payload
        loadingResources.value = false
        liveMediaDownload = Promise.allSettled(
          resolved.map(({ saveMedia }) => saveMedia())
        )
      }
      break
    case "new-slide":
    case "slide-created":
      // New slide created in real-time
      break
    case "update-slide":
    case "slide-updated":
      // Update the livestream slide when any edit is made to the current live slide
      // This ensures real-time updates for content changes, not just live slide selections
      // Inside a live pair only the edited member changes; the other keeps
      // playing.
      if (onScreenSlide(data.id) || onScreenSlide(data.slideId)) {
        // Dropped if the operator went to another slide, or a later edit
        // landed, while this one's media was loading.
        const live = liveSeq
        const seq = ++updateSeq
        const { slide: slideData, saveMedia } = await localizeSlide(
          { ...data },
          (saved) => applyRecoveredToLive(saved)
        )
        if (live === liveSeq && seq === updateSeq) {
          // Create a new object to trigger Vue reactivity
          livePayload.value = patchLivePayload(livePayload.value, {
            ...slideData,
            id: slideData.id || data.slideId,
          })
          liveMediaDownload = saveMedia().catch(() => {})
        }
      }
      if (
        appStore.currentState.activeOverlaySlide?.id === data.id ||
        appStore.currentState.activeOverlaySlide?.id === data.slideId
      ) {
        await showOverlaySlide(data)
      }
      break
    case "delete-slide":
    case "slide-deleted":
      if (
        appStore.currentState.activeOverlaySlide?.id === data.slideId ||
        appStore.currentState.activeOverlaySlide?.id === data.id ||
        appStore.currentState.activeOverlaySlide?._id === data._id
      ) {
        await showOverlaySlide(null)
      }
      break
    case "add-alert":
      appStore.setActiveAlert(data)
      break
    case "remove-alert":
      appStore.setActiveAlert(null)
      break
    case "add-overlay":
      appStore.setActiveOverlay(data)
      break
    case "remove-overlay":
      appStore.setActiveOverlay("")
      break
    case "show-slide-overlay":
      await showOverlaySlide(data)
      break
    case "remove-slide-overlay":
      await showOverlaySlide(null)
      break
    case "live-overlays":
      appStore.setLiveOverlays(Array.isArray(data?.overlays) ? data.overlays : [])
      break
    case "updated-slides":
      break
    default:
    // Unknown action
  }
}

const socketManager = useSocketIO({
  scheduleId,
  // Identifies this as the public viewer, which is what scopes the Teams gate
  // to this page. The operator console and /mobile stay ungated on every plan.
  client: "livestream",
  maxRetries: 30,
  baseRetryDelay: 1000,
  maxRetryDelay: 30000,
  connectionTimeout: 10000,
  onMessage: (event, data) => void handleWebSocketMessage(data),
  onTierRestricted: (restriction) => {
    tierRestricted.value = true
    tierRestrictionReason.value =
      restriction?.reason === "quota" ? "quota" : "plan"
    // A refused socket never reports a connection problem, so clear the
    // reconnecting chrome that would otherwise sit over the wall.
    connectionStatus.value = "connected"
    loadingResources.value = false
    usePosthogCapture("LIVESTREAM_TIER_RESTRICTED", {
      scheduleId,
      reason: tierRestrictionReason.value,
    })
  },
  onConnected: () => {
    connectionStatus.value = "connected"
    showConnectionError.value = false
    usePosthogCapture("REMOTE_CONTROL_CONNECTED", {
      scheduleId,
    })
  },
  onDisconnected: () => {
    connectionStatus.value = "disconnected"
    usePosthogCapture("REMOTE_CONTROL_DISCONNECTED", {
      scheduleId,
    })
  },
  onError: () => {
    connectionStatus.value = "disconnected"
  },
  onMaxRetriesReached: () => {
    console.error("❌ Max retries reached. Could not establish connection.")
    connectionStatus.value = "failed"
    showConnectionError.value = true
  },
})

// Watch for reactive connection state changes for seamless reconnection
watch(
  () => socketManager.isConnectedRef?.value,
  (isConnected) => {
    if (isConnected) {
      connectionStatus.value = "connected"
      showConnectionError.value = false
    } else if (socketManager.isReconnecting?.value) {
      connectionStatus.value = "disconnected"
    }
  }
)

watch(
  () => socketManager.isReconnecting?.value,
  (isReconnecting) => {
    if (isReconnecting && !socketManager.isConnectedRef?.value) {
      connectionStatus.value = "disconnected"
    }
  }
)

onBeforeMount(async () => {
  socketManager.connect()

  try {
    await setCachedVideosURL()
  } catch (err) {
    console.warn("Could not read the saved background videos:", err)
  } finally {
    // Until this runs no live slide renders.
    markResourcesReady()
  }

  // The first live slide clears the loader. With nothing live, or a refusal,
  // this does: the server answers a refusal from a cached plan in milliseconds,
  // so a refused viewer never pays for the videos.
  await Promise.race([
    until(tierRestricted).toBe(true),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ])
  loadingResources.value = false
  if (tierRestricted.value || unmounted) return

  try {
    await saveAllBackgroundVideos()
    await setCachedVideosURL()
  } catch (err) {
    console.warn("Could not save the background videos:", err)
  }
})

onBeforeUnmount(() => {
  unmounted = true
  // Clean up Socket.IO connection
  socketManager.disconnect()
  cleanupShortcut?.()

  // Clean up fullscreen event listeners
  window.removeEventListener("fullscreenchange", checkFullScreen)
  window.removeEventListener("webkitfullscreenchange", checkFullScreen)
  window.removeEventListener("mozfullscreenchange", checkFullScreen)
  window.removeEventListener("MSFullscreenChange", checkFullScreen)
})
</script>

<style>
/* Clear the page canvas as well as the app wrapper in both color modes. */
html.livestream-browser-source,
html.livestream-browser-source.dark,
html.livestream-browser-source body,
html.livestream-browser-source .app-root {
  background: transparent !important;
}

/* Carries on the boot screen's bar for the moment before the first slide. */
.livestream-boot-fill {
  width: 3%;
  animation: livestream-boot-fill 1.6s ease-out forwards;
}
@keyframes livestream-boot-fill {
  to {
    width: 90%;
  }
}
</style>
