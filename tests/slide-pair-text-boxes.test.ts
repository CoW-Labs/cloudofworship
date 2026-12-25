import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { Slide, TextBox } from "~/types"
import { boxFrameStyle, boxTextStyle, flowBoxFor } from "~/utils/textBoxes"

const verse: TextBox = {
  id: "slot-0", x: 0.1, y: 0.2, w: 0.5, h: 0.3, z: 2, source: 0,
  alignment: "right", color: "#ff0000", fontSizePercent: 150, bold: true, font: "Lora",
}
const added: TextBox = { id: "extra", x: 0, y: 0, w: 0.2, h: 0.2, source: "custom", html: "<p>Hi</p>" }
const slide = (style: Partial<Slide["slideStyle"]> = {}, type = "bible", layout = "bible") =>
  ({ id: "s", type, layout, contents: ["", ""], slideStyle: { textBoxes: [verse, added], ...style } }) as unknown as Slide

describe("text boxes in a pair's short strips", () => {
  it("keeps the box's look and drops where it sat", () => {
    const style = boxTextStyle(flowBoxFor(slide(), 0)!)
    expect(style).toEqual({
      textAlign: "right",
      color: "#ff0000",
      fontSize: "150%",
      "--box-scale": "1.5",
      "--box-font": '"Lora", sans-serif',
    })
  })

  it("has nothing for a slot without a box, or a slide without boxes", () => {
    expect(flowBoxFor(slide(), 1)).toBeUndefined()
    expect(flowBoxFor(slide({ textBoxes: undefined }), 0)).toBeUndefined()
    expect(flowBoxFor(null, 0)).toBeUndefined()
  })

  it("leaves a template's colour out, so its strip stays readable", () => {
    const template = slide({ designedBackground: true }, "text", "heading-and-subtitle")
    const box = flowBoxFor(template, 0)!
    expect(box.color).toBeUndefined()
    expect(box).toMatchObject({ alignment: "right", bold: true })
    // The slide itself is never changed.
    expect(template.slideStyle!.textBoxes![0]!.color).toBe("#ff0000")
  })

  it("still places a full box exactly where it was put", () => {
    expect(boxFrameStyle(verse)).toMatchObject({
      left: "10%", top: "20%", width: "50%", height: "30%", zIndex: 2, textAlign: "right",
    })
  })
})

// No component renderer in this project's tests, so the wiring is read.
describe("which pair layouts place boxes", () => {
  const read = (file: string) => readFileSync(new URL(`../app/components/${file}`, import.meta.url), "utf8")

  it("flows only where the text is fitted to a strip, whatever the slide's pair stamp", () => {
    expect(read("live/LiveProjectionOnly.vue")).toContain(':flow-text="fitText"')
    expect(read("live/LiveContent.vue")).toContain(':flow-text="flowText"')
    expect(read("slides/SlideContentByLayout.vue")).not.toContain("livePair")
  })
})
