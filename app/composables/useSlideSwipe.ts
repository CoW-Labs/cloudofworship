import { onScopeDispose } from "vue"
import { EASE_OUT, haptic, motionReduced, type StepDirection } from "~/utils/motion"

export interface SlideSwipeOptions {
  /** The part of the slide that follows the finger. */
  layer: () => HTMLElement | null | undefined
  enabled: () => boolean
  /** Whether there is a slide that way. Without one the drag resists. */
  canStep: (direction: 1 | -1) => boolean
  step: (direction: 1 | -1) => void
}

// How far a finger moves before it is a swipe and not a tap or a scroll.
const INTENT_PX = 10
// Safari's own back and forward gestures start at the screen's edge.
const EDGE_PX = 20
// A verse that never arrives must not leave the slide empty.
const ARRIVAL_MS = 700

/**
 * Swipe a slide's words aside to move through it. The words track the finger,
 * then leave the way they were thrown; `arrive` brings the next ones in from
 * the other side once they are on the slide.
 *
 * It moves the `translate` property and opacity only, so the browser runs it
 * without laying the slide out again.
 */
export const useSlideSwipe = (options: SlideSwipeOptions) => {
  let start: { x: number; y: number; at: number; id: number; width: number } | null = null
  let swiping = false
  let justSwiped = false
  let offset = 0
  let animation: Animation | undefined
  let arrivalTimer: ReturnType<typeof setTimeout> | undefined

  const clear = () => {
    clearTimeout(arrivalTimer)
    animation?.cancel()
    animation = undefined
    const layer = options.layer()
    if (!layer) return
    layer.style.translate = ""
    layer.style.opacity = ""
  }

  const animate = (
    frames: Keyframe[],
    duration: number,
    fill: FillMode = "none"
  ) => {
    clear()
    const layer = options.layer()
    if (!layer?.animate || motionReduced()) return
    animation = layer.animate(frames, { duration, easing: EASE_OUT, fill })
  }

  const fade = (x: number, width: number) => 1 - Math.min(Math.abs(x) / width, 1) * 0.6

  /** Brings what is on the slide now in from the side it was reached from. */
  const arrive = (direction: StepDirection) =>
    animate(
      [
        { translate: direction ? `${direction * 32}px 0` : "0 8px", opacity: 0 },
        { translate: "0 0", opacity: 1 },
      ],
      280
    )

  const settle = (width: number) => {
    const from = offset
    animate(
      [
        { translate: `${from}px 0`, opacity: fade(from, width) },
        { translate: "0 0", opacity: 1 },
      ],
      260
    )
  }

  const onPointerdown = (event: PointerEvent) => {
    justSwiped = false
    // A second finger is a pinch, not a swipe.
    if (!event.isPrimary) {
      if (start && swiping) settle(start.width)
      start = null
      swiping = false
      return
    }
    if (event.button !== 0 || !options.enabled()) return
    if (event.clientX < EDGE_PX || event.clientX > window.innerWidth - EDGE_PX) return
    const width = (event.currentTarget as HTMLElement).clientWidth || 1
    start = { x: event.clientX, y: event.clientY, at: event.timeStamp, id: event.pointerId, width }
    swiping = false
    offset = 0
  }

  const onPointermove = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!swiping) {
      if (Math.abs(dy) > INTENT_PX && Math.abs(dy) >= Math.abs(dx)) {
        start = null
        return
      }
      if (Math.abs(dx) < INTENT_PX) return
      swiping = true
      clear()
      ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    }
    offset = options.canStep(dx < 0 ? 1 : -1) ? dx : dx * 0.2
    const layer = options.layer()
    if (!layer || motionReduced()) return
    layer.style.translate = `${offset}px 0`
    layer.style.opacity = String(fade(offset, start.width))
  }

  const onPointerup = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return
    const { x, at, width } = start
    start = null
    if (!swiping) return
    swiping = false
    justSwiped = true
    const dx = event.clientX - x
    const direction = dx < 0 ? 1 : -1
    const speed = Math.abs(dx) / Math.max(event.timeStamp - at, 1)
    const thrown =
      Math.abs(dx) > width * 0.22 || (speed > 0.4 && Math.abs(dx) > 28)
    if (!thrown || !options.canStep(direction)) return settle(width)

    haptic()
    const from = offset
    animate(
      [
        { translate: `${from}px 0`, opacity: fade(from, width) },
        { translate: `${-direction * width * 0.5}px 0`, opacity: 0 },
      ],
      160,
      "forwards"
    )
    arrivalTimer = setTimeout(() => arrive(0), ARRIVAL_MS)
    options.step(direction)
  }

  const onPointercancel = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return
    const { width } = start
    start = null
    if (swiping) settle(width)
    swiping = false
  }

  onScopeDispose(clear)

  return {
    arrive,
    /** The click a browser sends at the end of a drag is not a tap. */
    wasSwipe: () => justSwiped,
    handlers: {
      pointerdown: onPointerdown,
      pointermove: onPointermove,
      pointerup: onPointerup,
      pointercancel: onPointercancel,
    },
  }
}
