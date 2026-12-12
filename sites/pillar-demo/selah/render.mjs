import { mkdir, writeFile, rm } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { launch } from "./cdp.mjs"
import { setTimeout as delay } from "node:timers/promises"
const DUR = Number(process.env.DUR ?? 15)
const only = process.argv[2] ? process.argv[2].split(",").map(Number) : null
const { command, evaluate, close } = await launch(1920, 1080)
try {
  await command("Page.navigate", { url: pathToFileURL("stage.html").href })
  for (let i = 0; i < 100; i++) { if (await evaluate("typeof seek==='function'&&document.fonts.status==='loaded'")) break; await delay(50) }
  await evaluate("document.fonts.ready.then(()=>1)")
  await rm("frames", { recursive: true, force: true }); await mkdir("frames")
  const times = only ?? Array.from({ length: Math.round(DUR * 30) }, (_, i) => i / 30)
  for (const t of times) {
    await evaluate(`seek(${t})`)
    const { data } = await command("Page.captureScreenshot", { format: "png" })
    await writeFile(`frames/${only ? "s" + t : String(Math.round(t * 30)).padStart(4, "0")}.png`, Buffer.from(data, "base64"))
  }
} finally { await close() }
