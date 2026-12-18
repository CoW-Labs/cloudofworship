import { afterEach, expect, it, vi } from "vitest"
import { effectScope, ref } from "vue"
import { usePillar, type PillarAddSlidesRequest } from "~/composables/usePillar"

vi.mock("~/store/app", () => ({ useAppStore: () => ({}) }))

afterEach(() => vi.unstubAllGlobals())

const position = { at: "start", label: "Start of the schedule" }
const slide = { kind: "text", heading: "Welcome" }
const previewEvent = (version = 1) => ({
  type: "preview",
  draftId: "draft",
  version,
  items: [{ opId: "welcome", kind: "slide", slide, position }],
})
const stream = (...events: object[]) => new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""))
const done = { type: "done" }
const applied = () => Response.json({ songs: [], slides: [{ slideId: "welcome", slide, position }] })
const stale = (version: number) =>
  Response.json({ code: "DRAFT_STALE", message: "The schedule changed.", version, preview: previewEvent(version) }, { status: 409 })

/**
 * A Pillar chat against a fake server. `reply` answers the message, `applyAnswers`
 * answer each apply request in turn, and `saves` each request to save the schedule.
 */
function setup({
  reply = () => stream(previewEvent(), done),
  applyAnswers = [applied],
  saves = [(request: PillarAddSlidesRequest) => request.done()],
}: {
  reply?: () => Response
  applyAnswers?: (() => Response)[]
  saves?: ((request: PillarAddSlidesRequest) => void)[]
} = {}) {
  const writes = new Map<string, string>()
  const requests: { path: string; body: any }[] = []
  let applyCount = 0
  let saveCount = 0
  const saveSchedule = vi.fn((_action: string, request: PillarAddSlidesRequest) => saves[Math.min(saveCount++, saves.length - 1)]!(request))
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      requests.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      if (path.startsWith("/pillar/chats?")) return Response.json({ chats: [] })
      if (path === "/pillar/chats") return Response.json({ chatId: "chat" }, { status: 201 })
      if (path === "/pillar/chats/chat/messages") return reply()
      if (path === "/pillar/drafts/draft/apply") return applyAnswers[Math.min(applyCount++, applyAnswers.length - 1)]!()
      if (path === "/pillar/drafts/draft/complete") return Response.json({ status: "applied" })
      throw new Error(`Unexpected test request: ${path}`)
    })
  )
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => writes.get(key) ?? null,
    setItem: (key: string, value: string) => writes.set(key, value),
    removeItem: (key: string) => writes.delete(key),
  })
  vi.stubGlobal("navigator", { onLine: true })
  vi.stubGlobal("appWideActions", { pillarAddSlides: "pillar-add-slides" })
  vi.stubGlobal("useRuntimeConfig", () => ({ public: { BASE_URL: "" } }))
  vi.stubGlobal("useAuthToken", () => ({ getToken: () => "test" }))
  vi.stubGlobal("useNuxtApp", () => ({ $emitter: { emit: saveSchedule } }))
  vi.stubGlobal("usePosthogCapture", vi.fn())
  vi.stubGlobal("usePillarActions", () => ({ runForSchedule: vi.fn(), openNewSchedules: vi.fn() }))
  const scope = effectScope()
  const pillar = scope.run(() => usePillar(ref("schedule")))!
  const applyRequests = () => requests.filter((request) => request.path.endsWith("/apply"))
  return { pillar, scope, saveSchedule, requests, applyRequests, writes }
}

// There is no Apply button: a reply's changes go straight into the schedule when it ends.
it("adds a reply's changes to the schedule when the reply ends, without a tap", async () => {
  const { pillar, scope, saveSchedule, requests } = setup()
  try {
    await pillar.start()
    await pillar.send("Add a welcome slide")
    expect(saveSchedule).toHaveBeenCalledOnce()
    expect(requests.filter((request) => request.path.endsWith("/complete"))).toHaveLength(1)
    expect(pillar.preview.value).toBeNull()
    expect(pillar.entries.value.find((entry) => entry.type === "preview")).toMatchObject({ applied: true })
  } finally {
    scope.stop()
  }
})

