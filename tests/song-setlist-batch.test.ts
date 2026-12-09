import { afterEach, expect, it, vi } from "vitest"
import useSongSetlist from "~/composables/useSongSetlist"
import type { Slide, Song, SongSetlistData } from "~/types"

vi.mock("~/store/app", () => ({
  useAppStore: () => ({ currentState: { settings: { slideStyles: { linesPerSlide: 4 } } } }),
}))

afterEach(() => vi.unstubAllGlobals())

it("renders the active song once when appending a full setlist", async () => {
  const songs = Array.from({ length: 20 }, (_, index) => ({
    id: `song-${index}`,
    title: `Song ${index}`,
    lyrics: `Lyrics ${index}`,
  })) as Song[]
  const useSong = vi.fn(async (song: Song, _linesPerSlide: number) => ({ ...song, verses: [song.lyrics] }))
  const useSlideContent = vi.fn((_slide, _song, verse) => ["", verse])
  vi.stubGlobal("useSong", useSong)
  vi.stubGlobal("useObjectID", vi.fn())
  vi.stubGlobal("useSlideContent", useSlideContent)
  vi.stubGlobal("useSlideName", () => "Song setlist")
  vi.stubGlobal("useScreenFontSize", () => 48)
  vi.stubGlobal("slideLayoutTypes", { full_text: "full_text" })

  const slide = { data: { songs: [], activeSongIndex: 0 }, slideStyle: { linesPerSlide: 3 } } as unknown as Slide
  const { appendSongToSetlist, appendSongsToSetlist } = useSongSetlist()
  const batched = await appendSongsToSetlist(slide, songs, { position: "end" })
  expect(useSlideContent).toHaveBeenCalledOnce()
  expect(useSong).toHaveBeenCalledTimes(21)
  expect(useSong.mock.calls.every(([, lines]) => lines === 3)).toBe(true)

  useSlideContent.mockClear()
  useSong.mockClear()
  let sequential: Slide | null = slide
  for (const song of songs) {
    sequential = await appendSongToSetlist(sequential!, song, { position: "end" })
  }
  expect(useSlideContent).toHaveBeenCalledTimes(20)
  expect(useSong).toHaveBeenCalledTimes(40)
  expect(batched).toEqual(sequential)
  const data = batched?.data as SongSetlistData
  expect(data.songs.map((item) => item.songId)).toEqual(songs.map((song) => song.id))
  expect(data.activeSongIndex).toBe(0)
})
