import { describe, expect, it, vi } from "vitest"
import { stopProjectionMedia } from "~/utils/stopProjectionMedia"
import { adoptMedia, releaseMedia } from "~/composables/useMediaHandoff"

const player = () => ({
  muted: false, autoplay: true, srcObject: {}, paused: false, currentTime: 17,
  pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn(),
})

describe("projection shutdown", () => {
  it("silences both sides of a transition and removes embedded players synchronously", () => {
    const media = [player(), player()]
    const embeds = [{ remove: vi.fn() }, { remove: vi.fn() }]
    stopProjectionMedia({
      querySelectorAll: (selector: string) => selector === "iframe" ? embeds : media,
    } as unknown as ParentNode)
    for (const el of media) {
      expect(el).toMatchObject({ muted: true, autoplay: false, srcObject: null })
      expect(el.pause).toHaveBeenCalledOnce()
      expect(el.removeAttribute).toHaveBeenCalledWith("src")
      expect(el.load).toHaveBeenCalledOnce()
    }
    for (const embed of embeds) expect(embed.remove).toHaveBeenCalledOnce()
  })

  it("pauses detached media and preserves its position for a slide pair", () => {
    const old = player() as unknown as HTMLMediaElement
    adoptMedia("slide:video", old)
    releaseMedia("slide:video", old, { keepPosition: true })
    expect(old.muted).toBe(true)
    expect(old.pause).toHaveBeenCalledOnce()
    const next = { currentTime: 0, duration: 60, readyState: 1 } as HTMLMediaElement
    adoptMedia("slide:video", next)
    expect(next.currentTime).toBeGreaterThanOrEqual(17)
    releaseMedia("slide:video", next)
  })
})
