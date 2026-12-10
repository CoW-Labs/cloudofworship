import type { Component } from "vue"
import BibleIcon from "~/components/svgs/BibleIcon.vue"
import SongsIcon from "~/components/svgs/SongsIcon.vue"
import SongSetlistIcon from "~/components/svgs/SongSetlistIcon.vue"
import HymnIcon from "~/components/svgs/HymnIcon.vue"
import TextSlideIcon from "~/components/svgs/TextSlideIcon.vue"
import MediaIcon from "~/components/svgs/MediaIcon.vue"
import CountdownIcon from "~/components/svgs/CountdownIcon.vue"
import PptIcon from "~/components/svgs/PptIcon.vue"
import TimeIcon from "~/components/svgs/TimeIcon.vue"
import InterludeIcon from "~/components/svgs/InterludeIcon.vue"
import CameraIcon from "~/components/svgs/CameraIcon.vue"

/** The line icon for a slide type, shared by the slide chip and Pillar's preview cards. */
export const getIconBySlideType = (slideType?: string): Component | null => {
  switch (slideType) {
    case slideTypes.song:
      return SongsIcon
    case slideTypes.songSetlist:
      return SongSetlistIcon
    case slideTypes.hymn:
      return HymnIcon
    case slideTypes.bible:
      return BibleIcon
    case slideTypes.text:
      return TextSlideIcon
    case slideTypes.media:
      return MediaIcon
    case slideTypes.countdown:
      return CountdownIcon
    case slideTypes.time:
      return TimeIcon
    case slideTypes.interlude:
      return InterludeIcon
    case slideTypes.camera:
      return CameraIcon
    case slideTypes.presentation:
      return PptIcon
  }
  return null
}
