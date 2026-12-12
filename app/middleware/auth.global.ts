import { useAuthStore } from "~/store/auth"
import { hasPendingSelah, rememberSelah } from "~/composables/useOpenSelah"

// A handoff link (see useLaptopHandoff) opened in this tab. Once per page load:
// the query stays on "/" across later navigations and through sign-in.
let handoffOpenedSent = false

export default defineNuxtRouteMiddleware((to, from) => {
  if (import.meta.client && !handoffOpenedSent && to.path === "/" && to.query.handoff === "1") {
    handoffOpenedSent = true
    const isPhone =
      window.matchMedia("(max-width: 767px)").matches &&
      window.matchMedia("(pointer: coarse)").matches
    usePosthogCapture("LAPTOP_HANDOFF_OPENED", { deviceType: isPhone ? "phone" : "computer" })
  }

  const { isTauri } = useTauri()
  const authStore = useAuthStore()

  // Get token based on environment
  let token: string | null | undefined
  if (isTauri) {
    token = authStore.token
  } else {
    const tokenCookie = useCookie('token')
    token = tokenCookie.value || authStore.token
  }

  const publicPaths = ["/ndi-output", "/live", "/stage", "/stagestream", "/livestream", "/offline", "/update", "/endofyear", "/logout", "/desktop-signin", "/unsubscribe"]
  const authPaths = ["/login", "/signup", "/forgot-password", "/reset-password"]
  const isPublicPath = publicPaths.some(
    (path) => to.path === path || to.path.startsWith(`${path}/`)
  )
  const isAuthPath = authPaths.some(
    (path) => to.path === path || to.path.startsWith(`${path}/`)
  )
  const hasSession = Boolean(token || authStore.user?._id)

  if (to.path === "/selah") {
    if (!hasSession || authStore.user?.emailVerified === false || (authStore.user && !authStore.user.churchId)) {
      rememberSelah()
    }
    if (hasSession && authStore.user?.emailVerified === false) {
      return navigateTo("/verify")
    }
  }

  if (!hasSession && !isPublicPath && !isAuthPath && to.path !== "/verify") {
    // /login drops the query, so a schedule link is held until sign-in ends on "/".
    if (to.path === "/" && isScheduleId(to.query.schedule)) {
      rememberScheduleLink(to.query.schedule)
    }
    return navigateTo('/login')
  }

  // Signing in for the desktop app: every sign-in and signup path ends on "/",
  // so that is where the browser is sent back to finish the handoff.
  if (hasSession && to.path === "/" && readDesktopHandoff()) {
    return navigateTo("/desktop-signin")
  }

  if (token && to.path === "/" && hasPendingSelah() && authStore.user?.emailVerified !== false &&
      (!authStore.user || authStore.user.churchId)) {
    return navigateTo("/selah", { replace: true })
  }

  if (hasSession && isAuthPath) {
    // Allow authenticated users without a church to reach the church registration step
    const isRegisterChurchPath =
      to.path.startsWith("/signup") && to.query.registerChurch
    if (isRegisterChurchPath && !authStore.user?.churchId) {
      return
    }
    return navigateTo("/")
  }

  // Redirect authenticated users with no church to the church registration step
  const isRegisterChurchPath =
    to.path.startsWith("/signup") && to.query.registerChurch
  if (hasSession && authStore.user && !authStore.user.churchId && !isPublicPath && !isRegisterChurchPath && to.path !== "/verify") {
    return navigateTo("/signup?registerChurch=1")
  }

  if (
    hasSession &&
    to.path === "/verify" &&
    authStore.user?.emailVerified === true
  ) {
    return navigateTo("/")
  }
})
