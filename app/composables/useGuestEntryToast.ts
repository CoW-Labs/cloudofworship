import { useAppStore } from "~/store/app"
import { safePlayMedia } from "~/utils/browserSafety"

const TOAST_ID = "guest-mode-entry"
const ENTRY_DELAY_MS = 2000

export const useGuestEntryToast = (
  source: "login" | "signup",
  isEntryScreen: () => boolean
) => {
  const toast = useToast()
  const appStore = useAppStore()
  const { isEnabled } = useFeatureFlags("guest-mode-entry")
  const { record, guestAllowed } = useGuestMode()
  const shown = useState("guest-entry-toast-shown", () => false)
  const delayElapsed = ref(false)
  const canOfferGuest = computed(
    () => isEntryScreen() && isEnabled.value && !record.value && guestAllowed()
  )

  let chimeRetry: AbortController | undefined
  const stopChimeRetry = () => chimeRetry?.abort()

  const playChime = async () => {
    if (appStore.currentState.settings.notificationSounds === false) return

    const controller = new AbortController()
    chimeRetry = controller
    const chime = new Audio("/sounds/teammate-chime.mp3")
    chime.volume = 0.45
    if ((await safePlayMedia(chime)) || controller.signal.aborted) return

    // A fresh page may need a user gesture before the browser allows audio.
    const retry = () => {
      if (navigator.userActivation?.isActive === false) return
      controller.abort()
      void safePlayMedia(chime)
    }
    const options = { capture: true, signal: controller.signal }
    window.addEventListener("click", retry, options)
    window.addEventListener("keydown", retry, options)
  }

  const removeOffer = () => {
    stopChimeRetry()
    toast.remove(TOAST_ID)
  }

  onMounted(() => {
    watch(
      isEntryScreen,
      (active, _, onCleanup) => {
        delayElapsed.value = false
        if (!active || shown.value) return

        const timer = window.setTimeout(() => {
          delayElapsed.value = true
        }, ENTRY_DELAY_MS)
        onCleanup(() => window.clearTimeout(timer))
      },
      { immediate: true }
    )

    watch(
      [canOfferGuest, delayElapsed],
      ([eligible, ready]) => {
        if (!eligible) {
          removeOffer()
          return
        }
        if (shown.value || !ready) return

        shown.value = true
        toast.add({
          id: TOAST_ID,
          title: "Try Cloud of Worship",
          description: "Build a service schedule and project slides without an account.",
          icon: "i-bx-play-circle",
          color: "primary",
          timeout: 15000,
          callback: stopChimeRetry,
          actions: [
            {
              label: "Continue as guest",
              color: "primary",
              variant: "solid",
              click: () => {
                stopChimeRetry()
                if (!canOfferGuest.value) return
                void navigateTo({ path: "/", query: { try: "1", from: source } })
              },
            },
          ],
        })
        void playChime()
      },
      { immediate: true }
    )
  })

  onBeforeUnmount(removeOffer)
}
