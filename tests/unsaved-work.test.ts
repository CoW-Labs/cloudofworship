import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import useIndexedDB from "~/composables/useIndexedDB"
import { isGuestSchedule } from "~/composables/useGuestMode"
import { flushSlideShadowWrites, enqueueCoalescedSlideShadowPut, useSlideRepository } from "~/composables/useSlideRepository"
import { setAsideUnsavedWork, takeUnsavedWork, useUnsavedWork } from "~/composables/useUnsavedWork"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import type { Schedule, Slide } from "~/types"

// The stores read this Nuxt auto-import as their modules load.
vi.hoisted(() => vi.stubGlobal("piniaPluginPersistedstate", { localStorage: () => undefined }))
vi.mock("posthog-js", () => ({ default: { capture: vi.fn(), reset: vi.fn() } }))
vi.mock("~/utils/posthogIdentity", () => ({ identifyPosthogUser: vi.fn() }))

const schedule = (id: string, overrides: Partial<Schedule> = {}) =>
  ({ _id: id, name: id, churchId: "church-1", updatedAt: "2026-12-25", ...overrides }) as Schedule
const slide = (id: string, scheduleId: string, overrides: Partial<Slide> = {}) =>
  ({ id, scheduleId, index: 0, name: id, type: "text", layout: "full_text", userId: "user-1", churchId: "church-1", contents: [id], ...overrides }) as Slide

const toast = vi.fn()

const signIn = (churchId = "church-1") => {
  const auth = useAuthStore()
  auth.user = { _id: "user-1", churchId } as any
  return auth
}

const finishSignOut = async () => {
  await vi.advanceTimersByTimeAsync(1000)
  vi.useRealTimers()
  await flushSlideShadowWrites()
}

const storedIds = async () => (await useIndexedDB().slides.toArray()).map(({ id }) => id).sort()

beforeEach(async () => {
  vi.useRealTimers()
  await Promise.all(useIndexedDB().tables.map((table) => table.clear()))
  toast.mockClear()
  vi.restoreAllMocks()
  vi.stubGlobal("isGuestSchedule", isGuestSchedule)
  vi.stubGlobal("useTauri", () => ({ isTauri: true }))
  vi.stubGlobal("navigateTo", vi.fn())
  vi.stubGlobal("usePosthogCapture", vi.fn())
  vi.stubGlobal("useToast", () => ({ add: toast }))
  setActivePinia(createPinia())
})

/** One saved slide, one edit waiting to be sent and one slide never sent. */
const seed = async () => {
  signIn()
  const app = useAppStore()
  app.setSchedules([schedule("sunday"), schedule("midweek")])
  app.setActiveSchedule(schedule("sunday"))
  const repository = useSlideRepository()
  await repository.putSlide(slide("saved", "sunday", { _id: "s1" }))
  await repository.putSlide(slide("edited", "sunday", { _id: "s2" }), { syncState: "pending", requestResync: true })
  await repository.putSlide(slide("new", "sunday"))
}

describe("signing out", () => {
  it("keeps unsaved slides when the session ends by itself, and restores them at the next sign-in", async () => {
    await seed()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    // Typed just before the session ended, so still waiting to be written.
    enqueueCoalescedSlideShadowPut(slide("last-second", "sunday"))
    useAuthStore().signOut({ unexpected: true })
    // The other requests in flight fail with the same 401.
    useAuthStore().signOut({ unexpected: true })
    await finishSignOut()

    expect(await storedIds()).toEqual([])
    expect(useAppStore().currentState.schedules).toEqual([])

    signIn()
    await useUnsavedWork().restoreUnsavedWork()
    expect(await storedIds()).toEqual(["edited", "last-second", "new"])
    expect((await useSlideRepository().getPendingSlides()).map(({ id }) => id)).toEqual(["edited"])
    expect(useAppStore().currentState.activeSchedule?._id).toBe("sunday")
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Your 3 unsaved slides are back", description: "In sunday." })
    )

    toast.mockClear()
    await useUnsavedWork().restoreUnsavedWork()
    expect(toast).not.toHaveBeenCalled()
  })

  it("commits the text box being typed in while the church is still known", async () => {
    await seed()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const blur = vi.fn(() => {
      expect(useAuthStore().user?.churchId).toBe("church-1")
      enqueueCoalescedSlideShadowPut(slide("typing", "sunday", { contents: ["Mid-sentence"] }))
    })
    vi.stubGlobal("document", { activeElement: { blur } })
    useAuthStore().signOut({ unexpected: true })
    vi.stubGlobal("document", undefined)
    await finishSignOut()
    const kept = (await takeUnsavedWork("church-1"))?.slides.map(({ id }) => id)
    expect(kept).toContain("typing")
  })

  it("clears everything when the person chooses to sign out", async () => {
    await seed()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    useAuthStore().signOut()
    await finishSignOut()
    expect(await storedIds()).toEqual([])
    expect(await takeUnsavedWork("church-1")).toBeUndefined()
  })

  it("does not show one church's slides to another", async () => {
    await seed()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    useAuthStore().signOut({ unexpected: true })
    await finishSignOut()

    signIn("church-2")
    await useUnsavedWork().restoreUnsavedWork()
    expect(await storedIds()).toEqual([])
    expect(useAppStore().currentState.schedules).toEqual([])
    expect((await takeUnsavedWork("church-1"))?.slides).toHaveLength(2)
  })

  it("leaves the slides in place if they cannot be set aside", async () => {
    await seed()
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const put = vi.spyOn(useIndexedDB().cached, "put").mockRejectedValue(new Error("full"))
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    useAuthStore().signOut({ unexpected: true })
    await finishSignOut()
    put.mockRestore()
    expect(error).toHaveBeenCalled()
    expect(await storedIds()).toEqual(["edited", "new", "saved"])
  })
})

describe("setting work aside", () => {
  const owner = (schedules: Schedule[]) => ({ churchId: "church-1", userId: "user-1", schedules })

  it("keeps schedules the server never received, and leaves guest and teammates' slides alone", async () => {
    const repository = useSlideRepository()
    await repository.putSlides([
      slide("guest", "guest-draft"),
      slide("theirs", "sunday", { pendingUpload: { state: "uploading", ownerId: "user-2" } as any }),
    ])
    await setAsideUnsavedWork(
      owner([
        schedule("sunday"),
        schedule("offline", { updatedAt: undefined }),
        schedule("guest-draft", { churchId: "", updatedAt: undefined }),
      ])
    )
    const work = await takeUnsavedWork("church-1")
    expect(work?.schedules.map(({ _id }) => _id)).toEqual(["offline"])
    expect(work?.slides).toEqual([])
  })

  it("adds to what an earlier sign-out kept, and never replaces a newer edit", async () => {
    const repository = useSlideRepository()
    await repository.putSlide(slide("one", "sunday"))
    await setAsideUnsavedWork(owner([schedule("sunday")]))
    await repository.clearAllSlides()
    await repository.putSlide(slide("two", "midweek"))
    await setAsideUnsavedWork(owner([schedule("midweek")]))
    await repository.clearAllSlides()

    await new Promise((resolve) => setTimeout(resolve, 5))
    await repository.putSlide(slide("one", "sunday", { contents: ["Newer"] }))
    const work = await takeUnsavedWork("church-1")
    expect(work?.schedules.map(({ _id }) => _id).sort()).toEqual(["midweek", "sunday"])
    expect(await storedIds()).toEqual(["one", "two"])
    expect((await repository.getSlide("sunday", "one"))?.contents).toEqual(["Newer"])
  })
})
