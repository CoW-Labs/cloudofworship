import { mkdir, readFile, writeFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { setTimeout as delay } from "node:timers/promises"
import { launch } from "./cdp.mjs"
const SIZE = 480, FPS = 30
const states = [["greeting", 2], ["idle", 4], ["thinking", 3], ["celebrate", 2]]
const { command, evaluate, close } = await launch(SIZE, SIZE)
try {
  const art = await readFile("assets/pillar-mascot.svg", "utf8")
  await writeFile("mascot.html", `<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:transparent}svg{width:${SIZE}px;height:${SIZE}px;display:block}</style>${art}`)
  await command("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } })
  await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] })
  await command("Page.navigate", { url: pathToFileURL("mascot.html").href })
  for (let i = 0; i < 100; i++) { if (await evaluate("!!document.querySelector('svg')")) break; await delay(50) }
  for (const [name, secs] of states) {
    const n = await evaluate(`location.hash=${JSON.stringify(name)}; window.A=document.getAnimations(); A.forEach(a=>a.pause()); A.length`)
    if (!n) throw new Error("no animations for " + name)
    await mkdir(`mascot/${name}`, { recursive: true })
    for (let f = 0; f < secs * FPS; f++) {
      await evaluate(`A.forEach(a=>a.currentTime=${f * 1000 / FPS})`)
      const { data } = await command("Page.captureScreenshot", { format: "png", omitBackground: true })
      await writeFile(`mascot/${name}/${f}.png`, Buffer.from(data, "base64"))
    }
    console.log(name, secs * FPS, "frames")
  }
} finally { await close() }
