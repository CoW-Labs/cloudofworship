/** The design system's ease: quick out, soft landing. */
export const EASE_OUT = "cubic-bezier(.2,.7,.2,1)"

/** Whether this person or this device asked for less movement. */
export const motionReduced = () =>
  typeof window === "undefined" ||
  document.documentElement.classList.contains("cow-reduce-effects") ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * A short buzz under the finger. Android only: iPhones have no vibration for
 * web pages, so nothing may depend on it being felt.
 */
export const haptic = (pattern: number | number[] = 8) => {
  if (typeof navigator === "undefined") return
  navigator.vibrate?.(pattern)
}

export type StepDirection = -1 | 0 | 1

const REFERENCE = /^(.*?)\s*(\d+)(?::(\d+))?(?:-\d+)?$/

/**
 * Which way a move between two verse labels reads: 1 forward, -1 back, 0 when
 * there is no order between them ("Verse 1" to "Chorus", one book to another).
 */
export const verseDirection = (from = "", to = ""): StepDirection => {
  const a = from.trim().match(REFERENCE)
  const b = to.trim().match(REFERENCE)
  if (!a || !b || a[1] !== b[1]) return 0
  const step =
    Number(b[2]) - Number(a[2]) || Number(b[3] ?? 0) - Number(a[3] ?? 0)
  return Math.sign(step) as StepDirection
}
