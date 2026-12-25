import { defineStore } from "pinia"
import type {
  LiveOverlay,
  VerseTransitionStyle,
  Alert,
  AppSettings,
  BackgroundVideo,
  Schedule,
  Slide,
  SlideStyle,
  Advert,
  BibleVersion,
  AppState,
  OnlineUser,
  OverlaySettings,
  SlideBackgroundKey,
  StageTimerState,
  SlidePair,
  TransitionType,
} from "~/types/index"
import type { Emitter, EventType } from "mitt"
import { bibleVersionObjects } from "~/utils/constants"
import { defaultStageTimerState } from "~/utils/stageTimer"
import { DEFAULT_PAIR_BACKGROUND } from "~/utils/slidePairs"
import { clearUndoHistory } from "~/utils/undoHistory"
import { writeWithoutSharing } from "~/utils/sharedStateSync"
import posthog from "posthog-js"
import { preserveDeviceNdiSetting } from "~/utils/ndiSettings"
import { preserveDevicePerformanceSettings } from "~/utils/performanceSettings"
import useAppVersion from "~/composables/useAppVersion"
import { setAsideUnsavedWork, type UnsavedWorkOwner } from "~/composables/useUnsavedWork"
import {
  cancelAllPendingSlideShadowPuts,
  flushSlideShadowWrites,
  cancelPendingSlideShadowPut,
  enqueueSlideShadowWrite,
} from "~/composables/useSlideRepository"

// Absolute floors/ceilings for every resizable panel. These are hard usability
// stops only — the effective bounds a user drags against are derived from the
// viewport in `usePanelLayout`, so a 1280x585 screen gets the same panel
// *proportions* as a 1600x900 one instead of the same absolute pixels.
export const PANEL_SIZE_LIMITS = {
  quickActionsWidth: { min: 240, max: 550, default: 340 },
  // 380 keeps "Slide Schedule" whole beside the Blank and End Live Session buttons.
  liveOutputWidth: { min: 380, max: 1200, default: 450 },
  previewHeight: { min: 170, max: 900, default: 290 },
  livePreviewHeight: { min: 140, max: 700, default: 280 },
  transcriptPanelHeight: { min: 160, max: 520, default: 280 },
} as const

// Fraction of the axis each panel wants to occupy, measured off the reference
// 1600x900 layout the design was drawn at (e.g. 450/1600 ≈ 0.28 for LiveOutput).
// `min`/`max` are the draggable range as fractions; they are intersected with
// the absolute limits above.
export const PANEL_SIZE_RATIOS = {
  quickActionsWidth: { axis: "width", ideal: 0.21, min: 0.18, max: 0.34 },
  liveOutputWidth: { axis: "width", ideal: 0.28, min: 0.25, max: 0.76 },
  previewHeight: { axis: "height", ideal: 0.35, min: 0.26, max: 0.6 },
  livePreviewHeight: { axis: "height", ideal: 0.34, min: 0.22, max: 0.55 },
  transcriptPanelHeight: { axis: "height", ideal: 0.34, min: 0.22, max: 0.5 },
} as const satisfies Record<
  PanelSizeKey,
  { axis: "width" | "height"; ideal: number; min: number; max: number }
>

export type PanelSizeKey = keyof typeof PANEL_SIZE_LIMITS
export type PanelSizes = Record<PanelSizeKey, number>

const getDefaultPanelSizes = (): PanelSizes => ({
  quickActionsWidth: PANEL_SIZE_LIMITS.quickActionsWidth.default,
  liveOutputWidth: PANEL_SIZE_LIMITS.liveOutputWidth.default,
  previewHeight: PANEL_SIZE_LIMITS.previewHeight.default,
  livePreviewHeight: PANEL_SIZE_LIMITS.livePreviewHeight.default,
  transcriptPanelHeight: PANEL_SIZE_LIMITS.transcriptPanelHeight.default,
})

const clampPanelSize = (panel: PanelSizeKey, size: number) => {
  const limits = PANEL_SIZE_LIMITS[panel]
  const safeSize = Number.isFinite(size) ? size : limits.default
  return Math.min(limits.max, Math.max(limits.min, safeSize))
}

/**
 * Every write to `currentState.settings` replaces the object, which costs a
 * full state serialization to localStorage (persist) plus a shared-state
 * rebroadcast to the live/stage windows. Several callers write settings on a
 * hot path with values that have not actually changed — `useSong` re-asserts
 * `linesPerSlide` on every verse advance, `useScriptureChapter` re-asserts the
 * Bible version on every chapter load — so setters compare before writing.
 *
 * Nested values are compared by reference: a caller that hands over a fresh
 * inner object is treated as a change, which is the safe direction to err in.
 */
const shallowEqual = (a: Record<string, any>, b: Record<string, any>) => {
  if (a === b) return true
  if (!a || !b) return false
  const aKeys = Object.keys(a)
  if (aKeys.length !== Object.keys(b).length) return false
  return aKeys.every((key) => Object.is(a[key], b[key]))
}

/**
 * `activeSlides` is the one part of `currentState` that no longer round-trips
 * through a snapshot: `appStateSerializer` and `sharedStateSerializer` both
 * strip it because SlideRepository owns the durable copy. Any path that
 * installs a whole `currentState` object (persist hydration, a shared-state
 * patch) can therefore hand back a state with the key
 * missing, which left the store holding `undefined` and crashed the first
 * reader — `[...activeSlides]`, `activeSlides.map`, `activeSlides.find`.
 * Every read goes through this coercion so a missing key degrades to empty.
 */
export function toSlideArray(value: unknown): Slide[] {
  return Array.isArray(value) ? (value as Slide[]) : []
}

