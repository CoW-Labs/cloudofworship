// Renders stage.html to frames, then to selah-26-promo.mp4 with the music bed.
//   node render.mjs              full film, 30fps, with sound
//   node render.mjs 3.5,12,20    stills at those video seconds (stills/s<t>.png), for checking
//   node render.mjs v [times]    the 9:16 cut for Instagram Reels (selah-26-reels.mp4, stills/v<t>.png)
//
// Times here are video (music) times. music/timing.json maps them back to the stage's
// own timeline, so every scene change lands on a beat, and passes the beat pulse in.
// Rebuild the bed and timing with: python3 music/score.py
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")
import { mkdir, rm, readFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { cpus } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const FPS = 30
const args = process.argv.slice(2), V = args.includes("v")
const times_ = args.find(a => /^[\d.,]+$/.test(a))
const only = times_ ? times_.split(",").map(Number) : null
const out = join(here, only ? "stills" : V ? "frames-v" : "frames")
const [VW, VH] = V ? [1080, 1920] : [1920, 1080]
const { anchors, beats, stop, end: END } = JSON.parse(await readFile(join(here, "music/timing.json"), "utf8"))

// video time → stage time, piecewise linear through the anchors
function stageTime(v) {
  for (let i = 1; i < anchors.length; i++) {
    const [s0, v0] = anchors[i - 1], [s1, v1] = anchors[i]
    if (v <= v1) return s0 + (s1 - s0) * (v - v0) / (v1 - v0)
  }
  return anchors.at(-1)[0]
}
// 1 on each beat, decaying over ~120ms; silent after the music stops
function beatAt(v) {
  let n = -1
  for (let i = 0; i < beats.length && beats[i] <= v + 1e-6; i++) n = i
  if (n < 0 || v > stop + .05) return { pulse: 0, n: Math.max(n, 0) }
  return { pulse: Math.exp(-(v - beats[n]) / .12), n }
}

if (!only) await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] })
const times = only ?? Array.from({ length: END * FPS }, (_, i) => i / FPS)
const workers = only ? 1 : Math.max(1, Math.min(4, cpus().length - 1))
let done = 0
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 })
  await page.goto(pathToFileURL(join(here, "stage.html")).href + (V ? "?v" : ""))
  await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 })
  for (let n = w; n < times.length; n += workers) {
    const v = times[n]
    await page.evaluate(([t, b]) => seek(t, b), [stageTime(v), beatAt(v)])
    const name = only ? `${V ? "v" : "s"}${v}.png` : `${String(n).padStart(5, "0")}.jpg`
    await page.screenshot({ path: join(out, name), type: only ? "png" : "jpeg", ...(only ? {} : { quality: 95 }) })
    if (!only && ++done % 150 === 0) console.log(`frame ${done}/${times.length}`)
  }
}))
await browser.close()

if (!only) {
  const enc = (crf, file, extra = []) => execFileSync("ffmpeg", ["-y", "-v", "error", "-framerate", String(FPS), "-i", join(out, "%05d.jpg"),
    "-i", join(here, "music/bed.wav"), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), ...extra,
    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", join(here, file)], { stdio: "inherit" })
  if (V) {
    // Reels: H.264 high profile, 30fps, AAC 48 kHz, under Instagram's bitrate ceiling
    enc(21, "selah-26-reels.mp4", ["-tune", "grain", "-profile:v", "high", "-maxrate", "20M", "-bufsize", "40M", "-ar", "48000"])
    console.log("wrote selah-26-reels.mp4")
  } else {
    enc(15, "selah-26-promo.mp4")
    enc(22, "selah-26-promo-share.mp4", ["-tune", "grain"])
    console.log("wrote selah-26-promo.mp4 and selah-26-promo-share.mp4")
  }
}
