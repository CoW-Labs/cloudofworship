import type { ScheduleTemplate, Song } from "~/types"
import { bibleBooks } from "~/utils/constants"

/**
 * Build the numeric "book:chapter:verse" label that `useScripture` expects from
 * a human-readable reference. Book names must match an entry in `bibleBooks`.
 *
 * @example bibleRef("John", 3, "16-17") // → "43:3:16-17"
 */
export const bibleRef = (
  book: string,
  chapter: number,
  verse: number | string
): string => {
  const bookIndex = bibleBooks.indexOf(book) + 1
  if (bookIndex === 0) {
    console.warn(`[scheduleTemplates] Unknown Bible book: "${book}"`)
  }
  return `${bookIndex}:${chapter}:${verse}`
}

// ── Public-domain songs used across templates ───────────────────────────────
// Verses are separated by a blank line in `lyrics` (how `useSong` divides them)
// and pre-split in `verses` (read directly by `createSongSlide`).
const doxologySong: Song = {
  id: "cow-tmpl-song-doxology",
  title: "Praise God, from Whom All Blessings Flow",
  artist: "Thomas Ken",
  lyrics:
    "Praise God, from whom all blessings flow;\nPraise Him, all creatures here below;\nPraise Him above, ye heavenly host;\nPraise Father, Son, and Holy Ghost. Amen.",
  verses: [
    "Praise God, from whom all blessings flow;\nPraise Him, all creatures here below;\nPraise Him above, ye heavenly host;\nPraise Father, Son, and Holy Ghost. Amen.",
  ],
}

const comeThouFountSong: Song = {
  id: "cow-tmpl-song-come-thou-fount",
  title: "Come Thou Fount of Every Blessing",
  artist: "Robert Robinson",
  lyrics:
    "Come, thou Fount of every blessing,\nTune my heart to sing thy grace;\nStreams of mercy, never ceasing,\nCall for songs of loudest praise.\n\nHere I raise mine Ebenezer;\nHither by thy help I'm come;\nAnd I hope, by thy good pleasure,\nSafely to arrive at home.\n\nO to grace how great a debtor\nDaily I'm constrained to be!\nLet thy goodness, like a fetter,\nBind my wandering heart to thee.",
  verses: [
    "Come, thou Fount of every blessing,\nTune my heart to sing thy grace;\nStreams of mercy, never ceasing,\nCall for songs of loudest praise.",
    "Here I raise mine Ebenezer;\nHither by thy help I'm come;\nAnd I hope, by thy good pleasure,\nSafely to arrive at home.",
    "O to grace how great a debtor\nDaily I'm constrained to be!\nLet thy goodness, like a fetter,\nBind my wandering heart to thee.",
  ],
}

const blessedAssuranceSong: Song = {
  id: "cow-tmpl-song-blessed-assurance",
  title: "Blessed Assurance",
  artist: "Fanny J. Crosby",
  lyrics:
    "Blessed assurance, Jesus is mine!\nO what a foretaste of glory divine!\nHeir of salvation, purchase of God,\nBorn of His Spirit, washed in His blood.\n\nThis is my story, this is my song,\nPraising my Savior all the day long;\nThis is my story, this is my song,\nPraising my Savior all the day long.",
  verses: [
    "Blessed assurance, Jesus is mine!\nO what a foretaste of glory divine!\nHeir of salvation, purchase of God,\nBorn of His Spirit, washed in His blood.",
    "This is my story, this is my song,\nPraising my Savior all the day long;\nThis is my story, this is my song,\nPraising my Savior all the day long.",
  ],
}

const unsplash = (id: string, w = 400) =>
  `https://images.unsplash.com/${id}?q=80&w=${w}`

/**
 * Schedule starter templates surfaced in ScheduleModal. Each is a themed order
 * of service: slide seeds resolved into real slides at apply-time, with
 * interludes for the quiet moments and a slide look (a starter slide template
 * key) for the verses, songs and notices.
 */
