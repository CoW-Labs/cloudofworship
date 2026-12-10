// Usage: node scripts/render-pillar-mascot.mjs <output-directory>
// Requires Node 22+, Chrome (or CHROME_BIN), and FFmpeg with libx264 and libvpx-vp9.
import { execFile, spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"

const run = promisify(execFile)
const size = 1080
const fps = 30
const styles = [
  { name: "wave", fragment: "greeting", seconds: 2 },
  { name: "idle", fragment: "idle", seconds: 4 },
  { name: "thinking", fragment: "thinking", seconds: 3 },
  { name: "celebrate", fragment: "celebrate", seconds: 2 },
]

if (!process.argv[2]) throw new Error("Provide an output directory.")
const output = resolve(process.argv[2])
await mkdir(output, { recursive: true })
const work = await mkdtemp(join(tmpdir(), "pillar-motion-"))
const profile = join(work, "chrome")
const chromeBin = process.env.CHROME_BIN ?? (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  : "google-chrome")
const chrome = spawn(chromeBin, [
  "--headless", "--disable-gpu", "--remote-debugging-port=0",
  `--user-data-dir=${profile}`, "about:blank",
], { stdio: "ignore" })
let launchError
chrome.on("error", error => { launchError = error })
let socket

try {
  let port
  for (let attempt = 0; attempt < 100 && !port; attempt++) {
    if (launchError) throw launchError
    if (chrome.exitCode !== null) throw new Error("Chrome exited during startup.")
    port = await readFile(join(profile, "DevToolsActivePort"), "utf8")
      .then(contents => contents.split("\n")[0], error => {
        if (error.code !== "ENOENT") throw error
      })
    if (!port) await delay(100)
  }
  if (!port) throw new Error("Chrome's DevTools port did not open.")
  const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json())
  socket = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true })
    socket.addEventListener("error", reject, { once: true })
  })

  let id = 0
  const pending = new Map()
  socket.addEventListener("message", event => {
    const response = JSON.parse(event.data)
    const request = pending.get(response.id)
    if (!request) return
    pending.delete(response.id)
    if (response.error) request.reject(new Error(response.error.message))
    else request.resolve(response.result)
  })
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  async function evaluate(expression) {
    const response = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception.description)
    return response.result.value
  }
  async function capture(path) {
    const { data } = await command("Page.captureScreenshot", { format: "png" })
    await writeFile(path, Buffer.from(data, "base64"))
  }

  const art = await readFile(new URL("../public/images/pillar-mascot.svg", import.meta.url), "utf8")
  const page = join(work, "mascot.html")
  const backdrop = join(work, "backdrop.png")
  await writeFile(page, `<!doctype html><meta charset="utf-8">
    <style>
      html, body { margin: 0; width: 100%; height: 100%; }
      body { display: grid; place-items: center; }
      body.stage {
        background:
          radial-gradient(ellipse 19% 2.8% at 50% 83%, #7445ab36, transparent 100%),
          radial-gradient(ellipse at 50% 32%, #fff 5%, #fbf7ff 54%, #eddcff 100%);
      }
      svg { width: 760px; height: 760px; }
    </style>${art}`)
  await command("Emulation.setDeviceMetricsOverride", { width: size, height: size, deviceScaleFactor: 1, mobile: false })
  await command("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } })
  const setMotion = value => command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] })
  await setMotion("no-preference")
  await command("Page.navigate", { url: pathToFileURL(page).href })
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate("Boolean(document.querySelector('svg'))")) break
    await delay(50)
  }
  await evaluate("document.body.classList.add('stage'); document.querySelector('svg').style.visibility = 'hidden'")
  await capture(backdrop)
  await evaluate("document.body.classList.remove('stage'); document.querySelector('svg').style.visibility = ''")

  for (const { name, fragment, seconds } of styles) {
    const count = await evaluate(`location.hash = ${JSON.stringify(fragment)};
      window.mascotAnimations = document.getAnimations();
      for (const animation of mascotAnimations) animation.pause();
      mascotAnimations.length`)
    if (!count) throw new Error(`No animations found for #${fragment}.`)
    const frames = join(work, name)
    await mkdir(frames)
    for (let frame = 0; frame < seconds * fps; frame++) {
      await evaluate(`for (const animation of mascotAnimations) animation.currentTime = ${frame * 1000 / fps}`)
      await capture(join(frames, `${frame}.png`))
    }
    const input = ["-framerate", String(fps), "-i", join(frames, "%d.png")]
    await Promise.all([
      run("ffmpeg", ["-y", "-v", "error", ...input, "-loop", "1", "-framerate", String(fps), "-i", backdrop,
        "-filter_complex", "[1:v][0:v]overlay=shortest=1:format=auto,format=yuv420p",
        "-c:v", "libx264", "-crf", "17", "-movflags", "+faststart", join(output, `pillar-${name}.mp4`)]),
      run("ffmpeg", ["-y", "-v", "error", ...input, "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
        "-b:v", "0", "-crf", "22", "-deadline", "good", "-cpu-used", "3", join(output, `pillar-${name}-alpha.webm`)]),
    ])
    await rm(frames, { recursive: true })
    console.log(`Rendered ${name} (${seconds}s at ${fps}fps)`)
  }
  await setMotion("reduce")
  if (await evaluate("document.getAnimations().length")) throw new Error("Reduced motion should disable mascot animations.")
} finally {
  socket?.close()
  chrome.kill()
  await rm(work, { recursive: true, force: true, maxRetries: 4 })
}
