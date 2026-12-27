// Writes one file into the browser's private storage. Safari before 26 has no
// `createWritable`, and its only other way to write is a sync handle, which
// exists in workers alone. One message in, one reply out, so the page never
// sends the next chunk before this one is on disk.
type SyncHandle = {
  write(data: Uint8Array, options: { at: number }): number
  // Safari before 16.4 returned promises from these.
  truncate(size: number): void | Promise<void>
  flush(): void | Promise<void>
  close(): void | Promise<void>
}

export type OpfsWriteRequest =
  | { type: "open"; path: string[] }
  | { type: "chunk"; data: Uint8Array }
  | { type: "close" }

export type OpfsWriteReply = { ok: true } | { ok: false; name: string; message: string }

let handle: SyncHandle | undefined
let position = 0

const run = async (request: OpfsWriteRequest) => {
  if (request.type === "open") {
    let directory = await navigator.storage.getDirectory()
    for (const part of request.path.slice(0, -1)) {
      directory = await directory.getDirectoryHandle(part, { create: true })
    }
    const file = await directory.getFileHandle(request.path.at(-1)!, { create: true })
    handle = (await (file as any).createSyncAccessHandle()) as SyncHandle
    position = 0
    await handle.truncate(0)
    return
  }
  if (!handle) throw new Error("The file is not open.")
  if (request.type === "chunk") {
    const written = handle.write(request.data, { at: position })
    if (written !== request.data.byteLength) {
      throw new DOMException("The file could not be written in full.", "QuotaExceededError")
    }
    position += written
    return
  }
  await handle.flush()
  await handle.close()
  handle = undefined
}

self.onmessage = async ({ data }: MessageEvent<OpfsWriteRequest>) => {
  let reply: OpfsWriteReply = { ok: true }
  try {
    await run(data)
  } catch (error: any) {
    reply = { ok: false, name: error?.name || "Error", message: String(error?.message || error) }
  }
  self.postMessage(reply)
}
