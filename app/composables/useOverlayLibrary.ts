import type { Overlay } from "~/types"
import { useOverlayStore } from "~/store/overlay"
import { useAuthStore } from "~/store/auth"
import { useAppStore } from "~/store/app"
import { overlayFromLegacyAlert } from "~/utils/overlays"

const alertsMovedKey = (churchId: string) => `cow-overlays-alerts-moved:${churchId}`

const cacheKey = (churchId: string) => `cow-overlays:${churchId}`

const readCache = (churchId: string): Overlay[] | null => {
  try {
    const raw = localStorage.getItem(cacheKey(churchId))
    const parsed = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

const writeCache = (churchId: string, overlays: Overlay[]) => {
  try {
    localStorage.setItem(cacheKey(churchId), JSON.stringify(overlays))
  } catch {}
}

/** Only the fields the API stores, so local extras never reach it. */
const toBody = (overlay: Overlay) => ({
  type: overlay.type,
  name: overlay.name,
  content: overlay.content,
  style: overlay.style,
  zone: overlay.zone,
  scale: overlay.scale,
  outputs: overlay.outputs,
  autoHideSec: overlay.autoHideSec,
  font: overlay.font,
})

// Shared by every panel and shortcut. Writes for unrelated overlays run independently.
const pending = new Map<string, Promise<boolean | null>>()
const loading = new Map<string, Set<string>>()

/**
 * The church's overlay library: loaded from the API once per session, kept in
 * localStorage for offline Sundays, and saved one overlay at a time. Saves are
 * optimistic; useAPIFetch queues them while offline.
 */
export default function useOverlayLibrary() {
  const store = useOverlayStore()
  const auth = useAuthStore()
  const nuxt = useNuxtApp()
  const { checkFlag } = useFeatureFlags()
  const churchId = () => String(auth.user?.churchId ?? "")
  const identity = () => `${auth.user?._id ?? ""}:${churchId()}:${store.generation}`

  const persist = () => {
    if (churchId()) writeCache(churchId(), store.overlays)
  }

  const load = async (force = false): Promise<Overlay[]> => {
    if (store.loaded && !force) return store.overlays
    const owner = identity()
    if (!store.loaded && churchId()) {
      const cached = readCache(churchId())
      if (cached) store.setOverlays(cached)
    }
    const changed = new Set<string>()
    const prefix = owner + ":"
    for (const key of pending.keys()) if (key.startsWith(prefix)) changed.add(key.slice(prefix.length))
    loading.set(owner, changed)
    store.loading = true
    try {
      const { data, error } = await useAPIFetch<Overlay[]>("/overlay", {
        method: "GET",
        key: "get-overlays",
      })
      if (owner !== identity() || loading.get(owner) !== changed) return []
      if (error.value) throw error.value
      // Preserve edits and deletions made while this GET was in flight.
      store.setOverlays([
        ...store.overlays.filter(item => changed.has(item.id)),
        ...(data.value ?? []).filter(item => !changed.has(item.id)),
      ])
      persist()
      void moveSavedAlerts()
    } catch (error) {
      console.error("Error loading overlays:", error)
      if (owner === identity() && loading.get(owner) === changed) store.error = true
    } finally {
      if (loading.get(owner) === changed) {
        loading.delete(owner)
        if (owner === identity()) store.loading = false
      }
    }
    return store.overlays
  }

  // The promise itself identifies the newest operation. Skip superseded
  // queued writes and never reinsert a record from a late response.
  const write = (id: string, body?: ReturnType<typeof toBody> & { shown: boolean }) => {
    const owner = identity()
    const key = owner + ":" + id
    loading.get(owner)?.add(id)
    const previous = pending.get(key)
    const run = async (): Promise<boolean | null> => {
      if (owner !== identity() || pending.get(key) !== task) return null
      let success = false
      try {
        const { error } = await nuxt.runWithContext(() =>
          useAPIFetch<Overlay>(`/overlay/${encodeURIComponent(id)}`, {
            method: body ? "PUT" : "DELETE",
            body,
            timeout: 15000,
          })
        )
        success = !error.value
      } catch (error) {
        console.error("Error syncing overlay:", error)
      }
      if (owner !== identity() || pending.get(key) !== task) return null
      store.saveFailed = !success
      return success
    }
    const task: Promise<boolean | null> = (previous ?? Promise.resolve()).then(run).finally(() => {
      if (pending.get(key) === task) pending.delete(key)
    })
    pending.set(key, task)
    return task
  }

  const save = (overlay: Overlay, opts: { shown?: boolean } = {}) => {
    store.upsert({
      ...overlay,
      lastShownAt: opts.shown ? new Date().toISOString() : overlay.lastShownAt,
      updatedAt: new Date().toISOString(),
    })
    persist()
    return write(overlay.id, { ...toBody(overlay), shown: !!opts.shown })
  }

  const remove = (overlayId: string) => {
    store.remove(overlayId)
    persist()
    return write(overlayId)
  }

  /**
   * Once per church on this computer: the alerts saved here before the revamp
   * join the library as alert overlays. The old list is left alone, so the
   * old alert panel still has them while the flag is off.
   */
  const moveSavedAlerts = async () => {
    const owner = identity()
    const id = churchId()
    if (!id || !checkFlag("overlays-v2")) return
    try {
      if (localStorage.getItem(alertsMovedKey(id))) return
      localStorage.setItem(alertsMovedKey(id), "1")
    } catch {
      return
    }
    const known = new Set(store.overlays.map((overlay) => overlay.id))
    const alerts = useAppStore().currentState.alerts ?? []
    const moved = alerts
      .map(overlayFromLegacyAlert)
      .filter((overlay): overlay is Overlay => !!overlay && !known.has(overlay.id))
    for (const overlay of moved) {
      if (owner !== identity()) return
      await save(overlay)
    }
  }

  return { load, save, remove }
}
