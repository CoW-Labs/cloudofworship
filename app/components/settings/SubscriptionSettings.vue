<template>
  <div class="settings-ctn h-[100%] overflow-y-auto p-1">
    <!-- Loading State -->
    <div v-if="loading" aria-busy="true" aria-label="Loading your plan">
      <CowSkeleton variant="block" :count="1" :height="132" />
      <CowSkeleton variant="block" :count="3" :height="56" />
    </div>

    <!-- Error State -->
    <div
      v-else-if="error"
      class="rounded-2xl bg-red-50 dark:bg-red-900/25 ring-1 ring-red-200 dark:ring-red-500/20 p-4 mb-4"
    >
      <p class="text-sm text-red-800 dark:text-red-200">
        {{ error }}
      </p>
      <CowButton
        variant="secondary"
        size="2xs"
        class="mt-3 !px-3.5 !py-1.5 text-xs"
        @click="fetchSubscriptionDetails()"
      >
        Retry
      </CowButton>
    </div>

    <!-- Subscription Content -->
    <div v-else class="flex flex-col gap-2">
      <!-- The plan, what it costs, and the one thing to do next -->
      <div
        class="current-plan-section rounded-2xl bg-white dark:bg-[#131a27] ring-1 ring-inset ring-gray-900/[0.07] dark:ring-slate-400/[0.07] p-4"
      >
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <h3 class="text-xl leading-7 font-bold text-gray-900 dark:text-white">
              {{ currentPlanLabel }}
            </h3>
            <p class="text-sm leading-5 text-gray-500 dark:text-[#9aa3b2]">
              {{ planStatus }}
            </p>
          </div>
          <div v-if="onPaidPlan && renewalAmount" class="shrink-0 text-right">
            <p
              class="text-xl leading-7 font-bold tabular-nums text-gray-900 dark:text-white"
            >
              {{
                formatCurrency(
                  renewalAmount,
                  subscriptionData?.activeSubscription?.currency ?? null
                )
              }}
            </p>
            <p class="text-sm leading-5 text-gray-500 dark:text-[#9aa3b2]">
              {{
                subscriptionData?.activeSubscription?.interval === "yearly"
                  ? "a year"
                  : "a month"
              }}
            </p>
          </div>
        </div>

        <div v-if="planActions.length" class="flex flex-wrap gap-2.5 mt-4">
          <CowButton
            v-for="(action, index) in planActions"
            :key="action.label"
            :variant="index === 0 && action.lead ? 'primary' : 'secondary'"
            size="2xs"
            class="!px-4 !py-2 text-xs"
            @click="action.run"
          >
            {{ action.label }}
          </CowButton>
        </div>

        <p
          v-if="planNote"
          class="mt-4 text-xs leading-relaxed text-gray-500 dark:text-[#9aa3b2]"
        >
          {{ planNote }}
        </p>
      </div>

      <section
        v-if="showPlusBenefits"
        class="rounded-2xl bg-primary-50 dark:bg-primary-500/10 p-4"
      >
        <h3 class="font-bold text-gray-900 dark:text-white">
          {{ onPlus ? "Your Teams Plus benefits" : "What you get with Teams Plus" }}
        </h3>
        <ul class="mt-3 space-y-3">
          <li
            v-for="benefit in plusBenefits"
            :key="benefit.title"
            class="flex items-start gap-2.5 text-sm leading-5"
          >
            <Icon
              :name="benefit.icon"
              class="mt-0.5 h-5 w-5 shrink-0 text-primary-600 dark:text-primary-300"
            />
            <div>
              <p class="font-semibold text-gray-900 dark:text-white">{{ benefit.title }}</p>
              <p class="text-gray-600 dark:text-gray-300">{{ benefit.detail }}</p>
            </div>
          </li>
        </ul>
      </section>

      <!-- Payment Failed Banner -->
      <div
        v-if="isPastDue"
        class="payment-failed-banner rounded-2xl bg-red-50 dark:bg-red-900/25 p-4"
        role="alert"
      >
        <div class="flex items-start gap-3">
          <Icon
            name="i-bx-error"
            class="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 shrink-0"
          />
          <div>
            <h4 class="font-semibold text-sm text-red-800 dark:text-red-200">
              Your payment didn't go through
            </h4>
            <p
              v-if="pastDueKeepsTeams"
              class="text-sm text-red-700 dark:text-red-300 mt-1"
            >
              {{ planName }} stays on until
              {{ formatDate(subscriptionData?.activeSubscription?.pastDue?.accessEndsAt ?? null) }}.
              Retry or update your card before then to keep it.
            </p>
            <p v-else class="text-sm text-red-700 dark:text-red-300 mt-1">
              Your {{ planName }} features are paused. They come back as soon as a
              payment succeeds<template
                v-if="subscriptionData?.activeSubscription?.pastDue?.retryEndsAt"
                >, if you fix it by
                {{ formatDate(subscriptionData.activeSubscription.pastDue.retryEndsAt) }}</template
              >.
            </p>
            <template
              v-if="subscriptionData?.activeSubscription?.canUpdatePaymentMethod"
            >
              <div class="flex flex-wrap gap-2 mt-3">
                <CowButton
                  variant="danger"
                  size="2xs"
                  class="!px-3.5 !py-1.5 text-xs"
                  :loading="retryingPayment"
                  :disabled="openingPaymentMethod"
                  @click="retryPayment"
                >
                  Retry payment
                </CowButton>
                <CowButton
                  variant="secondary"
                  size="2xs"
                  class="!px-3.5 !py-1.5 text-xs"
                  :loading="openingPaymentMethod"
                  :disabled="retryingPayment"
                  @click="updatePaymentMethod"
                >
                  Update payment method
                </CowButton>
              </div>
              <!-- Paystack's card page only saves the card. Dodo's charges the
                   overdue amount itself, so it needs no follow-up. -->
              <p
                v-if="subscriptionData.activeSubscription.paystackSubscriptionCode"
                class="text-xs text-red-700/80 dark:text-red-300/80 mt-2"
              >
                Changed your card? Come back and tap Retry payment to charge it.
              </p>
            </template>
          </div>
        </div>
      </div>

      <SettingsRow
        v-if="canUpdateCard"
        label="Payment method"
        description="The card your plan renews on."
      >
        <CowButton
          variant="secondary"
          size="2xs"
          class="!px-4 !py-2 text-xs"
          :loading="openingPaymentMethod"
          @click="updatePaymentMethod"
        >
          Update card
        </CowButton>
      </SettingsRow>

      <SettingsRow
        v-if="canCancel"
        label="Cancel subscription"
        :description="cancelNote"
      >
        <button
          type="button"
          class="rounded-full px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
          @click="showCancelConfirm = true"
        >
          Cancel plan
        </button>
      </SettingsRow>

      <!-- Billing history: the last few, the rest on request -->
      <SettingsGroup
        v-if="transactions.length > 0"
        title="Billing history"
        class="mt-5"
      >
        <template v-if="transactions.length > HISTORY_PREVIEW" #actions>
          <button
            type="button"
            class="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline"
            :aria-expanded="showAllHistory"
            @click="showAllHistory = !showAllHistory"
          >
            {{ showAllHistory ? "Show less" : `Show all ${transactions.length}` }}
          </button>
        </template>
        <ul
          class="rounded-2xl bg-white dark:bg-[#131a27] ring-1 ring-inset ring-gray-900/[0.07] dark:ring-slate-400/[0.07] px-4 divide-y divide-gray-100 dark:divide-white/5"
        >
          <li
            v-for="transaction in shownTransactions"
            :key="transaction._id"
            class="flex items-center justify-between gap-4 py-3 text-sm"
          >
            <div class="min-w-0">
              <p class="font-medium text-gray-900 dark:text-white">
                {{ formatDate(transaction.occurredAt) }}
              </p>
              <p class="text-xs text-gray-500 dark:text-[#9aa3b2]">
                {{ formatTransactionKind(transaction.kind) }}
              </p>
            </div>
            <div class="shrink-0 text-right">
              <p
                class="font-medium tabular-nums"
                :class="
                  transaction.status === 'successful'
                    ? 'text-gray-900 dark:text-white'
                    : 'text-gray-500 dark:text-[#9aa3b2]'
                "
              >
                {{
                  transaction.amount
                    ? formatCurrency(
                        parseFloat(transaction.amount),
                        transaction.currency
                      )
                    : "-"
                }}
              </p>
              <p class="text-xs" :class="TRANSACTION_STATUS[transaction.status]?.color">
                {{ TRANSACTION_STATUS[transaction.status]?.label ?? transaction.status }}
              </p>
            </div>
          </li>
        </ul>
      </SettingsGroup>

      <p
        v-else-if="!transactionsLoading"
        class="py-8 text-center text-sm text-gray-500 dark:text-[#9aa3b2]"
      >
        No payments yet.
      </p>
    </div>

    <!-- Cancel Confirmation Modal -->
    <CowModal
      v-model="showCancelConfirm"
      :ui="{
        rounded: 'rounded-2xl',
        background: 'bg-transparent dark:bg-transparent',
        ring: '',
        shadow: 'shadow-none',
        width: 'w-[94vw] sm:max-w-md',
        overlay: { background: 'bg-gray-900/50 backdrop-blur-sm' },
      }"
    >
      <div
        class="rounded-2xl bg-white dark:bg-[#171d2b] border border-white/80 dark:border-[#202838] overflow-hidden p-6"
      >
        <h3 class="font-semibold text-lg mb-2 text-gray-900 dark:text-white">
          Cancel {{ planName }}?
        </h3>
        <p class="text-sm text-gray-600 dark:text-[#9aa3b2] mb-5">
          {{ cancelNote }}
          <template v-if="keepsLegacyPrice">
            You'll also lose your current price. Coming back later costs the
            new one.
          </template>
        </p>
        <div class="flex gap-3 justify-end">
          <CowButton
            variant="secondary"
            size="2xs"
            class="!px-4 !py-2 text-xs"
            @click="showCancelConfirm = false"
          >
            Keep plan
          </CowButton>
          <CowButton
            variant="danger"
            size="2xs"
            class="!px-4 !py-2 text-xs"
            :loading="canceling"
            @click="cancelSubscription"
          >
            Yes, cancel
          </CowButton>
        </div>
      </div>
    </CowModal>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "~/store/auth"
