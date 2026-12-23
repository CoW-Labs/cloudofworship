const SHELL_FILE = /\.(?:js|css|woff2?|svg|png|ico)$/

/**
 * Of everything a page has loaded, the app's own files worth saving so it can
 * open offline: scripts, styles, fonts and icons. Media and data are left out;
 * they have their own storage and would be a heavy second download.
 */
export const appShellUrls = (loadedUrls: string[], origin: string) => [
  ...new Set(
    loadedUrls.filter((value) => {
      try {
        const url = new URL(value)
        return url.origin === origin && url.pathname !== "/sw.js" && SHELL_FILE.test(url.pathname)
      } catch {
        return false
      }
    })
  ),
]
