/**
 * Generates the NSIS installer bitmaps from brand assets already in the repo.
 *
 * npm install --prefix src-tauri/installer --no-save fontkit@2.0.4
 * Run from the repo root:  node src-tauri/installer/generate-assets.mjs
 *
 * NSIS/MUI2 will only load uncompressed 24-bit BMPs, so we render with sharp and
 * write the BMP container by hand rather than trusting a converter to drop alpha.
 */
import { openSync } from "fontkit"
import sharp from "sharp"
import { readFileSync, writeFileSync, copyFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..")
const SCREENSHOTS = join(HERE, "screenshots")
const LOGO_VUE = join(ROOT, "app", "components", "svgs", "CoWLogo.vue")

const BG = { r: 0x0b, g: 0x11, b: 0x20 } // matches .auth-layout dark background
const PURPLE = "#A855F7"

/* ---------- brand lockup, lifted straight from the Vue component ---------- */

function logoSvg(width) {
  const src = readFileSync(LOGO_VUE, "utf8")
  const paths = [...src.matchAll(/<path\s+d="([^"]+)"/g)].map((m) => m[1])
  if (paths.length < 2) {
    throw new Error(`expected 2 paths in CoWLogo.vue, found ${paths.length}`)
  }
  const [mark, wordmark] = paths
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${Math.round(
      (width * 63) / 295,
    )}" viewBox="0 0 295 63">
       <path d="${mark}" fill="${PURPLE}"/>
       <path d="${wordmark}" fill="#FFFFFF"/>
     </svg>`,
  )
}

/* ---------- 24-bit BI_RGB BMP writer ---------- */

function writeBmp24(path, rgb, W, H) {
  const rowSize = Math.ceil((W * 3) / 4) * 4
  const pixels = rowSize * H
  const buf = Buffer.alloc(54 + pixels)

  buf.write("BM", 0)
  buf.writeUInt32LE(54 + pixels, 2)
  buf.writeUInt32LE(54, 10)
  buf.writeUInt32LE(40, 14)
  buf.writeInt32LE(W, 18)
  buf.writeInt32LE(H, 22) // positive => bottom-up rows
  buf.writeUInt16LE(1, 26)
  buf.writeUInt16LE(24, 28)
  buf.writeUInt32LE(0, 30) // BI_RGB, uncompressed
  buf.writeUInt32LE(pixels, 34)
  buf.writeInt32LE(2835, 38)
  buf.writeInt32LE(2835, 42)

  for (let y = 0; y < H; y++) {
    const src = (H - 1 - y) * W * 3
    const dst = 54 + y * rowSize
    for (let x = 0; x < W; x++) {
      buf[dst + x * 3] = rgb[src + x * 3 + 2] // B
      buf[dst + x * 3 + 1] = rgb[src + x * 3 + 1] // G
      buf[dst + x * 3 + 2] = rgb[src + x * 3] // R
    }
  }
  writeFileSync(path, buf)
  console.log(`  ${path.replace(ROOT + "/", "")}  ${W}x${H}  ${buf.length} bytes`)
}

async function flatten(W, H, layers, out) {
  const { data } = await sharp({
    create: { width: W, height: H, channels: 3, background: BG },
  })
    .composite(layers)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  writeBmp24(join(HERE, out), data, W, H)
}

// Convert the bundled brand fonts to outlines at build time. No fonts or
// browser runtime need to be installed on the user's machine.
const display = openSync(join(ROOT, "public/fonts/BricolageGrotesque48ptCondensed-ExtraBold.woff2"))
const geist = openSync(join(ROOT, "public/fonts/Geist-latin.woff2"))
const SCALES = [100, 125, 150, 200]

function line(font, text, size, x, y, fill, centered = false) {
  const run = font.layout(text)
  const scale = size / font.unitsPerEm
  let pen = centered ? -run.advanceWidth / 2 : 0
  const paths = run.glyphs.map((glyph, i) => {
    const pos = run.positions[i]
    const path = `<path transform="translate(${pen + pos.xOffset} ${pos.yOffset})" d="${glyph.path.toSVG()}"/>`
    pen += pos.xAdvance
    return path
  })
  return `<g fill="${fill}" transform="translate(${x} ${y}) scale(${scale} ${-scale})">${paths.join("")}</g>`
}

const scenes = [
  [
    "welcome",
    "Teamwork",
    "Plan Sunday’s",
    "service together.",
    "Edit the same slides with",
    "your team in real time.",
  ],
  ["bible", "Bible", "Find the", "verse.", "Show a passage as", "you read it aloud."],
  ["songs", "Songs", "Find the", "right song.", "Find songs and hymns,", "even with a typo."],
  ["service", "Service order", "Set the", "order.", "Arrange songs, readings", "and slides in advance."],
  ["offline", "Offline", "Keep going", "offline.", "Present your saved slides", "even when the Wi-Fi drops."],
  ["voice", "Transcription", "Speak the", "reference.", "Say a verse reference", "to see it on screen."],
  ["stream", "Livestream", "Go live with", "your slides.", "Show your camera and", "slides in one stream."],
]

const accents = {
  welcome: "#8440eb",
  bible: "#139fc9",
  songs: "#9251ef",
  service: "#ef7058",
  offline: "#397df5",
  voice: "#13b39e",
  stream: "#d3449e",
}

function badge(x, y, w, text, color = "#25233c", ink = "white") {
  return `<g transform="translate(${x} ${y})"><rect width="${w}" height="22" rx="11" fill="${color}"/>${line(geist, text, 11, w / 2, 15, ink, true)}</g>`
}

function cursor(x, y, name, color) {
  return `<g transform="translate(${x} ${y})"><path d="M0 0L6 19L10 11L20 9Z" fill="${color}" stroke="#0b1120"/>${badge(11, 12, 56, name, color, "#050916")}</g>`
}
function svg(w, h, s, contents) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * s)}" height="${Math.round(h * s)}" viewBox="0 0 ${w} ${h}">${contents}</svg>`,
  )
}

