# PostHog Tracking Events Documentation

This document outlines all PostHog events tracked in Cloud of Worship presentation software.

## 🎯 Core User Journey Events

### Authentication & Onboarding
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `SIGNUP_PAGE_VIEWED` | `source`, `planId` | User lands on signup page | ✅ Exists |
| `OPENED_SIGNUP_FROM_LYRICS` | - | User clicked signup from lyrics search page | ✅ Exists |
| `SIGNUP_STEP1_ATTEMPTED` | `signupMethod` | User submits email/password or initiates Google OAuth | ✅ Exists |
| `SIGNUP_STEP1_COMPLETED` | `signupMethod` | Step 1 (user creation) succeeds | ✅ Exists |
| `SIGNUP_STEP1_FAILED` | `signupMethod`, `error` | Step 1 fails | ✅ Exists |
| `SIGNUP_EXISTING_ACCOUNT_REDIRECTED` | `method` | Email already has an account; sent to log-in with it filled in | ✅ Exists |
| `SIGNUP_STEP2_ATTEMPTED` | `churchType` | User creates church profile | ✅ Exists |
| `SIGNUP_STEP2_COMPLETED` | `churchType` | Church profile created | ✅ Exists |
| `SIGNUP_STEP2_FAILED` | `error` | Church creation fails | ✅ Exists |
| `SIGNUP_COMPLETE` | `signupMethod`, `hasVerifiedEmail` | Full signup completed | ✅ Exists |
| `SIGNUP_COMPLETE_WITH_PLAN_ID` | `planId` | Signup with subscription intent | ✅ Exists |
| `SIGNUP_COMPLETE_UNVERIFIED` | - | Signup redirects to verification | ✅ Exists |
| `LOGIN_PAGE_VIEWED` | - | User views login page | ✅ Exists |
| `LOGIN_ATTEMPTED` | `loginMethod` | User attempts login | ✅ Exists |
| `LOGIN_SUCCESSFUL` | `loginMethod` | Login succeeds | ✅ Exists |
| `LOGIN_FAILED` | `loginMethod`, `error` | Login fails | ✅ Exists |
| `EMAIL_VERIFICATION_PAGE_VIEWED` | - | User lands on verification page | ✅ Exists |
| `EMAIL_VERIFICATION_ATTEMPTED` | - | User submits verification code | ✅ Exists |
| `EMAIL_VERIFICATION_SUCCESSFUL` | - | Email verified | ✅ Exists |
| `EMAIL_VERIFICATION_FAILED` | `error` | Verification fails | ✅ Exists |
| `EMAIL_VERIFICATION_CODE_RESEND_REQUESTED` | - | User requests new code | ✅ Exists |
| `EMAIL_VERIFICATION_CODE_SENT` | - | New code sent successfully | ✅ Exists |
| `EMAIL_VERIFICATION_CODE_SEND_FAILED` | `error` | Code resend fails | ✅ Exists |

---

## 📅 Schedule Management
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `SCHEDULE_CREATED` | `scheduleName`, `hasSlides`, `source` | New schedule created. `source: "pillar"` when Pillar made it; those omit `scheduleName`, which is the church's own words | ✅ Added |
| `SCHEDULE_SELECTED` | `scheduleName`, `scheduleId` | User switches to a schedule | ✅ Added |
| `SCHEDULE_DELETED` | `scheduleId` | Schedule deleted | ⚠️ Missing |
| `SCHEDULE_RENAMED` | `oldName`, `newName`, `scheduleId` | Schedule renamed | ⚠️ Missing |
| `SCHEDULE_DUPLICATED` | `scheduleId` | Schedule duplicated | ⚠️ Missing |
| `SCHEDULE_CREATED_FROM_TEMPLATE` | `templateKey`, `slideCount`, `interludeCount`, `styled` | Schedule created from a starter template; `styled` is true when slide looks were applied | ✅ Added |

---