import type { BillingTransaction, SubscriptionDetails } from "~/types"
import { formatPrice } from "~/utils/billing"
import { PLAN_LIMITS, PLAN_NAMES, paidTierOf } from "~/utils/planTier"

const authStore = useAuthStore()
const toast = useToast()
const emitter = useNuxtApp().$emitter as any

// Only show loader if there's no cached data
const loading = ref(!authStore.subscriptionDetails)
const error = ref<string | null>(null)
const canceling = ref(false)
const showCancelConfirm = ref(false)

// Use cached data initially if available
const subscriptionData = ref<SubscriptionDetails | null>(
  authStore.subscriptionDetails
)

const transactions = ref<BillingTransaction[]>([])
const transactionsLoading = ref(true)

const isFreeTrial = computed(() => subscriptionData.value?.isFreeTrial ?? false)

// A past-due church can already be back on the free plan, so its subscription
// knows the tier better than the church does.
const planTier = computed(() =>
  paidTierOf(
    subscriptionData.value?.activeSubscription?.planTier ??
      subscriptionData.value?.planTier
  )
)
const planName = computed(() => PLAN_NAMES[planTier.value])

const planChanges = computed(
  () => subscriptionData.value?.activeSubscription?.planChanges ?? []
)
// Empty on an older API and for plans our team set up.
const canChangePlan = computed(
  () =>
    subscriptionData.value?.subscriptionPlan === "teams" &&
    planChanges.value.length > 0
)
const plusOnSale = computed(() =>
  planChanges.value.some((change) => change.tier === "teams_plus")
)

