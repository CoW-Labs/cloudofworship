import type { OpfsWriteReply, OpfsWriteRequest } from "~/workers/opfsWrite.worker"

const createWriteWorker = () =>
  new Worker(new URL("../workers/opfsWrite.worker.ts", import.meta.url), {
    type: "module",
  })

/**
 * Streams a file into the browser's private storage through a worker, for
 * browsers that cannot write one from the page (Safari before 26). Chunks go
 * one at a time, so a long video is never held in memory.
 */
export const writeOpfsInWorker = async (
  path: string[],
  stream: ReadableStream<Uint8Array>,
  createWorker: () => Worker = createWriteWorker
) => {
  const worker = createWorker()
  const reader = stream.getReader()
  const send = (request: OpfsWriteRequest) =>
    new Promise<void>((resolve, reject) => {
      worker.onerror = () => reject(new Error("The media writer stopped."))
      worker.onmessage = ({ data }: MessageEvent<OpfsWriteReply>) =>
        data.ok ? resolve() : reject(new DOMException(data.message, data.name))
      worker.postMessage(request)
    })

  try {
    await send({ type: "open", path })
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      await send({ type: "chunk", data: value })
    }
    await send({ type: "close" })
  } catch (error) {
    await reader.cancel(error).catch(() => {})
    throw error
  } finally {
    // Also lets go of the file if it was still open.
    worker.terminate()
  }
}
