import { afterEach, expect, it, vi } from "vitest"
import { ref } from "vue"
import useSongs from "~/composables/useSongs"

vi.mock("~/store/auth", () => ({ useAuthStore: () => ({ user: null }) }))

afterEach(() => vi.unstubAllGlobals())

it("shares an in-flight request and its result across both guest search panels", async () => {
  const id = "65b000000000000000000002"
  const request = Promise.withResolvers<{
    data: { value: { data: { id: string; title: string; firstLine: string }[] } }
    error: { value: null }
  }>()
  const fetch = vi.fn().mockReturnValue(request.promise)
  vi.stubGlobal("useAPIFetch", fetch)
  vi.stubGlobal("useToast", () => ({}))
  vi.stubGlobal("useGuestMode", () => ({ isGuest: ref(true) }))

  const quickActions = useSongs()
  const songsPanel = useSongs()
  const first = quickActions.searchSongs("Way Maker", 6, "quick-actions")
  const second = songsPanel.searchSongs(" way maker ", 20, "songs-list")
  expect(fetch).toHaveBeenCalledTimes(1)
  request.resolve({
    data: { value: { data: [{ id, title: "Way Maker", firstLine: "You are here" }] } },
    error: { value: null },
  })

  const songs = await first
  expect(songs[0]).toMatchObject({ _id: id, lyrics: "You are here", isPreview: true })
  expect(await second).toEqual(songs)
  expect(await songsPanel.searchSongs("WAY MAKER")).toEqual(songs)
  expect(fetch).toHaveBeenCalledTimes(1)
})