const { plans } = useSubscriptionPlans()
const { checkFlag } = useFeatureFlags()
const onPlus = computed(() => currentPlanLabel.value === PLAN_NAMES.teams_plus)
const showPlusBenefits = computed(() => {
  if (isPastDue.value) return false
  if (onPlus.value) return true
  if (onPaidPlan.value) return canChangePlan.value && plusOnSale.value
  return plans.value.some((plan) => plan.tier === "teams_plus")
})

const plusBenefits = computed(() => {
  const teams = PLAN_LIMITS.teams
  const plus = PLAN_LIMITS.teams_plus
  const benefits = [
    {
      icon: "i-bx-group",
      title: `Up to ${plus.people} stewards`,
      detail: `Give your worship leaders and media volunteers access to the same schedule. Teams includes ${teams.people} seats.`,
    },
    {
      icon: "i-bx-cloud",
      title: `${plus.storage} of cloud storage`,
      detail: `Keep more videos and backgrounds ready for Sunday. Teams includes ${teams.storage}.`,
    },
    {
      icon: "i-bx-microphone",
      title: "6 hours of transcription each week",
      detail: "Capture sermons and Bible studies as they happen, with twice the time you get on Teams.",
    },
  ]
  if (checkFlag("pillar")) {
    benefits.unshift({
      icon: "i-bx-image",
      title: "Turn sermon notes into slides",
      detail: "Send Pillar a photo or PDF of your pastor’s notes and get slides ready to review.",
    })
  }
  return benefits
})

