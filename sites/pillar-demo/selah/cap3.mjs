import { mkdir, writeFile } from "node:fs/promises"
import { setTimeout as delay } from "node:timers/promises"
import { launch } from "./cdp.mjs"
const FPS = 30
const scenes = [["made", 6.6], ["live", 6.6]]
const { command, evaluate, close } = await launch(1560, 836)
async function grab(dir, f) {
  const { data } = await command("Page.captureScreenshot", { format: "jpeg", quality: 92 })
  await writeFile(`${dir}/${f}.jpg`, Buffer.from(data, "base64"))
}
try {
  for (const [name, secs] of scenes) {
    await command("Page.navigate", { url: "about:blank" })
    await command("Page.navigate", { url: `http://localhost:8766/recap/index.html?sample#${name}` })
    await delay(5000)
    await evaluate(`document.querySelector(".preloader-start")?.click()`)
    await delay(3800)
    const n = await evaluate(`window.requestAnimationFrame=()=>0; document.querySelectorAll("video").forEach(v=>v.pause()); window.A=document.getAnimations({subtree:true}); A.forEach(a=>a.pause()); A.length`)
    await mkdir(`cap/${name}`, { recursive: true })
    for (let f = 0; f < secs * FPS; f++) { await evaluate(`A.forEach(a=>{try{a.currentTime=${f * 1000 / FPS}}catch{}})`); await delay(30); await grab(`cap/${name}`, f) }
    console.log(name, n, "animations", Math.round(secs * FPS), "frames")
  }
} finally { await close() }
