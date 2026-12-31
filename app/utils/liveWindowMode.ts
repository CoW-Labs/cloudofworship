import type { AppSettings, LiveWindowMode } from "~/types"

type Positioned = { position: { x: number; y: number } }

/**
 * How the desktop live window opens. `liveWindowFullscreen` follows the
 * account, so it wins when on; when off it may only be the default, so just a
 * "windowed" picked on this computer counts as a choice.
 */
export function liveWindowMode(
  settings: Pick<AppSettings, "liveWindowFullscreen" | "liveWindowMode">
): LiveWindowMode {
  if (settings.liveWindowFullscreen) return "fullscreen"
  return settings.liveWindowMode === "windowed" ? "windowed" : "auto"
}

/**
 * Whether the live window should fill `target`. On auto it does on any screen
 * but the operator's own, so it never covers the control center.
 */
export function opensFullscreen(
  mode: LiveWindowMode,
  target: Positioned,
  operatorScreen: Positioned | null
): boolean {
  if (mode !== "auto") return mode === "fullscreen"
  return (
    !!operatorScreen &&
    (target.position.x !== operatorScreen.position.x ||
      target.position.y !== operatorScreen.position.y)
  )
}
