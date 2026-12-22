import { useTauri } from "~/composables/useTauri"

/**
 * Single source of truth for the app version.
 * The release workflow rewrites APP_VERSION here and mirrors it into
 * src-tauri/tauri.conf.json, so nothing else should hardcode a version.
 */
export default function useAppVersion() {
  const APP_VERSION = "v1.5.14"

  return {
    appVersion: APP_VERSION,
  }
}

/**
 * Sent with every API request, so the API knows which build it is talking to.
 * Builds older than Teams Plus send neither.
 */
export const appVersionHeaders = (): Record<string, string> => ({
  "X-App-Version": useAppVersion().appVersion,
  "X-App-Platform": useTauri().isTauri ? "desktop" : "web",
})
