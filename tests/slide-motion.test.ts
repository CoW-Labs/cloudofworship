import { afterEach, describe, expect, it, vi } from "vitest"
import { effectScope } from "vue"
import { useSlideSwipe } from "~/composables/useSlideSwipe"
import { verseDirection } from "~/utils/motion"

describe("verseDirection", () => {
  it.each([
    ["Genesis 1:4", "Genesis 1:5", 1],
    ["Genesis 1:31", "Genesis 2:1", 1],
    ["Genesis 2:1", "Genesis 1:31", -1],
    ["1 John 4:9-10", "1 John 4:7", -1],
    ["Verse 9", "Verse 10", 1],
    ["Verse 1", "Chorus", 0],
    ["Genesis 1:4", "Exodus 1:5", 0],
    ["Genesis 1:4", "Genesis 1:4", 0],
  ])("%s to %s is %i", (from, to, direction) => {
    expect(verseDirection(from, to)).toBe(direction)
  })
})

describe("useSlideSwipe", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const setup = (canStep = true) => {
    vi.useFakeTimers()
    vi.stubGlobal("window", { innerWidth: 390, matchMedia: () => ({ matches: false }) })
    vi.stubGlobal("document", { documentElement: { classList: { contains: () => false } } })
    const layer = { style: {} as Record<string, string>, animate: vi.fn(() => ({ cancel: vi.fn() })) }
    const step = vi.fn()
    const scope = effectScope()
    const swipe = scope.run(() =>
      useSlideSwipe({
        layer: () => layer as unknown as HTMLElement,
        enabled: () => true,
        canStep: () => canStep,
        step,
      })
    )!
    const drag = (points: [number, number, number][]) => {
      const event = ([clientX, clientY, timeStamp]: [number, number, number]) =>
        ({
          clientX, clientY, timeStamp, pointerId: 1, isPrimary: true, button: 0,
          currentTarget: { clientWidth: 370, setPointerCapture: vi.fn() },
        }) as unknown as PointerEvent
      swipe.handlers.pointerdown(event(points[0]!))
      points.slice(1).forEach((point) => swipe.handlers.pointermove(event(point)))
      swipe.handlers.pointerup(event(points[points.length - 1]!))
    }
    return { drag, layer, step, swipe }
  }

  it("goes on when thrown left and back when thrown right", () => {
    const { drag, step, swipe } = setup()
    drag([[300, 100, 0], [250, 100, 100], [180, 102, 300]])
    expect(step).toHaveBeenLastCalledWith(1)
    expect(swipe.wasSwipe()).toBe(true)
    drag([[100, 100, 0], [150, 100, 50], [160, 100, 90]])
    expect(step).toHaveBeenLastCalledWith(-1)
  })

  it("leaves taps, scrolls and short drags alone", () => {
    const { drag, step, swipe } = setup()
    drag([[200, 100, 0], [203, 101, 60]])
    expect(swipe.wasSwipe()).toBe(false)
    drag([[200, 100, 0], [205, 140, 60], [80, 160, 200]])
    drag([[200, 100, 0], [170, 100, 400]])
    expect(step).not.toHaveBeenCalled()
  })

  it("resists at the last verse and springs back", () => {
    const { drag, layer, step } = setup(false)
    drag([[300, 100, 0], [100, 100, 200]])
    expect(step).not.toHaveBeenCalled()
    expect(layer.animate).toHaveBeenLastCalledWith(
      [expect.objectContaining({ translate: "-40px 0" }), expect.objectContaining({ opacity: 1 })],
      expect.anything()
    )
  })

  it("brings the words back when the next verse never arrives", () => {
    const { drag, layer } = setup()
    drag([[300, 100, 0], [100, 100, 200]])
    layer.animate.mockClear()
    vi.advanceTimersByTime(700)
    expect(layer.animate).toHaveBeenCalledOnce()
  })
})
