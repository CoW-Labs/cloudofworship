/**
 * One highlight in the top bar's "What's new" panel. The list comes from the
 * API (see useWhatsNew) and is edited on the admin dashboard's What's new page.
 *
 * It is not the changelog. A highlight is a new thing a volunteer can do and
 * would want to hear about before Sunday, not a fix or a polish. The full list
 * of changes lives at CHANGELOG_URL.
 */
export type WhatsNewItem = {
  /** What a device remembers as seen. */
  id: string
  title: string
  description: string
  /** YYYY-MM-DD, the day it reached churches. */
  date: string
  image: string
  /** The button on the top item. */
  ctaLabel: string
  link: { type: "quickAction" | "external"; target: string }
  /** YYYY-MM-DD. Keeps the item at the top through that day. */
  pinnedUntil: string | null
}

export const CHANGELOG_URL = "https://cloudofworship.com/changelog"

/** The app reports v-prefixed versions, while older saved settings may omit it. */
export const isMajorOrMinorUpdate = (previous: string, current: string) => {
  const [oldMajor = 0, oldMinor = 0] = previous.replace(/^v/, "").split(".").map(Number)
  const [major = 0, minor = 0] = current.replace(/^v/, "").split(".").map(Number)
  return major > oldMajor || (major === oldMajor && minor > oldMinor)
}

/** Local midnight, so a date never reads as the day before or after. */
const dayOf = (date: string) => new Date(`${date}T00:00:00`)

const daysSince = (date: string, now: Date) => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  // Rounded: a clock change makes a day 23 or 25 hours long.
  return Math.round((today.getTime() - dayOf(date).getTime()) / 86_400_000)
}

export const isPinned = (item: WhatsNewItem, now = new Date()) =>
  !!item.pinnedUntil && daysSince(item.pinnedUntil, now) <= 0

/** "Today", "Yesterday", "7 days ago", "3 weeks ago", "2 months ago". */
export const whatsNewAge = (date: string, now = new Date()) => {
  const days = Math.max(0, daysSince(date, now))
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`
  return `${Math.floor(days / 30)} months ago`
}

/**
 * Items this person hasn't been shown. Anything that shipped before they
 * signed up was never news to them, so a new church starts with no dot.
 */
export const unseenWhatsNew = (
  items: WhatsNewItem[],
  seenIds: string[],
  joinedAt?: string
) => {
  const joined = joinedAt ? new Date(joinedAt) : undefined
  joined?.setHours(0, 0, 0, 0)
  return items.filter(
    (item) => !seenIds.includes(item.id) && !(joined && dayOf(item.date) < joined)
  )
}
