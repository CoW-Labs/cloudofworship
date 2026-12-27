import { useOnline } from "@vueuse/core"
import { guestAvatarUrl } from "~/utils/guestAvatars"
import { useAuthStore } from "~/store/auth"
import { useBrowserAuthCookie } from "~/composables/useAuthToken"
import mergeObjectArray from "~/composables/useMergeObjectArray"
import type { Schedule } from "~/types"

/**
 * Guest mode: someone trying the operator before they have an account.
 *
 * A guest is a signed-out person whose app treats our API as unreachable for
 * good, while the real network stays up for public assets (Bibles, hymns,
 * background videos). Everything they make lives on the device through the
 * same offline path signed-in churches use, and signing up carries it into
 * their new church (see useGuestMigration).
 *
 * The record in localStorage is the only switch. It is ignored the moment
 * there is a session, so a signed-in person is never a guest.
 */

export type GuestSource = "signup-link" | "login-link" | "url" | "desktop"

export type GuestRecord = {
  startedAt: string
  source: GuestSource
  transfer?: { churchId: string; userId: string }
  /** Library song a guest picked before signing up, added once they can. */
  heldSongId?: string
  heldSongScheduleId?: string
  heldSongSlideId?: string
  name?: string
  /** First-visit checklist progress, kept across reloads. */
  checklist?: { projector?: boolean; live?: boolean; starterSlides?: number; closed?: boolean }
  theme?: string
  /** Proactive invitations already shown, so each appears once. */
  nudgesShown?: string[]
  /** Last day (YYYY-MM-DD) this device opened guest mode. */
  lastVisitDay?: string
}

const STORAGE_KEY = "cow-guest"

/** Schedules a guest can keep on the device; below the free plan's 5, so moving them in never fails. */
export const GUEST_SCHEDULE_LIMIT = 2
const DESKTOP_SWITCH_KEY = "cow-guest-desktop"

const readRecord = (): GuestRecord | null => {
  if (!import.meta.client) return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as GuestRecord) : null
  } catch {
    return null
  }
}

const writeRecord = (record: GuestRecord | null) => {
  if (!import.meta.client) return
  try {
    if (record) localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Private mode or quota: the in-memory record still works for this visit.
  }
}

/** Remembered by useAppInfo so the route middleware can read it before any fetch. */
export const rememberDesktopGuestSwitch = (on: boolean | undefined) => {
  if (!import.meta.client) return
  try {
    localStorage.setItem(DESKTOP_SWITCH_KEY, on === true ? "1" : "0")
  } catch {}
}

const desktopGuestSwitchOn = () => {
  if (!import.meta.client) return false
  try {
    return localStorage.getItem(DESKTOP_SWITCH_KEY) === "1"
  } catch {
    return false
  }
}

/** Phones get sign-up instead: the projector app runs on a computer. */
export const isPhoneDevice = () =>
  import.meta.client &&
  window.matchMedia("(max-width: 767px)").matches &&
  window.matchMedia("(pointer: coarse)").matches

// A friendly made-up name and avatar colour, so a guest's navbar and menu
// look lived-in. Colours come from the safelisted user themes.
const GUEST_ADJECTIVES = ["Joyful", "Faithful", "Hopeful", "Cheerful", "Gentle", "Grateful", "Steadfast", "Bright"]
const GUEST_NOUNS = ["Psalmist", "Chorister", "Usher", "Deacon", "Pilgrim", "Steward", "Herald", "Sparrow"]
const GUEST_THEMES = ["#FF355E", "#FF6037", "#FF9933", "#0281FF", "#50BFE6", "#EE34D2", "#a0c801"]
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]!
const makeGuestIdentity = () => ({
  name: `${pick(GUEST_ADJECTIVES)} ${pick(GUEST_NOUNS)}`,
  theme: pick(GUEST_THEMES),
})

