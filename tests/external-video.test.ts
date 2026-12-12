import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import {
  externalEmbedUrl,
  externalPlayerMessage,
  fetchExternalVideoDetails,
  isExternalVideoData,
} from "../app/utils/externalVideo"

const origin = "https://app.example.com"

describe("externalEmbedUrl", () => {
  it("builds the YouTube address from watch, short and shorts links", () => {
    const options = { muted: true, loop: false, origin }
    const expected =
      "https://app.example.com/embed/youtube.html?v=abc123&mute=1"
    for (const url of [
      "https://www.youtube.com/watch?v=abc123&t=4",
      "https://youtu.be/abc123?si=x",
      "https://www.youtube.com/shorts/abc123?feature=share",
    ]) {
      expect(externalEmbedUrl({ url, type: "youtube" }, options)).toBe(expected)
    }
  })

  it("passes loop and mute settings to the YouTube wrapper", () => {
    const url = externalEmbedUrl(
      { url: "https://youtu.be/abc123", type: "youtube" },
      { muted: false, loop: true, origin }
    )
    expect(url).toBe("https://app.example.com/embed/youtube.html?v=abc123&mute=0&loop=1")
  })

  it("builds the nested player with a playlist for looping", () => {
    const html = readFileSync(new URL("../public/embed/youtube.html", import.meta.url), "utf8")
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
    expect(script).toBeTruthy()
    const frame: Record<string, any> = {}
    runInNewContext(script!, {
      URLSearchParams,
      location: { search: "?v=abc123&mute=0&loop=1", origin },
      document: { createElement: () => frame, body: { appendChild: () => {} } },
      window: { addEventListener: () => {} },
    })
    const player = new URL(frame.src)
    expect(player.origin + player.pathname).toBe("https://www.youtube.com/embed/abc123")
    expect(player.searchParams.get("playlist")).toBe("abc123")
    expect(player.searchParams.get("loop")).toBe("1")
    expect(player.searchParams.get("mute")).toBe("0")
  })

  it("builds the Vimeo address", () => {
    expect(
      externalEmbedUrl(
        { url: "https://vimeo.com/987654?share=copy", type: "vimeo" },
        { muted: true, loop: true, origin }
      )
    ).toBe("https://player.vimeo.com/video/987654?autoplay=1&api=1&muted=1&loop=1")
  })

  it("has no address for other links", () => {
    expect(
      externalEmbedUrl({ url: "x", type: "other" }, { muted: true, loop: false, origin })
    ).toBe("")
  })
})

describe("externalPlayerMessage", () => {
  it("speaks YouTube's command dialect", () => {
    expect(JSON.parse(externalPlayerMessage("youtube", { kind: "pause" }))).toEqual({
      event: "command",
      func: "pauseVideo",
      args: [],
    })
    expect(
      JSON.parse(externalPlayerMessage("youtube", { kind: "seek", seconds: 12 }))
    ).toEqual({ event: "command", func: "seekTo", args: [12, true] })
    expect(
      JSON.parse(externalPlayerMessage("youtube", { kind: "mute", muted: false })).func
    ).toBe("unMute")
  })

  it("speaks Vimeo's", () => {
    expect(JSON.parse(externalPlayerMessage("vimeo", { kind: "play" }))).toEqual({
      method: "play",
    })
    expect(
      JSON.parse(externalPlayerMessage("vimeo", { kind: "seek", seconds: 3 }))
    ).toEqual({ method: "setCurrentTime", value: 3 })
    expect(
      JSON.parse(externalPlayerMessage("vimeo", { kind: "mute", muted: true }))
    ).toEqual({ method: "setVolume", value: 0 })
  })
})

describe("isExternalVideoData", () => {
  it("accepts only YouTube and Vimeo links", () => {
    expect(isExternalVideoData({ url: "", type: "youtube" })).toBe(true)
    expect(isExternalVideoData({ url: "", type: "vimeo" })).toBe(true)
    expect(isExternalVideoData({ type: "video/mp4" })).toBe(false)
    expect(isExternalVideoData(undefined)).toBe(false)
  })
})

// Add Media and Pillar name a video and pick its picture the same way.
describe("fetchExternalVideoDetails", () => {
  it("takes YouTube's title for the video, with YouTube's thumbnail", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ title: "Way Maker (Live)" })))
    const details = await fetchExternalVideoDetails("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", fetcher)
    expect(details).toEqual({ title: "Way Maker (Live)", thumbnail: "https://img.youtube.com/vi/dQw4w9WgXcQ/maxresdefault.jpg" })
    expect(fetcher.mock.calls[0]![0]).toContain("youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ")
  })

  it("takes Vimeo's title and thumbnail", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ title: "Sunday intro", thumbnail_url: "https://i.vimeocdn.com/x.jpg" })))
    expect(await fetchExternalVideoDetails("https://vimeo.com/76979871", "vimeo", fetcher)).toEqual({ title: "Sunday intro", thumbnail: "https://i.vimeocdn.com/x.jpg" })
  })

  it("still names the video when the lookup fails, so it can be added offline", async () => {
    const fetcher = vi.fn(async () => { throw new TypeError("offline") })
    expect(await fetchExternalVideoDetails("https://youtu.be/dQw4w9WgXcQ", "youtube", fetcher)).toEqual({
      title: "YouTube Video (dQw4w9WgXcQ)",
      thumbnail: "https://img.youtube.com/vi/dQw4w9WgXcQ/maxresdefault.jpg",
    })
  })
})
