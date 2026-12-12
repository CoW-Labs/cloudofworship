// Captures Selah chapters with their background films playing, frame by frame.
import { mkdir, writeFile } from "node:fs/promises"
import { setTimeout as delay } from "node:timers/promises"
import { launch } from "./cdp.mjs"
const FPS = 30
const only = process.argv.slice(2)
const all = [["start", 2.2], ["opening", 3.6], ["quiz", 3.4], ["made", 6.6], ["songs", 5.2], ["live", 6.6], ["scripture", 4.8], ["moments", 4.6], ["team", 5.2]]
const scenes = only.length ? all.filter(([n]) => only.includes(n)) : all
const { command, evaluate, close } = await launch(1560, 836, ["--disable-web-security", "--autoplay-policy=no-user-gesture-required"])
const SEEK = (f) => `(async()=>{A.forEach(a=>{try{a.currentTime=${f * 1000 / FPS}}catch{}});
  await Promise.all(V.map(([v,b])=>new Promise(r=>{let t=b+${f / FPS};const d=v.duration||1;t=t%d;
    if(Math.abs(v.currentTime-t)<0.004)return r();const done=()=>r();v.addEventListener('seeked',done,{once:true});v.currentTime=t;setTimeout(done,2000)})));
  return true})()`
try {
  for (const [name, secs] of scenes) {
    await command("Page.navigate", { url: "about:blank" })
    const hash = name === "start" ? "" : `#${name}`
    await command("Page.navigate", { url: `http://localhost:8766/recap/index.html?sample${hash}` })
    await delay(6000)
    await evaluate(`document.querySelector(".preloader-start")?.click()`)
    const wait = name === "start" ? 50 : 3800
    await delay(wait)
    const n = await evaluate(`window.requestAnimationFrame=()=>0;
      window.V=[...document.querySelectorAll("video")].filter(v=>v.readyState>=2).map(v=>{v.pause();return [v,Math.max(0,v.currentTime-${wait / 1000})]});
      window.A=document.getAnimations({subtree:true}); A.forEach(a=>a.pause()); A.length+"/"+V.length`)
    await mkdir(`cap/${name}`, { recursive: true })
    for (let f = 0; f < Math.round(secs * FPS); f++) {
      await evaluate(SEEK(f)); await delay(25)
      const { data } = await command("Page.captureScreenshot", { format: "jpeg", quality: 90 })
      await writeFile(`cap/${name}/${f}.jpg`, Buffer.from(data, "base64"))
    }
    console.log(name, "animations/videos", n, Math.round(secs * FPS), "frames")
  }
} finally { await close() }
