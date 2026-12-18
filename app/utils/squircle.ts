/**
 * An SVG path for a rounded rectangle whose corners are superellipse quarters,
 * for `clip-path: path(...)` and matching outline strokes.
 *
 * `n` is the corner's exponent: 2 is a plain circular corner, 4 to 5 is the
 * soft squircle Apple uses. Every call makes the same number of commands, so
 * the browser can tween one shape into another (a circle into a squircle).
 */
export const squirclePath = (width: number, height: number, radius: number, n = 4, steps = 10) => {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  const exponent = 2 / n
  const corners: [number, number, number][] = [
    [width - r, r, -90],
    [width - r, height - r, 0],
    [r, height - r, 90],
    [r, r, 180],
  ]
  const points: string[] = []
  for (const [cx, cy, start] of corners) {
    for (let step = 0; step <= steps; step++) {
      const angle = ((start + (90 * step) / steps) * Math.PI) / 180
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const x = cx + r * Math.sign(cos) * Math.abs(cos) ** exponent
      const y = cy + r * Math.sign(sin) * Math.abs(sin) ** exponent
      points.push(`${x.toFixed(2)} ${y.toFixed(2)}`)
    }
  }
  return `M${points.join("L")}Z`
}
