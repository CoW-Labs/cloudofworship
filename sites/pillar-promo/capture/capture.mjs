// Drives the real Pillar panel (mobile) through the film's Saturday night and saves each
// state the film shows, at 3x: assets/app/<name>.webp, listed in assets/app/shots.json.
// The API is mocked (session.mjs) and Pillar's replies are scripted below, so no account,
// model or network is needed.
//   1. In a checkout of feat/pillar: npm ci --ignore-scripts && npx nuxt dev   (localhost:3000)
//   2. node capture/capture.mjs   (in sites/pillar-promo; needs ffmpeg for WebP)
import { openSession, setApply, BG } from "./session.mjs"
import { mkdir, writeFile, unlink } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, "../assets/app")
await mkdir(OUT, { recursive: true })
const { browser, page } = await openSession({ width: 390, height: 844, scale: 3 })
page.on("pageerror", e => console.log("page error:", e.message.slice(0, 160)))
const wait = ms => page.waitForTimeout(ms)
const shots = []
const shot = async (name, settle = 350) => {
  await wait(settle)
  const png = join(OUT, `${name}.png`)
  await page.screenshot({ path: png })
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-c:v", "libwebp", "-quality", "88", join(OUT, `${name}.webp`)])
  await unlink(png)
  shots.push(name)
  console.log("shot", name)
}
// The app's one-time "New feature" intro opens when the first scripture slide lands.
const dismiss = async () => {
  for (const name of ["Got it", "Not now"]) {
    const b = page.getByRole("button", { name, exact: true })
    if (await b.count() && await b.first().isVisible()) { await b.first().click(); await wait(700) }
  }
}
const push = ev => page.evaluate(e => window.__pillar(e), ev)
const end = () => page.evaluate(() => window.__pillarEnd())
const composer = page.locator("textarea[aria-label='Message Pillar']")

// Types into the composer, a shot every `every` characters.
const typeOut = async (prefix, text, every = 6) => {
  await composer.click()
  for (let i = 0; i < text.length; i++) {
    await page.keyboard.type(text[i])
    if ((i + 1) % every === 0 || i === text.length - 1) await shot(`${prefix}-type${String(i + 1).padStart(3, "0")}`, 60)
  }
}
// Streams a reply a few words at a time, a shot after each piece.
const streamText = async (prefix, text, words = 3) => {
  const parts = text.split(/(?<= )/)
  for (let i = 0; i < parts.length; i += words) {
    await push({ type: "messageDelta", text: parts.slice(i, i + words).join("") })
    await shot(`${prefix}-say${String(i).padStart(3, "0")}`, 90)
  }
}
const steps = async (prefix, list) => {
  for (const [i, text] of list.entries()) { await push({ type: "progress", text }); await shot(`${prefix}-step${i}`, 500) }
}
const send = async prefix => {
  await page.getByRole("button", { name: "Send message" }).click()
  await shot(`${prefix}-sent`, 250)
  await shot(`${prefix}-ack`, 900)
}
// After a reply ends, the panel adds its changes to the schedule (there is no Apply step).
const finish = async (prefix, text) => {
  await push({ type: "message", text }); await end()
  await shot(`${prefix}-adding`, 120)
  await wait(2500)
  await dismiss()
  await shot(`${prefix}-done`, 400)
}

import { GLORY, PRAISE, HOLY, NEW, NEW_LYRICS, after } from "./service.mjs"

// ── Saturday, 11:48pm: the schedule has only Welcome and Announcements ──
await page.getByText("Sunday Service, Dec 14").first().click(); await wait(2500)
await shot("home", 600)
await page.getByRole("button", { name: "Pillar", exact: true }).first().click()
await shot("open", 2600)

// ── 1. Build a service from one sentence ──
await typeOut("a", "Build Sunday after the welcome: two praise songs, a worship song, Psalm 23, then the sermon")
await send("a")
await steps("a", ["Reading your message", "Searching songs", "Looking up the passage", "Adding to your schedule"])
setApply({
  songs: [GLORY, PRAISE, HOLY],
  slides: [
    { slideId: "p1", songId: "g1", position: { after: "sl0" } },
    { slideId: "p2", songId: "g2", position: { after: "sl0" } },
    { slideId: "p3", songId: "g3", position: { after: "sl0" } },
    { slideId: "p4", slide: { kind: "scripture", ref: "19:23:1-6", label: "Psalm 23", version: "KJV" }, position: { after: "sl0" } },
    { slideId: "p5", slide: { kind: "text", heading: "Walk by faith", body: "Pastor Sam" }, position: { after: "sl0" } },
  ],
})
await push({
  type: "preview", draftId: "d1", version: 1, items: [
    { opId: "o1", kind: "addSong", song: { title: GLORY.title, artist: GLORY.artist }, position: after("sl0", "Welcome") },
    { opId: "o2", kind: "addSong", song: { title: PRAISE.title, artist: PRAISE.artist }, position: after("sl0", "Welcome") },
    { opId: "o3", kind: "addSong", song: { title: HOLY.title, artist: HOLY.artist }, position: after("sl0", "Welcome") },
    { opId: "o4", kind: "slide", slideId: "p4", slide: { kind: "scripture", ref: "19:23:1-6", label: "Psalm 23", version: "KJV", passage: { label: "Psalm 23", version: "KJV", verses: [{ verse: 1, text: "The LORD is my shepherd; I shall not want." }, { verse: 2, text: "He maketh me to lie down in green pastures: he leadeth me beside the still waters." }], more: 4 } }, position: after("sl0", "Welcome") },
    { opId: "o5", kind: "slide", slideId: "p5", slide: { kind: "text", heading: "Walk by faith", body: "Pastor Sam" }, position: after("sl0", "Welcome") },
  ],
})
await shot("a-draft", 700)
const A_TEXT = "Done. Two hymns to open, **Holy, Holy, Holy** for worship, then Psalm 23 and the sermon."
await streamText("a", A_TEXT)
await finish("a", A_TEXT)