export const useGuestMode = () => {
  const authStore = useAuthStore()
  const { isTauri } = useTauri()
  const record = useState<GuestRecord | null>("guest-record", readRecord)
  const tokenCookie = isTauri ? null : useBrowserAuthCookie()
  const hasSession = () => Boolean(authStore.user?._id || authStore.token || tokenCookie?.value)

  const isGuest = computed(() => !!record.value && !hasSession())

  /** Whether this platform may offer guest mode at all. */
  const guestAllowed = () => !isPhoneDevice() && (!isTauri || desktopGuestSwitchOn())

  const save = (next: GuestRecord | null) => {
    record.value = next
    writeRecord(next)
  }

  const startGuest = (source: GuestSource) => {
    if (record.value) return
    save({ startedAt: new Date().toISOString(), source, ...makeGuestIdentity() })
    registerGuestSuperProperty(true)
    usePosthogCapture("GUEST_MODE_STARTED", {
      source,
      platform: isTauri ? "desktop" : "web",
    })
  }

  const updateRecord = (patch: Partial<GuestRecord>) => {
    if (!record.value) return
    save({ ...record.value, ...patch })
  }

  /** After migration, or "Start over". Local data is left to the caller. */
  const endGuest = () => {
    // Keep the guest's alias on their PostHog person once they have an
    // account, so we still know who "Joyful Psalmist" became.
    if (record.value?.name && hasSession()) saveGuestAlias(record.value.name)
    save(null)
    registerGuestSuperProperty(false)
  }

  /** Returns true the first time a nudge is asked for, and remembers it. */
  const claimNudge = (nudge: string) => {
    if (!record.value || record.value.nudgesShown?.includes(nudge)) return false
    updateRecord({ nudgesShown: [...(record.value.nudgesShown || []), nudge] })
    return true
  }

  // Guests from before names existed get one the first time it's needed.
  if (record.value && !record.value.name) save({ ...record.value, ...makeGuestIdentity() })

  /** Shaped like the bits of `User` the navbar and profile menu read. */
  const guestUser = computed(() =>
    isGuest.value && record.value
      ? ({ fullname: record.value.name, theme: record.value.theme, avatar: guestAvatarUrl(record.value.name), email: "" } as any)
      : null,
  )

  return {
    record,
    isGuest,
    guestUser,
    guestAllowed,
    startGuest,
    endGuest,
    updateRecord,
    claimNudge,
  }
}

const saveGuestAlias = (alias: string) => {
  try {
    const posthog = (useNuxtApp() as any).$posthog
    posthog?.setPersonProperties?.({ guestAlias: alias })
  } catch {
    // Analytics only; never block leaving guest mode.
  }
}

const registerGuestSuperProperty = (on: boolean) => {
  try {
    const posthog = (useNuxtApp() as any).$posthog
    if (!posthog?.register) return
    if (on) posthog.register({ isGuest: true })
    else posthog.unregister?.("isGuest")
  } catch {
    // PostHog is not initialised on localhost.
  }
}

/**
 * Whether API calls may run: online and not a guest. Use this, not
 * useOnline(), wherever "online" gates a request to our API. Asset
 * downloads (Bibles, hymns, background videos) keep plain useOnline().
 * For a signed-in person the two are always equal.
 */
export const useApiSync = () => {
  const online = useOnline()
  const { isGuest } = useGuestMode()
  return computed(() => online.value && !isGuest.value)
}

/** A schedule made in guest mode: no church, never saved to the server. */
export const isGuestSchedule = (schedule?: { _id?: string; churchId?: string; updatedAt?: string } | null) =>
  !!schedule?._id && !schedule.churchId && !schedule.updatedAt

/**
 * A church's schedule the server has never had: its create failed, or is still
 * on its way. The server stamps `lastUpdated` on every schedule it returns.
 * `updatedAt` proves nothing, because a rename on this device sets it too.
 */
export const isUnsentSchedule = (schedule?: Schedule | null) =>
  !!schedule?._id && !schedule.lastUpdated && !isGuestSchedule(schedule)

/** A server copy can appear before all the draft's slides have been transferred. */
export const mergeSchedulesWithGuestDrafts = (remote: Schedule[], local: Schedule[]) => {
  const drafts = new Set(local.filter(isGuestSchedule).map(({ _id }) => _id))
  return mergeObjectArray(remote.filter(({ _id }) => !drafts.has(_id)), local) as Schedule[]
}

/** Paths a guest may still call. Everything else is answered locally. */
export const isGuestAllowedPath = (path: string) =>
  /^\/(auth|app-config\/info|guest)(\/|\?|$)/.test(path)
