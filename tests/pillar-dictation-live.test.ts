import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { effectScope, type EffectScope } from "vue"
import { usePillarDictation, type DictationResult } from "~/composables/usePillarDictation"
import { dictationCorrected } from "~/utils/pillar"

let sockets: FakeSocket[]
let worklet: { port: { onmessage: ((event: { data: { audio: ArrayBuffer } }) => void) | null } }
let recognitions: FakeRecognition[]
let scope: EffectScope
let trackStop: ReturnType<typeof vi.fn>

class FakeSocket {
  sent: (string | ArrayBuffer)[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  closed = false
  constructor(public url: string) { sockets.push(this) }
  send(data: string | ArrayBuffer) { this.sent.push(data) }
  close() { this.closed = true }
  says(message: object) { this.onmessage?.({ data: JSON.stringify(message) }) }
  get types() { return this.sent.map((data) => (typeof data === "string" ? JSON.parse(data).type : "audio")) }
}
class FakeRecognition {
  onresult: ((event: any) => void) | null = null
  onend: (() => void) | null = null
  constructor() { recognitions.push(this) }
  start() {}
  stop() { this.onend?.() }
  hears(transcript: string) { this.onresult?.({ results: [Object.assign([{ transcript }], { isFinal: true })] }) }
}
class FakeRecorder {
  static isTypeSupported = () => true
  state = "inactive"
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start() { this.state = "recording" }
  stop() {
    this.state = "inactive"
    this.ondataavailable?.({ data: new Blob(["clip"]) })
    this.onstop?.()
  }
}
const node = () => ({ connect: (next: unknown) => next, disconnect() {}, start() {}, stop() {}, frequency: {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } })
class FakeContext {
  sampleRate: number
  state = "running"
  currentTime = 0
  audioWorklet = { addModule: async () => {} }
  constructor(options?: { sampleRate: number }) { this.sampleRate = options?.sampleRate ?? 48_000 }
  createMediaStreamSource = node
  createAnalyser = node
  createOscillator = node
  createGain = node
  close = async () => {}
  resume = async () => {}
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
const speak = () => worklet.port.onmessage?.({ data: { audio: new ArrayBuffer(8) } })

function dictate({ speech = true, transcribe = vi.fn(async () => "Add Way Maker") } = {}) {
  vi.stubGlobal("window", { AudioContext: FakeContext, ...(speech ? { SpeechRecognition: FakeRecognition } : {}) })
  const onText = vi.fn()
  const ends: DictationResult[] = []
  scope = effectScope()
  const dictation = scope.run(() =>
    usePillarDictation(onText, { transcribe, live: () => ({ url: "wss://api.test/stream", token: "t" }), onEnd: (result) => ends.push(result) })
  )!
  return { dictation, onText, ends, transcribe }
}

beforeEach(() => {
  sockets = []
  recognitions = []
  trackStop = vi.fn()
  vi.stubGlobal("navigator", { language: "en-NG", mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: trackStop }] }) } })
  vi.stubGlobal("AudioContext", FakeContext)
  vi.stubGlobal("WebSocket", FakeSocket)
  vi.stubGlobal("MediaRecorder", FakeRecorder)
  vi.stubGlobal("AudioWorkletNode", class { port = { onmessage: null }; constructor() { worklet = this as any } })
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

it("streams to Deepgram even where the browser has its own recognition, keeping words said while connecting", async () => {
  const { dictation, onText, ends, transcribe } = dictate()
  await dictation.start()
  await settled()
  speak()
  const [socket] = sockets
  socket!.onopen!()
  speak()
  expect(socket!.types).toEqual(["Start", "audio", "audio"])
  expect(JSON.parse(socket!.sent[0] as string)).toMatchObject({ token: "t", language: "en-NG", sampleRate: 16_000 })
  expect(socket!.url).not.toContain("t=")

  socket!.says({ type: "ready" })
  socket!.says({ type: "text", text: "Add Way" })
  expect(onText).toHaveBeenLastCalledWith("Add Way", false)

  const finished = dictation.finish()
  await settled()
  expect(dictation.transcribing.value).toBe(true)
  expect(socket!.types.at(-1)).toBe("Finish")
  socket!.says({ type: "done", text: "Add Way Maker." })
  await finished

  expect(onText).toHaveBeenLastCalledWith("Add Way Maker.", true)
  expect(ends).toEqual([expect.objectContaining({ source: "live", text: "Add Way Maker." })])
  expect(recognitions).toHaveLength(0)
  expect(transcribe).not.toHaveBeenCalled()
  expect(trackStop).toHaveBeenCalled()
})

it("carries on with the browser when the connection drops, then uses the recording so nothing is lost", async () => {
  const { dictation, onText, ends } = dictate({ transcribe: vi.fn(async () => "Add Way Maker after the welcome") })
  await dictation.start()
  await settled()
  sockets[0]!.onopen!()
  sockets[0]!.says({ type: "text", text: "Add Way" })
  sockets[0]!.onclose!()
  expect(dictation.listening.value).toBe(true)
  recognitions[0]!.hears("the welcome")
  expect(onText).toHaveBeenLastCalledWith("Add Way the welcome", false)

  await dictation.finish()
  expect(onText).toHaveBeenLastCalledWith("Add Way Maker after the welcome", true)
  expect(ends).toEqual([expect.objectContaining({ source: "clip", fallback: "network" })])
})

it("keeps the browser's words when the server can't be reached at all", async () => {
  const { dictation, onText, ends } = dictate({ transcribe: vi.fn(async () => Promise.reject(new TypeError("offline"))) })
  await dictation.start()
  await settled()
  sockets[0]!.onerror!()
  recognitions[0]!.hears("Add Way Maker")
  await dictation.finish()

  expect(onText).toHaveBeenLastCalledWith("Add Way Maker", true)
  expect(dictation.error.value).toBeNull()
  expect(ends).toEqual([expect.objectContaining({ source: "browser", fallback: "network" })])
})

it("says so when every way of hearing it failed", async () => {
  const { dictation, onText, ends } = dictate({ speech: false, transcribe: vi.fn(async () => Promise.reject(new TypeError("offline"))) })
  await dictation.start()
  await settled()
  sockets[0]!.onerror!()
  await dictation.finish()

  expect(onText).not.toHaveBeenCalled()
  expect(dictation.error.value).toContain("couldn't hear that")
  expect(ends).toEqual([expect.objectContaining({ text: "", failed: "network" })])
})

it("drops late words once cancelled, and lets go of the mic", async () => {
  const { dictation, onText, ends } = dictate()
  await dictation.start()
  await settled()
  const [socket] = sockets
  dictation.cancel()
  socket!.says({ type: "text", text: "Late" })
  await settled()

  expect(onText).not.toHaveBeenCalled()
  expect(ends).toEqual([])
  expect(socket!.closed).toBe(true)
  expect(trackStop).toHaveBeenCalled()
  expect(dictation.listening.value).toBe(false)
})

it("counts a correction only when the spoken words themselves changed", () => {
  expect(dictationCorrected(["Add Nara Ekele"], "Hi. add  nara ekele, please")).toBe(false)
  expect(dictationCorrected(["Add Nara a k le"], "Add Nara Ekele")).toBe(true)
})
