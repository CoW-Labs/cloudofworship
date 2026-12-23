import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { Slide } from "~/types"
import { hexContrast } from "~/utils/colorContrast"
import { interludeThemes } from "~/utils/interlude/themes"
import { motionBackgroundOf, motionOf, showsDesignedBackground, slideFromTemplate } from "~/utils/templates/apply"
import { templateGapColor } from "~/utils/templates/gapFill"
import { starterTemplates } from "~/utils/templates/starters"
import { artRoles, paletteFor, repaint } from "~/utils/templates/themeColours"
import { canTheme, painterFor, themedArtOf, withSlideTheme, withTemplateTheme } from "~/utils/templates/themes"

const base = (): Slide => ({
  id: "slide-1", index: 0, name: "Untitled", type: "text", layout: "full-text",
  userId: "u", churchId: "c", scheduleId: "s", contents: [], slideStyle: {},
})
const ids = interludeThemes.map((t) => t.id)
const themeable = starterTemplates.filter((t) => canTheme(t.design.background))
const starter = (key: string) => starterTemplates.find((t) => t._id === `starter:${key}`)!
const publicFile = (src: string) => `public${src}`

describe("template themes", () => {
  it("covers every starter but Christmas lights", () => {
    expect(starterTemplates.filter((t) => !themeable.includes(t)).map((t) => t._id)).toEqual([
      "starter:christmas-lights",
    ])
  })

  it("has an up to date picture for every theme, with a name the API accepts", () => {
    for (const template of themeable)
      for (const id of ids) {
        const { design } = withTemplateTheme(template, id)
        for (const src of [design.background, design.motionBackground]) {
          if (!src?.startsWith("/")) continue
          expect(src).toMatch(/^\/templates\/bg\/[a-z0-9-]+\.svg$/)
          expect(existsSync(publicFile(src)), src).toBe(true)
          // Changing a theme or a picture without `npm run templates:bg` fails here.
          const colors = interludeThemes.find((t) => t.id === id)!.colors
          const original = readFileSync(publicFile(src.replace(`--${id}`, "")), "utf8")
          expect(readFileSync(publicFile(src), "utf8"), src).toBe(
            repaint(original, paletteFor(themedArtOf(src)!.art, colors))
          )
        }
      }
  })

  it("keeps every pair of colours as readable as the original", () => {
    for (const [art, roles] of Object.entries(artRoles))
      for (const theme of interludeThemes) {
        const palette = paletteFor(art, theme.colors)
        const colours = [...Object.keys(roles), "#ffffff", "#0c0f19"]
        for (const a of colours)
          for (const b of colours) {
            const before = hexContrast(a, b)
            const after = hexContrast(palette.get(a) ?? a, palette.get(b) ?? b)
            expect(after / before, `${art} ${theme.id} ${a} on ${b}`).toBeGreaterThan(0.95)
          }
      }
  })

  it("lists every colour its text uses, unless it is white or night ink", () => {
    for (const template of themeable) {
      const { art } = themedArtOf(template.design.background)!
      for (const box of template.design.boxes)
        if (!["#ffffff", "#0c0f19", "#c9ccdc", "#ffe7a8"].includes(box.color!))
          expect(artRoles[art], `${template.name} ${box.name}`).toHaveProperty([box.color!])
    }
  })

  it("moves a slide between themes and back without losing anything", () => {
    for (const template of themeable) {
      const slide = slideFromTemplate(base(), template)
      let worn = slide
      for (const id of ids) {
        worn = withSlideTheme(worn, id)!
        expect(themedArtOf(worn.background)?.themeId, template.name).toBe(id)
        expect(worn).toEqual(slideFromTemplate(base(), withTemplateTheme(template, id)))
        expect(showsDesignedBackground(worn)).toBe(true)
        expect(motionOf(worn)).toBe(motionOf(slide))
        expect(!!motionBackgroundOf(worn)).toBe(!!motionBackgroundOf(slide))
      }
      expect(withSlideTheme(worn, null), template.name).toEqual(slide)
    }
  })

  it("keeps the church's words, layout and hand-picked colours", () => {
    const slide = slideFromTemplate(base(), starter("give"))
    slide.contents = ["", "<p>Give with joy</p>"]
    const boxes = slide.slideStyle!.textBoxes!
    boxes[1] = { ...boxes[1]!, color: "#ff00aa", x: 0.2 }
    const themed = withSlideTheme(withSlideTheme(slide, "sunrise")!, "deep-water")!
    expect(themed.contents).toEqual(slide.contents)
    expect(themed.slideStyle!.textBoxes![1]).toEqual(boxes[1])
    expect(themed.slideStyle!.textBoxes![2]!.color).not.toBe(boxes[2]!.color)
  })

  it("leaves slides that no longer wear a template alone", () => {
    const slide = slideFromTemplate(base(), starter("verse"))
    expect(withSlideTheme({ ...slide, background: "https://cdn.example/a.jpg" }, "sunrise")).toBeNull()
    expect(withSlideTheme({ ...slide, slideStyle: {} }, "sunrise")).toBeNull()
    expect(withSlideTheme(slide, null)).toBeNull()
    expect(withSlideTheme(slideFromTemplate(base(), starter("christmas-lights")), "sunrise")).toBeNull()
  })

  it("paints the motion and the lower third in the theme", () => {
    const slide = withSlideTheme(slideFromTemplate(base(), starter("give")), "deep-water")!
    const paint = painterFor(slide.background)
    expect(paint("#bfe6cb")).not.toBe("#bfe6cb")
    expect(paint("#ffe7a8")).toBe("#ffe7a8")
    expect(templateGapColor(slide)).toBe(paint("#e3f5e9"))
    expect(readFileSync(publicFile(slide.background!), "utf8")).toContain(paint("#e3f5e9"))
  })
})
