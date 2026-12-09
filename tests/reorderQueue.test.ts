import { describe, expect, it } from "vitest"

import { createReorderQueue, type SlideOrder } from "~/utils/reorderQueue"

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

describe("createReorderQueue", () => {
  it("sends one reorder at a time and merges what was asked meanwhile, newest place winning", async () => {
    const sent: [string, SlideOrder[]][] = []
    const gates: ReturnType<typeof deferred>[] = []
    const queue = createReorderQueue((path, order) => {
      sent.push([path, order])
      const gate = deferred()
      gates.push(gate)
      return gate.promise
    })

    const first = queue("s1", [{ _id: "a", index: 1 }, { _id: "b", index: 2 }])
    await null
    await null
    queue("s1", [{ _id: "b", index: 3 }, { _id: "c", index: 4 }])
    const last = queue("s1", [{ _id: "c", index: 5 }])

    expect(sent).toHaveLength(1)
    gates[0]!.resolve()
    await new Promise((r) => setTimeout(r))
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual(["s1", [{ _id: "b", index: 3 }, { _id: "c", index: 5 }]])
    await first
    gates[1]!.resolve()
    await last
  })

  it("rejects a failed batch and still sends the next order for that schedule", async () => {
    const gate = deferred()
    const failure = new Error("offline")
    const sent: number[] = []
    const queue = createReorderQueue(async (_path, order) => {
      sent.push(order[0]!.index)
      if (sent.length === 1) {
        await gate.promise
        throw failure
      }
    })
    const first = queue("s1", [{ _id: "a", index: 0 }])
    await Promise.resolve()
    const next = queue("s1", [{ _id: "a", index: 1 }])
    const failed = expect(first).rejects.toBe(failure)

    gate.resolve()
    await failed
    await next
    expect(sent).toEqual([0, 1])
  })

  it("saves another schedule while the first schedule's request is pending", async () => {
    const gate = deferred()
    const sent: string[] = []
    const queue = createReorderQueue(async (scheduleId) => {
      sent.push(scheduleId)
      if (scheduleId === "s1") await gate.promise
    })
    const first = queue("s1", [{ _id: "a", index: 0 }])
    await queue("s2", [{ _id: "b", index: 0 }])
    expect(sent).toEqual(["s1", "s2"])
    gate.resolve()
    await first
  })

  it("resolves at once and stays usable when there's nothing to send", async () => {
    const sent: string[] = []
    const queue = createReorderQueue(async (path) => void sent.push(path))
    await queue("s1", [])
    await queue("s1", [{ _id: "a", index: 0 }])
    expect(sent).toEqual(["s1"])
  })
})