export const scheduleTemplates: ScheduleTemplate[] = [
  {
    key: "regular-sunday",
    label: "Regular Sunday",
    description:
      "A full order of service, from the doors opening to the benediction",
    mood: "Everyday",
    image: unsplash("photo-1470225620780-dba8ba36b745"),
    looks: { scripture: "glow-verse", song: "glow-verse" },
    slides: [
      {
        type: "interlude",
        heading: "Welcome home",
        subtitle: "We'll begin shortly",
        variant: "gathering",
      },
      { type: "countdown", time: "00:05:00", label: "Service starts in" },
      {
        type: "text",
        heading: "Welcome",
        subtitle: "We're glad you're here. Let's worship together.",
        look: "welcome",
      },
      { type: "bible", ref: bibleRef("Psalms", 100, "1-2") },
      { type: "song", song: comeThouFountSong },
      { type: "song-setlist", songs: [blessedAssuranceSong, comeThouFountSong] },
      {
        type: "text",
        heading: "Let us pray",
        subtitle: "Bow your heart before the Lord",
        look: "prayer",
      },
      {
        type: "text",
        heading: "Announcements",
        body: "Midweek service, Wednesday 6:00 PM\nNew members' class after service\nStay connected: follow us online",
        look: "announce",
      },
      {
        type: "interlude",
        heading: "Tithes & offering",
        subtitle: "Worship the Lord with your giving",
        variant: "selah",
      },
      { type: "bible", ref: bibleRef("2 Corinthians", 9, 7) },
      {
        type: "text",
        heading: "The Word",
        subtitle: "Open your heart to today's message",
        look: "point",
      },
      { type: "hymn", number: "410" }, // Doxology
      { type: "bible", ref: bibleRef("Numbers", 6, "24-26") },
      {
        type: "interlude",
        heading: "See you soon",
        subtitle: "Stay a while, say hello",
        variant: "fellowship",
      },
    ],
  },
  {
    key: "communion",
    label: "Communion Service",
    description: "A reflective order of service centered on the Lord's Supper",
    mood: "Reflective",
    image: unsplash("photo-1509440159596-0249088772ff"),
    looks: { scripture: "quiet-night", song: "quiet-night", text: "quiet-night" },
    slides: [
      {
        type: "interlude",
        heading: "The Table of the Lord",
        subtitle: "Come with a thankful heart",
        variant: "still-waters",
      },
      {
        type: "text",
        heading: "Communion Service",
        subtitle: "The Table of the Lord",
      },
      {
        type: "text",
        heading: "Preparation",
        body: "Come with a thankful heart.\nExamine yourself before the Lord.\nReceive His grace afresh.",
      },
      { type: "bible", ref: bibleRef("1 Corinthians", 11, "23-26") },
      { type: "hymn", number: "414" }, // When I Survey the Wondrous Cross
      {
        type: "text",
        heading: "The Bread",
        subtitle: "This is my body, given for you",
      },
      {
        type: "text",
        heading: "The Cup",
        subtitle: "This cup is the new covenant in my blood",
      },
      {
        type: "interlude",
        heading: "Selah",
        subtitle: "Be still and remember",
        variant: "selah",
      },
      { type: "hymn", number: "556" }, // Amazing Grace
      { type: "bible", ref: bibleRef("Numbers", 6, "24-26") },
    ],
  },
  {
    key: "christmas",
    label: "Christmas Schedule",
    description: "A joyful celebration of the birth of Christ",
    mood: "Seasonal",
    image: unsplash("photo-1512389142860-9c449e58a543"),
    looks: {
      scripture: "glow-verse",
      song: "christmas-lights",
      text: "christmas-lights",
    },
    slides: [
      {
        type: "interlude",
        heading: "Merry Christmas",
        subtitle: "Unto us a Child is born",
        variant: "christmas",
        theme: "christmas",
      },
      { type: "countdown", time: "00:10:00", label: "Celebration begins in" },
      { type: "bible", ref: bibleRef("Luke", 2, "8-14") },
      { type: "hymn", number: "120" }, // Hark! the Herald Angels Sing
      {
        type: "text",
        heading: "The Good News",
        subtitle: "For God so loved the world",
      },
      { type: "bible", ref: bibleRef("John", 3, "16-17") },
      { type: "hymn", number: "305" }, // Joy to the World
      { type: "bible", ref: bibleRef("Isaiah", 9, 6) },
      {
        type: "interlude",
        heading: "Merry Christmas",
        subtitle: "Go in joy and peace",
        variant: "christmas",
        theme: "christmas",
      },
    ],
  },
  {
    key: "easter",
    label: "Easter Sunday",
    description: "He is risen. A bright, hopeful service built around the empty tomb",
    mood: "Seasonal",
    image: unsplash("photo-1457301353672-324d6d14f471"),
    looks: { scripture: "sunrise", song: "sunrise", text: "sunrise" },
    slides: [
      {
        type: "interlude",
        heading: "He is risen",
        subtitle: "We'll begin shortly",
        variant: "open-heavens",
        theme: "sunrise",
      },
      { type: "countdown", time: "00:05:00", label: "Service starts in" },
      {
        type: "text",
        heading: "He is risen!",
        subtitle: "He is risen indeed!",
        look: "risen",
      },
      { type: "bible", ref: bibleRef("Matthew", 28, "5-6") },
      { type: "hymn", number: "993" }, // Christ the Lord Is Risen Today
      { type: "song", song: blessedAssuranceSong },
      { type: "bible", ref: bibleRef("1 Corinthians", 15, "55-57") },
      {
        type: "text",
        heading: "The Word",
        subtitle: "The tomb is empty",
        look: "point",
      },
      {
        type: "interlude",
        heading: "Happy Easter",
        subtitle: "Christ is alive",
        variant: "jubilee",
        theme: "sunrise",
      },
    ],
  },
  {
    key: "youth-night",
    label: "Youth Night",
    description: "Loud, bright and short. Songs, a talk and a prayer",
    mood: "Lively",
    image: unsplash("photo-1529156069898-49953e39b3ac"),
    looks: { scripture: "celebration", song: "celebration", text: "celebration" },
    slides: [
      {
        type: "interlude",
        heading: "Youth night",
        subtitle: "Grab a seat, we're starting soon",
        variant: "rolling-stone",
        theme: "deep-water",
      },
      { type: "countdown", time: "00:05:00", label: "Starting in" },
      { type: "song-setlist", songs: [blessedAssuranceSong, comeThouFountSong] },
      {
        type: "text",
        heading: "This week",
        body: "Game night, Friday 7:00 PM\nBring a friend\nSnacks on us",
        look: "announce",
      },
      {
        type: "text",
        heading: "Tonight's word",
        subtitle: "Let's open it together",
        look: "point",
      },
      { type: "bible", ref: bibleRef("1 Timothy", 4, 12) },
      {
        type: "text",
        heading: "Let us pray",
        subtitle: "Say it to Him, in your own words",
        look: "prayer",
      },
      {
        type: "interlude",
        heading: "See you next week",
        subtitle: "Bring somebody",
        variant: "fellowship",
        theme: "deep-water",
      },
    ],
  },
  {
    key: "baptism",
    label: "Baptism Service",
    description: "Celebrate new life, with room for each person's name",
    mood: "Celebration",
    image: unsplash("photo-1507692049790-de58290a4334"),
    looks: { scripture: "warm-paper", song: "warm-paper" },
    slides: [
      {
        type: "interlude",
        heading: "Baptism Sunday",
        subtitle: "A new life begins today",
        variant: "still-waters",
        theme: "deep-water",
      },
      { type: "bible", ref: bibleRef("Romans", 6, "3-4") },
      { type: "hymn", number: "556" }, // Amazing Grace
      {
        type: "text",
        heading: "Baptized today",
        subtitle: "Add their name here",
        look: "name-bar",
      },
      { type: "bible", ref: bibleRef("Matthew", 28, "19-20") },
      {
        type: "interlude",
        heading: "Welcome to the family",
        subtitle: "Rejoice with them",
        variant: "jubilee",
      },
    ],
  },
  {
    key: "watch-night",
    label: "Watch Night",
    description: "See the old year out in prayer and welcome the new in thanksgiving",
    mood: "Seasonal",
    image: unsplash("photo-1467810563316-b5476525c0f9"),
    looks: { scripture: "quiet-night", song: "quiet-night", text: "quiet-night" },
    slides: [
      {
        type: "interlude",
        heading: "Watch Night",
        subtitle: "Giving thanks for the year",
        variant: "still-waters",
      },
      { type: "bible", ref: bibleRef("Lamentations", 3, "22-23") },
      { type: "song", song: comeThouFountSong },
      {
        type: "text",
        heading: "Let us pray",
        subtitle: "Thank Him for the year behind us",
        look: "prayer",
      },
      { type: "countdown", time: "00:05:00", label: "A new year in" },
      { type: "bible", ref: bibleRef("Isaiah", 43, 19) },
      {
        type: "interlude",
        heading: "Happy New Year",
        subtitle: "His mercies are new every morning",
        variant: "jubilee",
      },
    ],
  },
]

/**
 * The first schedule a guest sees (see useGuestMode): short enough to read at
 * a glance, with one of each kind of slide that works without an account.
 */
const guestStarterVerseRef = bibleRef("John", 3, 16)

export const guestStarterTemplate: ScheduleTemplate = {
  key: "guest-starter",
  label: "Sunday Service",
  description: "An interlude, a welcome, a verse, a countdown and your camera",
  mood: "Everyday",
  image: "",
  showcase: true,
  slides: [
    {
      type: "interlude",
      heading: "Welcome home",
      subtitle: "We'll begin shortly",
      variant: "gathering",
    },
    {
      type: "text",
      heading: "Welcome",
      subtitle: "We're glad you're here. Let's worship together.",
      look: "welcome",
    },
    {
      type: "bible",
      ref: guestStarterVerseRef,
      look: "glow-verse",
      scripture: {
        label: "John 3:16",
        labelShortFormat: guestStarterVerseRef,
        version: "KJV",
        content: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.",
      },
    },
    { type: "countdown", time: "00:05:00", label: "Service starts in" },
    {
      type: "camera-pair",
      layout: "caption",
      with: { type: "text", heading: "Pastor's name", subtitle: "Today's message", look: "name-bar" },
    },
  ],
}
