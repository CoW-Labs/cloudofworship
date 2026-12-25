import { useAuthStore } from "~/store/auth"
import { hasPendingSelah, rememberSelah } from "~/composables/useOpenSelah"
import { pendingGift, rememberGift } from "~/composables/useGiftClaim"
import { useGuestMode, isPhoneDevice, type GuestSource } from "~/composables/useGuestMode"

const guestSourceFromQuery = (from: unknown): GuestSource =>
  from === "signup" ? "signup-link" : from === "login" ? "login-link" : "url"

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
    const tokenCookie = useBrowserAuthCookie()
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

  // A gift link: held until they are signed in with a church, then opened again.
  if (to.path.startsWith("/gift/")) {
    if (!hasSession || authStore.user?.emailVerified === false || (authStore.user && !authStore.user.churchId)) {
      rememberGift(to.params.code)
    }
    if (hasSession && authStore.user?.emailVerified === false) {
      return navigateTo("/verify")
    }
  }

  // Guest mode: trying the operator without an account. Only "/" and the
  // public pages are open to a guest; anything that needs a church signs up.
  if (!hasSession && !isPublicPath && !isAuthPath && to.path !== "/verify") {
    const guest = useGuestMode()
    if (to.path === "/" && !guest.isGuest.value && guest.guestAllowed()) {
      if (to.query.try === "1") guest.startGuest(guestSourceFromQuery(to.query.from))
      else if (isTauri) guest.startGuest("desktop")
    }
    if (guest.isGuest.value) {
      if (to.path === "/") return
      return navigateTo("/signup?from=guest")
    }
    if (to.query.try === "1" && isPhoneDevice()) {
      return navigateTo("/signup?phone=1")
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

  if (token && to.path === "/" && authStore.user?.emailVerified !== false &&
      (!authStore.user || authStore.user.churchId)) {
    const gift = pendingGift()
    if (gift) return navigateTo(`/gift/${gift}`, { replace: true })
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