/** Field-by-field equality for pairs, ids compared in order. */
function sameSlidePair(a: SlidePair, b: SlidePair): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof SlidePair>
  for (const key of keys) {
    const left = a[key]
    const right = b[key]
    if (Array.isArray(left) || Array.isArray(right)) {
      if (
        !Array.isArray(left) ||
        !Array.isArray(right) ||
        left.length !== right.length ||
        left.some((value, i) => value !== right[i])
      ) {
        return false
      }
    } else if ((left ?? null) !== (right ?? null)) {
      return false
    }
  }
  return true
}

function ensureUniqueIds(slides: unknown): Slide[] {
  const seenIds = new Set()
  return toSlideArray(slides).filter((obj) => {
    const id = obj?.id || obj?._id
    if (!id || seenIds.has(id)) {
      return false
    } else {
      seenIds.add(id)
      return true
    }
  })
}

export const useAppStore = defineStore("app", {
  state: (): {
    currentState: AppState
    panelSizes: PanelSizes
    panelSizesTouched: Partial<Record<PanelSizeKey, boolean>>
  } => {
    return {
      currentState: {
        activeAdvert: null,
        schedules: [],
        activeSchedule: null,
        activeSlides: [], // Returns all slides on CoW
        liveOutputSlidesId: null,
        liveSlideId: null,
        slidePairs: [],
        livePairId: null,
        outputBlanked: false,
        emitter: null,
        settings: {
          // A fresh install starts on this build. Saved settings retain the previous build.
          appVersion: useAppVersion().appVersion,
          defaultBibleVersion: "KJV",
          defaultFont: "Inter",
          defaultBackground: {
            hymn: {
              backgroundType: "image",
              background: "https://images.unsplash.com/photo-1506056820413-f8fa4de15de6?q=80&w=1740",
              backgroundVideoKey: null
            },
            bible: {
              backgroundType: "image",
              background: "https://images.unsplash.com/photo-1504052434569-70ad5836ab65?q=80&w=1740",
              backgroundVideoKey: null
            },
            text: {
              backgroundType: "image",
              background: "https://images.unsplash.com/photo-1620641788421-7a1c342ea42e?q=80&w=1740",
              backgroundVideoKey: null
            },
          },
          animations: true,
          microAnimations: true,
          keepCameraOn: true,
          reduceEffects: false,
          stillPreviewVideo: false,
          cameraResolution: "auto",
          shareCameraWithTeam: true,
          verseTransitionStyle: "off",
          verseTransitionInterval: 0.3,
          footnotes: false,
          songAndHymnLabelsVisibility: false,
          bibleVerseNumbers: true,
          liveWindowFullscreen: false,
          closeLiveWindowWithOperator: false, // Default: live window stays open when operator tab closes
          ndiEnabled: false,
          allowRemoteControl: true, // Default: a teammate's phone may drive this device's live output
          transcriptionAutoActions: true,
          transcriptionVoiceBibleVersionCommands: true,
          uploadVideosToCloud: true,
          // motionlessSlides: true,
          transitionInterval: 0.7,
          transitionType: "fade",
          slideStyles: {
            blur: 0.5,
            brightness: 50,
            linesPerSlide: 4,
            alignment: "center",
            windowPadding: { left: 24, right: 24, top: 24, bottom: 24 },
            lettercase: "",
            lineSpacing: "normal",
            fontSizePercent: 100,
            textOutlined: false,
            textBold: false,
            textLinesBackground: false
          },
          bibleVersions: [], // Check app.vue for bible versions array in a list
          alertLimit: 5,
        },
        backgroundVideos: [],
        alerts: [],
        activeAlert: null,
        activeOverlay: "none",
        activeOverlaySlide: null,
        liveOverlays: [],
        recentBibleSearches: [],
        slidesLoading: false,
        lastSynced: new Date().toISOString(),
        bannerVisible: true,
        bibleVersions: bibleVersionObjects, // Check app.vue for bible versions array in a list
        activeSocket: null,
        mainDisplayLabel: "",
        mainDisplayScreen: null,
        stageDisplayLabel: "",
        stageDisplayScreen: null,
        slidesDisplayLabel: "",
        slidesDisplayScreen: null,
        stageTimer: defaultStageTimerState(),
        defaultMicrophoneId: "",
        defaultCameraId: "",
        onlineUsers: [] as OnlineUser[],
        slidesBeingEdited: {} as Record<
          string,
          { userId: string; userName: string; avatar?: string; theme?: string }
        >,
        // activeLiveWindows: [] as any[]
      },
      panelSizes: getDefaultPanelSizes(),
      panelSizesTouched: {},
    }
  },
  getters: {
    // Compatibility index for the repository transition. It is derived and
    // cached by Pinia, so it does not duplicate slides in persisted state.
    slidesBySchedule: (state) => {
      const grouped: Record<string, Slide[]> = {}
      toSlideArray(state.currentState.activeSlides).forEach((slide) => {
        if (!slide?.scheduleId) return
        ;(grouped[slide.scheduleId] ||= []).push(slide)
      })
      return grouped
    },
    // Always an array, even if a restored snapshot arrived without the key.
    // Prefer this over reading `currentState.activeSlides` directly.
    activeSlides: (state) => toSlideArray(state.currentState.activeSlides),
    activeScheduleSlides(): Slide[] {
      const scheduleId = this.currentState.activeSchedule?._id
      return scheduleId ? this.slidesBySchedule[scheduleId] || [] : []
    },
    // Every slide on this device by client id, for lookups that would
    // otherwise scan the whole list once per card.
    activeSlidesById(): Map<string, Slide> {
      return new Map(this.activeSlides.map((slide) => [slide.id, slide] as const))
    },
    // The active schedule's pairs, plus any made offline and not saved yet
    // (see setSlidePairs). A snapshot from before pairs existed has no key, so
    // every read goes through this.
    allSlidePairs: (state): SlidePair[] =>
      Array.isArray(state.currentState.slidePairs) ? state.currentState.slidePairs : [],
    activeSchedulePairs(): SlidePair[] {
      const scheduleId = this.currentState.activeSchedule?._id
      return scheduleId
        ? this.allSlidePairs.filter((pair) => pair.scheduleId === scheduleId)
        : []
    },
    slidePairsById(): Map<string, SlidePair> {
      return new Map(this.allSlidePairs.map((pair) => [pair.id, pair] as const))
    },
    // Membership, keyed by slide id. Built from the pairs rather than from
    // `slide.pairId`, so a slide is only treated as paired while its pair is
    // actually here.
    pairIdsBySlideId(): Map<string, string> {
      const index = new Map<string, string>()
      this.allSlidePairs.forEach((pair) =>
        pair.slideIds.forEach((slideId) => index.set(slideId, pair.id))
      )
      return index
    },
    pairForSlide() {
      return (slideId?: string | null): SlidePair | undefined => {
        if (!slideId) return undefined
        const pairId = this.pairIdsBySlideId.get(slideId)
        return pairId ? this.slidePairsById.get(pairId) : undefined
      }
    },
    livePair(): SlidePair | undefined {
      const pairId = this.currentState.livePairId
      return pairId ? this.slidePairsById.get(pairId) : undefined
    },
    /**
     * Whether a slide is on screen: the single live slide, or any member of the
     * live pair. Media controls key off this, so a pair's second video still
     * answers play, pause and seek.
     */
    isSlideLive() {
      return (slideId?: string | null): boolean => {
        if (!slideId) return false
        if (this.currentState.liveSlideId === slideId) return true
        return !!this.livePair?.slideIds.includes(slideId)
      }
    },
    bibleVersions: (state) => state.currentState.settings.bibleVersions,
    panelSize: (state) => (panel: PanelSizeKey) =>
      clampPanelSize(panel, state.panelSizes?.[panel]),
    // A panel is "user-sized" once it has been dragged. Sizes that still sit on
    // the legacy fixed default were never chosen by anyone, so `usePanelLayout`
    // is free to replace them with a viewport-proportional size.
    isPanelUserSized: (state) => (panel: PanelSizeKey) => {
      if (state.panelSizesTouched?.[panel]) return true
      const saved = state.panelSizes?.[panel]
      return saved != null && saved !== PANEL_SIZE_LIMITS[panel].default
    },
  },
  actions: {
    setPanelSize(panel: PanelSizeKey, size: number) {
      this.panelSizes[panel] = clampPanelSize(panel, size)
      if (!this.panelSizesTouched) this.panelSizesTouched = {}
      this.panelSizesTouched[panel] = true
    },
    setSchedules(schedules: Schedule[]) {
      this.currentState.schedules = schedules?.filter(
        (schedule) => schedule !== null
      )
      if (this.currentState.activeSchedule) {
        const tempSchedule = schedules.find(
          (sch) => sch?._id === this.currentState.activeSchedule?._id
        ) as Schedule
        // console.log("tempSchedule", tempSchedule)
        this.currentState.activeSchedule = tempSchedule
      }
    },
    setActiveSchedule(schedule: Schedule | null) {
      if (schedule) {
        this.currentState.activeSchedule = schedule
        const existingSchedule = this.currentState.schedules.find(
          (sch) => sch?._id === schedule?._id
        )
        if (!existingSchedule) {
          this.currentState.schedules.push(schedule)
        } else {
          this.currentState.schedules.splice(
            this.currentState.schedules.findIndex(
              (sch) => sch?._id === schedule?._id
            ),
            1,
            schedule
          )
        }
      }
    },
    // Returns whether the slide was actually new. A duplicate id is dropped
    // silently (see ensureUniqueIds) — callers that announce "X added a
    // slide" off the back of this (a teammate toast) must check the return
    // value, or a slide delivered twice (a flaky reconnect, a stale retry)
    // announces itself twice even though it only ever appears once.
    appendActiveSlide(slide: Slide, position?: number): boolean {
      if (this.activeSlides.find((s) => s?.id === slide?.id)) return false

      const nextSlides = [...this.activeSlides]
      if (position !== undefined && position >= 0) {
        nextSlides.splice(position, 0, slide)
      } else {
        nextSlides.push(slide)
      }
      this.currentState.activeSlides = ensureUniqueIds(nextSlides)
      this.currentState.liveOutputSlidesId = Array.from(
        new Set(this.currentState.activeSlides.map((slide) => slide?.id))
      )
      enqueueSlideShadowWrite("append slide", (repository) =>
        repository.putSlide(slide)
      )
      return true
    },
    // Returns the subset of `slides` that were actually new, in the same
    // order. See appendActiveSlide for why a caller announcing the addition
    // needs this rather than assuming every slide passed in landed.
    appendActiveSlides(slides: Array<Slide>): Slide[] {
      // console.log('appending active slides', this.currentState.activeSlides?.length)
      const existingIds = new Set(this.activeSlides.map((s) => s?.id))
      const incoming = toSlideArray(slides)
      const newSlides = incoming.filter((s) => !existingIds.has(s?.id))

      let tempSlides = [...this.activeSlides]
      tempSlides.push(...incoming)
      this.currentState.activeSlides = ensureUniqueIds(tempSlides)
      this.currentState.liveOutputSlidesId = Array.from(
        new Set(this.currentState.activeSlides.map((slide) => slide?.id).filter(Boolean))
      )
      enqueueSlideShadowWrite("append slides", (repository) =>
        repository.putSlides(slides)
      )
      return newSlides
    },
    removeActiveSlide(slide: Slide) {
      // console.log('removing active slides', this.currentState.activeSlides?.length)
      const slideIndex = this.activeSlides.findIndex(
        (s) => s?.id === slide?.id || s?._id === slide?._id
      )
      if (slideIndex < 0) {
        return
      }

      if (
        this.currentState.activeOverlaySlide?.id === slide.id ||
        (slide._id && this.currentState.activeOverlaySlide?._id === slide._id)
      ) {
        this.currentState.activeOverlaySlide = null
      }

      // Reassign the array reference (not an in-place splice) so shallow
      // watchers re-fire. PreviewContent keeps a filtered copy synced via
      // `watch(() => activeSlides)`, which only triggers on reference change.
      // !! - IMPACTS PERFORMANCE SLIGHTLY
      const nextSlides = [...this.activeSlides]
      nextSlides.splice(slideIndex, 1)
      this.currentState.activeSlides = nextSlides
      this.currentState.liveOutputSlidesId = Array.from(
        new Set(this.currentState.activeSlides.map((slide) => slide?.id).filter(Boolean))
      )
      cancelPendingSlideShadowPut(slide.scheduleId, slide.id)
      enqueueSlideShadowWrite("remove slide", (repository) =>
        repository.deleteSlide(slide.scheduleId, slide.id)
      )
      // The API dissolves a pair that loses a member; match it here so the
      // other slide comes back as an ordinary card straight away.
      this.detachSlidesFromPairs([slide.id])
    },
    replaceScheduleActiveSlides(slides: Array<Slide>) {
      let tempSlides = [...this.activeSlides]
      tempSlides = tempSlides.filter(
        (slide) => slide.scheduleId !== this.currentState.activeSchedule?._id
      )
      // console.log("tempSlides", tempSlides)
      tempSlides.push(...toSlideArray(slides))
      this.currentState.activeSlides = ensureUniqueIds(tempSlides)
      // console.log("replacing schedule active slides - p2", this.currentState.activeSlides)
      this.currentState.liveOutputSlidesId = Array.from(
        new Set(this.currentState.activeSlides.map((slide) => slide?.id).filter(Boolean))
      )
      const scheduleId =
        slides[0]?.scheduleId || this.currentState.activeSchedule?._id
      if (scheduleId) {
        void flushSlideShadowWrites()
        enqueueSlideShadowWrite("replace schedule slides", (repository) =>
          repository.replaceScheduleSlides(scheduleId, slides, {
            removeMissing: true,
            updatePendingOrder: true,
          })
        )
      }
    },
    setActiveSlides(slides: Array<Slide>) {
      // console.log('setting active slides', this.currentState.activeSlides?.length)
      // console.log("setActiveSlides", slides)
      this.currentState.activeSlides = ensureUniqueIds(slides)
      if (
        this.currentState.activeOverlaySlide &&
        !this.currentState.activeSlides.some(
          (slide) =>
            slide.id === this.currentState.activeOverlaySlide?.id ||
            (slide._id && slide._id === this.currentState.activeOverlaySlide?._id)
        )
      ) {
        this.currentState.activeOverlaySlide = null
      }
      this.currentState.liveOutputSlidesId = Array.from(
        new Set(this.currentState.activeSlides.map((slide) => slide?.id).filter(Boolean))
      )
      // Slides arriving from the server, the cache or a teammate carry whatever
      // pairId they were saved with; the pairs held here decide.
      if (this.allSlidePairs.length) this.syncPairMembership()
    },
    // setActiveSlideId(slideId: string) {
    //   this.currentState.activeSlideId = slideId
    // },
    setLiveOutputSlidesId(slides: Array<string>) {
      this.currentState.liveOutputSlidesId = Array.from(new Set(slides))
    },
    setLiveSlide(slide: string) {
      this.currentState.liveSlideId = slide
      // Only write on a real change, so ordinary slide changes don't sync it.
      if (slide && this.currentState.outputBlanked) {
        this.currentState.outputBlanked = false
      }
      // Blank, or a slide outside the live pair, ends the pair on screen.
      if (!slide || (this.livePair && !this.livePair.slideIds.includes(slide))) {
        this.currentState.livePairId = null
      }
    },
    /**
     * Copies what the /live window was sent (the live slide, and the pair it
     * belongs to, or null) into this window's state, without deciding what is
     * on screen. The copy is never sent to the other windows: the operator
     * owns these ids, and the copy could arrive as the newest state and undo
     * the operator's own update, which reset a pair going live to no pair.
     */
    mirrorLiveProjection(slideId: string, pairId: string | null) {
      // Most broadcasts repeat what is already here; skip the state snapshot.
      if (
        this.currentState.liveSlideId === slideId &&
        (this.currentState.livePairId ?? null) === pairId
      ) {
        return
      }
      writeWithoutSharing(this.$id, () => {
        if (this.currentState.liveSlideId !== slideId) {
          this.currentState.liveSlideId = slideId
        }
        if ((this.currentState.livePairId ?? null) !== pairId) {
          this.currentState.livePairId = pairId
        }
      })
    },
    setLivePair(pairId: string | null) {
      if ((this.currentState.livePairId ?? null) === pairId) return
      this.currentState.livePairId = pairId
    },
    /**
     * Installs the active schedule's pairs. Only that schedule's are held (the
     * rest live in the IndexedDB cache, see useSlidePairs), so the state that
     * is saved and shared between windows on every change stays small. Pairs
     * made offline and not saved yet are kept whatever their schedule, so
     * nothing is lost before they reach the server.
     */
    setSlidePairs(scheduleId: string, pairs: SlidePair[]) {
      const incoming = pairs.filter((pair) => pair?.id && pair.scheduleId === scheduleId)
      const incomingIds = new Set(incoming.map((pair) => pair.id))
      this.currentState.slidePairs = [
        ...this.allSlidePairs.filter(
          (pair) => pair.pending && !incomingIds.has(pair.id)
        ),
        ...incoming,
      ]
      this.syncPairMembership()
    },
    upsertSlidePair(pair: SlidePair) {
      if (!pair?.id) return
      const pairs = [...this.allSlidePairs]
      const index = pairs.findIndex((existing) => existing.id === pair.id)
      // A replace takes a slide out as well as putting one in.
      const touched = [...(pair.slideIds || []), ...(pairs[index]?.slideIds || [])]
      if (index === -1) {
        pairs.push(pair)
      } else {
        const merged = { ...pairs[index]!, ...pair }
        // Socket echoes and no-op saves change nothing: skip the write, so
        // nothing that reads the pairs re-renders.
        if (sameSlidePair(pairs[index]!, merged)) return
        pairs.splice(index, 1, merged)
      }
      this.currentState.slidePairs = pairs
      this.syncPairMembership(touched)
    },
    removeSlidePair(pairId: string) {
      const pair = this.slidePairsById.get(pairId)
      if (!pair) return
      this.currentState.slidePairs = this.allSlidePairs.filter(
        (existing) => existing.id !== pairId
      )
      if (this.currentState.livePairId === pairId) {
        this.currentState.livePairId = null
      }
      this.syncPairMembership(pair.slideIds)
    },
    /**
     * Takes slides out of their pairs, as the API does when they are deleted.
     * A pair left with one slide is dissolved and that slide goes back to
     * being an ordinary slide.
     */
    detachSlidesFromPairs(slideIds: string[]) {
      const removed = new Set(slideIds.filter(Boolean))
      if (!removed.size) return
      let changed = false
      const pairs: SlidePair[] = []
      this.allSlidePairs.forEach((pair) => {
        if (!pair.slideIds.some((id) => removed.has(id))) {
          pairs.push(pair)
          return
        }
        changed = true
        const remaining = pair.slideIds.filter((id) => !removed.has(id))
        if (remaining.length < 2) {
          if (this.currentState.livePairId === pair.id) {
            this.currentState.livePairId = null
          }
          return
        }
        pairs.push({
          ...pair,
          slideIds: remaining,
          activeSlideId: remaining.includes(pair.activeSlideId)
            ? pair.activeSlideId
            : remaining[0]!,
          audioSlideId:
            pair.audioSlideId && remaining.includes(pair.audioSlideId)
              ? pair.audioSlideId
              : null,
          hiddenSlideId:
            pair.hiddenSlideId && remaining.includes(pair.hiddenSlideId)
              ? pair.hiddenSlideId
              : null,
        })
      })
      if (!changed) return
      this.currentState.slidePairs = pairs
      this.syncPairMembership()
    },
    /**
     * Brings each slide's `pairId` in line with the pairs held here. The API
     * owns the field and strips it from slide writes, so this is a view of the
     * pairs, never a source of them: membership is always read through
     * `pairForSlide`, and the cached slide records are left alone rather than
     * risk overwriting a queued edit's sync state.
     */
    syncPairMembership(slideIds?: readonly string[]) {
      const index = this.pairIdsBySlideId
      // Given ids, only those slides can have changed membership.
      const only = slideIds ? new Set(slideIds) : null
      let changed = false
      const nextSlides = this.activeSlides.map((slide) => {
        if (only && !only.has(slide.id)) return slide
        const pairId = index.get(slide.id) ?? null
        if ((slide.pairId ?? null) === pairId) return slide
        changed = true
        return { ...slide, pairId }
      })
      if (changed) this.currentState.activeSlides = nextSlides
    },
    setEmitter(emitter: Emitter<Record<EventType, any>> | null) {
      this.currentState.emitter = emitter
    },
    setAppSettings(settings: AppSettings) {
      this.currentState.settings = {
        ...preserveDevicePerformanceSettings(
          this.currentState.settings,
          preserveDeviceNdiSetting(this.currentState.settings, settings)
        ),
        // NDI is a device capability, not an account preference. Preserve the
        // local value when server-backed settings or sign-out defaults omit it.
        transcriptionAutoActions: settings.transcriptionAutoActions ?? true,
        transcriptionVoiceBibleVersionCommands:
          settings.transcriptionVoiceBibleVersionCommands ?? true,
        uploadVideosToCloud: settings.uploadVideosToCloud ?? true,
        // An API that predates this field omits it; keep the local choice.
        transitionType:
          settings.transitionType ?? this.currentState.settings.transitionType,
      }
    },
    setSlideStyles(styles: SlideStyle) {
      if (shallowEqual(this.currentState.settings.slideStyles || {}, styles || {})) {
        return
      }
      this.currentState.settings = {
        ...this.currentState.settings,
        slideStyles: styles,
      }

      // Update slide styles in all active slides
      // this.currentState.activeSlides.forEach((slide) => {
      //   slide.slideStyle = {
      //     ...slide.slideStyle,
      //     textOutlined: styles.textOutlined, // only this property inherited for now
      //   }
      // })
    },
    setOverlaySettings(settings: OverlaySettings) {
      this.currentState.settings = {
        ...this.currentState.settings,
        overlaySettings: settings,
      }
    },
    setDefaultBibleVersion(version: string) {
      if (this.currentState.settings.defaultBibleVersion === version) return
      this.currentState.settings = {
        ...this.currentState.settings,
        defaultBibleVersion: version,
      }
    },
    setDefaultFont(font: string) {
      this.currentState.settings = {
        ...this.currentState.settings,
        defaultFont: font,
      }
    },
    setAlerts(alerts: Alert[]) {
      this.currentState.alerts = alerts
    },
    setActiveAlert(alert: Alert | null) {
      this.currentState.activeAlert = alert
    },
    setActiveOverlay(overlay: string) {
      this.currentState.activeOverlay = overlay
    },
    setActiveOverlaySlide(slide: Slide | null) {
      this.currentState.activeOverlaySlide = slide
    },
    setLiveOverlays(overlays: LiveOverlay[]) {
      this.currentState.liveOverlays = overlays
    },
    setBackgroundVideos(bgVideos: BackgroundVideo[]) {
      this.currentState.backgroundVideos = bgVideos
    },
    setDefaultSlideBackgrounds() {
      if (this.currentState.backgroundVideos.length >= 4) {
        const bibleBackgroundVideo = this.currentState.backgroundVideos[2]
        const textBackgroundVideo = this.currentState.backgroundVideos[3]
        if (!bibleBackgroundVideo || !textBackgroundVideo) return

        this.currentState.settings.defaultBackground.hymn.background =
          this.currentState.settings.defaultBackground.bible.background =
          bibleBackgroundVideo.url
        this.currentState.settings.defaultBackground.text.background =
          textBackgroundVideo.url
      }
    },
    setRecentBibleSearches(searchQuery: string) {
      if (searchQuery) {
        let tempArr = [...(this.currentState.recentBibleSearches ?? [])]
        if (tempArr.length >= 20) {
          tempArr.shift()
          this.currentState.recentBibleSearches = tempArr
        }
        const tempSet = new Set(tempArr)
        tempSet.add(searchQuery)
        this.currentState.recentBibleSearches = Array.from(tempSet)
      }
    },
    setSlidesLoading(loading: boolean) {
      this.currentState.slidesLoading = loading
    },
    setLastSynced(lastSynced: string) {
      this.currentState.lastSynced = lastSynced
    },
    setBannerVisible(bannerVisible: boolean) {
      this.currentState.bannerVisible = bannerVisible
    },
    setBibleVersions(bibleVersions: Array<BibleVersion>) {
      // console.log("bibleVersions", bibleVersions)
      // this.currentState.bibleVersions = []
      // this.currentState.bibleVersions = [...bibleVersions]
      this.currentState.settings = {
        ...this.currentState.settings,
        bibleVersions: bibleVersions,
      }
      usePosthogCapture("BIBLE_VERSIONS_SETTINGS_CHANGED")
    },
    setActiveSocket(socket: WebSocket) {
      this.currentState.activeSocket = socket
    },
    setMainDisplayLabel(label: string) {
      this.currentState.mainDisplayLabel = label
    },
    setMainDisplayScreen(screen: Screen | null) {
      this.currentState.mainDisplayScreen = screen
    },
    setStageDisplayLabel(label: string) {
      this.currentState.stageDisplayLabel = label
    },
    setStageDisplayScreen(screen: Screen | null) {
      this.currentState.stageDisplayScreen = screen
    },
    setSlidesDisplayLabel(label: string) {
      this.currentState.slidesDisplayLabel = label
    },
    setSlidesDisplayScreen(screen: Screen | null) {
      this.currentState.slidesDisplayScreen = screen
    },
    /**
     * Replace the stage timer wholesale. The reading is derived from these
     * three fields, so start/stop/restart are single writes rather than a
     * per-second mutation that every window would have to broadcast.
     */
    setStageTimer(timer: StageTimerState) {
      this.currentState.stageTimer = { ...timer }
    },
    setDefaultMicrophone(deviceId: string) {
      this.currentState.defaultMicrophoneId = deviceId
    },
    setDefaultCamera(deviceId: string) {
      this.currentState.defaultCameraId = deviceId
    },
    setLiveWindowFullscreen(fullscreen: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        liveWindowFullscreen: fullscreen,
      }
      usePosthogCapture("LIVE_WINDOW_FULLSCREEN_SETTINGS_CHANGED")
    },
    setCloseLiveWindowWithOperator(value: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        closeLiveWindowWithOperator: value,
      }
    },
    setAllowRemoteControl(value: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        allowRemoteControl: value,
      }
      usePosthogCapture("ALLOW_REMOTE_CONTROL_SETTINGS_CHANGED", { value })
    },
    setNdiEnabled(value: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        ndiEnabled: value,
      }
    },
    setLinesPerSlide(lines: number) {
      this.currentState.settings = {
        ...this.currentState.settings,
        slideStyles: {
          ...this.currentState.settings.slideStyles,
          linesPerSlide: lines,
        },
      }
      usePosthogCapture("LINES_PER_SLIDE_SETTINGS_CHANGED")
    },
    setAnimations(animations: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        animations: animations,
      }
      usePosthogCapture("ANIMATIONS_SETTINGS_CHANGED")
    },
    setMicroAnimations(microAnimations: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        microAnimations: microAnimations,
      }
      usePosthogCapture("MICRO_ANIMATIONS_SETTINGS_CHANGED")
    },
    setVerseTransitionStyle(verseTransitionStyle: VerseTransitionStyle) {
      this.currentState.settings = {
        ...this.currentState.settings,
        verseTransitionStyle: verseTransitionStyle,
      }
      usePosthogCapture("VERSE_TRANSITION_STYLE_SETTINGS_CHANGED")
    },
    setVerseTransitionInterval(interval: number) {
      this.currentState.settings = {
        ...this.currentState.settings,
        verseTransitionInterval: interval,
      }
      usePosthogCapture("VERSE_TRANSITION_INTERVAL_SETTINGS_CHANGED")
    },
    setFootnotes(footnotes: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        footnotes: footnotes,
      }
      usePosthogCapture("FOOTNOTES_SETTINGS_CHANGED")
    },
    setSongAndHymnLabelsVisibility(songAndHymnLabelsVisibility: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        songAndHymnLabelsVisibility: songAndHymnLabelsVisibility,
      }
      usePosthogCapture("SONG_AND_HYMN_LABELS_SETTINGS_CHANGED")
    },
    setBibleVerseNumbers(on: boolean) {
      if ((this.currentState.settings.bibleVerseNumbers !== false) === on) return
      this.currentState.settings = {
        ...this.currentState.settings,
        bibleVerseNumbers: on,
      }
      usePosthogCapture("BIBLE_VERSE_NUMBERS_CHANGED", { on })
    },
    setUploadVideosToCloud(uploadVideosToCloud: boolean) {
      this.currentState.settings = {
        ...this.currentState.settings,
        uploadVideosToCloud: uploadVideosToCloud,
      }
      usePosthogCapture("UPLOAD_VIDEOS_TO_CLOUD_SETTINGS_CHANGED", {
        enabled: uploadVideosToCloud,
      })
    },
    // setMotionlessSlides(motionlessSlides: boolean) {
    //   this.currentState.settings = {
    //     ...this.currentState.settings,
    //     motionlessSlides: motionlessSlides,
    //   }
    //   usePosthogCapture("MOTIONLESS_SLIDES_SETTINGS_CHANGED")
    // },
    setTransitionInterval(interval: number) {
      this.currentState.settings = {
        ...this.currentState.settings,
        transitionInterval: interval,
      }
      usePosthogCapture("TRANSITION_INTERVAL_SETTINGS_CHANGED")
    },
    setTransitionType(transitionType: TransitionType) {
      if ((this.currentState.settings.transitionType ?? "fade") === transitionType) return
      this.currentState.settings = {
        ...this.currentState.settings,
        transitionType,
      }
      usePosthogCapture("SLIDE_TRANSITION_CHANGED", { transitionType, scope: "global" })
    },
    setWindowPadding(padding: {
      left?: number
      right?: number
      top?: number
      bottom?: number
    }) {
      this.currentState.settings = {
        ...this.currentState.settings,
        slideStyles: {
          ...this.currentState.settings.slideStyles,
          windowPadding: {
            ...this.currentState.settings.slideStyles.windowPadding,
            ...padding,
          },
        },
      }
      usePosthogCapture("WINDOW_PADDING_SETTINGS_CHANGED")
    },
    setActiveAdvert(advert: Advert | null) {
      this.currentState.activeAdvert = advert
    },
    /**
     * Write one entry of the default-background map. `slideTypeKey` picks the
     * entry: "default" is the app-wide fallback, the others are per-slide-type
     * overrides and are marked `custom` so slide creation knows the user chose
     * them deliberately rather than inheriting a seeded value.
     */
    setDefaultSlideBackground(
      type: string,
      background: string,
      backgroundVideoKey?: string | null,
      backgroundImageKey?: string | null,
      slideTypeKey: SlideBackgroundKey = "default"
    ) {
      this.currentState.settings = {
        ...this.currentState.settings,
        defaultBackground: {
          ...this.currentState.settings.defaultBackground,
          [slideTypeKey]: {
            backgroundType: type,
            background,
            backgroundVideoKey: backgroundVideoKey || null,
            backgroundImageKey: backgroundImageKey || null,
            ...(slideTypeKey !== "default" && { custom: true }),
          },
        },
      }
      usePosthogCapture("DEFAULT_BACKGROUND_SETTINGS_CHANGED", {
        slide_type: slideTypeKey,
      })
    },
    /**
     * Drop a per-slide-type override so that slide type follows the app-wide
     * default again. The stored background is kept with `custom: false` so
     * re-enabling the override restores the last choice.
     */
    clearDefaultSlideBackground(slideTypeKey: Exclude<SlideBackgroundKey, "default">) {
      const current =
        this.currentState.settings.defaultBackground?.[slideTypeKey]
      if (!current) return
      this.currentState.settings = {
        ...this.currentState.settings,
        defaultBackground: {
          ...this.currentState.settings.defaultBackground,
          [slideTypeKey]: {
            ...current,
            // `false` distinguishes a disabled user choice from an untouched
            // legacy seed, allowing re-enable to restore the previous choice.
            custom: false,
          },
        },
      }
      usePosthogCapture("DEFAULT_BACKGROUND_SETTINGS_CHANGED", {
        slide_type: slideTypeKey,
        cleared: true,
      })
    },
    enableDefaultSlideBackground(
      slideTypeKey: Exclude<SlideBackgroundKey, "default">
    ) {
      const backgrounds = this.currentState.settings.defaultBackground
      const current = backgrounds?.[slideTypeKey]
      // A deliberately disabled override restores its retained value. A group
      // that has never been customised starts from what it currently inherits,
      // so enabling it does not unexpectedly change the slide background.
      const source = current?.custom === false
        ? current
        : // Pairs don't follow "All slides": they start from their own grey.
        slideTypeKey === "pair"
        ? current || DEFAULT_PAIR_BACKGROUND
        : backgrounds?.default || current
      if (!source) return

      this.currentState.settings = {
        ...this.currentState.settings,
        defaultBackground: {
          ...backgrounds,
          [slideTypeKey]: {
            ...source,
            custom: true,
          },
        },
      }
      usePosthogCapture("DEFAULT_BACKGROUND_SETTINGS_CHANGED", {
        slide_type: slideTypeKey,
        enabled: true,
      })
    },
    setBlankSettings(payload: AppSettings["intermission"]) {
      this.currentState.settings = {
        ...this.currentState.settings,
        intermission: {
          mode: "default",
          ...this.currentState.settings.intermission,
          ...payload,
        },
      }
      usePosthogCapture("INTERMISSION_SETTINGS_CHANGED")
    },
    // setActiveLiveWindows(windows: any[]) {
    //   this.activeLiveWindows = JSON.stringify(windows)
    // },
    signOut({ unexpected, keepFor }: { unexpected?: boolean; keepFor?: UnsavedWorkOwner } = {}) {
      // Church data leaves with the account. Untransferred guest drafts belong
      // to the device and can still be opened in guest mode.
      const drafts = this.currentState.schedules.filter(isGuestSchedule)
      const draftIds = new Set(drafts.map(({ _id }) => _id))
      if (draftIds.size || unexpected) void flushSlideShadowWrites()
      else cancelAllPendingSlideShadowPuts()
      enqueueSlideShadowWrite("sign out", async (repository) => {
        // Several requests, or the live window, can report the same expired
        // session. Only the first still knows the church, so only it may clear.
        if (unexpected && !keepFor) return
        // If this throws, the slides stay where they are rather than being lost.
        if (keepFor) await setAsideUnsavedWork(keepFor)
        await repository.clearAllSlides(draftIds)
      })
      this.setSchedules(drafts)
      this.setActiveSchedule(drafts[0] ?? null)
      this.setActiveSlides([])
      this.setLiveOutputSlidesId([])
      this.setLiveSlide("")
      this.currentState.slidePairs = this.allSlidePairs.filter(({ scheduleId }) => draftIds.has(scheduleId))
      this.currentState.livePairId = null
      this.setEmitter(null)
      this.setAppSettings({
        appVersion: this.currentState.settings.appVersion, // preserve current version to avoid re-triggering changelog
        defaultBibleVersion: "KJV",
        defaultFont: "Inter",
        defaultBackground: {
          hymn: {
            backgroundType: "image",
            background: "https://images.unsplash.com/photo-1506056820413-f8fa4de15de6?q=80&w=1740",
            backgroundVideoKey: null
          },
          bible: {
            backgroundType: "image",
            background: "https://images.unsplash.com/photo-1504052434569-70ad5836ab65?q=80&w=1740",
            backgroundVideoKey: null
          },
          text: {
            backgroundType: "image",
            background: "https://images.unsplash.com/photo-1620641788421-7a1c342ea42e?q=80&w=1740",
            backgroundVideoKey: null
          },
        },
        slideStyles: {
          blur: 0.5,
          brightness: 50,
          linesPerSlide: 4,
          alignment: "center",
          windowPadding: { left: 24, right: 24, top: 24, bottom: 24 },
          lettercase: "",
          fontSizePercent: 100,
          textOutlined: false,
          textBold: false,
          textLinesBackground: false
        } as SlideStyle,
        bibleVersions: bibleVersionObjects, // Check app.vue for bible versions array in a list
        songAndHymnLabelsVisibility: false,
        bibleVerseNumbers: true,
        transcriptionAutoActions: true,
        transcriptionVoiceBibleVersionCommands: true,
      })
      this.setBackgroundVideos([])
      this.setDefaultSlideBackgrounds()
      this.setAlerts([])
      this.setActiveAlert(null)
      this.setActiveOverlaySlide(null)
      this.setLiveOverlays([])
      this.setRecentBibleSearches("")
      this.setSlidesLoading(false)
      this.setLastSynced(new Date().toISOString())
      this.setMainDisplayLabel("")
      this.setMainDisplayScreen(null)
      this.setStageDisplayLabel("")
      this.setStageDisplayScreen(null)
      this.currentState.onlineUsers = []
      this.currentState.slidesBeingEdited = {}
      clearUndoHistory()
      posthog.reset()
    },
    setOnlineUsers(users: OnlineUser[]) {
      this.currentState.onlineUsers = users
    },
    addOnlineUser(user: OnlineUser) {
      const existingIndex = this.currentState.onlineUsers.findIndex(
        (u) => u.userId === user.userId
      )
      if (existingIndex === -1) {
        this.currentState.onlineUsers.push(user)
      }
    },
    removeOnlineUser(userId: string) {
      this.currentState.onlineUsers = this.currentState.onlineUsers.filter(
        (u) => u.userId !== userId
      )
    },
    setSlideBeingEdited(
      slideId: string,
      user: { userId: string; userName: string; avatar?: string; theme?: string }
    ) {
      this.currentState.slidesBeingEdited[slideId] = { ...user }
    },
    clearSlideBeingEdited(slideId: string) {
      delete this.currentState.slidesBeingEdited[slideId]
    },
    clearAllSlidesBeingEdited() {
      this.currentState.slidesBeingEdited = {}
    },
    triggerUserJoinedAnimation(user: OnlineUser) {
      const nuxtApp = useNuxtApp()
      const emitter = nuxtApp.$emitter as any
      if (emitter) {
        emitter.emit('user-joined-animation', user)
      }
    },
    // Update a specific slide in the active slides array (for realtime updates)
    updateSlideInActiveSlides(updatedSlide: Slide) {
      const slideIndex = this.activeSlides.findIndex(
        (s) =>
          s.id === updatedSlide.id ||
          (!!updatedSlide._id && s._id === updatedSlide._id)
      )
      if (slideIndex !== -1) {
        const existingSlide = this.currentState.activeSlides[slideIndex]
        this.currentState.activeSlides.splice(slideIndex, 1, {
          ...existingSlide,
          ...updatedSlide,
        })
      }
    },
  },
  // app-state-persistence watches only the serializable projection. The generic
  // plugin's deep subscription would still traverse every slide.
  persist: false,
  share: {
    enable: true,
  },
})
