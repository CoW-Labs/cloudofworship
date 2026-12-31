import type { BibleVersion, QuickAction, TransitionType } from "~/types"

export const slideTypes = {
  song: 'song',
  songSetlist: 'song-setlist',
  hymn: 'hymn',
  bible: 'bible',
  text: 'text',
  media: 'media',
  countdown: 'countdown',
  time: 'time',
  presentation: 'presentation',
  interlude: 'interlude',
  camera: 'camera',
  // sermon: 'sermon',
  // carousel: 'carousel',
}

export const libraryTypes = {
  song: 'song',
  slide: 'slide',
}

export const appWideActions = {
  liveTransfer: 'live-transfer',
  // Pillar hands the schedule editor song slides to insert and save after
  // Apply (payload: PillarAddSlidesRequest, see usePillar).
  pillarAddSlides: 'pillar-add-slides',
  // Opens the Pillar panel (payload: where it was opened from, e.g. "mobile-bar").
  openPillar: 'open-pillar',
  newBible: 'new-bible',
  updateOrCreateBible: 'update-or-create-bible',
  newHymn: 'new-hymn',
  // Opens the hymn panel with a search already typed in (the payload).
  newHymnSearch: 'new-hymn-search',
  // The hymn library in IndexedDB was replaced; anything holding a copy re-reads it.
  hymnsUpdated: 'hymns-updated',
  newSong: 'new-song',
  newSongSearch: 'new-song-search',
  newSongSetlist: 'new-song-setlist',
  newSlide: 'new-slide',
  newMedia: 'new-media',
  // A slide's background file reached the cloud (payload: { slideId, key }), so
  // the editor saves the slide again with the cloud address.
  backgroundUploadUpdated: 'background-upload-updated',
  newYouTubeVideo: 'new-youtube-video',
  newVimeoVideo: 'new-vimeo-video',
  newLibrary: 'new-library',
  newTemplates: 'new-templates',
  // Use a template as a new slide, or as the look of a verse or song.
  newTemplateSlide: 'new-template-slide',
  applyTemplateLook: 'apply-template-look',
  newAlert: 'new-alert',
  newOverlay: 'new-overlay',
  addSong: 'add-song',
  songUpdated: 'song-updated',
  addSongSlideToSetlist: 'add-song-slide-to-setlist',
  // Slide pairs: two slides on the live screen at once. `slidePair` is the
  // tier key (see useSubscription) and the "Create Slide Pair" quick action;
  // the rest are emitter events.
  slidePair: 'slide-pair',
  pairSlides: 'pair-slides',
  unpairSlides: 'unpair-slides',
  setPairActiveMember: 'set-pair-active-member',
  // A camera's ⋯ menu: pick a slide to pair with it, or change its partner.
  startSlidePair: 'start-slide-pair',
  removeAlert: 'remove-alert',
  newCountdown: 'new-countdown',
  newTimeSlide: 'new-time-slide',
  newInterlude: 'new-interlude',
  newCamera: 'new-camera',
  showSlideOverlay: 'show-slide-overlay',
  removeSlideOverlay: 'remove-slide-overlay',
  newSearchBible: 'new-search-bible',
  newTranscribe: 'new-transcribe',
  goLive: 'go-live',
  closeLiveWindow: 'close-live-window',
  openStageDisplay: 'open-stage-display',
  startStageTimer: 'start-stage-timer',
  stopStageTimer: 'stop-stage-timer',
  restartStageTimer: 'restart-stage-timer',
  newStageCountdown: 'new-stage-countdown',
  clearStageCountdown: 'clear-stage-countdown',
  openSettings: 'open-settings',
  // A footnote or title setting was switched in this window (no payload)
  footnoteSettingsChanged: 'footnote-settings-changed',
  newActiveSlide: 'new-active-slide',
  deleteSlide: 'delete-slide',
  showChangelog: 'show-changelog',
  // Guest mode: ask a guest to sign up (payload: GuestSignupRequest, see GuestSignupModal).
  showGuestSignup: 'show-guest-signup',
  liveWindowOpened: 'live-window-opened',
  installUpdate: 'install-update',
  dismissUpdate: 'dismiss-update',
  revealUpdate: 'reveal-update',
  refreshSlides: 'refresh-slides',
  startCountdown: 'start-countdown',
  restartCountdown: 'restart-countdown',
  stopCountdown: 'stop-countdown',
  mediaSeek: 'media-seek',
  appLoading: 'app-loading',
  gotoVerse: 'goto-verse',
  gotoVerseNumber: 'goto-verse-number',
  changeBibleVersion: 'change-bible-version',
  nextVerse: 'next-verse',
  previousVerse: 'previous-verse',
  deleteScheduleSlides: 'delete-schedule-slides',
  selectedSchedule: 'selected-schedule',
  openScheduleModal: 'open-schedule-modal',
  newSchedulesList: 'new-schedules-list',
  toggleDarkMode: 'toggle-dark-mode',
  joinCommunity: 'join-community',
  openInviteModal: 'open-invite-modal',
  // Opens the Cloud modal (payload: a CloudSection to start at, or nothing).
  openCloud: 'open-cloud',
  liveActiveSlidesTransfer: 'live-active-slides-transfer',
  liveSettingsTransfer: 'live-settings-transfer',
  openQuickActionPanel: 'open-quick-action-panel',
  quickActionsFocus: 'quick-actions-focus',
  uploadOfflineSlides: 'upload-offline-slides',
  batchUpdateSlides: 'batch-update-slides',
  openShortcutsModal: 'open-shortcuts',
  newPresentation: 'new-presentation',
  newPresentationFromPdf: 'new-presentation-from-pdf',
  importEasyWorshipData: 'import-easyworship-data',
  promoteActiveSlide: 'promote-active-slide-live',
  selectSlides: 'select-slides',
  selectAllSlides: 'select-all-slides',
  cancelSelectSlides: 'cancel-select-slides',
  showUpgradeModal: 'show-upgrade-modal',
  upgradeModalClosed: 'upgrade-modal-closed',
  signOut: 'sign-out',
}

