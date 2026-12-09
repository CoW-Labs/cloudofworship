// The Christmas lights template's art, in one place for both of its users:
// `scripts/build-template-backgrounds.mjs` paints the still pictures from it,
// and the projector's `TemplateMotion` draws the glows that switch on and off.
// Plain JavaScript so the Node script can import it without a build step.
//
// Everything sits on the 160 x 90 grid the backgrounds use. The wire, the
// unlit bulbs and the star are part of the still background; only the glows
// change, three groups of them in turn, so a chase costs three layers.

const SAG_A = { p0: [-6, 3], c: [37, 34], p1: [80, 9] }
const SAG_B = { p0: [80, 9], c: [123, 34], p1: [166, 3] }
const FAIRY_A = { p0: [-6, 0.5], c: [40, 17], p1: [80, 2] }
const FAIRY_B = { p0: [80, 2], c: [120, 17], p1: [166, 0.5] }

/** Lit and unlit glass, in turn along the strand. */
const BULBS = [
  ["#ff5a4e", "#5e1a17"],
  ["#ffcf5a", "#5e4616"],
  ["#4be38f", "#164a2e"],
  ["#64b1ff", "#18335e"],
  ["#fff3d1", "#575141"],
]

export const LIGHTS_GROUPS = 3

const r2 = (n) => Math.round(n * 100) / 100

const at = ({ p0, c, p1 }, t) => {
  const u = 1 - t
  return [
    u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0],
    u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1],
  ]
}
const slope = ({ p0, c, p1 }, t) => {
  const dx = 2 * (1 - t) * (c[0] - p0[0]) + 2 * t * (p1[0] - c[0])
  const dy = 2 * (1 - t) * (c[1] - p0[1]) + 2 * t * (p1[1] - c[1])
  return (Math.atan2(dy, dx) * 180) / Math.PI
}
const curve = (a, b) =>
  `M${a.p0} Q${a.c} ${a.p1} Q${b.c} ${b.p1}`

/** Ten bulbs on each swag, hanging almost straight down from the wire. */
const bulbs = [SAG_A, SAG_B].flatMap((sag, s) =>
  Array.from({ length: 10 }, (_, i) => {
    const t = (i + 0.5) / 10
    const [x, y] = at(sag, t)
    // Gravity wins over the wire's angle, mostly.
    const tilt = slope(sag, t) * 0.3
    const rad = (tilt * Math.PI) / 180
    const n = s * 10 + i
    return {
      x: r2(x),
      y: r2(y),
      tilt: r2(tilt),
      // The middle of the glass, where its glow comes from.
      cx: r2(x - Math.sin(rad) * 2.9),
      cy: r2(y + Math.cos(rad) * 2.9),
      color: n % BULBS.length,
      group: n % LIGHTS_GROUPS,
    }
  })
)

const fairies = [FAIRY_A, FAIRY_B].flatMap((sag) =>
  Array.from({ length: 14 }, (_, i) => at(sag, (i + 0.5) / 14).map(r2))
)

const glass = (b, fill) =>
  `<g transform="translate(${b.x} ${b.y}) rotate(${b.tilt})"><ellipse cy="2.9" rx="1.35" ry="2" fill="${fill}"/></g>`

const STAR =
  "M80 3.4L81.06 6.54 84.38 6.57 81.72 8.56 82.72 11.73 80 9.8 77.28 11.73 78.28 8.56 75.62 6.57 78.94 6.54Z"

