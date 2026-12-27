import { useAuthStore } from '~/store/auth'
import { DodoPayments } from 'dodopayments-checkout'
import type { Bachs, BachsCheckoutEvent } from '@bachs/js'
import {
  bachsCheckoutOrigin,
  isBillingCurrency,
  paystackAccessCode,
  providerForCurrency,
  type BillingCurrency,
  type BillingProvider,
  type CheckoutQuote,
} from '~/utils/billing'
import { PLAN_NAMES, planTierOf, type PaidTier } from '~/utils/planTier'

export type PaymentPlan = 'yearly' | 'monthly'

// Lazily load the Paystack SDK once and share the promise across all callers,
// so the checkout opens instantly on click and isn't bundled into the initial app load.
let paystackSdk: Promise<any> | null = null
const loadPaystack = (): Promise<any> => {
  if (!paystackSdk) {
    paystackSdk = import('@paystack/inline-js').then((m) => m.default)
  }
  return paystackSdk
}

// Same for bachs.js, the Bachs overlay. A failed load is forgotten so the next
// click tries again.
let bachsSdk: Promise<Bachs> | null = null
const loadBachsSdk = (): Promise<Bachs> => {
  if (!bachsSdk) {
    bachsSdk = import('@bachs/js')
      .then((m) => m.loadBachs())
      .catch((error) => {
        bachsSdk = null
        throw error
      })
  }
  return bachsSdk
}

// Mobile money settles a few seconds after the customer approves on their
// phone, so a "pending" confirm is asked again on this cadence.
const BACHS_CONFIRM_INTERVAL_MS = 3000
const BACHS_CONFIRM_ATTEMPTS = 20

export interface PaymentConfig {
  plan: PaymentPlan
  // Defaults to Teams.
  tier?: PaidTier
  // Who collects the payment. Defaults from the currency when left out.
  provider?: BillingProvider
  currency?: BillingCurrency
  onSuccess?: (reference: string) => void
  // Paid, but the money hasn't settled yet. The webhook turns the plan on.
  onPending?: (reference: string) => void
  onCancel?: () => void
  onError?: (error: string) => void
}

export interface PlanDetails {
  code: string
  amount: number
  name: string
  discount?: string
  currency: string
  tier: PaidTier
  discounted: boolean
  legacyPrice: boolean
}

/**
 * Composable for handling payment operations.
 * - NGN payments → Paystack inline checkout
 * - USD payments → Dodo Payments overlay checkout
 * - Mobile money (KES, GHS, …) → Bachs overlay checkout
 *
 * The API opens every checkout (POST /billing/initialize) and confirms it
 * (POST /billing/confirm). It works out the price: the 50% Teams Plus offer,
 * an older church's lower price, and days for unused time when a church
 * changes plan. Nothing here may send an amount.
 */