/**
 * Quick actions a promo button may open. Each opens a panel and takes no
 * payload from the server. The API keeps the same list in
 * src/modules/promo/controller.js (`quickActions`); change both together. An
 * id the app does not list here is ignored, so the button does nothing.
 */

export const quickActionsArr: QuickAction[] = [
  {
    icon: "i-bx-bible",
    name: "Display Bible",
    desc: "Select and open scriptures",
    action: appWideActions.newBible,
    // meta: bibleBooks.toString(),
    meta: "",
    bibleBookIndex: "1",
    type: slideTypes.bible,
    tier: "free",
  },
  {
    icon: "i-bx-search",
    name: "Search Whole Bible",
    desc: "Full text search of the scriptures",
    action: appWideActions.newSearchBible,
    meta: "",
    unreleased: false,
    type: slideTypes.bible,
    tier: "free",
  },
  {
    icon: "i-bx-church",
    name: "Display Hymns",
    desc: "Find verses and chorus to all hymns",
    action: appWideActions.newHymn,
    meta: "",
    type: slideTypes.hymn,
    tier: "free",
  },
  {
    icon: "i-material-symbols-speech-to-text",
    name: "Transcribe Sermon",
    desc: "Transcribe sermon and auto-suggest Bible slides",
    action: appWideActions.newTranscribe,
    meta: "transcribe sermon speech text bible audio microphone speech to text, audio to text transcripts",
    tier: 'teams',
    // unreleased: true,
    featureFlag: 'transcripts-feature',
  },
  {
    icon: "i-lucide-music-2",
    name: "Add Song",
    desc: "Save songs to your personal library",
    action: appWideActions.addSong,
    meta: "",
    tier: "free",
    // unreleased: true,
    // type: slideTypes.text
  },
  {
    icon: "i-bx-library",
    name: "My Library",
    desc: "Save your favorite songs, slides",
    action: appWideActions.newLibrary,
    meta: "save files images pictures videos songs documents personal media",
    type: slideTypes.media,
    tier: "free",
    // type: slideTypes.text
  },
  {
    icon: "i-bx-music",
    name: "Search Song Lyrics",
    desc: "Find lyrics to any song, native too",
    action: appWideActions.newSongSearch,
    meta: "",
    type: slideTypes.song,
    tier: "teams",
  },
  {
    icon: "i-lucide-list-music",
    name: "Song Setlist",
    desc: "Group multiple songs in one styled slide",
    action: appWideActions.newSongSetlist,
    meta: "song setlist worship lyrics",
    type: slideTypes.songSetlist,
    tier: "free",
  },
  {
    icon: "i-bx-text",
    name: "Create Text Slide",
    desc: "Create slides with notes and more",
    action: appWideActions.newSlide,
    meta: "",
    type: slideTypes.text,
    tier: "free",
  },
  {
    icon: "i-bx-image",
    name: "Add Media",
    desc: "Display image, video or audio media",
    action: appWideActions.newMedia,
    meta: "upload file photo picture audio music mp3 mp4",
    type: slideTypes.media,
    tier: "free",
    // type: slideTypes.text
  },
  {
    icon: "i-ph-palette-light",
    name: "Slide Templates",
    desc: "Start from a designed slide, or give a verse a new look",
    action: appWideActions.newTemplates,
    meta: "template preset saved design layout look style poster lower third sermon point starting soon announcement",
    tier: "teams",
    // Staff only for now; the flag is targeted in PostHog.
    featureFlag: 'view-slide-templates',
    newSince: "2026-12-05",
    intro: {
      title: "Slide templates",
      animation: "templates",
      description: "Start from a designed slide, or give a verse a new look.",
      points: [
        { title: "Start from a design", body: "Pick one and type your own words." },
        { title: "Restyle a verse or song", body: "Open its menu and choose Apply a Template." },
      ],
    },
  },
  {
    icon: "i-bx-trash",
    name: "Remove Alert",
    desc: "Remove current alert",
    action: appWideActions.removeAlert,
    searchableOnly: true,
    meta: "trash alert remove banner",
    tier: "teams",
    // unreleased: true,
    // type: slideTypes.text
  },
  {
    icon: "i-bx-time",
    name: "Add Countdown Timer",
    desc: "Count down to the start of your service",
    action: appWideActions.newCountdown,
    meta: "",
    type: slideTypes.countdown,
    tier: "free",
    // unreleased: true,
  },
  {
    icon: "i-ph-coffee",
    name: "Add Interlude",
    desc: "An animated break screen with a heading and sub text",
    action: appWideActions.newInterlude,
    meta: "interlude intermission break pause animated background welcome coffee fellowship selah we'll be right back",
    type: slideTypes.interlude,
    tier: "teams",
    newSince: "2026-09-29",
    intro: {
      title: "Interludes",
      animation: "interlude",
      description:
        "An animated break screen for a welcome, offering or pause.",
      points: [
        {
          title: "Pick a style",
          body: "Choose one of the animated designs.",
        },
        {
          title: "Add your words",
          body: "Type a heading and sub text, then go live.",
        },
      ],
    },
  },
  {
    icon: "i-bx-video",
    name: "Add Video Input (Camera)",
    desc: "Show a webcam, capture card or any video input full screen",
    action: appWideActions.newCamera,
    meta: "camera webcam imag capture card live video feed input source obs vmix preacher",
    type: slideTypes.camera,
    featureFlag: 'camera-slide',
    intro: {
      title: "Video input slides",
      animation: "camera",
      description:
        "Show a webcam, capture card or any video input on the screen.",
      points: [
        {
          title: "Choose your video input",
          body: "Any camera or video input connected to this computer works.",
        },
        {
          title: "Plays on the live screen",
          body: "Your schedule shows a \"Camera is live\" card.",
        },
      ],
    },
  },
  {
    icon: "i-ph-picture-in-picture",
    name: "Create Slide Pair",
    desc: "Show a camera and another slide on screen together",
    action: appWideActions.slidePair,
    meta: "pair slide pair split screen side by side picture in picture pip lower third caption two slides both camera preacher scripture lyrics overlay combine layout dual multi view",
    type: slideTypes.camera,
    featureFlag: 'camera-slide',
    tier: "teams",
    newSince: "2026-10-31",
    intro: {
      title: "Slide pairs",
      animation: "slide-pair",
      description:
        "Show a camera and another slide on screen together.",
      points: [
        {
          title: "Start with a camera",
          body: "Pair it with a verse, lyrics or another camera.",
        },
        {
          title: "Pick a layout",
          body: "Side by side, picture in picture, caption or lower third.",
        },
      ],
    },
  },
  {
    icon: "i-ph-stack",
    name: "Add Overlay",
    desc: "A name, clock, logo or line of text over the live slide",
    action: appWideActions.newOverlay,
    meta: "overlay lower third name caption clock time countdown logo text banner corner",
    tier: "teams",
    featureFlag: "overlays-v2",
    newSince: "2026-12-18",
    intro: {
      title: "Overlays",
      animation: "overlays",
      description: "Put a name, clock or logo over any live slide.",
      points: [
        { title: "Up to 4 at once", body: "They stay put while slides change." },
        { title: "Pick where it shows", body: "Projector, slides-only display or NDI." },
      ],
    },
  },
  {
    icon: "i-bx-bell",
    name: "Add Banners/Alert",
    desc: "Notify your audience without disruption",
    action: appWideActions.newAlert,
    meta: "",
    tier: "teams",
    // unreleased: true,
    // type: slideTypes.text
  },
  {
    icon: "i-bx-clock",
    name: "Add Time Slide",
    desc: "Display the current time on a slide",
    action: appWideActions.newTimeSlide,
    meta: "time clock live clock current time",
    type: slideTypes.time,
    tier: "teams",
  },
  {
    icon: "i-mdi-youtube",
    name: "Add YouTube Video",
    desc: "Embed YouTube videos in your schedule",
    action: appWideActions.newYouTubeVideo,
    meta: "youtube external video embed",
    type: slideTypes.media,
    tier: "teams",
  },
  {
    icon: "i-mdi-vimeo",
    name: "Add Vimeo Video",
    desc: "Embed Vimeo videos in your schedule",
    action: appWideActions.newVimeoVideo,
    meta: "vimeo external video embed",
    type: slideTypes.media,
    tier: "teams",
  },
  {
    icon: "i-bx-cog",
    name: "Open App Settings",
    desc: "Customize account, profile, slide, bible settings",
    action: appWideActions.openSettings,
    meta: "app payment bible slide profile settings",
    tier: "free",
    // unreleased: true,
    // type: slideTypes.text
  },
  {
    icon: "i-ph-cloud",
    name: "Open Cloud",
    desc: "Your church's uploads, sermons, storage and team",
    action: appWideActions.openCloud,
    meta: "cloud files uploads sermons storage team space",
    tier: "free",
  },
  {
    icon: "i-ph-images",
    name: "Manage Cloud Uploads",
    desc: "See or delete pictures, videos and presentations you've added",
    action: appWideActions.openCloud,
    actionArg: "uploads",
    meta: "cloud uploads files pictures images videos presentations media delete remove clear free up space",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-microphone-stage",
    name: "Read Past Sermons",
    desc: "Go back over what was preached, verses and all",
    action: appWideActions.openCloud,
    actionArg: "sermons",
    meta: "cloud sermons past transcripts transcription preacher message title verses history",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-chart-pie-slice",
    name: "Check Cloud Storage",
    desc: "See how much space your church has left",
    action: appWideActions.openCloud,
    actionArg: "storage",
    meta: "cloud storage space used left full limit gb more room",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-bx-calendar-plus",
    name: "Create New Schedule",
    desc: "Start a whole new service project",
    action: appWideActions.openScheduleModal,
    meta: "new schedule service fresh start",
    tier: "free",
    // unreleased: true,
    // type: slideTypes.text
  },
  {
    icon: "i-bx-calendar",
    name: "Recent schedule",
    desc: "Browse and switch between all your schedules",
    action: appWideActions.newSchedulesList,
    meta: "recent schedules list all switch service",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-bx-moon",
    name: "Toggle Dark Mode",
    desc: "Switch between light and dark theme",
    action: appWideActions.toggleDarkMode,
    meta: "toggle dark light mode app settings theme",
    searchableOnly: true,
    tier: "free",
    // unreleased: true,
    // type: slideTypes.text
  },
  {
    icon: "i-bx-user-plus",
    name: "Invite to Workspace",
    desc: "Invite teammates to your workspace",
    action: appWideActions.openInviteModal,
    meta: "teammates share link invite workspace cloud team members people",
    searchableOnly: true,
    tier: "teams",
    // unreleased: true,
    // type: slideTypes.text
  },
  {
    icon: "i-bxs-keyboard",
    name: "Shortcuts & Hotkeys",
    desc: "Open shortcuts and hotkeys modal",
    action: appWideActions.openShortcutsModal,
    meta: "shortcut Cmd Ctrl hotkey keyboard mouse",
    searchableOnly: true,
    tier: "free",
    // unreleased: true,
    // type: slideTypes.text
  },
  // {
  //   icon: "i-ph-file-ppt",
  //   name: "Import Slides from PowerPoint",
  //   desc: "Import slides from a PowerPoint file",
  //   action: appWideActions.newPresentation,
  //   meta: "power point pptx ppt Google slides presentation canva import",
  // },
  {
    icon: "i-ph-file-pdf",
    name: "Import Slides from PDF",
    desc: "Import slides from a PDF file",
    action: appWideActions.newPresentationFromPdf,
    meta: "pdf import slides presentation",
  },
  {
    icon: "i-ph-file-zip",
    name: "Import from EasyWorship",
    desc: "Add songs from an EasyWorship backup to your library",
    action: appWideActions.importEasyWorshipData,
    meta: "easyworship import songs backup zip library paradox",
  },
  // --- Live Control ---
  {
    icon: "i-ph-presentation-chart",
    name: "Go Live",
    desc: "Open the live presentation window",
    action: appWideActions.goLive,
    meta: "present display screen output start live window projector",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-monitor-play",
    name: "Open Stage Display",
    desc: "Open the confidence monitor for musicians and speakers",
    action: appWideActions.openStageDisplay,
    meta: "stage display confidence monitor musician speaker lyrics next verse timer foldback",
    searchableOnly: true,
    tier: "teams",
  },
  {
    icon: "i-ph-timer",
    name: "Stage Display Countdown",
    desc: "Count a break or segment down on the stage display only",
    action: appWideActions.newStageCountdown,
    meta: "stage countdown break segment backstage confidence monitor musician speaker timer minutes",
    searchableOnly: true,
    tier: "teams",
  },
  {
    icon: "i-ph-x-circle",
    name: "Clear Stage Countdown",
    desc: "Take the countdown off the stage display",
    action: appWideActions.clearStageCountdown,
    meta: "clear remove stop end stage countdown confidence monitor back to timer",
    searchableOnly: true,
    tier: "teams",
  },
  {
    icon: "i-ph-play-circle",
    name: "Start Stage Clock",
    desc: "Start or resume the active stage timer or countdown",
    action: appWideActions.startStageTimer,
    meta: "stage timer start resume run stopwatch count up service sermon confidence monitor",
    searchableOnly: true,
    tier: "teams",
  },
  {
    icon: "i-ph-pause-circle",
    name: "Pause Stage Clock",
    desc: "Pause the active stage timer or countdown",
    action: appWideActions.stopStageTimer,
    meta: "stage timer stop pause hold stopwatch service sermon confidence monitor",
    searchableOnly: true,
    tier: "teams",
  },
  {
    icon: "i-ph-arrow-counter-clockwise",
    name: "Restart Stage Clock",
    desc: "Restart the active stage timer or countdown",
    action: appWideActions.restartStageTimer,
    meta: "stage timer restart reset zero again stopwatch service sermon confidence monitor",
    searchableOnly: true,
    tier: "teams",
  },
  {
    icon: "i-ph-presentation-chart-slash",
    name: "Close Live Window",
    desc: "Close the active presentation window",
    action: appWideActions.closeLiveWindow,
    meta: "close stop end hide screen output live window",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-arrow-circle-up",
    name: "Promote Slide to Live",
    desc: "Push the currently selected slide to the live output",
    action: appWideActions.promoteActiveSlide,
    meta: "push take live active slide present now promote",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-bx-checkbox-multiple",
    name: "Select Slides",
    desc: "Enter bulk selection mode to manage multiple slides",
    action: appWideActions.selectSlides,
    meta: "bulk select multiple delete reorder slides",
    searchableOnly: true,
    tier: "free",
  },
  // --- Sync / Data ---
  {
    icon: "i-ph-arrows-clockwise",
    name: "Refresh Slides",
    desc: "Re-fetch slides from the server",
    action: appWideActions.refreshSlides,
    meta: "reload sync refresh update slides server",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-cloud-arrow-up",
    name: "Upload Offline Slides",
    desc: "Sync locally saved slides to the cloud",
    action: appWideActions.uploadOfflineSlides,
    meta: "sync upload cloud offline backup save",
    searchableOnly: true,
    tier: "free",
  },
  // --- Changelog / Community ---
  {
    icon: "i-ph-newspaper",
    name: "What's New",
    desc: "See the latest key features",
    action: appWideActions.showChangelog,
    meta: "changelog release updates version new features",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-users-three",
    name: "Join Community",
    desc: "Connect with other Cloud of Worship users on WhatsApp",
    action: appWideActions.joinCommunity,
    meta: "community whatsapp discord group forum connect",
    searchableOnly: true,
    tier: "free",
  },
  // --- Upgrade / Account ---
  {
    icon: "i-ph-rocket-launch",
    name: "Upgrade Plan",
    desc: "Upgrade to Teams for unlimited members and premium features",
    action: appWideActions.showUpgradeModal,
    meta: "upgrade plan billing teams premium subscription pro",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-bx-log-out",
    name: "Sign Out",
    desc: "Sign out of your account",
    action: appWideActions.signOut,
    meta: "sign out log out account exit logout",
    searchableOnly: true,
    tier: "free",
  },
  // --- Settings Deep-Links ---
  {
    icon: "i-ph-user-circle",
    name: "Profile Settings",
    desc: "Edit your account name, photo, and church details",
    action: appWideActions.openSettings,
    actionArg: "Account/Profile Settings",
    meta: "account profile name photo user avatar church",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-monitor",
    name: "Display Settings",
    desc: "Configure your presentation output display",
    action: appWideActions.openSettings,
    actionArg: "Display Settings",
    meta: "display screen output monitor resolution projector",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-book-open",
    name: "Bible Slide Settings",
    desc: "Change your preferred Bible version and slide theme",
    action: appWideActions.openSettings,
    actionArg: "Bible Slide Settings",
    meta: "bible kjv niv nlt amp version download translation language theme layout reference label",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-camera",
    name: "Audio/Video Settings",
    desc: "Set up camera and microphone for transcription",
    action: appWideActions.openSettings,
    actionArg: "Audio/Video Settings",
    meta: "camera microphone audio video input device transcription",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-layout",
    name: "Slide Settings",
    desc: "Adjust default font, text size, and slide layout",
    action: appWideActions.openSettings,
    actionArg: "Slide Settings",
    meta: "slide font size layout default text settings",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-image",
    name: "Slide Background Settings",
    desc: "Set your default slide background style",
    action: appWideActions.openSettings,
    actionArg: "Slide Background Settings",
    meta: "background wallpaper image color gradient slide",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-hard-drive",
    name: "Storage Settings",
    desc: "Manage locally downloaded Bibles and files",
    action: appWideActions.openSettings,
    actionArg: "Storage Settings",
    meta: "storage disk cache local downloaded bibles files",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-credit-card",
    name: "Subscription Settings",
    desc: "View or manage your plan and billing",
    action: appWideActions.openSettings,
    actionArg: "Subscription Settings",
    meta: "subscription billing plan upgrade teams free payment",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-square-half",
    name: "Overlay Settings",
    desc: "Configure overlay position, size, and decorative theme",
    action: appWideActions.openSettings,
    actionArg: "Other Settings",
    meta: "overlay theme decorative position size text countdown time layout",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-pause-circle",
    name: "Blank Settings",
    desc: "Set the background shown on live output when no slide is live (blank by default)",
    action: appWideActions.openSettings,
    actionArg: "Blank Settings",
    meta: "blank intermission idle screen background video image",
    searchableOnly: true,
    tier: "free",
  },
  {
    icon: "i-ph-dots-three-circle",
    name: "Other Settings",
    desc: "Configure alert limits and transcription behavior",
    action: appWideActions.openSettings,
    actionArg: "Other Settings",
    meta: "alert limit transcription auto actions voice bible version other",
    searchableOnly: true,
    tier: "free",
  },
  // {
  //   icon: "i-bx-carousel",
  //   name: "Add Slideshow/Carousel",
  //   desc: "Find scriptures with familiar words",
  //   action: "new-carousel",
  //   meta: "",
  //   unreleased: true,
  // tier: 'teams',
  //   type: slideTypes.text,
  // },
  // {
  //   icon: "i-carbon-overlay",
  //   name: "Add Overlay",
  //   desc: "Place one-third of a slide over another",
  //   action: "new-overlay",
  //   meta: "",
  //   unreleased: true,
  // tier: 'teams',
  //   // type: slideTypes.text
  // },
]

