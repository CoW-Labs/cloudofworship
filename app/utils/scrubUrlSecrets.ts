/**
 * Query values that act as a credential: a password reset or sign-in token, an
 * unsubscribe token, a one-time code. They arrive in the address bar, so
 * analytics must never record them with the page URL.
 */
const SECRET_PARAM = /([?&#](?:token|code|access_token|id_token|jwt|oobCode|apiKey)=)[^&#]*/gi

/** Whoever holds an unclaimed gift link can claim it. */
const GIFT_PATH = /(\/gifts?\/)[\w-]+/g

export const scrubUrlSecrets = (url: string): string =>
  url.replace(SECRET_PARAM, "$1[redacted]").replace(GIFT_PATH, "$1[redacted]")

/** Properties PostHog fills from the page address. */
const URL_PROPERTIES = [
  "$current_url",
  "$pathname",
  "$referrer",
  "$initial_current_url",
  "$initial_referrer",
  "$initial_pathname",
  "$session_entry_url",
  "$session_entry_pathname",
  "$session_entry_referrer",
]

type Properties = Record<string, any>
interface AnalyticsEvent {
  properties?: Properties
  $set?: Properties
  $set_once?: Properties
}

/**
 * Scrubs, in place, every address on an analytics event. $identify copies the
 * page address into the person properties as well.
 */
export const scrubEventUrls = <T extends AnalyticsEvent>(event: T): T => {
  const properties = event?.properties
  for (const group of [
    properties,
    properties?.$set,
    properties?.$set_once,
    event?.$set,
    event?.$set_once,
  ]) {
    if (!group) continue
    for (const key of URL_PROPERTIES) {
      if (typeof group[key] === "string") group[key] = scrubUrlSecrets(group[key])
    }
  }
  return event
}

/**
 * What PostHog should remember as the first visit when the address holds a
 * secret, in its own `$initial_person_info` shape. Null when it can keep its own.
 */
export const scrubbedFirstVisit = (
  referrer: string,
  href: string
): { r: string; u: string } | null => {
  const r = scrubUrlSecrets(referrer)
  const u = scrubUrlSecrets(href)
  if (r === referrer && u === href) return null
  return { r: r || "$direct", u: u.slice(0, 1000) }
}
