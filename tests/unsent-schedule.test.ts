import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Schedule } from "~/types"

const store = vi.hoisted(() => ({
  currentState: { schedules: [] as any[], activeSchedule: undefined as any },
  setLastSynced: vi.fn(),
  setActiveSchedule(schedule: any) {
    this.currentState.activeSchedule = schedule
    const index = this.currentState.schedules.findIndex((s) => s._id === schedule._id)
    if (index < 0) this.currentState.schedules.push(schedule)
    else this.currentState.schedules.splice(index, 1, schedule)
  },
  setSchedules(schedules: any[]) {
    this.currentState.schedules = schedules
  },
}))
vi.mock("~/store/app", () => ({ useAppStore: () => store }))
vi.mock("~/store/auth", () => ({ useAuthStore: () => ({ user: { churchId: "church" } }) }))
vi.mock("~/utils/mediaTransport", () => ({
  isSessionMediaUrl: () => false,
  toTransportSafeSlide: async (slide: unknown) => slide,
}))
vi.mock("~/composables/useSlideRepository", () => ({ enqueueSlideShadowWrite: vi.fn() }))
vi.mock("~/composables/useSlidePairs", () => ({ projectLiveSlide: vi.fn() }))

import useSchedules from "~/composables/useSchedules"
import useSlides from "~/composables/useSlides"

const isGuestSchedule = (s?: Partial<Schedule>) => !!s?._id && !s.churchId && !s.updatedAt
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  _id: "one", name: "Sunday", authorId: "user", editorIds: [], churchId: "church", ...over,
})
const saved = (s: Schedule) => ({ ...s, lastUpdated: "2026-12-27", updatedAt: "2026-12-27" })
const ok = (data: unknown) => ({ data: { value: data }, error: { value: null } })
const fail = (error: unknown) => ({ data: { value: null }, error: { value: error } })

const api = vi.fn()
const toast = vi.fn()
const paths = () => api.mock.calls.map(([path, options]) => `${options.method} ${path}`)

beforeEach(() => {
  api.mockReset()
  toast.mockReset()
  store.currentState.schedules = []
  store.currentState.activeSchedule = undefined
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.stubGlobal("ref", (value: unknown) => ({ value }))
  vi.stubGlobal("useToast", () => ({ add: toast }))
  vi.stubGlobal("useApiSync", () => ({ value: true }))
  vi.stubGlobal("useGuestMode", () => ({ isGuest: { value: false } }))
  vi.stubGlobal("useSubscription", () => ({ requireSlideAccess: () => true }))
  vi.stubGlobal("useLiveOutputControl", () => ({}))
  vi.stubGlobal("useSlideMediaCache", () => ({}))
  vi.stubGlobal("isGuestSchedule", isGuestSchedule)
  vi.stubGlobal("isUnsentSchedule", (s?: Schedule) => !!s?._id && !s.lastUpdated && !isGuestSchedule(s))
  vi.stubGlobal("useSchedules", useSchedules)
  vi.stubGlobal("useAPIFetch", api)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("a schedule the server never had", () => {
  it("is sent before the slides added to it", async () => {
    store.setActiveSchedule(schedule())
    api.mockImplementation(async (path: string, { body }: any) =>
      path.endsWith("/batch") ? ok(body) : ok(saved(body))
    )
    const { inserted } = await useSlides().batchCreateSlides([{ id: "slide" } as any])
    expect(paths()).toEqual([
      "POST /church/church/schedules",
      "POST /church/church/schedules/one/slides/batch",
    ])
    expect(inserted).toHaveLength(1)
    expect(store.currentState.activeSchedule.lastUpdated).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()
  })

  it("does not send slides after the schedule is refused, and says why", async () => {
    store.setActiveSchedule(schedule())
    api.mockResolvedValue(fail({ data: { message: "Your plan includes 5 schedules." } }))
    expect(await useSlides().createSlide({ id: "slide" } as any)).toBeNull()
    expect(paths()).toEqual(["POST /church/church/schedules"])
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: "Your plan includes 5 schedules." })
    )
  })

  it("is created once when opening it and adding a slide overlap", async () => {
    const local = schedule()
    store.setActiveSchedule(local)
    let answer!: (value: unknown) => void
    api.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const { createSchedule, ensureScheduleSent } = useSchedules()
    const both = Promise.all([createSchedule(local), ensureScheduleSent(local)])
    answer(ok(saved(local)))
    await both
    expect(api).toHaveBeenCalledOnce()
  })

  it("is tried again after a failed create", async () => {
    const local = schedule()
    store.setActiveSchedule(local)
    api.mockResolvedValueOnce(fail(new Error("Failed to fetch"))).mockResolvedValueOnce(ok(saved(local)))
    const { createSchedule, ensureScheduleSent } = useSchedules()
    expect(await createSchedule(local)).toBeNull()
    await ensureScheduleSent(local)
    expect(store.currentState.schedules[0].lastUpdated).toBeTruthy()
  })

  it("leaves the operator where they are, and keeps a rename and a delete made meanwhile", async () => {
    const other = saved(schedule({ _id: "two" }))
    const local = schedule()
    for (const change of ["rename", "delete"]) {
      store.currentState.schedules = [local, other]
      store.currentState.activeSchedule = other
      api.mockImplementationOnce(async () => {
        store.setSchedules(change === "rename" ? [{ ...local, name: "Easter" }, other] : [other])
        return ok(saved(local))
      })
      await useSchedules().createSchedule(local)
      expect(store.currentState.activeSchedule._id).toBe("two")
      const kept = store.currentState.schedules.find((s) => s._id === "one")
      if (change === "rename") expect(kept).toMatchObject({ name: "Easter", lastUpdated: "2026-12-27" })
      else expect(kept).toBeUndefined()
    }
  })

  it("sends a rename the server missed because its first reply was lost", async () => {
    const local = schedule({ name: "Easter" })
    store.setActiveSchedule(local)
    api.mockResolvedValue(ok(saved(schedule())))
    await useSchedules().ensureScheduleSent(local)
    expect(paths()).toEqual(["POST /church/church/schedules", "PUT /church/church/schedules/one"])
    expect(api.mock.calls[1]![1].body).toEqual({ name: "Easter" })
    expect(store.currentState.activeSchedule.name).toBe("Easter")
  })

  it("keeps a rename on the device when it still can't be sent", async () => {
    store.setActiveSchedule(schedule({ name: "Easter", updatedAt: "2026-12-27" }))
    api.mockResolvedValue(fail(new Error("Failed to fetch")))
    expect(await useSchedules().updateSchedule("one", { name: "Easter" })).toEqual({ status: "queued" })
    expect(paths()).toEqual(["POST /church/church/schedules"])
  })
})

it("never recreates a schedule the server has had, which a teammate may have deleted", async () => {
  store.setActiveSchedule(saved(schedule()))
  api.mockResolvedValue(fail({ statusCode: 404, message: "Schedule not found" }))
  await useSlides().batchCreateSlides([{ id: "slide" } as any])
  expect(paths()).toEqual(["POST /church/church/schedules/one/slides/batch"])
})
