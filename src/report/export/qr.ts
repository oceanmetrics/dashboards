// the QR code of a report's permalink ("a printed report leads back to the live one", as the Atlas's report header). the
// encoder (`qrcode-generator`) is reached only through the dynamic import() below, never a static one, so it is never in the
// entry or the Report view's chunk (scripts/size-budget.mjs and src/report/export/lazy.test.ts hold that). `qrModules` is
// the matrix; `qrSvg` draws it as one path (pure, no DOM), which the HTML file inlines and the print header shows through an
// <img> (no {@html}: the report's title is the reader's own text and is never inserted as markup).
import type { ReportDoc } from './doc.ts'

// the part of the encoder's surface used here (its own .d.ts types the factory but not the byte encoders)
interface Factory {
  (typeNumber: 0, level: 'M'): { addData(s: string, mode: 'Byte'): void; make(): void; getModuleCount(): number; isDark(r: number, c: number): boolean }
  stringToBytes: (s: string) => number[]
  stringToBytesFuncs: Record<string, (s: string) => number[]>
}

let cached: { text: string; modules: boolean[][] } | null = null

/** the module matrix (true = dark) of `text` encoded as UTF-8 bytes, error correction M, the smallest version that fits */
export async function qrModules(text: string): Promise<boolean[][]> {
  if (cached?.text === text) return cached.modules
  const mod = (await import('qrcode-generator')) as unknown as { default?: Factory } & Factory
  const q: Factory = mod.default ?? mod
  q.stringToBytes = q.stringToBytesFuncs['UTF-8']
  const qr = q(0, 'M')
  qr.addData(text, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const modules = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)))
  cached = { text, modules }
  return modules
}

/** the doc with the QR of its own permalink: the code always says what the header prints beside it */
export async function withQr<T extends Pick<ReportDoc, 'permalink'>>(doc: T): Promise<T & { qr: boolean[][] }> {
  return { ...doc, qr: await qrModules(doc.permalink) }
}

export interface QrSvgOptions {
  /** quiet zone in modules (4 is the standard's) */
  margin?: number
  /** pixels per module */
  scale?: number
  dark?: string
  light?: string
  /** the accessible name; none makes the image decorative (the link is printed beside it) */
  label?: string
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** the matrix as a standalone SVG: one rect for the light ground and one path of unit squares for the dark modules */
export function qrSvg(modules: boolean[][], o: QrSvgOptions = {}): string {
  const margin = o.margin ?? 4, scale = o.scale ?? 4
  const n = modules.length
  const size = (n + 2 * margin) * scale
  const d: string[] = []
  modules.forEach((row, r) => row.forEach((on, c) => { if (on) d.push(`M${c + margin} ${r + margin}h1v1h-1z`) }))
  const a11y = o.label ? `role="img" aria-label="${esc(o.label)}"` : 'aria-hidden="true"'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * margin} ${n + 2 * margin}" width="${size}" height="${size}" shape-rendering="crispEdges" ${a11y}>` +
    `<rect width="100%" height="100%" fill="${o.light ?? 'white'}"/><path d="${d.join('')}" fill="${o.dark ?? 'black'}"/></svg>`
}

/** the modules a qrSvg path draws, read back (for tests and the browser check: the drawing is the code) */
export function modulesOfSvg(svg: string): boolean[][] {
  const vb = /viewBox="0 0 (\d+) \1"/.exec(svg)
  if (!vb) throw new Error('modulesOfSvg: not a qrSvg drawing')
  const cells = [...svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(m => [Number(m[1]), Number(m[2])])
  const total = Number(vb[1])
  // the quiet zone is the gap between the frame and the first dark module (the finder pattern sits in the corner)
  const margin = Math.min(...cells.map(([x]) => x))
  const n = total - 2 * margin
  const out = Array.from({ length: n }, () => Array.from({ length: n }, () => false))
  for (const [x, y] of cells) out[y - margin][x - margin] = true
  return out
}

/** an SVG string as a data: URL (for an <img src>) */
export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
