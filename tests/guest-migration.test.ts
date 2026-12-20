import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ref, type Ref } from "vue"
import type { GuestRecord } from "~/composables/useGuestMode"
import type { GuestSlideConfirmation } from "~/composables/useSlideRepository"
import type { Schedule, Slide } from "~/types"

const mocks = vi.hoisted(() => ({
  app: {} as any,
  auth: {} as any,
  api: vi.fn(),
  toast: vi.fn(),
  claim: vi.fn(),
  local: new Map<string, Slide>(),
  confirm: vi.fn(),
  guestMode: vi.fn(),
}))

vi.mock("~/store/app", () => ({ useAppStore: () => mocks.app }))
vi.mock("~/store/auth", () => ({ useAuthStore: () => mocks.auth }))
vi.mock("~/composables/useGuestMode", () => ({
  isGuestSchedule: (schedule?: Schedule) => !!schedule && !schedule.churchId && !schedule.updatedAt,
}))
vi.mock("~/composables/useSlideRepository", () => ({
  flushSlideShadowWrites: async () => {},
  useSlideRepository: () => ({
    getScheduleSlides: async (scheduleId: string) =>
      [...mocks.local.values()].filter((slide) => slide.scheduleId === scheduleId),
    getSlide: async (_scheduleId: string, id: string) => mocks.local.get(id),
    getStoredSlide: async (_scheduleId: string, id: string) => {
      const slide = mocks.local.get(id)
      return slide && { id, slide, serverId: slide._id, localRevision: 1 }
    },
    confirmGuestSlides: async (scheduleId: string, confirmations: GuestSlideConfirmation[]) => {
      mocks.confirm(scheduleId, confirmations)
      for (const { id, serverId, serverRev } of confirmations) {
        mocks.local.set(id, { ...mocks.local.get(id)!, _id: serverId, rev: serverRev })
      }
      return []
    },
    putSlide: async (slide: Slide) => { mocks.local.set(slide.id, slide) },
  }),
}))
vi.mock("~/utils/mediaTransport", () => ({ toTransportSafeSlide: async (slide: Slide) => slide }))

import { useGuestMigration } from "~/composables/useGuestMigration"

const draft = { _id: "schedule", name: "Sunday" } as Schedule
const server = { ...draft, churchId: "church", updatedAt: "2026-03-02" }
const blankSlide = { id: "slide", scheduleId: draft._id, index: 0, name: "Welcome" } as Slide
const response = (value: unknown) => ({ data: { value }, error: { value: null } })
const failed = { data: { value: null }, error: { value: { message: "Timed out" } } }
let record: Ref<GuestRecord | null>

beforeEach(() => {
  vi.resetAllMocks()
  mocks.local.clear()
  record = ref({ source: "url", startedAt: "2026-03-01" })
  mocks.auth = { user: { _id: "user", churchId: "church", createdAt: "2026-03-02" } }
  mocks.app = {
    currentState: { schedules: [{ ...draft }], activeSchedule: draft },
    setSchedules: (schedules: Schedule[]) => { mocks.app.currentState.schedules = schedules },
  }
  mocks.guestMode.mockReturnValue({
    record,
    updateRecord: (patch: Partial<GuestRecord>) => { record.value = { ...record.value!, ...patch } },
    endGuest: () => { record.value = null },
  })
  const states = new Map()
  vi.stubGlobal("useState", (key: string, create: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(create()))
    return states.get(key)
  })
  vi.stubGlobal("useGuestMode", mocks.guestMode)
  vi.stubGlobal("useAPIFetch", mocks.api)
  vi.stubGlobal("useToast", () => ({ add: mocks.toast, remove: vi.fn() }))
  vi.stubGlobal("usePosthogCapture", vi.fn())
  vi.stubGlobal("useGlobalEmit", vi.fn())
  vi.stubGlobal("useSongs", () => ({ claimSong: mocks.claim }))
  vi.stubGlobal("useSong", async (song: unknown) => song)
  vi.stubGlobal("useSlideCreation", () => ({
    createSongSlide: (song: { title: string }) => ({ ...blankSlide, name: song.title }),
  }))
})

afterEach(() => vi.unstubAllGlobals())

it("resumes a saved schedule after slide upload fails and adopts the slides once", async () => {
  mocks.local.set(blankSlide.id, blankSlide)
  mocks.api
    .mockResolvedValueOnce(response(server))
    .mockResolvedValueOnce(failed)
    .mockResolvedValueOnce(response(server))
    .mockResolvedValueOnce(response({ inserted: [], duplicateIds: [blankSlide.id] }))
    .mockResolvedValueOnce(response([{ ...blankSlide, _id: blankSlide.id, rev: 2 }]))

  useGuestMigration().resumeIfNeeded()
  await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ id: "guest-transfer-retry" })))
  expect(mocks.app.currentState.schedules[0]).toEqual(draft)

  // Create a new composable, as happens after the operator returns to the app.
  useGuestMigration().resumeIfNeeded()
  await vi.waitFor(() => expect(record.value).toBeNull())
  expect(mocks.app.currentState.schedules[0]).toEqual(server)
  expect(mocks.local.get(blankSlide.id)).toMatchObject({ _id: blankSlide.id, rev: 2 })
  expect(mocks.confirm).toHaveBeenCalledWith(draft._id, [
    expect.objectContaining({ serverRev: 2, replayed: true }),
  ])
  expect(mocks.api.mock.calls.every(([, options]) => options.timeout === 15_000 && options.queueOffline === false)).toBe(true)
})

it("keeps local schedules and slides when an existing account declines transfer", () => {
  mocks.auth.user.createdAt = "2025-01-01"
  mocks.local.set(blankSlide.id, blankSlide)
  const offer = useGuestMigration()
  offer.resumeIfNeeded()
  mocks.toast.mock.lastCall![0].actions[1].click()

  expect(mocks.api).not.toHaveBeenCalled()
  expect(record.value).not.toBeNull()
  expect(mocks.local.get(blankSlide.id)).toEqual(blankSlide)
  expect(mocks.app.currentState.schedules[0]).toEqual(draft)
})

it("retries a held song after a failed claim and adds it to the intended schedule", async () => {
  record.value = { ...record.value!, heldSongId: "song", heldSongScheduleId: draft._id, heldSongSlideId: "song-slide" }
  mocks.claim.mockResolvedValueOnce(null).mockResolvedValueOnce({ _id: "song", title: "Grace" })
  mocks.api.mockResolvedValueOnce(response(server)).mockResolvedValueOnce(
    response([{ ...blankSlide, id: "song-slide", _id: "song-slide" }])
  )

  const migration = useGuestMigration()
  migration.resumeIfNeeded()
  await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ id: "guest-transfer-retry" })))
  expect(record.value?.heldSongId).toBe("song")

  migration.resumeIfNeeded()
  await vi.waitFor(() => expect(record.value).toBeNull())
  expect(mocks.api).toHaveBeenCalledTimes(2)
  expect(mocks.api.mock.lastCall![1].body).toEqual([
    expect.objectContaining({ id: "song-slide", name: "Grace", scheduleId: draft._id }),
  ])
})
