import type { LiveOverlay, Overlay } from "~/types"
import { useAppStore } from "~/store/app"
import { tabSessionId } from "~/composables/useRealtimeSlides"
import {
  MAX_LIVE_OVERLAYS,
  overlayHidesAt,
  unexpiredOverlays,
} from "~/utils/overlays"

export type OverlayShowSource = "panel" | "library" | "tray" | "pillar" | "shortcut" | "schedule"
export type OverlayHideReason = "manual" | "auto" | "clear_all" | "blank" | "deleted"

// One timer per tab, for the next overlay due to hide itself. Module scope so
// every caller of the composable shares it.
let autoHideTimer: ReturnType<typeof setTimeout> | null = null

// True when this tab made the latest change, so only it reports an auto-hide
// and sends the shorter list. Teammates' tabs drop the overlay quietly.
let ownsList = false

/**
 * The one way to put overlays on screen and take them off. Every entry point
 * (the overlay panel, the library, the On screen tray, Blank, Pillar) calls
 * this, so the cap, the Teams gate, the sync and the events live in one place.
 *
 * The list on screen is `currentState.liveOverlays`. Shared state carries it to
 * this computer's live window; the `live-overlays` socket event carries the
 * whole list to teammates, NDI and online viewers.
 */
export default function useLiveOverlays() {
  const appStore = useAppStore()
  const nuxt = useNuxtApp()
  const scheduleId = () => appStore.currentState.activeSchedule?._id
  const { requireFeatureAccess } = useSubscription()

  const liveOverlays = computed<LiveOverlay[]>(
    () => appStore.currentState.liveOverlays ?? []
  )
  const isLive = (overlayId: string) =>
    liveOverlays.value.some((overlay) => overlay.id === overlayId)

  const emitToSocket = (overlays: LiveOverlay[]) => {
    const socket = nuxt.$socketio as any
    if (socket?.connected && scheduleId()) {
      socket.emit("live-overlays", { overlays, tabId: tabSessionId, scheduleId: scheduleId() })
    }
  }

  const scheduleAutoHide = (overlays: LiveOverlay[]) => {
    if (autoHideTimer) clearTimeout(autoHideTimer)
    autoHideTimer = null
    const next = overlays
      .map(overlayHidesAt)
      .filter((at): at is number => at !== null)
      .sort((a, b) => a - b)[0]
    if (next === undefined) return
    const schedule = scheduleId()
    autoHideTimer = setTimeout(() => {
      autoHideTimer = null
      if (schedule !== scheduleId()) return
      const current = appStore.currentState.liveOverlays ?? []
      const remaining = unexpiredOverlays(current, Date.now() + 50)
      const hidden = current.filter((o) => !remaining.includes(o))
      if (!ownsList) {
        appStore.setLiveOverlays(remaining)
        scheduleAutoHide(remaining)
        return
      }
      hidden.forEach((overlay) =>
        usePosthogCapture("OVERLAY_HIDDEN", { type: overlay.type, reason: "auto" })
      )
      commit(remaining)
    }, Math.max(0, next - Date.now()))
  }

  /** Puts a new list on screen everywhere. */
  const commit = (overlays: LiveOverlay[]) => {
    ownsList = true
    appStore.setLiveOverlays(overlays)
    emitToSocket(overlays)
    scheduleAutoHide(overlays)
  }

  /**
   * Shows an overlay, or refreshes it if it is already up (same place in the
   * stack, same start time). Returns false when it did not go up.
   */
  const show = (overlay: Overlay, source: OverlayShowSource = "panel") => {
    if (!requireFeatureAccess(appWideActions.newOverlay)) return false
    const current = liveOverlays.value
    const existing = current.find((o) => o.id === overlay.id)
    if (existing) {
      commit(current.map((o) => (o.id === overlay.id ? { ...overlay, shownAt: o.shownAt } : o)))
      return true
    }
    if (current.length >= MAX_LIVE_OVERLAYS) {
      useToast().add({
        icon: "i-bx-error-circle",
        title: `${MAX_LIVE_OVERLAYS} overlays is the limit. Hide one to show another.`,
        color: "red",
      })
      usePosthogCapture("OVERLAY_SHOW_FAILED", { type: overlay.type, reason: "limit" })
      return false
    }
    const live: LiveOverlay = { ...overlay, shownAt: Date.now() }
    commit([...current, live])
    usePosthogCapture("OVERLAY_SHOWN", {
      type: overlay.type,
      style: overlay.style,
      zone: overlay.zone,
      outputs: overlay.outputs.join(","),
      autoHide: overlay.autoHideSec > 0,
      source,
      activeCount: current.length + 1,
    })
    return true
  }

  const hide = (overlayId: string, reason: OverlayHideReason = "manual") => {
    const overlay = liveOverlays.value.find((o) => o.id === overlayId)
    if (!overlay) return
    commit(liveOverlays.value.filter((o) => o.id !== overlayId))
    usePosthogCapture("OVERLAY_HIDDEN", { type: overlay.type, reason })
  }

  const toggle = (overlay: Overlay, source: OverlayShowSource = "library") =>
    isLive(overlay.id) ? (hide(overlay.id), false) : show(overlay, source)

  /** Takes every overlay off. Blank calls this too. */
  const clearAll = (reason: "clear_all" | "blank" = "clear_all") => {
    const count = liveOverlays.value.length
    if (!count) return
    commit([])
    usePosthogCapture("OVERLAYS_CLEARED", { count, reason })
  }

  /** An overlay that is on screen changed (moved, restyled, edited). */
  const refresh = (overlay: Overlay) => {
    if (!isLive(overlay.id)) return
    commit(
      liveOverlays.value.map((o) => (o.id === overlay.id ? { ...overlay, shownAt: o.shownAt } : o))
    )
  }

  // The server always sends a snapshot, including an explicit empty list.
  // Never infer ownership or republish a cached list from a reconnect timeout.
  const receive = (data: { overlays?: LiveOverlay[]; tabId?: string; scheduleId?: string } | null) => {
    if (!data || data.tabId === tabSessionId || (data.scheduleId && data.scheduleId !== scheduleId())) return
    ownsList = false
    const overlays = unexpiredOverlays(Array.isArray(data.overlays) ? data.overlays : [])
    appStore.setLiveOverlays(overlays)
    scheduleAutoHide(overlays)
  }

  const resetSchedule = () => {
    ownsList = false
    scheduleAutoHide([])
    if (liveOverlays.value.length) appStore.setLiveOverlays([])
  }

  return { liveOverlays, isLive, show, hide, toggle, clearAll, refresh, receive, resetSchedule }
}
