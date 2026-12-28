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