export const usePayment = () => {
  const authStore = useAuthStore()
  const config = useRuntimeConfig()
  const loading = ref(false)
  const showSuccessModal = ref(false)
  const successPlanName = ref('')
  const successTier = ref<PaidTier>('teams')
  // Bachs: paid in the overlay, waiting for the mobile money to settle.
  const awaitingConfirmation = ref(false)

  const subscriptionPlans = useSubscriptionPlans()

  const isProduction = config.public.NODE_ENV === 'production'

  // ─── Shared by every provider ────────────────────────────────────────────────

  /** The plan being bought, fetched first if it isn't loaded yet. */
  const resolvePlan = async (
    plan: PaymentPlan,
    currency: BillingCurrency,
    tier: PaidTier
  ): Promise<PlanDetails> => {
    if (!subscriptionPlans.getPlanByIntervalAndCurrency(plan, currency, tier)) {
      await subscriptionPlans.fetchPlans()
    }
    const backendPlan = subscriptionPlans.getPlanByIntervalAndCurrency(plan, currency, tier)
    if (!backendPlan) throw new Error('Selected plan is not available')
    return {
      code: backendPlan.alias,
      amount: currency === 'USD' ? backendPlan.amountCents || 0 : backendPlan.amount,
      name: PLAN_NAMES[tier],
      discount: backendPlan.discount || undefined,
      currency: backendPlan.currency,
      tier,
      discounted: !!backendPlan.offer,
      legacyPrice: !!backendPlan.legacyPrice,
    }
  }

  /** Sent with every checkout event. */
  const planProperties = (details: PlanDetails) => ({
    tier: details.tier,
    discounted: details.discounted,
    legacyPrice: details.legacyPrice,
  })

  interface Checkout {
    checkoutUrl: string
    checkoutReference: string
    // Null on an API older than Teams Plus.
    quote: CheckoutQuote | null
    /** Call once the plan is live. */
    markChanged: () => void
  }

  /**
   * Ask the API to open a checkout. A church that already has a plan is
   * changing it: the API credits the time left and closes the old subscription
   * when the payment lands.
   */
  const openCheckout = async (
    details: PlanDetails,
    provider: BillingProvider
  ): Promise<Checkout> => {
    const from = planTierOf(authStore.church)
    const { data, error } = await useAPIFetch<{
      message: string
      data: { checkoutUrl: string; checkoutReference: string; quote?: CheckoutQuote }
    }>('/billing/initialize', {
      method: 'POST',
      body: { planAlias: details.code, provider },
      key: `${provider}-checkout-init-${Date.now()}`, // prevent caching
    })

    const session = data.value?.data
    if (error.value || !session?.checkoutUrl || !session.checkoutReference) {
      const err = error.value as any
      if (from !== 'free') {
        usePosthogCapture('PLAN_CHANGE_FAILED', {
          from,
          to: details.tier,
          provider,
          legacyPrice: details.legacyPrice,
          error: err?.data?.code ?? `http_${err?.statusCode ?? err?.status ?? 0}`,
        })
      }
      throw new Error(err?.data?.message || err?.message || 'Failed to initialize payment session. Please try again.')
    }

    const quote = session.quote ?? null
    // The API's word is final: the offer or price may have changed since the
    // plans were loaded.
    if (quote) {
      details.discounted = !!quote.offer
      details.legacyPrice = quote.legacyPrice
      details.amount = details.currency === 'USD' ? Math.round(quote.amountToday * 100) : quote.amountToday
    }

    const change =
      quote?.kind === 'change'
        ? {
            from,
            to: quote.tier,
            direction: quote.direction,
            interval: quote.interval,
            provider,
            creditDays: quote.creditDays,
            legacyPrice: quote.legacyPrice,
          }
        : null
    if (change) usePosthogCapture('PLAN_CHANGE_ATTEMPTED', change)

    return {
      checkoutUrl: session.checkoutUrl,
      checkoutReference: session.checkoutReference,
      quote,
      markChanged: () => {
        if (change) usePosthogCapture('PLAN_CHANGED', change)
      },
    }
  }

  /** The API confirmed the payment: open the gates without waiting for a refetch. */
  const applyPlan = (tier: PaidTier) => {
    if (authStore.church) {
      authStore.setChurch({ ...authStore.church, subscriptionPlan: 'teams', planTier: tier })
    }
    authStore.clearSubscriptionDetails()
  }

  /**
   * useAPIFetch queues offline POSTs and replays them later: a checkout must
   * never be created long after the customer gave up.
   */
  const canStartPayment = (onError?: (error: string) => void): boolean => {
    if (!authStore.user?.email) {
      const error = 'Please log in to upgrade your plan'
      onError?.(error)
      useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Error', description: error, color: 'red' })
      return false
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const error = 'Reconnect to the internet to pay.'
      onError?.(error)
      useToast().add({ icon: 'i-bx-wifi-off', title: "You're offline", description: error, color: 'red' })
      return false
    }
    return true
  }

  // ─── Dodo Payments ───────────────────────────────────────────────────────────

  /**
   * Open the Dodo overlay checkout for a USD plan.
   * Calls the backend to initialize the checkout session and returns a checkoutUrl.
   */
  const initiateDodoPayment = async (config: PaymentConfig) => {
    const { plan, tier = 'teams', currency = 'USD', onSuccess, onPending, onCancel, onError } = config

    if (!canStartPayment(onError)) return

    try {
      loading.value = true

      const planDetails = await resolvePlan(plan, currency, tier)

      // Track payment initiation
      usePosthogCapture('UPGRADE_BUTTON_CLICKED', {
        plan,
        planCode: planDetails.code,
        amount: planDetails.amount,
        currency: planDetails.currency,
        discount: planDetails.discount || 'none',
        provider: 'dodo',
        ...planProperties(planDetails),
      })
      const { trackPaymentInitiated } = useSendEvent()
      trackPaymentInitiated(planDetails.code, planDetails.amount, planDetails.currency)

      const { checkoutUrl, checkoutReference, markChanged } = await openCheckout(planDetails, 'dodo')

      // Once paid, the closing overlay is not a cancellation.
      let paid = false

      // Initialise SDK and open overlay
      DodoPayments.Initialize({
        mode: isProduction ? 'live' : 'test',
        displayType: 'overlay',
        onEvent: async (event: any) => {
          switch (event.event_type) {
            case 'checkout.opened':
              loading.value = false
              break

            case 'checkout.closed':
              if (paid) break
              loading.value = false
              usePosthogCapture('PAYMENT_CANCELLED', { plan, amount: planDetails.amount, currency: planDetails.currency, provider: 'dodo', ...planProperties(planDetails) })
              const { trackPaymentCancelled } = useSendEvent()
              trackPaymentCancelled(planDetails.code, 'User closed Dodo payment overlay')
              useToast().add({ icon: 'i-heroicons-information-circle', title: 'Payment Cancelled', description: 'You can upgrade anytime', color: 'gray' })
              onCancel?.()
              break

            case 'checkout.redirect_requested': {
              const redirectUrl = event.data?.message?.redirect_to as string | undefined
              if (redirectUrl) window.location.href = redirectUrl
              break
            }

            case 'checkout.status': {
              const status = event.data?.message?.status as 'succeeded' | 'failed' | 'processing' | undefined
              if (status === 'succeeded') {
                paid = true
                // Keep the spinner on while we confirm.
                loading.value = true
                DodoPayments.Checkout.close()
                usePosthogCapture('PAYMENT_SUCCESSFUL', { plan, amount: planDetails.amount, currency: planDetails.currency, provider: 'dodo', ...planProperties(planDetails) })
                useGoogleAdsConversion().trackPurchaseConversion({ value: planDetails.amount / 100, currency: planDetails.currency, transactionId: checkoutReference })

                awaitingConfirmation.value = true
                const confirmed = await confirmCheckout('dodo', checkoutReference)
                awaitingConfirmation.value = false
                loading.value = false

                // Never claim the plan is on until the API says so.
                if (confirmed !== 'active') {
                  usePosthogCapture('PAYMENT_PENDING', { plan, currency: planDetails.currency, provider: 'dodo', ...planProperties(planDetails) })
                  useToast().add({
                    icon: 'i-heroicons-clock',
                    title: 'Payment received, waiting for confirmation',
                    description: `Please don't pay again. If ${planDetails.name} isn't on in a few minutes, contact us.`,
                    color: 'amber',
                    timeout: 0,
                  })
                  onPending?.('dodo_payment_succeeded')
                  break
                }

                applyPlan(tier)
                markChanged()
                successPlanName.value = planDetails.name
                successTier.value = tier
                showSuccessModal.value = true
                onSuccess?.('dodo_payment_succeeded')
              } else if (status === 'failed') {
                loading.value = false
                const errMsg = 'Payment failed. Please try a different card or contact support.'
                useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Failed', description: errMsg, color: 'red' })
                onError?.(errMsg)
              }
              break
            }

            case 'checkout.error': {
              loading.value = false
              const errMsg = (event.data?.message as string) || 'An error occurred during checkout.'
              useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Error', description: errMsg, color: 'orange' })
              onError?.(errMsg)
              break
            }

            case 'checkout.link_expired': {
              loading.value = false
              const expiredMsg = 'Checkout session expired. Please try again.'
              useToast().add({ icon: 'i-heroicons-clock', title: 'Session Expired', description: expiredMsg, color: 'amber' })
              onError?.(expiredMsg)
              break
            }
          }
        },
      })

      DodoPayments.Checkout.open({
        checkoutUrl,
        options: { manualRedirect: true },
      })
    } catch (error: any) {
      loading.value = false
      const errorMessage = error.message || 'Payment system is unavailable. Please try again.'
      useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Error', description: errorMessage, color: 'orange' })
      onError?.(errorMessage)
    }
  }

  // ─── Bachs (mobile money) ────────────────────────────────────────────────────

  /**
   * Ask the API whether a checkout has been paid, until it says
   * "active" or we run out of attempts. 202 means not settled yet.
   */
  const confirmCheckout = async (
    provider: 'dodo' | 'bachs',
    checkoutReference: string,
    attempts = BACHS_CONFIRM_ATTEMPTS
  ): Promise<'active' | 'pending'> => {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const { data, error } = await useAPIFetch<{ message: string; data: { status: string } }>('/billing/confirm', {
          method: 'POST',
          body: { provider, checkoutReference },
          key: `${provider}-confirm-${checkoutReference}-${attempt}`,
        })
        if (data.value?.data?.status === 'active') return 'active'
        // A 4xx won't change on retry; the webhook still activates a real payment.
        const status = (error.value as any)?.statusCode ?? (error.value as any)?.status
        if (status >= 400 && status < 500) return 'pending'
      } catch (err) {
        console.error(`Failed to confirm ${provider} checkout:`, err)
      }
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, BACHS_CONFIRM_INTERVAL_MS))
      }
    }
    return 'pending'
  }

  /**
   * Open the Bachs overlay for a mobile-money plan (KES, GHS, UGX, …).
   * The API creates the checkout; the overlay takes the payment; /billing/confirm
   * (or the webhook, if the customer closes the app) turns the plan on.
   */
  const initiateBachsPayment = async (config: PaymentConfig) => {
    const { plan, tier = 'teams', currency, onSuccess, onPending, onCancel, onError } = config

    if (!canStartPayment(onError)) return

    if (!currency || currency === 'NGN' || currency === 'USD') {
      const error = 'Mobile money is not available for this currency.'
      onError?.(error)
      useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Error', description: error, color: 'orange' })
      return
    }

    loading.value = true

    try {
      const planDetails = await resolvePlan(plan, currency, tier)

      usePosthogCapture('UPGRADE_BUTTON_CLICKED', {
        plan,
        planCode: planDetails.code,
        amount: planDetails.amount,
        currency: planDetails.currency,
        discount: planDetails.discount || 'none',
        provider: 'bachs',
        ...planProperties(planDetails),
      })
      const { trackPaymentInitiated, trackPaymentCancelled } = useSendEvent()
      trackPaymentInitiated(planDetails.code, planDetails.amount, planDetails.currency)

      // SDK load and checkout creation are independent — run them together.
      const [Bachs, { checkoutUrl, checkoutReference, markChanged }] = await Promise.all([
        loadBachsSdk(),
        openCheckout(planDetails, 'bachs'),
      ])

      // The SDK only opens checkouts on its configured origin, live by
      // default. A sandbox session lives on the sandbox checkout, so point it
      // there — but only ever at a Bachs checkout host.
      const checkoutOrigin = bachsCheckoutOrigin(checkoutUrl)
      if (!checkoutOrigin) throw new Error('Unexpected checkout address. Please try again.')
      Bachs.Initialize({ baseUrl: checkoutOrigin })

      // Once paid or expired, the closing overlay is not a cancellation.
      let finished = false

      const activate = () => {
        applyPlan(tier)
        markChanged()
        successPlanName.value = planDetails.name
        successTier.value = tier
        showSuccessModal.value = true
        onSuccess?.(checkoutReference)
      }

      const handlePaid = async () => {
        usePosthogCapture('PAYMENT_SUCCESSFUL', {
          plan, amount: planDetails.amount, currency: planDetails.currency, provider: 'bachs', ...planProperties(planDetails),
        })
        useGoogleAdsConversion().trackPurchaseConversion({ value: planDetails.amount, currency: planDetails.currency, transactionId: checkoutReference })

        awaitingConfirmation.value = true
        const status = await confirmCheckout('bachs', checkoutReference)
        awaitingConfirmation.value = false
        loading.value = false

        if (status === 'active') {
          activate()
          return
        }

        // Not settled within a minute. The webhook activates it when it lands,
        // so don't invite a second payment.
        usePosthogCapture('PAYMENT_PENDING', { plan, currency: planDetails.currency, provider: 'bachs', ...planProperties(planDetails) })
        useToast().add({
          icon: 'i-heroicons-clock',
          title: 'Payment received, waiting for confirmation',
          description: `We'll turn on ${planDetails.name} as soon as your mobile money payment arrives. You can close this.`,
          color: 'amber',
          timeout: 0,
        })
        onPending?.(checkoutReference)
      }

      // Closed before the overlay reported success. They may have approved on
      // their phone and closed it straight away, so ask once before calling it
      // a cancellation.
      const handleClosed = async () => {
        loading.value = true
        const status = await confirmCheckout('bachs', checkoutReference, 1)
        loading.value = false
        if (status === 'active') {
          usePosthogCapture('PAYMENT_SUCCESSFUL', {
            plan, amount: planDetails.amount, currency: planDetails.currency, provider: 'bachs', ...planProperties(planDetails),
          })
          useGoogleAdsConversion().trackPurchaseConversion({ value: planDetails.amount, currency: planDetails.currency, transactionId: checkoutReference })
          activate()
          return
        }
        usePosthogCapture('PAYMENT_CANCELLED', { plan, amount: planDetails.amount, currency: planDetails.currency, provider: 'bachs', ...planProperties(planDetails) })
        trackPaymentCancelled(planDetails.code, 'User closed Bachs payment overlay')
        useToast().add({
          icon: 'i-heroicons-information-circle',
          title: 'Payment Cancelled',
          description: `If you approved the payment on your phone, ${planDetails.name} turns on as soon as it arrives.`,
          color: 'gray',
        })
        onCancel?.()
      }

      const handleEvent = (event: BachsCheckoutEvent) => {
        switch (event.type) {
          case 'checkout.ready':
            loading.value = false
            break

          case 'checkout.completed':
            // Keep the spinner on while we confirm; the overlay closes itself.
            finished = true
            loading.value = true
            void handlePaid()
            break

          case 'checkout.failed':
            // The overlay stays open, so the customer can try again in it.
            useToast().add({
              icon: 'i-heroicons-exclamation-triangle',
              title: 'Payment Failed',
              description: "The payment didn't go through. Try again, or use another number or method.",
              color: 'red',
            })
            break

          case 'checkout.expired': {
            finished = true
            loading.value = false
            const expiredMsg = 'Checkout session expired. Please try again.'
            useToast().add({ icon: 'i-heroicons-clock', title: 'Session Expired', description: expiredMsg, color: 'amber' })
            onError?.(expiredMsg)
            break
          }

          case 'checkout.closed':
            if (finished) break
            finished = true
            void handleClosed()
            break

          case 'checkout.error': {
            loading.value = false
            const errMsg = (event.data?.message as string) || 'An error occurred during checkout.'
            console.error('Bachs checkout error:', errMsg)
            useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Error', description: errMsg, color: 'orange' })
            onError?.(errMsg)
            break
          }
        }
      }

      await Bachs.Checkout.open({ checkoutUrl, onEvent: handleEvent })
    } catch (error: any) {
      loading.value = false
      awaitingConfirmation.value = false
      const errorMessage = error.message || 'Payment system is unavailable. Please try again.'
      useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Error', description: errorMessage, color: 'orange' })
      onError?.(errorMessage)
    }
  }

  // ─── Paystack ────────────────────────────────────────────────────────────────

  /**
   * Warm the Paystack SDK ahead of time (e.g. when the upgrade modal mounts),
   * so the first checkout click opens with no load delay.
   */
  const preloadPaystack = (): Promise<any> => loadPaystack()

  /**
   * Initiate Paystack payment (NGN). The API opens the transaction, so the
   * price, the offer and any credited days are its own; the popup only
   * resumes it, which needs no public key in this build.
   */
  const initiatePaystackPayment = async (config: PaymentConfig) => {
    const { plan, tier = 'teams', currency = 'NGN', onSuccess, onCancel, onError } = config

    if (!canStartPayment(onError)) return

    // Spinner shows from the first click — covers SDK load + plan fetch + iframe render.
    loading.value = true

    try {
      const planDetails = await resolvePlan(plan, currency, tier)

      usePosthogCapture('UPGRADE_BUTTON_CLICKED', {
        plan, planCode: planDetails.code, amount: planDetails.amount,
        currency: planDetails.currency, discount: planDetails.discount || 'none', provider: 'paystack',
        ...planProperties(planDetails),
      })
      const { trackPaymentInitiated, trackPaymentCancelled } = useSendEvent()
      trackPaymentInitiated(planDetails.code, planDetails.amount, planDetails.currency)

      // SDK load and checkout creation are independent — run them together.
      const [PaystackPop, { checkoutUrl, checkoutReference, markChanged }] = await Promise.all([
        loadPaystack(),
        openCheckout(planDetails, 'paystack'),
      ])
      const accessCode = paystackAccessCode(checkoutUrl)
      if (!accessCode) throw new Error('Unexpected checkout address. Please try again.')

      // Watchdog: if the checkout iframe never signals it loaded, recover instead of
      // leaving the user staring at a blank full-screen overlay indefinitely.
      let settled = false
      const watchdog = setTimeout(() => {
        if (settled) return
        settled = true
        loading.value = false
        const msg = 'Checkout is taking too long to load. Please check your connection and try again.'
        useToast().add({ icon: 'i-heroicons-clock', title: 'Checkout Timed Out', description: msg, color: 'amber' })
        onError?.(msg)
      }, 15000)

      const popup = new PaystackPop()
      popup.resumeTransaction(accessCode, {
        // Iframe finished rendering — drop our spinner; Paystack's UI is now visible.
        onLoad: () => {
          settled = true
          clearTimeout(watchdog)
          loading.value = false
        },
        onCancel: () => {
          settled = true
          clearTimeout(watchdog)
          loading.value = false
          usePosthogCapture('PAYMENT_CANCELLED', { plan, amount: planDetails.amount, currency: planDetails.currency, provider: 'paystack', ...planProperties(planDetails) })
          trackPaymentCancelled(planDetails.code, 'User closed payment modal')
          useToast().add({ icon: 'i-heroicons-information-circle', title: 'Payment Cancelled', description: 'You can upgrade anytime', color: 'gray' })
          onCancel?.()
        },
        onError: (error: any) => {
          settled = true
          clearTimeout(watchdog)
          loading.value = false
          const errMsg = error?.message || 'An error occurred during checkout. Please try again.'
          useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Error', description: errMsg, color: 'orange' })
          onError?.(errMsg)
        },
        onSuccess: (transaction: any) => {
          settled = true
          clearTimeout(watchdog)
          loading.value = false
          const txRef = transaction?.reference || checkoutReference
          usePosthogCapture('PAYMENT_SUCCESSFUL', {
            plan, amount: planDetails.amount, currency: planDetails.currency,
            reference: txRef, status: transaction?.status, provider: 'paystack',
            ...planProperties(planDetails),
          })
          useGoogleAdsConversion().trackPurchaseConversion({ value: planDetails.amount, currency: planDetails.currency, transactionId: txRef })
          successPlanName.value = planDetails.name
          successTier.value = tier
          showSuccessModal.value = true
          onSuccess?.(txRef)

          // Confirm with backend in the background — activates immediately without waiting for the webhook
          useAPIFetch<{ message: string; data: { status: string } }>('/billing/confirm', {
            method: 'POST',
            body: { provider: 'paystack', checkoutReference: txRef },
            key: `paystack-confirm-${txRef}`,
          }).then(({ data: confirmData }) => {
            if (confirmData.value?.data?.status === 'active') {
              applyPlan(tier)
              markChanged()
            }
          }).catch(err => {
            console.error('Failed to confirm Paystack subscription:', err)
            // Webhook will still activate — not a blocker
          })
        },
      })
    } catch (error: any) {
      loading.value = false
      const errorMessage = error.message || 'Payment system is unavailable. Please try again.'
      useToast().add({ icon: 'i-heroicons-exclamation-triangle', title: 'Payment Error', description: errorMessage, color: 'orange' })
      onError?.(errorMessage)
    }
  }

  // ─── Unified entry point ─────────────────────────────────────────────────────

  /**
   * Initiate payment with the provider the API routed this church to
   * (usePayment callers pass it from useSubscriptionPlans().selectedProvider).
   * Without one, the currency decides: USD → Dodo, mobile money → Bachs, NGN → Paystack.
   */
  const initiatePayment = (config: PaymentConfig) => {
    const provider =
      config.provider ??
      (isBillingCurrency(config.currency) ? providerForCurrency(config.currency) : 'paystack')
    if (provider === 'bachs') return initiateBachsPayment(config)
    if (provider === 'dodo') return initiateDodoPayment(config)
    return initiatePaystackPayment(config)
  }

  return {
    loading: readonly(loading),
    awaitingConfirmation: readonly(awaitingConfirmation),
    showSuccessModal,
    successPlanName: readonly(successPlanName),
    successTier: readonly(successTier),
    plansLoading: subscriptionPlans.loading,
    plansData: subscriptionPlans.plans,
    fetchPlans: subscriptionPlans.fetchPlans,
    initiatePayment,
    preloadPaystack,
  }
}
