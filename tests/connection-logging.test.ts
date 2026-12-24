import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { effectScope, ref } from "vue"
import { $fetch } from "ofetch"
import { useAPIFetch } from "~/composables/useAPIFetch"
import { useSocketIO } from "~/composables/useSocketIO"

const mocks = vi.hoisted(() => ({ handlers: {} as Record<string, (arg?: any) => void>, setSlidesLoading: vi.fn(), signOut: vi.fn() }))
vi.mock("socket.io-client", () => ({
  Socket: class {},
  io: () => ({
    connected: false,
    on: (event: string, handler: any) => { mocks.handlers[event] = handler },
    removeAllListeners: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn(), removeAllListeners: vi.fn(), engine: { transport: { name: "polling" } } },
  }),
}))
vi.mock("~/composables/useGuestMode", async () => {
  const { ref } = await import("vue")
  return {
    useApiSync: () => ref(true),
    useGuestMode: () => ({ isGuest: ref(false) }),
    isGuestAllowedPath: () => false,
  }
})
vi.mock("~/store/auth", () => ({
  useAuthStore: () => ({ user: { _id: "user" }, church: { _id: "church" }, signOut: mocks.signOut }),
}))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ setSlidesLoading: mocks.setSlidesLoading }) }))

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  mocks.setSlidesLoading.mockClear()
  mocks.signOut.mockClear()
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("useRuntimeConfig", () => ({ public: { BASE_URL: "https://api.example.test/api/v1" } }))
  vi.stubGlobal("useAuthToken", () => ({ getToken: () => "token" }))
  vi.stubGlobal("useToast", () => ({ add: vi.fn() }))
  vi.stubGlobal("useNuxtApp", () => ({ provide: vi.fn() }))
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.stubGlobal("$fetch", $fetch)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("live connection drops", () => {
  it("logs one line per outage and still reports every failed attempt", () => {
    const scope = effectScope()
    const onError = vi.fn()
    const onMaxRetriesReached = vi.fn()
    const manager = scope.run(() => useSocketIO({ scheduleId: "s", maxRetries: 3, onError, onMaxRetriesReached }))!
    manager.connect()
    const fail = () => mocks.handlers.connect_error!({ message: "xhr poll error", description: 503 })

    fail(); fail(); fail(); fail()
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalledWith(
      "Socket.IO connection error:", "xhr poll error", { transport: "polling", status: 503 }
    )
    expect(onError).toHaveBeenCalledTimes(4)
    expect(onMaxRetriesReached).toHaveBeenCalledTimes(1)

    // Back online, then a second outage: that one is news.
    mocks.handlers.connect!()
    fail(); fail()
    expect(consoleError).toHaveBeenCalledTimes(2)

    manager.disconnect()
    scope.stop()
  })
})

describe("API reads that get no answer", () => {
  it("logs once although the request is retried", async () => {
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"))
    const { error } = await useAPIFetch("/church/1/slides", { retryDelay: 0 })
    expect(network).toHaveBeenCalledTimes(2)
    expect(error.value).toBeTruthy()
    expect(consoleError).toHaveBeenCalledTimes(1)
    // The slide loader is released on each attempt, not held to the end.
    expect(mocks.setSlidesLoading).toHaveBeenCalledTimes(3)
  })

  it("logs nothing when the retry gets through", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(Response.json({ ok: true }))
    const { data, error } = await useAPIFetch("/church/1/slides", { retryDelay: 0 })
    expect(data.value).toEqual({ ok: true })
    expect(error.value).toBeNull()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it("still signs out on an expired session", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }))
    await useAPIFetch("/church/1/slides")
    expect(mocks.signOut).toHaveBeenCalledTimes(1)
  })
})
