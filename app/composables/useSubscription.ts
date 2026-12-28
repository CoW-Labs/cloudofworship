import { useAuthStore } from '~/store/auth'
import { useAppStore } from '~/store/app'
import { useFeatureFlags } from '~/composables/useFeatureFlags'
import { useAppInfo } from '~/composables/useAppInfo'
import type { Slide } from '~/types'
import { appWideActions, quickActionsArr, slideTypes } from '~/utils/constants'
import { PLAN_LIMITS, isAtLeast, planTierOf, type PlanTier } from '~/utils/planTier'

export type SubscriptionPlan = 'free' | 'teams'

/**
 * How long a cached plan stays trusted without the API confirming it.
 *
 * The plan is read from persisted state on every gate check, and this app is
 * offline-first by design: it is run on church wifi, on a Sunday morning, and
 * "100% offline functionality" is something we sell. So the gate must not need
 * a live request, and a paying church must never be locked out of what it paid
 * for because the router dropped mid-service.
 *
 * Two weeks is deliberately generous. Wrongly walling a paying church out of
 * its own service is a far worse failure than a lapsed church keeping Teams
 * for one more Sunday, and a real downgrade still lands the moment the app is
 * next opened online. Anything that actually costs us money (storage, Deepgram
 * minutes, PPT conversion) is enforced by the API on every request regardless
 * of what this cache says.
 */
export const PLAN_GRACE_PERIOD_MS = 14 * 24 * 60 * 60 * 1000

/**
 * Tiers authored on the quick actions themselves, in `quickActionsArr`.
 *
 * Every QuickAction carries a `tier`, and until now nothing read it: gating ran
 * entirely off ACTION_TIER_MAP below, so an action authored `tier: "teams"` and
 * forgotten in the map shipped free, silently. (CLAUDE.md even documented the
 * field as driving the logic, which it did not.) Folding it in makes the field
 * real and makes the safe thing the default — a new paid action is gated by its
 * own definition, with no second place to remember.
 *
 * ACTION_TIER_MAP still wins on conflict, and still carries the entries that
 * have no quick action of their own (slide overlays, alert removal, the
 * settings sub-features). At the time of writing the two agree everywhere, so
 * this changes no behaviour today.
 */
const AUTHORED_TIER_MAP: Record<string, PlanTier> = Object.fromEntries(
  quickActionsArr
    .filter((action) => action?.action && action.tier)
    .map((action) => [action.action, action.tier as PlanTier])
)

/** Going live on YouTube (or any RTMP server) from the desktop app. */
export const DIRECT_STREAMING = 'direct-streaming'

/**
 * Map action names/types to subscription tiers based on CSV features
 */
const ACTION_TIER_MAP: Record<string, PlanTier> = {
  // Teams Plus: sending the live output online from the app itself, to YouTube
  // or any other server. Streaming through OBS or vMix ('livestream-url') stays
  // on Teams, and so does recording to this computer.
  [DIRECT_STREAMING]: 'teams_plus',

  // Teams tier features
  'new-templates': 'teams',
  'new-alert': 'teams',
  // Overlays: a lower third, clock, countdown, logo, text or alert over the
  // live slide. Filling one in is the preview; showing or saving is the commit.
  'new-overlay': 'teams',
  'remove-alert': 'teams',
  'additional-countdown': 'teams',
  // Stage-only timers are part of the stage display.
  'new-stage-countdown': 'teams',
  'clear-stage-countdown': 'teams',
  'open-stage-display': 'teams',
  // Stage timer controls ride with the stage display itself.
  'start-stage-timer': 'teams',
  'stop-stage-timer': 'teams',
  'restart-stage-timer': 'teams',
  'new-time-slide': 'teams',
  'show-slide-overlay': 'teams',
  'remove-slide-overlay': 'teams',
  'new-youtube-video': 'teams',
  'new-vimeo-video': 'teams',
  'open-invite-modal': 'teams',
  'livestream-url': 'teams',
  // The stage display over the network (/stagestream/:code).
  'stagestream-url': 'teams',
  'new-transcribe': 'teams',
  // The online song/lyrics library search ("Search song lyrics" → SongsList).
  // Only the *search* is gated: 'new-song' below stays free so a church can
  // still play songs it saved itself (personal library, "Add Song").
  'new-song-search': 'teams',
  // A camera slide whose camera is on a teammate's computer, sent over WebRTC.
  // Peer to peer, so it costs nothing to enforce server side.
  'camera-share': 'teams',
  // Two slides on the live screen at once. Building a pair is the preview;
  // taking one live is the commit.
  [appWideActions.slidePair]: 'teams',
  // A phone driving another computer's live screen (Live tab on /mobile). The
  // rest of the mobile app is open to every plan; seeing the screens is the
  // preview, connecting to one is the commit.
  'mobile-remote-control': 'teams',

  // Free tier features
  'new-slide': 'free',
  'new-search-bible': 'free',
  'new-hymn': 'free',
  'new-hymn-search': 'free',
  'new-media': 'free',
  'new-bible': 'free',
  'new-song': 'free', // creating a song slide from an already-owned song
  'new-song-setlist': 'free',
  'add-song': 'free',
  'new-library': 'free',
  'open-settings': 'free',
  'new-schedule': 'free',
  'toggle-dark-mode': 'free',
  'open-shortcuts': 'free',
  // Niche in-app settings — free to use, no longer paywalled.
  'space-management': 'free',
  'animations-transitions': 'free',
  'overlays-themes': 'free',
}

