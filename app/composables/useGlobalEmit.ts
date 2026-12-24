import type { Emitter } from 'mitt'
import { useAppStore } from '~/store/app'
import type { Hymn, Slide, Song } from '~/types'

// Actions that need an account. Teams-tier ones already reach the upgrade
// modal, which sends a guest here too.
const GUEST_SIGNUP_ACTIONS: Record<string, string> = {
  [appWideActions.openInviteModal]: 'team',
  [appWideActions.openCloud]: 'cloud-media',
  [appWideActions.openPillar]: 'teams-feature',
  [appWideActions.newPresentation]: 'cloud-media',
  [appWideActions.importEasyWorshipData]: 'save',
}

const useGlobalEmit = (type: string, value?: string | boolean | Song | Hymn | Slide | any) => {
  const appStore = useAppStore()
  const toast = useToast()
  const emitter = (useNuxtApp().$emitter || appStore.currentState.emitter) as Emitter<any>

  try {
    /** If action is a newBible action replace undefined with 1 to represent a chapter/verse
     *  This is because we want a Bible slide to be opened even when the user specifies just a book or a book and chapter
     */
    // A guest reaching something that needs a church is asked to sign up
    // instead (see useGuestMode).
    const guestReason = GUEST_SIGNUP_ACTIONS[type]
    if (guestReason && useGuestMode().isGuest.value) {
      emitter.emit(appWideActions.showGuestSignup, { reason: guestReason, feature: type })
      return
    }
    if (type === appWideActions.newBible) {
      value = value?.replaceAll('undefined', 1)
    }
    emitter.emit(type, value)
  } catch (err) {
    console.log(err)
    toast.add({ title: 'An error occurred. Please reload', icon: 'i-bx-error', color: 'red' })
  }
}

export default useGlobalEmit