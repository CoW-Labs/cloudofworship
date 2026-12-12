import { afterEach, expect, it, vi } from "vitest"
import { effectScope } from "vue"
import { usePillarDictation } from "~/composables/usePillarDictation"

afterEach(() => vi.unstubAllGlobals())

function microphone() {
  const stop = vi.fn()
  return { stop, stream: { getTracks: () => [{ stop }] } as unknown as MediaStream }
}

it("stops a delayed waveform stream from an earlier browser dictation", async () => {
  class Recognition {
    onend: (() => void) | null = null
    start() {}
    stop() { this.onend?.() }
  }
  const first = Promise.withResolvers<MediaStream>()
  const second = Promise.withResolvers<MediaStream>()
  const getUserMedia = vi.fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } })
  vi.stubGlobal("window", { SpeechRecognition: Recognition })

  const scope = effectScope()
  const dictation = scope.run(() => usePillarDictation(vi.fn(), { transcribe: vi.fn() }))!
  try {
    await dictation.start()
    dictation.stop()
    await dictation.start()

    const stale = microphone()
    first.resolve(stale.stream)
    await first.promise
    expect(stale.stop).toHaveBeenCalledOnce()

    const current = microphone()
    second.resolve(current.stream)
    await second.promise
    expect(current.stop).not.toHaveBeenCalled()
    dictation.stop()
    expect(current.stop).toHaveBeenCalledOnce()
  } finally {
    scope.stop()
  }
})

it("releases a server dictation stream granted after the panel closes", async () => {
  const permission = Promise.withResolvers<MediaStream>()
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => permission.promise } })
  vi.stubGlobal("window", {})
  const recorder = vi.fn()
  Object.assign(recorder, { isTypeSupported: () => true })
  vi.stubGlobal("MediaRecorder", recorder)

  const scope = effectScope()
  const dictation = scope.run(() => usePillarDictation(vi.fn(), { transcribe: vi.fn() }))!
  const starting = dictation.start()
  scope.stop()
  const mic = microphone()
  permission.resolve(mic.stream)
  await starting

  expect(mic.stop).toHaveBeenCalledOnce()
  expect(recorder).not.toHaveBeenCalled()
})
