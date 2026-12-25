import type { PaidTier } from "~/utils/planTier"

const PENDING_GIFT = "pending_gift"
const GIFT_CODE = /^[\w-]{22}$/

export const isGiftCode = (value: unknown): value is string =>
  typeof value === "string" && GIFT_CODE.test(value)

// A gift link opened before signing in. Held for this tab until sign-in, sign-up
// or email verification ends on "/", then the gift is opened again.
export const rememberGift = (code: unknown) => {
  if (!isGiftCode(code)) return
  try { sessionStorage.setItem(PENDING_GIFT, code) } catch {}
}

export const pendingGift = (): string | null => {
  try {
    const code = sessionStorage.getItem(PENDING_GIFT)
    return isGiftCode(code) ? code : null
  } catch { return null }
}

export const clearPendingGift = () => {
  try { sessionStorage.removeItem(PENDING_GIFT) } catch {}
}

export interface GiftClaimPreview {
  giverName: string
  giftTier: PaidTier
  churchName: string
  outcome: "starts" | "extends" | "upgrades" | "converts"
  tier: PaidTier
  periodEnd: string
  convertedDays: number
  currentTier: PaidTier | null
  currentPeriodEnd: string | null
  stopsRenewal: boolean
}

export interface GiftClaimResult {
  tier: PaidTier
  periodEnd: string
  giverName: string
}

export class GiftClaimError extends Error {
  constructor(public code: string, message: string) {
    super(message)
  }
}

/**
 * Reads and claims a gift for the signed-in church. Goes straight to the API:
 * useAPIFetch queues offline requests, and a claim must never go out later
 * without anyone watching.
 */
export const useGiftClaim = () => {
  const config = useRuntimeConfig()
  const { getToken } = useAuthToken()

  const request = async <T>(path: string, method: "GET" | "POST" = "GET"): Promise<T> => {
    try {
      return (await $fetch(`/gifts/${path}`, {
        method,
        retry: 0,
        timeout: 20000,
        baseURL: config.public.BASE_URL as string,
        headers: {
          Authorization: `Bearer ${getToken()}`,
          ...(config.public.NODE_ENV === "development"
            ? { "x-dev-token": config.public.DEV_TOKEN as string }
            : {}),
        },
      })) as T
    } catch (error: any) {
      const status = error?.statusCode ?? error?.response?.status
      if (status === 401) throw new GiftClaimError("SIGNED_OUT", "Your session ended. Sign in again to claim your gift.")
      if (!status) throw new GiftClaimError("NETWORK", "We couldn't reach our servers. Check your connection and try again.")
      throw new GiftClaimError(
        error?.data?.code ?? `HTTP_${status}`,
        error?.data?.code ? error.data.message : "Something went wrong on our side. Try again in a moment."
      )
    }
  }

  return {
    preview: (code: string) => request<GiftClaimPreview>(`${code}/claim-preview`),
    claim: (code: string) => request<GiftClaimResult>(`${code}/claim`, "POST"),
  }
}
