import type { Schedule } from "~/types"
import useIndexedDB, { type StoredSlideRecord } from "~/composables/useIndexedDB"
import { isGuestSchedule } from "~/composables/useGuestMode"
import mergeObjectArray from "~/composables/useMergeObjectArray"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"

/**
 * Keeps work the server never received when a session ends by itself.
 *
 * A sign-out removes the church's slides from the device. That is right when
 * someone chooses it, but an expired session (or an outage that looks like one)
 * would take slides that exist nowhere else. Those are set aside under their
 * church instead, out of reach of a guest or another church on the same
 * computer, and put back when someone from that church signs in here.
 */

/** Read at the moment of sign-out, before the stores are emptied. */
export type UnsavedWorkOwner = {
  churchId: string
  userId?: string
  schedules: Schedule[]
  activeScheduleId?: string
}

type UnsavedWork = {
  schedules: Schedule[]
  activeScheduleId?: string
  slides: StoredSlideRecord[]
}

const workKey = (churchId: string) => `unsaved-work:${churchId}`
const slideKey = ({ scheduleId, id }: StoredSlideRecord) => `${scheduleId}\u0000${id}`

/** An edit waiting to be sent, or a slide the server has never had. */
const isUnsaved = (record: StoredSlideRecord, userId?: string) => {
  if (record.deletedAt || record.syncState !== "pending") return false
  if (record.serverId) return !!record.resyncRequestedAt
  // A teammate's slide that is still uploading is theirs to finish.
  const upload = record.slide.pendingUpload
  return !upload || upload.ownerId === userId
}

/** Copies the owner's unsaved work aside. The caller then clears the slides. */
export const setAsideUnsavedWork = async (owner: UnsavedWorkOwner) => {
  const db = useIndexedDB()
  await db.transaction("rw", db.slides, db.cached, async () => {
    const guestIds = new Set(owner.schedules.filter(isGuestSchedule).map(({ _id }) => _id))
    const slides = (await db.slides.where("syncState").equals("pending").toArray()).filter(
      (record) => !guestIds.has(record.scheduleId) && isUnsaved(record, owner.userId)
    )
    const scheduleIds = new Set(slides.map(({ scheduleId }) => scheduleId))
    const schedules = owner.schedules.filter(
      ({ _id, updatedAt }) => !guestIds.has(_id) && (!updatedAt || scheduleIds.has(_id))
    )
    if (!slides.length && !schedules.length) return

    // A second window signing out must add to what the first one kept.
    const id = workKey(owner.churchId)
    const kept = ((await db.cached.get(id)) as any)?.content as UnsavedWork | undefined
    const now = new Date().toISOString()
    const content: UnsavedWork = {
      schedules: mergeObjectArray(JSON.parse(JSON.stringify(schedules)), kept?.schedules ?? []),
      activeScheduleId: owner.activeScheduleId ?? kept?.activeScheduleId,
      slides: [
        ...new Map([...(kept?.slides ?? []), ...slides].map((record) => [slideKey(record), record])).values(),
      ],
    }
    await db.cached.put({ id, content, createdAt: now, updatedAt: now } as any)
  })
}

/** Moves a church's kept slides back into place and returns what was kept. */
export const takeUnsavedWork = async (churchId: string): Promise<UnsavedWork | undefined> => {
  const db = useIndexedDB()
  return await db.transaction("rw", db.slides, db.cached, async () => {
    const id = workKey(churchId)
    const work = ((await db.cached.get(id)) as any)?.content as UnsavedWork | undefined
    if (!work) return undefined
    const current = await db.slides.bulkGet(
      work.slides.map((record) => [record.scheduleId, record.id] as [string, string])
    )
    // Another tab may already hold a newer edit of the same slide.
    await db.slides.bulkPut(
      work.slides.filter((record, index) => {
        const existing = current[index]
        return !existing || existing.syncState !== "pending" || existing.storedAt <= record.storedAt
      })
    )
    await db.cached.delete(id)
    return work
  })
}

export const useUnsavedWork = () => {
  const appStore = useAppStore()
  const authStore = useAuthStore()
  const toast = useToast()

  /** Call after sign-in, before the schedules are fetched and opened. */
  const restoreUnsavedWork = async () => {
    const churchId = authStore.user?.churchId
    if (!churchId) return
    try {
      const work = await takeUnsavedWork(churchId)
      if (!work) return

      appStore.setSchedules(mergeObjectArray(appStore.currentState.schedules, work.schedules))
      // Opening the schedule is what sends its new slides.
      const active = work.schedules.find(({ _id }) => _id === work.activeScheduleId) ?? work.schedules[0]
      if (active) appStore.setActiveSchedule(active)

      const count = work.slides.length
      if (!count) return
      const scheduleIds = new Set(work.slides.map(({ scheduleId }) => scheduleId))
      const names = work.schedules.filter(({ _id }) => scheduleIds.has(_id)).map(({ name }) => name)
      toast.add({
        id: "unsaved-work-restored",
        icon: "i-bx-check-circle",
        title: count === 1 ? "Your unsaved slide is back" : `Your ${count} unsaved slides are back`,
        description:
          names.length > 1
            ? `Open each schedule to finish saving: ${names.join(", ")}.`
            : names.length
              ? `In ${names[0]}.`
              : undefined,
        color: "primary",
        timeout: 10_000,
      })
    } catch (error) {
      console.error("Unable to restore unsaved slides:", error)
    }
  }

  return { restoreUnsavedWork }
}
