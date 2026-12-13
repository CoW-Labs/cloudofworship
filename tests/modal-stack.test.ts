import { expect, it, vi } from "vitest"
import { computed, getCurrentInstance, markRaw, ref } from "vue"

it("restores outside-click handling after closing two dialogs above the bottom one", async () => {
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("getCurrentInstance", getCurrentInstance)
  vi.stubGlobal("markRaw", markRaw)
  try {
    const { default: useModalStack, readStackContext } = await import("~/composables/useModalStack")
    const contextKey = Symbol("StackContext")

    // Mirror Headless UI's StackProvider, which forwards each dialog's element
    // ref unchanged through all ancestor providers.
    const open = () => {
      const modal = useModalStack()
      const provides = Object.create({})
      modal.push()
      modal.linkToParent(provides)
      const notifyParent = provides[contextKey]
      const element = ref(null)
      let count = 0
      const notify = (message: number, type: string, dialog: typeof element) => {
        count += message === 0 ? 1 : -1
        notifyParent?.(message, type, dialog)
      }
      modal.entry.notify = readStackContext({ [contextKey]: notify })
      notify(0, "Dialog", element)
      return {
        get acceptsOutsideClicks() { return modal.isTop.value && count === 1 },
        close() {
          notify(1, "Dialog", element)
          modal.remove()
        },
      }
    }

    const bottom = open()
    const middle = open()
    const top = open()
    expect(top.acceptsOutsideClicks).toBe(true)
    expect(bottom.acceptsOutsideClicks).toBe(false)
    top.close()
    expect(middle.acceptsOutsideClicks).toBe(true)
    middle.close()
    expect(bottom.acceptsOutsideClicks).toBe(true)
    bottom.close()
  } finally {
    vi.unstubAllGlobals()
  }
})
