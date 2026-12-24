import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { computed, readonly, ref, type Ref } from "vue"
import { useAPIFetch } from "~/composables/useAPIFetch"
import useCloud from "~/composables/useCloud"
import useTeamInvites from "~/composables/useTeamInvites"
import type { CloudSummary, CloudUpload } from "~/utils/cloudStorage"

const mocks = vi.hoisted(() => ({
  auth: { user: { _id: "user", churchId: "church" }, church: { storageUsed: 1000 } },
  fetch: vi.fn(),
  toast: vi.fn(),
}))

vi.mock("~/store/auth", () => ({ useAuthStore: () => mocks.auth }))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ setSlidesLoading: vi.fn() }) }))
vi.mock("~/composables/useAppVersion", () => ({ appVersionHeaders: () => ({}) }))
vi.mock("~/composables/useGuestMode", () => ({
  useGuestMode: () => ({ isGuest: { value: false } }),
  isGuestAllowedPath: () => false,
}))

const image: CloudUpload = {
  id: "image",
  ids: ["image"],
  name: "Image",
  kind: "image",
  size: 400,
  pages: null,
  previewUrl: null,
  createdAt: "2026-12-23T12:00:00.000Z",
  inUse: false,
  slideCount: 0,
}
const olderImage = { ...image, id: "older", ids: ["older"] }
const uploadsPage = (items: CloudUpload[], nextAfter: string | null = null) => ({
  items,
  total: 2,
  nextAfter,
  counts: { image: 2, video: 0, presentation: 0, other: 0 },
})
const storage = (usedBytes: number): CloudSummary => ({
  usedBytes,
  limitBytes: 2000,
  fileCount: 2,
  byType: { image: usedBytes, video: 0, other: 0 },
})

beforeEach(() => {
  const state = new Map<string, Ref>()
  mocks.fetch.mockReset()
  mocks.toast.mockReset()
  mocks.auth.church.storageUsed = 1000
  const globals = {
    ref,
    computed,
    readonly,
    useState: (key: string, init: () => unknown) => {
      if (!state.has(key)) state.set(key, ref(init()))
      return state.get(key)
    },
    useAPIFetch,
    useSubscription: () => ({ getStorageLimit: () => 10 }),
    useToast: () => ({ add: mocks.toast }),
    usePosthogCapture: vi.fn(),
    useRuntimeConfig: () => ({ public: { BASE_URL: "https://example.test" } }),
    useAuthToken: () => ({ getToken: () => "test-token" }),
    useNuxtApp: () => ({ runWithContext: (run: () => void) => run() }),
    navigator: { onLine: true },
    $fetch: mocks.fetch,
  }
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
})

afterEach(() => vi.unstubAllGlobals())

