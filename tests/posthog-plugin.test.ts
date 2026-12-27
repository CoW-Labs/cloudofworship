import { beforeEach, describe, expect, it, vi } from "vitest"

const posthog = vi.hoisted(() => ({ init: vi.fn(), register: vi.fn(), capture: vi.fn() }))
vi.mock("posthog-js", () => ({ default: posthog }))
vi.mock("~/store/auth", () => ({ useAuthStore: () => ({ user: null, church: null }) }))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ currentState: { settings: {} } }) }))
vi.mock("~/composables/useAppVersion", () => ({ default: () => ({ appVersion: "v1" }) }))
vi.mock("~/composables/useTauri", () => ({ useTauri: () => ({ isTauri: false }) }))
vi.mock("~/utils/posthogIdentity", () => ({ identifyPosthogUser: vi.fn() }))

describe("PostHog initialization", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubGlobal("defineNuxtPlugin", (setup: unknown) => setup)
    vi.stubGlobal("navigator", {})
  })

  it("keeps ordinary events and unrelated exceptions after a stale build is detected", async () => {
    vi.stubGlobal("window", { location: { hostname: "app.cloudofworship.com", host: "app.cloudofworship.com" } })
    const { markBuildStale } = await import("~/utils/errorFilters")
    const plugin = (await import("~/plugins/posthog")).default as any
    plugin({ provide: vi.fn() })
    markBuildStale()
    const beforeSend = posthog.init.mock.calls[0][1].before_send
    const detection = { event: "stale_build_detected", properties: {} }
    const exception = { event: "$exception", properties: { $exception_message: "real bug" } }
    expect(beforeSend(detection)).toBe(detection)
    expect(beforeSend(exception)).toBe(exception)
    expect(beforeSend({ event: "$exception", properties: { $exception_type: "AbortError" } })).toBeNull()
  })

  it.each(["localhost", "127.0.0.1", "[::1]", "after.localhost"])("does not initialize on %s", async (hostname) => {
    vi.stubGlobal("window", { location: { hostname, host: `${hostname}:3020` } })
    const plugin = (await import("~/plugins/posthog")).default as any
    plugin({ provide: vi.fn() })
    expect(posthog.init).not.toHaveBeenCalled()
  })

  it("still reports from the Windows desktop app, which runs on tauri.localhost", async () => {
    vi.stubGlobal("window", { location: { hostname: "tauri.localhost", host: "tauri.localhost" } })
    const plugin = (await import("~/plugins/posthog")).default as any
    plugin({ provide: vi.fn() })
    expect(posthog.init).toHaveBeenCalledOnce()
  })
})