it("adds them once, not again on a later reply that changes nothing", async () => {
  let replies = 0
  const { pillar, scope, saveSchedule } = setup({
    reply: () => (replies++ === 0 ? stream(previewEvent(), done) : stream({ type: "message", text: "Anything else?" }, done)),
  })
  try {
    await pillar.start()
    await pillar.send("Add a welcome slide")
    await pillar.send("Thanks")
    expect(saveSchedule).toHaveBeenCalledOnce()
  } finally {
    scope.stop()
  }
})

// A reply cut off part way may have stopped between changes, so it adds nothing.
it("adds nothing from a reply that was cut off", async () => {
  const { pillar, scope, saveSchedule, applyRequests } = setup({ reply: () => stream(previewEvent()) })
  try {
    await pillar.start()
    await pillar.send("Add a welcome slide")
    expect(applyRequests()).toHaveLength(0)
    expect(saveSchedule).not.toHaveBeenCalled()
  } finally {
    scope.stop()
  }
})

it("places the changes again and adds them when the schedule changed while they were being added", async () => {
  const { pillar, scope, saveSchedule, applyRequests } = setup({ applyAnswers: [() => stale(2), applied] })
  try {
    await pillar.start()
    await pillar.send("Add a welcome slide")
    expect(applyRequests().map((request) => request.body.version)).toEqual([1, 2])
    expect(saveSchedule).toHaveBeenCalledOnce()
    expect(pillar.notice.value).toBeNull()
  } finally {
    scope.stop()
  }
})

it("tries only once more, then says the changes weren't added and adds nothing", async () => {
  const { pillar, scope, saveSchedule, applyRequests } = setup({ applyAnswers: [() => stale(2), () => stale(3)] })
  try {
    await pillar.start()
    await pillar.send("Add a welcome slide")
    expect(applyRequests()).toHaveLength(2)
    expect(saveSchedule).not.toHaveBeenCalled()
    expect(pillar.notice.value).toMatch(/weren't added/i)
    expect(pillar.preview.value?.version).toBe(3)
  } finally {
    scope.stop()
  }
})

it("retries a failed schedule save before completing the draft", async () => {
  const { pillar, scope, saveSchedule, requests, writes } = setup({
    saves: [(request) => request.done(new Error("Slide order save failed")), (request) => request.done()],
  })
  try {
    await pillar.start()
    await pillar.send("Add a welcome slide")
    expect(saveSchedule).toHaveBeenCalledOnce()
    expect(requests.map((request) => request.path)).not.toContain("/pillar/drafts/draft/complete")
    expect(pillar.preview.value?.draftId).toBe("draft")
    expect(pillar.notice.value).toMatch(/try again/i)
    expect(writes.size).toBe(1)

    await pillar.apply()
    expect(saveSchedule).toHaveBeenCalledTimes(2)
    expect(requests.filter((request) => request.path.endsWith("/complete"))).toHaveLength(1)
    expect(pillar.preview.value).toBeNull()
    expect(writes.size).toBe(0)
  } finally {
    scope.stop()
  }
})

it("waits for an existing slide edit to be acknowledged before completing its draft", async () => {
  const edit = { kind: "text", heading: "New welcome" } as const
  const save = Promise.withResolvers<PillarAddSlidesRequest>()
  const { pillar, scope, requests } = setup({
    reply: () => stream({
      ...previewEvent(),
      items: [{ opId: "edit", kind: "editSlide", slideId: "welcome", slideName: "Welcome", slide: edit }],
    }, done),
    applyAnswers: [() => Response.json({ songs: [], slides: [{ slideId: "welcome", edit }] })],
    saves: [save.resolve],
  })
  try {
    await pillar.start()
    const sending = pillar.send("Change the welcome heading")
    const request = await save.promise
    expect(request.edits).toEqual([{ slideId: "welcome", edit, boxIdPrefix: "pillar-draft-1-" }])
    expect(requests.some(({ path }) => path.endsWith("/complete"))).toBe(false)
    request.done()
    await sending
    expect(requests.filter(({ path }) => path.endsWith("/complete"))).toHaveLength(1)
  } finally {
    scope.stop()
  }
})