// Quick actions a promo button may open: every one in quickActionsArr, except
// settings (promos have their own "settings" type) and Sign Out. The API keeps
// the same ids in src/modules/promo/controller.js and the app ignores any id
// not listed here, so change both together.
const PROMO_EXCLUDED_ACTIONS: string[] = [
  appWideActions.openSettings,
  appWideActions.signOut,
]
export const PROMO_QUICK_ACTIONS: string[] = [
  ...new Set(
    quickActionsArr
      .map((item) => item.action)
      .filter((action) => !PROMO_EXCLUDED_ACTIONS.includes(action))
  ),
]

/**
 * Quick actions the mobile operator route (`/mobile`) hides.
 *
 * Everything else in `quickActionsArr` is offered on a phone, so this list is
 * the exception set rather than an allow-list: a new action shows up on mobile
 * by default and only has to be named here when the phone genuinely cannot do
 * it. Each entry needs a reason — "looks cramped" is not one, that is a layout
 * problem to fix in the component.
 */
export const desktopOnlyActions: string[] = [
  // Open/close a second OS window on a projector or external display. A phone
  // has one screen and no window manager, so there is nothing to open.
  appWideActions.goLive,
  appWideActions.closeLiveWindow,
  appWideActions.openStageDisplay,
  // The stage clock travels between windows on one machine (BroadcastChannel,
  // mirrored over Tauri events). A phone is a different device, so its command
  // would only move its own copy of the clock and never reach the stage screen.
  appWideActions.startStageTimer,
  appWideActions.stopStageTimer,
  appWideActions.restartStageTimer,
  appWideActions.newStageCountdown,
  appWideActions.clearStageCountdown,
  // Keyboard shortcuts reference. There is no physical keyboard to bind.
  appWideActions.openShortcutsModal,
  // A camera slide picks a device attached to the machine that opens /live.
  // A phone would list its own cameras, which the projector computer does not
  // have.
  appWideActions.newCamera,
  // Legacy PowerPoint import (already commented out of quickActionsArr). PDF
  // import stays available on mobile: it is the only way to create a
  // `presentation` slide, and every other slide type is reachable there.
  appWideActions.newPresentation,
]

