import type { TextAnnotation } from "~/types"

/**
 * Highlighted words on a slide. A highlight is a range of a text box's plain
 * text, kept beside the slide's contents rather than inside them, because the
 * contents are rebuilt on every verse change. It remembers the words it covers
 * and the length of the text they came from, so it shows only on that verse,
 * and is back when the operator returns to it.
 *
 * Offsets count the drawn text without its verse numbers, so switching those
 * off does not move a highlight.
 */
export const annotationColors = [
  { name: "Yellow", value: "#fde047" },
  { name: "Green", value: "#86efac" },
  { name: "Pink", value: "#f9a8d4" },
  { name: "Blue", value: "#7dd3fc" },
] as const

/** Enough for a whole service on one Bible slide; the oldest go first. */
const MAX_ANNOTATIONS = 100

const TOKEN = /<sup class="verse-number">[^<]*<\/sup>|<\/?[a-z][^>]*>|<\/>|<!--[\s\S]*?-->|&(?:#\d+|#x[\da-f]+|[a-z]\w*);|[\s\S]/gi
const NAMED: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": "\u00a0",
}
const decode = (token: string) => {
  if (token.length === 1) return token
  if (NAMED[token]) return NAMED[token]
  const code = /^&#(x?)([\da-f]+);$/i.exec(token)
  return code ? String.fromCodePoint(parseInt(code[2]!, code[1] ? 16 : 10)) : token
}
const isTag = (token: string) => token.length > 1 && token[0] === "<"

const plainText = (tokens: string[]) =>
  tokens.filter((token) => !isTag(token)).map(decode).join("")

const fits = (mark: TextAnnotation, text: string) =>
  mark.length === text.length && text.slice(mark.start, mark.end) === mark.quote

/** Highlights to draw in with a sweep, on the live screen. */
export type AnnotationSweep = { marks: TextAnnotation[]; delay: number }

/**
 * The highlights in `next` that were not already on screen. What is left of an
 * older one after a new one crossed it was, so it does not count.
 */
export const newAnnotations = (before: TextAnnotation[], next: TextAnnotation[]) =>
  next.filter(
    (mark) =>
      !before.some(
        (old) =>
          sameText(old, mark) &&
          old.color === mark.color &&
          old.start <= mark.start &&
          old.end >= mark.end
      )
  )

/** The html with its highlighted words wrapped, for the box called `box`. */
export const withAnnotations = (
  html: string,
  annotations: TextAnnotation[] | undefined,
  box: string,
  sweep?: AnnotationSweep | null
): string => {
  const own = annotations?.filter((mark) => mark.box === box)
  if (!html || !own?.length) return html
  const tokens = html.match(TOKEN) ?? []
  const text = plainText(tokens)
  const marks = own.filter((mark) => fits(mark, text))
  if (!marks.length) return html

  let out = ""
  let at = 0
  let open: TextAnnotation | undefined
  const switchTo = (next?: TextAnnotation) => {
    if (next === open) return
    if (open) out += "</mark>"
    if (next) {
      const isNew = sweep?.marks.includes(next)
      out += `<mark class="slide-annotation${isNew ? " is-new" : ""}" style="--annotation:${next.color}${
        isNew && sweep!.delay ? `;animation-delay:${sweep!.delay}s` : ""
      }">`
    }
    open = next
  }
  for (const token of tokens) {
    if (isTag(token)) {
      // A verse number in the middle of a highlight is covered with it. Other
      // tags close it, so the markup stays well nested.
      const isNumber = token.startsWith('<sup class="verse-number"')
      switchTo(isNumber ? marks.find((m) => m.start < at && at < m.end) : undefined)
      out += token
      continue
    }
    switchTo(marks.find((m) => m.start <= at && at < m.end))
    out += token
    at += decode(token).length
  }
  switchTo()
  return out
}

/** The highlights that show on this text, for the box called `box`. */
export const shownAnnotations = (
  annotations: TextAnnotation[] | undefined,
  box: string,
  text: string
) => (annotations ?? []).filter((mark) => mark.box === box && fits(mark, text))

const sameText = (a: TextAnnotation, b: TextAnnotation) =>
  a.box === b.box && a.length === b.length

/** Adds a highlight. Where it crosses an older one on the same text, it wins. */
export const addAnnotation = (
  annotations: TextAnnotation[] | undefined,
  added: TextAnnotation
): TextAnnotation[] => {
  const kept = (annotations ?? []).flatMap((mark) => {
    if (!sameText(mark, added) || mark.end <= added.start || mark.start >= added.end)
      return [mark]
    const piece = (start: number, end: number): TextAnnotation[] => {
      const quote = mark.quote.slice(start - mark.start, end - mark.start)
      return quote.trim() ? [{ ...mark, start, end, quote }] : []
    }
    return [
      ...piece(mark.start, Math.max(mark.start, added.start)),
      ...piece(Math.min(mark.end, added.end), mark.end),
    ]
  })
  return [...kept, added].slice(-MAX_ANNOTATIONS)
}

export type AnnotationWord = {
  start: number
  end: number
  rects: { left: number; top: number; width: number; height: number }[]
}

/** A drawn block's text and where each of its words sits on screen. */
export const readWords = (block: HTMLElement): { text: string; words: AnnotationWord[] } => {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, (node) =>
    node.parentElement?.closest(".verse-number")
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT
  )
  // Highlights split a word's text node when only part of it is covered, so
  // words are found in runs of nodes that share a block, not node by node.
  let text = ""
  const runs: { from: number; block: Element | null; nodes: { node: Text; at: number }[] }[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const parent = node.parentElement?.closest("p, h1, h2, h3, h4, li, div") ?? null
    let run = runs[runs.length - 1]
    if (!run || run.block !== parent) {
      run = { from: text.length, block: parent, nodes: [] }
      runs.push(run)
    }
    run.nodes.push({ node, at: text.length })
    text += node.data
  }
  const range = document.createRange()
  const words = runs.flatMap((run) => {
    const last = run.nodes[run.nodes.length - 1]!
    const runText = text.slice(run.from, last.at + last.node.length)
    const place = (offset: number, isEnd: boolean) =>
      [...run.nodes].reverse().find(({ at }) => (isEnd ? at < offset : at <= offset))!
    return wordRanges(runText).map(([from, to]) => {
      const start = run.from + from
      const end = run.from + to
      const first = place(start, false)
      const final = place(end, true)
      range.setStart(first.node, start - first.at)
      range.setEnd(final.node, end - final.at)
      return { start, end, rects: Array.from(range.getClientRects()) }
    })
  })
  return { text, words: words.filter((word) => word.rects.length) }
}

/** Word ranges. The segmenter also splits languages written without spaces. */
export const wordRanges = (text: string): [number, number][] => {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: "word" }).segment(text))
      .filter((part) => part.isWordLike)
      .map((part) => [part.index, part.index + part.segment.length])
  }
  return Array.from(text.matchAll(/\S+/g)).map((m) => [m.index, m.index + m[0].length])
}

/** The word under a point, or the nearest one. */
export const nearestWord = (words: AnnotationWord[], x: number, y: number) => {
  let best = -1
  let distance = Infinity
  words.forEach((word, i) =>
    word.rects.forEach((r) => {
      const dx = Math.max(r.left - x, 0, x - r.left - r.width)
      const dy = Math.max(r.top - y, 0, y - r.top - r.height)
      // A line up or down is further than a gap along the same line.
      const d = dx + dy * 4
      if (d < distance) {
        distance = d
        best = i
      }
    })
  )
  return best
}
