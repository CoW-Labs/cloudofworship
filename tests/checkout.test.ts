import { beforeEach, describe, expect, it, vi } from "vitest"
import { reactive, readonly, ref } from "vue"
import { describeQuote, paystackAccessCode, type CheckoutQuote } from "~/utils/billing"

const auth = reactive<any>({
  user: { _id: "u1", email: "a@b.co" },
  church: null,
  setChurch: (church: any) => (auth.church = church),
  clearSubscriptionDetails: vi.fn(),
})
vi.mock("~/store/auth", () => ({ useAuthStore: () => auth }))
vi.mock("dodopayments-checkout", () => ({ DodoPayments: {} }))
const resumeTransaction = vi.fn()
const newTransaction = vi.fn()
vi.mock("@paystack/inline-js", () => ({
  default: class {
    resumeTransaction = resumeTransaction
    newTransaction = newTransaction
  },
}))

const quote = (extra: Partial<CheckoutQuote> = {}): CheckoutQuote => ({
  kind: "new",
  direction: null,
  planAlias: "teams_plus_monthly",
  tier: "teams_plus",
  interval: "monthly",
  currency: "NGN",
  amountToday: 14499.99,
  renewalAmount: 14499.99,
  legacyPrice: false,
  offer: null,
  creditDays: 0,
  periodEnd: "2027-01-20T00:00:00Z",
  ...extra,
})

const plan = (tier: "teams" | "teams_plus", amount: number) => ({
  id: tier, alias: `${tier}_monthly`, tier, amount, currency: "NGN", interval: "monthly", discount: null,
})
const plans = ref([plan("teams", 8499.99), plan("teams_plus", 14499.99)])

const api = vi.fn()
const capture = vi.fn()
const globals: Record<string, unknown> = {
  ref, readonly,
  useRuntimeConfig: () => ({ public: { NODE_ENV: "test" } }),
  useAPIFetch: api,
  usePosthogCapture: capture,
  useToast: () => ({ add: vi.fn() }),
  useSendEvent: () => ({ trackPaymentInitiated: vi.fn(), trackPaymentCancelled: vi.fn() }),
  useGoogleAdsConversion: () => ({ trackPurchaseConversion: vi.fn() }),
}
for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
vi.stubGlobal("useSubscriptionPlans", () => ({
  plans,
  loading: ref(false),
  fetchPlans: vi.fn(),
  getPlanByIntervalAndCurrency: (interval: string, currency: string, tier = "teams") =>
    plans.value.find((p) => p.interval === interval && p.currency === currency && p.tier === tier),
}))

const { usePayment } = await import("~/composables/usePayment")
const ok = (data: unknown) => ({ data: ref({ data }), error: ref(null) })
const events = (name: string) => capture.mock.calls.filter(([event]) => event === name).map(([, props]) => props)

