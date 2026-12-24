import { afterEach, describe, expect, it, vi } from "vitest"
import { ref, shallowRef } from "vue"
import { useWhatsNew } from "~/composables/useWhatsNew"
import { isMajorOrMinorUpdate, isPinned, unseenWhatsNew, whatsNewAge, type WhatsNewItem } from "~/utils/whatsNew"

const highlight: WhatsNewItem = {
  id: "a",
  title: "Put a name on screen",
  description: "Names, a clock or your logo.",
  date: "2026-12-18",
  image: "https://media.example.com/a.webp",
  ctaLabel: "Add an overlay",
  link: { type: "quickAction", target: "new-overlay" },
  pinnedUntil: null,
}

describe("What's new highlights", () => {
  it.each([
    ["v1.5.15", "v2.0.0", true],
    ["v1.5.15", "v1.6.0", true],
    ["1.5.15", "v1.6.0", true],
    ["v1.5.15", "v1.5.16", false],
    ["v1.5.15", "v1.4.0", false],
  ] as const)("checks the upgrade from %s to %s", (previous, current, expected) => {
    expect(isMajorOrMinorUpdate(previous, current)).toBe(expected)
  })

  it("counts days by the calendar, not by 24 hours", () => {
    const now = new Date(2026, 11, 24, 0, 5)
    expect(whatsNewAge("2026-12-24", now)).toBe("Today")
    expect(whatsNewAge("2026-12-23", now)).toBe("Yesterday")
    expect(whatsNewAge("2026-12-17", now)).toBe("7 days ago")
    expect(whatsNewAge("2026-12-10", now)).toBe("2 weeks ago")
    expect(whatsNewAge("2026-10-24", now)).toBe("2 months ago")
  })

  it("leaves out what was seen and what shipped before the person joined", () => {
    const items = ["2026-12-24", "2026-12-18", "2026-10-31"].map((date) => ({
      ...highlight,
      id: date,
      date,
    }))
    expect(unseenWhatsNew(items, [])).toHaveLength(3)
    expect(unseenWhatsNew(items, ["2026-12-24"], "2026-12-01").map((i) => i.id)).toEqual(["2026-12-18"])
    expect(unseenWhatsNew(items, [], "2026-12-25T09:00:00Z")).toEqual([])
  })

  it("unpins an item the day after its last pinned day", () => {
    const item = { ...highlight, pinnedUntil: "2026-12-31" }
    expect(isPinned(item, new Date(2026, 11, 31, 23))).toBe(true)
    expect(isPinned(item, new Date(2027, 0, 1, 1))).toBe(false)
    expect(isPinned(highlight)).toBe(false)
  })

  it("includes releases on the local signup day even when signup was after midnight", () => {
    const joined = new Date(2026, 11, 18, 23, 30).toISOString()
    expect(unseenWhatsNew([highlight], [], joined)).toEqual([highlight])
  })
})

describe("What's new cache", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const setup = (cached: unknown, online = true) => {
    let stored = JSON.stringify(cached)
    const fetch = vi.fn().mockResolvedValue([highlight])
    vi.stubGlobal("localStorage", {
      getItem: () => stored,
      setItem: (_key: string, value: string) => { stored = value },
    })
    vi.stubGlobal("navigator", { onLine: online })
    vi.stubGlobal("useRuntimeConfig", () => ({ public: {} }))
    vi.stubGlobal("ref", ref)
    vi.stubGlobal("shallowRef", shallowRef)
    vi.stubGlobal("onMounted", () => {})
    vi.stubGlobal("onBeforeUnmount", () => {})
    vi.stubGlobal("$fetch", fetch)
    return fetch
  }

  it("reuses a fresh list across reloads and fetches only once when it expires", async () => {
    vi.useFakeTimers()
    const fetch = setup(null)
    await useWhatsNew().refresh()
    const reloaded = useWhatsNew()
    const cached = reloaded.items.value
    await reloaded.refresh()
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(3600000)
    await Promise.all([reloaded.refresh(), reloaded.refresh()])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(reloaded.items.value).toBe(cached)
  })

  it("keeps the original array cache available offline", async () => {
    const fetch = setup([highlight], false)
    const panel = useWhatsNew()
    await panel.refresh()
    expect(panel.items.value).toEqual([highlight])
    expect(fetch).not.toHaveBeenCalled()
  })
})