export const slideLayoutTypes = {
  heading_sub: 'heading-and-subtitle',
  full_text: 'full-text',
  two_column: 'two-column',
  bible: 'bible',
  countdown: 'countdown',
  time: 'time',
  interlude: 'interlude',
  camera: 'camera',
  empty: 'empty',
}

export const backgroundTypes = {
  solid: 'solid',
  gradient: 'gradient',
  image: 'image',
  video: 'video'
}

export const backgroundFillTypes = {
  fit: 'Fit',
  stretch: 'Stretch',
  crop: 'Crop',
  cropTop: 'Crop (Top)',
  cropBottom: 'Crop (Bottom)',
  // center: 'Center',
}

export const lineSpacingTypes = {
  single: 'single',
  normal: 'normal', // default
  double: 'double',
}

// Bounds for the slide-to-slide transition duration, in seconds. Shared by the
// settings slider and the live projection so a stored value from an older,
// wider range can never drive a longer transition than the UI can express.
export const MIN_TRANSITION_INTERVAL = 0
export const MAX_TRANSITION_INTERVAL = 3
export const DEFAULT_TRANSITION_INTERVAL = 0.7

// Ceilings for the two presentation-import paths. PPT/PPTX is posted to
// /slide-convert/ppt-to-pdf, where multer hard-caps the body at 5MB, so that
// number is fixed by the API. PDFs never leave the browser — usePowerpointToImage
// reads them straight into PDF.js — so their ceiling is only about how much
// canvas rendering the tab can absorb.
export const MAX_PDF_FILE_SIZE = 50 * 1024 * 1024
export const MAX_PPT_FILE_SIZE = 5 * 1024 * 1024

