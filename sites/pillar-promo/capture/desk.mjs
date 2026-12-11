// The desktop control center, before and after Pillar's Saturday night: the same three
// requests as the phone (capture.mjs), sent through the real Pillar panel on desktop, so the
// schedule fills exactly as the app fills it. Saves assets/app/cc-*.webp at 2x and
// assets/app/cc.json, the boxes of the slide cards the film lands its slides on.
//   node capture/desk.mjs   (with `npx nuxt dev` running on a checkout of feat/pillar)
import { openSession, setApply } from "./session.mjs"
import { GLORY, PRAISE, HOLY, NEW, NEW_LYRICS, after } from "./service.mjs"
import { writeFile, unlink } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, "../assets/app")
const { browser, page } = await openSession({ width: 1600, height: 1000, scale: 2, mobile: false })
page.on("pageerror", e => console.log("page error:", e.message.slice(0, 160)))
const wait = ms => page.waitForTimeout(ms)
const shot = async name => {
  await page.mouse.move(1, 1); await wait(900)
  const png = join(OUT, `${name}.png`)
  await page.screenshot({ path: png })
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-c:v", "libwebp", "-quality", "90", join(OUT, `${name}.webp`)])
  await unlink(png); console.log("shot", name)
}
const dismiss = async () => {
  for (const name of ["Got it", "Not now"]) {
    const b = page.getByRole("button", { name, exact: true })
    if (await b.count() && await b.first().isVisible()) { await b.first().click(); await wait(700) }
  }
}
// Slide cards in the preview grid and rows in the schedule list, with their titles.
const measure = () => page.evaluate(() => {
  const r = el => { const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(v => Math.round(v * 10) / 10) }
  const all = [...document.querySelectorAll("div,button,li")]
  const bgd = e => getComputedStyle(e).backgroundImage !== "none" || e.querySelector("img,video")
  return {
    grid: all.filter(e => { const b = e.getBoundingClientRect(); return b.width > 150 && b.width < 200 && b.height > 80 && b.height < 115 && b.x > 350 && b.x < 1140 && getComputedStyle(e).backgroundImage !== "none" }).map(e => ({ text: e.textContent.trim().slice(0, 40), box: r(e) })),
    list: all.filter(e => { const b = e.getBoundingClientRect(); return b.x > 1160 && b.width > 100 && b.width < 130 && b.height > 55 && b.height < 75 && bgd(e) }).map(e => ({ text: e.parentElement.textContent.trim().slice(0, 40), box: r(e) })),
  }
})
const composer = page.locator("textarea[aria-label='Message Pillar']")
const push = ev => page.evaluate(e => window.__pillar(e), ev)
const turn = async (text, apply, items, reply) => {
  await composer.click(); await page.keyboard.type(text)
  await page.getByRole("button", { name: "Send message" }).click(); await wait(800)
  setApply(apply)
  await push({ type: "preview", draftId: `d${Math.random()}`, version: 1, items }); await wait(500)
  await push({ type: "message", text: reply }); await page.evaluate(() => window.__pillarEnd())
  await wait(3500); await dismiss()
}

await page.getByText("Sunday Service, Dec 14").first().click(); await wait(2500)
await shot("cc-0")
const meta = { "cc-0": await measure() }

await page.getByRole("button", { name: "Open Pillar, your planning partner" }).click(); await wait(2500)
await turn("Build Sunday after the welcome: two praise songs, a worship song, Psalm 23, then the sermon", {
  songs: [GLORY, PRAISE, HOLY],
  slides: [
    { slideId: "p1", songId: "g1", position: { after: "sl0" } },
    { slideId: "p2", songId: "g2", position: { after: "sl0" } },
    { slideId: "p3", songId: "g3", position: { after: "sl0" } },
    { slideId: "p4", slide: { kind: "scripture", ref: "19:23:1-6", label: "Psalm 23", version: "KJV" }, position: { after: "sl0" } },
    { slideId: "p5", slide: { kind: "text", heading: "Walk by faith", body: "Pastor Sam" }, position: { after: "sl0" } },
  ],
}, [
  { opId: "o1", kind: "addSong", song: { title: GLORY.title, artist: GLORY.artist }, position: after("sl0", "Welcome") },
  { opId: "o2", kind: "addSong", song: { title: PRAISE.title, artist: PRAISE.artist }, position: after("sl0", "Welcome") },
  { opId: "o3", kind: "addSong", song: { title: HOLY.title, artist: HOLY.artist }, position: after("sl0", "Welcome") },
  { opId: "o4", kind: "slide", slideId: "p4", slide: { kind: "scripture", ref: "19:23:1-6", label: "Psalm 23", version: "KJV" }, position: after("sl0", "Welcome") },
  { opId: "o5", kind: "slide", slideId: "p5", slide: { kind: "text", heading: "Walk by faith", body: "Pastor Sam" }, position: after("sl0", "Welcome") },
], "Done. Two hymns to open, **Holy, Holy, Holy** for worship, then Psalm 23 and the sermon.")

const pt = (id, heading, body, ref, label) => [
  { slideId: id, slide: { kind: "text", heading, body }, position: { after: "p5" } },
  { slideId: `${id}s`, slide: { kind: "scripture", ref, label, version: "KJV" }, position: { after: "p5" } },
]
const notes = [
  ...pt("n1", "Faith sees the road", "before it's paved", "58:11:1", "Hebrews 11:1"),
  ...pt("n2", "Faith moves", "when God says go", "1:12:1", "Genesis 12:1"),
  ...pt("n3", "Faith rests", "in the One who leads", "2:13:21", "Exodus 13:21"),
  { slideId: "n4", slide: { kind: "text", heading: "He goes before us", body: "" }, position: { after: "p5" } },
]
await turn("Pastor Sam's notes for the sermon", { songs: [], slides: notes },
  notes.map(n => ({ opId: `o${n.slideId}`, kind: "slide", slideId: n.slideId, slide: n.slide, position: after("p5", "Walk by faith") })),
  "Pastor Sam's three points are in, each with its verse in KJV, and the closing line.")
await turn("Tobi's new song, after the sermon", { songs: [NEW], slides: [{ slideId: "c1", songId: "g4", position: { after: "n4" } }] }, [
  { opId: "c0", kind: "newSong", title: NEW.title, artist: NEW.artist, visibility: "private", lyrics: NEW_LYRICS },
  { opId: "c1", kind: "addSong", song: { title: NEW.title, artist: NEW.artist, isNew: true }, position: after("n4", "He goes before us") },
], "**You Go Before Us** is saved, verses and chorus split, and it's after the sermon. Sunday's ready.")

await page.getByRole("button", { name: "Close Pillar" }).click(); await wait(1500); await dismiss()
// the grid is scrolled to the end, where the last slides landed
await page.mouse.move(750, 240); await page.mouse.wheel(0, 3000); await wait(600)
await shot("cc-1b")
meta["cc-1b"] = await measure()
await page.mouse.move(750, 240); await page.mouse.wheel(0, -3000); await wait(600)
await shot("cc-1")
meta["cc-1"] = await measure()
// Sunday morning: a hymn on the screen, from the schedule Pillar built
await page.getByText("Holy, Holy, Holy", { exact: true }).last().click(); await wait(1200)
await page.getByText("Holy, Holy, Holy", { exact: true }).last().dblclick(); await wait(2500); await dismiss()
await page.mouse.move(750, 240); await page.mouse.wheel(0, -3000); await wait(600)
await shot("cc-2")
meta["cc-2"] = await measure()
await writeFile(join(OUT, "cc.json"), JSON.stringify(meta, null, 1))
await browser.close()
