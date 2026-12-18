<template>
  <!-- A logo with one colour made see-through, drawn by a small WebGL shader.
       The source element stays hidden; the canvas is what shows. If WebGL is
       missing or the file can't be read, the plain logo shows instead. -->
  <video
    v-if="failed && isVideo"
    :src="src"
    :autoplay="!still"
    :loop="!still"
    muted
    playsinline
    disablepictureinpicture
    aria-hidden="true"
  />
  <img v-else-if="failed" :src="src" alt="" draggable="false" />
  <span v-else class="keyed-media">
    <canvas ref="canvas" aria-hidden="true" />
    <video
      v-if="isVideo"
      ref="source"
      class="keyed-media__source"
      :src="src"
      crossorigin="anonymous"
      :autoplay="!still"
      :loop="!still"
      muted
      playsinline
      disablepictureinpicture
      preload="auto"
    />
    <img
      v-else
      ref="source"
      class="keyed-media__source"
      :src="src"
      crossorigin="anonymous"
      alt=""
    />
  </span>
</template>

<script setup lang="ts">
import type { OverlayKeyColor } from "~/types"
import { createLogoTextureSource, keyColorFor, sampleEdgeColor } from "~/utils/colorKey"

const props = defineProps<{
  src: string
  isVideo: boolean
  mode: OverlayKeyColor
  /** Draw one frame and stop (the panel's previews). */
  still?: boolean
}>()

const canvas = ref<HTMLCanvasElement>()
const source = ref<HTMLVideoElement | HTMLImageElement>()
const failed = ref(false)

// A logo never needs more than this many pixels on its long side.
const textureSource = createLogoTextureSource()
const isGif = computed(() => /\.gif(\?|#|$)/i.test(props.src))

const VERTEX = `
attribute vec2 p;
varying vec2 uv;
void main() {
  uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`

// Distance in chroma (Cb/Cr) keys colours like green; distance in plain RGB
// keys black and white, which have no chroma to tell apart. The soft band
// keeps edges smooth, and green spill on the edges is pulled back to grey.
const FRAGMENT = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex;
uniform vec3 key;
uniform float useChroma;
vec2 chroma(vec3 c) {
  return vec2(-0.169 * c.r - 0.331 * c.g + 0.5 * c.b, 0.5 * c.r - 0.419 * c.g - 0.081 * c.b);
}
void main() {
  vec4 c = texture2D(tex, uv);
  float d = useChroma > 0.5
    ? distance(chroma(c.rgb), chroma(key)) * 2.4
    : distance(c.rgb, key);
  float a = smoothstep(0.16, 0.32, d) * c.a;
  vec3 rgb = c.rgb;
  if (useChroma > 0.5 && key.g > key.r && key.g > key.b) {
    rgb.g = min(rgb.g, max(rgb.r, rgb.b) + 0.06);
  }
  gl_FragColor = vec4(rgb * a, a);
}`

let gl: WebGLRenderingContext | null = null
let program: WebGLProgram | null = null
let frameHandle = 0
let frameKind: "video" | "raf" | null = null
let key: [number, number, number] = [0, 0, 0]
let disposed = false

const compile = (ctx: WebGLRenderingContext, type: number, text: string) => {
  const shader = ctx.createShader(type)!
  ctx.shaderSource(shader, text)
  ctx.compileShader(shader)
  if (!ctx.getShaderParameter(shader, ctx.COMPILE_STATUS)) throw new Error("shader")
  return shader
}

const setUp = () => {
  const el = canvas.value
  if (!el) return false
  gl = el.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false })
  if (!gl) return false
  program = gl.createProgram()!
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(program)
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, "p")
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return true
}

const applyKey = () => {
  if (!gl || !program || !source.value) return
  key = props.mode === "auto" ? sampleEdgeColor(source.value) ?? [1, 1, 1] : keyColorFor(props.mode)
  const greenish = key[1] > key[0] + 0.15 && key[1] > key[2] + 0.15
  const blueish = key[2] > key[0] + 0.15 && key[2] > key[1] + 0.15
  gl.uniform3f(gl.getUniformLocation(program, "key"), key[0], key[1], key[2])
  gl.uniform1f(gl.getUniformLocation(program, "useChroma"), greenish || blueish ? 1 : 0)
}

const draw = () => {
  const el = source.value
  if (!gl || !el || !canvas.value || failed.value || disposed) return
  const width = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth
  const height = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight
  if (!width || !height) return
  try {
    const frame = textureSource(el, width, height)
    if (canvas.value.width !== frame.w || canvas.value.height !== frame.h) {
      canvas.value.width = frame.w
      canvas.value.height = frame.h
      gl.viewport(0, 0, frame.w, frame.h)
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame.source)
  } catch {
    // The file came without CORS headers, so its pixels can't be read.
    fallBack()
    return
  }
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
}

// Videos redraw once per decoded frame; GIFs on animation frames at most
// 30 times a second; a still picture is drawn once and then nothing runs.
const loop = () => {
  const el = source.value
  if (disposed || failed.value || !el || props.still) return
  if (el instanceof HTMLVideoElement && "requestVideoFrameCallback" in el) {
    frameKind = "video"
    frameHandle = (el as any).requestVideoFrameCallback(() => {
      draw()
      loop()
    })
  } else if (el instanceof HTMLVideoElement || isGif.value) {
    frameKind = "raf"
    let last = 0
    const tick = (now: number) => {
      if (disposed || failed.value) return
      if (now - last > 32) {
        last = now
        draw()
      }
      if (!failed.value) frameHandle = requestAnimationFrame(tick)
    }
    frameHandle = requestAnimationFrame(tick)
  }
}

const stopLoop = () => {
  const el = source.value
  if (frameKind === "video" && el instanceof HTMLVideoElement) {
    ;(el as any).cancelVideoFrameCallback?.(frameHandle)
  } else if (frameKind === "raf") {
    cancelAnimationFrame(frameHandle)
  }
  frameKind = null
}

const start = () => {
  stopLoop()
  applyKey()
  draw()
  loop()
}

const fallBack = () => {
  stopLoop()
  failed.value = true
}

onMounted(() => {
  try {
    if (!setUp()) return fallBack()
  } catch {
    return fallBack()
  }
  const el = source.value
  if (!el) return
  const ready = el instanceof HTMLVideoElement ? "loadeddata" : "load"
  el.addEventListener(ready, start, { once: true })
  el.addEventListener("error", fallBack, { once: true })
  if (el instanceof HTMLVideoElement ? el.readyState >= 2 : el.complete && el.naturalWidth) start()
})

watch(
  () => props.mode,
  () => {
    applyKey()
    draw()
  }
)

onBeforeUnmount(() => {
  disposed = true
  stopLoop()
  gl?.getExtension("WEBGL_lose_context")?.loseContext()
  gl = null
})
</script>

<style scoped>
.keyed-media {
  position: relative;
  display: block;
}
/* The size limits sit on this wrapper (the caller's class); the canvas
   takes them over and keeps its own proportions. */
.keyed-media canvas {
  display: block;
  width: auto;
  height: auto;
  max-width: inherit;
  max-height: inherit;
}
/* Kept in the page so it decodes and plays, but never seen. */
.keyed-media__source {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
</style>