const renewalAmount = computed(
  () =>
    subscriptionData.value?.activeSubscription?.renewalAmount ??
    subscriptionData.value?.activeSubscription?.amount ??
    0
)
const keepsLegacyPrice = computed(
  () =>
    subscriptionData.value?.legacyTeamsPrice === true &&
    planTier.value === "teams"
)

// Mobile money, bank transfers and admin-granted plans: no card on file, so
// the church pays again to keep Teams.
const renewsByHand = computed(() =>
  needsManualRenewal(subscriptionData.value?.activeSubscription)
)

/** Who gifted this plan. The church has no card or renewal to manage on it. */
const giftedBy = computed(() => {
  const active = subscriptionData.value?.activeSubscription
  return active?.provider === "gift" ? active.giftedBy || "a friend" : null
})
const GIFT_RENEW_DAYS = 30
const giftEndsSoon = computed(() => {
  const end = subscriptionData.value?.activeSubscription?.expiresAt
  return !!end && new Date(end).getTime() - Date.now() < GIFT_RENEW_DAYS * 86_400_000
})

// A failed renewal drops the church to the free plan but keeps the
// subscription linked, so this must not depend on subscriptionPlan.
const isPastDue = computed(
  () => subscriptionData.value?.activeSubscription?.status === "past-due"
)

// For the first few days after a failed payment the church keeps Teams.
const pastDueKeepsTeams = computed(
  () =>
    isPastDue.value &&
    subscriptionData.value?.subscriptionPlan === "teams" &&
    !!subscriptionData.value?.activeSubscription?.pastDue?.accessEndsAt
)

const onPaidPlan = computed(
  () => subscriptionData.value?.subscriptionPlan === "teams"
)

const currentPlanLabel = computed(() =>
  onPaidPlan.value || isFreeTrial.value ? planName.value : PLAN_NAMES.free
)

/** Where the plan stands, in one line. */
const planStatus = computed(() => {
  const active = subscriptionData.value?.activeSubscription
  const until = active?.expiresAt ? formatDate(active.expiresAt) : null
  if (isPastDue.value) return "Payment due"
  if (isFreeTrial.value) return until ? `Free trial until ${until}` : "Free trial"
  if (!onPaidPlan.value) return "The basics, for a single steward"
  if (!until) return "Active"
  if (giftedBy.value) return `Gifted by ${giftedBy.value}, until ${until}`
  if (active?.status === "canceled") return `Canceled. Yours until ${until}`
  return renewsByHand.value ? `Paid until ${until}` : `Renews on ${until}`
})

const isRunning = computed(() =>
  ["active", "trialing"].includes(
    subscriptionData.value?.activeSubscription?.status ?? ""
  )
)
const canCancel = computed(
  () => onPaidPlan.value && isRunning.value && !giftedBy.value
)
const canUpdateCard = computed(
  () =>
    canCancel.value &&
    !!subscriptionData.value?.activeSubscription?.canUpdatePaymentMethod
)

