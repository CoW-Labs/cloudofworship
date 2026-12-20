import type { Slide } from "~/types"
import useIndexedDB, {
  type SlideSyncState,
  type StoredSlideRecord,
  type WorshipCloudDatabase,
} from "~/composables/useIndexedDB"
import { cloneDurableSlide } from "~/utils/durableSlide"
import { notifySlideDatabaseChanged } from "~/composables/useSlideDatabaseNotifications"

export type SlideWriteOptions = {
  syncState?: SlideSyncState | ((slide: Slide) => SlideSyncState)
  /**
   * Queue a pending write for replay by useSlideResync until a PUT confirms
   * it. Set for operator edits to server slides, so an edit is not lost when
   * the tab closes inside the 2s persist throttle, while its PUT is in
   * flight, or while the device is offline.
   */
  requestResync?: boolean | ((slide: Slide) => boolean)
  preservePending?: boolean | ((slide: Slide) => boolean)
}

export type ReplaceScheduleOptions = Omit<
  SlideWriteOptions,
  "preservePending"
> & {
  removeMissing?: boolean
  updatePendingOrder?: boolean
  preservePending?: boolean
}

export type ScheduleVerification = {
  complete: boolean
  expectedCount: number
  actualCount: number
  missingIds: string[]
  unexpectedIds: string[]
  mismatchedIds: string[]
}

export type GuestSlideConfirmation = {
  id: string
  localRevision: number
  serverId: string
  serverRev: number
  replayed: boolean
}

export interface SlideRepository {
  getSlide(scheduleId: string, slideId: string): Promise<Slide | undefined>
  getStoredSlide(
    scheduleId: string,
    slideId: string
  ): Promise<StoredSlideRecord | undefined>
  getScheduleSlides(scheduleId: string): Promise<Slide[]>
  /**
   * Records explicitly queued for replay: an edit to a server slide whose PUT
   * has not been confirmed yet, or whose PUT failed. Generic `pending` records
   * are intentionally excluded: older app versions used that state for every
   * local edit, including successful writes.
   */
  getPendingSlides(): Promise<StoredSlideRecord[]>
  markSlideSyncState(
    scheduleId: string,
    slideId: string,
    syncState: SlideSyncState,
    expectedLocalRevision?: number,
    serverRev?: number
  ): Promise<void>
  putSlide(slide: Slide, options?: SlideWriteOptions): Promise<void>
  putSlides(slides: readonly Slide[], options?: SlideWriteOptions): Promise<void>
  confirmGuestSlides(
    scheduleId: string,
    confirmations: readonly GuestSlideConfirmation[],
    owner: { churchId: string; userId: string; name: string }
  ): Promise<string[]>
  replacePendingSlide(
    slide: Slide,
    expectedLocalRevision: number
  ): Promise<boolean>
  replaceScheduleSlides(
    scheduleId: string,
    slides: readonly Slide[],
    options?: ReplaceScheduleOptions
  ): Promise<void>
  deleteSlide(scheduleId: string, slideId: string): Promise<void>
  deleteSlides(
    scheduleId: string,
    slideIds: readonly string[]
  ): Promise<void>
  clearAllSlides(keepScheduleIds?: ReadonlySet<string>): Promise<void>
  verifySchedule(
    scheduleId: string,
    expectedSlides: readonly Slide[]
  ): Promise<ScheduleVerification>
}

type SlideSanitizer = (slide: Slide) => Promise<Slide>

const isValidSlide = (slide: Slide | undefined | null): slide is Slide =>
  !!slide?.id && !!slide?.scheduleId

const resolveSyncState = (slide: Slide, options?: SlideWriteOptions) => {
  if (typeof options?.syncState === "function") {
    return options.syncState(slide)
  }
  if (options?.syncState) return options.syncState
  return slide._id ? "synced" : "pending"
}

