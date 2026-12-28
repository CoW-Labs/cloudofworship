# Camera slides on the livestream link

Plan, December 2026. Not built yet.

## The problem

`/livestream/:code` shows a grey "Camera is live" card for a camera slide. The camera is plugged into the church's computer, so a viewer's browser has nothing to open. Peer to peer (`useCameraShare`) tops out at 1 or 2 viewers per computer, so it can't serve a public link.

## The approach

The projector window sends the camera **once** to a WebRTC relay (an SFU). Every livestream viewer pulls it from the relay. The church's upload is one stream whatever the audience size.

```
camera ── /live window ──(1 upload)──▶ Cloudflare Realtime SFU ──▶ viewer 1
                 │                            ▲                 ──▶ viewer 2
                 └── REST: publish ──▶ API ───┘ (holds the secret) ──▶ viewer N
```

Slides keep arriving over the socket as HTML, as today. Only the camera layer becomes video, so slides stay sharp and cost nothing. WebRTC keeps the camera about half a second behind the slide change; HLS would be 5 to 20 seconds behind.

### Provider: Cloudflare Realtime SFU

- $0.05 per GB delivered, with the first 1,000 GB each month free (shared with Cloudflare TURN). Upload into the SFU isn't billed.
- We already run on Cloudflare, and the plugin is connected.
- The SFU has no rooms: every push and pull is an API call made with a secret. That suits us, because the API makes every call, so the API is also where the paywall is enforced.
- LiveKit Cloud was the alternative: about $0.10 to $0.12 per GB with a smaller allowance, and an SDK to bundle.

Rough cost: a 720p feed is about 0.7 GB per viewer per hour. 100 viewers for a 90 minute service is about 100 GB, roughly $5, and the free 1 TB covers about 10 such services a month across all churches.

## How it works

### 1. Publish (the `/live` window)

- **Who sends.** The main output window, the one with `camera-mode="capture"`. It already holds the camera through `useCameraStream().acquire()`, so it sends that same `MediaStream`. It never opens a second capture, because on Safari's engine and the macOS app a second capture would mute the projector (`cameraCaptureIsExclusive`). A slides-only output never sends.
- **When.** Only while the livestream link has viewers, the setting is on, and a camera slide is live or about to go live (the existing camera prewarm). It stops 20 seconds after the camera leaves the screen, matching `CAMERA_RELEASE_GRACE_MS`, so quickly toggling back doesn't reconnect.
- **How.** `/live` has no socket, only REST and BroadcastChannel. It calls the API with the church's token:
  - `POST /livestream/camera/publish { scheduleId, sdpOffer, trackName }` returns an SDP answer.
  - `DELETE /livestream/camera/publish` when it stops.
- **Viewer count.** The API sends `livestream-viewers { count }` to the operator room when someone joins or leaves the viewer room. The operator window forwards it to `/live` over the existing broadcast channel.
- **Encoding.** One 720p30 track at about 1.5 Mbps, scaled from the capture with `scaleResolutionDownBy`. Add simulcast (720p plus 360p) for weak viewer connections if Cloudflare's SFU supports it for our flow. Check that before building; otherwise ship 720p only.
- **Pairs.** A camera inside a slide pair is the same track; the viewer draws the pair's layout.
- **One sender per schedule.** The API keeps one live publish per schedule. A new publish replaces the old one, so a reload or a second computer can't leave two running.

### 2. Broker (worshipcloud-api)

- **New module** `src/modules/livestreamCamera/`, a thin client for the Cloudflare Realtime API (create session, push tracks, pull tracks, renegotiate, close). The secret `CLOUDFLARE_REALTIME_APP_TOKEN` and the app id stay on the server.
- **Publish route.** Requires an authenticated member of the schedule's church (reuse `authorizeLiveControlSocket` logic) and a Teams plan from `church.subscriptionPlan`. It stores `{ scheduleId, cfSessionId, trackName, startedAt }` in memory, with Redis if the API runs on more than one instance.
- **Pull route** `POST /livestream/:code/camera/pull`. Public, but it runs the same `checkPublicViewerAccess` as the socket gate, so the 10 free sessions a month and Teams rules carry over unchanged. It creates a viewer session pulling the publisher's track and returns the SDP offer. A matching `PUT` takes the viewer's answer.
- **Socket.** Emit `livestream-camera { state: "on" | "off" }` to the viewer room when a publish starts or stops, so viewers connect only when there is something to pull.
- **Guards.**
  - Rate limit the pull route per IP (the existing `rate-limiter.js`).
  - Cap pulls per schedule at 300 to bound a bad day's cost.
  - Fail open on any API error: viewers just see the placeholder. Never touch the projector.
