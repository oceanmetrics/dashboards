// an SVG string drawn in a canvas as PNG bytes, for the formats that take no vectors (a Word document's ImageRun). browser
// only (Image, canvas): not unit-tested under node, exercised by the browser check (viewer/scripts/export-check.mjs). the
// SVG must carry its own width and height (an SVG with no intrinsic size draws at 0 x 0). the canvas is filled with
// `background` first: a transparent PNG shows through as black in some Word renderers.

export interface Png {
  bytes: Uint8Array
  /** the size the image is meant to be shown at (CSS pixels); the bitmap is `scale` times larger */
  width: number
  height: number
}

/** the PNG of `svg` drawn at `scale` times `width` x `height`; null when this browser cannot draw it */
export async function svgToPng(svg: string, width: number, height: number, o: { scale?: number; background?: string } = {}): Promise<Png | null> {
  const scale = o.scale ?? 2
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    c.width = Math.round(width * scale)
    c.height = Math.round(height * scale)
    const g = c.getContext('2d')
    if (!g) return null
    g.fillStyle = o.background ?? 'white'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/png'))
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), width, height } : null
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