// Slide-to-slide transition types for the live projection.
// `fade` is the only implemented type today; extend with slide/zoom/cut later.
export const transitionTypes = {
  fade: "fade", // default
  drift: "drift",
  breathe: "breathe",
  cascade: "cascade",
} as const

export const transitionTypeOptions = [
  { key: transitionTypes.fade, label: "Fade" },
  { key: transitionTypes.drift, label: "Drift" },
  { key: transitionTypes.breathe, label: "Breathe" },
  { key: transitionTypes.cascade, label: "Cascade" },
]

/** Extra enter time for Cascade's staggered blocks (see main.css). */
export const CASCADE_STAGGER_SECONDS = 0.18

export const isTransitionType = (value: unknown): value is TransitionType =>
  typeof value === "string" &&
  (Object.values(transitionTypes) as string[]).includes(value)

export const bibleBooks = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy",
  "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel",
  "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra",
  "Nehemiah", "Esther", "Job", "Psalms", "Proverbs",
  "Ecclesiastes", "Song of Solomon", "Isaiah", "Jeremiah",
  "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel",
  "Amos", "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk",
  "Zephaniah", "Haggai", "Zechariah", "Malachi",
  "Matthew", "Mark", "Luke", "John", "Acts of the Apostles",
  "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians",
  "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy",
  "2 Timothy", "Titus", "Philemon", "Hebrews", "James",
  "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude",
  "Revelation"
];

