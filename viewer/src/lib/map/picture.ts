// "Copy the picture": the map as one PNG with what a reader needs to read it elsewhere: the sentence of what is drawn above
// it, the legend (the places' classes and the layer's colour ramp) and the credit line under it, with where it was made.
// loaded on the first press of the button (a lazy chunk, "picture JS" in scripts/size-budget.mjs), never with the Map. the
// rules (wrapping, the legend's grid, the file name, the credit) are plain functions; `makePicture` only draws them.
import { APP_NAME } from '../brand/brand.ts'
import type { MapModel } from './classes.ts'

/** padding, the legend's column and row, the swatch, in CSS px (the picture is drawn at the map canvas's own pixel ratio) */
export const PAD = 16
export const COL_W = 230
export const ROW_H = 20

/** lines of `text` no wider than `max` by `measure`, broken at spaces; a word longer than a line stands on its own */
export function wrap(text: string, max: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  let line = ''
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w
    if (line && measure(next) > max) { out.push(line); line = w } else line = next
  }
  if (line) out.push(line)
  return out
}

/** where the legend's row `i` sits: as many columns of COL_W as the width holds, filled row by row */
export function legendCell(i: number, width: number): { x: number; y: number; cols: number } {
  const cols = Math.max(1, Math.floor((width - 2 * PAD) / COL_W))
  return { x: PAD + (i % cols) * COL_W, y: Math.floor(i / cols) * ROW_H, cols }
}

/** the credit line under the picture: the map's own credit, then where it was made and when */
export function pictureCredit(credit: string, day: string, site = 'oceanmetrics.io/dashboards'): string {
  return `${credit.trim()}${credit.trim() ? ' ' : ''}Made with ${APP_NAME} (${site}), ${day}.`
}

/** the file's name: "dashboards-map_erddap-dhw_5km-CRW_SST-mean_2024-07.png" (the latest when there is no period) */
export function pictureName(metric: string, period: string | null): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '')
  return `dashboards-map_${safe(metric)}_${period ? safe(period) : 'latest'}.png`
}

export interface PictureLegend {
  title: string
  /** a swatch (null: the outline of "no value") and its words */
  rows: { color: string | null; label: string }[]
  /** the layer's ramp, low to high, with its two ends in words */
  ramp?: { colors: string[]; min: string; max: string; title: string } | null
}

export interface PictureInput {
  /** the map's pixels (a PNG data URL of its canvas: MapCanvas `snap()`) and the CSS width it is drawn at */
  map: string
  width: number
  sentence: string
  legend: PictureLegend
  credit: string
  colors: { bg: string; text: string; muted: string; border: string }
}

const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src })

