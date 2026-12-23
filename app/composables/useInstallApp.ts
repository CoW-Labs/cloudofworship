import { useLocalStorage } from "@vueuse/core"
import { isInstalledDisplay, needsManualInstall } from "~/utils/installPlatform"

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}
type InstallNavigator = Navigator & { install?: () => Promise<unknown> }

/**
 * `prompt`: the browser handed us its install prompt (Android, desktop Chrome
 * and Edge). `api`: no prompt in hand, but the page may ask for one
 * (navigator.install). `guide`: iPhone and iPad, where only the person can do it.
 */
export type InstallMethod = "prompt" | "api" | "guide"
export type InstallSource = "mobile-card" | "account-menu"

const promptEvent = shallowRef<InstallPromptEvent | null>(null)
const guideOpen = ref(false)
const isInstalling = ref(false)
let listening = false

const installedHere = () =>
  useLocalStorage<boolean>("cow-app-installed", false)

/**
 * Catches the browser's install prompt. It can fire before anything has
 * mounted and never fires twice, so a plugin calls this at startup.
 */
export const listenForInstallPrompt = () => {
  if (listening) return
  listening = true
  const installed = installedHere()
  const nuxtApp = useNuxtApp()

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault()
    promptEvent.value = event as InstallPromptEvent
    // The browser only offers this when the app is not installed, so an
    // earlier install has since been removed.
    installed.value = false
  })
  window.addEventListener("appinstalled", () => {
    promptEvent.value = null
    installed.value = true
    nuxtApp.runWithContext(() => usePosthogCapture("APP_INSTALLED", {}))
  })
}

export const useInstallApp = () => {
  const { isTauri } = useTauri()
  const toast = useToast()
  const installed = installedHere()

  const method = computed<InstallMethod | null>(() => {
    if (!import.meta.client || isTauri || isInstalledDisplay()) return null
    if (promptEvent.value) return "prompt"
    if (installed.value) return null
    if (needsManualInstall(navigator.userAgent, navigator.maxTouchPoints)) return "guide"
    if (typeof (navigator as InstallNavigator).install === "function") return "api"
    return null
  })

  /** Must be called straight from a tap: browsers refuse a delayed request. */
  const install = async (source: InstallSource) => {
    const using = method.value
    if (!using || isInstalling.value) return
    if (using === "guide") {
      guideOpen.value = true
      usePosthogCapture("INSTALL_GUIDE_OPENED", { source })
      return
    }

    const nuxtApp = useNuxtApp()
    const capture = (event: string, properties: Record<string, unknown>) =>
      nuxtApp.runWithContext(() => usePosthogCapture(event, properties))

    isInstalling.value = true
    try {
      let outcome: "accepted" | "dismissed" = "accepted"
      if (using === "prompt") {
        const event = promptEvent.value!
        await event.prompt()
        outcome = (await event.userChoice).outcome
        // A prompt works once; the browser sends a fresh one if it wants to.
        promptEvent.value = null
      } else {
        await (navigator as InstallNavigator).install!()
      }
      capture("INSTALL_PROMPT_ANSWERED", { source, method: using, outcome })
    } catch (error) {
      const reason = (error as { name?: string })?.name || "unknown"
      // Closing the browser's own dialog is an answer, not a failure.
      if (reason === "AbortError") {
        capture("INSTALL_PROMPT_ANSWERED", { source, method: using, outcome: "dismissed" })
        return
      }
      if (using === "prompt") promptEvent.value = null
      capture("INSTALL_PROMPT_FAILED", { source, method: using, error: reason })
      toast.add({
        title: "Couldn't install the app",
        description: "Try Install from your browser's menu.",
        color: "red",
        icon: "i-bx-error-circle",
      })
    } finally {
      isInstalling.value = false
    }
  }

  return { method, canInstall: computed(() => !!method.value), install, isInstalling, guideOpen }
}