// ── 2. A photo of the minister's notes ──
await page.locator("input[type=file][accept='image/*']").setInputFiles(join(HERE, "../assets/notes.jpg"))
await shot("b-photo", 2500)
await typeOut("b", "Pastor Sam's notes for the sermon", 5)
await send("b")
await steps("b", ["Reading your notes", "Looking up the passage", "Adding to your schedule"])
const pt = (id, heading, body, ref, label) => [
  { slideId: id, slide: { kind: "text", heading, body }, position: { after: "p5" } },
  { slideId: `${id}s`, slide: { kind: "scripture", ref, label, version: "KJV" }, position: { after: "p5" } },
]
setApply({
  songs: [],
  slides: [
    ...pt("n1", "Faith sees the road", "before it's paved", "58:11:1", "Hebrews 11:1"),
    ...pt("n2", "Faith moves", "when God says go", "1:12:1", "Genesis 12:1"),
    ...pt("n3", "Faith rests", "in the One who leads", "2:13:21", "Exodus 13:21"),
    { slideId: "n4", slide: { kind: "text", heading: "He goes before us", body: "" }, position: { after: "p5" } },
  ],
})
const preview = (id, kind, slide) => ({ opId: `o${id}`, kind: "slide", slideId: id, slide, position: after("p5", "Walk by faith") })
await push({
  type: "preview", draftId: "d2", version: 1, items: [
    preview("n1", "text", { kind: "text", heading: "Faith sees the road", body: "before it's paved" }),
    preview("n1s", "scripture", { kind: "scripture", ref: "58:11:1", label: "Hebrews 11:1", version: "KJV" }),
    preview("n2", "text", { kind: "text", heading: "Faith moves", body: "when God says go" }),
    preview("n2s", "scripture", { kind: "scripture", ref: "1:12:1", label: "Genesis 12:1", version: "KJV" }),
    preview("n3", "text", { kind: "text", heading: "Faith rests", body: "in the One who leads" }),
    preview("n3s", "scripture", { kind: "scripture", ref: "2:13:21", label: "Exodus 13:21", version: "KJV" }),
    preview("n4", "text", { kind: "text", heading: "He goes before us", body: "" }),
  ],
})
await shot("b-draft", 700)
const B_TEXT = "Pastor Sam's three points are in, each with its verse in KJV, and the closing line."
await streamText("b", B_TEXT)
await finish("b", B_TEXT)

// ── 3. The song leader's lyrics, pasted ──
await composer.click()
await page.evaluate(text => {
  const area = document.querySelector("textarea[aria-label='Message Pillar']")
  const data = new DataTransfer(); data.setData("text/plain", text)
  area.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
}, NEW_LYRICS)
await shot("c-paste", 800)
await typeOut("c", "Tobi's new song, after the sermon", 5)
await send("c")
await steps("c", ["Reading the lyrics", "Checking for songs that already exist", "Adding to your schedule"])
setApply({ songs: [NEW], slides: [{ slideId: "c1", songId: "g4", position: { after: "n4" } }] })
await push({
  type: "preview", draftId: "d3", version: 1, items: [
    { opId: "c0", kind: "newSong", title: NEW.title, artist: NEW.artist, visibility: "private", lyrics: NEW_LYRICS },
    { opId: "c1", kind: "addSong", song: { title: NEW.title, artist: NEW.artist, isNew: true }, position: after("n4", "He goes before us") },
  ],
})
await shot("c-draft", 700)
const C_TEXT = "**You Go Before Us** is saved, verses and chorus split, and it's after the sermon. Sunday's ready."
await streamText("c", C_TEXT)
await finish("c", C_TEXT)

// ── The finished schedule ──
await page.getByRole("button", { name: "Close Pillar" }).click(); await wait(1500)
await dismiss()
// Adding opens the newest slide in the editor; its close button goes back to the whole schedule.
await page.mouse.click(23, 79); await wait(1200)
await shot("schedule", 1500)
await page.mouse.wheel(0, 600); await shot("schedule2", 900)
await page.mouse.move(195, 400); await page.mouse.wheel(0, -3000); await shot("schedule-top", 900)

// ── The ending: Pillar's own reply, typing dots first, then the words, a piece at a time ──
await page.getByRole("button", { name: "Pillar", exact: true }).first().click(); await wait(1500)
await page.getByRole("button", { name: "New chat" }).click(); await wait(1500)
await composer.click(); await page.keyboard.type("Hi Pillar")
await page.getByRole("button", { name: "Send message" }).click(); await wait(1600)
// Crops of the reply row alone, on the panel's own background.
const row = async name => {
  const box = await page.locator(".pillar-theirs").last().boundingBox()
  const clip = { x: 0, y: Math.max(0, box.y - 18), width: 390, height: 120 }
  const png = join(OUT, `${name}.png`)
  await page.screenshot({ path: png, clip })
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-c:v", "libwebp", "-quality", "92", join(OUT, `${name}.webp`)]); await unlink(png)
  shots.push(name); console.log("shot", name)
}
await row("end-typing")
const HELLO = "Hey you! Sunday won't wait, how can I help?"
const words = HELLO.split(/(?<= )/)
for (let i = 0; i < words.length; i++) { await push({ type: "messageDelta", text: words[i] }); await wait(120); await row(`end-say${String(i).padStart(2, "0")}`) }
await push({ type: "message", text: HELLO }); await end(); await wait(600); await row("end-said")

await writeFile(join(OUT, "shots.json"), JSON.stringify(shots, null, 1))
await browser.close()
void BG
