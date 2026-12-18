import { prepareImage } from "./pillarImage"

self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    const preview = await prepareImage(data, stage => self.postMessage({ stage }))
    self.postMessage({ preview })
  } catch {
    self.postMessage({ failed: true })
  }
}
