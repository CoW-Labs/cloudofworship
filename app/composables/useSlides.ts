import { useDebounceFn, useOnline } from "@vueuse/core"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import type { Slide } from "~/types"
import { isSessionMediaUrl, toTransportSafeSlide } from "~/utils/mediaTransport"
import { enqueueSlideShadowWrite } from "~/composables/useSlideRepository"
import { projectLiveSlide } from "~/composables/useSlidePairs"
import {
  getAPIErrorMessage,
  isForbiddenError,
  isNetworkError,
  isNotFoundError,
} from "~/utils/apiErrors"
import { createReorderQueue } from "~/utils/reorderQueue"

/** Live slides whose media is being fetched to this device right now. */
const localizingLiveSlides = new Set<string>()

const reorderQueue = createReorderQueue(async (path, order) => {
  const { error } = await useAPIFetch(path, { method: 'PUT', body: order })
  if (error.value) throw error.value
})

export default function useSlides() {
  const appStore = useAppStore()
  const authStore = useAuthStore()
  const toast = useToast()
  const online = useApiSync()
  const { requireSlideAccess } = useSubscription()
  const {
    goLive: goLiveOnControlledOutput,
    hasRemoteTarget,
  } = useLiveOutputControl()
  const getChurchId = () => authStore.church?._id || authStore.user?.churchId
  const loading = ref<boolean>(false)
  const removeStaleSlide = (slideId?: string) => {
    if (!slideId) return

    const nextSlides = appStore.activeSlides.filter(
      (activeSlide) => activeSlide?._id !== slideId && activeSlide?.id !== slideId
    )
    if (nextSlides.length !== appStore.activeSlides.length) {
      appStore.setActiveSlides(nextSlides)
    }
  }

  const showForbiddenToast = () => {
    toast.add({
      icon: 'i-bx-lock-alt',
      title: "You don't have permission to edit this schedule.",
      color: 'red',
    })
  }

  const updateLiveOutput = (updatedSlide: Slide, options?: { forceGoLive: boolean }) => {
    // Any member of the live pair is on screen, not only the active one.
    const isOnScreen = appStore.isSlideLive(updatedSlide.id)
    const shouldUpdateLiveSlide = isOnScreen || options?.forceGoLive

    // Update only the changed slide. Replacing the full schedule array here
    // made every verse navigation re-filter and re-render unrelated slides.
    appStore.updateSlideInActiveSlides(updatedSlide)

    // A Teams-only slide whose plan has lapsed stays editable but cannot be
    // put on screen. One already live is left alone so a change of plan never
    // cuts a service short. A paired slide is gated as a pair (see
    // teamsActionForSlide), so a free church can build one but not project it.
    if (
      shouldUpdateLiveSlide &&
      !isOnScreen &&
      !requireSlideAccess(updatedSlide)
    ) {
      return
    }

    // While this device is driving another device's screen (a phone running
    // the mobile app, say), that device owns the projection and the local copy
    // of the media — so ask it rather than projecting into a window that is not
    // there. `forceGoLive` is the only genuine "put this on screen" intent
    // here: a plain edit to the slide that is already live reaches the host as
    // an `update-slide` event and is re-projected there, so asking again would
    // only race that.
    if (shouldUpdateLiveSlide && hasRemoteTarget.value) {
      if (options?.forceGoLive) goLiveOnControlledOutput(updatedSlide.id)
      return
    }

    if (shouldUpdateLiveSlide) {
      // Same-slide verse changes already have the correct live id, and
      // projectLiveSlide skips the Pinia write when nothing moved. A slide in a
      // pair goes on screen with the rest of its pair; an edit to either
      // member re-sends the pair with only that member changed.
      projectLiveSlide(updatedSlide, { keepShape: !options?.forceGoLive })

      // Local-first: if this slide's media is still a remote URL on this device
      // (e.g. a teammate's slide received via socket that idle-prefetch hasn't
      // localized yet), fetch+cache it once, then re-broadcast with the local
      // object URL so the operator preview and projection play locally instead
      // of streaming. Gated on a remote URL, so the creating device (already a
      // blob: URL) and verse navigation never trigger it.
      localizeLiveSlideMedia(updatedSlide)
    }
  }

  const { rehydrateSlideMedia } = useSlideMediaCache()

  /**
   * Re-send the live slide once its bytes finish landing on this device.
   *
   * A slide taken live while its local save is still writing reaches the
   * projection window with nothing to resolve: no local copy yet, and no cloud
   * copy either while the upload is still running (or never, when it failed or
   * the device is offline). That window resolves media once per broadcast, and
   * the retry queue deliberately ignores keys with no remote source, so
   * without this nudge the projection stays blank until the operator selects
   * the slide again.
   */
  const republishLiveSlide = (slideId: string) => {
    if (!slideId || !appStore.isSlideLive(slideId)) return
    const slide = appStore.activeSlides.find(
      (candidate) => candidate.id === slideId
    )
    if (slide) projectLiveSlide(slide, { keepShape: true })
  }

  const localizeLiveSlideMedia = (liveSlide: Slide) => {
    const bg = liveSlide.background
    const isRemote =
      !!bg &&
      (bg.startsWith("http://") || bg.startsWith("https://")) &&
      !isSessionMediaUrl(bg)
    const bearsMedia =
      liveSlide.type === slideTypes.media ||
      liveSlide.type === slideTypes.presentation ||
      !!liveSlide.backgroundImageKey ||
      !!liveSlide.backgroundVideoKey
    if (!isRemote || !bearsMedia) return

    // One localize per slide. Every edit of the live slide lands here, and a
    // large file takes a while: each extra pass only queued behind the first.
    if (localizingLiveSlides.has(liveSlide.id)) return
    localizingLiveSlides.add(liveSlide.id)

    rehydrateSlideMedia({ ...liveSlide }, { allowDownload: true })
      .then((rehydrated) => {
        // Nothing was localized (no local/remote copy available) — leave as-is.
        if (rehydrated.background === bg) return
        // Apply the local links to the slide as it is NOW. `rehydrated` is a
        // copy from when the download started, and re-projecting it replayed
        // that moment's play/pause (and any other edit made since) on screen.
        const current = appStore.activeSlides.find(
          (slide) => slide.id === rehydrated.id
        )
        if (!current || current.background !== bg) return
        const localized: Slide = {
          ...current,
          background: rehydrated.background,
          ...(rehydrated.presentationObjects
            ? { presentationObjects: rehydrated.presentationObjects }
            : {}),
          ...(current.data && (rehydrated.data as any)?.url
            ? { data: { ...current.data, url: (rehydrated.data as any).url } as Slide["data"] }
            : {}),
        }
        appStore.updateSlideInActiveSlides(localized)
        if (appStore.isSlideLive(localized.id)) {
          projectLiveSlide(localized, { keepShape: true })
        }
      })
      .catch((err) => console.warn("Go-live media localize failed:", err))
      .finally(() => localizingLiveSlides.delete(liveSlide.id))
  }

  /**
   * Fetch slides for the active schedule
   */
  const fetchScheduleSlides = async (scheduleId?: string): Promise<Slide[]> => {
    // Don't fetch when offline
    if (!online.value) {
      console.warn('Device is offline. Skipping fetch.')
      return []
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule
      const targetScheduleId = scheduleId || activeSchedule?._id

      if (!targetScheduleId) {
        console.warn('No schedule ID provided')
        return []
      }

      const churchId = getChurchId()
      if (!churchId) {
        console.warn('No church ID available. Skipping slide fetch.')
        return []
      }

      loading.value = true
      appStore.setSlidesLoading(true)

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${targetScheduleId}/slides`,
        {
          method: 'GET',
          key: `get-schedule-slides-${targetScheduleId}`,
        }
      )

      if (error.value) {
        throw new Error(error.value?.message || 'Unable to refresh slides')
      }

      const fetchedSlides = (data.value as Slide[]) || []
      enqueueSlideShadowWrite("fetch schedule slides", (repository) =>
        repository.replaceScheduleSlides(targetScheduleId, fetchedSlides, {
          removeMissing: true,
          syncState: "synced",
        })
      )
      return fetchedSlides
    } catch (error: any) {
      console.error('Error fetching schedule slides:', error)
      return []
    } finally {
      loading.value = false
      appStore.setSlidesLoading(false)
    }
  }

  /**
   * Fetch saved slides from the API
   */
  const fetchSavedSlides = async (): Promise<Slide[]> => {
    if (!online.value) {
      console.warn('Cannot fetch saved slides while offline')
      return []
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id) {
        console.warn('No active schedule found')
        return []
      }

      const churchId = getChurchId()
      if (!churchId) {
        console.warn('No church ID available. Skipping saved slide fetch.')
        return []
      }

      loading.value = true
      appStore.setSlidesLoading(true)

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides/saved`,
        {
          method: 'GET',
          key: 'get-saved-slides',
        }
      )

      if (error.value) {
        throw new Error(error.value?.message || 'Failed to fetch saved slides')
      }

      return data.value as Slide[]
    } catch (error: any) {
      console.error('Error getting saved slides:', error)
      return []
    } finally {
      loading.value = false
      appStore.setSlidesLoading(false)
    }
  }

  /**
   * Create a single slide online
   */
  const createSlide = async (slide: Slide): Promise<Slide | null> => {
    // Don't make API calls when offline
    if (!online.value) {
      console.warn('Device is offline. Skipping create.')
      return null
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id) {
        throw new Error('No active schedule found')
      }

      if (isGuestSchedule(activeSchedule)) return null
      const churchId = getChurchId()
      if (!churchId) {
        throw new Error('No church ID available')
      }

      loading.value = true
      if (isUnsentSchedule(activeSchedule)) {
        await useSchedules().ensureScheduleSent(activeSchedule)
      }
      const transportSlide = await toTransportSafeSlide(slide)
      // appStore.setSlidesLoading(true)

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides`,
        {
          method: 'POST',
          body: transportSlide,
          key: 'create-slide',
        }
      )

      if (error.value) {
        throw new Error(error.value?.message || 'Failed to create slide')
      }

      appStore.setLastSynced(new Date().toISOString())
      return data.value as Slide
    } catch (error: any) {
      console.error('Error creating slide:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to create slide',
        description: error.message,
        color: 'red',
      })
      return null
    } finally {
      loading.value = false
      // appStore.setSlidesLoading(false)
    }
  }

  /**
   * Batch create slides online.
   * Returns an object with:
   * - inserted: Slide[] — slides successfully created on the server
   * - duplicateIds: string[] — slide ids that already existed (were already uploaded)
   */
  const batchCreateSlides = async (slides: Slide[]): Promise<{ inserted: Slide[]; duplicateIds: string[] }> => {
    const emptyResult = { inserted: [], duplicateIds: [] }

    if (!online.value) {
      console.warn('Cannot batch create slides while offline')
      return emptyResult
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id) {
        throw new Error('No active schedule found')
      }

      if (isGuestSchedule(activeSchedule)) return emptyResult
      const churchId = getChurchId()
      if (!churchId) {
        throw new Error('No church ID available')
      }

      loading.value = true
      if (isUnsentSchedule(activeSchedule)) {
        await useSchedules().ensureScheduleSent(activeSchedule)
      }
      const transportSlides = await Promise.all(
        slides.map((slide) => toTransportSafeSlide(slide))
      )

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides/batch`,
        {
          method: 'POST',
          body: transportSlides,
          key: `batch-create-slides-${Date.now()}`,
        }
      )

      if (error.value) {
        if (isForbiddenError(error.value)) {
          showForbiddenToast()
          return emptyResult
        }
        throw new Error(getAPIErrorMessage(error.value, 'Failed to create slides'))
      }

      appStore.setLastSynced(new Date().toISOString())

      const result = data.value as any

      // The server returns either:
      // 1. An array of slides (all succeeded, no duplicates)
      // 2. An object { inserted: Slide[], duplicateIds: string[] } (partial duplicates)
      if (Array.isArray(result)) {
        return { inserted: result as Slide[], duplicateIds: [] }
      }

      return {
        inserted: (result?.inserted || []) as Slide[],
        duplicateIds: (result?.duplicateIds || []) as string[],
      }
    } catch (error: any) {
      console.error('Error batch creating slides:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to create slides',
        description: error.message,
        color: 'red',
      })
      return emptyResult
    } finally {
      loading.value = false
    }
  }

  /**
   * Update a single slide online. Pass `transportSlide` when the caller has
   * already built the network-safe copy (e.g. to reuse it for a socket event).
   */
  const updateSlide = async (
    slide: Slide,
    transportSlide?: Slide
  ): Promise<Slide | null> => {
    if (!online.value) {
      console.warn('Cannot update slide while offline')
      return null
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id || !slide._id) {
        throw new Error('Missing schedule or slide ID')
      }

      const churchId = getChurchId()
      if (!churchId) {
        throw new Error('No church ID available')
      }

      loading.value = true
      const body = transportSlide || (await toTransportSafeSlide(slide))

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides/${slide._id}`,
        {
          method: 'PUT',
          body,
          key: `update-slide-${slide._id}`,
        }
      )

      if (error.value) {
        if (isNotFoundError(error.value)) {
          removeStaleSlide(slide._id || slide.id)
          return null
        }
        if (isForbiddenError(error.value)) {
          showForbiddenToast()
          return null
        }
        if (isNetworkError(error.value)) {
          console.warn('Slide sync skipped — request did not reach the server')
          return null
        }
        throw new Error(getAPIErrorMessage(error.value, 'Failed to update slide'))
      }

      appStore.setLastSynced(new Date().toISOString())
      return data.value as Slide
    } catch (error: any) {
      console.error('Error updating slide:', error)
      return null
    } finally {
      loading.value = false
    }
  }

  /**
   * Save a new slide order online (index only)
   */
  const batchUpdateSlides = async (
    slides: Pick<Slide, '_id' | 'index'>[],
    { required = false, scheduleId = appStore.currentState.activeSchedule?._id } = {},
  ): Promise<void> => {
    const order = slides.flatMap(({ _id, index }) =>
      _id && typeof index === 'number' ? [{ _id, index }] : [],
    )
    if (!order.length) return

    try {
      if (!online.value) throw new Error('The slide order could not be saved while offline.')
      if (!scheduleId) throw new Error('No active schedule found')

      const churchId = getChurchId()
      if (!churchId) throw new Error('No church ID available')

      loading.value = true
      // An index-only update preserves content edits made by other operators.
      await reorderQueue(`/church/${churchId}/schedules/${scheduleId}/slides/batch`, order)
      appStore.setLastSynced(new Date().toISOString())
    } catch (error) {
      if (required) throw error
      if (isForbiddenError(error)) {
        showForbiddenToast()
        return
      }
      console.error('Error batch updating slides:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to update slides',
        description: getAPIErrorMessage(error, 'Failed to update slides'),
        color: 'red',
      })
    } finally {
      loading.value = false
    }
  }

  /**
   * Delete a slide online
   */
  const deleteSlide = async (slide: Slide): Promise<boolean> => {
    if (!online.value) {
      console.warn('Cannot delete slide while offline')
      return false
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id || !slide._id) {
        return false
      }

      const churchId = getChurchId()
      if (!churchId) {
        return false
      }

      loading.value = true
      appStore.setSlidesLoading(true)

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides/${slide._id}`,
        {
          method: 'DELETE',
          key: `delete-slide-${slide._id}`,
        }
      )

      if (error.value) {
        if (isNotFoundError(error.value)) {
          removeStaleSlide(slide._id || slide.id)
          return true
        }
        if (isForbiddenError(error.value)) {
          showForbiddenToast()
          return false
        }
        throw new Error(getAPIErrorMessage(error.value, 'Failed to delete slide'))
      }

      appStore.setLastSynced(new Date().toISOString())
      return true
    } catch (error: any) {
      console.error('Error deleting slide:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to delete slide',
        description: error.message,
        color: 'red',
      })
      return false
    } finally {
      loading.value = false
      appStore.setSlidesLoading(false)
    }
  }

  /**
   * Batch delete slides online
   */
  const batchDeleteSlides = async (slideIds: string[]): Promise<boolean> => {
    if (!online.value) {
      console.warn('Cannot batch delete slides while offline')
      return false
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id) {
        throw new Error('No active schedule found')
      }

      const churchId = getChurchId()
      if (!churchId) {
        throw new Error('No church ID available')
      }

      loading.value = true
      appStore.setSlidesLoading(true)

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides/batch`,
        {
          method: 'DELETE',
          body: { slideIds },
          key: 'batch-delete-slides',
        }
      )

      if (error.value) {
        if (isForbiddenError(error.value)) {
          showForbiddenToast()
          return false
        }
        throw new Error(getAPIErrorMessage(error.value, 'Failed to delete slides'))
      }

      appStore.setLastSynced(new Date().toISOString())
      toast.add({
        icon: 'i-tabler-trash',
        title: `${slideIds.length} slide(s) deleted successfully`,
      })
      return true
    } catch (error: any) {
      console.error('Error batch deleting slides:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to delete slides',
        description: error.message,
        color: 'red',
      })
      return false
    } finally {
      loading.value = false
      appStore.setSlidesLoading(false)
    }
  }

  /**
   * Save a slide to the saved slides collection
   */
  const saveSlideOnline = async (slide: Slide): Promise<boolean> => {
    if (!online.value) {
      console.warn('Cannot save slide while offline')
      return false
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id || !slide._id) {
        return false
      }

      const churchId = getChurchId()
      if (!churchId) {
        return false
      }

      loading.value = true
      appStore.setSlidesLoading(true)
      const transportSlide = await toTransportSafeSlide(slide)

      await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides/${slide._id}/save`,
        {
          method: 'PUT',
          // Send the full slide so the backend can recreate it if it was deleted
          body: transportSlide,
          key: `save-slide-${slide._id}`,
        }
      )

      return true
    } catch (error: any) {
      console.error('Error saving slide online:', error)
      return false
    } finally {
      loading.value = false
      appStore.setSlidesLoading(false)
    }
  }

  /**
   * Unsave a slide from the saved slides collection
   */
  const unsaveSlideOnline = async (slideId: string): Promise<boolean> => {
    if (!online.value) {
      console.warn('Cannot unsave slide while offline')
      return false
    }

    try {
      const activeSchedule = appStore.currentState.activeSchedule

      if (!activeSchedule?._id) {
        return false
      }

      const churchId = getChurchId()
      if (!churchId) {
        return false
      }

      loading.value = true
      appStore.setSlidesLoading(true)

      await useAPIFetch(
        `/church/${churchId}/schedules/${activeSchedule._id}/slides/${slideId}/unsave`,
        {
          method: 'PUT',
          key: `unsave-slide-${slideId}`,
        }
      )

      return true
    } catch (error: any) {
      console.error('Error unsaving slide online:', error)
      return false
    } finally {
      loading.value = false
      appStore.setSlidesLoading(false)
    }
  }

  return {
    loading,
    updateLiveOutput,
    republishLiveSlide,
    fetchScheduleSlides,
    fetchSavedSlides,
    createSlide,
    batchCreateSlides,
    updateSlide,
    batchUpdateSlides,
    deleteSlide,
    batchDeleteSlides,
    saveSlideOnline,
    unsaveSlideOnline,
  }
}