- **Tests** next to `planGate.test.js`: gate refusal, quota, one publisher per schedule, cap reached.

### 3. View (`/livestream/:code`)

- **New camera mode `relay`.** `LiveProjectionOnly` and `LivePairProjection` already switch on `cameraMode`. The livestream page passes `relay`, and `CameraFeed` gets a third source next to local and teammate:
  - On `livestream-camera: on`, pull, attach the track to the existing `<video>`, and keep it while the camera is on screen.
  - On `off`, or when the camera slide leaves, close the connection, so nothing is billed while no camera is showing.
  - Until the first frame arrives, or on any failure, show the current placeholder, so the page never gets worse than today.
- **Mirror, fit and effects.** The viewer draws these locally, as it does for a teammate's feed, so the sender sends the plain camera.
- **ICE.** Cloudflare's anycast edge works for most networks. Add Cloudflare TURN (same free allowance) for viewers on strict networks.
- **Video only in v1.** The camera mic stays opt-in on the projector, and the livestream page's audio is out of scope.

### 4. Operator setting

- A **"Show camera on livestream link"** toggle sits beside the livestream link copy button. It is off by default, so no church uses upload bandwidth it didn't ask for.
- **Teams only.** Add `livestream-camera` to `ACTION_TIER_MAP`. The toggle calls `requireFeatureAccess`, and the API enforces the plan anyway.
- **Live status.** A small "Sending to 12 viewers" line, from the forwarded viewer count, so the operator knows it's live.
- **Lite mode** (Performance settings) turns sending off by default on low-end machines.

## Performance contract

The projector must never drop frames for this.

| Where | Budget | How we check |
|---|---|---|
| `/live` window | One extra 720p30 encode, hardware where available. Projector stays at its current fps; CPU rise under 10% on a 4-thread laptop | Measure with the fake camera recipe (`reference-pair-swap-testing`), Chrome's `webrtc-internals` for encoder and fps |
| `/live` window | No second camera capture, no new render loop | Code review: same `MediaStream` from `acquire()` |
| Viewer page | One video decode, zero work while no camera is on screen | Connection closed on `off` |
| Church upload | About 1.5 Mbps, only while viewers exist and a camera is up | Viewer-count gating |

## Analytics (PostHog)

Check `docs/POSTHOG_TRACKING_EVENTS.md` for reuse first, then add:

| Event | Properties | Meaning |
|---|---|---|
| `LIVESTREAM_CAMERA_SETTING_CHANGED` | `on` | Operator turned the toggle on or off |
| `LIVESTREAM_CAMERA_PUBLISHED` | `resolution`, `viewerCount` | The camera reached the relay |
| `LIVESTREAM_CAMERA_PUBLISH_FAILED` | `reason` | Sending failed (`plan`, `network`, `relay`, `camera`) |
| `LIVESTREAM_CAMERA_VIEWED` | `msToFirstFrame` | A viewer saw the real camera |
| `LIVESTREAM_CAMERA_VIEW_FAILED` | `reason` | A viewer fell back to the placeholder |

The gated toggle also emits the existing `TEAMS_FEATURE_PREVIEWED` / `TEAMS_FEATURE_BLOCKED` through `useSubscription`.

## Build order

1. **API broker**: Cloudflare client, publish and pull routes, socket events, guards, tests. Commit to `develop`.
2. **Publisher** in `/live`, plus the viewer-count forwarding from the operator window.
3. **Viewer** `relay` mode in `CameraFeed`.
4. **Toggle**, gating, events, user guide line.
5. **Staging**: two computers, a phone on mobile data and an OBS browser source. Measure the performance table, then confirm the events on staging.

For a staged rollout, a staff-only PostHog flag may hide the toggle until step 5 passes. The paywall stays with the API, never the flag.

## Open questions

1. With several outputs, should the main output always send, or should the operator pick one?
2. Should the free tier get camera on its 10 livestream sessions a month, or stay placeholder-only?
3. Does Cloudflare's SFU support simulcast for this flow? Check before step 2.
4. Is the API one instance or several? That decides between memory and Redis for the publish table.

## Sources

- [Cloudflare Realtime SFU pricing](https://developers.cloudflare.com/realtime/sfu/pricing)
- [LiveKit Cloud pricing](https://livekit.io/pricing)
