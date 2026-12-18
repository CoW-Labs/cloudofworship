import type { AppState, LivePayload, Slide } from "~/types"
import type { StageStreamState } from "~/utils/stageStream"
import { isPairPayload, isCameraSlide, pairRoles } from "~/utils/slidePairs"

export interface NdiRenderScene {
  revision: number
  live: LivePayload
  state: Pick<AppState, "settings" | "liveSlideId" | "livePairId" | "slidePairs" | "activeAlert" | "activeOverlay" | "activeOverlaySlide" | "liveOverlays" | "stageTimer" | "defaultCameraId" | "defaultMicrophoneId">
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
    /**
     * Present only in an NDI renderer page: the Electron helper's preload
     * (macOS), or the script the Windows app gives its hidden NDI windows.
     */
    cowNdi?: {
      onScene(callback: (scene: NdiRenderScene) => void): void
      playback(payload: unknown): void
      /** Windows: drawn in a hidden window of the app, not in Electron. */
      inApp?: boolean
      audio?(metadata: { channels: number; samples: number; sampleRate: number }, bytes: Uint8Array): Promise<unknown>
      audioError?(message: string): void
      /** Windows: a YouTube or Vimeo slide is live here, so record app sound. */
      embedLive?(live: boolean): void
    }
  }
}