/** The buttons on the plan card. Only the first can lead, so nothing competes. */
const planActions = computed(() => {
  const actions: { label: string; run: () => void; lead: boolean }[] = []
  if (isFreeTrial.value) {
    actions.push({ label: `Keep ${planName.value}`, run: handleUpgrade, lead: true })
  } else if (canCancel.value && renewsByHand.value) {
    actions.push({ label: "Renew", run: renewPlan, lead: true })
  } else if (giftedBy.value && isRunning.value && giftEndsSoon.value) {
    actions.push({ label: `Keep ${planName.value}`, run: renewPlan, lead: true })
  } else if (!onPaidPlan.value && !isPastDue.value) {
    actions.push({
      label: showPlusBenefits.value ? "Compare plans" : "Upgrade to Teams",
      run: handleUpgrade,
      lead: true,
    })
  }
  if (canChangePlan.value) {
    const movesUp = planTier.value === "teams" && plusOnSale.value
    actions.push({
      label: movesUp ? "Move up to Teams Plus" : "Change plan",
      run: movesUp ? upgradeToPlus : changePlan,
      // A failed payment comes first.
      lead: movesUp && !isPastDue.value,
    })
  }
  return actions
})

const planNote = computed(() =>
  [
    giftedBy.value && isRunning.value
      ? "It's already paid for, so there's nothing to renew or cancel."
      : null,
    canCancel.value && renewsByHand.value && !isFreeTrial.value
      ? "This plan doesn't renew itself. Renew early and you keep the days you have left."
      : null,
    canCancel.value && keepsLegacyPrice.value
      ? "Your price stays the same while you're subscribed."
      : null,
  ]
    .filter(Boolean)
    .join(" ")
)

const cancelNote = computed(() => {
  const active = subscriptionData.value?.activeSubscription
  const until = active?.expiresAt
    ? formatDate(active.expiresAt)
    : "the end of this billing period"
  return active?.status === "trialing"
    ? `You keep ${planName.value} until ${until}, and you won't be charged.`
    : `You keep ${planName.value} until ${until}.`
})

const HISTORY_PREVIEW = 4
const showAllHistory = ref(false)
const shownTransactions = computed(() =>
  showAllHistory.value
    ? transactions.value
    : transactions.value.slice(0, HISTORY_PREVIEW)
)

