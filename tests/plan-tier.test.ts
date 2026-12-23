import { beforeEach, describe, expect, it, vi } from "vitest"
import { computed, reactive, ref } from "vue"
import { PLAN_LIMITS, isAtLeast, paidTierOf, planTierOf } from "~/utils/planTier"

const auth = reactive<any>({ user: null, church: null, planVerifiedAt: null })
vi.mock("~/store/auth", () => ({ useAuthStore: () => auth }))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ pairForSlide: () => null }) }))
const paywall = ref(true)
const streamingPlusOnly = ref(true)
vi.mock("~/composables/useAppInfo", () => ({
  useAppInfo: () => ({
    isPaywallEnabled: paywall,
    isStreamingPlusOnly: streamingPlusOnly,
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
    streamingPlusOnly.value = true
    emit.mockClear()
    capture.mockClear()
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
