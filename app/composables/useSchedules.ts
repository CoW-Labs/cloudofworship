import { useAuthStore } from '~/store/auth'
import { useAppStore } from '~/store/app'
import type { Schedule, Slide } from '~/types'

export type ScheduleUpdateResult =
  | { status: 'saved'; schedule: Schedule }
  | { status: 'queued' }
  | { status: 'failed' }

// One create per schedule at a time. Opening a new schedule and adding its
// first slide both need it on the server, and share the same request.
const schedulesBeingSent = new Map<string, Promise<Schedule>>()

export default function useSchedules() {
  const authStore = useAuthStore()
  const appStore = useAppStore()
  const toast = useToast()
  const online = useApiSync()
  const getChurchId = () => authStore.user?.churchId || authStore.church?._id
  // A guest's schedules live on this device only; signing up moves them into
  // the new church (useGuestMigration). See useGuestMode.
  const { isGuest } = useGuestMode()

  // Reactive loading state
  const loading = ref<boolean>(false)

  /**
   * Put the server's copy in the store. A schedule already on this device is
   * replaced where it stands, so a slow create never pulls the operator back to
   * a schedule they have left, or brings back one they deleted meanwhile.
   */
  const adoptSentSchedule = (created: Schedule, wasListed: boolean): Schedule => {
    const local = appStore.currentState.schedules.find((sch) => sch?._id === created._id)
    if (!local) {
      if (!wasListed) appStore.setActiveSchedule(created)
      return created
    }
    // A rename made on this device while the create was on its way is newer.
    const saved =
      local.name === created.name
        ? created
        : { ...created, name: local.name, updatedAt: local.updatedAt ?? created.updatedAt }
    if (appStore.currentState.activeSchedule?._id === saved._id) {
      appStore.setActiveSchedule(saved)
    } else {
      appStore.setSchedules(
        appStore.currentState.schedules.map((sch) => (sch?._id === saved._id ? saved : sch))
      )
    }
    return saved
  }

  /** The create itself. Safe to repeat: the API returns the one it already has. */
  const sendSchedule = (schedule: Schedule, queueOffline = true): Promise<Schedule> => {
    const inFlight = schedulesBeingSent.get(schedule._id)
    if (inFlight) return inFlight

    const send = async () => {
      const churchId = getChurchId()
      if (!churchId) {
        throw new Error('No church ID available')
      }
      const wasListed = appStore.currentState.schedules.some((sch) => sch?._id === schedule._id)
      const { data, error } = await useAPIFetch(`/church/${churchId}/schedules`, {
        method: 'POST',
        body: schedule,
        key: 'create-schedule',
        queueOffline,
      })

      if (error.value) {
        // The API's own message explains the cases a user can act on — notably
        // SCHEDULE_LIMIT, where the answer is to upgrade rather than retry.
        // `message` alone is only the transport-level failure.
        const reason = (error.value as any)?.data?.message
        throw new Error(reason || error.value?.message || 'Failed to create schedule')
      }

      const created = data.value as Schedule
      const saved = adoptSentSchedule(created, wasListed)
      // The server already had it (an earlier reply was lost) under the name it
      // had then. Send the rename made here since.
      if (created.name !== schedule.name) {
        void useAPIFetch(`/church/${churchId}/schedules/${created._id}`, {
          method: 'PUT',
          body: { name: saved.name },
          key: 'update-schedule',
        })
      }
      appStore.setLastSynced(new Date().toISOString())
      return saved
    }
    const sending = send().finally(() => schedulesBeingSent.delete(schedule._id))
    schedulesBeingSent.set(schedule._id, sending)
    return sending
  }

  /**
   * Make sure the server has a schedule before anything is saved into it. A
   * create lost to a dropped connection was never tried again, so every slide
   * added afterwards was refused with a 404. Throws when it still can't be
   * sent. Only a schedule the server never had is sent: one with `lastUpdated`
   * may have been deleted by a teammate, and creating it would bring it back.
   */
  const ensureScheduleSent = async (schedule?: Schedule | null): Promise<void> => {
    if (!schedule || isGuest.value || !isUnsentSchedule(schedule)) return
    // The device's latest copy, which may have been renamed or sent since.
    const latest =
      appStore.currentState.schedules.find((sch) => sch?._id === schedule._id) || schedule
    if (isUnsentSchedule(latest)) await sendSchedule(latest, false)
  }

  /**
   * Create a new schedule online
   */
  const createSchedule = async (schedule: Schedule): Promise<Schedule | null> => {
    if (isGuest.value) {
      appStore.setActiveSchedule(schedule)
      return schedule
    }
    try {
      loading.value = true
      return await sendSchedule(schedule)
    } catch (error: any) {
      console.error('Error creating schedule:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to create schedule',
        description: error.message,
        color: 'red',
      })
      return null
    } finally {
      loading.value = false
    }
  }

  /**
   * Fetch all schedules for the church
   */
  const fetchSchedules = async (): Promise<Schedule[]> => {
    try {
      const churchId = getChurchId()
      if (!churchId) {
        console.warn('No church ID available. Skipping schedules fetch.')
        return appStore.currentState.schedules || []
      }

      loading.value = true
      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules`,
        {
          method: 'GET',
          key: 'get-schedules',
        }
      )

      if (error.value) {
        throw new Error(error.value?.message || 'Failed to fetch schedules')
      }

      const schedules = data.value as Schedule[]

      // Merge with local schedules
      const mergedSchedules = mergeSchedulesWithGuestDrafts(
        [...schedules],
        appStore.currentState.schedules
      )

      // Most recently worked on first
      mergedSchedules?.sort(
        (a, b) => (scheduleActivityTime(b) || 0) - (scheduleActivityTime(a) || 0)
      )

      // Sort by sync status (unsynced first)
      mergedSchedules?.sort((a, b) => {
        const hasLastUpdatedA = Number(!!a?.lastUpdated)
        const hasLastUpdatedB = Number(!!b?.lastUpdated)
        return hasLastUpdatedA - hasLastUpdatedB
      })

      appStore.setSchedules(mergedSchedules)
      return mergedSchedules
    } catch (error: any) {
      console.error('Error fetching schedules:', error)
      return []
    } finally {
      loading.value = false
    }
  }

  /**
   * Update a schedule
   */
  const updateSchedule = async (
    scheduleId: string,
    updateData: Partial<Schedule>
  ): Promise<ScheduleUpdateResult> => {
    // A guest's rename is already in local state; there is nowhere to send it.
    const local = appStore.currentState.schedules.find(({ _id }) => _id === scheduleId)
    if (isGuest.value || isGuestSchedule(local)) return { status: 'queued' }
    try {
      const churchId = getChurchId()
      if (!churchId) {
        throw new Error('No church ID available')
      }

      loading.value = true
      const queuedOffline = !online.value
      // Renaming one the server never had would be a 404. The new name is
      // already on this device, and goes up when the schedule does.
      if (!queuedOffline && isUnsentSchedule(local)) {
        try {
          await ensureScheduleSent(local)
        } catch (error) {
          console.warn('Schedule is not on the server yet, so its name waits too:', error)
          return { status: 'queued' }
        }
      }
      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${scheduleId}`,
        {
          method: 'PUT',
          body: updateData,
          key: 'update-schedule',
        }
      )

      if (queuedOffline) {
        return { status: 'queued' }
      }

      if (error.value) {
        throw new Error(error.value?.message || 'Failed to update schedule')
      }

      const updatedSchedule = data.value as Schedule
      appStore.setLastSynced(new Date().toISOString())

      return { status: 'saved', schedule: updatedSchedule }
    } catch (error: any) {
      console.error('Error updating schedule:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to update schedule',
        description: error.message,
        color: 'red',
      })
      return { status: 'failed' }
    } finally {
      loading.value = false
    }
  }

  /**
   * Delete a schedule
   */
  const deleteSchedule = async (scheduleId: string): Promise<boolean> => {
    try {
      const local = appStore.currentState.schedules.find(({ _id }) => _id === scheduleId)
      if (!isGuest.value && !isGuestSchedule(local)) {
        const churchId = getChurchId()
        if (!churchId) {
          throw new Error('No church ID available')
        }

        loading.value = true
        const { error } = await useAPIFetch(
          `/church/${churchId}/schedules/${scheduleId}`,
          {
            method: 'DELETE',
            key: 'delete-schedule',
          }
        )

        if (error.value) {
          throw new Error(error.value?.message || 'Failed to delete schedule')
        }
      }

      // Remove from local state
      let updatedScheduleList = [...appStore.currentState.schedules]
      updatedScheduleList = updatedScheduleList.filter(
        (sch) => sch?._id !== scheduleId
      )

      // If deleted schedule was active, switch to first available
      if (scheduleId === appStore.currentState.activeSchedule?._id) {
        appStore.setActiveSchedule(updatedScheduleList?.at(0)!)
      }

      appStore.setSchedules(updatedScheduleList)
      appStore.setLastSynced(new Date().toISOString())

      toast.add({
        icon: 'i-tabler-trash',
        title: 'Schedule deleted successfully'
      })

      return true
    } catch (error: any) {
      console.error('Error deleting schedule:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to delete schedule',
        description: error.message,
        color: 'red',
      })
      return false
    } finally {
      loading.value = false
    }
  }

  /**
   * Batch upload schedules that haven't been synced
   */
  const batchUploadSchedules = async (): Promise<void> => {
    const schedules = appStore.currentState.schedules
    const unsyncedSchedules = schedules?.filter((schedule) => isUnsentSchedule(schedule))

    if (unsyncedSchedules.length === 0) {
      await fetchSchedules()
      return
    }

    try {
      loading.value = true
      await Promise.all(
        unsyncedSchedules.map((schedule) => createSchedule(schedule))
      )
      await fetchSchedules()
    } catch (error: any) {
      console.error('Error batch uploading schedules:', error)
      toast.add({
        icon: 'i-bx-error',
        title: 'Failed to upload schedules',
        description: error.message,
        color: 'red',
      })
    } finally {
      loading.value = false
    }
  }

  /**
   * Get a single schedule by ID
   */
  const getScheduleById = async (scheduleId: string): Promise<Schedule | null> => {
    try {
      const churchId = getChurchId()
      if (!churchId) {
        console.warn('No church ID available. Skipping schedule fetch.')
        return null
      }

      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${scheduleId}`,
        {
          method: 'GET',
          key: `get-schedule-${scheduleId}`,
        }
      )

      if (error.value) {
        throw new Error(error.value?.message || 'Failed to fetch schedule')
      }

      return data.value as Schedule
    } catch (error: any) {
      console.error('Error fetching schedule:', error)
      return null
    }
  }

  /**
   * Fetch slides for a specific schedule
   */
  const fetchScheduleSlides = async (scheduleId: string): Promise<Slide[]> => {
    if (!online.value) {
      console.warn('Cannot fetch schedule slides while offline')
      return []
    }

    try {
      const churchId = getChurchId()
      if (!churchId || !scheduleId) {
        console.warn('Missing church or schedule ID. Skipping slide fetch.')
        return []
      }

      loading.value = true
      const { data, error } = await useAPIFetch(
        `/church/${churchId}/schedules/${scheduleId}/slides`,
        {
          method: 'GET',
          key: `get-schedule-slides-${scheduleId}`,
        }
      )

      if (error.value) {
        throw new Error(error.value?.message || 'Unable to refresh slides')
      }

      return data.value as Slide[]
    } catch (error: any) {
      console.error('Error fetching schedule slides:', error)
      return []
    } finally {
      loading.value = false
    }
  }

  return {
    loading,
    createSchedule,
    ensureScheduleSent,
    fetchSchedules,
    updateSchedule,
    deleteSchedule,
    batchUploadSchedules,
    getScheduleById,
    fetchScheduleSlides,
  }
}
