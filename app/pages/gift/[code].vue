<template>
  <div class="w-full">
    <div :key="step" class="flex flex-col items-center text-center mb-8 come-up-1">
      <Logo class="w-24 h-24 mb-10" />
      <div v-if="step === 'loading'" class="w-full" aria-busy="true" aria-label="Opening your gift">
        <CowSkeleton variant="block" :count="1" :height="150" />
      </div>
      <template v-else>
        <h1
          ref="headingEl"
          tabindex="-1"
          class="text-[2.5rem] lg:text-[2rem] xl:text-[2.5rem] leading-none font-bold mb-3 outline-none [overflow-wrap:anywhere]"
        >
          {{ heading }}
        </h1>
        <p class="text-gray-500 dark:text-gray-400 text-[15px] max-w-[22rem]">
          {{ message }}
        </p>
      </template>
    </div>

    <div v-if="step === 'ready' && gift" class="come-up-2">
      <dl
        class="rounded-2xl ring-1 ring-inset ring-gray-900/[0.07] dark:ring-slate-400/[0.07] bg-white dark:bg-[#131a27] px-4 divide-y divide-gray-100 dark:divide-white/5 text-sm"
      >
        <div v-for="row in rows" :key="row.label" class="flex items-baseline justify-between gap-4 py-3">
          <dt class="text-gray-500 dark:text-[#9aa3b2] shrink-0">{{ row.label }}</dt>
          <dd class="font-semibold text-gray-900 dark:text-white text-right min-w-0 break-words">{{ row.value }}</dd>
        </div>
      </dl>
      <p v-if="note" class="mt-4 text-sm leading-relaxed text-gray-500 dark:text-[#9aa3b2]">{{ note }}</p>
      <p v-if="claimError" role="alert" class="mt-4 text-sm text-red-600 dark:text-red-400">{{ claimError }}</p>
    </div>

    <div v-if="step !== 'loading'" class="flex flex-col gap-3.5 mt-6 come-up-2">
      <CowButton v-if="step === 'ready'" block :loading="claiming" @click="claimNow">
        Claim it for {{ gift?.churchName }}
      </CowButton>
      <CowButton v-else-if="step === 'claimed'" block to="/">Get Sunday ready</CowButton>
      <CowButton v-else-if="failure === 'SIGNED_OUT'" block to="/logout" @click="rememberGift(code)">Sign in again</CowButton>
      <CowButton v-else-if="canRetry" block @click="load">Try again</CowButton>
      <CowButton v-else block to="/">Open Cloud of Worship</CowButton>

      <p
        v-if="step === 'ready'"
        class="text-sm text-gray-500 dark:text-gray-400 flex items-center justify-center"
      >
        Not now?
        <UButton size="sm" class="p-1" variant="link" to="/">Keep it for later</UButton>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
/** The last step of a gift: the church it goes to, and what changes, before it is claimed. */
import { useAuthStore } from "~/store/auth"
import { PLAN_NAMES } from "~/utils/planTier"
import {
  GiftClaimError,
  clearPendingGift,
  isGiftCode,
  rememberGift,
  useGiftClaim,
  type GiftClaimPreview,
  type GiftClaimResult,
} from "~/composables/useGiftClaim"

definePageMeta({
  layout: "auth",
  authVariant: "centered",
})

useHead({
  title: "Claim your gift - Cloud of Worship",
  meta: [{ name: "referrer", content: "strict-origin" }],
})

const code = String(useRoute().params.code)
const authStore = useAuthStore()
const { preview, claim } = useGiftClaim()

const step = ref<"loading" | "ready" | "claimed" | "failed">("loading")
const gift = ref<GiftClaimPreview | null>(null)
const result = ref<GiftClaimResult | null>(null)
const failure = ref("")
const failureMessage = ref("")
const claiming = ref(false)
const claimError = ref("")
const headingEl = ref<HTMLElement>()

const day = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })

