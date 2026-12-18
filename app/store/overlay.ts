import { defineStore } from "pinia"
import type { Overlay } from "~/types"

/**
 * The church's overlay library. Not part of the app store, so it is never
 * serialised into the shared state the live window syncs on every change.
 * `useOverlayLibrary` keeps a copy in localStorage so the library opens
 * offline on a Sunday.
 */
export const useOverlayStore = defineStore("overlay", {
  state: () => ({
    overlays: [] as Overlay[],
    loaded: false,
    loading: false,
    error: false,
    /** The last save didn't reach the account, so changes live on this computer only. */
    saveFailed: false,
    generation: 0,
  }),

  actions: {
    setOverlays(overlays: Overlay[]) {
      this.overlays = overlays
      this.loaded = true
      this.error = false
    },

    /** Adds or replaces an overlay, and moves it to the top. */
    upsert(overlay: Overlay) {
      this.overlays = [overlay, ...this.overlays.filter((o) => o.id !== overlay.id)]
    },

    remove(overlayId: string) {
      this.overlays = this.overlays.filter((o) => o.id !== overlayId)
    },

    clear() {
      this.generation++
      this.overlays = []
      this.loaded = false
      this.loading = false
      this.error = false
      this.saveFailed = false
    },
  },
})