const shouldPreservePending = (slide: Slide, options?: SlideWriteOptions) =>
  typeof options?.preservePending === "function"
    ? options.preservePending(slide)
    : options?.preservePending === true

const resolveRequestResync = (slide: Slide, options?: SlideWriteOptions) =>
  typeof options?.requestResync === "function"
    ? options.requestResync(slide)
    : !!options?.requestResync

export const createSlideRepository = (
  injectedDb?: WorshipCloudDatabase,
  sanitize: SlideSanitizer = cloneDurableSlide
): SlideRepository => {
  // Resolved per call, never captured. `useSlideRepository` is a module-level
  // singleton, so a connection captured once here would outlive itself: when
  // the browser closes the database under a backgrounded tab, every later
  // slide write on this instance throws DatabaseClosedError for the rest of
  // the session. `useIndexedDB()` hands back a reopened connection instead.
  const db = () => injectedDb ?? useIndexedDB()
  const prepareSlides = async (slides: readonly Slide[]) => {
    const unique = new Map<string, Slide>()
    slides.forEach((slide) => {
      if (!isValidSlide(slide)) return
      unique.set(`${slide.scheduleId}\u0000${slide.id}`, slide)
    })
    return await Promise.all([...unique.values()].map(sanitize))
  }

  const putPreparedSlides = async (
    prepared: Slide[],
    options?: SlideWriteOptions,
    expectedLocalRevision?: number
  ) => {
    if (!prepared.length) return false

    return await db().transaction("rw", db().slides, async () => {
      const keys = prepared.map(
        (slide) => [slide.scheduleId, slide.id] as [string, string]
      )
      const existing = await db().slides.bulkGet(keys)
      const storedAt = new Date().toISOString()
      const records: StoredSlideRecord[] = []
      prepared.forEach((slide, index) => {
        const previous = existing[index]
        if (
          expectedLocalRevision !== undefined &&
          (previous?.localRevision !== expectedLocalRevision ||
            !previous?.resyncRequestedAt)
        )
          return
        if (
          previous?.resyncRequestedAt &&
          shouldPreservePending(slide, options)
        )
          return

        const syncState = resolveSyncState(slide, options)
        records.push({
          scheduleId: slide.scheduleId,
          id: slide.id,
          index: Number.isFinite(slide.index) ? slide.index : 0,
          serverId: slide._id,
          updatedAt: slide.updatedAt,
          localRevision: (previous?.localRevision || 0) + 1,
          syncState,
          // A newer local edit must not erase a retry marker left by an older
          // failed request. A confirmed server/realtime write clears it.
          resyncRequestedAt:
            syncState === "pending"
              ? previous?.resyncRequestedAt ||
                (resolveRequestResync(slide, options) ? storedAt : null)
              : null,
          storedAt,
          deletedAt: null,
          slide,
        })
      })
      if (!records.length) return false
      await db().slides.bulkPut(records)
      return true
    })
  }

  return {
    async getStoredSlide(scheduleId, slideId) {
      if (!scheduleId || !slideId) return undefined
      return await db().slides.get([scheduleId, slideId])
    },

    async getSlide(scheduleId, slideId) {
      if (!scheduleId || !slideId) return undefined
      return (await db().slides.get([scheduleId, slideId]))?.slide
    },

    async getScheduleSlides(scheduleId) {
      if (!scheduleId) return []
      const records = await db().slides
        .where("scheduleId")
        .equals(scheduleId)
        .sortBy("index")
      return records
        .filter((record) => !record.deletedAt)
        .map((record) => record.slide)
    },

    async getPendingSlides() {
      const records = await db().slides
        .where("syncState")
        .equals("pending")
        .toArray()
      return records.filter(
        (record) => !record.deletedAt && !!record.resyncRequestedAt
      )
    },

    async markSlideSyncState(
      scheduleId,
      slideId,
      syncState,
      expectedLocalRevision,
      serverRev
    ) {
      if (!scheduleId || !slideId) return
      await db().transaction("rw", db().slides, async () => {
        const record = await db().slides.get([scheduleId, slideId])
        if (!record) return
        // The caller read `localRevision` before an await. A newer revision
        // means the operator edited the slide while the request was in flight,
        // so stamping "synced" here would mark unsent edits as delivered.
        if (
          expectedLocalRevision !== undefined &&
          record.localRevision !== expectedLocalRevision
        ) {
          return
        }
        await db().slides.put({
          ...record,
          slide:
            serverRev === undefined
              ? record.slide
              : { ...record.slide, rev: serverRev },
          syncState,
          resyncRequestedAt:
            syncState === "pending" ? new Date().toISOString() : null,
        })
      })
    },

    async putSlide(slide, options) {
      if (!isValidSlide(slide)) return
      await putPreparedSlides([await sanitize(slide)], options)
    },

    async putSlides(slides, options) {
      await putPreparedSlides(await prepareSlides(slides), options)
    },

    async confirmGuestSlides(scheduleId, confirmations, owner) {
      const slides = db().slides
      return db().transaction("rw", slides, async () => {
        const keys = confirmations.map(({ id }) => [scheduleId, id] as [string, string])
        const existing = await slides.bulkGet(keys)
        const removed: string[] = []
        const updates: StoredSlideRecord[] = []
        const now = new Date().toISOString()
        for (const [index, confirmation] of confirmations.entries()) {
          const current = existing[index]
          if (!current || current.deletedAt) {
            removed.push(confirmation.serverId)
            continue
          }
          if (current.serverId) continue

          // Keep edits made while the POST was in flight. A duplicate response
          // can also refer to an earlier local draft, so replay the current copy.
          const needsSave = confirmation.replayed || current.localRevision !== confirmation.localRevision
          const slide = {
            ...current.slide,
            _id: confirmation.serverId,
            rev: confirmation.serverRev,
            churchId: owner.churchId,
            userId: owner.userId,
          }
          if (slide.pendingUpload) {
            slide.pendingUpload = {
              ...slide.pendingUpload,
              state: "device-only",
              ownerId: owner.userId,
              ownerName: owner.name,
            }
          }
          updates.push({
            ...current,
            slide,
            serverId: confirmation.serverId,
            localRevision: current.localRevision + 1,
            storedAt: now,
            syncState: needsSave ? "pending" : "synced",
            resyncRequestedAt: needsSave ? now : null,
          })
        }
        if (updates.length) await slides.bulkPut(updates)
        return removed
      })
    },

    async replacePendingSlide(slide, expectedLocalRevision) {
      if (!isValidSlide(slide)) return false
      return await putPreparedSlides(
        [await sanitize(slide)],
        { syncState: "synced" },
        expectedLocalRevision
      )
    },

    async replaceScheduleSlides(scheduleId, slides, options = {}) {
      if (!scheduleId) return
      const prepared = (await prepareSlides(slides)).filter(
        (slide) => slide.scheduleId === scheduleId
      )

      await db().transaction("rw", db().slides, async () => {
        const existing = await db().slides
          .where("scheduleId")
          .equals(scheduleId)
          .toArray()
        const existingById = new Map(
          existing.map((record) => [record.id, record] as const)
        )
        const storedAt = new Date().toISOString()
        const records: StoredSlideRecord[] = prepared.map((slide) => {
          const previous = existingById.get(slide.id)
          // An edit queued for replay is the only local server-backed record
          // that may override a fetched snapshot. Preserve it until replay
          // succeeds; generic legacy `pending` records do not get this
          // protection.
          if (
            previous?.resyncRequestedAt &&
            options.preservePending !== false
          ) {
            return options.updatePendingOrder
              ? {
                  ...previous,
                  index: slide.index,
                  slide: { ...previous.slide, index: slide.index },
                }
              : previous
          }
          const syncState = resolveSyncState(slide, options)
          return {
            scheduleId,
            id: slide.id,
            index: Number.isFinite(slide.index) ? slide.index : 0,
            serverId: slide._id,
            updatedAt: slide.updatedAt,
            localRevision: (previous?.localRevision || 0) + 1,
            syncState,
            resyncRequestedAt:
              syncState === "pending"
                ? previous?.resyncRequestedAt || null
                : null,
            storedAt,
            deletedAt: null,
            slide,
          }
        })

        if (records.length) await db().slides.bulkPut(records)

        if (options.removeMissing) {
          const incomingIds = new Set(records.map((record) => record.id))
          const staleKeys = existing
            .filter(
              (record) =>
                !incomingIds.has(record.id) &&
                !(options.preservePending !== false &&
                  record.syncState === "pending")
            )
            .map(
              (record) => [record.scheduleId, record.id] as [string, string]
            )
          if (staleKeys.length) await db().slides.bulkDelete(staleKeys)
        }
      })
    },

    async deleteSlide(scheduleId, slideId) {
      if (!scheduleId || !slideId) return
      await db().slides.delete([scheduleId, slideId])
    },

    async deleteSlides(scheduleId, slideIds) {
      if (!scheduleId || !slideIds.length) return
      await db().slides.bulkDelete(
        [...new Set(slideIds)].map(
          (slideId) => [scheduleId, slideId] as [string, string]
        )
      )
    },

    async clearAllSlides(keepScheduleIds) {
      await db().transaction(
        "rw",
        db().slides,
        db().slideOutbox,
        db().liveProjection,
        async () => {
          if (keepScheduleIds?.size) {
            await db().slides.filter(({ scheduleId }) => !keepScheduleIds.has(scheduleId)).delete()
          } else {
            await db().slides.clear()
          }
          await db().slideOutbox.clear()
          await db().liveProjection.clear()
        }
      )
    },

    async verifySchedule(scheduleId, expectedSlides) {
      const expected = (await prepareSlides(expectedSlides)).filter(
        (slide) => slide.scheduleId === scheduleId
      )
      const expectedById = new Map(expected.map((slide) => [slide.id, slide]))
      const expectedIds = new Set(expectedById.keys())
      const actual = await db().slides
        .where("scheduleId")
        .equals(scheduleId)
        .toArray()
      const actualIds = new Set(
        actual.filter((record) => !record.deletedAt).map((record) => record.id)
      )
      const missingIds = [...expectedIds].filter((id) => !actualIds.has(id))
      const unexpectedIds = [...actualIds].filter((id) => !expectedIds.has(id))
      const mismatchedIds = actual
        .filter((record) => {
          const expectedSlide = expectedById.get(record.id)
          return (
            expectedSlide &&
            JSON.stringify(record.slide) !== JSON.stringify(expectedSlide)
          )
        })
        .map((record) => record.id)

      return {
        complete:
          missingIds.length === 0 &&
          unexpectedIds.length === 0 &&
          mismatchedIds.length === 0,
        expectedCount: expectedIds.size,
        actualCount: actualIds.size,
        missingIds,
        unexpectedIds,
        mismatchedIds,
      }
    },
  }
}

