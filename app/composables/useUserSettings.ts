import type { AppSettings, DefaultBackgroundSetting } from "~/types"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { useDebounceFn } from "@vueuse/core"
import {
  bibleVersionObjects,
  DEFAULT_TRANSITION_INTERVAL,
  MAX_TRANSITION_INTERVAL,
  MIN_TRANSITION_INTERVAL,
} from "~/utils/constants"
import { toTransportSafeMediaSetting } from "~/utils/mediaTransport"

// Track the timestamp of the last local settings change across composable instances
// so that fetchUserSettings can skip overwriting in-flight user edits
let lastLocalSaveTimestamp = 0

/**
 * A saved transition interval the slider could actually have produced, else
 * the default. Anything outside the slider's range is a stale schema default.
 */
export const sanitiseTransitionInterval = (value?: number | null): number => {
  const interval = Number(value)
  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(interval) ||
    interval < MIN_TRANSITION_INTERVAL ||
    interval > MAX_TRANSITION_INTERVAL
  ) {
    return DEFAULT_TRANSITION_INTERVAL
  }
  return interval
}

/**
 * Merge one saved background entry over the local one, keeping fields the
 * backend does not know about. `custom` is taken from the saved entry alone:
 * an explicit false preserves a disabled override for later restoration,
 * while an omitted flag clears stale local state from legacy saved settings.
 */
export const mergeBackgroundEntry = (
  local?: DefaultBackgroundSetting,
  remote?: DefaultBackgroundSetting
): DefaultBackgroundSetting => {
  const merged = { ...local, ...remote } as DefaultBackgroundSetting
  if (
    remote &&
    !Object.prototype.hasOwnProperty.call(remote, "custom")
  ) {
    delete merged.custom
  }
  return merged
}

