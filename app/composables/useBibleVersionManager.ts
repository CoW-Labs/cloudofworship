import { useOnline } from "@vueuse/core"
import { useAppStore } from "~/store/app"
import type { BibleVersion } from "~/types"
import { bibleVersionObjects } from "~/utils/constants"
import { bibleVersionCountries } from "~/utils/flags"
import { safeDBOperation } from "~/composables/useIndexedDB"
import posthog from "posthog-js"

/**
 * Composable for managing Bible versions.
 * BibleVersionSettings.vue is the source of truth for download/populate logic.
 * All other components (SlideSettings, BibleVersionSelect, app.vue) consume from here.
 */
export const useBibleVersionManager = () => {
  const appStore = useAppStore()
  const { currentState } = storeToRefs(appStore)
  const db = useIndexedDB()

  const downloadProgress = ref<string>("0")
  const bibleVersionLoading = ref<string | false>(false)

  /**
   * Check whether a given Bible version ID has been downloaded to IndexedDB.
   */
  const isBibleVersionDownloaded = async (bibleVersionId: string): Promise<boolean> => {
    const count = await safeDBOperation((d) => d.bibleAndHymns.where("id").equals(bibleVersionId).count())
    return (count ?? 0) > 0
  }

  /**
   * Populate / refresh the `bibleVersions` array in the store with correct
   * `isDownloaded` flags checked against IndexedDB.
   *
   * Pass an optional `sourceBibleVersions` array (e.g. from the API response
   * in `app.vue`) to override the store's list as the source of truth.
   */
  const populateBibleVersionOptions = async (sourceBibleVersions?: BibleVersion[]) => {
    const tempBibleVersions: BibleVersion[] = sourceBibleVersions?.length
      ? sourceBibleVersions.map((v) => ({ ...v }))
      : bibleVersionOptions.value.map((v) => ({ ...v }))

    for (const bibleVersion of tempBibleVersions) {
      bibleVersion.isDownloaded = await isBibleVersionDownloaded(bibleVersion.id)
    }
    appStore.setBibleVersions(tempBibleVersions)
  }

  /**
   * Download a Bible version by ID, store it in IndexedDB, and refresh the list.
   */
  const downloadBibleVersion = async (bibleVersionId: string) => {
    const online = useOnline()
    if (!online.value) {
      throw new Error("No internet connection")
    }

    const tempBibleVersionRecord = (version: string, data: any) => ({
      id: version,
      data,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    bibleVersionLoading.value = bibleVersionId
    downloadProgress.value = "0"
    try {
      let bibleResponse = await useDetailedFetch(
        await bibleVersionAssetUrl(bibleVersionId),
        downloadProgress
      )
      bibleResponse = await bibleResponse.json()
      await safeDBOperation((d) => d.bibleAndHymns.put(tempBibleVersionRecord(bibleVersionId, bibleResponse)))
    } catch (error) {
      posthog.capture?.("bible_version_download_failed", {
        version_id: bibleVersionId,
        error_name: error instanceof Error ? error.name : "UnknownError",
        online: online.value,
      })
      throw error
    } finally {
      bibleVersionLoading.value = false
      await populateBibleVersionOptions()
    }
  }

  /**
   * All available Bible versions with their current `isDownloaded` state
   * (driven by the store — already kept in sync via `populateBibleVersionOptions`).
   *
   * The stored list can be missing entirely: settings that predate the field,
   * and a backend settings payload without `bibleVersions`, both leave it
   * undefined, and some stored settings hold an empty array. Falling back to
   * the built-in catalogue keeps the version picker populated instead of
   * blanking it, and the next `populateBibleVersionOptions` writes the
   * recovered list back with real `isDownloaded` flags.
   */
  const bibleVersionOptions = computed<BibleVersion[]>(() => {
    const stored = currentState.value.settings.bibleVersions
    return Array.isArray(stored) && stored.length ? stored : bibleVersionObjects
  })

  /**
   * Select-menu options: only downloaded versions + a "+ More Versions" sentinel
   * appended when at least one version is not yet downloaded.
   */
  const bibleVersionSelectOptions = computed<string[]>(() => {
    const downloaded = bibleVersionOptions.value.filter((v) => v.isDownloaded).map((v) => v.id)
    const hasUndownloaded = bibleVersionOptions.value.some((v) => !v.isDownloaded)
    return hasUndownloaded ? [...downloaded, "+ More Versions"] : downloaded
  })

  /**
   * True when the query appears in a version's abbreviation, name, country or
   * language. Country and language come from the API, with the built-in map as
   * a fallback for lists saved before the API sent them.
   */
  const bibleVersionMatches = (version: BibleVersion | undefined, query: string) => {
    const q = query.trim().toLowerCase()
    if (!q || !version) return true
    const extra = bibleVersionCountries[version.id]
    return [
      version.id,
      version.name,
      version.countryName || extra?.countryName,
      version.language || extra?.language,
    ].some((field) => field?.toLowerCase().includes(q))
  }

  /** Search for the version dropdowns: ids matching the query, "+ More Versions" kept last */
  const searchBibleVersionIds = (ids: string[], query: string) =>
    ids.filter(
      (id) =>
        id === "+ More Versions" ||
        bibleVersionMatches(
          bibleVersionOptions.value.find((v) => v.id === id),
          query
        )
    )

  return {
    bibleVersionMatches,
    searchBibleVersionIds,
    /** Raw list of all Bible versions with isDownloaded flags */
    bibleVersionOptions,
    /** Filtered + formatted list ready for USelectMenu */
    bibleVersionSelectOptions,
    /** Download progress percentage string (for UProgress) */
    downloadProgress,
    /** ID of the version currently being downloaded, or false */
    bibleVersionLoading,
    /** Check whether a version is already in IndexedDB */
    isBibleVersionDownloaded,
    /** Refresh isDownloaded flags and commit to store */
    populateBibleVersionOptions,
    /** Download a version from CDN, save to IndexedDB, refresh store */
    downloadBibleVersion,
  }
}
