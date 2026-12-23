import type { Scripture, Slide } from "~/types"
import { slideTypes } from "~/utils/constants"

/**
 * Verse numbers on Bible slides. They are always written into a slide's
 * contents and dropped where the slide is drawn when the setting is off, so
 * switching it takes effect on every slide at once.
 */
const VERSE_NUMBER = /<sup class="verse-number">[^<]*<\/sup>/g
const VERSE_OPENING = '<p class="scripture-content">'

const verseNumberHtml = (verse: number | string) =>
  `<sup class="verse-number">${verse}</sup>`

export const stripVerseNumbers = (html: string) => html.replace(VERSE_NUMBER, "")

/** A passage's text with each verse's number in front of it. */
export const numberedScripture = (scripture: Scripture): string => {
  const content = String(scripture?.content ?? "")
  const starts = scripture?.verseStarts ?? []
  if (!starts.length) return content
  return starts
    .map(({ verse, at }, i) => verseNumberHtml(verse) + content.slice(at, starts[i + 1]?.at))
    .join("")
}

/** A Bible slide's html as it should be drawn, with or without the numbers. */
export const withVerseNumbers = (html: string, slide: Slide | undefined, show: boolean) => {
  if (slide?.type !== slideTypes.bible || !html) return html
  if (!show) return stripVerseNumbers(html)
  if (!html.startsWith(VERSE_OPENING) || html.includes('class="verse-number"')) return html
  // Slides made before verse numbers existed: a single verse is known from the
  // reference. Where each verse of a range starts is not, so those stay plain.
  const verse = /:(\d+)$/.exec(slide.title?.trim() ?? "")?.[1]
  return verse
    ? VERSE_OPENING + verseNumberHtml(verse) + html.slice(VERSE_OPENING.length)
    : html
}
