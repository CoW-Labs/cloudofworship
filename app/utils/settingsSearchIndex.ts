// What the settings search can find. `tab` is the SettingsModal tab id (its
// `name`), `label` is the exact SettingsRow label (or SettingsGroup title when
// `group` is true) so the modal can scroll to and flash it. `keywords` are the
// words people type that the label doesn't contain.
//
// When you add or rename a SettingsRow, add or rename its entry here too.
export interface SettingsSearchEntry {
  tab: string
  label: string
  group?: boolean
  keywords?: string
}

export const settingsSearchIndex: SettingsSearchEntry[] = [
  // Account/Profile
  { tab: "Account/Profile Settings", label: "Profile", group: true, keywords: "account user" },
  { tab: "Account/Profile Settings", label: "Full name", keywords: "name account" },
  { tab: "Account/Profile Settings", label: "Phone number", keywords: "mobile contact" },
  { tab: "Account/Profile Settings", label: "Church", group: true, keywords: "organisation organization" },
  { tab: "Account/Profile Settings", label: "Church name" },
  { tab: "Account/Profile Settings", label: "Pastor" },
  { tab: "Account/Profile Settings", label: "Address", keywords: "location" },
  { tab: "Account/Profile Settings", label: "Church email", keywords: "contact" },
  { tab: "Account/Profile Settings", label: "Use default logo", keywords: "logo image brand" },
  { tab: "Account/Profile Settings", label: "New email", keywords: "change email login" },

  // Subscription
  { tab: "Subscription Settings", label: "Subscription Settings", keywords: "plan billing upgrade teams payment pay renew cancel invoice price" },

  // Display
  { tab: "Display Settings", label: "Control Center", group: true, keywords: "operator" },
  { tab: "Display Settings", label: "Secondary Screens", group: true, keywords: "projector monitor display output tv second screen" },
  { tab: "Display Settings", label: "Live Window Settings", group: true, keywords: "projector output" },
  { tab: "Display Settings", label: "Open the live window", keywords: "fullscreen full screen windowed projector" },
  { tab: "Display Settings", label: "Close live window", keywords: "close projector" },
  { tab: "Display Settings", label: "Let a team member's phone control this output", keywords: "mobile remote control" },

  // Live stream / NDI (desktop only; filtered out when the tab is missing)
  { tab: "Live Stream Settings", label: "NDI display windows", group: true, keywords: "ndi obs vmix" },
  { tab: "Live Stream Settings", label: "NDI only when I go live", keywords: "ndi" },
  { tab: "Live Stream Settings", label: "NDI quality", keywords: "ndi resolution" },
  { tab: "Live Stream Settings", label: "Live stream", group: true, keywords: "broadcast youtube facebook rtmp" },
  { tab: "Live Stream Settings", label: "Stream to", keywords: "youtube facebook vimeo restream boxcast twitch rtmp platform destination" },
  { tab: "Live Stream Settings", label: "Server URL", keywords: "rtmp rtmps ingest custom server" },
  { tab: "Live Stream Settings", label: "Stream key", keywords: "youtube facebook rtmp key" },
  { tab: "Live Stream Settings", label: "Stream when I go live", keywords: "auto start" },
  { tab: "Live Stream Settings", label: "Audio source", keywords: "sound microphone" },
  { tab: "Live Stream Settings", label: "Stream quality", keywords: "resolution bitrate 4k 1080p" },
  { tab: "Live Stream Settings", label: "Check before streaming", keywords: "test preflight" },
  { tab: "Live Stream Settings", label: "Send a test pattern instead", keywords: "test" },

  // Audio/Video
  { tab: "Audio/Video Settings", label: "Microphone", group: true, keywords: "mic audio sound" },
  { tab: "Audio/Video Settings", label: "Default microphone", keywords: "mic audio input" },
  { tab: "Audio/Video Settings", label: "Video Inputs", group: true, keywords: "camera webcam capture card" },
  { tab: "Audio/Video Settings", label: "Inputs on this computer", keywords: "camera webcam" },

  // Slide
  { tab: "Slide Settings", label: "Look and Feel", group: true, keywords: "style appearance text" },
  { tab: "Slide Settings", label: "Default font", keywords: "typeface text" },
  { tab: "Slide Settings", label: "Default font size", keywords: "text size bigger smaller" },
  { tab: "Slide Settings", label: "Default slide alignment", keywords: "align centre center left right" },
  { tab: "Slide Settings", label: "Default line spacing", keywords: "line height" },
  { tab: "Slide Settings", label: "Uppercase text", keywords: "caps capital" },
  { tab: "Slide Settings", label: "Outlined text", keywords: "stroke outline" },
  { tab: "Slide Settings", label: "Bold text", keywords: "weight" },
  { tab: "Slide Settings", label: "Text line background", keywords: "highlight box" },
  { tab: "Slide Settings", label: "Default background fill type", keywords: "cover contain stretch" },
  { tab: "Slide Settings", label: "Footnotes & Credits", group: true, keywords: "copyright ccli" },
  { tab: "Slide Settings", label: "Song/hymn title and artistes", keywords: "artist author credits" },
  { tab: "Slide Settings", label: "Footnotes and credits", keywords: "copyright ccli" },
  { tab: "Slide Settings", label: "Space Management", group: true, keywords: "padding margin" },
  { tab: "Slide Settings", label: "Animation & Transitions", group: true, keywords: "fade motion" },
  { tab: "Slide Settings", label: "Transitions between slides", keywords: "fade animation" },
  { tab: "Slide Settings", label: "Transition style", keywords: "fade animation" },
  { tab: "Slide Settings", label: "Transition interval", keywords: "speed duration" },
  { tab: "Slide Settings", label: "Micro animations", keywords: "motion" },
  { tab: "Slide Settings", label: "Verse-to-verse transition", keywords: "bible scripture" },
  { tab: "Slide Settings", label: "Verse-to-verse interval", keywords: "bible scripture speed" },
  { tab: "Slide Settings", label: "Song Slides", group: true, keywords: "lyrics" },
  { tab: "Slide Settings", label: "Default lines per slide", keywords: "lyrics lines" },
  { tab: "Slide Settings", label: "Fit each line on one row", keywords: "wrap" },

  // Slide background
  { tab: "Slide Background Settings", label: "Default Slide Background", group: true, keywords: "image video wallpaper" },
  { tab: "Slide Background Settings", label: "Using its own background", group: true, keywords: "per type song bible" },

  // Blank
  { tab: "Blank Settings", label: "Blank Screen", group: true, keywords: "black clear intermission" },
  { tab: "Blank Settings", label: "Use a video / image background", keywords: "blank black" },

  // Bible
  { tab: "Bible Slide Settings", label: "Default Bible version", keywords: "translation kjv niv scripture" },
  { tab: "Bible Slide Settings", label: "Available Versions", group: true, keywords: "translation download scripture" },
  { tab: "Bible Slide Settings", label: "Show verse numbers", keywords: "superscript scripture reference" },
  { tab: "Bible Slide Settings", label: "Default Bible Theme", group: true, keywords: "scripture look style" },

  // Storage
  { tab: "Storage Settings", label: "Cloud storage used", keywords: "space quota media delete" },
  { tab: "Storage Settings", label: "Cloud Uploads", group: true, keywords: "upload media" },
  { tab: "Storage Settings", label: "Upload videos to cloud", keywords: "media sync" },

  // Performance
  { tab: "Performance Settings", label: "Lite mode", keywords: "slow laptop speed fast" },
  { tab: "Performance Settings", label: "Reduce visual effects", keywords: "blur slow" },
  { tab: "Performance Settings", label: "Still video in preview", keywords: "pause slow" },
  { tab: "Performance Settings", label: "Keep camera on", keywords: "webcam" },
  { tab: "Performance Settings", label: "Camera quality", keywords: "720p resolution webcam" },
  { tab: "Performance Settings", label: "Share cameras with teammates", keywords: "webcam team" },

  // Other
  { tab: "Other Settings", label: "Notification sounds", keywords: "audio chime alert" },
  { tab: "Other Settings", label: "Automatic transcription actions", keywords: "voice speech ai" },
  { tab: "Other Settings", label: "Voice Bible version changes", keywords: "speech transcription" },
  { tab: "Other Settings", label: "Content Overlay Layout", group: true, keywords: "alert overlay" },
  { tab: "Other Settings", label: "Overlays & Themes", group: true, keywords: "alert overlay" },
  { tab: "Other Settings", label: "Decorative overlay", keywords: "theme frame" },
]
