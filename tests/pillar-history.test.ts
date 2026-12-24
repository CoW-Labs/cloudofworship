import { effectScope, ref } from "vue"
import { afterEach, describe, expect, it, vi } from "vitest"
import { usePillar } from "~/composables/usePillar"

vi.mock("~/store/app", () => ({ useAppStore: () => ({}) }))

const earlier = { id: "old", title: "Add Way Maker", updatedAt: "2026-12-17T09:00:00Z" }
const history = (extra: object = {}) => ({
  chatId: "old",
  entries: [
    { type: "message", role: "user", text: "Add Way Maker" },
    { type: "message", role: "pillar", text: "Added it." },
  ],
  ask: null,
  full: false,
  ...extra,
})

function setup({ chats = [earlier], opened = history() as object | null }: { chats?: object[]; opened?: object | null } = {}) {
  const requests: { method: string; path: string }[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET"
      requests.push({ method, path })
      if (path.startsWith("/pillar/chats?")) return Response.json({ chats })
      if (path === "/pillar/chats/old") return opened ? Response.json(opened) : Response.json({ code: "CHAT_NOT_FOUND" }, { status: 404 })
      if (path === "/pillar/chats" && method === "POST") return Response.json({ chatId: "new" }, { status: 201 })
      throw new Error(`Unexpected test request: ${path}`)
    })
  )
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.stubGlobal("useRuntimeConfig", () => ({ public: { BASE_URL: "" } }))
  vi.stubGlobal("useAuthToken", () => ({ getToken: () => "test" }))
  vi.stubGlobal("useNuxtApp", () => ({ $emitter: { emit: vi.fn() } }))
  vi.stubGlobal("usePosthogCapture", vi.fn())
  vi.stubGlobal("usePillarActions", () => ({ runForSchedule: vi.fn(), openNewSchedules: vi.fn() }))
  const pillar = effectScope().run(() => usePillar(ref("schedule")))!
  return { pillar, requests }
}

afterEach(() => vi.unstubAllGlobals())

describe("opening Pillar again", () => {
  it("does no schedule startup work and reuses an already restored chat", async () => {
    const { pillar, requests } = setup()
    await Promise.resolve()
    expect(requests).toEqual([])
    await pillar.start()
    await pillar.start()
    expect(requests).toHaveLength(2)
  })

  it("shares an in-flight empty history lookup with the first open", async () => {
    const { pillar, requests } = setup({ chats: [] })
    await Promise.all([pillar.restore(), pillar.start()])
    expect(requests.map(item => item.method)).toEqual(["GET", "POST"])
    expect(pillar.chatId.value).toBe("new")
  })

  it("picks up the latest chat, with its messages, instead of starting an empty one", async () => {
    const { pillar, requests } = setup()

    expect(await pillar.start()).toBe(true)

    expect(pillar.chatId.value).toBe("old")
    expect(pillar.entries.value.map((entry) => entry.type === "message" && entry.text)).toEqual(["Add Way Maker", "Added it."])
    expect(requests.some((request) => request.method === "POST")).toBe(false)
  })

  it("picks it up quietly: asks for one chat and leaves the history list unloaded", async () => {
    const { pillar, requests } = setup()

    await pillar.start()

    expect(requests.find((request) => request.path.startsWith("/pillar/chats?"))?.path).toContain("limit=1")
    expect(pillar.chats.value).toEqual([])
    expect(pillar.loadingChats.value).toBe(false)
  })

  it("asks the question again when the person left one unanswered", async () => {
    const waiting = { askId: "ask_1", questions: [{ id: "q1", kind: "choice", options: [{ id: "a", label: "Hymn" }] }] }
    const { pillar } = setup({ opened: history({ ask: waiting }) })

    await pillar.start()

    expect(pillar.ask.value).toMatchObject({ askId: "ask_1" })
  })

  it("shows changes that never reached the schedule, and leaves adding them to a tap", async () => {
    const draft = { draftId: "draft", version: 1, items: [{ opId: "op_1", kind: "slide" }] }
    const { pillar, requests } = setup({ opened: history({ answered: true, draft }) })

    await pillar.start()

    expect(pillar.preview.value).toMatchObject({ draftId: "draft" })
    expect(pillar.entries.value.at(-1)).toMatchObject({ type: "preview" })
    expect(requests.some((request) => request.method === "POST")).toBe(false)
  })

  it("starts a new chat when there is none yet, or the latest one has run its length", async () => {
    const none = setup({ chats: [] })
    await none.pillar.start()
    expect(none.pillar.chatId.value).toBe("new")

    const full = setup({ opened: history({ full: true }) })
    await full.pillar.start()
    expect(full.pillar.chatId.value).toBe("new")
    expect(full.pillar.entries.value).toEqual([])
  })

  it("starts a new chat when the earlier one can't be read, and when asked for a fresh one", async () => {
    const lost = setup({ opened: null })
    await lost.pillar.start()
    expect(lost.pillar.chatId.value).toBe("new")

    const fresh = setup()
    await fresh.pillar.start({ fresh: true })
    expect(fresh.pillar.chatId.value).toBe("new")
    expect(fresh.requests.some((request) => request.path.startsWith("/pillar/chats?"))).toBe(false)
  })
})

describe("having the chat ready before the panel opens", () => {
  it("loads the latest chat as soon as asked, with no loading state and nothing new created", async () => {
    const { pillar, requests } = setup()

    expect(await pillar.restore()).toBe(true)
    expect(pillar.chatId.value).toBe("old")
    expect(pillar.entries.value).toHaveLength(2)
    expect(pillar.starting.value).toBe(false)
    expect(requests.some((request) => request.method === "POST")).toBe(false)
  })

  it("starts nothing when there is no earlier chat, so the panel makes one when it's opened", async () => {
    const { pillar, requests } = setup({ chats: [] })

    expect(await pillar.restore()).toBe(false)

    expect(pillar.chatId.value).toBeNull()
    expect(requests.some((request) => request.method === "POST")).toBe(false)
  })

  it("lets opening wait for a load that is already under way instead of asking twice", async () => {
    const { pillar, requests } = setup()

    const loading = pillar.restore()
    expect(await pillar.start()).toBe(true)
    await loading

    expect(requests.filter((request) => request.path.startsWith("/pillar/chats?"))).toHaveLength(1)
    expect(pillar.chatId.value).toBe("old")
  })
})

describe("the history list", () => {
  it("loads the earlier chats and switches to one", async () => {
    const { pillar } = setup({ chats: [earlier] })
    await pillar.start({ fresh: true })
    expect(pillar.chatId.value).toBe("new")

    await pillar.loadChats()
    expect(pillar.chats.value).toEqual([earlier])
    expect(await pillar.switchChat("old")).toBe(true)

    expect(pillar.chatId.value).toBe("old")
    expect(pillar.entries.value).toHaveLength(2)
  })

  it("keeps the current chat when the one picked can't be opened", async () => {
    const { pillar } = setup({ opened: null })
    await pillar.start({ fresh: true })

    expect(await pillar.switchChat("old")).toBe(false)

    expect(pillar.chatId.value).toBe("new")
    expect(pillar.notice.value).toMatch(/couldn't be opened/)
  })
})
