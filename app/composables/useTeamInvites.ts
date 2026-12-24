import { useAuthStore } from "~/store/auth"
import { appWideActions } from "~/utils/constants"

/** Sending invites and copying the invite link, for the invite modal and the Cloud's Team section. */
export default function useTeamInvites() {
  const authStore = useAuthStore()
  const toast = useToast()
  const sending = ref(false)
  const copied = ref(false)

  const copyInviteLink = async (): Promise<boolean> => {
    const churchId = authStore.user?.churchId
    if (!churchId) return false

    const { data, error } = await useAPIFetch<{ token: string }>(
      `/church/${churchId}/invite-link`,
      { method: "POST" }
    )
    if (error.value || !data.value?.token) {
      const reason = (error.value as any)?.data?.error
      toast.add({
        title: reason || "Unable to create an invitation link.",
        color: "red",
        icon: "i-bx-error",
      })
      return false
    }

    const inviteUrl = `${location.origin}/signup/${churchId}?invite=${encodeURIComponent(
      data.value.token
    )}`
    try {
      await navigator.clipboard.writeText(inviteUrl)
    } catch {
      const input = document.createElement("input")
      input.value = inviteUrl
      document.body.appendChild(input)
      input.select()
      document.execCommand("copy")
      document.body.removeChild(input)
    }

    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
    return true
  }

  const sendInvites = async (emails: string[]): Promise<"sent" | "partial" | "failed"> => {
    const churchId = authStore.user?.churchId
    if (!churchId || sending.value) return "failed"
    const recipients = emails.filter(Boolean).map((email) => ({ email }))
    sending.value = true
    const { data, error } = await useAPIFetch<{ sent: number; failed: number }>(
      `/church/${churchId}/emailinvite`,
      {
        method: "POST",
        queueOffline: false,
        body: { churchId, recipients },
      }
    ).finally(() => (sending.value = false))

    if (error.value || !data.value?.sent) {
      // The API explains itself for the cases a user can act on, notably
      // SEAT_LIMIT, where the answer is "upgrade" rather than "retry".
      const reason = (error.value as any)?.data?.error
      const requiredTier = (error.value as any)?.data?.requiredTier
      toast.add({
        title: reason || "Error sending email.",
        color: "red",
        icon: "i-bx-error",
        ...(requiredTier === "teams_plus"
          ? {
              actions: [
                {
                  label: "See Teams Plus",
                  click: () =>
                    useGlobalEmit(appWideActions.showUpgradeModal, {
                      feature: "more-people",
                      tier: "teams_plus",
                    }),
                },
              ],
            }
          : {}),
      })
      return "failed"
    }

    const { sent, failed } = data.value
    const allSent = failed === 0 && sent === recipients.length
    toast.add({
      title: allSent
        ? `Sent ${sent} ${sent === 1 ? "invitation" : "invitations"}`
        : `Sent ${sent} of ${recipients.length} invitations`,
      color: allSent ? "green" : "amber",
      description: allSent ? undefined : "Check who received an invitation before resending.",
    })
    usePosthogCapture("INVITED_USERS_EMAIL_SENT")
    return allSent ? "sent" : "partial"
  }

  return { sending, copied, copyInviteLink, sendInvites }
}
