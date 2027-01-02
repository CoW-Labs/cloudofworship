import { beforeEach, describe, expect, it, vi } from "vitest"
import { computed, reactive, ref } from "vue"
import { PLAN_LIMITS, isAtLeast, paidTierOf, planTierOf } from "~/utils/planTier"
import type { Slide } from "~/types"

const auth = reactive<any>({ user: null, church: null, planVerifiedAt: null })
vi.mock("~/store/auth", () => ({ useAuthStore: () => auth }))
const slidesBySchedule: Record<string, Slide[]> = {}
const pairForSlide = vi.fn()
vi.mock("~/store/app", () => ({ useAppStore: () => ({ slidesBySchedule, pairForSlide }) }))
const paywall = ref(true)
const streamingPlusOnly = ref(true)
const streamingFree = ref(false)
vi.mock("~/composables/useAppInfo", () => ({
  useAppInfo: () => ({
    isPaywallEnabled: paywall,
    isStreamingPlusOnly: streamingPlusOnly,
    directStreamingTier: computed(() => streamingFree.value ? 'free' : streamingPlusOnly.value ? 'teams_plus' : 'teams'),
    refreshAppInfoSoon: vi.fn(),
  }),
}))
vi.mock("~/composables/useFeatureFlags", () => ({ useFeatureFlags: () => ({ checkFlag: () => false }) }))

const emit = vi.fn()
const capture = vi.fn()
vi.stubGlobal("computed", computed)
vi.stubGlobal("useGlobalEmit", emit)
vi.stubGlobal("usePosthogCapture", capture)

const { default: useSubscription, DIRECT_STREAMING, PLAN_GRACE_PERIOD_MS } = await import(
  "~/composables/useSubscription"
)

const onPlan = (church: object, verifiedAt = Date.now()) => {
  auth.user = { churchId: "c1" }
  auth.church = { _id: "c1", ...church }
  auth.planVerifiedAt = verifiedAt
}

describe("plan tiers", () => {
  it("reads a church with no tier as Teams, never Plus or Free", () => {
    expect(planTierOf({ subscriptionPlan: "teams" })).toBe("teams")
    expect(planTierOf({ subscriptionPlan: "teams", planTier: null })).toBe("teams")
    expect(planTierOf({ subscriptionPlan: "teams", planTier: "teams_plus" })).toBe("teams_plus")
  })

  it("ignores a leftover tier on a free church", () => {
    expect(planTierOf({ subscriptionPlan: "free", planTier: "teams_plus" })).toBe("free")
    expect(planTierOf(null)).toBe("free")
  })

  it("ranks the plans", () => {
    expect(isAtLeast("teams_plus", "teams")).toBe(true)
    expect(isAtLeast("teams", "teams_plus")).toBe(false)
    expect(paidTierOf("something new")).toBe("teams")
  })
})

