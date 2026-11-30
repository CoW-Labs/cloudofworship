// The Pillar panel's logic that doesn't need Vue or the app's stores, so it
// can be tested on its own: reading the reply stream, deciding when a paste
// becomes an attachment, pairing Apply's songs with their reserved slides,
// working out where each slide goes, and finishing Apply once the slides
// have reached the server.
import type { Song } from "~/types"

/** A paste longer than this becomes an attachment chip instead of message text. */
export const PASTE_ATTACHMENT_THRESHOLD = 500

export type PillarPosition = { after: string } | { at: "start" | "end" }

export type PillarEvent =
  | { type: "progress"; text: string }
  | { type: "ask"; askId: string; questions: PillarQuestion[] }
  | { type: "preview"; draftId: string; version: number; items: any[] }
  | { type: "message"; text: string; code?: string }
  | { type: "error"; code: string; message: string }
  | { type: "done" }

export type PillarQuestion = {
  id: string
  kind: "duplicate" | "visibility" | "choice"
  question: string
  options: { id: string; label: string; default?: boolean }[]
}

/**
 * Reads a server-sent event stream fed in chunks, calling `onEvent` with each
 * complete event's JSON. Anything else (comments, broken JSON) is skipped.
 */
export function createEventStreamReader(onEvent: (event: PillarEvent) => void) {
  let buffer = ""
  return (chunk: string) => {
    buffer += chunk
    const parts = buffer.split("\n\n")
    buffer = parts.pop() ?? ""
    for (const part of parts) {
      const data = part
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n")
      if (!data) continue
      try {
        onEvent(JSON.parse(data))
      } catch {
        // Not an event Pillar sent; nothing to show.
      }
    }
  }
}

/** Whether pasted text should become an attachment chip. */
export const splitPaste = (pasted: string) => ({ attach: [...pasted].length > PASTE_ATTACHMENT_THRESHOLD })

type ApplyResult = {
  songs: Song[]
  slides: { slideId: string; songId: string; position: PillarPosition }[]
}

/** Each reserved slide with the full song it shows, in the order Apply gave them. */
export function slidesToAdd(result: ApplyResult) {
  const songs = new Map(result.songs.map((song) => [String(song._id ?? song.id), song]))
  return result.slides.map(({ slideId, songId, position }) => {
    const song = songs.get(songId)
    if (!song) throw new Error(`Apply didn't hand back song ${songId}.`)
    return { slideId, song, position }
  })
}

/**
 * Where a slide goes in the schedule as it is now. A slide whose anchor was
 * deleted since Apply goes at the end, as Apply's own fresh preview would say.
 */
export function insertionIndex(schedule: ReadonlyArray<{ id: string }>, position: PillarPosition) {
  if ("at" in position) return position.at === "start" ? 0 : schedule.length
  const anchor = schedule.findIndex((slide) => slide.id === position.after)
  return anchor === -1 ? schedule.length : anchor + 1
}

/**
 * Calls `complete` until the server has the new slides. They upload in the
 * background, so the first try can land before they do. If they still haven't
 * arrived after a few tries, the draft stays "songs ready" and the panel
 * finishes it the next time the chat opens.
 */
export async function completeWhenSaved(
  complete: (slideIds: string[]) => Promise<{ status: string; [key: string]: any }>,
  slideIds: string[],
  { attempts = 5, wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)) }: { attempts?: number; wait?: (ms: number) => Promise<unknown> } = {}
) {
  let result = await complete(slideIds)
  for (let attempt = 1; attempt < attempts && result.status === "slides_missing"; attempt++) {
    await wait(1000 * attempt)
    result = await complete(slideIds)
  }
  return result
}

export type PreviewSong = { title: string; artist?: string | null; lyrics: string }

/**
 * The slides a preview card shows, built by `pages` (the app's own song slide
 * builder, one slide per page). A new song shows every slide it will make; a
 * library song only its first, because only its opening lines arrive before
 * Apply claims it. The placement of a new song draws nothing, since that
 * song's slides are on its own card. `null` means show the text instead.
 */
export async function previewSlidesFor<S>(
  item: any,
  pages: (song: PreviewSong) => S[] | Promise<S[]>
): Promise<{ slides: S[]; firstOnly: boolean } | null> {
  let song: PreviewSong | null = null
  let firstOnly = false
  if (item?.kind === "newSong") {
    song = { title: item.title, artist: item.artist, lyrics: item.lyrics }
  } else if (item?.kind === "addSong" && item.song?.lyrics && !item.song.ref) {
    song = { title: item.song.title, artist: item.song.artist, lyrics: item.song.lyrics }
    firstOnly = !!item.song.partial
  }
  if (!song?.lyrics) return null

  try {
    const built = await pages(song)
    if (!built?.length) return null
    return { slides: firstOnly ? built.slice(0, 1) : built, firstOnly }
  } catch {
    return null
  }
}