/** the picture: the sentence, the map, the legend and the credit on the page's own colours, as a PNG */
export async function makePicture(o: PictureInput): Promise<Blob> {
  const img = await load(o.map)
  const r = img.width / o.width
  const W = o.width
  const H = img.height / r
  const c = document.createElement('canvas')
  const g = c.getContext('2d')!
  const font = (px: number, bold = false) => `${bold ? '600 ' : ''}${px}px system-ui, -apple-system, "Segoe UI", sans-serif`
  const lines = (text: string, px: number, bold = false) => { g.font = font(px, bold); return wrap(text, W - 2 * PAD, s => g.measureText(s).width) }
  const head = lines(o.sentence, 14, true)
  const foot = lines(o.credit, 11)
  const rows = o.legend.rows.length
  const legendH = 18 + (rows ? (legendCell(rows - 1, W).y + ROW_H) : 0) + (o.legend.ramp ? 46 : 0)
  const total = PAD + head.length * 19 + 8 + H + PAD + legendH + 8 + foot.length * 15 + PAD
  c.width = Math.round(W * r)
  c.height = Math.round(total * r)
  g.scale(r, r)
  g.fillStyle = o.colors.bg
  g.fillRect(0, 0, W, total)
  g.textBaseline = 'top'
  let y = PAD
  g.fillStyle = o.colors.text
  g.font = font(14, true)
  for (const l of head) { g.fillText(l, PAD, y); y += 19 }
  y += 8
  g.drawImage(img, 0, y, W, H)
  y += H + PAD
  g.fillStyle = o.colors.muted
  g.font = font(11, true)
  g.fillText(o.legend.title.toUpperCase(), PAD, y)
  y += 18
  g.font = font(12)
  o.legend.rows.forEach((row, i) => {
    const p = legendCell(i, W)
    if (row.color) { g.fillStyle = row.color; g.fillRect(p.x, y + p.y, 18, 12) }
    g.strokeStyle = o.colors.border
    g.strokeRect(p.x + 0.5, y + p.y + 0.5, 17, 11)
    g.fillStyle = o.colors.text
    g.fillText(row.label, p.x + 26, y + p.y, COL_W - 32)
  })
  if (rows) y += legendCell(rows - 1, W).y + ROW_H
  const ramp = o.legend.ramp
  if (ramp) {
    g.fillStyle = o.colors.muted
    g.fillText(ramp.title, PAD, y + 4, W - 2 * PAD)
    const grad = g.createLinearGradient(PAD, 0, PAD + 240, 0)
    ramp.colors.forEach((col, i) => grad.addColorStop(ramp.colors.length > 1 ? i / (ramp.colors.length - 1) : 0, col))
    g.fillStyle = grad
    g.fillRect(PAD, y + 22, 240, 10)
    g.fillStyle = o.colors.text
    g.fillText(`${ramp.min} to ${ramp.max}`, PAD + 250, y + 20)
    y += 46
  }
  y += 8
  g.fillStyle = o.colors.muted
  g.font = font(11)
  for (const l of foot) { g.fillText(l, PAD, y); y += 15 }
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('the browser made no picture'))), 'image/png'))
}

/** save a picture as a file (where the browser cannot copy one) */
export function savePicture(blob: Blob, name: string): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** a number for the ramp's ends, as the legend writes it: three significant digits */
const num = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2))

/** what the Map has at the press, as the picture needs it */
export interface PictureOf {
  snap: () => Promise<string | null>
  width: number
  sentence: string
  model: Pick<MapModel, 'legend' | 'noneLabel'>
  /** the legend's title, as the Map's legend says it ("Legend · Status") */
  title: string
  /** the resolved colour of each class index */
  colors: string[]
  metric: string
  t: string | null
  credit: string
  ramp: { min: number; max: number; colors: string[] } | null
  units: string
  layer: string
}

/** the legend as the picture draws it: the classes with their counts, "no value", and the layer's ramp */
export function pictureLegend(o: Pick<PictureOf, 'model' | 'title' | 'colors' | 'ramp' | 'units' | 'layer'>): PictureLegend {
  const m = o.model
  return {
    title: o.title,
    rows: [...m.legend.map(l => ({ color: o.colors[l.k] ?? null, label: `${l.label} (${l.count})` })), { color: null, label: m.noneLabel }],
    ramp: o.ramp ? { colors: o.ramp.colors, min: num(o.ramp.min), max: `${num(o.ramp.max)}${o.units ? ` ${o.units}` : ''}`, title: `Layer: ${o.layer}` } : null,
  }
}

/** the picture of the Map now, its file name, and what the Map says once it is copied (or saved, where it cannot be) */
export async function pictureOf(o: PictureOf): Promise<{ blob: Blob; name: string; note: (copied: boolean) => string }> {
  const png = await o.snap()
  if (!png) throw new Error('the map gave no picture')
  const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()
  const blob = await makePicture({
    map: png, width: o.width, sentence: o.sentence, legend: pictureLegend(o),
    credit: pictureCredit(o.credit, new Date().toISOString().slice(0, 10)),
    colors: { bg: css('--bg-surface'), text: css('--text-strong'), muted: css('--text-body'), border: css('--border-strong') },
  })
  const name = pictureName(o.metric, o.t)
  return {
    blob, name,
    note: copied => {
      if (copied) return 'Copied the map with its legend and credit: paste it into a document or a message.'
      savePicture(blob, name)
      return `Saved ${name}: this browser does not copy pictures.`
    },
  }
}