export const useUserSettings = () => {
  const appStore = useAppStore()
  const authStore = useAuthStore()
  const toast = useToast()
  const loading = ref(false)
  const error = ref<string | null>(null)

  /**
   * Save settings immediately to the local store (no network call).
   * Call this on every settings change for instant local persistence.
   */
  const saveSettingsLocally = (settings: AppSettings) => {
    lastLocalSaveTimestamp = Date.now()

    // When this is called from a watcher that is already responding to the
    // current store settings, writing the same settings back into Pinia creates
    // a new object reference and retriggers the watcher indefinitely. Only write
    // to the store when the caller is providing a distinct settings object.
    if (settings !== appStore.currentState.settings) {
      appStore.setAppSettings(settings)
    }
  }

  /**
   * Fetch user settings from the backend.
   * Skipped if a local save happened within the last 5 seconds to avoid
   * overwriting in-progress user edits with stale server data.
   */
  const fetchUserSettings = async (force = false): Promise<AppSettings | null> => {
    // Don't overwrite settings that were just edited locally
    const timeSinceLastSave = Date.now() - lastLocalSaveTimestamp
    if (!force && timeSinceLastSave < 5000) {
      return null
    }

    try {
      loading.value = true
      error.value = null

      // Use unique key with timestamp to prevent caching
      const { data, error: fetchError } = await useAPIFetch('/app-config/user-settings', {
        method: 'GET',
        key: `fetch-user-settings-${Date.now()}`,
      })

      if (fetchError.value) {
        console.error('Error fetching user settings:', fetchError.value)
        error.value = fetchError.value?.message || 'Failed to fetch settings'
        return null
      }

      if (data.value) {
        const userSettings = data.value as any

        // Map backend settings to frontend AppSettings format
        const mappedSettings: Partial<AppSettings> = {
          // ndiEnabled is deliberately omitted. It belongs to this desktop
          // installation and is preserved by the merge below.
          defaultFont: userSettings.defaultFont,
          defaultBibleVersion: userSettings.defaultBibleVersion,
          // Deep merge defaultBackground to preserve all nested properties
          defaultBackground: {
            default: mergeBackgroundEntry(
              appStore.currentState.settings.defaultBackground?.default,
              userSettings.defaultBackground?.default
            ),
            hymn: mergeBackgroundEntry(
              appStore.currentState.settings.defaultBackground?.hymn,
              userSettings.defaultBackground?.hymn
            ),
            bible: mergeBackgroundEntry(
              appStore.currentState.settings.defaultBackground?.bible,
              userSettings.defaultBackground?.bible
            ),
            text: mergeBackgroundEntry(
              appStore.currentState.settings.defaultBackground?.text,
              userSettings.defaultBackground?.text
            ),
            // No seeded entry, so it is only added once someone has one.
            ...((appStore.currentState.settings.defaultBackground?.pair ||
              userSettings.defaultBackground?.pair) && {
              pair: mergeBackgroundEntry(
                appStore.currentState.settings.defaultBackground?.pair,
                userSettings.defaultBackground?.pair
              ),
            }),
          },
          // Deep merge slideStyles to preserve all properties.
          // lineSpacing is coerced back to "normal" when the account predates
          // the setting (or stored it empty) — without a value no line-spacing
          // class is applied and generated content renders with cramped,
          // overlapping lines.
          slideStyles: {
            ...appStore.currentState.settings.slideStyles,
            ...userSettings.slideStyles,
            lineSpacing:
              userSettings.slideStyles?.lineSpacing ||
              appStore.currentState.settings.slideStyles?.lineSpacing ||
              lineSpacingTypes.normal,
          },
          overlaySettings:
            userSettings.overlaySettings ||
            appStore.currentState.settings.overlaySettings,
          // Never resolves to undefined: an account saved before this field
          // existed has it on neither side, and writing the gap through would
          // blank the Bible version picker for the rest of the session.
          bibleVersions:
            userSettings.bibleVersions ||
            appStore.currentState.settings.bibleVersions ||
            bibleVersionObjects,
          animations: userSettings.animations,
          microAnimations: userSettings.microAnimations ?? true,
          keepCameraOn: userSettings.keepCameraOn ?? true,
          footnotes: userSettings.footnotes,
          songAndHymnLabelsVisibility: userSettings.songAndHymnLabelsVisibility,
          // An API that predates this field omits it; keep the local choice.
          bibleVerseNumbers:
            userSettings.bibleVerseNumbers ??
            appStore.currentState.settings.bibleVerseNumbers ??
            true,
          liveWindowFullscreen: userSettings.liveWindowFullscreen,
          closeLiveWindowWithOperator: userSettings.closeLiveWindowWithOperator,
          transcriptionAutoActions: userSettings.transcriptionAutoActions ?? true,
          transcriptionVoiceBibleVersionCommands:
            userSettings.transcriptionVoiceBibleVersionCommands ?? true,
          // A missing or out-of-range value (older accounts were stored with
          // 10, above the 3s slider cap) falls back to the default instead of
          // overwriting the local one with undefined or a value nobody chose.
          transitionInterval: sanitiseTransitionInterval(
            userSettings.transitionInterval
          ),
          alertLimit: userSettings.alertLimit,
          intermission:
            userSettings.intermission ??
            appStore.currentState.settings.intermission,
        }

        // Merge with current settings to preserve app version and other non-saved fields
        const mergedSettings: AppSettings = {
          ...appStore.currentState.settings,
          ...mappedSettings,
        }

        // Update app store with fetched settings
        appStore.setAppSettings(mergedSettings)

        // Downloaded Bible availability is device-local IndexedDB state, so
        // backend/persisted settings can be stale after a reload. Refresh the
        // flags after hydrating settings so BibleVersionSelect sees local files
        // without requiring the user to visit Bible Slide Settings first.
        const { populateBibleVersionOptions } = useBibleVersionManager()
        await populateBibleVersionOptions(mergedSettings.bibleVersions)

        return mergedSettings
      }

      return null
    } catch (err: any) {
      console.error('Error fetching user settings:', err)
      error.value = err.message || 'Failed to fetch settings'
      return null
    } finally {
      loading.value = false
    }
  }

  /**
   * Save user settings to the backend (online only).
   * Always reads the latest settings from the store to avoid stale captures.
   */
  const saveUserSettings = async (settings?: AppSettings): Promise<boolean> => {
    try {
      loading.value = true
      error.value = null

      const settingsToSave = settings || appStore.currentState.settings
      const safeDefaultBackground = Object.fromEntries(
        await Promise.all(
          Object.entries(settingsToSave.defaultBackground).map(
            async ([key, value]) => [
              key,
              await toTransportSafeMediaSetting(value),
            ]
          )
        )
      )
      const safeBlank = await toTransportSafeMediaSetting(
        settingsToSave.intermission
      )

      // Extract only the fields that should be saved to the backend
      const backendSettings = {
        // ndiEnabled is deliberately omitted so the preference never follows
        // a user to another computer or into the web app.
        defaultFont: settingsToSave.defaultFont,
        defaultBibleVersion: settingsToSave.defaultBibleVersion,
        defaultBackground: safeDefaultBackground,
        slideStyles: settingsToSave.slideStyles,
        overlaySettings: settingsToSave.overlaySettings,
        bibleVersions: settingsToSave.bibleVersions,
        animations: settingsToSave.animations,
        microAnimations: settingsToSave.microAnimations ?? true,
        keepCameraOn: settingsToSave.keepCameraOn ?? true,
        footnotes: settingsToSave.footnotes,
        songAndHymnLabelsVisibility: settingsToSave.songAndHymnLabelsVisibility,
        bibleVerseNumbers: settingsToSave.bibleVerseNumbers ?? true,
        liveWindowFullscreen: settingsToSave.liveWindowFullscreen,
        closeLiveWindowWithOperator: settingsToSave.closeLiveWindowWithOperator,
        transcriptionAutoActions: settingsToSave.transcriptionAutoActions ?? true,
        transcriptionVoiceBibleVersionCommands:
          settingsToSave.transcriptionVoiceBibleVersionCommands ?? true,
        transitionInterval: settingsToSave.transitionInterval,
        alertLimit: settingsToSave.alertLimit,
        intermission: safeBlank,
      }

      // Use unique key with timestamp to prevent caching
      const timestamp = Date.now()

      const response = await useAPIFetch('/app-config/user-settings', {
        method: 'PUT',
        body: backendSettings,
        key: `save-user-settings-${timestamp}`,
      })

      if (response.error.value) {
        throw new Error(response.error.value?.message || 'Failed to save settings')
      }

      return true
    } catch (err: any) {
      console.error('Error saving user settings:', err)
      error.value = err.message || 'Failed to save settings'

      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to save settings',
        description: error.value || undefined,
        color: 'red',
        timeout: 5000,
      })

      return false
    } finally {
      loading.value = false
    }
  }

  /**
   * Debounced online save — fires 3 seconds after the last call.
   * Always captures the latest store state at call time (no stale closure).
   */
  const debouncedSaveSettings = useDebounceFn(() => {
    saveUserSettings()
  }, 3000)

  return {
    loading,
    error,
    fetchUserSettings,
    saveUserSettings,
    saveSettingsLocally,
    debouncedSaveSettings,
  }
}
