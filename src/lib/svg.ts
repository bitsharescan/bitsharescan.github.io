/** Convert a pointer position into the SVG's own coordinates, accounting for viewBox letterboxing. */
export function svgPointerX(svg: SVGSVGElement, clientX: number, clientY: number, viewBoxWidth: number): number {
  try {
    const ctm = svg.getScreenCTM()
    if (ctm) {
      const pt = svg.createSVGPoint()
      pt.x = clientX
      pt.y = clientY
      const local = pt.matrixTransform(ctm.inverse())
      if (Number.isFinite(local.x)) return local.x
    }
  } catch {
    // A non-invertible transform (for example, a hidden SVG) falls back to the bounding box.
  }
  const rect = svg.getBoundingClientRect()
  return rect.width > 0 ? ((clientX - rect.left) / rect.width) * viewBoxWidth : 0
}

export function clampSvgX(x: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, x))
}

let measureCtx: CanvasRenderingContext2D | null | undefined

/** Width in px of an axis label in the chart's font (falls back to a per-character estimate). */
function labelWidth(text: string, fontSize: number): number {
  if (typeof document !== "undefined") {
    if (measureCtx === undefined) measureCtx = document.createElement("canvas").getContext("2d")
    if (measureCtx) {
      measureCtx.font = `${fontSize}px ${getComputedStyle(document.body).fontFamily || "sans-serif"}`
      const w = measureCtx.measureText(text).width
      if (Number.isFinite(w) && w > 0) return w
    }
  }
  return text.length * fontSize * 0.62
}

/**
 * Left gutter for right-aligned y-axis labels drawn at `pad.l - gap`. Keeps the historical minimum so short labels
 * look exactly as before, and grows it when the widest label would otherwise run past the left edge of the SVG.
 */
export function axisLeftPad(labels: string[], options: { min?: number; gap?: number; fontSize?: number } = {}): number {
  const { min = 64, gap = 6, fontSize = 11 } = options
  const widest = Math.max(0, ...labels.map((label) => labelWidth(label, fontSize)))
  return Math.max(min, Math.ceil(widest + gap + 4))
}