/**
 * Teams features a free church may open and try before paying.
 *
 * These are the ones with a panel to fill in (a stage countdown, an alert, an
 * interlude, a template gallery) or a metered free allowance (song library,
 * transcription). The panel opens so the church can see what it would get,
 * and the upgrade modal waits for the step that delivers it: the Create, Add
 * or Send. That step calls `requireFeatureAccess`.
 *
 * One-click actions (remove alert, stage clock controls, time slide) have
 * nothing to preview and stay gated where they are clicked.
 */
export const PREVIEWABLE_ACTIONS: ReadonlySet<string> = new Set([
  'new-templates',
  'new-alert',
  'new-overlay',
  'new-stage-countdown',
  appWideActions.newInterlude,
  'new-youtube-video',
  'new-vimeo-video',
  appWideActions.newSongSearch,
  appWideActions.newTranscribe,
  appWideActions.slidePair,
  // The Cloud's Team section: sending an invite or copying the link commits.
  appWideActions.openInviteModal,
  'mobile-remote-control',
])

export default function useSubscription() {
  const authStore = useAuthStore()
  const { checkFlag } = useFeatureFlags()
  const { isPaywallEnabled, isStreamingPlusOnly, refreshAppInfoSoon } = useAppInfo()

  // If the 'transcripts-free' flag is on, treat new-transcribe as a free feature
  const effectiveTierMap = computed((): Record<string, PlanTier> => {
    const base = { ...AUTHORED_TIER_MAP, ...ACTION_TIER_MAP }

    // Going live from the app is Teams until an admin makes it Plus only.
    if (!isStreamingPlusOnly.value) base[DIRECT_STREAMING] = 'teams'

    if (checkFlag('transcripts-free')) {
      return { ...base, 'new-transcribe': 'free' }
    }
    return base
  })

  /**
   * True once the cached church actually belongs to the signed-in user, i.e.
   * the plan is knowable at all.
   *
   * Callers that do something irreversible on a Free reading — a hard redirect
   * to the upgrade wall, auto-opening the upgrade modal — must wait for this,
   * because `getCurrentPlan` fails safe to 'free' on a cold start and would
   * otherwise bounce a paying church out of its own app.
   */
  const isPlanKnown = computed(
    () => !!authStore.church && authStore.church._id === authStore.user?.churchId
  )

  /**
   * True when the cached plan has gone too long without the API confirming it.
   * Also true for a church cached by a build that predates `planVerifiedAt`,
   * since an unknown age is not a verified one.
   */
  const isPlanCacheStale = computed(() => {
    if (!isPlanKnown.value) return false

    const verifiedAt = authStore.planVerifiedAt
    if (!verifiedAt) return true

    return Date.now() - verifiedAt > PLAN_GRACE_PERIOD_MS
  })

  /**
   * Get the current subscription plan.
   *
   * church.subscriptionPlan is the ONLY authoritative source of the *current*
   * plan. user.subscription.plan is stale and must NOT be used as a fallback —
   * trusting it would grant Teams features / cloud upload to users who are no
   * longer on Teams. When church is not loaded we cannot know the plan, so we
   * fail safe to 'free'.
   *
   * Beyond the grace period the cache can only ever *downgrade*: an unconfirmed
   * 'teams' decays to 'free', while a stale 'free' stays 'free'. Staleness is
   * doubt about the plan, and doubt must never be resolved in favour of handing
   * out the paid tier.
   */
  const getCurrentPlan = (): SubscriptionPlan => {
    if (!isPlanKnown.value) return 'free'

    // Anything that is not exactly 'teams' is free. The cached church can come
    // from a payload that omits subscriptionPlan altogether — the join screen
    // stores the public shape of the church it was invited to — and an unknown
    // value must never read as paid. It must not read as *neither* either:
    // returning it verbatim would leave isTeamsPlan and isFreePlan both false,
    // which quietly switches off every free-tier cap (`isFreePlan && count >= 5`).
    if (authStore.church!.subscriptionPlan !== 'teams') return 'free'

    // A Teams plan we have not been able to confirm lately decays to free.
    if (isPlanCacheStale.value) return 'free'

    return 'teams'
  }

  /**
   * Check if current plan is Teams
   */
  const isTeamsPlan = computed(() => {
    const plan = getCurrentPlan()
    return plan === 'teams'
  })

  /**
   * Check if current plan is Free
   */
  const isFreePlan = computed(() => {
    return getCurrentPlan() === 'free'
  })

  /**
   * The church's tier: free, Teams or Teams Plus. Same rules as
   * getCurrentPlan, so an unknown or stale plan is free here too. A church
   * cached before tiers existed reads as Teams until it is fetched again.
   */
  const currentTier = computed((): PlanTier =>
    getCurrentPlan() === 'free' ? 'free' : planTierOf(authStore.church)
  )

  /** True when the church is on `required` or a higher plan. */
  const hasPlanAtLeast = (required: PlanTier): boolean =>
    isAtLeast(currentTier.value, required)

  /** The plan a feature needs. Unlisted features are free. */
  const requiredTierFor = (actionName: string): PlanTier =>
    effectiveTierMap.value[actionName] ?? 'free'

  /**
   * Check if a feature/action needs a paid plan
   */
  const requiresTeams = (actionName: string): boolean => {
    return requiredTierFor(actionName) !== 'free'
  }

  /**
   * Check if user has access to a specific feature/action.
   *
   * The app-wide kill switch is applied HERE rather than at each call site.
   * It used to be every caller's job to write
   * `!hasAccessToFeature(x) && isPremiumFeatureEnabled.value`, which meant one
   * forgotten clause silently shipped a paid feature for free, and every one of
   * those clauses read a PostHog flag that returns false when it cannot reach
   * PostHog — so the whole paywall came off offline or behind a filter. One
   * gate, failing closed, is the point.
   */
  const hasAccessToFeature = (actionName: string): boolean => {
    // Gating turned off app-wide from the admin dashboard.
    if (!isPaywallEnabled.value) return true

    return hasPlanAtLeast(requiredTierFor(actionName))
  }

  /**
   * Whether a feature's panel may open. True with access, and for a free church
   * on a previewable feature (see PREVIEWABLE_ACTIONS). Otherwise shows the
   * upgrade modal and returns false. For entry points: cards, chips, Enter.
   */
  const openFeatureOrUpgrade = (actionName: string): boolean => {
    if (hasAccessToFeature(actionName)) return true

    if (PREVIEWABLE_ACTIONS.has(actionName)) {
      usePosthogCapture('TEAMS_FEATURE_PREVIEWED', {
        feature: actionName,
        requiredTier: requiredTierFor(actionName),
      })
      return true
    }

    showUpgradeFor(actionName, 'open')
    return false
  }

  /**
   * Gate for the step that delivers a Teams feature: the Create, Add or Send
   * inside a previewable panel. Shows the upgrade modal and returns false when
   * the church has no access.
   */
  const requireFeatureAccess = (actionName: string): boolean => {
    if (hasAccessToFeature(actionName)) return true
    showUpgradeFor(actionName, 'commit')
    return false
  }

  /**
   * The gate for starting a stream from the app. Which tier it needs is an
   * admin switch, and an operator window can stay open for hours, so the
   * config is re-read first.
   */
  const requireStreamingAccess = async (): Promise<boolean> => {
    await refreshAppInfoSoon()
    return requireFeatureAccess(DIRECT_STREAMING)
  }

  // The first standalone countdown in each schedule is free. Read the current
  // slides so deletion, offline edits and switching schedules update the slot.
  const freeCountdownFor = (scheduleId: string) => {
    const store = useAppStore()
    return store.slidesBySchedule[scheduleId]?.find(slide =>
      slide.type === slideTypes.countdown &&
      slide.slideMode !== 'overlay' &&
      !store.pairForSlide(slide.id)
    )
  }

  const requireCountdownSlot = (scheduleId: string): boolean =>
    !freeCountdownFor(scheduleId) || requireFeatureAccess('additional-countdown')

  /**
   * The Teams action a slide was made with, or null for a slide that is free
   * to project. A slide made while on Teams stays in the schedule after the
   * plan lapses, so the gate has to look at the slide, not only at the button
   * that created it.
   */
  const teamsActionForSlide = (slide: Slide | null | undefined): string | null => {
    if (!slide) return null
    // A paired slide goes live as a pair, so a lapsed plan cannot project it
    // even when the slide on its own would be free. Membership is read from
    // the pairs, which `slide.pairId` can lag.
    if (useAppStore().pairForSlide(slide.id)) return appWideActions.slidePair
    switch (slide.type) {
      case slideTypes.countdown: {
        if (slide.slideMode === 'overlay') return appWideActions.showSlideOverlay
        const first = freeCountdownFor(slide.scheduleId)
        return !first || first.id === slide.id ? null : 'additional-countdown'
      }
      case slideTypes.time:
        return appWideActions.newTimeSlide
      case slideTypes.interlude:
        return appWideActions.newInterlude
      case slideTypes.media: {
        const videoType = (slide.data as any)?.type
        if (videoType === 'youtube') return appWideActions.newYouTubeVideo
        if (videoType === 'vimeo') return appWideActions.newVimeoVideo
        return null
      }
      default:
        return null
    }
  }

  /**
   * Gate for taking an existing slide live. Shows the upgrade modal and returns
   * false when the slide needs Teams and the church no longer has it.
   */
  const requireSlideAccess = (slide: Slide | null | undefined): boolean => {
    const action = teamsActionForSlide(slide)
    if (!action) return true
    return requireFeatureAccess(action)
  }

  /** Same check as requireSlideAccess, without the upgrade modal. */
  const hasAccessToSlide = (slide: Slide | null | undefined): boolean => {
    const action = teamsActionForSlide(slide)
    return !action || hasAccessToFeature(action)
  }

  const showUpgradeFor = (actionName: string, stage: 'open' | 'commit') => {
    const requiredTier = requiredTierFor(actionName)
    useGlobalEmit(appWideActions.showUpgradeModal, { feature: actionName, tier: requiredTier })
    usePosthogCapture('TEAMS_FEATURE_BLOCKED', { feature: actionName, stage, requiredTier })
  }

  /**
   * True when the church used to be on Teams but is not any more — the
   * subscription lapsed, was canceled, or they paid for Teams at some point
   * and have since dropped back to Free.
   *
   * hadTeamsBefore comes from GET /church/:churchId and is true only for real
   * (non-trial) Teams subscriptions, so a church that only ever ran a trial
   * does not count as lapsed.
   */
  const hasLapsedTeamsSubscription = computed(() => {
    // Currently on Teams — nothing to restore.
    if (isTeamsPlan.value) return false

    // A cached Teams plan that merely went stale is not a lapse. getCurrentPlan
    // decays it to 'free' so gates fail closed, but that is us being unable to
    // confirm the plan, not the subscription ending — and telling a paying
    // church it lapsed because the building was offline for a fortnight is a
    // worse error than showing no banner at all.
    if (isPlanCacheStale.value && authStore.church?.subscriptionPlan === 'teams') {
      return false
    }

    return authStore.church?.hadTeamsBefore === true
  })

  /**
   * The church's cloud storage. With the paywall off the API gives everyone
   * the Teams Plus limits, so the meter does too.
   */
  const storageLimit = computed(
    () => PLAN_LIMITS[isPaywallEnabled.value ? currentTier.value : 'teams_plus']
  )

  /** Storage limit in megabytes. */
  const getStorageLimit = (): number => storageLimit.value.storageMb

  return {
    getCurrentPlan,
    currentTier,
    hasPlanAtLeast,
    isTeamsPlan,
    isFreePlan,
    isPlanKnown,
    isPlanCacheStale,
    isPaywallEnabled,
    isStreamingPlusOnly,
    requiresTeams,
    hasAccessToFeature,
    openFeatureOrUpgrade,
    requireFeatureAccess,
    requireStreamingAccess,
    freeCountdownFor,
    requireCountdownSlot,
    requireSlideAccess,
    hasAccessToSlide,
    getStorageLimit,
    storageLimit,
    hasLapsedTeamsSubscription,
  }
}
