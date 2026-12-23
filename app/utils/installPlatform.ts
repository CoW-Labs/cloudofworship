/** Already opened from the home screen, dock or taskbar rather than a tab. */
export const isInstalledDisplay = () =>
  typeof window !== "undefined" &&
  (["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some(
    (mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches
  ) ||
    (window.navigator as { standalone?: boolean }).standalone === true)

// Browsers that live inside another app have no Add to Home Screen.
const IN_APP_BROWSER =
  /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|LinkedInApp|WhatsApp|MicroMessenger|Snapchat|Pinterest|GSA\//i

/**
 * iPhones and iPads never let a page open the install prompt, so they get
 * written steps instead. iPadOS calls itself a Mac; touch gives it away.
 */
export const needsManualInstall = (userAgent: string, maxTouchPoints: number) => {
  const isAppleTouch =
    /iPhone|iPad|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  return isAppleTouch && !IN_APP_BROWSER.test(userAgent)
}
