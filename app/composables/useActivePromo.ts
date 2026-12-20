import { useAuthStore } from "~/store/auth"
import { isNewCampaignAccount } from "~/utils/campaignEligibility"

export type PromoAction =
  | { type: "external" | "quickAction"; target: string }
  | { type: "settings"; target?: string }
  | { type: "upgrade" }
  | { type: "none" }

export type ActivePromo = {
  _id: string
  message: string
  ctaLabel: string
  action: PromoAction
  style: "poster" | "quiet"
  endsAt?: string | null
  targeted: boolean
}

const DISMISSED_PROMOS_KEY = "cow-dismissed-promo-ids"
const MAX_EXCLUSIONS = 200

const readDismissed = (): string[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(DISMISSED_PROMOS_KEY) || "[]")
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string") : []
  } catch {
    return []
  }
}

export const useActivePromo = () => {
  const auth = useAuthStore()
  const config = useRuntimeConfig()
  const { getToken } = useAuthToken()
  const promo = shallowRef<ActivePromo | null>(null)

  onMounted(() => {
    watch(
      [() => auth.user?._id, () => auth.user?.churchId, () => auth.user?.createdAt],
      ([userId, , createdAt], _, onCleanup) => {
        promo.value = null
        if (!userId || isNewCampaignAccount(createdAt)) return

        const request = new AbortController()
        let expiryTimer: ReturnType<typeof setTimeout>
        const fetchTimer = setTimeout(async () => {
          const token = getToken()
          if (!navigator.onLine || !token) return
          const dismissed = readDismissed()
          try {
            const result = await $fetch<ActivePromo | ActivePromo[] | null>("/promo/active", {
              baseURL: config.public.BASE_URL as string,
              headers: {
                Authorization: `Bearer ${token}`,
                ...(config.public.NODE_ENV === "development" ? { "x-dev-token": config.public.DEV_TOKEN } : {}),
              },
              query: {
                exclude: dismissed.slice(-MAX_EXCLUSIONS).join(",") || undefined,
                ranked: dismissed.length > MAX_EXCLUSIONS ? "true" : undefined,
              },
              signal: request.signal,
              timeout: 10000,
              retry: 0,
            })
            if (request.signal.aborted) return
            const history = new Set(readDismissed())
            const candidate = (Array.isArray(result) ? result : [result])
              .find(item => item && !history.has(item._id))
            if (!candidate) return
            const expire = () => {
              if (!candidate.endsAt) return
              const remaining = Date.parse(candidate.endsAt) - Date.now()
              if (remaining <= 0) {
                if (promo.value === candidate) promo.value = null
              } else {
                expiryTimer = setTimeout(expire, Math.min(remaining, 2147483647))
              }
            }
            promo.value = candidate
            expire()
          } catch {
            // Promos are optional, including when an older API has no route.
          }
        }, 10000)

        onCleanup(() => {
          request.abort()
          clearTimeout(fetchTimer)
          clearTimeout(expiryTimer)
        })
      },
      { immediate: true }
    )
  })

  const dismissPromo = (id: string) => {
    if (promo.value?._id !== id) return
    promo.value = null
    try {
      localStorage.setItem(DISMISSED_PROMOS_KEY, JSON.stringify([...new Set([...readDismissed(), id])]))
    } catch {
      // The banner can still close when browser storage is unavailable.
    }
  }

  return { promo, dismissPromo }
}