// Max chapters per Bible book (aligned with bibleBooks array)
/**
 * Most transcript lines kept in the operator window. Older lines drop off the
 * top so a long sermon does not grow the heap and the panel without limit. The
 * server keeps the full finalized transcript on the session record.
 */
export const MAX_TRANSCRIPT_SEGMENTS = 100

export const bibleBookChapters = [
  50, 40, 27, 36, 34, // Genesis, Exodus, Leviticus, Numbers, Deuteronomy
  24, 21, 4, 31, 24,  // Joshua, Judges, Ruth, 1 Samuel, 2 Samuel
  22, 25, 29, 36, 10, // 1 Kings, 2 Kings, 1 Chronicles, 2 Chronicles, Ezra
  13, 10, 42, 150, 31, // Nehemiah, Esther, Job, Psalms, Proverbs
  12, 8, 66, 52,       // Ecclesiastes, Song of Solomon, Isaiah, Jeremiah
  5, 48, 12, 14, 3,    // Lamentations, Ezekiel, Daniel, Hosea, Joel
  9, 1, 4, 7, 3, 3,    // Amos, Obadiah, Jonah, Micah, Nahum, Habakkuk
  3, 2, 14, 4,          // Zephaniah, Haggai, Zechariah, Malachi
  28, 16, 24, 21, 28,  // Matthew, Mark, Luke, John, Acts of the Apostles
  16, 16, 13, 6, 6,    // Romans, 1 Corinthians, 2 Corinthians, Galatians, Ephesians
  4, 4, 5, 3, 6,       // Philippians, Colossians, 1 Thessalonians, 2 Thessalonians, 1 Timothy
  4, 3, 1, 13, 5,      // 2 Timothy, Titus, Philemon, Hebrews, James
  5, 3, 5, 1, 1, 1,    // 1 Peter, 2 Peter, 1 John, 2 John, 3 John, Jude
  22                     // Revelation
];

