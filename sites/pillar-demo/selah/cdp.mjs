import { spawn } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
export async function launch(width, height, extra = []) {
  const profile = await mkdtemp(join(tmpdir(), "demo-chrome-"))
  const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ["--headless=new", "--disable-gpu", "--remote-debugging-port=0", "--allow-file-access-from-files", ...extra, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" })
  let port
  for (let i = 0; i < 100 && !port; i++) {
    port = await readFile(join(profile, "DevToolsActivePort"), "utf8").then(c => c.split("\n")[0], () => null)
    if (!port) await delay(100)
  }
  const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json())
  const socket = new WebSocket(pages.find(p => p.type === "page").webSocketDebuggerUrl)
  await new Promise(r => socket.addEventListener("open", r, { once: true }))
  let id = 0; const pending = new Map()
  socket.addEventListener("message", e => { const m = JSON.parse(e.data); const p = pending.get(m.id); if (!p) return; pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) })
  const command = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })) })
  const evaluate = async expr => { const r = await command("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "eval failed"); return r.result.value }
  await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false })
  const close = async () => { socket.close(); chrome.kill(); await rm(profile, { recursive: true, force: true, maxRetries: 4 }) }
  return { command, evaluate, close }
}