const formatDate = (dateString: string | null) => {
  if (!dateString) return "-"
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

const formatCurrency = (amount: number, currency: string | null) =>
  formatPrice(amount, currency || "USD", { keepDecimals: true })

const TRANSACTION_STATUS: Record<
  BillingTransaction["status"],
  { label: string; color: string }
> = {
  successful: { label: "Paid", color: "text-gray-500 dark:text-[#9aa3b2]" },
  pending: { label: "Pending", color: "text-amber-700 dark:text-amber-400" },
  failed: { label: "Failed", color: "text-red-600 dark:text-red-400" },
  reversed: { label: "Reversed", color: "text-red-600 dark:text-red-400" },
}

const formatTransactionKind = (kind: BillingTransaction["kind"]) => {
  switch (kind) {
    case "initial_payment":
      return "First payment"
    case "renewal":
      return "Renewal"
    case "gift":
      return "Gift"
    default:
      return "Payment"
  }
}

const fetchSubscriptionDetails = async (showLoader = true) => {
  if (showLoader) {
    loading.value = true
  }
  error.value = null

  const { data, error: fetchError } = await useAPIFetch("/billing/details")

  if (fetchError.value) {
    error.value = "Failed to load subscription details. Please try again."
    loading.value = false
    return
  }

  const newData = normalizeSubscriptionDetails((data.value as any)?.data || null)
  subscriptionData.value = newData

  // Cache the data in auth store
  if (newData) {
    authStore.setSubscriptionDetails(newData)

    // The plan gates every Teams feature. A recovered payment (or a lapse)
    // must reach those gates now, not on the next church refresh.
    if (
      authStore.church &&
      newData.subscriptionPlan &&
      (authStore.church.subscriptionPlan !== newData.subscriptionPlan ||
        // An older API sends no tier, which is no reason to change it.
        (newData.planTier !== undefined &&
          (authStore.church.planTier ?? null) !== newData.planTier))
    ) {
      authStore.setChurch({
        ...authStore.church,
        subscriptionPlan: newData.subscriptionPlan,
        planTier:
          newData.planTier === undefined
            ? authStore.church.planTier
            : newData.planTier,
      })
    }
  }

  loading.value = false
}

const fetchTransactions = async () => {
  transactionsLoading.value = true

  const { data, error: fetchError } = await useAPIFetch(
    "/billing/transactions",
    { query: { limit: 100 } }
  )

  if (fetchError.value) {
    transactionsLoading.value = false
    return
  }

  transactions.value = (data.value as any)?.data?.transactions || []
  transactionsLoading.value = false
}

const cancelSubscription = async () => {
  canceling.value = true

  const { data, error: cancelError } = await useAPIFetch("/billing/cancel", {
    method: "POST",
  })

  if (cancelError.value) {
    toast.add({
      color: "red",
      title: "Failed to cancel subscription",
      icon: "i-bx-error",
    })
    canceling.value = false
    return
  }

  toast.add({
    color: "green",
    title: "Subscription canceled",
    description:
      "You will have access until the end of your current billing period.",
    icon: "i-bx-check-circle",
  })

  showCancelConfirm.value = false
  canceling.value = false

  // Refresh subscription data without showing loader
  await fetchSubscriptionDetails(false)
}

const upgradeToPlus = () => {
  emitter.emit("show-upgrade-modal", { change: true, tier: "teams_plus" })
}

const handleUpgrade = () => {
  emitter.emit("show-upgrade-modal")
}

/** Up, down, or between monthly and yearly. The modal shows the price first. */
const changePlan = () => {
  emitter.emit("show-upgrade-modal", { change: true })
}

const renewPlan = () => {
  emitter.emit("show-upgrade-modal", { renew: true })
}

// Checkout clears the cached details once a payment is confirmed; this page
// can be open behind it.
watch(
  () => authStore.subscriptionDetails,
  (details) => {
    if (details || !authStore.church) return
    fetchSubscriptionDetails(false)
    fetchTransactions()
  }
)

/**
 * Payment requests must never be sent offline: useAPIFetch queues offline
 * POSTs and replays them on reconnect, which here would charge a card long
 * after the customer gave up waiting.
 */
const ensureOnline = () => {
  if (navigator.onLine) return true
  toast.add({
    color: "red",
    title: "You're offline",
    description: "Reconnect to the internet to manage your payment.",
    icon: "i-bx-wifi-off",
  })
  return false
}

/**
 * Opens a provider page. On the web, `pendingTab` is a tab opened inside the
 * click: browsers block window.open once an await has run.
 */
const openProviderPage = async (url: string, pendingTab: Window | null) => {
  if (useTauri().isTauri) {
    await useOpenExternal(url)
  } else if (pendingTab) {
    pendingTab.opener = null
    pendingTab.location.href = url
  } else if (!window.open(url, "_blank", "noopener,noreferrer")) {
    window.location.href = url
  }
}

const RECOVERY_POLL_MS = 4000
const RECOVERY_POLL_ATTEMPTS = 8
let recoveryPoll: ReturnType<typeof setTimeout> | null = null

const stopRecoveryPoll = () => {
  if (recoveryPoll) clearTimeout(recoveryPoll)
  recoveryPoll = null
}

/**
 * A charge the provider is still processing restores access by webhook a few
 * seconds later, so keep re-reading the status until it clears or we give up.
 */
const pollForRecovery = (attempt = 1) => {
  stopRecoveryPoll()
  recoveryPoll = setTimeout(async () => {
    await fetchSubscriptionDetails(false)
    if (!isPastDue.value) {
      stopRecoveryPoll()
      fetchTransactions()
      toast.add({
        color: "green",
        title: "Payment successful",
        description: `Your ${planName.value} features are back.`,
        icon: "i-bx-check-circle",
      })
      return
    }
    if (attempt < RECOVERY_POLL_ATTEMPTS) {
      pollForRecovery(attempt + 1)
      return
    }
    fetchTransactions()
    toast.add({
      color: "amber",
      title: "Payment not confirmed yet",
      description:
        "If your card was declined, update your payment method and try again.",
      icon: "i-bx-info-circle",
    })
  }, RECOVERY_POLL_MS)
}

const openingPaymentMethod = ref(false)
// Set once the provider page is open, so returning to this window refreshes
// the status (a successful charge restores access via webhook).
const awaitingPaymentMethod = ref(false)

const updatePaymentMethod = async () => {
  if (!ensureOnline()) return
  openingPaymentMethod.value = true

  const pendingTab = useTauri().isTauri ? null : window.open("", "_blank")

  const { data, error: linkError } = await useAPIFetch("/billing/payment-method", {
    method: "POST",
  })
  openingPaymentMethod.value = false

  const url = (data.value as any)?.data?.url as string | undefined
  if (linkError.value || !url) {
    pendingTab?.close()
    toast.add({
      color: "red",
      title: "Couldn't open the payment page",
      description:
        (linkError.value as any)?.data?.message || "Please try again in a moment.",
      icon: "i-bx-error",
    })
    return
  }

  awaitingPaymentMethod.value = true
  await openProviderPage(url, pendingTab)
}

const refreshAfterPaymentMethod = () => {
  if (!awaitingPaymentMethod.value || document.visibilityState !== "visible") return
  awaitingPaymentMethod.value = false
  fetchTransactions()
  if (isPastDue.value) {
    // Dodo charges the overdue amount when the new card is saved; give its
    // webhook time to land.
    fetchSubscriptionDetails(false).then(() => {
      if (isPastDue.value) pollForRecovery()
    })
  } else {
    fetchSubscriptionDetails(false)
  }
}

const retryingPayment = ref(false)

const retryPayment = async () => {
  if (!ensureOnline()) return
  retryingPayment.value = true
  stopRecoveryPoll()

  const { data, error: retryError } = await useAPIFetch("/billing/retry-payment", {
    method: "POST",
  })
  retryingPayment.value = false

  const result = (data.value as any)?.data as
    | { status: "succeeded" | "pending" | "action_required" | "failed" | "nothing_due"; url?: string }
    | undefined

  // A decline comes back as a 402 with the bank's reason as the message.
  if (retryError.value || !result) {
    toast.add({
      color: "red",
      title: "Payment didn't go through",
      description:
        (retryError.value as any)?.data?.message ||
        "Please try again, or update your payment method.",
      icon: "i-bx-error",
    })
    fetchTransactions()
    return
  }

  switch (result.status) {
    case "succeeded":
      await fetchSubscriptionDetails(false)
      fetchTransactions()
      toast.add({
        color: "green",
        title: "Payment successful",
        description: `Your ${planName.value} features are back.`,
        icon: "i-bx-check-circle",
      })
      break
    case "action_required":
      if (result.url) {
        awaitingPaymentMethod.value = true
        await openProviderPage(result.url, null)
      }
      toast.add({
        color: "amber",
        title: "Confirm the payment with your bank",
        description: "Finish the confirmation in the page that just opened.",
        icon: "i-bx-lock",
      })
      break
    case "pending":
      toast.add({
        color: "amber",
        title: "Processing your payment",
        description: "This usually takes a few seconds.",
        icon: "i-bx-time-five",
      })
      pollForRecovery()
      break
    case "nothing_due":
      await fetchSubscriptionDetails(false)
      fetchTransactions()
      if (isPastDue.value) {
        // The provider has been paid but its webhook hasn't reached us yet.
        toast.add({
          color: "amber",
          title: "Checking your payment",
          description: `Your payment went through. Restoring your ${planName.value} features.`,
          icon: "i-bx-time-five",
        })
        pollForRecovery()
      } else {
        toast.add({
          color: "green",
          title: "You're all paid up",
          description: `Your ${planName.value} features are active.`,
          icon: "i-bx-check-circle",
        })
      }
      break
  }
}

onBeforeUnmount(() => {
  stopRecoveryPoll()
  window.removeEventListener("focus", refreshAfterPaymentMethod)
  document.removeEventListener("visibilitychange", refreshAfterPaymentMethod)
})

onMounted(() => {
  window.addEventListener("focus", refreshAfterPaymentMethod)
  document.addEventListener("visibilitychange", refreshAfterPaymentMethod)

  // Fetch subscription details
  // If cached data exists, fetch in background without loader
  // If no cached data, show loader
  const hasCachedData = !!authStore.subscriptionDetails
  fetchSubscriptionDetails(!hasCachedData)
  fetchTransactions()
})
</script>

<style scoped>
.settings-ctn {
  max-height: 550px;
  padding-bottom: 1.5rem;
}
</style>
