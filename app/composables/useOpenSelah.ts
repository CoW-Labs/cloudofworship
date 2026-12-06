import { useAuthStore } from '~/store/auth'

/** The year Selah is built for. The API keeps one report per church per year. */
export const SELAH_YEAR = 2026
const PENDING_SELAH = "pending_selah"

export const rememberSelah = () => {
  try { sessionStorage.setItem(PENDING_SELAH, "1") } catch {}
}

export const hasPendingSelah = () => {
  try { return sessionStorage.getItem(PENDING_SELAH) === "1" } catch { return false }
}

export const clearPendingSelah = () => {
  try { sessionStorage.removeItem(PENDING_SELAH) } catch {}
}

/**
 * Opens the signed-in church's own Selah year in review.
 *
 * Asks the API for the church's link token, then opens Selah with it as `?k=`,
 * so the sign-in token itself never goes into a URL. A church with no report
 * (it was not active this year) gets a toast instead of an empty page.
 */
export default function useOpenSelah() {
  const config = useRuntimeConfig()
  const toast = useToast()
  const authStore = useAuthStore()
  const { getToken } = useAuthToken()
  const opening = useState<boolean>('selah-opening', () => false)

  const open = async (source: string, { sameTab = false } = {}) => {
    if (opening.value) return
    opening.value = true
    usePosthogCapture('SELAH_OPEN_ATTEMPTED', { source })
    try {
      const { token } = await $fetch<{ token: string }>(
        `/year-report/${SELAH_YEAR}/link`,
        {
          baseURL: config.public.BASE_URL as string,
          headers: {
            Authorization: `Bearer ${getToken()}`,
            ...(config.public.NODE_ENV === 'development'
              ? { 'x-dev-token': config.public.DEV_TOKEN as string }
              : {}),
          },
        }
      )
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("Invalid Selah link")
      const url = new URL(config.public.SELAH_URL as string)
      url.searchParams.set('k', token)
      if (sameTab) {
        usePosthogCapture('SELAH_OPENED', { source, plan: authStore.church?.subscriptionPlan })
        window.location.replace(url.toString())
      } else {
        await useOpenExternal(url.toString())
        usePosthogCapture('SELAH_OPENED', { source, plan: authStore.church?.subscriptionPlan })
      }
      return { ok: true } as const
    } catch (error: any) {
      const status = error?.statusCode ?? error?.response?.status
      const missing = status === 404
      usePosthogCapture('SELAH_OPEN_FAILED', {
        source,
        error: missing ? 'no_report' : status ? `http_${status}` : 'network',
      })
      if (!sameTab) toast.add({
        title: missing
          ? "Your Selah isn't ready yet"
          : "Couldn't open your Selah",
        description: missing
          ? 'We make one for churches that were active this year.'
          : 'Check your connection and try again.',
        color: 'red',
        icon: 'i-bx-error',
      })
      return { ok: false, missing, signIn: status === 401 } as const
    } finally {
      opening.value = false
    }
  }

  return { open, opening }
}
