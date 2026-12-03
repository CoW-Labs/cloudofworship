import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { effectScope } from "vue"

import { useHoldRepeat } from "~/composables/useHoldRepeat"

let windowListeners: Record<string, Array<() => void>>

const fire = (type: string) =>
  (windowListeners[type] ?? []).slice().forEach((listener) => listener())

beforeEach(() => {
  vi.useFakeTimers()
  windowListeners = {}
  vi.stubGlobal("window", {
    addEventListener: (type: string, listener: () => void) => {
      ;(windowListeners[type] ??= []).push(listener)
    },
    removeEventListener: (type: string, listener: () => void) => {
      windowListeners[type] = (windowListeners[type] ?? []).filter(
        (l) => l !== listener
      )
    },
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// A stepper from 100 up to a cap, like the font size control.
const setup = (max = 150) => {
  let value = 100
  const commits: number[] = []
  const scope = effectScope()
  const hold = scope.run(() =>
    useHoldRepeat({
      step: () => {
        if (value >= max) return false
        value += 5
        return true
      },
      commit: () => commits.push(value),
    })
  )!
  return { hold, commits, scope, value: () => value }
}

const press = (hold: ReturnType<typeof setup>["hold"]) =>
  hold.onPointerdown({ button: 0 } as PointerEvent)

describe("useHoldRepeat", () => {
  it("a quick click steps once and commits at once", () => {
    const { hold, commits, value } = setup()
    press(hold)
    fire("pointerup")
    vi.advanceTimersByTime(2000)

    expect(value()).toBe(105)
    expect(commits).toEqual([105])
  })

  it("keeps stepping while held, but commits far less often than it steps", () => {
    const { hold, commits, value } = setup(400)
    press(hold)
    vi.advanceTimersByTime(400 + 80 * 10)
    expect(value()).toBe(100 + 5 + 10 * 5)

    fire("pointerup")
    expect(commits[commits.length - 1]).toBe(value())
    // 11 steps in about 1.2s, committed at most every 250ms plus the first
    // and the release.
    expect(commits.length).toBeLessThanOrEqual(7)
    expect(commits.length).toBeGreaterThan(1)
  })

  it("stops repeating once released", () => {
    const { hold, value } = setup(400)
    press(hold)
    vi.advanceTimersByTime(1000)
    fire("pointerup")
    const settled = value()
    vi.advanceTimersByTime(2000)

    expect(value()).toBe(settled)
  })

  it("stops at the limit and sends the final value", () => {
    const { hold, commits, value } = setup(120)
    press(hold)
    vi.advanceTimersByTime(5000)

    expect(value()).toBe(120)
    expect(commits[commits.length - 1]).toBe(120)
    expect(hold.active.value).toBe(false)
  })

  it("reports active only while held", () => {
    const { hold } = setup(400)
    expect(hold.active.value).toBe(false)
    press(hold)
    expect(hold.active.value).toBe(true)
    fire("pointerup")
    expect(hold.active.value).toBe(false)
  })

  it("ignores a right click", () => {
    const { hold, commits } = setup()
    hold.onPointerdown({ button: 2 } as PointerEvent)
    expect(commits).toEqual([])
  })

  it("steps on a keyboard click but not on the click after a press", () => {
    const { hold, commits, value } = setup()
    hold.onClick({ detail: 0 } as MouseEvent)
    expect(value()).toBe(105)
    expect(commits).toEqual([105])

    hold.onClick({ detail: 1 } as MouseEvent)
    expect(value()).toBe(105)
  })

  it("lets go when the scope is disposed mid hold", () => {
    const { hold, scope, value } = setup(400)
    press(hold)
    vi.advanceTimersByTime(600)
    scope.stop()
    const settled = value()
    vi.advanceTimersByTime(2000)

    expect(value()).toBe(settled)
  })
})
