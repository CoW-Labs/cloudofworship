import { useOnline } from "@vueuse/core"
import { useAuthStore } from "~/store/auth"
import type { Schedule } from "~/types"

/**
 * Hands a schedule made on a phone to the laptop the church presents from.
 *
 * The link is the console's existing deep link (`?schedule=`, remembered across
 * sign-in by auth.global.ts) plus `handoff=1`, which the console uses to record
 * LAPTOP_HANDOFF_OPENED. Two ways to send it: copy it, or have the API email it
 * to the signed-in user's own address (rate-limited there to three a day per
 * schedule).
 */
export const useLaptopHandoff = () => {
  const authStore = useAuthStore()
  const online = useApiSync()
  const toast = useToast()

  const isEmailing = ref(false)
  const emailSent = ref(false)
  const emailRateLimited = ref(false)
  const isCopied = ref(false)

  const handoffUrl = (schedule: Pick<Schedule, "_id">) => {
    const url = new URL("/", window.location.origin)
    url.searchParams.set("schedule", schedule._id)
    url.searchParams.set("handoff", "1")
    url.searchParams.set("utm_source", "app")
    url.searchParams.set("utm_medium", "handoff")
    url.searchParams.set("utm_campaign", "laptop-handoff")
    return url.toString()
  }

  const copyLink = async (schedule: Pick<Schedule, "_id">) => {
    try {
      await navigator.clipboard.writeText(handoffUrl(schedule))
      isCopied.value = true
      setTimeout(() => (isCopied.value = false), 2000)
      usePosthogCapture("LAPTOP_HANDOFF_SENT", { method: "copy" })
    } catch {
      toast.add({
        icon: "i-bx-error",
        title: "Couldn't copy the link",
        color: "red",
      })
    }
  }

  const emailLink = async (schedule: Pick<Schedule, "_id">) => {
    const churchId = authStore.user?.churchId || authStore.church?._id
    if (!churchId || isEmailing.value || emailSent.value || emailRateLimited.value) return
    // useAPIFetch queues writes made offline and replays them later, which
    // would tell someone "sent" for an email that hasn't gone yet.
    if (!online.value) {
      toast.add({
        icon: "i-bx-wifi-off",
        title: "You're offline",
        description: "Copy the link instead, or try again once you're back online.",
        color: "orange",
      })
      return
    }

    isEmailing.value = true
    try {
      const { error } = await useAPIFetch(
        `/church/${churchId}/schedules/${schedule._id}/handoff-email`,
        { method: "POST", key: `handoff-email-${schedule._id}` }
      )
      if (error.value) {
        const status = (error.value as any)?.statusCode
        // The API allows three a day per schedule. Say so rather than claim
        // this one was sent, and leave Copy link as the way through.
        if (status === 429) {
          emailRateLimited.value = true
          usePosthogCapture("LAPTOP_HANDOFF_FAILED", { method: "email", status })
          return
        }
        const reason =
          status === 404
            ? "Add a slide first, so there's something to open."
            : (error.value as any)?.data?.message || "Try copying the link instead."
        usePosthogCapture("LAPTOP_HANDOFF_FAILED", { method: "email", status })
        toast.add({
          icon: "i-bx-error",
          title: "Couldn't send the email",
          description: reason,
          color: "red",
        })
        return
      }
      emailSent.value = true
      usePosthogCapture("LAPTOP_HANDOFF_SENT", { method: "email" })
    } finally {
      isEmailing.value = false
    }
  }

  return {
    handoffUrl,
    copyLink,
    emailLink,
    isEmailing,
    emailSent,
    emailRateLimited,
    isCopied,
    userEmail: computed(() => authStore.user?.email || ""),
  }
}
