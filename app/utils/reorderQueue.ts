export type SlideOrder = { _id: string; index: number }

type ReorderBatch = {
  places: Map<string, number>
  requests: { resolve: () => void; reject: (error: unknown) => void }[]
}

export function createReorderQueue(send: (scheduleId: string, order: SlideOrder[]) => Promise<void>) {
  const schedules = new Map<string, { pending?: ReorderBatch }>()

  return (scheduleId: string, order: SlideOrder[]): Promise<void> => {
    if (!order.length) return Promise.resolve()

    const existing = schedules.get(scheduleId)
    const schedule = existing ?? { pending: undefined }
    const batch: ReorderBatch = (schedule.pending ??= { places: new Map(), requests: [] })
    for (const { _id, index } of order) batch.places.set(_id, index)
    const saved = new Promise<void>((resolve, reject) => batch.requests.push({ resolve, reject }))

    if (!existing) {
      schedules.set(scheduleId, schedule)
      // Let reorders from the same turn merge before the first request starts.
      void Promise.resolve().then(async () => {
        while (schedule.pending) {
          const { places, requests } = schedule.pending
          schedule.pending = undefined
          try {
            await send(scheduleId, [...places].map(([_id, index]) => ({ _id, index })))
            for (const { resolve } of requests) resolve()
          } catch (error) {
            for (const { reject } of requests) reject(error)
          }
        }
        schedules.delete(scheduleId)
      })
    }
    return saved
  }
}
