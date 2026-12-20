import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import useBackgroundUpload, { type BackgroundUploadEvent } from "~/composables/useBackgroundUpload"
import useBackgroundUploadState from "~/composables/useBackgroundUploadState"
import type { Slide } from "~/types"

const mocks = vi.hoisted(() => ({
  slides: new Map<string, Slide>(),
  saveBlob: vi.fn(),
  uploadVideo: vi.fn(),
}))
vi.mock("~/store/app", () => ({ useAppStore: () => ({ activeSlidesById: mocks.slides }) }))
vi.mock("@vueuse/core", () => ({ useOnline: () => ({ value: true }) }))
vi.mock("~/composables/useLocalMediaStorage", () => ({
  default: () => ({
    saveBlob: mocks.saveBlob,
    getPlaybackUrl: async (key: string) => `blob:stored${key}`,
    setCloudSyncState: async () => {},
  }),
}))
vi.mock("~/composables/useUploadImage", () => ({
  default: async () => ({ file: { url: "https://cdn.example/image" } }),
}))
vi.mock("~/composables/useUploadFile", () => ({ default: mocks.uploadVideo }))

const background = useBackgroundUploadState()
const slide = (id: string): Slide => ({
  id, scheduleId: "schedule", index: 0, name: "Welcome",
  churchId: "church", userId: "user", type: "text", layout: "full_text",
  contents: ["", "Hello"], background: "#000", backgroundType: "solid",
})
const image = new File(["image"], "welcome.png", { type: "image/png" })
const video = new File(["video"], "welcome.mp4", { type: "video/mp4" })

beforeEach(() => {
  let id = 0
  vi.stubGlobal("useApiSync", () => ({ value: true }))
  vi.stubGlobal("useGuestMode", () => ({ isGuest: { value: false } }))
  vi.stubGlobal("useID", () => ++id)
  vi.stubGlobal("useToast", () => ({ add: vi.fn() }))
  vi.stubGlobal("usePosthogCapture", vi.fn())
  vi.stubGlobal("useCompressedImage", async (file: File) => file)
  vi.stubGlobal("appWideActions", { backgroundUploadUpdated: "background-upload-updated" })
  vi.stubGlobal("useGlobalEmit", (_action: string, { slideId, key, localUrl }: BackgroundUploadEvent) => {
    const latest = mocks.slides.get(slideId)
    if (!latest || !localUrl) return
    const updated = background.commitPreview(latest, key, localUrl)
    if (updated) mocks.slides.set(slideId, updated)
  })
  mocks.saveBlob.mockResolvedValue(undefined)
  mocks.uploadVideo.mockResolvedValue({ file: { url: "https://cdn.example/video" } })
})
afterEach(() => {
  mocks.slides.clear()
  vi.resetAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("applying a file background", () => {
  it("commits to the original slide and keeps edits made while saving", async () => {
    const original = slide("original")
    const other = slide("other")
    mocks.slides.set(original.id, original)
    mocks.slides.set(other.id, other)
    const saving = Promise.withResolvers<void>()
    mocks.saveBlob.mockReturnValueOnce(saving.promise)
    const upload = useBackgroundUpload().addBackgroundFile(video, original, "video")
    const preview = background.withBackgroundPreview(original).background!
    expect(await (await fetch(preview)).text()).toBe("video")
    expect(mocks.slides.get(original.id)).toBe(original)

    mocks.slides.set(original.id, { ...original, name: "Renamed during save" })
    saving.resolve()
    await upload

    expect(mocks.slides.get(original.id)).toMatchObject({
      background: "blob:stored/custom-video-bg-1.mp4",
      name: "Renamed during save",
    })
    expect(mocks.slides.get(other.id)).toBe(other)
    await expect(fetch(preview)).rejects.toThrow()
  })

  it("keeps the previous background and releases the preview if local saving fails", async () => {
    const original = slide("local-failure")
    mocks.slides.set(original.id, original)
    const saving = Promise.withResolvers<void>()
    mocks.saveBlob.mockReturnValueOnce(saving.promise)
    vi.spyOn(console, "error").mockImplementation(() => {})
    const upload = useBackgroundUpload().addBackgroundFile(video, original, "video")
    const preview = background.withBackgroundPreview(original).background!
    saving.reject(new Error("Local storage full"))
    await upload

    expect(background.backgroundUploadFor(original)).toBeNull()
    expect(background.withBackgroundPreview(original)).toBe(original)
    expect(mocks.slides.get(original.id)).toBe(original)
    expect(mocks.uploadVideo).not.toHaveBeenCalled()
    await expect(fetch(preview)).rejects.toThrow()
  })

  it("ignores progress and retry from an older file after a replacement finishes", async () => {
    const original = slide("replaced")
    mocks.slides.set(original.id, original)
    const saving = Promise.withResolvers<void>()
    const uploading = Promise.withResolvers<{ file: { url: string } }>()
    mocks.saveBlob.mockReturnValueOnce(saving.promise)
    mocks.uploadVideo.mockReturnValueOnce(uploading.promise)
    const { addBackgroundFile, retryBackgroundUpload } = useBackgroundUpload()
    const older = addBackgroundFile(video, original, "video")
    await addBackgroundFile(image, original, "image")

    saving.resolve()
    await vi.waitFor(() => expect(mocks.uploadVideo).toHaveBeenCalledOnce())
    expect(background.backgroundUploadFor(mocks.slides.get(original.id))).toBeNull()
    vi.spyOn(console, "warn").mockImplementation(() => {})
    uploading.reject(new Error("Connection dropped"))
    await older

    expect(mocks.slides.get(original.id)?.backgroundImageKey).toBe("/custom-image-bg-2.png")
    await expect(retryBackgroundUpload(original.id)).resolves.toBe("no-file")
  })
})
