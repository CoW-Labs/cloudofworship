/**
 * Animates a button's width and label fade when its label changes (Go Live to
 * End Live Session, Blank to Blanked). The button needs a `.go-live-label`
 * child around its text. Skipped when effects are reduced.
 */
export function useButtonLabelSwap(
  source: () => unknown,
  getButton: () => HTMLElement | null | undefined,
) {
  let widthAnimation: Animation | undefined
  let labelAnimation: Animation | undefined

  watch(
    source,
    async (_, __, onCleanup) => {
      const previous = getButton()
      // Read the current visual width so a rapid reversal continues from
      // where the previous transition got to.
      const from = previous?.getBoundingClientRect().width
      widthAnimation?.cancel()
      labelAnimation?.cancel()
      if (
        !from ||
        !previous?.animate ||
        document.documentElement.classList.contains("cow-reduce-effects") ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        return

      let cancelled = false
      onCleanup(() => {
        cancelled = true
      })
      await nextTick()
      if (cancelled) return

      const button = getButton()
      if (!button) return
      const to = button.getBoundingClientRect().width
      if (Math.abs(to - from) < 1) return

      const timing = { duration: 200, easing: "cubic-bezier(.2,.7,.2,1)" }
      widthAnimation = button.animate(
        [{ width: `${from}px` }, { width: `${to}px` }],
        timing,
      )
      labelAnimation = button
        .querySelector(".go-live-label")
        ?.animate([{ opacity: 0 }, { opacity: 1 }], timing)
    },
    { flush: "pre" },
  )

  onBeforeUnmount(() => {
    widthAnimation?.cancel()
    labelAnimation?.cancel()
  })
}
