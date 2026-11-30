import { useAppStore } from "~/store/app"
import type {
  CameraSlideData,
  Countdown,
  ExtendedFileT,
  InterludeSlideData,
  Slide,
  Song,
  SongSetlistData,
  TimeSlideData,
} from "~/types/index"
import { slideLayoutTypes, slideTypes } from "~/utils/constants"
import { cameraSlideName } from "~/utils/camera"

const useSlideName = (slide: Slide) => {
  const appStore = useAppStore()

  // A name someone typed outlives edits to the slide's content and style.
  if (slide?.customName && slide.name?.trim()) return slide.name

  switch (slide?.type) {
    case slideTypes.media:
      return (slide?.data as ExtendedFileT)?.name
    case slideTypes.song:
      return (slide?.data as Song)?.title
    case slideTypes.songSetlist: {
      const setlist = slide?.data as SongSetlistData | undefined
      const setlistsInSchedule = appStore.activeSlides
        .filter(
          (activeSlide) =>
            activeSlide.type === slideTypes.songSetlist &&
            activeSlide.scheduleId === slide.scheduleId
        )
        ?.sort((a, b) => a.index - b.index)
      const setlistIndex = setlistsInSchedule?.findIndex(
        (activeSlide) => activeSlide.id === slide.id
      )
      const setlistNumber =
        setlistIndex >= 0 ? setlistIndex + 1 : setlistsInSchedule.length + 1
      const songCount = setlist?.songs?.length || 0
      return `Song Setlist ${setlistNumber} (${songCount} ${
        songCount === 1 ? "song" : "songs"
      })`
    }
    case slideTypes.text:
      if (slideLayoutTypes.heading_sub === slide.layout) {
        return slide.contents?.[0]?.trim()?.replaceAll('<br>', '\n')?.replaceAll('</h1>', '\n')?.replaceAll('</h2>', '\n')?.replaceAll('</h3>', '\n')?.replace(/<[^>]*>/g, '')?.split('\n')?.[0] || (slide?.name?.startsWith('Untitled ') ? slide?.name : `Untitled ${appStore.activeSlides.length}`)
      }
      return slide.contents?.[1]?.trim()?.replaceAll('<br>', '\n')?.replaceAll('</h1>', '\n')?.replaceAll('</h2>', '\n')?.replaceAll('</h3>', '\n')?.replace(/<[^>]*>/g, '')?.split('\n')?.[0] || (slide?.name?.startsWith('Untitled ') ? slide?.name : `Untitled ${appStore.activeSlides.length}`)
    case slideTypes.hymn:
      return `Hymn ${slide?.songId}`
    case slideTypes.countdown:
      return (slide?.data as Countdown)?.time?.replace('00:', '')
    case slideTypes.time:
      return (slide?.data as TimeSlideData)?.label || "Live Time"
    case slideTypes.interlude:
      return (slide?.data as InterludeSlideData)?.heading?.trim() || "Interlude"
    case slideTypes.camera:
      return cameraSlideName(slide?.data as CameraSlideData | undefined)
    default:
      return `${slide?.title}`
  }
  return ''
}

export default useSlideName
