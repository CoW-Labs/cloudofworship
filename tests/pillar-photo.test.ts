import { afterEach, expect, it, vi } from "vitest"
import { preparePillarPhoto } from "../app/utils/pillarPhoto"
import { prepareImage } from "../app/workers/pillarImage"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const file = new File(["photo"], "private.jpg")
const preview = "data:image/jpeg;base64,YWJj"

function mockWorker() {
  const worker = { terminate: vi.fn(), postMessage: vi.fn(), onmessage: (_event: { data: object }) => {} }
  vi.stubGlobal("Worker", class { constructor() { return worker } })
  vi.stubGlobal("createImageBitmap", vi.fn())
  vi.stubGlobal("OffscreenCanvas", class {})
  return worker
}

it("terminates a stalled worker, ignores late progress and allows retry", async () => {
  vi.useFakeTimers()
  const worker = mockWorker()
  const report = vi.fn()
  const signal = new AbortController().signal
  const pending = preparePillarPhoto(file, signal, report)
  worker.onmessage({ data: { stage: "decode" } })
  vi.advanceTimersByTime(20_000)
  await expect(pending).rejects.toMatchObject({ name: "TimeoutError" })
  expect(worker.terminate).toHaveBeenCalledOnce()
  worker.onmessage({ data: { stage: "preview" } })
  expect(report).toHaveBeenLastCalledWith("decode", "timeout")
  const retry = preparePillarPhoto(file, signal, report)
  vi.spyOn(URL, "createObjectURL").mockReturnValueOnce("blob:full").mockReturnValueOnce("blob:thumb")
  worker.onmessage({ data: { prepared: { preview, full: new Blob(["full"]), thumb: new Blob(["thumb"]) } } })
  await expect(retry).resolves.toEqual({
    data: "YWJj", mediaType: "image/jpeg", full: "blob:full", thumb: "blob:thumb",
  })
  expect(vi.getTimerCount()).toBe(0)
})

it("cancels in-flight work when the composer resets", async () => {
  const worker = mockWorker()
  const controller = new AbortController()
  const report = vi.fn()
  const pending = preparePillarPhoto(file, controller.signal, report)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(report).toHaveBeenLastCalledWith("started", "cancelled")
})

it("reports a decoding failure without logging the file", async () => {
  const worker = mockWorker()
  const report = vi.fn()
  const pending = preparePillarPhoto(file, new AbortController().signal, report)
  worker.onmessage({ data: { stage: "decode" } })
  worker.onmessage({ data: { failed: true } })
  await expect(pending).rejects.toThrow()
  expect(report.mock.calls).toEqual([["started"], ["decode"], ["decode", "failed"]])
  expect(worker.terminate).toHaveBeenCalledOnce()
})

it("requests a reduced bitmap and caps canvas size even if the decoder ignores resizing", async () => {
  // JPEG SOF0 header for an 8000 x 6000 image.
  const jpeg = new File([new Uint8Array([255,216,255,224,0,2,255,192,0,17,8,23,112,31,64,3])], "photo.jpg")
  const close = vi.fn()
  const decode = vi.fn(async () => ({ width: 8000, height: 6000, close }))
  vi.stubGlobal("createImageBitmap", decode)
  const sizes: number[][] = []
  const full = { size: 400000 }
  const thumb = { size: 9000 }
  const encode = vi.fn().mockResolvedValueOnce({ size: 600000 }).mockResolvedValueOnce(full).mockResolvedValueOnce(thumb)
  vi.stubGlobal("OffscreenCanvas", class {
    constructor(public width: number, public height: number) { sizes.push([width, height]) }
    getContext() { return { fillRect: vi.fn(), drawImage: vi.fn() } }
    convertToBlob = encode
  })
  vi.stubGlobal("FileReader", class {
    result = preview
    onload!: () => void
    readAsDataURL() { this.onload() }
  })
  await expect(prepareImage(jpeg, vi.fn())).resolves.toEqual({ preview, full, thumb })
  expect(decode).toHaveBeenCalledWith(jpeg, expect.objectContaining({ resizeWidth: 1600, resizeHeight: 1200 }))
  expect(sizes).toEqual([[1600, 1200], [360, 270]])
  expect(close).toHaveBeenCalledOnce()
  // Two tries to get the photo under the limit, then the thumbnail.
  expect(encode).toHaveBeenCalledTimes(3)
})
