import type { Schedule, Slide } from "~/types"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import type { StoredSlideRecord } from "~/composables/useIndexedDB"
import { flushSlideShadowWrites, useSlideRepository } from "~/composables/useSlideRepository"
import { isGuestSchedule } from "~/composables/useGuestMode"
import { getAPIErrorMessage } from "~/utils/apiErrors"
import { toTransportSafeSlide } from "~/utils/mediaTransport"
import { serverIdentityOf } from "~/utils/slideRev"

const TRANSFER_TIMEOUT = 15_000
const SLIDE_BATCH_SIZE = 25

type Destination = { churchId: string; userId: string }

export const useGuestMigration = () => {
  const appStore = useAppStore()
  const authStore = useAuthStore()
  const toast = useToast()
  const { record, updateRecord, endGuest } = useGuestMode()
  const running = useState("guest-transfer-running", () => false)
  const askedUser = useState<string | null>("guest-transfer-asked", () => null)
  const repository = useSlideRepository()

  const destination = (): Destination | null => {
    const user = authStore.user
    return user?.churchId && user._id ? { churchId: user.churchId, userId: user._id } : null
  }
  const isCurrentDestination = ({ churchId, userId }: Destination) =>
    authStore.user?.churchId === churchId && authStore.user?._id === userId

  const pendingSchedules = () =>
    appStore.currentState.schedules.filter(isGuestSchedule)

  const request = async <T>(path: string, options: Record<string, unknown>, step: string): Promise<T> => {
    const { data, error } = await useAPIFetch<T>(path, {
      ...options,
      timeout: TRANSFER_TIMEOUT,
      queueOffline: false,
    })
    if (error.value || !data.value) {
      throw Object.assign(new Error(getAPIErrorMessage(error.value, "Please try again.")), { step })
    }
    return data.value
  }

  const uploadBatch = async ({ churchId, userId }: Destination, scheduleId: string, slides: Slide[]) => {
    const path = `/church/${churchId}/schedules/${scheduleId}/slides`
    const records = (await Promise.all(slides.map(({ id }) => repository.getStoredSlide(scheduleId, id))))
      .filter((entry): entry is StoredSlideRecord => !!entry && !entry.serverId && !entry.deletedAt)
    if (!records.length) return
    const body = await Promise.all(records.map(({ slide }) => toTransportSafeSlide(slide)))
    if (!isCurrentDestination({ churchId, userId })) return
    const response = await request<Slide[] | { inserted: Slide[]; duplicateIds: string[] }>(
      `${path}/batch`, { method: "POST", body }, "slides"
    )
    if (!isCurrentDestination({ churchId, userId })) return
    const inserted = new Map((Array.isArray(response) ? response : response.inserted).map((slide) => [slide.id, slide]))
    // A timeout may have happened after the earlier batch reached MongoDB. Read
    // its identities back, scoped to the destination schedule, before adopting them.
    const existing = records.some(({ id }) => !inserted.has(id))
      ? new Map((await request<Slide[]>(path, {}, "slides")).map((slide) => [slide.id, slide]))
      : new Map<string, Slide>()
    if (records.some(({ id }) => !inserted.get(id)?._id && !existing.get(id)?._id)) {
      throw Object.assign(new Error("Some slides haven't reached your church yet."), { step: "slides" })
    }
    if (!isCurrentDestination({ churchId, userId })) return

    await flushSlideShadowWrites()
    if (!isCurrentDestination({ churchId, userId })) return
    const confirmations = records.map(({ id, localRevision }) => {
      const server = inserted.get(id) ?? existing.get(id)!
      const identity = serverIdentityOf(server)
      return { id, localRevision, serverId: identity._id!, serverRev: identity.rev, replayed: existing.has(id) }
    })
    const removed = await repository.confirmGuestSlides(scheduleId, confirmations, {
      churchId,
      userId,
      name: authStore.user?.fullname || "",
    })
    for (const serverId of removed) {
      if (!isCurrentDestination({ churchId, userId })) return
      await request(`${path}/${serverId}`, { method: "DELETE" }, "slides")
    }
  }

  const moveSchedule = async (target: Destination, schedule: Schedule) => {
    const { churchId, userId } = target
    const saved = await request<Schedule>(`/church/${churchId}/schedules`, {
      method: "POST",
      body: { ...schedule, churchId, authorId: userId },
    }, "schedule")

    let moved = 0
    while (isCurrentDestination(target)) {
      await flushSlideShadowWrites()
      const remaining = (await repository.getScheduleSlides(schedule._id)).filter((slide) => !slide._id)
      if (!remaining.length) break
      for (let index = 0; index < remaining.length && isCurrentDestination(target); index += SLIDE_BATCH_SIZE) {
        const batch = remaining.slice(index, index + SLIDE_BATCH_SIZE)
        await uploadBatch(target, schedule._id, batch)
        moved += batch.length
      }
    }
    if (!isCurrentDestination(target)) return 0

    appStore.setSchedules(appStore.currentState.schedules.map((item) =>
      item._id === schedule._id ? saved : item
    ))
    return moved
  }

  const addHeldSong = async (target: Destination) => {
    const guest = record.value
    if (!guest?.heldSongId) return

    const schedules = appStore.currentState.schedules.filter(({ churchId }) => churchId === target.churchId)
    const schedule = schedules.find(({ _id }) => _id === guest.heldSongScheduleId)
      ?? schedules.find(({ _id }) => _id === appStore.currentState.activeSchedule?._id)
      ?? schedules[0]
    if (!schedule) {
      throw Object.assign(new Error("Open a church schedule to add your song, then retry."), { step: "song" })
    }

    // The same slide ID survives a retry, even if its first upload made it to
    // the server before the connection dropped.
    const id = guest.heldSongSlideId || useObjectID()
    updateRecord({ heldSongSlideId: id, heldSongScheduleId: schedule._id })
    let slide = await repository.getSlide(schedule._id, id)
    if (!slide) {
      const claimed = await useSongs().claimSong({ _id: guest.heldSongId }, { timeout: TRANSFER_TIMEOUT })
      const song = claimed && await useSong(claimed)
      if (!song) {
        throw Object.assign(new Error("Your song is still queued. Please try again."), { step: "song" })
      }
      if (!isCurrentDestination(target)) return
      const lastIndex = (await repository.getScheduleSlides(schedule._id)).at(-1)?.index ?? -1
      slide = {
        ...useSlideCreation().createSongSlide(song),
        id,
        scheduleId: schedule._id,
        index: lastIndex + 1,
      }
      await repository.putSlide(slide)
    }

    if (!slide._id) await uploadBatch(target, schedule._id, [slide])
    if (!isCurrentDestination(target)) return
    if (appStore.currentState.activeSchedule?._id === schedule._id) useGlobalEmit("refresh-slides")
    toast.add({
      icon: "i-bx-music",
      title: `Song added to ${schedule.name}`,
      color: "primary",
    })
    updateRecord({ heldSongId: undefined, heldSongScheduleId: undefined, heldSongSlideId: undefined })
  }

  const migrate = async () => {
    const target = destination()
    if (!target || !record.value || running.value) return
    if (record.value.transfer && !isCurrentDestination(record.value.transfer)) return

    running.value = true
    updateRecord({ transfer: target })
    toast.remove("guest-transfer-retry")
    toast.add({
      id: "guest-transfer-progress",
      icon: "i-bx-cloud-upload",
      title: "Saving your guest work",
      description: "You can keep working while it syncs.",
      timeout: 0,
    })
    let movedCount = 0
    let slideCount = 0
    try {
      for (const schedule of pendingSchedules()) {
        if (!isCurrentDestination(target)) return
        slideCount += await moveSchedule(target, schedule)
        movedCount++
      }
      if (!isCurrentDestination(target)) return
      if (movedCount) {
        usePosthogCapture("GUEST_WORK_MIGRATED", { schedules: movedCount, slides: slideCount })
        toast.add({
          icon: "i-bx-check-circle",
          title: movedCount === 1
            ? "Your schedule is saved to your church"
            : `Your ${movedCount} schedules are saved to your church`,
          color: "primary",
        })
      }
      await addHeldSong(target)
      if (isCurrentDestination(target)) endGuest()
    } catch (error: any) {
      if (!isCurrentDestination(target)) return
      usePosthogCapture("GUEST_WORK_MIGRATION_FAILED", {
        step: error?.step || "unknown",
        error: error?.message,
        moved: movedCount,
      })
      toast.add({
        id: "guest-transfer-retry",
        icon: "i-bx-error",
        title: "Some of your guest work didn't move yet",
        description: error?.message,
        color: "red",
        timeout: 0,
        actions: [{ label: "Retry", click: () => void migrate() }],
      })
    } finally {
      toast.remove("guest-transfer-progress")
      running.value = false
    }
  }

  const resumeIfNeeded = () => {
    const guest = record.value
    const target = destination()
    if (!guest || !target || running.value) return
    if (guest.transfer) {
      if (isCurrentDestination(guest.transfer)) void migrate()
      return
    }

    const count = pendingSchedules().length
    if (!count && !guest.heldSongId) {
      endGuest()
      return
    }

    const accountCreated = Date.parse(authStore.user?.createdAt || "")
    if (accountCreated >= Date.parse(guest.startedAt)) {
      void migrate()
      return
    }

    if (askedUser.value === target.userId) return
    askedUser.value = target.userId
    const churchName = authStore.church?.name || "your church"
    toast.add({
      id: "guest-transfer-offer",
      icon: "i-bx-cloud-upload",
      title: count
        ? `Bring your guest ${count === 1 ? "schedule" : "schedules"} into ${churchName}?`
        : `Add your guest song to ${churchName}?`,
      description: "You can keep your work on this device.",
      color: "primary",
      timeout: 0,
      actions: [
        {
          label: "Bring it in",
          click: () => {
            toast.remove("guest-transfer-offer")
            void migrate()
          },
        },
        { label: "Keep on this device", click: () => toast.remove("guest-transfer-offer") },
      ],
    })
  }

  return { resumeIfNeeded }
}
