// Renders stage.html to frames, then to selah-26-promo.mp4.
//   node render.mjs              full film, 30fps
//   node render.mjs 3.5,12,20    stills at those seconds (frames/s<t>.png), for checking
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
import { mkdir, rm } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { fileURLToPath, pathToFileURL } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const FPS = 30, END = 40
const only = process.argv[2] ? process.argv[2].split(",").map(Number) : null
const out = join(here, only ? "stills" : "frames")

const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
await page.goto(pathToFileURL(join(here, "stage.html")).href)
await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 })
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true })

const times = only ?? Array.from({ length: END * FPS }, (_, i) => i / FPS)
for (const [n, t] of times.entries()) {
  await page.evaluate(t => seek(t), t)
  const name = only ? `s${t}.png` : `${String(n).padStart(5, "0")}.jpg`
  await page.screenshot({ path: join(out, name), type: only ? "png" : "jpeg", ...(only ? {} : { quality: 95 }) })
  if (!only && n % 150 === 0) console.log(`frame ${n}/${times.length}`)
}
await browser.close()

if (!only) {
  execFileSync("ffmpeg", ["-y", "-v", "error", "-framerate", String(FPS), "-i", join(out, "%05d.jpg"),
    "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    join(here, "selah-26-promo.mp4")], { stdio: "inherit" })
  console.log("wrote selah-26-promo.mp4")
}
