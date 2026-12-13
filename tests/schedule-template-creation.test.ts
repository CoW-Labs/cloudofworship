import { expect, it, vi } from "vitest"
import useScheduleTemplates from "~/composables/useScheduleTemplates"
import { appWideActions, slideLayoutTypes, slideTypes } from "~/utils/constants"
import type { Schedule } from "~/types"

const { appendActiveSlides } = vi.hoisted(() => ({ appendActiveSlides: vi.fn() }))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ appendActiveSlides }) }))
vi.mock("~/store/auth", () => ({ useAuthStore: () => ({ user: { _id: "user", churchId: "church" } }) }))
vi.mock("~/composables/useRealtimeSlides", () => ({ tabSessionId: "tab" }))

it("creates and saves plain schedule slides when the starter looks fail to load", async () => {
  const loadStarters = vi.fn().mockRejectedValue(new Error("Starter chunk unavailable"))
  const createSchedule = vi.fn(async (schedule: Schedule) => schedule)
  const batchCreateSlides = vi.fn(async () => ({ inserted: [] }))
  const capture = vi.fn()
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

  vi.stubGlobal("appWideActions", appWideActions)
  vi.stubGlobal("slideLayoutTypes", slideLayoutTypes)
  vi.stubGlobal("slideTypes", slideTypes)
  vi.stubGlobal("useToast", () => ({}))
  vi.stubGlobal("useSlideCreation", () => ({ createTextSlide: () => ({ id: "welcome", type: slideTypes.text }) }))
  vi.stubGlobal("useSongSetlist", () => ({}))
  vi.stubGlobal("useSubscription", () => ({ hasAccessToFeature: () => true }))
  vi.stubGlobal("useFeatureFlags", () => ({ checkFlag: () => true }))
  vi.stubGlobal("useTemplates", () => ({ loadStarters }))
  vi.stubGlobal("useSchedules", () => ({ createSchedule }))
  vi.stubGlobal("useSlides", () => ({ batchCreateSlides }))
  vi.stubGlobal("useObjectID", () => "schedule")
  vi.stubGlobal("useNuxtApp", () => ({}))
  vi.stubGlobal("useGlobalEmit", vi.fn())
  vi.stubGlobal("usePosthogCapture", capture)

  try {
    await expect(useScheduleTemplates().createScheduleFromTemplate({
      key: "test",
      label: "Sunday",
      description: "",
      image: "",
      looks: { text: "welcome" },
      slides: [{ type: "text", heading: "Welcome" }],
    })).resolves.toMatchObject({ _id: "schedule" })
    expect(loadStarters).toHaveBeenCalledOnce()
    expect(appendActiveSlides).toHaveBeenCalledWith([expect.objectContaining({
      name: "Welcome",
      contents: ["", "<h1>Welcome</h1>"],
    })])
    expect(batchCreateSlides).toHaveBeenCalledOnce()
    expect(capture).toHaveBeenCalledWith("SCHEDULE_CREATED_FROM_TEMPLATE", expect.objectContaining({ styled: false }))
  } finally {
    vi.unstubAllGlobals()
    warn.mockRestore()
  }
})
