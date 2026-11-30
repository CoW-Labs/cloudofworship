import type { PostHog } from "posthog-js"
import type { NdiSource } from "~/composables/useNdiBroadcast"

const hydrated = new Set<NdiSource>()

/** Additional NDI switches belong to this computer, never account settings. */
export const useNdiOutputPreference = (source: NdiSource) => {
  const enabled = useState<boolean>(`ndi-enabled-${source}`, () => false)
  if (import.meta.client && !hydrated.has(source)) {
    hydrated.add(source)
    const key = `cow-ndi-enabled-${source}`
    try { enabled.value = localStorage.getItem(key) === "true" } catch { /* Session only. */ }
    watch(enabled, (value) => {
      try { localStorage.setItem(key, String(value)) } catch { /* Session only. */ }
    })
  }
  return { enabled }
}

let modeHydrated = false
/** Whether Go Live should open only the enabled NDI feeds. */
export const useNdiOnlyMode = () => {
  const enabled = useState<boolean>("ndi-only-mode", () => false)
  if (import.meta.client && !modeHydrated) {
    modeHydrated = true
    try { enabled.value = localStorage.getItem("cow-ndi-only") === "true" } catch { /* Session only. */ }
    watch(enabled, value => { try { localStorage.setItem("cow-ndi-only",String(value)) } catch { /* Session only. */ } })
  }
  return { enabled }
}

const OFFSCREEN_FLAG = "ndi-offscreen-outputs"

/**
 * Whether the offscreen NDI outputs (Stage, Slides, NDI-only Go Live, no
 * display window needed) are on. Off means the original NDI: Live only,
 * captured from the open live window.
 *
 * Fails closed when PostHog is absent. useFeatureFlags treats a missing
 * PostHog on "localhost" as every flag on, and the macOS desktop app runs on
 * tauri://localhost, so that rule would hand this to every Mac. Local dev
 * still sees it.
 */
export const useNdiOffscreenOutputs = () => {
  const posthog = useNuxtApp().$posthog as PostHog | undefined
  const { isEnabled } = useFeatureFlags(OFFSCREEN_FLAG)
  const check = () =>
    import.meta.dev || (!!posthog && posthog.isFeatureEnabled(OFFSCREEN_FLAG) === true)
  const enabled = computed(() => import.meta.dev || (!!posthog && isEnabled.value))
  return { enabled, check }
}
