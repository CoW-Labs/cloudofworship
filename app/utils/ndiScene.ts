import type { AppState, LivePayload, Slide } from "~/types"
import type { StageStreamState } from "~/utils/stageStream"
import { isPairPayload, isCameraSlide, pairRoles } from "~/utils/slidePairs"

export interface NdiRenderScene {
  revision: number
  live: LivePayload
  state: Pick<AppState, "settings" | "liveSlideId" | "livePairId" | "slidePairs" | "activeAlert" | "activeOverlay" | "activeOverlaySlide" | "stageTimer" | "defaultCameraId" | "defaultMicrophoneId">
  stage: StageStreamState
  stageNow: Slide | null
  stageNext: Slide | null
}

export const ndiSlidesPayload = (payload: LivePayload): LivePayload => {
  if (!payload) return null
  if (isPairPayload(payload)) {
    const { text } = pairRoles(payload)
    return text && !isCameraSlide(text) ? text : null
  }
  return isCameraSlide(payload) ? null : payload
}

declare global {
  interface Window {
    cowNdi?: {
      onScene(callback: (scene: NdiRenderScene) => void): void
      playback(payload: unknown): void
    }
  }
}