/** The parts that never move: wire, sockets, unlit glass, the star. */
export const lightsStill = () => {
  const sockets = bulbs
    .map(
      (b) =>
        `<g transform="translate(${b.x} ${b.y}) rotate(${b.tilt})"><rect x="-.75" y="-.45" width="1.5" height="1.7" rx=".35" fill="#24382c"/><ellipse cy="2.9" rx="1.35" ry="2" fill="${BULBS[b.color][1]}"/><ellipse cx="-.45" cy="2.3" rx=".3" ry=".65" fill="#fff" opacity=".22"/></g>`
    )
    .join("")
  return `<path d="${curve(FAIRY_A, FAIRY_B)}" fill="none" stroke="#3a4a3f" stroke-width=".18"/>
<g fill="#fff3d1" opacity=".28">${fairies.map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".32"/>`).join("")}</g>
<path d="${curve(SAG_A, SAG_B)}" fill="none" stroke="#24382c" stroke-width=".4"/>${sockets}
<path d="${STAR}" fill="#ffd76a"/>`
}

/**
 * One group of glows: a soft halo and lit glass for every third bulb. `id`
 * keeps gradient ids apart when several layers share a page.
 */
export const lightsGlow = (group, id = "g") => {
  const own = bulbs.filter((b) => group === "all" || b.group === group)
  const used = [...new Set(own.map((b) => b.color))]
  const defs = used
    .map(
      (c) =>
        `<radialGradient id="${id}${c}"><stop offset="0" stop-color="${BULBS[c][0]}" stop-opacity=".62"/><stop offset=".35" stop-color="${BULBS[c][0]}" stop-opacity=".2"/><stop offset="1" stop-color="${BULBS[c][0]}" stop-opacity="0"/></radialGradient>`
    )
    .join("")
  return `<defs>${defs}</defs>${own.map((b) => `<circle cx="${b.cx}" cy="${b.cy}" r="7" fill="url(#${id}${b.color})"/>`).join("")}${own.map((b) => glass(b, BULBS[b.color][0])).join("")}<g fill="#fff" opacity=".7">${own.map((b) => `<ellipse cx="${r2(b.cx - 0.45)}" cy="${r2(b.cy - 0.6)}" rx=".3" ry=".65"/>`).join("")}</g>`
}

/** Fairy lights, in two sets that twinkle out of step. */
export const lightsFairy = (set) =>
  `<g fill="#fff3d1">${fairies
    .filter((_, i) => set === "all" || i % 2 === set)
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.2" fill="#ffd98a" opacity=".07"/><circle cx="${x}" cy="${y}" r=".36"/>`)
    .join("")}</g>`

/** Out-of-focus lights low on the slide, in two sets that drift apart. */
const BOKEH = [
  // x, y, r, colour, opacity, set
  [14, 76, 9, "#ffb547", 0.22, 0],
  [44, 84, 6, "#ff5a4e", 0.16, 1],
  [70, 79, 4.5, "#fff3d1", 0.14, 0],
  [98, 85, 7, "#4be38f", 0.12, 1],
  [124, 77, 8, "#ffcf5a", 0.18, 0],
  [148, 84, 6.5, "#ff5a4e", 0.16, 1],
  [32, 66, 3.5, "#fff3d1", 0.12, 1],
  [138, 64, 3, "#ffcf5a", 0.14, 0],
]
export const lightsBokeh = (set, id = "b") => {
  const own = BOKEH.filter((b) => set === "all" || b[5] === set)
  return `<defs>${own
    .map(
      ([, , , c, o], i) =>
        `<radialGradient id="${id}${i}"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset=".7" stop-color="${c}" stop-opacity="${r2(o * 0.8)}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`
    )
    .join("")}</defs>${own.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id}${i})"/>`).join("")}`
}

/** The night behind it all: plum overhead, evergreen below, warm light low. */
export const lightsSky = () =>
  `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0c22"/><stop offset=".55" stop-color="#0b1a22"/><stop offset="1" stop-color="#0a2219"/></linearGradient><radialGradient id="warm" cx=".5" cy="1.15" r=".75"><stop offset="0" stop-color="#ffaa46" stop-opacity=".26"/><stop offset=".5" stop-color="#b8541e" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><radialGradient id="star"><stop offset="0" stop-color="#ffd76a" stop-opacity=".45"/><stop offset="1" stop-color="#ffd76a" stop-opacity="0"/></radialGradient></defs>
<rect width="160" height="90" fill="url(#sky)"/><rect width="160" height="90" fill="url(#warm)"/><circle cx="80" cy="8" r="10" fill="url(#star)"/>`
