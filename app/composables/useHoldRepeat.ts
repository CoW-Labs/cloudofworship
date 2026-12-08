import { onScopeDispose, ref } from "vue"

export interface HoldRepeatOptions {
  /** Applies one step. Return false once there is nowhere left to go. */
  step: () => boolean
  /**
   * Sends the current value on. Called straight away for the first step, then
   * at most every `commitEveryMs` while held, and once more on release.
   */
  commit: () => void
  /** How long the press must last before it starts repeating. */
  delayMs?: number
  /** Time between repeated steps. */
  intervalMs?: number
  /** Cap on how often `commit` fires during a hold. */
  commitEveryMs?: number
}

/**
 * Press and hold for stepper buttons (the font size + and -).
 *
 * The readout moves on every step, but `commit` is rate limited: each commit
 * saves the slide and reaches the live screen, so ten of them a second would
 * flood the API and invite revision conflicts. The hold ends on pointer
 * release anywhere in the window, because a button that reaches its limit
 * turns disabled and stops receiving events.
 *
 * `active` is true while a hold is running. Anything that re-syncs the readout
 * from saved state must skip while it is, or it snaps back to a stale value.
 */
export const useHoldRepeat = (options: HoldRepeatOptions) => {
  const delayMs = options.delayMs ?? 400
  const intervalMs = options.intervalMs ?? 80
  const commitEveryMs = options.commitEveryMs ?? 250

  const active = ref(false)

  let delayTimer: ReturnType<typeof setTimeout> | null = null
  let repeatTimer: ReturnType<typeof setInterval> | null = null
  let commitTimer: ReturnType<typeof setTimeout> | null = null
  let dirty = false

  const flush = () => {
    if (commitTimer) {
      clearTimeout(commitTimer)
      commitTimer = null
    }
    if (!dirty) return
    dirty = false
    options.commit()
  }

  const queueCommit = () => {
    dirty = true
    if (commitTimer) return
    commitTimer = setTimeout(() => {
      commitTimer = null
      flush()
    }, commitEveryMs)
  }

  const stop = () => {
    if (delayTimer) clearTimeout(delayTimer)
    if (repeatTimer) clearInterval(repeatTimer)
    delayTimer = null
    repeatTimer = null
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerup", stop)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("blur", stop)
    }
    active.value = false
    flush()
  }

  const tick = () => {
    if (!options.step()) {
      stop()
      return
    }
    queueCommit()
  }

  const onPointerdown = (event: PointerEvent) => {
    if (event.button !== 0) return
    stop()
    if (!options.step()) return

    // The first step goes out at once, so a plain click behaves as it always did.
    dirty = true
    flush()

    active.value = true
    window.addEventListener("pointerup", stop)
    window.addEventListener("pointercancel", stop)
    window.addEventListener("blur", stop)
    delayTimer = setTimeout(() => {
      delayTimer = null
      repeatTimer = setInterval(tick, intervalMs)
    }, delayMs)
  }

  // A mouse or touch press already stepped on pointerdown. `detail` is 0 only
  // for a click raised from the keyboard (Enter or Space on the focused button).
  const onClick = (event: MouseEvent) => {
    if (event.detail !== 0) return
    if (!options.step()) return
    dirty = true
    flush()
  }

  onScopeDispose(stop)

  return { active, onPointerdown, onClick, stop }
}
