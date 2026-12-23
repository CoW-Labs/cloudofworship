// Plan tiers, shared by the feature gates, checkout and settings.
//
// A Teams Plus church keeps `subscriptionPlan: "teams"` and gains
// `planTier: "teams_plus"`, so builds that predate Plus still read it as a
// paying Teams church. Anything that only needs "is this church paying?" keeps
// reading subscriptionPlan; only Plus features and limits read the tier.

export type PlanTier = "free" | "teams" | "teams_plus"
export type PaidTier = Exclude<PlanTier, "free">

const RANK: Record<PlanTier, number> = { free: 0, teams: 1, teams_plus: 2 }

export const PLAN_NAMES: Record<PlanTier, string> = {
  free: "Starter",
  teams: "Teams",
  teams_plus: "Teams Plus",
}

/** A paid tier from the API. Missing (an older API or cache) reads as Teams, never Plus. */
export const paidTierOf = (value: unknown): PaidTier =>
  value === "teams_plus" ? "teams_plus" : "teams"

/** The church's tier. Anything that isn't exactly a paid plan is free. */
export const planTierOf = (
  church:
    | { subscriptionPlan?: string | null; planTier?: string | null }
    | null
    | undefined
): PlanTier =>
  church?.subscriptionPlan === "teams" ? paidTierOf(church.planTier) : "free"

export const isAtLeast = (tier: PlanTier, required: PlanTier): boolean =>
  RANK[tier] >= RANK[required]

/**
 * What each plan includes, for display. The API enforces the real limits
 * (its TIER_LIMITS table); keep the two in step.
 */
export const PLAN_LIMITS: Record<
  PlanTier,
  { storageMb: number; storage: string; people: number }
> = {
  free: { storageMb: 500, storage: "500 MB", people: 1 },
  teams: { storageMb: 10_000, storage: "10 GB", people: 8 },
  teams_plus: { storageMb: 20_000, storage: "20 GB", people: 12 },
}

/** For a free church whose cloud storage is full. */
export const STORAGE_UPSELL = `Upgrade to Teams for ${PLAN_LIMITS.teams.storage} of synced cloud storage.`
