import { useStorage } from '@vueuse/core'
import { useAuthStore } from '~/store/auth'

/**
 * Invites a free church typed in at signup, kept until it is on Teams.
 *
 * A free church has one seat and the person signing up takes it, so the API
 * refuses invites (SEAT_LIMIT). Rather than fail on the first visit, signup
 * keeps the emails here and the app layout sends them as soon as the plan
 * reads Teams (see `sendHeldInvitesIfAllowed`).
 *
 * Kept per browser in localStorage: the upgrade is offered at the end of
 * signup, on the same device.
 */
type HeldInvites = { churchId: string; emails: string[]; heldAt: number }

/** Held invites older than this are dropped instead of sent out of the blue. */
const HELD_INVITES_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

const STORAGE_KEY = 'cow-held-invites'

export const useHeldInvites = () => {
  const held = useStorage<HeldInvites | null>(STORAGE_KEY, null, undefined, {
    serializer: {
      read: (v: string) => (v ? JSON.parse(v) : null),
      write: (v: HeldInvites | null) => JSON.stringify(v),
    },
  })
  const authStore = useAuthStore()
  const { hasAccessToFeature } = useSubscription()
  const { sendEmailInvitations } = useUser()

  const holdInvites = (churchId: string, emails: string[]) => {
    held.value = { churchId, emails: [...emails], heldAt: Date.now() }
  }

  let sending = false

  /** Sends held invites once the church may invite. Safe to call often. */
  const sendHeldInvitesIfAllowed = async () => {
    const pending = held.value
    if (!pending || sending) return

    const tooOld = Date.now() - pending.heldAt > HELD_INVITES_MAX_AGE_MS
    const otherChurch =
      !!authStore.user?.churchId && authStore.user.churchId !== pending.churchId
    if (tooOld || otherChurch || !pending.emails.length) {
      held.value = null
      return
    }

    if (authStore.user?.churchId !== pending.churchId) return
    if (!hasAccessToFeature(appWideActions.openInviteModal)) return

    sending = true
    await sendEmailInvitations(pending.churchId, pending.emails)
    sending = false
    // Cleared either way: a failure already showed its reason in a toast, and
    // retrying on every app load would repeat it (or double-send once the
    // offline queue replays the request).
    held.value = null
  }

  return { held, holdInvites, sendHeldInvitesIfAllowed }
}