let repositoryInstance: SlideRepository | null = null
let shadowWriteTail: Promise<void> = Promise.resolve()
const pendingSlidePuts = new Map<
  string,
  {
    slide: Slide
    syncState: SlideSyncState
    requestResync: boolean
    preservePending: boolean
  }
>()
let pendingSlidePutTimer: ReturnType<typeof setTimeout> | null = null

export const useSlideRepository = () => {
  if (!repositoryInstance) repositoryInstance = createSlideRepository()
  return repositoryInstance
}

/**
 * Preserve mutation order without making UI actions await storage. A rejected
 * shadow write is logged and the queue continues, while Pinia/localStorage
 * remains the rollback source during this migration stage.
 */
export const enqueueSlideShadowWrite = (
  label: string,
  operation: (repository: SlideRepository) => Promise<void>
) => {
  shadowWriteTail = shadowWriteTail
    .then(async () => {
      await operation(useSlideRepository())
      notifySlideDatabaseChanged()
    })
    .catch((error) => {
      console.error(`Slide shadow write failed (${label}):`, error)
    })
  return shadowWriteTail
}

const shadowKey = (scheduleId: string, slideId: string) =>
  `${scheduleId}\u0000${slideId}`

const flushPendingSlidePuts = () => {
  if (pendingSlidePutTimer) clearTimeout(pendingSlidePutTimer)
  pendingSlidePutTimer = null
  if (!pendingSlidePuts.size) return

  const batch = [...pendingSlidePuts.values()]
  pendingSlidePuts.clear()
  const entries = new Map(
    batch.map((entry) => [
      shadowKey(entry.slide.scheduleId, entry.slide.id),
      entry,
    ])
  )
  const entryFor = (slide: Slide) =>
    entries.get(shadowKey(slide.scheduleId, slide.id))
  enqueueSlideShadowWrite("coalesced slide edits", (repository) =>
    repository.putSlides(
      batch.map(({ slide }) => slide),
      {
        syncState: (slide) => entryFor(slide)?.syncState || "pending",
        requestResync: (slide) => !!entryFor(slide)?.requestResync,
        preservePending: (slide) => !!entryFor(slide)?.preservePending,
      }
    )
  )
}

