import { useAppStore } from "~/store/app"
import { timeSlideLabelHtml } from "~/utils/slideContentHtml"
import { numberedScripture } from "~/utils/verseNumbers"
import type {
  Countdown,
  Hymn,
  InterludeSlideData,
  Scripture,
  Slide,
  Song,
  TimeSlideData,
} from "~/types/index"

/**
 *
 * @param slide
 * @param data
 * @param nextVerse
 * @returns an array of Strings representing content/text box for each slide
 */
const useSlideContent = (
  slide: Slide,
  data: Scripture | Hymn | Song | Countdown | TimeSlideData | InterludeSlideData,
  nextVerse: string = ""
) => {
  const appStore = useAppStore()

  // Remove unwanted sequences from string
  nextVerse = nextVerse?.replaceAll("[Refrain]", "")

  switch (slide?.type) {
    case slideTypes.bible:
      data = data as Scripture
      if (appStore.currentState.settings.footnotes) {
        return [
          `<p class="scripture-content">${numberedScripture(data)}</>`,
          `<p class="scripture-label"><b>${data?.label}</b> • ${
            data?.version
          }</p>
        <p class="copyright-content">${
          appStore.currentState.settings.bibleVersions?.find(
            (version) => version.id === (data as Scripture)?.version
          )?.copyrightContent
        }</p>`,
        ]
      }
      return [
        `<p class="scripture-content">${numberedScripture(data)}</>`,
        `<p class="scripture-label"><b>${data?.label}</b> • ${data?.version}</p>`,
      ]
    case slideTypes.hymn:
      data = data as Hymn
      if (appStore.currentState.settings.footnotes) {
        return [
          appStore.currentState.settings.songAndHymnLabelsVisibility
            ? `<p class="song-content">${nextVerse?.replaceAll("\n", "<br>")}</>`
            : "",
          appStore.currentState.settings.songAndHymnLabelsVisibility
            ? `<p class="song-label"><b>${
                data?.title
              }</b> • HYMN</p><p class="copyright-content">${data?.source
                ?.replace("undefined -", "")
                ?.trim() ?? ""}</p>`
            : `<p class="song-content">${nextVerse?.replaceAll("\n", "<br>")}</>`,
        ]
      }
      return [
        appStore.currentState.settings.songAndHymnLabelsVisibility
          ? `<p class="song-content">${nextVerse?.replaceAll("\n", "<br>")}</>`
          : "",
        appStore.currentState.settings.songAndHymnLabelsVisibility
          ? `<p class="song-label"><b>${data?.title}</b> • HYMN</p>`
          : `<p class="song-content">${nextVerse?.replaceAll("\n", "<br>")}</>`,
      ]
    case slideTypes.song:
    case slideTypes.songSetlist:
      data = data as Song
      return [
        appStore.currentState.settings.songAndHymnLabelsVisibility
          ? `<p class="song-content">${nextVerse?.replaceAll(
              "\n",
              '<br class="mt-3">'
            )}</>`
          : "",
        appStore.currentState.settings.songAndHymnLabelsVisibility
          ? `<p class="song-label"><b>${data?.title}</b> • ${data?.artist}</p>`
          : `<p class="song-content">${nextVerse?.replaceAll(
              "\n",
              '<br class="mt-3">'
            )}</>`,
      ]
    case slideTypes.countdown:
      data = data as Countdown
      return [
        "",
        `<p class="countdown-label" style="line-height: 0;">${data?.content}</p>`,
        `<p class="countdown-content opacity-75 leading-[1]">${String(data?.timeLeft ?? '').replace(
          "00:",
          ""
        )}</>`,
      ]
    case slideTypes.time:
      data = data as TimeSlideData
      return ["", timeSlideLabelHtml(data?.label)]
    // The slide draws itself from `data`. These plain-text contents are what
    // search, the stage display and anything else reading `contents` sees.
    case slideTypes.interlude: {
      data = data as InterludeSlideData
      const escape = (s = "") =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      return [
        `<h1>${escape(data?.heading)}</h1>`,
        data?.subtitle ? `<p>${escape(data.subtitle)}</p>` : "",
      ]
    }
    // A camera slide is the feed alone; there is no text layer.
    case slideTypes.camera:
      return ["", ""]
  }

  return ["", ""]
}

export default useSlideContent
