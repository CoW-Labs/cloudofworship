import { useAuthStore } from '~/store/auth'

/** The year Selah is built for. The API keeps one report per church per year. */
export const SELAH_YEAR = 2026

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

  const open = async (source: string) => {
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
      const url = new URL(config.public.SELAH_URL as string)
      url.searchParams.set('k', token)
      await useOpenExternal(url.toString())
      usePosthogCapture('SELAH_OPENED', { source, plan: authStore.church?.subscriptionPlan })
    } catch (error: any) {
      const status = error?.statusCode ?? error?.response?.status
      const missing = status === 404
      usePosthogCapture('SELAH_OPEN_FAILED', {
        source,
        error: missing ? 'no_report' : status ? `http_${status}` : 'network',
      })
      toast.add({
        title: missing
          ? "Your Selah isn't ready yet"
          : "Couldn't open your Selah",
        description: missing
          ? 'We make one for churches that were active this year.'
          : 'Check your connection and try again.',
        color: 'red',
        icon: 'i-bx-error',
      })
    } finally {
      opening.value = false
    }
  }

  return { open, opening }
}