const FAILURE_HEADINGS: Record<string, string> = {
  GIFT_NOT_FOUND: "We can't find this gift",
  ALREADY_YOURS: "You already have this one",
  ALREADY_CLAIMED: "This gift is already in use",
  GIFT_REFUNDED: "This gift was taken back",
  NOT_ADMIN: "One for your church admin",
  PLAN_NEVER_ENDS: "You don't need this one",
  NO_CHURCH: "Set up your church first",
  SIGNED_OUT: "Sign in again",
}
// Trying again can't change these.
const canRetry = computed(() => !(failure.value in FAILURE_HEADINGS))

const heading = computed(() => {
  if (step.value === "ready") return `${gift.value!.giverName} got you a gift`
  if (step.value === "claimed") return `${PLAN_NAMES[result.value!.tier]} is on`
  return FAILURE_HEADINGS[failure.value] ?? "We couldn't open your gift"
})
const message = computed(() => {
  if (step.value === "ready") return `${PLAN_NAMES[gift.value!.giftTier]}, for a year. It's already paid for.`
  if (step.value === "claimed")
    return `It's yours until ${day(result.value!.periodEnd)}. We've let ${result.value!.giverName} know you opened it.`
  return failureMessage.value
})

const rows = computed(() => [
  { label: "Church", value: gift.value!.churchName },
  { label: "Plan", value: PLAN_NAMES[gift.value!.tier] },
  { label: "Yours until", value: day(gift.value!.periodEnd) },
])

/** What happens to the plan they already have, said before they press the button. */
const note = computed(() => {
  const g = gift.value!
  const current = g.currentTier ? PLAN_NAMES[g.currentTier] : ""
  const change = {
    starts: "",
    extends: `The year is added after the ${current} time you already have, which runs to ${g.currentPeriodEnd ? day(g.currentPeriodEnd) : ""}.`,
    upgrades: `You move up to ${PLAN_NAMES[g.tier]} today. The ${current} time you had left becomes ${g.convertedDays} extra days.`,
    converts: `You stay on ${current}. The year of ${PLAN_NAMES[g.giftTier]} becomes ${g.convertedDays} more days of it.`,
  }[g.outcome]
  return [change, g.stopsRenewal ? "Your current renewal stops, so you won't be charged." : ""].filter(Boolean).join(" ")
})

const fail = (error: unknown) => {
  const known = error instanceof GiftClaimError
  failure.value = known ? error.code : "UNKNOWN"
  failureMessage.value = known ? error.message : "Something went wrong. Try again in a moment."
}

const show = async (next: typeof step.value) => {
  step.value = next
  await nextTick()
  headingEl.value?.focus({ preventScroll: true })
}

const load = async () => {
  step.value = "loading"
  try {
    if (!isGiftCode(code)) {
      throw new GiftClaimError("GIFT_NOT_FOUND", "Check the link is complete, then open it again.")
    }
    gift.value = await preview(code)
    usePosthogCapture("GIFT_CLAIM_PAGE_VIEWED", { tier: gift.value.giftTier, outcome: gift.value.outcome })
    await show("ready")
  } catch (error) {
    fail(error)
    usePosthogCapture("GIFT_CLAIM_PAGE_VIEWED", { error: failure.value })
    await show("failed")
  }
}

const claimNow = async () => {
  if (claiming.value) return
  claiming.value = true
  claimError.value = ""
  const properties = { tier: gift.value!.giftTier, outcome: gift.value!.outcome }
  usePosthogCapture("GIFT_CLAIM_ATTEMPTED", properties)
  try {
    result.value = await claim(code)
    if (authStore.church) {
      authStore.setChurch({ ...authStore.church, subscriptionPlan: "teams", planTier: result.value.tier })
    }
    authStore.clearSubscriptionDetails()
    usePosthogCapture("GIFT_CLAIM_COMPLETED", properties)
    await show("claimed")
  } catch (error) {
    fail(error)
    usePosthogCapture("GIFT_CLAIM_FAILED", { ...properties, error: failure.value })
    // Worth another press here, or an answer that won't change.
    if (canRetry.value) claimError.value = failureMessage.value
    else await show("failed")
  } finally {
    claiming.value = false
  }
}

onMounted(() => {
  clearPendingGift()
  void load()
})
</script>
