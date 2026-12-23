import { afterEach, beforeEach, expect, it, vi } from "vitest"
import useHymn, { invalidateHymnCache } from "~/composables/useHymn"
import useSong from "~/composables/useSong"
import { scheduleTemplates } from "~/utils/scheduleTemplates"

const { getRecord, addToast } = vi.hoisted(() => ({
  getRecord: vi.fn(),
  addToast: vi.fn(),
}))

vi.mock("~/composables/useIndexedDB", () => ({ safeDBGet: getRecord }))
vi.mock("~/store/auth", () => ({ useAuthStore: () => ({}) }))
vi.mock("~/store/app", () => ({ useAppStore: () => ({}) }))

beforeEach(() => {
  getRecord.mockReset()
  addToast.mockReset()
  invalidateHymnCache()
  vi.stubGlobal("useIndexedDB", () => ({ library: {}, bibleAndHymns: {} }))
  vi.stubGlobal("useToast", () => ({ add: addToast }))
})

afterEach(() => vi.unstubAllGlobals())

it("refreshes both Regular Sunday setlist songs by ID without library entries", async () => {
  getRecord.mockResolvedValue(undefined)
  const setlist = scheduleTemplates
    .find((template) => template.key === "regular-sunday")?.slides
    .find((seed) => seed.type === "song-setlist")
  expect(setlist?.songs).toHaveLength(2)

  for (const song of setlist!.songs) {
    const refreshed = await useSong(song.id, 2)
    expect(refreshed).toMatchObject({ title: song.title, lyrics: song.lyrics })
    expect(refreshed?.verses?.length).toBeGreaterThan(song.verses!.length)
  }
  expect(addToast).not.toHaveBeenCalled()
})

it("keeps a local library edit ahead of the bundled lyrics", async () => {
  const song = {
    id: "cow-tmpl-song-blessed-assurance",
    title: "Blessed Assurance",
    lyrics: "Locally edited lyrics",
  }
  getRecord.mockResolvedValue({ content: song })

  expect(await useSong(song.id, 4)).toMatchObject({
    ...song,
    verses: ["Locally edited lyrics\n"],
  })
})

it("corrects hymn 410 when the cached hymn catalogue has the old typo", async () => {
  getRecord.mockResolvedValue({
    data: [{ number: "410", verses: ["raise God, from Whom all blessings flow;", "Another verse"] }],
  })

  expect(await useHymn("410")).toMatchObject({
    verses: ["Praise God, from Whom all blessings flow;", "Another verse"],
  })
})
