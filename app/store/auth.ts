import { defineStore } from 'pinia'
import { useAppStore } from './app'
import posthog from 'posthog-js'
import type { SubscriptionDetails } from '~/types'
import { identifyPosthogUser } from '~/utils/posthogIdentity'
import { normalizeSubscriptionDetails } from '~/utils/billing'
import { useTemplateStore } from './template'
import { useOverlayStore } from './overlay'


export interface User {
  _id: string
  fullname: string
  email: string
  phone?: string
  role: string
  avatar: string
  theme: string
  createdAt: string
  updatedAt: string
  churchId: string
  emailVerified?: boolean
  // How the account was created. Google accounts have no password of their own
  // and their email is owned by Google.
  signupMethod?: 'standard' | 'google'
  // What this person does at church. See app/utils/profileOptions.ts;
  // "undisclosed" means "Prefer not to say".
  roleInChurch?: string
  // True when the user's church worships on Saturday (Adventist, Seventh Day
  // Baptist). Set by the API from the church name.
  isSaturdayChurch?: boolean
  subscription?: {
    plan: 'free' | 'teams'
    startDate: string
    endDate: string | null
  }
}

export interface Church {
  _id: string
  name: string
  type: string
  address: string
  email?: string
  pastor: string
  logo?: string | null
  // True when an admin uploaded `logo`; false when it was derived from the
  // church name. A rename keeps a custom logo.
  logoIsCustom?: boolean
  branch?: string
  isNotAChurch?: boolean
  howYouFoundUs?: string
  // Extended profile, all optional ("undisclosed" = "Prefer not to say").
  country?: string
  sizeBand?: string
  denomination?: string
  teamSize?: string
  gear?: string[]
  createdAt: string
  updatedAt: string
  userIds?: string[]
  users: User[]
  storageUsed?: number
  subscriptionPlan: 'free' | 'teams'
  // The paid tier bought. Missing on a church cached before Teams Plus existed,
  // which reads as Teams: see planTierOf.
  planTier?: 'teams' | 'teams_plus' | null
  trialEligible: boolean
  // True when the church has held a real (non-trial) Teams subscription at any
  // point. Set by GET /church/:churchId.
  hadTeamsBefore?: boolean
}

export const useAuthStore = defineStore('auth', {

  state: () => {
    return {
      user: null as User | null,
      church: null as Church | null,
      token: null as string | null, // Store token for Tauri
      // When `church` (and so `subscriptionPlan`) was last confirmed by the
      // API. The plan is cached to localStorage and read on every gate check,
      // including offline, so it needs an age: see PLAN_GRACE_PERIOD_MS in
      // useSubscription. Null means "cached by a build that predates this
      // field", which is treated as unverified.
      planVerifiedAt: null as number | null,
      subscriptionDetails: null as SubscriptionDetails | null, // Cached subscription details
      subscriptionDetailsLastFetched: null as number | null // Timestamp of last fetch
    }
  },
  actions: {
    setUser(user: User) {
      const isDifferentUser = this.user?._id !== user._id
      const isDifferentChurch = this.church?._id && this.church._id !== user.churchId

      this.user = user

      if (isDifferentUser || isDifferentChurch) {
        useTemplateStore().clear()
        useOverlayStore().clear()
        this.church = null
        this.planVerifiedAt = null
        this.subscriptionDetails = null
        this.subscriptionDetailsLastFetched = null
      }

      this.identifyInPosthog()
    },
    // Keeps the PostHog profile in step with who is signed in and their plan.
    identifyInPosthog() {
      identifyPosthogUser(
        this.user,
        this.church,
        useAppStore().currentState.settings.appVersion
      )
    },
    /**
     * Stores the church and stamps the plan as freshly verified.
     *
     * Every caller is either a direct read of GET /church or a server-confirmed
     * billing activation, so reaching here always means the API has just told
     * us what the plan is. Nothing client-side may call this to assert a plan
     * of its own.
     */
    setChurch(church: Church) {
      this.church = church
      this.planVerifiedAt = Date.now()
      this.identifyInPosthog()
    },
    setToken(token: string | null) {
      this.token = token
    },
    setSubscriptionDetails(details: SubscriptionDetails) {
      this.subscriptionDetails = normalizeSubscriptionDetails(details)
      this.subscriptionDetailsLastFetched = Date.now()
    },
    clearSubscriptionDetails() {
      this.subscriptionDetails = null
      this.subscriptionDetailsLastFetched = null
    },
    /**
     * `unexpected`: the session ended by itself, so slides the server never
     * received are kept for the next sign-in (see useUnsavedWork). Choosing to
     * sign out still clears the device.
     */
    signOut({ unexpected = false }: { unexpected?: boolean } = {}) {
      // The slide editor commits its text on blur, so leave the box while the
      // church is still known. Words typed a moment ago are kept too.
      if (unexpected && typeof document !== "undefined") {
        (document.activeElement as HTMLElement | null)?.blur?.()
      }
      const appStore = useAppStore()
      const churchId = this.user?.churchId || this.church?._id
      const keepFor = unexpected && churchId
        ? {
            churchId,
            userId: this.user?._id,
            schedules: [...appStore.currentState.schedules],
            activeScheduleId: appStore.currentState.activeSchedule?._id,
          }
        : undefined
      useTemplateStore().clear()
      useOverlayStore().clear()
      const { isTauri } = useTauri()

      this.token = null

      if (!isTauri) {
        const cookie = useBrowserAuthCookie()
        cookie.value = undefined
      }

      this.user = null
      this.church = null
      this.planVerifiedAt = null
      this.subscriptionDetails = null
      this.subscriptionDetailsLastFetched = null
      navigateTo('/login')
      setTimeout(() => {
        appStore.signOut({ unexpected, keepFor })
      }, 1000)
      posthog.reset()
    }
  },
  persist: {
    storage: piniaPluginPersistedstate.localStorage(),
  }
}) 
