import { useAuthStore } from "~/store/auth"
import { effectScope, type Ref } from "vue"

const browserTokens = new WeakMap<object, Ref<string | null | undefined>>()

/** Share the cookie observer across middleware, requests, and guest state. */
export const useBrowserAuthCookie = () => {
  const app = useNuxtApp()
  const existing = browserTokens.get(app)
  if (existing) return existing

  const scope = effectScope(true)
  const token = scope.run(() => {
    const expires = new Date()
    expires.setDate(expires.getDate() + 180)
    return useCookie<string | null>("token", {
      secure: !useRuntimeConfig().public.BASE_URL?.includes("localhost"),
      sameSite: true,
      expires,
    })
  })!
  browserTokens.set(app, token)
  app.vueApp.onUnmount(() => scope.stop())
  return token
}

/**
 * Composable to handle authentication token storage
 * Uses Vuex (Pinia) for Tauri desktop app
 * Uses cookies for browser environment
 */
export const useAuthToken = () => {
  const { isTauri } = useTauri()
  const authStore = useAuthStore()
  const tokenCookie = isTauri ? null : useBrowserAuthCookie()

  /**
   * Get the current token value
   * Returns from Pinia store if Tauri, otherwise from cookie
   */
  const getToken = (): string | null | undefined => {
    if (isTauri) {
      return authStore.token
    }
    return tokenCookie?.value || authStore.token
  }

  /**
   * Set the token value
   * Stores in Pinia if Tauri, otherwise in cookie
   */
  const setToken = (token: string | null | undefined) => {
    authStore.setToken(token || null)

    if (tokenCookie) tokenCookie.value = token
  }

  /**
   * Clear the token
   */
  const clearToken = () => {
    authStore.setToken(null)

    if (tokenCookie) tokenCookie.value = undefined
  }

  return {
    token: computed({
      get: () => getToken(),
      set: (value) => setToken(value),
    }),
    getToken,
    setToken,
    clearToken,
    isTauri,
  }
}
