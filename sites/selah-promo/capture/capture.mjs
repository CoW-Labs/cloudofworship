// Drives the real Cloud of Worship control center through the team scene and saves
// each state the film shows, at 2x: assets/cc/<name>.webp, plus where things are (boxes.json).
// The API is mocked (session.mjs), so no account or network is needed.
//   1. npm ci --ignore-scripts && npx nuxt dev   (in the repo root; the app on localhost:3000)
//   2. node capture/capture.mjs                  (in sites/selah-promo; needs ffmpeg for WebP)
import { openSession } from "./session.mjs"
import { mkdir, writeFile, unlink } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../assets/cc")
await mkdir(OUT, { recursive: true })
const { browser, page } = await openSession({ width: 1600, height: 1000, scale: 2 })
const store = (fn, arg) => page.evaluate(([src, a]) => {
  const pinia = document.querySelector("#__nuxt").__vue_app__.config.globalProperties.$pinia
  return new Function("app", "a", src)(pinia._s.get("app"), a)
}, [fn, arg])
const settle = (ms = 900) => page.waitForTimeout(ms)
const dismiss = async () => {
  for (const name of ["Got it", "Close", "Maybe later", "Not now"]) {
    const b = page.getByRole("button", { name, exact: true })
    if (await b.count() && await b.first().isVisible()) { await b.first().click(); await settle(600) }
  }
  await page.keyboard.press("Escape").catch(() => {})
}
const shots = [], boxes = {}
const measure = async name => { boxes[name] = await page.evaluate(() => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(v => Math.round(v * 10) / 10) }
  const all = [...document.querySelectorAll("body *")]
  return {
    rows: [...document.querySelectorAll("button.slide-card")].map(b => ({ id: b.id, name: b.querySelector("p, span, div")?.textContent.trim().slice(0, 30), box: r(b) })),
    cards: all.filter(e => { const b = e.getBoundingClientRect(); return b.width > 150 && b.width < 200 && b.height > 80 && b.height < 115 && b.x > 350 && b.x < 1140 && b.y < 400 && getComputedStyle(e).backgroundImage !== "none" }).map(e => ({ text: e.textContent.trim().slice(0, 30), box: r(e) })),
    search: r(document.querySelector('input[placeholder=" "]')),
    goLive: r([...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Go Live")),
    editable: [...document.querySelectorAll("[contenteditable=true]")].map(r),
    result: r(all.find(e => e.children.length < 4 && /Bible:\s*John 3:16/.test(e.textContent) && e.getBoundingClientRect().height < 60 && e.getBoundingClientRect().height > 20)),
  }
}) }
const shot = async name => { await page.mouse.move(1, 1); await settle(); const png = join(OUT, `${name}.png`); await page.screenshot({ path: png })
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-c:v", "libwebp", "-quality", "90", join(OUT, `${name}.webp`)]); await unlink(png); shots.push(name); console.log("shot", name) }

await page.getByText("Sunday Service, Dec 14").first().click()
await settle(3000)
await store(`const now = new Date().toISOString(); app.setOnlineUsers(a.map(([userId, userName]) => ({ userId, userName, avatar: "", scheduleId: "s1", joinedAt: now, theme: "light" })))`,
  [["u2", "Favour Ade"], ["u3", "Tolu Bello"], ["u4", "Inioluwa Ojo"]])
await dismiss()

await shot("z0"); await measure("z0")
// Inioluwa opens the service: Welcome goes live
const row = name => page.locator("text=" + name).last()
await row("Welcome").click(); await settle(600)
await page.getByRole("button", { name: "Go Live" }).first().click(); await settle(1500)
await page.keyboard.press("Escape"); await page.mouse.click(1000, 25); await settle(800)
await dismiss()
await shot("a0")

// Tolu opens Announcements and adds a line to it
await page.mouse.click(464, 290); await settle(1800)
await dismiss()
await shot("t0"); await measure("t0")
const ed = page.locator("[contenteditable=true]").last()
await ed.click(); await page.keyboard.press("Control+End"); await page.keyboard.press("End")
const line = " · Bring a friend"
for (let i = 0, k = 1; i < line.length; i++) { await page.keyboard.type(line[i]); if ((i + 1) % 5 === 0 || i === line.length - 1) { await settle(300); await shot(`t${k++}`) } }
await page.mouse.click(1000, 25); await settle(600)

// Lanre types John 3:16 into Quick Actions
const search = page.locator('input[placeholder=" "]').first()
await search.click()
const q = "John 3:16"
for (let i = 1; i <= q.length; i++) { await search.fill(q.slice(0, i)); await settle(500); await shot(`q${i}`) }
await measure("q9")

// Lanre adds the verse
await search.click(); await page.keyboard.press("Enter"); await settle(2500)
await dismiss(); await settle(800)
await shot("l1"); await measure("l1")

// Favour moves the reading up to second
await store(`const s = [...app.currentState.activeSlides].sort((x, y) => x.index - y.index); const k = s.findIndex(x => x.name === "Psalm 119:105"); const [m] = s.splice(k, 1); s.splice(1, 0, m); s.forEach((x, i) => x.index = i); app.setActiveSlides(s)`)
await settle(1200)
await shot("f1"); await measure("f1")

await writeFile(join(OUT, "boxes.json"), JSON.stringify({ shots, boxes }, null, 1))
await browser.close()