describe("paying in naira", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.church = { _id: "c1", subscriptionPlan: "teams" }
  })

  const open = (q: CheckoutQuote) =>
    api.mockResolvedValueOnce(
      ok({ checkoutUrl: "https://checkout.paystack.com/abc123", checkoutReference: "ref1", quote: q })
    )

  it("resumes the transaction the API opened, and never sets a price itself", async () => {
    open(quote({ kind: "change", direction: "upgraded", creditDays: 12 }))
    await usePayment().initiatePayment({ plan: "monthly", tier: "teams_plus", currency: "NGN" })

    expect(api).toHaveBeenCalledWith("/billing/initialize", expect.objectContaining({
      body: { planAlias: "teams_plus_monthly", provider: "paystack" },
    }))
    expect(resumeTransaction).toHaveBeenCalledWith("abc123", expect.any(Object))
    expect(newTransaction).not.toHaveBeenCalled()
    expect(events("PLAN_CHANGE_ATTEMPTED")).toEqual([
      expect.objectContaining({ from: "teams", to: "teams_plus", direction: "upgraded", creditDays: 12 }),
    ])
  })

  it("puts the church on the tier it bought once the API confirms", async () => {
    open(quote({ kind: "change", direction: "upgraded" }))
    const payment = usePayment()
    await payment.initiatePayment({ plan: "monthly", tier: "teams_plus", currency: "NGN" })
    api.mockResolvedValueOnce(ok({ status: "active" }))
    resumeTransaction.mock.calls[0]![1].onSuccess({ reference: "ref1" })
    await vi.waitFor(() => expect(auth.church.planTier).toBe("teams_plus"))

    expect(auth.church.subscriptionPlan).toBe("teams")
    expect(payment.successPlanName.value).toBe("Teams Plus")
    expect(events("PLAN_CHANGED")).toHaveLength(1)
  })

  it("takes a church down to Teams, not leaving it on Plus", async () => {
    auth.church = { _id: "c1", subscriptionPlan: "teams", planTier: "teams_plus" }
    open(quote({ kind: "change", tier: "teams", direction: "downgraded" }))
    await usePayment().initiatePayment({ plan: "monthly", tier: "teams", currency: "NGN" })
    api.mockResolvedValueOnce(ok({ status: "active" }))
    resumeTransaction.mock.calls[0]![1].onSuccess({ reference: "ref1" })
    await vi.waitFor(() => expect(auth.church.planTier).toBe("teams"))
  })

  it("reports a refused change with the API's code, and opens nothing", async () => {
    api.mockResolvedValueOnce({
      data: ref(null),
      error: ref({ statusCode: 409, data: { code: "PAYMENT_IN_PROGRESS", message: "Give it a minute." } }),
    })
    const onError = vi.fn()
    await usePayment().initiatePayment({ plan: "monthly", tier: "teams_plus", currency: "NGN", onError })
    expect(onError).toHaveBeenCalledWith("Give it a minute.")
    expect(resumeTransaction).not.toHaveBeenCalled()
    expect(events("PLAN_CHANGE_FAILED")).toEqual([expect.objectContaining({ error: "PAYMENT_IN_PROGRESS" })])
  })

  it("refuses to open an address that isn't Paystack's", async () => {
    api.mockResolvedValueOnce(ok({ checkoutUrl: "https://evil.example/abc", checkoutReference: "r", quote: quote() }))
    await usePayment().initiatePayment({ plan: "monthly", currency: "NGN" })
    expect(resumeTransaction).not.toHaveBeenCalled()
  })
})

describe("the price shown before paying", () => {
  it("says nothing extra for an ordinary first purchase", () => {
    expect(describeQuote(quote())).toBeNull()
  })

  it("shows the offer, the full price and when it starts", () => {
    const text = describeQuote(quote({
      currency: "USD", amountToday: 9.99, renewalAmount: 19.99,
      offer: { percentOff: 50, fullAmount: 19.99, fullPriceFrom: "2027-01-15T12:00:00Z" },
    }))
    expect(text?.price).toBe("$9.99 today, then $19.99 a month from Jan 15, 2027.")
    expect(text?.credit).toBeNull()
  })

  it("shows credited days on a change", () => {
    const text = describeQuote(quote({ kind: "change", direction: "interval", interval: "yearly", creditDays: 1, periodEnd: "2028-01-16T12:00:00Z" }))
    expect(text?.price).toContain("a year from Jan 16, 2028")
    expect(text?.credit).toContain("1 extra day for")
  })
})

it("reads an access code only from a Paystack checkout", () => {
  expect(paystackAccessCode("https://checkout.paystack.com/0peioxfhpn")).toBe("0peioxfhpn")
  expect(paystackAccessCode("https://checkout.paystack.com/")).toBeNull()
  expect(paystackAccessCode("https://checkout.paystack.com.evil.example/x")).toBeNull()
  expect(paystackAccessCode("nonsense")).toBeNull()
})