## 🎬 Slide Creation & Editing
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `NEW_TEXT_SLIDE_CREATED` | - | Plain text slide created | ✅ Exists |
| `NEW_BIBLE_SLIDE_CREATED` | `source` (`pillar` when Pillar's Apply made it, absent otherwise) | Bible verse slide created | ✅ Exists |
| `NEW_HYMN_SLIDE_CREATED` | - | Hymn slide created | ✅ Exists |
| `NEW_SONG_SLIDE_CREATED` | - | Song slide created | ✅ Exists |
| `NEW_MEDIA_SLIDE_CREATED` | `mediaType` | Media slide created (image/video) | ✅ Exists |
| `NEW_COUNTDOWN_SLIDE_CREATED` | - | Countdown slide created | ✅ Exists |
| `SLIDE_DUPLICATED` | - | Slide duplicated | ✅ Exists |
| `DELETE_SLIDE` | - | Single slide deleted | ✅ Exists |
| `REMOVE_ALL_SELECTED_SLIDES_BTN_CLICKED` | - | Bulk slide deletion | ✅ Exists |
| `SLIDE_EDITED` | `slideType`, `slideId` | Slide content modified | ⚠️ Missing |
| `SLIDE_BACKGROUND_CHANGED` | `backgroundType`, `slideType` | Slide background updated | ⚠️ Missing |
| `SLIDE_LAYOUT_CHANGED` | `oldLayout`, `newLayout`, `slideType` | Slide layout changed | ⚠️ Missing |
| `CANVAS_BOX_MOVED` | `slideType`, `method` (`keyboard` only; omitted for a drag) | A text box was moved on the slide canvas; one event per drop, never per pointer move | ✅ Added |
| `CANVAS_BOX_RESIZED` | `slideType` | A text box was resized from a corner; one event per drop | ✅ Added |
| `CANVAS_BOX_ADDED` | `slideType` | A custom text box was added to a slide | ✅ Added |
| `CANVAS_BOX_DELETED` | `slideType` | A custom text box was deleted | ✅ Added |
| `CANVAS_BOX_STYLED` | `slideType`, `property` (`alignment`, `fontSizePercent`, `color`, `bold`, `uppercase`, `outlined`, `linesBackground` or `font`) | A toolbar text style change was applied to the selected text box | ✅ Added |
| `SLIDE_TEXT_COLOR_CHANGED` | `slideType` | A text colour was picked for a song, hymn, setlist or Bible slide; a pick while a text box is selected is `CANVAS_BOX_STYLED` instead | ✅ Added |
| `ANNOTATE_OPENED` | `slideType` | "Annotate" clicked on a selected text box | ✅ Added |
| `ANNOTATION_ADDED` | `slideType`, `color` (`yellow`, `green`, `pink`, `blue`), `wordCount`, `isLive` | Words in a text box were highlighted; one event per drag or click. `isLive` is whether that slide was on screen. The words are never sent | ✅ Added |
| `ANNOTATION_REMOVED` | `slideType`, `method` (`click` for one highlight, `clear` for all in the box), `isLive` | Highlights were removed from a text box | ✅ Added |
| `CANVAS_LAYOUT_RESET` | `slideType` | A slide's text boxes were removed, returning it to its own layout | ✅ Added |
| `SLIDE_RENAME_OPENED` | `slideType` | The name on a schedule grid card was clicked, opening the rename field | ✅ Added |
| `SLIDE_RENAMED` | `slideType`, `reset` | A new name was saved from the grid card (Enter or leaving the field). The name then survives later edits. `reset: true` means the field was emptied, so the slide went back to its automatic name. Escape or an unchanged name sends nothing | ✅ Added |

---

## 📖 Bible & Content Search
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `SEARCH_BIBLE_PAGE_OPENED` | - | Bible search modal opened | ✅ Exists |
| `BIBLE_SEARCH_PERFORMED` | `searchQuery`, `bibleVersion` | User searches for scripture | ✅ Added |
| `GOTO_SCRIPTURE_TOOLBAR_USED` | - | Quick navigation to scripture | ✅ Exists |
| `GOTO_CHORUS_TOOLBAR_USED` | - | Quick nav to chorus | ✅ Exists |
| `GOTO_HYMN_TOOLBAR_USED` | - | Quick nav to hymn | ✅ Exists |
| `GOTO_SONG_TOOLBAR_USED` | - | Quick nav to song | ✅ Exists |
| `HYMN_SEARCH_PERFORMED` | `searchQuery` | User searches for hymn | ⚠️ Missing |
| `SONG_LYRICS_SEARCH_PERFORMED` | `searchQuery`, `artist` | User searches online lyrics | ⚠️ Missing |

---

## 🎥 Live Presentation & Projection
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `GO_LIVE_BUTTON_CLICKED` | - | User opens live projection window | ✅ Exists |
| `CLOSE_LIVE_WINDOW_BUTTON_CLICKED` | - | Live window closed | ✅ Exists |
| `SLIDE_PRESENTED_LIVE` | `slideType`, `slideLayout`, `slideId` | Slide broadcasted to live output | ✅ Added |
| `SLIDES_OUTPUT_OPENED` | `platform` (`web` or `desktop`) | Go Live opened the slides-only display on its assigned screen | ✅ Added |
| `MEDIA_SEEKED` | `method` (`track`), `live` | The seek track in a media slide's toolbar was moved; one event per drag, after it settles | ✅ Added |
| `SLIDES_REORDERED` | `slideCount`, `source` (`schedule_list` or `preview_grid`) | A slide was moved in the schedule list or the preview grid, by dragging or with the move buttons; one event per move that changed the order | ✅ Added |
| `LIVE_SESSION_STARTED` | `scheduleId`, `slideCount` | First slide goes live in a session | ⚠️ Missing |
| `LIVE_SESSION_ENDED` | `scheduleId`, `sessionDuration`, `totalSlides` | Live window closed after session | ⚠️ Missing |
| `LIVE_PRESENTATION_PAUSED` | `slideId` | Presentation paused (blank screen) | ⚠️ Missing |
| `LIVE_OUTPUT_BLANKED` | `on` (`true` blanked, `false` brought the last slide back) | Blank button or B pressed with a slide live, or pressed again to undo | ✅ Added |

---

## 📱 Remote Control & Collaboration
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `REMOTE_CONTROL_CONNECTED` | `scheduleId` | Remote device connected via WebSocket | ✅ Added |
| `REMOTE_CONTROL_DISCONNECTED` | `scheduleId` | Remote disconnected | ✅ Added |
| `SLIDE_CONFLICT_DETECTED` | `slideType`, `identicalText` (both versions say the same, so a false conflict), `revisionGap` (server revision minus the edit's base; null when the edit had no known base), `source` (`edit` / `replay` / `resolve`) | A saved edit was refused because a teammate saved the same slide first; both versions are kept and the choice dialog opens | ✅ Added |
| `SLIDE_CONFLICT_RESOLVED` | `resolution` (`mine` / `theirs`), `slideType` | Person chose which version of a conflicted slide to keep | ✅ Added |
| `REMOTE_CONTROL_RECONNECTED` | `scheduleId`, `retryCount` | Remote reconnected after failure | ⚠️ Missing |
| `REMOTE_SLIDE_CHANGED` | `slideId`, `slideType` | Slide changed via remote control | ⚠️ Missing |
| `TEAM_MEMBER_INVITED` | `role` | Invitation sent to team member | ✅ Exists |
| `INVITED_USERS_EMAIL_SENT` | - | Invitation email sent | ✅ Exists |
| `SLIDE_LOCKED_BY_USER` | `slideId`, `userId` | Real-time collaborative lock acquired | ⚠️ Missing |
| `SLIDE_EDITING_CONFLICT` | `slideId` | User tried to edit locked slide | ⚠️ Missing |
| `SLIDE_UPLOAD_STARTED` | `slideType`, `count` | A media or presentation slide was shared with the team before its files finished uploading. `count` is files (media) or pages (deck) | ✅ Added |
| `SLIDE_UPLOAD_COMPLETED` | `slideType`, `count`, `durationMs` | Every file of the slide reached the cloud and teammates got the finished slide | ✅ Added |
| `SLIDE_UPLOAD_FAILED` | `slideType`, `count`, `reason` | Some files could not upload, so the slide stays on this device. `reason`: `offline`, `quota`, `disabled`, `upload-error`, `save-failed` | ✅ Added |
| `PENDING_SLIDE_RECEIVED` | `slideType` | A teammate's slide arrived while its files were still uploading | ✅ Added |
| `SLIDE_UPLOAD_RETRIED` | `slideType`, `outcome` | Retry tapped on a slide that stayed behind. `outcome`: `completed`, `failed`, `quota`, `no-files` | ✅ Added |
| `BACKGROUND_UPLOAD_STARTED` | `kind`, `source` | A file was added as a slide background and shown on the slide. `kind`: `image`, `video`. `source`: `panel`, `preview-drop` | ✅ Added |
| `BACKGROUND_UPLOAD_COMPLETED` | `kind`, `source`, `durationMs` | The background file reached the cloud and the slide was saved with its cloud URL | ✅ Added |
| `BACKGROUND_UPLOAD_FAILED` | `kind`, `source`, `reason` | The background stayed on this device or could not be saved. `reason`: `save-failed`, `offline`, `quota`, `upload-error`. `source` is also `picker` for the background list's own upload | ✅ Added |
| `BACKGROUND_UPLOAD_RETRIED` | `outcome` | Retry tapped on a slide card whose background stayed behind. `outcome`: `completed`, `failed`, `no-files` | ✅ Added |
| `MOBILE_APP_OPENED` | `plan` (`free`, `teams`), `newUser`, `installed` (opened from the home screen, the only sign of an iPhone install) | `/mobile` opened, once per page load, sent once the plan is known. Open to every plan since the Teams wall was removed | ✅ Added |
| `MOBILE_EDITOR_OPENED` | `slideType` | A slide opens in the mobile editor | ✅ Added |
| `MOBILE_EDITOR_TAB_SELECTED` | `tab` | The operator opens a mobile editor tab or the Scripture picker | ✅ Added |
| `MOBILE_VERSE_SELECTED` | `slideType` | The operator taps a verse or Chorus in the mobile editor | ✅ Added |
| `MOBILE_SLIDE_SWIPED` | `slideType`, `direction` (`next`, `previous`) | A swipe on the mobile editor's preview moved the slide on or back. The arrows send nothing | ✅ Added |
| `MOBILE_EDIT_UNDO_USED` | `action` (`undo`, `redo`), `slideType` | The mobile editor's undo or redo button took back, or put back, an edit to the open slide | ✅ Added |
| `INSTALL_PROMPT_SHOWN` | `source` (`mobile-card`), `method` (`prompt`, `api`, `guide`) | The install card appeared on `/mobile`, once per page load | ✅ Added |
| `INSTALL_PROMPT_DISMISSED` | `method` | The install card was closed; it does not come back on that device | ✅ Added |
| `INSTALL_PROMPT_ANSWERED` | `source` (`mobile-card`, `account-menu`), `method` (`prompt`, `api`), `outcome` (`accepted`, `dismissed`) | The browser's own install dialog was answered | ✅ Added |
| `INSTALL_PROMPT_FAILED` | `source`, `method`, `error` | The browser refused to open the install dialog | ✅ Added |
| `INSTALL_GUIDE_OPENED` | `source` | iPhone or iPad opened the Add to Home Screen steps | ✅ Added |
| `APP_INSTALLED` | - | The browser finished installing the app, from our button or its own menu. iPhones never report this; use `installed` on `MOBILE_APP_OPENED` | ✅ Added |
| `LINK_SHARED` | `linkType` (`schedule`, `livestream`, `stagestream`) | A link was sent through the phone's share sheet. Without one the link is copied instead | ✅ Added |
| `MOBILE_FIRST_RUN_SHOWN` | - | First-Sunday card shown to a new phone signup, once per device | ✅ Added |
| `MOBILE_FIRST_RUN_STEP_COMPLETED` | `step` (`schedule`, `song`, `scripture`) | A first-run step done: service named, or a song / scripture slide added from the panel it opened | ✅ Added |
| `MOBILE_FIRST_RUN_SKIPPED` | `step`, `closed` (true when the card was closed rather than one step skipped) | A first-run step skipped, or the card closed before the end | ✅ Added |
| `MOBILE_FIRST_RUN_COMPLETED` | `slideCount` | Reached the "Sunday's ready" handoff screen | ✅ Added |
| `LAPTOP_HANDOFF_SENT` | `method` (`email`, `copy`) | Phone sent its schedule to the laptop: emailed to the user's own address or link copied | ✅ Added |
| `LAPTOP_HANDOFF_FAILED` | `method`, `status` | The handoff email could not be sent. `status` 404: schedule not saved yet; 429: already sent three times today for that schedule | ✅ Added |
| `LAPTOP_HANDOFF_OPENED` | `deviceType` (`computer`, `phone`) | A handoff link (`/?schedule=…&handoff=1`) was opened, once per page load | ✅ Added |

---

## 🗂️ Library & Saved Content
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `LIBRARY_SAVE_SLIDE` | - | Slide saved to library | ✅ Exists |
| `LIBRARY_SLIDE_LOADED` | `slideType` | Slide loaded from library | ⚠️ Missing |
| `LIBRARY_SONG_SAVED` | `songTitle`, `artist` | Song saved to personal library | ⚠️ Missing |
| `LIBRARY_SONG_LOADED` | `songTitle` | Song loaded from library | ⚠️ Missing |
| `LIBRARY_ITEM_PIN_CHANGED` | `kind`, `pinned` | Library song or slide pinned to or unpinned from the top | ✅ Exists |
| `LIBRARY_ITEM_DELETED` | `itemType` | Library item deleted | ⚠️ Missing |

---

## ⚙️ Settings & Customization
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `ACCOUNT_MENU_OPENED` | - | Avatar menu ("Account & settings") in the navbar opened; not fired on close | ✅ Exists |
| `PROFILE_NUDGE_CLICKED` | `location` (`popover`) | "Finish your profile" row in the account menu clicked; opens Profile settings | ✅ Exists |
| `PROFILE_FIELD_SAVED` | `scope` (`church` \| `personal`), `field` | One profile answer saved, including `phone` (personal). Field name only, never the value | ✅ Exists |
| `PROFILE_COMPLETED` | `scope` | A save took the viewer's profile from incomplete to complete (once per completion) | ✅ Exists |
| `PROFILE_SAVE_FAILED` | `scope`, `field` | A profile answer, including the phone number, failed to save | ✅ Exists |
| `OPEN_SETTINGS_MODAL` | `page`, `source` (`text-box` only; omitted elsewhere) | Settings panel opened; `text-box` is the "Footnote settings" button on a slide's bottom text box | ✅ Exists |
| `SETTINGS_TAB_SWITCHED` | `page`, `from` | Tab changed inside the open settings modal (also fires when a search result opens another tab) | ✅ Exists |
| `SETTINGS_SEARCH_RESULT_SELECTED` | `tab`, `kind` (`tab` \| `section` \| `setting`), `position`, `resultCount` | A settings search result picked (click or Enter); the modal opens that tab and flashes the setting | ✅ Exists |
| `SETTINGS_SEARCH_NO_RESULTS` | `queryLength` | Settings search left with no matches (fires on blur, once per query; the query text is not sent) | ✅ Exists |
| `KEEP_CAMERA_ON_CHANGED` | `on` | "Keep camera on" performance setting toggled | ✅ Exists |
| `PERFORMANCE_SETTINGS_OPENED` | `lite` | Performance tab opened; `lite` is whether Lite mode was already on | ✅ Exists |
| `LITE_MODE_CHANGED` | `on` | "Lite mode" switched on or off (sets reduce effects, still preview video and 720p cameras together) | ✅ Exists |
| `REDUCE_EFFECTS_CHANGED` | `on` | "Reduce visual effects" toggled | ✅ Exists |
| `STILL_PREVIEW_VIDEO_CHANGED` | `on` | "Still video in preview" toggled | ✅ Exists |
| `CAMERA_RESOLUTION_CHANGED` | `resolution` (`auto` \| `720p`) | "Camera quality" changed | ✅ Exists |
| `CAMERA_SHARING_CHANGED` | `on` | "Share cameras with teammates" toggled | ✅ Exists |
| `BIBLE_VERSIONS_SETTINGS_CHANGED` | - | Bible version preferences updated | ✅ Exists |
| `LIVE_WINDOW_FULLSCREEN_SETTINGS_CHANGED` | `mode` (`auto`, `fullscreen`, `windowed`) | How the desktop live window opens was changed | ✅ Exists |
| `LINES_PER_SLIDE_SETTINGS_CHANGED` | - | Lines per slide updated | ✅ Exists |
| `ANIMATIONS_SETTINGS_CHANGED` | - | Animation preferences changed | ✅ Exists |
| `BIBLE_VERSIONS_LIST_EXPANDED` | `versionCount` | "See more" clicked under Available Versions in Bible Slide Settings | ✅ Added |
| `BIBLE_VERSE_NUMBERS_CHANGED` | `on` | "Show verse numbers" toggled in Bible Slide Settings | ✅ Added |
| `FOOTNOTES_SETTINGS_CHANGED` | - | Footnote display toggled | ✅ Exists |
| `SONG_AND_HYMN_LABELS_SETTINGS_CHANGED` | - | Label display preferences changed | ✅ Exists |
| `TRANSITION_INTERVAL_SETTINGS_CHANGED` | - | Slide transition timing updated | ✅ Exists |
| `SLIDE_TRANSITION_CHANGED` | `transitionType`, `scope` (`global` or `slide`) | The slide transition style was changed in settings or for one slide (`default` when a slide goes back to following settings) | ✅ Added |
| `SLIDE_PAIR_TRANSITION_CHANGED` | `transition` (`smooth`, `fade` or `cut`) | How a slide pair comes on, leaves and changes layout was changed | ✅ Added |
| `DISPLAY_ROLE_CHANGED` | `role` (`Live display`, `Stage display`, `Slides-only display` or `none`), `previousRole` | A screen was given or lost a role in Display settings | ✅ Added |
| `WINDOW_PADDING_SETTINGS_CHANGED` | - | Display padding adjusted | ✅ Exists |
| `DEFAULT_BACKGROUND_SETTINGS_CHANGED` | `slide_type` (includes `pair`), `enabled`, `cleared` | Default slide or slide pair background set (also from the editor's Pair background tab) | ✅ Exists |
| `TOGGLE_DARK_MODE` | `mode` (`light`, `dark` or `system`), `source` (`account-menu` or `quick-action`) | The app's theme was changed | ✅ Exists |
| `DEFAULT_FONT_CHANGED` | `fontFamily` | Default font updated | ⚠️ Missing |
| `SLIDE_THEME_APPLIED` | `themeName` | Pre-built theme applied | ⚠️ Missing |
| `STREAM_QUALITY_CHANGED` | `quality`, `codec`, `height`, `fps` | Operator picked a stream quality tier (settings or the pre-flight check); only fires on a real change to an available tier | ✅ Added |
| `STREAM_QUALITY_UPSCALE_WARNING_SHOWN` | `quality`, `sourceHeight` | The pre-flight check warned that the chosen tier is taller than the live window, so the stream is only an upscale | ✅ Added |
| `STREAM_QUALITY_LOWERED` | `reason` (`slow-upload`), `stage` (`preflight`\|`live`), `quality`, `fromKbps`, `toKbps`, `uploadMbps` (preflight only) | The upload couldn't carry the picked quality, so the stream was turned down: before going live (the operator can still pick another), or while live, once per stream. `quality` is the tier it came down from | ✅ Added |
| `STREAM_UPLOAD_FELL_BEHIND` | `quality`, `targetKbps`, `uptimeSecs` | Part of a stream never reached viewers because the upload stalled or was too slow even for the lowered quality; once per stream | ✅ Added |
| `STREAM_STARTED` | `source`, `quality`, `recordOnly`, `destination`, `audioDelayMs` | A live stream started (`quality` is the tier id; sources other than the live window always use the default; `recordOnly` is true when the live window is only being recorded and nothing is sent online; `destination` is `youtube`, `facebook` or `custom`; `audioDelayMs` is the mixer delay the stream opened with: above 0 the voice is held back, below 0 the picture) | ✅ Added |
| `STREAM_FAILED` | `source`, `quality`, `destination`, `error` | Starting a live stream failed; `error` is the first 120 characters of the app's own message | ✅ Added |
| `STREAM_DESTINATION_CHANGED` | `destination` (`youtube`\|`facebook`\|`custom`) | Operator picked where the stream goes in Live Stream Settings; only fires on a real change. The custom server URL is never sent | ✅ Added |
| `STREAM_KEY_UPDATE_LINK_CLICKED` | `from` | Operator clicked "Update stream key" in the pre-flight check; it closes the check and opens Live Stream Settings | ✅ Added |
| `AUDIO_MIXER_OPENED` | none | Operator opened the audio mixer from the broadcast status bar | ✅ Added |
| `AUDIO_MIXER_LEVEL_CHANGED` | `source` (`mic` or `app`), `percent` | Operator let go of a mixer slider (once per drag, not per step) | ✅ Added |
| `AUDIO_MIXER_MUTE_CHANGED` | `source`, `muted` | Operator muted or unmuted the microphone or the app audio in the mixer | ✅ Added |
| `AUDIO_MIXER_DELAY_CHANGED` | `delayMs` | Operator settled on a new delay in the mixer (-2000 to 2000). Above 0 the voice is held back, below 0 the picture. A run of button presses counts once | ✅ Added |
| `STREAM_RECORDING_CHANGED` | `on` | Operator ticked or unticked "Also record this stream on this computer" in the pre-flight check | ✅ Added |
| `STREAM_RECORDING_SAVED` | none | A local copy of a stream finished and was saved as an MP4 | ✅ Added |
| `STREAM_RECORDING_REVEALED` | none | "Show in Finder / folder" was clicked on the recording-saved toast | ✅ Added |
| `NDI_QUALITY_CHANGED` | `source`, `quality`, `fps`, `height` | Operator picked an NDI size and frame rate in settings; only fires on a real change to an available tier | ✅ Added |
| `NDI_STARTED` | `source`, `quality`, `retry` | NDI broadcasting started (`retry` is true when it was a Retry after an error) | ✅ Added |
| `NDI_START_FAILED` | `source`, `quality`, `error`, `errorMessage`, `errorDetail` | NDI could not start; `error` is the app's error code (e.g. `runtimeNotInstalled`, `capturePermissionDenied`) and `errorMessage` is the capture error text (OS or renderer detail), cut to 300 characters; `errorDetail` (only when the offscreen renderer process died) is its exit code and last stderr lines, cut to 600 characters | ✅ Added |
| `NDI_EMBED_AUDIO_FAILED` | `embedType` | Windows in-app NDI: a YouTube or Vimeo slide went live on Live or Slides, but Windows could not record the app's sound for it, so the operator was told it is silent on NDI (once per slide); `embedType` is `youtube` or `vimeo` | ✅ Added |

---

## 💳 Monetization & Subscription
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `UPGRADE_MODAL_OPENED` | `source`, `feature`, `tier` (the plan it opened on), `currentTier` | Upgrade modal displayed | ✅ Exists |
| `UPGRADE_MODAL_OPENED_AFTER_VERIFICATION` | `source` | Upgrade prompt post-verification | ✅ Exists |
| `UPGRADE_PROMPT_SHOWN` | `feature`, `location`, `currentCount`, `limit` | Feature limit hit | ✅ Exists |
| `TEAMS_FEATURE_PREVIEWED` | `feature`, `requiredTier` (`teams`, `teams_plus`), `location` (optional, `signup` for the signup invite step) | A free church opened a Teams panel to try it | ✅ Exists |
| `UPGRADE_INITIATED` | `plan`, `tier` | User clicks upgrade button | ✅ Exists |
| `UPGRADE_BUTTON_CLICKED` | `plan`, `planCode`, `amount`, `currency`, `discount`, `provider` (`paystack`, `dodo`, `bachs`), `tier`, `discounted` (50% Teams Plus offer), `legacyPrice` | Checkout initiated | ✅ Exists |
| `PAYMENT_CANCELLED` | `plan`, `amount`, `currency`, `provider`, `tier`, `discounted`, `legacyPrice` | User cancels checkout | ✅ Exists |
| `PLAN_CHANGE_ATTEMPTED` | `from`, `to`, `direction`, `interval`, `provider`, `creditDays`, `legacyPrice` | A paying church opened a checkout for another plan or billing period | ✅ Added |
| `PLAN_CHANGED` | same as `PLAN_CHANGE_ATTEMPTED` | The API confirmed the new plan while the app was open | ✅ Added |
| `PLAN_CHANGE_FAILED` | `from`, `to`, `provider`, `legacyPrice`, `error` (the API's code) | The API would not open that checkout | ✅ Added |
| `PAYMENT_SUCCESSFUL` | `plan`, `amount`, `currency`, `provider`, `tier`, `discounted`, `legacyPrice` | Payment completed | ✅ Exists |
| `PAYMENT_SUCCESS_ACTION_SELECTED` | `action` (`invite`, `continue`), `plan` | Button picked in the "Team Activated" modal after payment | ✅ Exists |
| `PAYMENT_PENDING` | `plan`, `currency`, `provider`, `tier`, `discounted`, `legacyPrice` | Bachs or Dodo paid but not confirmed by the API yet; the webhook settles it later | ✅ Exists |
| `CURRENCY_AUTO_DETECTED` | `currency`, `country` | Currency auto-selected | ✅ Exists |
| `TEAMS_FEATURE_BLOCKED` | `feature`, `stage`, `requiredTier` | Free user hits Teams feature. `feature: mobile-remote-control` is a Starter phone tapping a screen to drive it (with `TEAMS_FEATURE_PREVIEWED` when the Live tab opens) | ✅ Exists |
| `SUBSCRIPTION_CANCELLED` | `plan`, `reason` | User cancels subscription | ⚠️ Missing |
| `SUBSCRIPTION_RENEWED` | `plan` | Auto-renewal successful | ⚠️ Missing |

---

## 🎨 Media & Templates
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `MEDIA_UPLOADED` | `mediaType`, `fileSize`, `source` | User uploads image/video | ⚠️ Missing |
| `YOUTUBE_VIDEO_ADDED` | `videoUrl` | YouTube video embedded | ⚠️ Missing |
| `VIMEO_VIDEO_ADDED` | `videoUrl` | Vimeo video embedded | ⚠️ Missing |
| `TEMPLATE_THEME_CHANGED` | `themeId` (`default` for the original colours), `from`, `slideType`? | A colour theme was picked for slide templates; `from` is `gallery` (recolours the cards) or `editor` (recolours the slide, with its `slideType`) | ✅ Added |
| `TEMPLATES_PAGE_OPENED` | `hasAccess`, `mode` | Slide Templates gallery opened; `mode` is `new-slide`, `look` when restyling a verse or song, or `text-line` when opened from a transcript line | ✅ Added |
| `NEW_TEMPLATE_SLIDE_CREATED` | `templateId`, `source`, `category`, `themeId`, `from`? | A template was used to make a new slide; `themeId` is `default` in its original colours; `source` is `starter` or `church`; `from` is `transcript` when made from a sermon transcript line | ✅ Added |
| `TRANSCRIPT_LINE_TEMPLATE_OPENED` | none | The palette on a sermon transcript line was clicked, opening the gallery with that line as the text | ✅ Added |
| `TEMPLATE_LOOK_APPLIED` | `templateId`, `source`, `look`, `themeId` | A verse or song slide took a template's look and kept its words; `look` is `scripture` or `song` | ✅ Added |
| `SAVE_AS_TEMPLATE_OPENED` | `slideType`, `hasBoxes` | "Save as Template" opened on a slide; `hasBoxes` is false when the slide has no free layout yet | ✅ Added |
| `TEMPLATE_SAVED` | `category`, `slideType`, `keptText`, `boxCount` | A church saved a slide as its own template | ✅ Added |
| `TEMPLATE_SAVE_FAILED` | `error` | Saving a template failed | ✅ Added |
| `TEMPLATE_DELETED` | `templateId` | A church deleted one of its own templates | ✅ Added |
| `MEDIA_MUTE_TOGGLED` | `muted`, `slideType` | Mute button in the volume popover pressed (also the mute shortcut) | ✅ Added |
| `MEDIA_VOLUME_CHANGED` | `volume`, `muted`, `slideType` | Volume slider settled on a level (debounced 800ms) | ✅ Added |
| `GO_LIVE_MEDIA_STREAMED` | `mediaType` | Go Live waited 3s for a slide's media to be saved on this computer, then put it on screen streaming the cloud copy | ✅ Added |
| `GO_LIVE_MEDIA_SAVED_LATE` | `mediaType`, `seconds` | After a streamed Go Live, the local copy finished saving (`seconds` from Go Live) | ✅ Added |
| `GO_LIVE_MEDIA_SAVE_FAILED` | `mediaType`, `seconds` | After a streamed Go Live, the local copy could not be saved; the screen keeps streaming | ✅ Added |
| `TEAMMATE_MEDIA_PREFETCHED` | `count`, `pending` | Media for slides a teammate added or updated mid-session was pulled down in the background; `pending` is how many are still not saved | ✅ Added |
| `TEAMMATE_MEDIA_PREFETCH_FAILED` | `count` | Some of those slides' media could not be saved (they retry in the background) | ✅ Added |

---

## 🔔 Alerts & Overlays
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `NEW_ALERT_SENT` | - | Alert sent from the old alert panel. Stops once `overlays-v2` is on for everyone (alerts become an overlay type) | ✅ Exists (legacy) |
| `SLIDE_OVERLAY_SHOWN` | `slideId`, `slideType` | Old overlay slide shown. Stops with `overlays-v2` | ✅ Exists (legacy) |
| `SLIDE_OVERLAY_CLEARED` | - | Old overlay slide taken down. Since Dec 2026 it fires only when one was showing and the operator cleared it; before that it also fired on every schedule switch | ✅ Exists (legacy) |
| `OVERLAY_PANEL_OPENED` | `source` (`quick_action`, `alert_action`, `tray`, `duplicate`, `transcript`) | The Add overlay panel opened | ✅ Exists |
| `TRANSCRIPT_LINE_OVERLAY_OPENED` | none | The overlay button on a sermon transcript line was clicked, opening the overlay panel with that line as the text | ✅ Added |
| `OVERLAY_CREATED` | `type`, `style`, `from?`, `removeBg?` (logos: `off`, `auto`, `black`, `white`, `green`) | A new overlay saved to the church's library; `from` is `transcript` when it started from a sermon transcript line | ✅ Exists |
| `OVERLAY_CHANGED` | `type`, `setting` (`position`, `size`, `style`, `outputs`, `auto_hide`, `remove_bg`, `content`) | One setting of a saved overlay changed; one event per setting | ✅ Exists |
| `OVERLAY_SHOWN` | `type`, `style`, `zone`, `outputs`, `autoHide`, `source`, `activeCount` | An overlay went on screen | ✅ Exists |
| `OVERLAY_HIDDEN` | `type`, `reason` (`manual`, `auto`, `deleted`) | One overlay came off screen | ✅ Exists |
| `OVERLAYS_CLEARED` | `count`, `reason` (`clear_all`, `blank`) | Every overlay came off at once | ✅ Exists |
| `OVERLAY_SHOW_FAILED` | `type`, `reason` (`limit`) | An overlay could not go up (4 already on screen) | ✅ Exists |
| `OVERLAY_DELETED` | `type` | An overlay deleted from the library | ✅ Exists |
| `OVERLAY_LOGO_UPLOADED` | `media` (`image`, `gif`, `video`) | A logo uploaded for a logo overlay | ✅ Exists |

---

## 📲 App Installation & Updates
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `APP_INSTALLED` | - | PWA installed | ✅ Exists |
| `APP_INSTALL_CANCELLED` | - | Installation prompt dismissed | ✅ Exists |
| `APP_UPDATED` | - | App updated to new version | ✅ Exists |
| `OPEN_INVITE_MODAL` | `location?` (`cloud`) | The Cloud's Team section opened. Without `location`: the old invite modal | ✅ Exists |

---

## 📦 Import/Export & Data Portability
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `SLIDES_EXPORTED` | `format`, `slideCount` | User exports slides (JSON/ProPresenter/EasyWorship) | ⚠️ Missing |
| `SLIDES_IMPORTED` | `format`, `slideCount`, `source` | User imports slides from file | ⚠️ Missing |
| `SCHEDULE_EXPORTED` | `scheduleId`, `slideCount` | Schedule exported | ⚠️ Missing |
| `SCHEDULE_IMPORTED` | `scheduleId`, `slideCount` | Schedule imported | ⚠️ Missing |
| `EASYWORSHIP_IMPORT_OPENED` | - | User opens the "Import from EasyWorship" panel | ✅ Exists |
| `EASYWORSHIP_IMPORT_ATTEMPTED` | - | User picks a zipped EasyWorship backup and it starts being read | ✅ Exists |
| `EASYWORSHIP_IMPORT_COMPLETED` | `importedCount`, `skippedDuplicates`, `failedCount`, `totalParsed` | Picked songs from an EasyWorship backup were sent to the library (`failedCount` = network/server failures, or songs left when the connection dropped) | ✅ Exists |
| `EASYWORSHIP_IMPORT_FAILED` | `error` | EasyWorship import failed (bad file, parse error, network) | ✅ Exists |

---

## 🎭 Advanced Features
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `ADVERT_MODAL_OPENED` | `advertId`, `targeted` | Advertisement displayed; `targeted` is false for the fallback advert | ✅ Exists |
| `PROMO_BANNER_SHOWN` | `promoId`, `targeted` | Promo becomes visible in the banner slot | ✅ Exists |
| `PROMO_BANNER_CLICKED` | `promoId`, `targeted`, `actionType` | Promo button is pressed | ✅ Exists |
| `PROMO_BANNER_DISMISSED` | `promoId`, `targeted` | Promo is dismissed on this device | ✅ Exists |
| `WHATS_NEW_OPENED` | `source` (`navbar` bell, `quick-action`, `version-update` after a major or minor upgrade), `unseenCount` | The What's new panel was opened | ✅ Added |
| `WHATS_NEW_ITEM_SELECTED` | `itemId`, `linkType` (`quickAction` opens a place in the app, `external` a web page) | A feature in the panel was clicked | ✅ Added |
| `CHANGELOG_OPENED` | `source` (`whats-new`) | "See every update" opened the full changelog on the website | ✅ Added |
| `SUBSCRIPTION_EXPIRY_BANNER_DISMISSED` | `daysLeft` | Renewal reminder is dismissed | ✅ Exists |
| `ADVERT_CLICKED` | `advertId`, `targeted` | User clicks ad | ✅ Exists |
| `LYRICS_EDITOR_OPENED` | `songId` | User opens lyrics editor | ⚠️ Missing |
| `LYRICS_EDITED` | `songId` | User modifies song lyrics | ⚠️ Missing |
| `CUSTOM_VERSE_ORDER_APPLIED` | `songId`, `verseOrder` | User reorders verses | ⚠️ Missing |
| `INTERLUDE_THEME_CHANGED` | `themeId` (`default` for the animation's own colours) | A colour theme was picked for an interlude slide | ✅ Added |
| `SELAH_OPEN_ATTEMPTED` | `source` | Someone asked to open their Selah year in review (`quick_actions_promo` is the Quick Actions card) | ✅ Added |
| `SELAH_OPENED` | `source`, `plan` | The church's link was fetched and Selah was opened | ✅ Added |
| `SELAH_OPEN_FAILED` | `source`, `error` (`no_report`, `http_<status>`, `network`) | Selah could not be opened | ✅ Added |
| `SELAH_SIGNIN_PROMPTED` | `reason` (`no_credentials`, `expired`) | Someone reached the Selah site signed out, or with a rejected link, and was asked to sign in. A normal first visit, not a failure (selah repo) | ✅ Added |
| `SELAH_LOAD_FAILED` | `error` (`missing`, `failed`, `storage`) | The Selah site could not load a signed-in church's recap. Sign-in prompts no longer count here; older rows with `error: signin` are those prompts (selah repo) | ✅ Added |
| `GIFT_PAGE_VIEWED` | none | Someone opened the gift page (website) | ✅ Added |
| `GIFT_PLAN_SELECTED` | `tier`, `currency` | A giver picked Teams or Teams Plus (website) | ✅ Added |
| `GIFT_BOX_TOGGLED` | `on` (`true` wrapped, `false` opened) | A giver opened the wrapped box to look, or wrapped it again by hand (website) | ✅ Added |
| `GIFT_CHECKOUT_ATTEMPTED` | `tier`, `currency`, `hasNote`, `hasChurchEmail` | A giver pressed the pay button (website) | ✅ Added |
| `GIFT_CHECKOUT_COMPLETED` | `tier`, `method` (`overlay`, `redirect`) | A gift was paid for and its link was shown. Once per gift, even after a refresh (website) | ✅ Added |
| `GIFT_CHECKOUT_FAILED` | `tier`, `currency`, `error` (`closed`, `declined`, `expired`, or the API's code) | The payment did not go through (website) | ✅ Added |
| `GIFT_LINK_SHARED` | `tier`, `method` (`copy`, `share_sheet`, `whatsapp`) | The giver copied or shared the link (website) | ✅ Added |
| `GIFT_OPENED` | `tier` | Someone untied the gift on its link page (website) | ✅ Added |
| `GIFT_CLAIM_PAGE_VIEWED` | `tier`, `outcome` (`starts`, `extends`, `upgrades`, `converts`), or `error` when it could not be claimed | A signed-in person reached the claim page | ✅ Added |
| `GIFT_CLAIM_ATTEMPTED` | `tier`, `outcome` | A church admin pressed the claim button | ✅ Added |
| `GIFT_CLAIM_COMPLETED` | `tier`, `outcome` | The gifted plan is on | ✅ Added |
| `GIFT_CLAIM_FAILED` | `tier`, `outcome`, `error` | The claim was refused or failed | ✅ Added |
| `PILLAR_OPENED` | `source` (`navbar` Pillar avatar beside the account avatar, `mobile-bar` phone action bar, `whats-new` the What's new panel) | The Pillar assistant panel was opened | ✅ Added |

---

## 🎙️ Sermon Transcription
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `TRANSCRIPTION_PANEL_OPENED` | - | User opens the Transcribe panel | ✅ Added |
| `TRANSCRIPTION_STARTED` | `provider` (`deepgram`\|`web-speech-api`), `plan` (`teams`\|`free`) | User starts a transcription session | ✅ Added |
| `TRANSCRIPTION_STOPPED` | `provider`, `plan`, `segmentCount` | User stops a transcription session | ✅ Added |
| `TRANSCRIPTION_CLEARED` | `provider`, `plan`, `segmentCount` | User clears the transcript | ✅ Added |
| `TRANSCRIPTION_BIBLE_REFERENCE_CLICKED` | `reference`, `chapterOnly`, `inferred` | User clicks an inline Bible reference in the transcript. `chapterOnly` is true when only a chapter was said ("Joshua chapter 14", "in Philippians 2"), which opens verse 1. `inferred` is true when the verse was placed from context (a bare "verse 26", or "Isaiah 35," joined to a following "4 to 6") rather than said outright | ✅ Added |
| `TRANSCRIPTION_SCRIPTURE_SUGGESTION_CLICKED` | `reference`, `displayLabel` | User clicks a scripture in the Scriptures tab | ✅ Added |
| `TRANSCRIPTION_MIC_SETTINGS_OPENED` | `isTranscribing` | User opens Audio/Video Settings from the transcript panel's More menu (operator window only) | ✅ Added |

---

## 🏛️ Pillar (AI schedule assistant)
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `PILLAR_PANEL_OPENED` | `resumedChat` | User opens the Pillar panel. `resumedChat` is true when a conversation was already there | ✅ Added |
| `PILLAR_NEW_CHAT_STARTED` | - | User starts a new chat with the New chat button | ✅ Added |
| `PILLAR_CHAT_RESUMED` | `messages`, `askWaiting` | Pillar opens on the latest earlier chat for the schedule (after a reload or a closed panel) instead of an empty one. `askWaiting` is true when a question was still unanswered | ✅ Added |
| `PILLAR_MEDIA_SHEET_OPENED` | - | On a touch device, user taps Media and the camera or gallery sheet opens | ✅ Added |
| `PILLAR_MEDIA_SOURCE_SELECTED` | `source` (`camera`, `gallery`) | User picks where to add media from in that sheet | ✅ Added |
| `PILLAR_PHOTO_VIEWED` | `where` (`composer`, `message`), `photos` | User taps a photo thumbnail in the text box or in a sent message and it opens full size. `photos` is how many photos are in that set | ✅ Added |
| `PILLAR_DOCUMENT_ADDED` | `kind` (`pdf`, `text`), `pages` (PDFs only), `sizeKb` | A PDF or text file is ready in the text box. Never the file's name or contents | ✅ Added |
| `PILLAR_DOCUMENT_ADD_FAILED` | `kind` (`pdf`, `text`, `office` for Word, PowerPoint and similar, `other`), `reason` (`office`, `unsupported`, `too_many`, `too_long`, `too_big`, `too_big_together`, `too_many_pages`, `password`, `unreadable`, `empty` or `error`) | A picked file couldn't be added. `office` shows how often churches want Word or PowerPoint | ✅ Added |
| `PILLAR_HISTORY_OPENED` | - | User opens the Earlier chats list | ✅ Added |
| `PILLAR_CHAT_OPENED` | `messages` | User picks an earlier chat from the list | ✅ Added |
| `PILLAR_START_FAILED` | `reason` (API error code, `http_<status>` or `network`) | A chat couldn't be started, including a church that isn't allowed to use Pillar | ✅ Added |
| `PILLAR_DICTATION_STARTED` | `source` (`live`, `browser`, `clip`) | User turns on the mic to speak to Pillar. `source` is how it will be written down: `live` streams to Deepgram, `browser` uses the browser's own speech recognition, `clip` sends a recording to Deepgram | ✅ Added |
| `PILLAR_DICTATION_COMPLETED` | `source` (same values), `seconds`, `words`, `fallback` (only when live dictation didn't work: `network`, `timeout`, `capture`, `no_audio`, `limit` or the API's error code) | Spoken words are in the text box. `words` is a count, never the words | ✅ Added |
| `PILLAR_DICTATION_FAILED` | `source`, `seconds`, `reason` (`not-allowed`, `no_words`, `start`, `network`, the browser's own error or the API's error code), `fallback` | User spoke and got no words. Compare with `_STARTED` for how often dictation lets people down | ✅ Added |
| `PILLAR_MESSAGE_SENT` | `attachments`, `photos`, `documents`, `spoken`, `corrected` (spoken messages only) | User sends a message. `spoken` is true when any of it was dictated, and `corrected` when the dictated words were changed before sending, so it shows how accurate dictation is. `attachments` is the number of pasted texts and text files, `photos` and `documents` (PDFs) the notes sent with it, never their content | ✅ Added |
| `PILLAR_QUESTION_SHOWN` | `questions`, `kind` (the first question's kind, such as `choice` or `duplicate`) | Pillar shows a question card. Compare with `_ANSWERED` and `_SKIPPED` to see cards left unanswered | ✅ Added |
| `PILLAR_QUESTION_ANSWERED` | `questions`, `method` (`tap` when a one-question card sent on the tap, `button` for Send answer) | User answers Pillar's follow-up question | ✅ Added |
| `PILLAR_QUESTION_SKIPPED` | `questions` | User typed a message while a question card was open, so the card closed unanswered | ✅ Added |
| `PILLAR_REPLY_FAILED` | `reason` | A reply failed, was interrupted or couldn't be reached | ✅ Added |
| `PILLAR_PREVIEW_SHOWN` | `items`, `newSongs`, `refreshed` | A schedule preview appears. `refreshed` is true when Apply found the schedule had changed and showed an updated one | ✅ Added |
| `PILLAR_APPLY_ATTEMPTED` | `resumed` | Apply starts. `resumed` is true when it finishes an Apply interrupted earlier on this device | ✅ Added |
| `PILLAR_APPLY_COMPLETED` | `slides`, `edits`, `restyled`, `editTypes`, `setlistEdits`, `alerts`, `alertsLive`, `stageCountdowns`, `newSchedules`, `saved` | The slides are in the schedule. `edits` counts existing slides Pillar changed; `restyled` how many of those got a new template, style, background or layout; `editTypes` the kinds of slide edited (`text`, `bible`, `song`…); `setlistEdits` how many setlists had songs added, taken out or reordered; `alerts`, `alertsLive`, `stageCountdowns` and `newSchedules` count what Pillar did outside the schedule (`alertsLive` is the alerts put on screen). `saved` is false while they are still uploading | ✅ Added |
| `PILLAR_APPLY_FAILED` | `reason` | Apply didn't finish (API error code, `draft_gone`, `finish_failed`, `scripture_unavailable` when a passage isn't in the church's Bible version on this device, `teams_required` when an alert or stage countdown needs Teams, `schedule_limit` when a free church has no room for a new schedule, or `error`) | ✅ Added |
| `SONG_QUOTA_REACHED` | `source: "pillar"` | Existing event. Fired from Pillar when Apply is refused for the monthly song allowance | ✅ Added |
| `NEW_SONG_SLIDE_CREATED` | `source: "pillar"` | Existing event. Pillar's slides carry `source` so they can be told apart from songs added by hand | ✅ Added |

---

## ☁️ Cloud (storage, uploads, sermons, team)

No file names, titles, preachers or transcript text are ever sent.

| Event Name | Properties | Description | Status |
| --- | --- | --- | --- |
| `CLOUD_NUDGE_SHOWN` | `nudge` (`intro`, `upload`, `storage`, `sermon`) | The card under the Cloud button appeared | ✅ Exists |
| `CLOUD_NUDGE_DISMISSED` | `nudge` | "Later" on that card | ✅ Exists |
| `CLOUD_OPENED` | `location` (`navbar`, `quick-action`, `invite-action`, `nudge-intro`, `nudge-upload`, `nudge-storage`, `nudge-sermon`), `tier` | Cloud modal opened | ✅ Exists |
| `CLOUD_SECTION_OPENED` | `section` (`storage`, `uploads`, `sermons`, `team`) | A section opened | ✅ Exists |
| `CLOUD_LOAD_FAILED` | `section`, `error` (status code or `network`) | A section's data didn't load | ✅ Exists |
| `CLOUD_UPLOADS_FILTERED` | `fileType` (`all`, `image`, `video`, `presentation`, `other`) | Uploads narrowed to one type | ✅ Exists |
| `CLOUD_FILE_PREVIEWED` | `fileType` | An upload opened full size, once per opening | ✅ Exists |
| `CLOUD_FILE_PREVIEW_FAILED` | `fileType` | An upload opened but its picture or video didn't load | ✅ Exists |
| `CLOUD_FILE_DELETED` | `fileType` | An upload was deleted for good | ✅ Exists |
| `CLOUD_FILE_DELETE_FAILED` | `fileType`, `error` (`in-use`, status code or `network`) | A delete was refused or failed | ✅ Exists |
| `SERMON_OPENED` | `hasTitle`, `hasPreacher` | A past sermon opened | ✅ Exists |
| `SERMON_TRANSCRIPT_OPENED` | `from` (`button`, `scripture`) | The full transcript opened from the sermon summary, once per visit | ✅ Exists |
| `SERMON_TAGS_CHANGED` | `hasTitle`, `hasPreacher`, `location` | Title or preacher saved | ✅ Exists |

`UPGRADE_PROMPT_SHOWN` fires with `feature: "cloud-storage"`, `location: "cloud"` from "Get more room".

---

## 🧠 Performance
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `MEMORY_SAMPLED` | `window` (`operator`\|`live`), `used_heap_mb`, `total_heap_mb`, `heap_limit_mb`, `minutes_open`, `slide_count`, `live_slide_type` | JS heap of the operator console or projector, sampled 5 minutes after load and then every 15 minutes while the tab is visible. Chromium only (Chrome, Edge, Windows desktop app); nothing is sent from Safari, Firefox or the macOS app. JS heap only: decoded images, video and camera frames are outside it. Sent from `app/plugins/memory-telemetry.client.ts`. | ✅ Added |

---

## 📷 Camera reliability
| Event Name | Properties | Description | Status |
|------------|-----------|-------------|---------|
| `CAMERA_STREAM_FAILED` | `source` (`output`\|`preview`\|`picker`), `state` (`denied`\|`in-use`\|`missing`\|`unsupported`\|`error`), `reason`, `errorName`, `errorMessage`, `deviceLabel`, `hasDeviceId`, `exclusiveCapture` | A camera could not be shown. `reason` is the finer cause: `permission-dismissed`, `permission-denied`, `held-by-other-program`, `start-timeout`, `stale-device`, `no-cameras`, `not-on-this-computer`, `track-ended` (the camera dropped while on), `taken-by-other-page`, `replaced`, `unsupported`, `unknown`. Sent once a minute per window, source, reason and camera, so a retrying projector does not flood it. `deviceLabel` is the camera's hardware name (e.g. a capture card), never a person's name. | ✅ Added (reason) |
| `CAMERA_STREAM_RECOVERED` | `source` (`output`\|`preview`), `state`, `reason`, `attempts`, `msToRecover` | A feed that had failed showed video again. `attempts` counts failures in the incident, `msToRecover` is the time from the first failure. Not sent when the operator switches to a different camera. | ✅ Added |
| `CAMERA_IN_USE_TOAST_SHOWN` | `reason` (`held-by-other-program`, `taken-by-other-page`, ...) | The operator's window told them something else has the camera: another program, or (`taken-by-other-page`) another Cloud of Worship window. Once per camera every 5 minutes. | ✅ Added |
| `CAMERA_IN_USE_RETRY_CLICKED` | `reason`, `feeds` (how many feeds of that camera it restarted) | Operator clicked "Try again" on that toast | ✅ Added |

---

## 👋 Guest mode (trying it without an account)

Every event a guest sends carries the super property `isGuest: true`, so existing events (`NEW_*_SLIDE_CREATED`, live events) split guest vs member. Signing up merges the anonymous guest history into the person. The guest entry toast on sign-in and sign-up is behind the `guest-mode-entry` flag. Each guest gets a made-up alias (e.g. "Joyful Psalmist") kept on the device; when they leave guest mode with an account it is saved as the person property `guestAlias`.

| Event | Properties | Description | Status |
|-------|-----------|-------------|--------|
| `GUEST_MODE_STARTED` | `source` (signup-link, login-link, url, desktop), `platform` | Someone started trying the operator without an account | ✅ Added |
| `GUEST_SLIDE_WENT_LIVE` | `slideType` | A guest's slide reached the screen (first per session) | ✅ Added |
| `GUEST_NUDGE_SHOWN` | `nudge` (first-live, ten-slides, welcome-back, checklist-done) | A one-time invitation to sign up appeared | ✅ Added |
| `GUEST_RETURNED` | `daysSinceStart` | A guest came back on a later day | ✅ Added |
| `GUEST_SIGNUP_PROMPT_SHOWN` | `reason`, `feature` | A guest reached something that needs an account | ✅ Added |
| `GUEST_SIGNUP_PROMPT_ANSWERED` | `reason`, `choice` (signup, login, later) | How they answered it | ✅ Added |
| `GUEST_WORK_MIGRATED` | `schedules`, `slides` | Guest work moved into the new church after sign-in | ✅ Added |
| `GUEST_WORK_MIGRATION_FAILED` | `step`, `error`, `moved` | Moving guest work failed (kept on the device, Retry offered) | ✅ Added |

## ✉️ Email nudges (sent from n8n, not the app)

These come from the n8n nudge workflows when they post a draft for review. They set the person property that makes every nudge workflow skip someone for 7 days.

| Event | Properties | Description | Status |
|-------|-----------|-------------|--------|
| `EMAIL_NUDGE_SENT` | `campaign`, sets `last_nudge_at`, `last_nudge_campaign`, `nudge_cooling_off: yes` | n8n sent a nudge email through Brevo (`no-first-slide`, `lapsed-live`) | ✅ Added |
| `EMAIL_NUDGE_DRAFTED` | `campaign`, sets the same properties | Legacy: sent while the nudges were review-only (until 2026-12-13) | ✅ Added |
| `EMAIL_NUDGE_COOLOFF_ENDED` | `campaign`, sets `nudge_cooling_off: no` | 7 days after a draft, the person can be nudged again | ✅ Added |

## 📊 Legend
- ✅ **Exists**: Event is already implemented in codebase
- ✅ **Added**: Event added during this tracking improvement session
- ⚠️ **Missing**: Event should be added for comprehensive tracking

---

## 🎯 Priority Implementation (Next Steps)

### High Priority (Core User Journey)
1. `LIVE_SESSION_STARTED` / `LIVE_SESSION_ENDED` - Track actual service usage
2. `SLIDE_EDITED` - Monitor content modification patterns
3. `MEDIA_UPLOADED` - Track media library usage
4. `SLIDES_EXPORTED` / `SLIDES_IMPORTED` - Measure migration/export behavior
5. `REMOTE_SLIDE_CHANGED` - Track remote control effectiveness

### Medium Priority (Engagement Metrics)
6. `LIBRARY_SLIDE_LOADED` / `LIBRARY_SONG_LOADED` - Library re-use patterns
7. `NEW_TEMPLATE_SLIDE_CREATED` - Template feature adoption
8. `HYMN_SEARCH_PERFORMED` / `SONG_LYRICS_SEARCH_PERFORMED` - Search behavior
9. `SCHEDULE_DELETED` / `SCHEDULE_RENAMED` - Schedule management patterns
10. `SLIDE_BACKGROUND_CHANGED` - Customization depth

### Lower Priority (Nice to Have)
11. `SUBSCRIPTION_CANCELLED` / `SUBSCRIPTION_RENEWED` - Revenue analytics
12. `SLIDE_EDITING_CONFLICT` - Collaboration friction points
13. `ALERT_REMOVED` / `OVERLAY_APPLIED` - Advanced feature usage
14. `CUSTOM_VERSE_ORDER_APPLIED` - Power user behaviors

