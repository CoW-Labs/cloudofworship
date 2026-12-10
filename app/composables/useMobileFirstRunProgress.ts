import { useLocalStorage } from "@vueuse/core"
import { useAuthStore } from "~/store/auth"

export type MobileFirstRunProgress = {
  step: "schedule" | "song" | "scripture" | "done"
  /** MOBILE_FIRST_RUN_SHOWN has been sent (once per device). */
  shown: boolean
  /** Closed for good on this device. */
  finished: boolean
  /** They opened the song or Bible panel from the current step. */
  startedAdding: boolean
  /** The schedule being set up when they opened it. */
  scheduleId: string
  /** Slide ids already there when they opened it, so only a new one counts. */
  slideIdsBefore: string[]
}

/**
 * Where the phone first-run (MobileFirstRun) is up to, kept on the device so a
 * reload or a detour into a panel resumes at the same step. Keyed by user and
 * church: a phone shared by two people, or one person in two churches, must
 * not hand one account's half-finished (or already closed) setup to the other.
 * Only read on /mobile, which is behind auth, so the user is known by then.
 */
export const useMobileFirstRunProgress = () => {
  const authStore = useAuthStore()
  const userId = authStore.user?._id || "anon"
  const churchId = authStore.user?.churchId || authStore.church?._id || "none"
  return useLocalStorage<MobileFirstRunProgress>(
    `cow-mobile-first-run:${userId}:${churchId}`,
    {
      step: "schedule",
      shown: false,
      finished: false,
      startedAdding: false,
      scheduleId: "",
      slideIdsBefore: [],
    },
    { mergeDefaults: true }
  )
}
