import type { WhatsNewItem } from "~/utils/whatsNew"

const CACHE_KEY = "cow_whats_new"
// Highlights change every week or two, so an hour-old list is fresh enough.
const FRESH_FOR = 60 * 60 * 1000

type Cache = { items: WhatsNewItem[]; fetchedAt: number }

const isList = (value: unknown): value is WhatsNewItem[] =>
  Array.isArray(value) && value.every(item =>
    typeof item?.id === "string" &&
    typeof item.date === "string" &&
    typeof item.link?.target === "string"
  )

const readCache = (): Cache => {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null")
    // Older installations stored the list alone. Keep it available offline.
    const items = Array.isArray(cached) ? cached : cached?.items
    if (isList(items)) {
      const fetchedAt = cached.fetchedAt
      return { items, fetchedAt: Number.isFinite(fetchedAt) && fetchedAt <= Date.now() ? fetchedAt : 0 }
    }
  } catch {
    // Storage may be blocked or contain invalid JSON.
  }
  return { items: [], fetchedAt: 0 }
}

/**
 * The highlights in the What's new panel, from the API. The admin dashboard's
 * What's new page adds and removes them. The last list is kept on the device,
 * so the panel still opens offline.
 */
export const useWhatsNew = () => {
  const config = useRuntimeConfig()
  const cache = readCache()
  const items = shallowRef(cache.items)
  const loading = ref(false)
  let fetchedAt = cache.fetchedAt
  const request = new AbortController()

  const refresh = async () => {
    if (loading.value || Date.now() - fetchedAt < FRESH_FOR || !navigator.onLine) return
    loading.value = true
    try {
      const result = await $fetch<WhatsNewItem[]>("/whats-new", {
        baseURL: config.public.BASE_URL as string,
        headers:
          config.public.NODE_ENV === "development" ? { "x-dev-token": config.public.DEV_TOKEN as string } : undefined,
        timeout: 10000,
        retry: 0,
        signal: request.signal,
      })
      if (request.signal.aborted || !isList(result)) return
      fetchedAt = Date.now()
      // Preserve card identity when a refresh returns the same highlights.
      if (!items.value.length || JSON.stringify(result) !== JSON.stringify(items.value)) items.value = result
      localStorage.setItem(CACHE_KEY, JSON.stringify({ items: result, fetchedAt }))
    } catch {
      // Keep the last list. The next open tries again.
    } finally {
      loading.value = false
    }
  }

  // Well after start-up, so it never competes with loading the schedule.
  let timer: ReturnType<typeof setTimeout>
  onMounted(() => {
    timer = setTimeout(refresh, 10000)
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    request.abort()
  })

  return { items, loading, refresh }
}
