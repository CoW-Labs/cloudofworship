// A signed-in Grace Chapel session for the real Cloud of Worship app, served by `nuxt dev`.
// Every call to the API is answered here, so the control center renders the sample
// church's schedule exactly as the app draws it. Nothing reaches the real API.
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const now = new Date("2026-12-10T09:00:00Z").toISOString()
const C = "c1", S = "s1"
const person = (id, fullname, email) => ({ _id: id, fullname, email, role: "admin", avatar: "", theme: "light", createdAt: now, updatedAt: now, churchId: C, emailVerified: true, subscription: { plan: "teams", startDate: now, endDate: null } })
export const TEAM = [person("u1", "Lanre Olu", "lanre@example.com"), person("u2", "Favour Ade", "favour@example.com"), person("u3", "Tolu Bello", "tolu@example.com"), person("u4", "Inioluwa Ojo", "ini@example.com")]
const user = TEAM[0]
const church = { _id: C, name: "Grace Chapel", type: "church", address: "", pastor: "", createdAt: now, updatedAt: now, users: TEAM, userIds: TEAM.map(u => u._id), subscriptionPlan: "teams", trialEligible: false }
const schedule = { _id: S, name: "Sunday Service, Dec 14", authorId: "u1", editorIds: TEAM, churchId: C, lastUpdated: now, createdAt: now, updatedAt: now }

const img = n => `https://images.unsplash.com/${n}?w=1280&q=70`
const slide = (i, type, layout, name, contents, bg, extra = {}) => ({ _id: `sl${i}`, id: `sl${i}`, index: i, name, type, layout, userId: "u1", churchId: C, scheduleId: S, contents, backgroundType: "image", background: bg, saved: true, customName: true, createdAt: now, updatedAt: now, ...extra })
export const SLIDES = [
  slide(0, "text", "heading-and-subtitle", "Welcome", ["Welcome to Grace Chapel", "We are glad you are here"], img("photo-1470225620780-dba8ba36b745")),
  slide(1, "song", "full-text", "Way Maker", ["You are here, moving in our midst\nI worship You, I worship You"], img("photo-1509440159596-0249088772ff"), { title: "Way Maker" }),
  slide(2, "song", "full-text", "Amazing Grace", ["Amazing grace, how sweet the sound\nThat saved a wretch like me"], img("photo-1512389142860-9c449e58a543"), { title: "Amazing Grace" }),
  slide(3, "bible", "bible", "Psalm 119:105", ["Thy word is a lamp unto my feet, and a light unto my path.", "Psalm 119:105 (KJV)"], img("photo-1470225620780-dba8ba36b745"), { title: "Psalm 119:105" }),
  slide(4, "text", "heading-and-subtitle", "Announcements", ["Youth night", "Friday, 6pm in the main hall"], img("photo-1509440159596-0249088772ff")),
  slide(5, "song", "full-text", "Goodness of God", ["I love You, Lord"], img("photo-1512389142860-9c449e58a543"), { title: "Goodness of God" }),
]

function answer(url, method) {
  const p = new URL(url).pathname.replace(/^\/api\/v1/, "")
  if (p === "/user/auth") return user
  if (p === `/church/${C}`) return church
  if (p === `/church/${C}/schedules`) return method === "GET" ? [schedule] : schedule
  if (p === `/church/${C}/schedules/${S}/slides`) return method === "GET" ? SLIDES : {}
  if (p === "/app-config/info") return { paywallEnabled: false }
  if (p.startsWith(`/church/${C}/usage`)) return {}
  return method === "GET" ? [] : {}
}

export async function openSession({ width = 1600, height = 900, scale = 1 } = {}) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })
  await ctx.addCookies([{ name: "token", value: "demo", domain: "localhost", path: "/" }])
  await ctx.addInitScript(([u, c]) => {
    if (!localStorage.getItem("auth")) localStorage.setItem("auth", JSON.stringify({ user: u, church: c, token: "demo", planVerifiedAt: Date.now() }))
  }, [user, church])
  // The API and analytics are answered locally; images and icons load as usual.
  await ctx.route(u => /cloudofworship\.com$/.test(u.hostname) && u.hostname.startsWith("api") || /posthog|googletagmanager|google-analytics|socket/.test(u.hostname), async route => {
    const r = route.request()
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer(r.url(), r.method())) })
  })
  const page = await ctx.newPage()
  await page.goto("http://localhost:3000/", { waitUntil: "domcontentloaded" })
  for (let i = 0; i < 40 && await page.locator(".loading-ctn").count(); i++) await page.waitForTimeout(3000)
  await page.waitForTimeout(4000)
  return { browser, page }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { browser, page } = await openSession()
  await page.screenshot({ path: process.argv[2] || "probe.png" })
  await browser.close()
}
