import { afterEach, expect, it, vi } from "vitest"
import { ref } from "vue"
import { useTranscriptMicCheck } from "../app/composables/useTranscriptMicCheck"

vi.mock("vue", async importOriginal => ({
  ...await importOriginal<typeof import("vue")>(), onBeforeUnmount: vi.fn(),
}))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup() {
  vi.useFakeTimers()
  const stop = vi.fn()
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] })
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } })
  vi.stubGlobal("requestAnimationFrame", () => 1)
  vi.stubGlobal("cancelAnimationFrame", vi.fn())
  vi.stubGlobal("AudioContext", class {
    close = async () => {}
    createMediaStreamSource = () => ({ connect: vi.fn() })
    createAnalyser = () => ({ fftSize: 32, getFloatTimeDomainData: (x: Float32Array) => x.fill(0.15) })
  })
  const busy = ref(false)
  return { busy, stopTrack: stop, getUserMedia, ...useTranscriptMicCheck(busy, () => "selected") }
}

it("meters the selected device locally and releases it after 15 seconds", async () => {
  const test = setup()
  await test.toggle()
  expect(test.getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: "selected" } } })
  expect(test.level.value).toBe(50)
  vi.advanceTimersByTime(15000)
  expect(test.stopTrack).toHaveBeenCalledOnce()
  expect(test.testing.value).toBe(false)
})

it("releases a late microphone permission grant when recording starts", async () => {
  const test = setup()
  const pending = test.toggle()
  test.busy.value = true
  await pending
  expect(test.stopTrack).toHaveBeenCalledOnce()
  expect(test.testing.value).toBe(false)
})

it("releases the input immediately when the modal closes, even before the timer ends", async () => {
  const test = setup()
  await test.toggle()
  test.stop()
  expect(test.stopTrack).toHaveBeenCalledOnce()
  expect(test.level.value).toBe(0)
  vi.advanceTimersByTime(15000)
  expect(test.stopTrack).toHaveBeenCalledOnce()
})

it("analyses live levels without creating a recording", async () => {
  const test = setup()
  const recorder = vi.fn()
  vi.stubGlobal("MediaRecorder", recorder)
  let tick = () => {}
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { tick = fn; return 1 })
  await test.toggle()
  for (let i = 0; i < 35; i++) {
    vi.advanceTimersByTime(100)
    tick()
  }
  expect(test.phase.value).toBe("speech")
  expect(test.quality.value.grade).toBe("Poor")
  vi.advanceTimersByTime(11500)
  expect(test.phase.value).toBe("done")
  expect(recorder).not.toHaveBeenCalled()
})
