import { listenForInstallPrompt } from "~/composables/useInstallApp"

// The projector and viewer pages have no install button of their own, so the
// browser keeps its usual prompt there.
const PAGES_WITHOUT_INSTALL = ["/live", "/stage", "/livestream", "/stagestream", "/ndi-output"]

export default defineNuxtPlugin(() => {
  if (window.cowNdi) return
  const path = window.location.pathname
  if (PAGES_WITHOUT_INSTALL.some((page) => path === page || path.startsWith(`${page}/`))) return
  listenForInstallPrompt()
})
