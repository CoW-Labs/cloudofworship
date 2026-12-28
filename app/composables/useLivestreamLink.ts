import type { ComputedRef } from "vue"
import { useAppStore } from "~/store/app"
import { shareableAppOrigin } from "~/composables/useScheduleLink"
import { shareLink } from "~/utils/shareLink"

/**
 * A shareable viewer link for the active schedule, and copying it to the
 * clipboard. Both public viewer pages are addressed the same way —
 * `/<route>/:code` — and gated the same way, so they share this.
 *
 * The link carries the schedule's short code. A schedule that has not synced
 * yet has none (the API issues it), so the link falls back to the id, which the
 * viewer pages still accept.
 */
const useScheduleViewerLink = (options: {
  route: string
  /** Heads the phone's share sheet. */
  shareTitle: string
  copiedTitle: string
  copiedDescription?: ComputedRef<string | undefined>
  canUse: ComputedRef<boolean>
}) => {
  const appStore = useAppStore()
  const { currentState } = storeToRefs(appStore)
  const toast = useToast()
  const nuxtApp = useNuxtApp()
  const runtimeConfig = useRuntimeConfig()

  // Drives the tick-vs-clipboard icon on the trigger for a few seconds.
  const isClipboardCopying = ref(false)

  const url = computed(() => {
    if (typeof window === "undefined") return ""
    const viewerOrigin = shareableAppOrigin(
      runtimeConfig.public.APP_URL as string
    )
    return `${viewerOrigin}/${options.route}/${
      currentState.value.activeSchedule?.code ??
      currentState.value.activeSchedule?._id
    }`
  })

  const copy = async () => {
    // A guest's schedule exists only on this computer: nothing to link to.
    if (useGuestMode().isGuest.value) {
      useGlobalEmit(appWideActions.showGuestSignup, { reason: "livestream" })
      return
    }
    const shared = await shareLink(options.shareTitle, url.value)
    if (shared === "shared") {
      nuxtApp.runWithContext(() =>
        usePosthogCapture("LINK_SHARED", { linkType: options.route })
      )
    }
    if (shared !== "unavailable") return
    isClipboardCopying.value = true
    await navigator.clipboard.writeText(url.value)
    toast.add({
      title: options.copiedTitle,
      description: options.copiedDescription?.value,
      color: "green",
      icon: "i-bx-check-circle",
    })
    setTimeout(() => {
      isClipboardCopying.value = false
    }, 3000)
  }

  return { canUse: options.canUse, isClipboardCopying, url, copy }
}

/**
 * The public viewer link for the active schedule (`/livestream/:code`),
 * and copying it to the clipboard.
 *
 * Lived inline in AppSection until the live-output panel needed the same action
 * in its own menu — on mobile that menu is the only place it is reachable, since
 * the Go Live popover it used to hide behind is about opening a second window,
 * which a phone has no way to do.
 *
 * Unlimited on Teams. A free church gets a monthly allowance of sessions,
 * counted and enforced by the server: a schedule spends one on each day a slide
 * goes live while somebody is watching. `canUseLivestreamLink` is false only once the
 * allowance is known to be spent, and callers show the upgrade prompt then.
 */
export const useLivestreamLink = () => {
  const { hasAccessToFeature } = useSubscription()
  const {
    usage,
    isMetered,
    refresh,
    livestreamSessionsLeft,
    livestreamSessionsLimit,
  } = useUsageQuotas()
  if (isMetered.value && !usage.value) refresh()

  const hasTeamsAccess = computed(() => hasAccessToFeature("livestream-url"))

  /** e.g. "7 of 10 free sessions left this month". Null on Teams or while unknown. */
  const livestreamSessionsLabel = computed(() => {
    if (hasTeamsAccess.value || livestreamSessionsLeft.value === null) return null
    return `${livestreamSessionsLeft.value} of ${livestreamSessionsLimit.value} free sessions left this month`
  })

  const link = useScheduleViewerLink({
    route: "livestream",
    shareTitle: "Watch the service live",
    copiedTitle: "Livestream URL copied to clipboard",
    copiedDescription: computed(() =>
      livestreamSessionsLabel.value
        ? `Only counts once a slide goes live. ${livestreamSessionsLabel.value}.`
        : undefined
    ),
    // An unknown count is let through: the server has the final say.
    canUse: computed(
      () => hasTeamsAccess.value || livestreamSessionsLeft.value !== 0
    ),
  })

  return {
    canUseLivestreamLink: link.canUse,
    livestreamSessionsLabel,
    isClipboardCopying: link.isClipboardCopying,
    livestreamURL: link.url,
    copyLivestreamURL: link.copy,
  }
}

/**
 * The stage display link for the active schedule (`/stagestream/:code`)
 * — for a band member's phone, a tablet on a music stand, or a TV away from
 * the operator's computer.
 *
 * Teams-gated through `hasAccessToFeature`, which also honours the app-wide
 * paywall switch; the server refuses the viewer on a free church regardless.
 */
export const useStageStreamLink = () => {
  const { hasAccessToFeature } = useSubscription()
  const link = useScheduleViewerLink({
    route: "stagestream",
    shareTitle: "Stage display",
    copiedTitle: "Stage display link copied to clipboard",
    canUse: computed(() => hasAccessToFeature("stagestream-url")),
  })

  return {
    canUseStageStreamLink: link.canUse,
    isStageLinkCopying: link.isClipboardCopying,
    stageStreamURL: link.url,
    copyStageStreamURL: link.copy,
  }
}
