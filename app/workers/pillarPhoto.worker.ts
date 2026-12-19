import { prepareImage } from "./pillarImage"

self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    const prepared = await prepareImage(data, stage => self.postMessage({ stage }))
    self.postMessage({ prepared })
  } catch {
    self.postMessage({ failed: true })
  }
}