export const bibleVersions = [
  'KJV',
  'NKJV',
  'NIV',
  'AMP',
  'NLT',
]

// This is a fallback list of bible versions with copyright info, actual data is gotten from API
export const bibleVersionObjects: BibleVersion[] = [
  {
    id: "KJV",
    name: "King James Version",
    isDownloaded: false,
    copyrightContent:
      "Scripture taken from the King James Version. Public Domain",
  },
  {
    id: "ASV",
    name: "American Standard Version",
    isDownloaded: false,
    copyrightContent:
      "Scripture taken from the American Standard Version. Public Domain",
  },
  {
    id: "YLT",
    name: "Young's Literal Translation",
    isDownloaded: false,
    copyrightContent:
      "Scripture taken from the Young's Literal Translation. Public Domain",
  },
  {
    id: "WEB",
    name: "World English Bible",
    isDownloaded: false,
    copyrightContent:
      "Scripture taken from the World English Bible. Public Domain",
  },
  {
    id: "NKJV",
    name: "New King James Version",
    isDownloaded: false,
    copyrightContent:
      "Scripture taken from the New King James Version®. Copyright © 1982 by Thomas Nelson. All rights reserved.",
  },
  {
    id: "NIV",
    name: "New International Version",
    isDownloaded: false,
    copyrightContent:
      "Scriptures taken from the Holy Bible, New International Version®, NIV®. Copyright © 1973, 1978, 1984, 2011 by Biblica, Inc.™ All rights reserved worldwide.",
  },
  {
    id: "AMP",
    name: "Amplified Bible",
    isDownloaded: false,
    copyrightContent:
      "All Scripture quotations, unless otherwise indicated, are taken from the Amplified Bible, Copyright © 2015 by The Lockman Foundation.",
  },
  {
    id: "NLT",
    name: "New Living Translation",
    isDownloaded: false,
    copyrightContent:
      "Scripture quotations marked (NLT) are taken from the Holy Bible, New Living Translation, copyright ©1996, 2004, 2015 by Tyndale House Foundation.",
  },
  {
    id: "CEV",
    name: "Contemporary English Version",
    isDownloaded: false,
    copyrightContent:
      "Scripture quotations marked (CEV) are from the Contemporary English Version Copyright © 1991, 1992, 1995 by American Bible Society.",
  },
  {
    id: "MSG",
    name: "The Message",
    isDownloaded: false,
    copyrightContent:
      "Scripture taken from THE MESSAGE. Copyright © 1993, 1994, 1995, 1996, 2000, 2001, 2002.",
  },
  {
    id: "NASB",
    name: "New American Standard Bible",
    isDownloaded: false,
    copyrightContent:
      "Scripture quotations taken from the (NASB®) New American Standard Bible®, Copyright © 1960, 1971 by The Lockman Foundation",
  },
  {
    id: "TPT",
    name: "The Passion Translation",
    isDownloaded: false,
    copyrightContent:
      "Scripture quotations marked TPT are from The Passion Translation®. Copyright © 2017, 2018, 2020 by Passion & Fire Ministries, Inc.",
  },
  {
    id: "YBCV",
    name: "Yoruba YBCV (Bibeli Mimọ)",
    isDownloaded: false,
    copyrightContent:
      "Scripture quotations taken from the Yoruba Bible Crowther Version © The Bible Society of Nigeria, 2012",
  }
]

export const appFonts = [
  'Inter',
  'Geist',
  'Roboto',
  'Raleway',
  'Bebas Neue',
  'Overpass',
  'Jost',
  'Playfair Display',
  'Sedan',
  'Montserrat',
  'Jersey 25',
  'Nunito',
  'IBM Plex Sans',
  'EB Garamond',
  'Dancing Script',
  'Slabo',
  'IBM Plex Serif',
  'Great Vibes',
  'Playball',
  'Saira Extra Condensed',
  'Lato'
]

