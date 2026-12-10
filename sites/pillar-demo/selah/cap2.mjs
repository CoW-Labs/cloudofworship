import { mkdir, writeFile } from "node:fs/promises"
import { setTimeout as delay } from "node:timers/promises"
import { launch } from "./cdp.mjs"
const FPS = 30
const scenes = [["opening", 0.5], ["made", 4.2], ["songs", 4.2], ["live", 4.2], ["scripture", 4.2]]
const { command, evaluate, close } = await launch(1560, 836)
async function grab(dir, f) {
  const { data } = await command("Page.captureScreenshot", { format: "jpeg", quality: 92 })
  await writeFile(`${dir}/${f}.jpg`, Buffer.from(data, "base64"))
}
try {
  // A: preloader, then the press-start zoom
  await command("Page.navigate", { url: "http://localhost:8766/recap/index.html?sample" })
  await delay(5500)
  await evaluate(`document.querySelector(".preloader-start")?.click()`)
  await delay(50)
  await evaluate(`window.requestAnimationFrame=()=>0; document.querySelectorAll("video").forEach(v=>v.pause()); window.A=document.getAnimations({subtree:true}); A.forEach(a=>a.pause())`)
  await mkdir("cap/start", { recursive: true })
  for (let f = 0; f < 54; f++) { await evaluate(`A.forEach(a=>{try{a.currentTime=${f * 1000 / FPS}}catch{}})`); await delay(40); await grab("cap/start", f) }
  console.log("start 54 frames")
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