describe("Cloud workflows", () => {
  it("does not replay failed offline sermon edits or invitations on reconnect", async () => {
    const connection = { onLine: false }
    const events = new EventTarget()
    vi.stubGlobal("navigator", connection)
    vi.stubGlobal("window", events)
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      await expect(useCloud().saveSermonTags("sermon", { title: "Title" }))
        .rejects.toThrow("No internet connection")
      await expect(useTeamInvites().sendInvites(["team@example.test"])).resolves.toBe("failed")
      expect(mocks.fetch).not.toHaveBeenCalled()

      // Queue an ordinary write to exercise the real reconnect drain.
      await useAPIFetch("/queue-control", { method: "POST" })
      connection.onLine = true
      events.dispatchEvent(new Event("online"))
      await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1))
      expect(mocks.fetch.mock.calls.map(([path]) => path)).toEqual(["/queue-control"])
    } finally {
      consoleError.mockRestore()
    }
  })

  it("discards pre-delete reads across Cloud components and reconciles storage", async () => {
    const modal = useCloud()
    const gallery = useCloud()
    const staleList = Promise.withResolvers<ReturnType<typeof uploadsPage>>()
    const staleStorage = Promise.withResolvers<CloudSummary>()
    const stalePage = Promise.withResolvers<ReturnType<typeof uploadsPage>>()
    const freshStorage = Promise.withResolvers<CloudSummary>()
    mocks.fetch
      .mockResolvedValueOnce(uploadsPage([image], image.id))
      .mockResolvedValueOnce(storage(1000))
      .mockReturnValueOnce(staleList.promise)
      .mockReturnValueOnce(staleStorage.promise)
      .mockReturnValueOnce(stalePage.promise)
      .mockResolvedValueOnce({ freedBytes: 350 })
      .mockReturnValueOnce(freshStorage.promise)

    await modal.loadUploads()
    await modal.loadSummary()
    const refreshing = Promise.all([modal.loadUploads(), modal.loadSummary(), gallery.loadMoreUploads()])
    await expect(gallery.deleteUpload(image)).resolves.toEqual({ freedBytes: 350 })
    expect(gallery.uploads.value).toEqual([])
    expect(gallery.uploadCounts.value?.image).toBe(1)
    expect(mocks.auth.church.storageUsed).toBe(650)

    staleList.resolve(uploadsPage([image], image.id))
    staleStorage.resolve(storage(1000))
    stalePage.resolve(uploadsPage([olderImage]))
    await refreshing
    expect(gallery.uploads.value).toEqual([])
    expect(gallery.uploadCounts.value?.image).toBe(1)
    expect(mocks.auth.church.storageUsed).toBe(650)

    freshStorage.resolve(storage(700))
    await vi.waitFor(() => expect(gallery.usedBytes.value).toBe(700))
    expect(mocks.auth.church.storageUsed).toBe(700)

    mocks.fetch.mockResolvedValueOnce(uploadsPage([olderImage]))
    await gallery.loadMoreUploads()
    expect(gallery.uploads.value).toEqual([olderImage])
  })

  it("keeps the visible page and retries the same cursor when pagination fails", async () => {
    const gallery = useCloud()
    const nextPage = Promise.withResolvers<ReturnType<typeof uploadsPage>>()
    mocks.fetch
      .mockResolvedValueOnce(uploadsPage([image], image.id))
      .mockRejectedValueOnce({ statusCode: 503 })
      .mockReturnValueOnce(nextPage.promise)

    await gallery.loadUploads()
    const failedPage = gallery.nextUploadsPage.value
    await gallery.loadMoreUploads()
    expect(gallery.uploads.value).toEqual([image])
    expect(gallery.moreUploadsFailed.value).toBe(true)
    expect(gallery.failed.value.uploads).toBe(false)
    expect(gallery.nextUploadsPage.value).toBe(failedPage)

    const retrying = gallery.loadMoreUploads()
    expect(gallery.moreUploadsFailed.value).toBe(false)
    await gallery.loadMoreUploads()
    expect(mocks.fetch.mock.calls.map(([path]) => path)).toEqual([
      "/church/church/files/library",
      "/church/church/files/library?after=image",
      "/church/church/files/library?after=image",
    ])
    nextPage.resolve(uploadsPage([olderImage]))
    await retrying
    expect(gallery.uploads.value).toEqual([image, olderImage])
    expect(gallery.nextUploadsPage.value).toBeNull()
  })

  it("keeps the pages already loaded when the first page refreshes", async () => {
    const gallery = useCloud()
    const newest = { ...image, id: "newest", ids: ["newest"] }
    mocks.fetch
      .mockResolvedValueOnce(uploadsPage([image], image.id))
      .mockResolvedValueOnce(uploadsPage([olderImage], olderImage.id))
      .mockResolvedValueOnce(uploadsPage([newest, image], image.id))
      .mockResolvedValueOnce(uploadsPage([newest], newest.id))
    await gallery.loadUploads()
    await gallery.loadMoreUploads()
    await gallery.loadUploads()
    expect(gallery.uploads.value).toEqual([newest, image, olderImage])
    expect(gallery.nextUploadsPage.value).toContain(olderImage.id)

    // The list is still in step from the newest upload down.
    await gallery.loadUploads()
    expect(gallery.uploads.value).toEqual([newest, image, olderImage])
  })

  it("starts again when a refresh no longer meets the loaded pages", async () => {
    const gallery = useCloud()
    const newest = { ...image, id: "newest", ids: ["newest"] }
    mocks.fetch
      .mockResolvedValueOnce(uploadsPage([image, olderImage]))
      .mockResolvedValueOnce(uploadsPage([newest], newest.id))
    await gallery.loadUploads()
    await gallery.loadUploads()
    expect(gallery.uploads.value).toEqual([newest])
    expect(gallery.nextUploadsPage.value).toContain(newest.id)
  })

  it("clears a file that was already deleted, but keeps one after any other failure", async () => {
    const gallery = useCloud()
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    mocks.fetch
      .mockResolvedValueOnce(uploadsPage([image, olderImage]))
      .mockResolvedValueOnce(storage(1000))
      .mockRejectedValueOnce({ statusCode: 404, data: { message: "Not here" } })
      .mockRejectedValueOnce({ statusCode: 404, data: { message: "File not found" } })
      .mockResolvedValueOnce(storage(600))
    await gallery.loadUploads()
    await gallery.loadSummary()
    await expect(gallery.deleteUpload(image)).resolves.toBe("failed")
    expect(gallery.uploads.value).toEqual([image, olderImage])
    await expect(gallery.deleteUpload(image)).resolves.toBe("gone")
    expect(gallery.uploads.value).toEqual([olderImage])
    await vi.waitFor(() => expect(gallery.usedBytes.value).toBe(600))
    consoleError.mockRestore()
  })

  it("shows the new limit as soon as the plan changes", async () => {
    const cloud = useCloud()
    mocks.fetch.mockResolvedValueOnce(storage(1000)).mockRejectedValueOnce({ statusCode: 503 })
    await cloud.loadSummary()
    expect(cloud.limitBytes.value).toBe(2000)
    cloud.followPlan()
    expect(cloud.limitBytes.value).toBe(10 * 1024 * 1024)
  })

  it("sends only the sermon tag that changed, and drops an older read", async () => {
    const cloud = useCloud()
    const sermon = { id: "s", startedAt: image.createdAt, durationSeconds: 60, title: "", preacher: "", verses: [] }
    const stale = Promise.withResolvers<{ sermons: (typeof sermon)[]; preachers: string[] }>()
    mocks.fetch
      .mockResolvedValueOnce({ sermons: [sermon], preachers: [] })
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce({ title: "Good news", preacher: "Ada" })
    await cloud.loadSermons()
    const reading = cloud.loadSermons()
    await cloud.saveSermonTags("s", { preacher: "Ada" })
    expect(mocks.fetch.mock.calls.at(-1)?.[1]).toMatchObject({ body: { preacher: "Ada" } })
    stale.resolve({ sermons: [sermon], preachers: [] })
    await reading
    expect(cloud.sermons.value?.[0]).toMatchObject({ title: "Good news", preacher: "Ada" })
  })

  it("reports partial invite delivery separately from complete success", async () => {
    const invites = useTeamInvites()
    const emails = ["first@example.test", "second@example.test"]
    mocks.fetch.mockResolvedValueOnce({ sent: 1, failed: 1 }).mockResolvedValueOnce({ sent: 2, failed: 0 })

    await expect(invites.sendInvites(emails)).resolves.toBe("partial")
    expect(mocks.toast).toHaveBeenLastCalledWith(expect.objectContaining({
      title: "Sent 1 of 2 invitations",
      color: "amber",
    }))
    expect(invites.sending.value).toBe(false)

    await expect(invites.sendInvites([...emails, ""])).resolves.toBe("sent")
    expect(mocks.toast).toHaveBeenLastCalledWith(expect.objectContaining({
      title: "Sent 2 invitations",
      color: "green",
    }))
  })
})
