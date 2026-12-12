/**
 * Routes touch devices to the mobile operator app.
 *
 * The console at `/` is three resizable panels with keyboard shortcuts and
 * drag-to-reorder; on a phone it is unusable rather than merely cramped, so a
 * phone that lands on `/` is sent to `/mobile`.
 *
 * `/mobile` is open to every plan. It used to send Starter churches to a
 * "Mobile is a Teams feature" wall, which meant a church that signed up on a
 * phone was told no before it had made one slide. Now a Starter phone gets
 * everything that is free on the laptop, and only the Teams part, driving a
 * screen from the phone, is gated where it is tapped (see LiveOutput).
 * `/mobile-upgrade` is kept as a redirect for old links and bookmarks.
 *
 * The device check deliberately pairs a narrow viewport with a coarse pointer.
 * Width alone would hijack a desktop window that happens to be dragged narrow,
 * where the operator has a mouse, a keyboard, and the option to just widen it.
 *
 * `?desktop=1` opts out for a session, so a tablet user who wants the full
 * console (or anyone debugging the desktop layout on a touch screen) is never
 * stuck. The reverse trip is not automatic: someone who navigated to `/` on
 * purpose stays there.
 */
export default defineNuxtRouteMiddleware((to) => {
  // SSR is disabled, but middleware still runs during prerender for the routes
  // in nitro.prerender, where `window` does not exist.
  if (!import.meta.client) return

  if (to.path === "/mobile-upgrade") {
    return navigateTo({ path: "/mobile", query: to.query })
  }

  if (to.query.desktop) return

  const isMobileDevice =
    window.matchMedia("(max-width: 767px)").matches &&
    window.matchMedia("(pointer: coarse)").matches

  if (to.path === "/" && isMobileDevice) {
    return navigateTo({ path: "/mobile", query: to.query })
  }
})
