import { afterEach, expect, it, vi } from "vitest"
import { effectScope, ref } from "vue"
import { usePillar, type PillarAddSlidesRequest } from "~/composables/usePillar"

vi.mock("~/store/app", () => ({ useAppStore: () => ({}) }))

afterEach(() => vi.unstubAllGlobals())

it("retries a failed schedule save before completing the draft", async () => {
  const writes = new Map<string, string>()
  const browserStorage = {
    getItem: (key: string) => writes.get(key) ?? null,
    setItem: (key: string, value: string) => writes.set(key, value),
    removeItem: (key: string) => writes.delete(key),
  }
  const saveSchedule = vi.fn()
    .mockImplementationOnce((_action: string, request: PillarAddSlidesRequest) =>
      request.done(new Error("Slide order save failed")))
    .mockImplementationOnce((_action: string, request: PillarAddSlidesRequest) => request.done())

  const position = { at: "start", label: "Start of the schedule" }
  const slide = { kind: "text", heading: "Welcome" }
  const preview = {
    type: "preview", draftId: "draft", version: 1,
    items: [{ opId: "welcome", kind: "slide", slide, position }],
  }
  const requests: string[] = []
  const fetch = vi.fn(async (path: string) => {
    requests.push(path)
    if (path === "/pillar/chats") return Response.json({ chatId: "chat" }, { status: 201 })
    if (path === "/pillar/chats/chat/messages") {
      return new Response(`data: ${JSON.stringify(preview)}\n\ndata: {"type":"done"}\n\n`)
    }
    if (path === "/pillar/drafts/draft/apply") {
      return Response.json({ songs: [], slides: [{ slideId: "welcome", slide, position }] })
    }
    if (path === "/pillar/drafts/draft/complete") return Response.json({ status: "applied" })
    throw new Error(`Unexpected test request: ${path}`)
  })
  vi.stubGlobal("fetch", fetch)
  vi.stubGlobal("localStorage", browserStorage)
  vi.stubGlobal("navigator", { onLine: true })
  vi.stubGlobal("appWideActions", { pillarAddSlides: "pillar-add-slides" })
  vi.stubGlobal("useRuntimeConfig", () => ({ public: { BASE_URL: "" } }))
  vi.stubGlobal("useAuthToken", () => ({ getToken: () => "test" }))
  vi.stubGlobal("useNuxtApp", () => ({ $emitter: { emit: saveSchedule } }))
  vi.stubGlobal("usePosthogCapture", vi.fn())

  const scope = effectScope()
  try {
    const pillar = scope.run(() => usePillar(ref("schedule")))!
    expect(await pillar.start()).toBe(true)
    await pillar.send("Add a welcome slide")
    await pillar.apply()
    expect(saveSchedule).toHaveBeenCalledOnce()
    expect(requests).not.toContain("/pillar/drafts/draft/complete")
    expect(pillar.preview.value?.draftId).toBe("draft")
    expect(pillar.notice.value).toContain("try again")
    expect(writes.size).toBe(1)

    await pillar.apply()
    expect(saveSchedule).toHaveBeenCalledTimes(2)
    expect(requests.filter((path) => path.endsWith("/complete"))).toHaveLength(1)
    expect(pillar.preview.value).toBeNull()
    expect(writes.size).toBe(0)
  } finally {
    scope.stop()
  }
})
