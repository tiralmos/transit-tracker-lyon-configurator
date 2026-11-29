/**
 * A white chevron pointing along the line (to the right), drawn in code so
 * it needs no image file or font. 24x24 pixels, shown at pixel ratio 2.
 */
export function arrowImage() {
  const size = 24
  const data = new Uint8Array(size * size * 4)

  // Two strokes: from (8,5) to (16,12) and from (16,12) to (8,19)
  const segments: [number, number, number, number][] = [
    [8, 5, 16, 12],
    [16, 12, 8, 19]
  ]
  const halfWidth = 2.2

  const distanceToSegment = (px: number, py: number, [x1, y1, x2, y2]: number[]) => {
    const dx = x2 - x1
    const dy = y2 - y1
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.min(
        ...segments.map((segment) => distanceToSegment(x + 0.5, y + 0.5, segment))
      )
      // Antialiased edge
      const alpha = Math.max(0, Math.min(1, halfWidth + 0.5 - distance))
      const i = (y * size + x) * 4
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = Math.round(alpha * 255)
    }
  }

  return { width: size, height: size, data }
}