describe("feature gates by tier", () => {
  beforeEach(() => {
    paywall.value = true
    streamingFree.value = false
    streamingPlusOnly.value = true
    emit.mockClear()
    capture.mockClear()
    pairForSlide.mockReset()
    for (const id of Object.keys(slidesBySchedule)) delete slidesBySchedule[id]
  })

  it("allows one standalone countdown per schedule and frees the slot on deletion", () => {
    onPlan({ subscriptionPlan: "free" })
    const sub = useSubscription()
    const first = { id: "a", scheduleId: "one", type: "countdown" } as Slide
    const extra = { ...first, id: "b" }
    const other = { ...first, id: "c", scheduleId: "two" }
    expect(sub.requireFeatureAccess("new-countdown")).toBe(true)
    expect(sub.requireCountdownSlot("one")).toBe(true)
    slidesBySchedule.one = [first, extra]
    slidesBySchedule.two = [other]
    expect(sub.requireSlideAccess(first)).toBe(true)
    expect(sub.requireSlideAccess(other)).toBe(true)
    expect(sub.requireCountdownSlot("one")).toBe(false)
    expect(sub.requireSlideAccess(extra)).toBe(false)
    expect(emit).toHaveBeenCalledWith("show-upgrade-modal", { feature: "additional-countdown", tier: "teams" })
    slidesBySchedule.one = [extra]
    expect(sub.hasAccessToSlide(extra)).toBe(true)
    slidesBySchedule.one = []
    expect(sub.requireCountdownSlot("one")).toBe(true)
  })

  it("keeps stage, overlay and paired timers gated without using the free slot", () => {
    onPlan({ subscriptionPlan: "free" })
    const sub = useSubscription()
    const timer = { id: "a", scheduleId: "one", type: "countdown" } as Slide
    const overlay = { ...timer, id: "overlay", slideMode: "overlay" as const }
    const paired = { ...timer, id: "paired" }
    pairForSlide.mockImplementation(id => id === paired.id ? {} : undefined)
    slidesBySchedule.one = [overlay, paired, timer]
    expect(sub.hasAccessToFeature("new-stage-countdown")).toBe(false)
    expect(sub.hasAccessToSlide(overlay)).toBe(false)
    expect(sub.hasAccessToSlide(paired)).toBe(false)
    expect(sub.hasAccessToSlide(timer)).toBe(true)
    onPlan({ subscriptionPlan: "teams" })
    expect(sub.requireCountdownSlot("one")).toBe(true)
    expect(sub.hasAccessToSlide(overlay)).toBe(true)
  })

  it("keeps every Teams feature on Plus, and adds streaming", () => {
    onPlan({ subscriptionPlan: "teams", planTier: "teams_plus" })
    const sub = useSubscription()
    expect(sub.isTeamsPlan.value).toBe(true)
    expect(sub.hasAccessToFeature("new-alert")).toBe(true)
    expect(sub.hasAccessToFeature("livestream-url")).toBe(true)
    expect(sub.hasAccessToFeature(DIRECT_STREAMING)).toBe(true)
    expect(sub.getStorageLimit()).toBe(20_000)
  })

  it("stops Teams at streaming from the app and opens the modal on Plus", () => {
    onPlan({ subscriptionPlan: "teams" })
    const sub = useSubscription()
    expect(sub.hasAccessToFeature("livestream-url")).toBe(true)
    expect(sub.requireFeatureAccess(DIRECT_STREAMING)).toBe(false)
    expect(emit).toHaveBeenCalledWith("show-upgrade-modal", { feature: DIRECT_STREAMING, tier: "teams_plus" })
    expect(capture).toHaveBeenCalledWith("TEAMS_FEATURE_BLOCKED", expect.objectContaining({ requiredTier: "teams_plus" }))
    expect(sub.getStorageLimit()).toBe(10_000)
  })

  it("lets Teams stream from the app until an admin makes it Plus only", () => {
    streamingPlusOnly.value = false
    onPlan({ subscriptionPlan: "teams" })
    const sub = useSubscription()
    expect(sub.hasAccessToFeature(DIRECT_STREAMING)).toBe(true)
    streamingPlusOnly.value = true
    expect(sub.hasAccessToFeature(DIRECT_STREAMING)).toBe(false)
  })

  it("allows Starter to stream only when the minimum tier is free", () => {
    onPlan({ subscriptionPlan: "free" })
    streamingPlusOnly.value = false
    const sub = useSubscription()
    expect(sub.hasAccessToFeature(DIRECT_STREAMING)).toBe(false)
    streamingFree.value = true
    expect(sub.hasAccessToFeature(DIRECT_STREAMING)).toBe(true)
  })

  it("opens a Teams feature on Teams for a free church", () => {
    onPlan({ subscriptionPlan: "free" })
    const sub = useSubscription()
    expect(sub.requireFeatureAccess("new-alert")).toBe(false)
    expect(emit).toHaveBeenCalledWith("show-upgrade-modal", { feature: "new-alert", tier: "teams" })
    expect(sub.hasAccessToFeature("new-hymn")).toBe(true)
    expect(sub.getStorageLimit()).toBe(500)
  })

  it("drops a Plus church to free after 14 days unconfirmed, as Teams does", () => {
    onPlan({ subscriptionPlan: "teams", planTier: "teams_plus" }, Date.now() - PLAN_GRACE_PERIOD_MS - 1000)
    expect(useSubscription().currentTier.value).toBe("free")
  })

  it("opens everything, at Plus limits, with the paywall off", () => {
    paywall.value = false
    onPlan({ subscriptionPlan: "free" })
    const sub = useSubscription()
    expect(sub.hasAccessToFeature(DIRECT_STREAMING)).toBe(true)
    expect(sub.getStorageLimit()).toBe(PLAN_LIMITS.teams_plus.storageMb)
  })
})
