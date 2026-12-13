/**
 * Open-modal stack.
 *
 * Headless UI (under Nuxt UI's `UModal`) only knows a dialog is covered when the
 * covering dialog is rendered inside it. Settings, Upgrade, Shortcuts and the
 * rest are mounted side by side and opened from emitter events, so each one
 * listens on `window`/`document` for Escape and for clicks outside its own
 * panel as if it were alone. One click on the top modal then closed (or at
 * least cancelled the default action of) every modal under it, and Escape could
 * close the bottom one instead of the top.
 *
 * `CowModal` registers here while open and does two things with it:
 *  - only the top entry answers Escape and outside clicks (CowModal's own
 *    gating), and
 *  - it feeds Headless UI's own stack-context message from the top dialog into
 *    the one beneath (see `linkToParent`), so the lower dialog switches its
 *    outside-click and Escape handling off exactly as it does for a dialog
 *    nested inside it. Without that, the lower dialog's click handler runs
 *    first, marks the click as handled and the top dialog never sees it.
 *
 * Headless UI keeps its stack-context key private, so it is found at runtime
 * from inside an open dialog (`readStackContext`). If that ever stops working
 * the link is skipped and CowModal falls back to the gating alone.
 */
type StackNotify = (...args: any[]) => void

interface ModalEntry {
  id: symbol
  notify: StackNotify | null
}

const stack = ref<ModalEntry[]>([])

let stackContextKey: symbol | null = null

/**
 * Reads Headless UI's stack-context key and the nearest dialog's notify
 * function from a component rendered inside that dialog.
 */
export const readStackContext = (provides: Record<symbol, any>) => {
  let node: any = provides
  while (node) {
    for (const key of Reflect.ownKeys(node)) {
      if (typeof key === "symbol" && key.description === "StackContext") {
        stackContextKey = key
        return provides[key] as StackNotify
      }
    }
    node = Object.getPrototypeOf(node)
  }
  return null
}

export default function useModalStack() {
  const entry: ModalEntry = markRaw({ id: Symbol("modal"), notify: null })

  const isTop = computed(
    () => stack.value[stack.value.length - 1]?.id === entry.id
  )

  const push = () => {
    if (!stack.value.some((item) => item.id === entry.id)) {
      stack.value = [...stack.value, entry]
    }
  }

  const remove = () => {
    if (stack.value.some((item) => item.id === entry.id)) {
      stack.value = stack.value.filter((item) => item.id !== entry.id)
    }
  }

  /**
   * Makes the dialog about to open here a child of the one beneath it in
   * Headless UI's stack. `provides` is the calling component's own provide
   * table, so the dialog created below it picks the bridge up on injection. A
   * modal rendered inside another dialog is already linked by Vue and is left
   * alone.
   */
  const linkToParent = (provides: Record<symbol, any>) => {
    const key = stackContextKey
    if (!key || key in Object.getPrototypeOf(provides)) return

    // Descendant dialogs forward their own Add and Remove messages through
    // this bridge. Each element needs to keep the parent it registered with.
    const targets = new Map<unknown, StackNotify>()
    provides[key] = (...args: any[]) => {
      const [message, , element] = args
      if (message === 0) {
        const index = stack.value.findIndex((item) => item.id === entry.id)
        const target = index > 0 && stack.value[index - 1]?.notify
        if (target) targets.set(element, target)
      }
      targets.get(element)?.(...args)
      if (message === 1) targets.delete(element)
    }
  }

  if (getCurrentInstance()) onUnmounted(remove)

  return { entry, isTop, push, remove, linkToParent }
}
