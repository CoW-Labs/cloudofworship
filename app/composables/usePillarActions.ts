import type { Emitter } from "mitt"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import type { Alert, Countdown, Overlay, Schedule } from "~/types"
import { newOverlay } from "~/utils/overlays"
import { PillarApplyError, stageCountdownTime, type PillarAction } from "~/utils/pillar"

// Actions this session has already done, by the id reserved when they were
// drafted. A second try at Apply hands the same ids back, and must not show
// the alert again, restart the countdown or make a second schedule.
const done = new Set<string>()

// The free plan's schedule cap (ScheduleModal and SchedulesList use the same number).
const FREE_SCHEDULE_LIMIT = 5

/**
 * Does what Pillar's alerts, stage countdowns and new schedules ask for, the
 * same way the app does when a person does them by hand. Needs the plan's
 * access to the feature, like the buttons do.
 */
export const usePillarActions = () => {
  const appStore = useAppStore()
  const authStore = useAuthStore()
  const nuxtApp = useNuxtApp()
  // Read here, in setup, like the schedule menu does: they read Nuxt state.
  const { requireFeatureAccess, isFreePlan, isPaywallEnabled } = useSubscription()
  const { checkFlag } = useFeatureFlags()
  const overlayLibrary = useOverlayLibrary()
  const liveOverlays = useLiveOverlays()

  // With the overlay revamp on, Pillar's alert is an alert overlay: saved to
  // the church's overlays and, when asked, put on screen like any other.
  const showAlertOverlay = (action: Extract<PillarAction, { kind: "alert" }>) => {
    const id = `pillar-${action.id}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64)
    if (liveOverlays.isLive(id)) return
    const overlay: Overlay = {
      ...newOverlay("alert", id),
      zone: action.position === "top" ? "top-middle" : "bottom-middle",
      content: { text: action.text.slice(0, 280), background: action.color || "#a855f7", speed: action.speed || 1 },
    }
    void overlayLibrary.save(overlay, { shown: !!action.live })
    if (action.live && !liveOverlays.show(overlay, "pillar")) {
      throw new PillarApplyError("4 overlays are on screen already. Hide one, then try again.", "overlay_limit")
    }
  }

  const showAlert = (action: Extract<PillarAction, { kind: "alert" }>) => {
    if (!requireFeatureAccess("new-alert")) {
      throw new PillarApplyError("Alerts are part of Teams, so Pillar couldn't make this one.", "teams_required")
    }
    if (checkFlag("overlays-v2")) return showAlertOverlay(action)
    const alerts = appStore.currentState.alerts ?? []
    if (alerts.some((alert) => alert.id === action.id)) return
    if (alerts.length >= 30) {
      throw new PillarApplyError("There are 30 alerts saved already. Delete one in Alerts, then try again.", "alert_limit")
    }
    const alert: Alert = {
      id: action.id,
      title: action.text,
      style: `${action.position}-0`,
      icon: "i-bx-info-circle",
      background: action.color,
      speed: action.speed,
    }
    appStore.setAlerts([...alerts, alert])
    if (action.live) appStore.setActiveAlert(alert)
  }

  const stageCountdown = (action: Extract<PillarAction, { kind: "stageCountdown" }>) => {
    const emitter = (nuxtApp.$emitter || appStore.currentState.emitter) as Emitter<any>
    if (action.clear) return emitter.emit(appWideActions.clearStageCountdown)
    if (!requireFeatureAccess("new-stage-countdown")) {
      throw new PillarApplyError("The stage countdown is part of Teams, so Pillar couldn't start it.", "teams_required")
    }
    const time = stageCountdownTime(action.minutes ?? 0, action.seconds ?? 0)
    const countdown: Countdown = { id: action.id, content: action.text ?? "", time, timeLeft: time }
    emitter.emit(appWideActions.newStageCountdown, countdown)
  }

  // The free plan's schedule cap, checked the way the schedule menu checks it.
  const scheduleLimitReached = () => {
    const scheduleCount = appStore.currentState.schedules?.length ?? 0
    if (!(isFreePlan.value && scheduleCount >= FREE_SCHEDULE_LIMIT && isPaywallEnabled.value)) return false
    useGlobalEmit("show-upgrade-modal")
    usePosthogCapture("UPGRADE_PROMPT_SHOWN", { feature: "Create Schedule", location: "pillar", currentCount: scheduleCount, limit: FREE_SCHEDULE_LIMIT })
    return true
  }

  // Like "Create New Schedule" > blank in the schedule menu, with the name given.
  const newSchedule = (action: Extract<PillarAction, { kind: "newSchedule" }>) => {
    const schedule: Schedule = {
      _id: useObjectID(),
      name: action.name,
      authorId: authStore.user?._id as string,
      editorIds: [],
      churchId: authStore.user?.churchId as string,
      createdAt: new Date().toISOString(),
    }
    appStore.setActiveSchedule(schedule)
    useGlobalEmit(appWideActions.selectedSchedule, schedule)
    // The name is the church's own words, so it isn't sent.
    usePosthogCapture("SCHEDULE_CREATED", { hasSlides: false, source: "pillar" })
  }

  const runOne = (action: PillarAction) => {
    if (done.has(action.id)) return
    if (action.kind === "alert") showAlert(action)
    else if (action.kind === "stageCountdown") stageCountdown(action)
    else newSchedule(action)
    done.add(action.id)
  }

  /**
   * The alerts and stage countdowns: they belong to the schedule that's open now, so they run with its slides.
   * A new schedule the plan has no room for is refused here too, before Apply changes anything.
   */
  const runForSchedule = (actions: PillarAction[]) => {
    if (actions.some((action) => action.kind === "newSchedule" && !done.has(action.id)) && scheduleLimitReached()) {
      throw new PillarApplyError(`The free plan holds ${FREE_SCHEDULE_LIMIT} schedules, so Pillar couldn't make this one.`, "schedule_limit")
    }
    actions.filter((action) => action.kind !== "newSchedule").forEach(runOne)
  }

  /** The new schedule, which opens in place of this one, so it runs once everything else is finished. */
  const openNewSchedules = (actions: PillarAction[]) => actions.filter((action) => action.kind === "newSchedule").forEach(runOne)

  return { runForSchedule, openNewSchedules }
}