// Denominations and large church brands, offered as autocomplete suggestions on
// signup. It can never cover individual churches, so the field it feeds accepts
// free text — there is deliberately no "other" sentinel entry here.
export const churchesArr = [
  "Redeemed Christian Church of God (RCCG)",
  "Living Faith Church Worldwide (Winners' Chapel)",
  "Deeper Christian Life Ministry (DCLM)",
  "Christ Embassy (CE)",
  "Mountain of Fire and Miracles Ministries (MFM)",
  "Catholic Church",
  "Eastern Orthodox Church",
  "Oriental Orthodox Churches",
  "Anglican Church",
  "Church of Nigeria (Anglican Communion)",
  "Lutheran Church",
  "Light Nation Church",
  "Baptist Church",
  "Nigerian Baptist Convention",
  "Seventh-day Adventist Church",
  "Church of Christ in Nations (COCIN)",
  "Lutheran Church of Christ in Nigeria (LCCN)",
  "Qua Iboe Church (United Evangelical Church)",
  "House on the Rock (HOTR)",
  "Daystar Christian Centre (DCC)",
  "The Apostolic Church (TAC)",
  "The Salvation Army Nigeria",
  "Evangelical Church Winning All (ECWA)",
  "Mountain of Salvation Prayer Ministry",
  "Christ Apostolic Church (CAC)",
  "Methodist Church",
  "Presbyterian Church",
  "Presbyterian Church of Nigeria",
  "The Church of Jesus Christ of Latter-day Saints",
  "Christian Reformed Church",
  "The Foursquare Gospel Church (FGC)",
  "Cherubim and Seraphim Movement Church",
  "Celestial Church of Christ",
  "The Church of the Lord (Aladura)",
  "Watchman Catholic Charismatic Renewal Movement",
  "Mountain of Glory Ministry",
  "Christ Apostolic Church (Worldwide)",
  "The Lord's Chosen Charismatic Revival Movement",
  "Salvation Ministries",
  "Global Impact Church",
  "The Fountain of Life Church",
  "Assemblies of God (AG)",
  "Harvesters International Christian Centre",
  "Household of God Church",
  "The Word Bible Church",
  "Omega Fire Ministries",
  "Gloryland Church",
  "United Methodist Church",
  "Rivers of Living Waters Ministries",
  "Grace Family International Church",
  "Commonwealth of Zion Assembly (COZA)",
  "Christian Pentecostal Mission (CPM)",
  "Faith Tabernacle Church",
  "Rhema Chapel International Churches",
  "Jesus Embassy International",
  "Dominion City Church",
  "Church of God Mission International",
  "House of Grace",
  "Liberty Christian Centre",
  "The Redeemed Evangelical Mission (TREM)",
  "Royal House of Grace",
  "Lighthouse Chapel International",
  "Kingsway International Christian Centre (KICC)",
  "Jesus Dominion International",
  "Green Pastures Christian Centre",
  "Holy Ghost Christian Centre",
  "Salem International Christian Centre",
  "Christ LivingSpring Apostolic Ministry (CLAM)",
  "Faithway Baptist Church",
  "Full Gospel Business Men's Fellowship International (FGBMFI)",
  "Restoration Chapel International",
  "Word of Life Bible Church",
  "Fountain of Wisdom Ministries",
  "Shepherd's House Assembly International",
  "Trinity Church",
  "The Elevation Church",
  "Christ Power and Authority Church",
  "Lifehouse Pentecostal Assembly",
  "Faith Clinic International Church",
  "Jesus Sanctuary Evangelical Church",
  "Word of Faith Christian Centre",
  "The New Covenant Church",
  "Kingdom Life Gospel Outreach Church",
  "The New Testament Assembly",
  "Kingdom Embassy International Church",
  "Faith City Church",
  "All Nations Baptist Church",
  "Fountain of Mercy Christian Church",
  "Grace Covenant Assembly",
  "The Apostolic Faith Church",
  "St. Andrews Anglican Church",
  "St. Joseph Catholic Church",
  "Covenant Cathedral International Church",
  "Latter Rain Assembly",
  "Celebration Church International (CCI)",
  "Streams of Joy International",
  "Koinonia (Eternity Network International)",
  "Praise Chapel International (PCI)",
  "Christ International Church (CIC)",
  "Grace Family Chapel International",
  "Royal Connections Assembly",
  "New Wine Church",
  "Glorious Light International Church",
  "House of Praise International Church",
  "Redemption Tabernacle Christian Centre",
  "Global Harvest Church",
  "Dunamis International Gospel Centre",
  "Believers Loveworld",
  "Pentecostal Fellowship of Nigeria (PFN)",
  "Life Foundation Church",
  "The Church of Pentecost",
  "International Central Gospel Church (ICGC)",
  "Action Chapel International",
  "Hillsong Church",
  "Life.Church",
  "Lakewood Church",
  "Saddleback Church",
  "Bethel Church",
  "Calvary Chapel",
  "Vineyard Churches",
]

/**
 * WebView2 flags (Windows desktop) for every window the app opens. They must
 * match the main window's (`additionalBrowserArgs` in tauri.conf.json) and
 * the Rust `WEBVIEW2_BROWSER_ARGS`: a window with different flags gets its
 * own browser process and fails to open, and the in-app NDI renderer relies
 * on all windows sharing one process so a camera is opened only once.
 */
export const WEBVIEW2_BROWSER_ARGS =
  "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --autoplay-policy=no-user-gesture-required"

/**
 * Spread into every `new WebviewWindow(...)`. Tauri's window config takes
 * `additionalBrowserArgs`, but the JS options type leaves it out, so it goes
 * in through a spread rather than as a literal property.
 */
export const WEBVIEW2_WINDOW_OPTIONS: object = {
  additionalBrowserArgs: WEBVIEW2_BROWSER_ARGS,
}
