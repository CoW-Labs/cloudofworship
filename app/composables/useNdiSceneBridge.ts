import { useAppStore } from "~/store/app"
import useBroadcastMessage from "~/composables/useBroadcastMessage"
import { resolveLiveSlideBroadcast, postCrossWindowNotification } from "~/composables/useBroadcastPost"
import type { LivePayload, Slide } from "~/types"
import { primaryLiveSlide, isPairPayload } from "~/utils/slidePairs"
import { stageNowVisualSlide, stageNextVisualSlide } from "~/utils/stageView"
import { buildStageStreamState } from "~/utils/stageStream"

/** Operator-only: send render state, never auth credentials, to native NDI.
 * Media is resolved here because the renderer has its own IndexedDB/profile.
 */
export const useNdiSceneBridge = () => {
  const { isTauri } = useTauri()
  const app = useAppStore()
  const nuxt = useNuxtApp()
  const outputs = [useNdiBroadcast(), useNdiBroadcast("stage"), useNdiBroadcast("slides")]
  const offscreen = useNdiOffscreenOutputs()
  // Window-capture NDI (flag off) draws from the live window, so it needs no scene.
  const active = computed(() => offscreen.enabled.value && outputs.some(({status}) => ["starting","broadcasting"].includes(status.value.phase)))
  const live = shallowRef<LivePayload>(null)
  const primary = computed(() => primaryLiveSlide(live.value))
  const scheduled = computed(() => app.activeScheduleSlides || [])
  const { nextContent } = useStageNextContent(primary, scheduled)
  const cache = useSlideMediaCache()
  let disposed = false, running = false, dirty = false, revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let unlistenPlayback: (() => void) | undefined
  let lastLiveTimestamp = 0

  const localize = async (slide: Slide | null): Promise<Slide | null> => {
    if (!slide) return null
    const localized=await nuxt.runWithContext(() => cache.rehydrateSlideMedia(JSON.parse(JSON.stringify(slide)), {allowDownload:true}))
    const stamp=localized.livePair
    if (stamp?.backgroundImageKey || stamp?.backgroundVideoKey) {
      const backdrop=await nuxt.runWithContext(()=>cache.rehydrateSlideMedia({
        id:`__ndi-pair-${stamp.pairId}`,type:slideTypes.text,
        background:stamp.background,backgroundType:stamp.backgroundType,
        backgroundImageKey:stamp.backgroundImageKey,backgroundVideoKey:stamp.backgroundVideoKey,
      } as Slide,{allowDownload:true}))
      stamp.background=backdrop.background
    }
    return localized
  }

  const send = async () => {
    timer = undefined
    if (disposed || !isTauri || !active.value) return
    if (running) { dirty = true; return }
    running = true
    try {
      do {
        dirty = false
        const current=app.currentState
        const state = JSON.parse(JSON.stringify({
          settings:current.settings,liveSlideId:current.liveSlideId,livePairId:current.livePairId,slidePairs:current.slidePairs,
          activeAlert:current.activeAlert,activeOverlay:current.activeOverlay,activeOverlaySlide:current.activeOverlaySlide,
          liveOverlays:current.liveOverlays ?? [],
          stageTimer:current.stageTimer,defaultCameraId:current.defaultCameraId,defaultMicrophoneId:current.defaultMicrophoneId,
        }))
        const raw = live.value
        const localized = isPairPayload(raw)
          ? await Promise.all(raw.map(slide => localize(slide)))
          : await localize(raw)
        const now = await localize(stageNowVisualSlide(primary.value))
        const next = await localize(stageNextVisualSlide(primary.value,nextContent.value,scheduled.value))
        state.activeOverlaySlide = await localize(state.activeOverlaySlide)
        const blank=state.settings.intermission
        if (blank?.mode === "media" && (blank.backgroundImageKey || blank.backgroundVideoKey)) {
          const background=await localize({id:"__ndi-blank",type:slideTypes.text,
            background:blank.background,backgroundType:blank.backgroundType,
            backgroundImageKey:blank.backgroundImageKey,backgroundVideoKey:blank.backgroundVideoKey,
          } as Slide)
          if(background) blank.background=background.background
        }
        if (dirty || disposed || !active.value) continue
        const { invoke } = await import("@tauri-apps/api/core")
        await invoke("ndi_update_scene", {scene:{
          revision:++revision, live:localized, state,
          stage:buildStageStreamState({slide:primary.value,next:nextContent.value,
            position:primary.value ? scheduled.value.findIndex(slide=>slide.id===primary.value?.id)+1 : 0,
            count:scheduled.value.length,timer:state.stageTimer,sentAt:Date.now()}),
          stageNow:now, stageNext:next,
        }})
      } while(dirty && !disposed && active.value)
    } catch(error) { console.warn("Could not update the offscreen NDI scene:",error) }
    finally { running = false }
  }
  const schedule = () => {
    dirty = true
    if (!timer) timer=setTimeout(()=>{void send()},16)
  }
  // Most operators never turn NDI on, so the deep watch over settings and
  // slide pairs only exists while an output is starting or broadcasting.
  let stopSceneWatch: (() => void) | undefined
  // Restores only a stored record that matches the slide live right now.
  // A missing or older record leaves the output blank until the next change,
  // which beats showing a slide from an earlier part of the service.
  const loadCurrentLive = async () => {
    const liveSlideId = app.currentState.liveSlideId
    if (!liveSlideId) return
    const record = await nuxt.runWithContext(() => useLiveProjectionRepository().getCurrent())
    const stillCurrent = app.currentState.liveSlideId === liveSlideId && lastLiveTimestamp === 0
    if (record && record.slideId === liveSlideId && stillCurrent) live.value=record.slides?.length ? record.slides : record.slide
  }
  const stopActiveWatch = watch(active, (isActive) => {
    stopSceneWatch?.(); stopSceneWatch = undefined
    // Live changes are skipped while idle, so whatever was kept is out of date.
    live.value = null
    if (!isActive || !isTauri) return
    lastLiveTimestamp = 0
    void loadCurrentLive().catch(() => {}).finally(schedule)
    stopSceneWatch = watch([
      () => [app.currentState.settings,app.currentState.liveSlideId,app.currentState.livePairId,
        app.currentState.slidePairs,app.currentState.activeAlert,app.currentState.activeOverlay,
        app.currentState.activeOverlaySlide,app.currentState.liveOverlays,app.currentState.stageTimer,
        app.currentState.defaultCameraId,app.currentState.defaultMicrophoneId],
      live,nextContent,
    ],schedule,{deep:true})
  }, { immediate: true })
  // Windows records a YouTube or Vimeo slide's sound for NDI through the
  // app's own audio (see ndi/app_audio.rs). If that recording can't start
  // (Windows older than 10 2004, say), tell the operator once per slide.
  const windowsInApp = isTauri && import.meta.client && /Windows/.test(navigator.userAgent)
  let warnedEmbedId: string | null = null
  const stopEmbedWatch = windowsInApp ? watch(
    [live, () => [outputs[0]!, outputs[2]!].some(({status}) => status.value.phase === "broadcasting" && status.value.embedAudioFailed)],
    ([payload, failed]) => {
      if (!active.value || !failed) return
      const members = isPairPayload(payload) ? payload : payload ? [payload] : []
      const embed = members.find(slide => ["youtube","vimeo"].includes((slide?.data as any)?.type))
      if (!embed || embed.id === warnedEmbedId) return
      warnedEmbedId = embed.id
      nuxt.runWithContext(() => {
        useToast().add({
          icon: "i-ph-speaker-slash",
          title: "This video is silent on NDI",
          description: "Windows couldn't record its sound for NDI.",
          color: "amber",
        })
        usePosthogCapture("NDI_EMBED_AUDIO_FAILED", { embedType: (embed.data as any).type })
      })
    },
  ) : () => {}
  const stopWatch = () => { stopActiveWatch(); stopSceneWatch?.(); stopEmbedWatch() }
  const cleanup = isTauri && import.meta.client ? useBroadcastMessage(async data => {
    if (!active.value) return
    try {
      const envelope = typeof data === "string" ? JSON.parse(data) : data
      if (!envelope || typeof envelope.ts !== "number" || envelope.ts < lastLiveTimestamp) return
      const payload = typeof envelope.payload === "string" ? JSON.parse(envelope.payload) : envelope.payload
      const resolved = await nuxt.runWithContext(() => resolveLiveSlideBroadcast(payload))
      if (!resolved.matched || envelope.ts < lastLiveTimestamp) return
      lastLiveTimestamp=envelope.ts; live.value=resolved.payload
      schedule()
    } catch(error) { console.warn("Could not read the NDI live state:",error) }
  }) : () => {}

  onMounted(async () => {
    if (!isTauri) return
    const {listen}=await import("@tauri-apps/api/event")
    const stop=await listen<{source:string;payload:unknown}>("ndi://playback",event=>{
      const message=event.payload
      const liveActive=outputs[0]!.status.value.phase === "broadcasting"
      if (message?.source === "live" || (message?.source === "slides" && !liveActive)) {
        nuxt.runWithContext(()=>postCrossWindowNotification(message.payload))
      }
    })
    if (disposed) stop(); else unlistenPlayback=stop
  })
  onBeforeUnmount(()=>{disposed=true;clearTimeout(timer);cleanup();stopWatch();unlistenPlayback?.()})
}
