import { describe, expect, it, vi } from "vitest"
import { writeOpfsInWorker } from "~/utils/opfsWorkerWrite"

const streamOf = (...chunks: number[][]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(new Uint8Array(chunk)))
      controller.close()
    },
  })

const fakeWorker = (reply: (request: any) => any) => {
  const requests: any[] = []
  const worker: any = {
    terminate: vi.fn(),
    postMessage(request: any) {
      requests.push(request)
      queueMicrotask(() => worker.onmessage({ data: reply(request) }))
    },
  }
  return { worker, requests }
}

describe("writeOpfsInWorker", () => {
  it("opens, sends every chunk in order, closes and lets the worker go", async () => {
    const { worker, requests } = fakeWorker(() => ({ ok: true }))
    await writeOpfsInWorker(["cow-media", "file"], streamOf([1, 2], [3]), () => worker)
    expect(requests.map(({ type }) => type)).toEqual(["open", "chunk", "chunk", "close"])
    expect([...requests[1].data, ...requests[2].data]).toEqual([1, 2, 3])
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it("keeps the error's name, so a full disk is still handled as one", async () => {
    const { worker } = fakeWorker(({ type }) =>
      type === "chunk" ? { ok: false, name: "QuotaExceededError", message: "full" } : { ok: true }
    )
    await expect(
      writeOpfsInWorker(["file"], streamOf([1]), () => worker)
    ).rejects.toMatchObject({ name: "QuotaExceededError" })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
})
