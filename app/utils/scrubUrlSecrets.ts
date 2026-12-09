/**
 * Query values that act as a credential: a password reset or sign-in token, an
 * unsubscribe token, a one-time code. They arrive in the address bar, so
 * analytics must never record them with the page URL.
 */
const SECRET_PARAM = /([?&#](?:token|code|access_token|id_token|jwt|oobCode|apiKey)=)[^&#]*/gi

export const scrubUrlSecrets = (url: string): string =>
  url.replace(SECRET_PARAM, "$1[redacted]")

/** Properties PostHog fills from the page address. */
const URL_PROPERTIES = [
  "$current_url",
  "$referrer",
  "$initial_current_url",
  "$initial_referrer",
  "$session_entry_url",
  "$session_entry_referrer",
]

/** Scrubs, in place, every address property on an analytics event. */
export const scrubEventUrls = <T extends { properties?: Record<string, any> }>(
  event: T
): T => {
  const properties = event?.properties
  if (!properties) return event
  for (const key of URL_PROPERTIES) {
    if (typeof properties[key] === "string") {
      properties[key] = scrubUrlSecrets(properties[key])
    }
  }
  return event
}