async function welcome(scale) {
  const s = scale / 100
  for (const [index, [stem, , first, second, intro, detail]] of scenes.entries()) {
    const width = stem === "service" ? 192 : 248
    const height = stem === "service" ? 144 : 139
    const accent = accents[stem]
    const center = `${width / 2} ${height / 2}`
    const screenshot = await sharp(join(SCREENSHOTS, stem + ".webp"))
      .resize(width * 2, height * 2)
      .png()
      .toBuffer()
    if (scale === 100) {
      const dots = scenes
        .map((_, i) => {
          const x = 75 + (i - (scenes.length - 1) / 2) * 16
          return i === index
            ? `<rect x="${x - 7}" y="10" width="14" height="8" rx="4" fill="#c599ff"/>`
            : `<circle cx="${x}" cy="14" r="3.5" fill="#65728c"/>`
        })
        .join("")
      await flatten(300, 56, [{ input: svg(150, 28, 2, dots) }], `label-${stem}.bmp`)
    }
    const art = svg(
      499,
      202,
      s,
      `
      <defs>
        <radialGradient id="glow">
          <stop stop-color="${accent}" stop-opacity=".9"/>
          <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
        </radialGradient>
        <clipPath id="card"><rect width="${width}" height="${height}" rx="11"/></clipPath>
      </defs>
      <ellipse cx="353" cy="101" rx="192" ry="101" fill="url(#glow)"/>
      <g transform="translate(${353 - width / 2} ${101 - height / 2})">
        <rect width="${width}" height="${height}" rx="11" fill="${accent}" opacity=".6" transform="rotate(10 ${center})"/>
        <rect width="${width}" height="${height}" rx="11" fill="${accent}" stroke="white" stroke-opacity=".32" transform="rotate(3 ${center})"/>
        <g transform="rotate(-6 ${center})" clip-path="url(#card)">
          <image xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="data:image/png;base64,${screenshot.toString("base64")}" width="${width}" height="${height}"/>
          <rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="11" stroke="white" stroke-opacity=".46" fill="none"/>
        </g>
      </g>
      ${stem === "welcome" ? cursor(241, 51, "James", "#528bfe") + cursor(391, 128, "Sarah", "#f1c778") : ""}
      ${line(display, first, stem === "welcome" ? 30 : 34, 24, 70, "white")}
      ${line(display, second, stem === "welcome" ? 30 : 34, 24, 101, "#c599ff")}
      ${line(geist, intro, 13, 25, 132, "#cbd5e1")}
      ${line(geist, detail, 13, 25, 150, "#cbd5e1")}
    `,
    )
    await flatten(Math.round(499 * s), Math.round(202 * s), [{ input: art }], `${stem}-${scale}.bmp`)
  }
}

/* ---------- header strip shown on the progress page ---------- */

async function header(scale) {
  const s = scale / 100
  const W = Math.round(150 * s)
  const H = Math.round(57 * s)
  const logoW = Math.round(116 * s)
  const logo = logoSvg(logoW)
  const logoH = Math.round((logoW * 63) / 295)
  await flatten(
    W,
    H,
    [{ input: logo, left: Math.round((W - logoW) / 2), top: Math.round((H - logoH) / 2) }],
    `header-${scale}.bmp`,
  )
}

console.log("Generating NSIS installer bitmaps...")
for (const scale of SCALES) {
  await welcome(scale)
  await header(scale)
}
// tauri.conf.json points MUI at the 100% files under their plain names.
copyFileSync(join(HERE, "welcome-100.bmp"), join(HERE, "welcome.bmp"))
copyFileSync(join(HERE, "header-100.bmp"), join(HERE, "header.bmp"))

for (const [name, title, color] of [
  ["install", "Install", "#8a41c9"],
  ["cancel", "Cancel", "#30394e"],
]) {
  await flatten(
    216,
    60,
    [
      {
        input: svg(
          108,
          30,
          2,
          `<rect width="108" height="30" fill="${color}"/>${line(geist, title, 14, 54, 20, "white", true)}`,
        ),
      },
    ],
    name + ".bmp",
  )
}
for (const [name, angle] of [
  ["prev", 180],
  ["next", 0],
]) {
  await flatten(
    64,
    64,
    [
      {
        input: svg(
          32,
          32,
          2,
          `<rect width="32" height="32" fill="#273047"/><path transform="rotate(${angle} 16 16)" d="M14 10l6 6-6 6" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
        ),
      },
    ],
    name + ".bmp",
  )
}

// Keep the native carousel order and accessible descriptions in sync with its artwork.
writeFileSync(
  join(HERE, "tour.nsh"),
  `; Generated by generate-assets.mjs
!define TOUR_COUNT ${scenes.length}
!macro CoWScenes
${scenes.map(([stem, label, a, b, c, d], i) => "  !insertmacro CoWScene " + i + " " + stem + ' "' + label + ". " + a + " " + b + " " + c + " " + d + '"').join("\n")}
!macroend
!macro CoWShipScenes
${scenes.map(([stem]) => "  !insertmacro CoWShipScene " + stem).join("\n")}
!macroend
`,
)