/** Coalesce high-frequency editor/realtime changes into one batch. */
export const enqueueCoalescedSlideShadowPut = (
  slide: Slide,
  options: SlideWriteOptions = {},
  intervalMs = 500
) => {
  if (!isValidSlide(slide)) return
  const key = shadowKey(slide.scheduleId, slide.id)
  const syncState = resolveSyncState(slide, options)
  const preservePending = shouldPreservePending(slide, options)
  if (preservePending && pendingSlidePuts.get(key)?.requestResync) return
  pendingSlidePuts.set(key, {
    slide,
    syncState,
    preservePending,
    // A later pending write coalesced over an edit must not drop that edit's
    // replay request before it reaches the database.
    requestResync:
      resolveRequestResync(slide, options) ||
      (syncState === "pending" && !!pendingSlidePuts.get(key)?.requestResync),
  })
  if (!pendingSlidePutTimer) {
    pendingSlidePutTimer = setTimeout(flushPendingSlidePuts, intervalMs)
  }
}

export const getPendingSlideDraft = async (
  scheduleId: string,
  slideId: string
) => {
  const key = shadowKey(scheduleId, slideId)
  const coalescedDraft = () => {
    const entry = pendingSlidePuts.get(key)
    return entry?.requestResync ? entry.slide : undefined
  }
  const pending = coalescedDraft()
  if (pending) return pending
  // A draft can be between the coalescer and IndexedDB.
  await shadowWriteTail
  const stored = await useSlideRepository().getStoredSlide(scheduleId, slideId)
  return (
    coalescedDraft() ?? (stored?.resyncRequestedAt ? stored.slide : undefined)
  )
}

export const cancelPendingSlideShadowPut = (
  scheduleId: string,
  slideId: string
) => {
  pendingSlidePuts.delete(shadowKey(scheduleId, slideId))
}

export const cancelPendingScheduleShadowPuts = (scheduleId: string) => {
  for (const [key, pending] of pendingSlidePuts) {
    if (pending.slide.scheduleId === scheduleId) pendingSlidePuts.delete(key)
  }
}

export const cancelAllPendingSlideShadowPuts = () => {
  pendingSlidePuts.clear()
  if (pendingSlidePutTimer) clearTimeout(pendingSlidePutTimer)
  pendingSlidePutTimer = null
}

export const flushSlideShadowWrites = async () => {
  flushPendingSlidePuts()
  await shadowWriteTail
}

export default useSlideRepository
