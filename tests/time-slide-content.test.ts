import { expect, it, vi } from "vitest"
import useSlideContent from "~/composables/useSlideContent"
import { slideTypes } from "~/utils/constants"
import type { Slide } from "~/types"

vi.mock("~/store/app", () => ({ useAppStore: () => ({}) }))

it("renders a clock label as plain text, including HTML-like characters", () => {
  vi.stubGlobal("slideTypes", slideTypes)
  try {
    const contents = useSlideContent({ type: slideTypes.time } as Slide, {
      id: "clock-label",
      label: "<em>Music & prayer</em>",
    })
    expect(contents[1]).toBe('<p class="countdown-label" style="line-height: 1;">&lt;em&gt;Music &amp; prayer&lt;/em&gt;</p>')
  } finally {
    vi.unstubAllGlobals()
  }
})
