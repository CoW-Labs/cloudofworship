// A signed-in Grace Chapel session for the real Cloud of Worship app (the Pillar build),
// served by `nuxt dev` on localhost:3000. Every API call is answered here, and Pillar's
// replies are fed in by the capture script one event at a time, through the app's own
// stream reader, so the panel draws each step exactly as it does for a church.
// Nothing reaches the real API.
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const now = new Date("2026-12-12T23:48:00Z").toISOString()
const C = "c1", S = "s1"
const person = (id, fullname, email) => ({ _id: id, fullname, email, role: "admin", avatar: "", theme: "light", createdAt: now, updatedAt: now, churchId: C, emailVerified: true, subscription: { plan: "teams", startDate: now, endDate: null } })
const TEAM = [person("u1", "Ada Okafor", "ada@example.com"), person("u2", "Pastor Sam", "sam@example.com"), person("u3", "Tobi Lead", "tobi@example.com")]
const user = TEAM[0]
const church = { _id: C, name: "Grace Chapel", type: "church", address: "", pastor: "", createdAt: now, updatedAt: now, users: TEAM, userIds: TEAM.map(u => u._id), subscriptionPlan: "teams", trialEligible: false }
export const schedule = { _id: S, name: "Sunday Service, Dec 14", authorId: "u1", editorIds: TEAM, churchId: C, lastUpdated: now, createdAt: now, updatedAt: now }

const img = n => `https://images.unsplash.com/${n}?w=1280&q=70`
export const BG = [img("photo-1470225620780-dba8ba36b745"), img("photo-1509440159596-0249088772ff"), img("photo-1512389142860-9c449e58a543")]
const slide = (i, type, layout, name, contents, bg, extra = {}) => ({ _id: `sl${i}`, id: `sl${i}`, index: i, name, type, layout, userId: "u1", churchId: C, scheduleId: S, contents, backgroundType: "image", background: bg, saved: true, customName: true, createdAt: now, updatedAt: now, ...extra })
// Saturday night: the schedule has only its bookends.
export const SLIDES = [
  slide(0, "text", "heading-and-subtitle", "Welcome", ["Welcome to Grace Chapel", "We are glad you are here"], BG[0]),
  slide(1, "text", "heading-and-subtitle", "Announcements", ["Youth night", "Friday, 6pm in the main hall"], BG[1]),
]

// Pillar's own endpoints; the rest of the API answers with the sample church.
const PILLAR = { apply: null }
export const setApply = result => { PILLAR.apply = result }
function answer(url, method) {
  const p = new URL(url).pathname.replace(/^\/api\/v1/, "")
  if (p === "/pillar/chats" && method === "POST") return [201, { chatId: "ch1" }]
  if (/^\/pillar\/drafts\/[^/]+\/apply$/.test(p)) return [200, PILLAR.apply]
  if (/^\/pillar\/drafts\/[^/]+\/complete$/.test(p)) return [200, { status: "applied" }]
  if (p === "/user/auth") return [200, user]
  if (p === `/church/${C}`) return [200, church]
  if (p === `/church/${C}/schedules`) return [200, method === "GET" ? [schedule] : schedule]
  if (p === `/church/${C}/schedules/${S}/slides`) return [200, method === "GET" ? SLIDES : {}]
  if (p === "/app-config/info") return [200, { paywallEnabled: false }]
  return [200, method === "GET" ? [] : {}]
}

// Pillar's reply stream: the page's fetch for a chat message gets a stream that the
// capture script writes to with window.__pillar(event) and closes with window.__pillarEnd().
const streamHook = () => {
  const realFetch = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input.url
    if (/\/pillar\/chats\/[^/]+\/messages$/.test(url)) {
      const enc = new TextEncoder()
      const body = new ReadableStream({
        start(ctl) {
          window.__pillar = ev => ctl.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`))
          window.__pillarEnd = () => { ctl.enqueue(enc.encode(`data: {"type":"done"}\n\n`)); ctl.close() }
        },
      })
      return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }))
    }
    return realFetch(input, init)
  }
}

export async function openSession({ width = 390, height = 844, scale = 3, mobile = true } = {}) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile })
  await ctx.addCookies([{ name: "token", value: "demo", domain: "localhost", path: "/" }])
  await ctx.addInitScript(([u, c]) => {
    // One-time feature intros would cover the panel; this church has seen them.
    localStorage.setItem("cow_seen_feature_intros", JSON.stringify(["free-layout"]))
    if (!localStorage.getItem("auth")) localStorage.setItem("auth", JSON.stringify({ user: u, church: c, token: "demo", planVerifiedAt: Date.now() }))
  }, [user, church])
  await ctx.addInitScript(streamHook)
  // The API and analytics are answered locally; images and icons load as usual.
  await ctx.route(u => /cloudofworship\.com$/.test(u.hostname) && u.hostname.startsWith("api") || /posthog|googletagmanager|google-analytics|socket/.test(u.hostname), async route => {
    const r = route.request()
    const [status, body] = answer(r.url(), r.method())
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body ?? {}) })
  })
  const page = await ctx.newPage()
  await page.goto("http://localhost:3000/", { waitUntil: "domcontentloaded" })
  for (let i = 0; i < 40 && await page.locator(".loading-ctn").count(); i++) await page.waitForTimeout(3000)
  await page.waitForTimeout(4000)
  return { browser, page }
}
