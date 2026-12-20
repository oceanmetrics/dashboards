// the plain data object a report is exported from (HTML, Word), and the file name rule. no viewer import, no DOM, no
// library: the app builds a ReportDoc from its own model (viewer/src/lib/report/exportDoc.ts), and html.ts and docx.ts
// turn it into a file. this folder (doc.ts, qr.ts, svgToPng.ts, html.ts, docx.ts) is meant to move to a platform package
// so the Atlas and this app share one copy: keep it free of anything that is only this app's.

/** a figure: an SVG with its size (in CSS pixels), and the PNG drawn from it for formats without vectors (Word) */
export interface ExportImage {
  svg: string
  width: number
  height: number
  png?: { bytes: Uint8Array; width: number; height: number } | null
}

/** one place x indicator: the words are the status package's (sentence, alt), never computed by the exporter */
export interface ExportFigure {
  place: string
  placeId: string
  indicator: string
  indicatorId: string
  /** the last value with its unit and period, or "" */
  value: string
  /** "above its long-term range", "trend rising" ... from the status package's words, or "" */
  status: string
  trend: string
  sentence: string
  alt: string
  /** the citation of this value (with the place clause) */
  citation: string
  /** null when there is nothing to draw (a categorical record, values that did not load) */
  image: ExportImage | null
  /** why there is no image, when there is none */
  note?: string
}

export interface ExportSection {
  title: string
  figures: ExportFigure[]
}

export interface ExportIndicator {
  id: string
  title: string
  unit: string
  /** the producers and licensors of the dataset */
  provider: string
  licence: string
  citation: string
  /** the method in words: the status package's method note and the indicator's own summary */
  method: string
}

export interface ExportGroup {
  label: string
  indicators: ExportIndicator[]
}

export interface ExportPlace {
  id: string
  name: string
  group: string
}

/** one cell of the overview table: value and the status and trend words, or the empty cell's word */
export interface ExportCell {
  value: string
  status: string
  trend: string
}

export interface ReportDoc {
  title: string
  /** the date made, YYYY-MM-DD */
  made: string
  permalink: string
  reportId: string
  manifestVersion: string
  /** "9 places × 12 indicators · Scorecard · iea-sd" */
  summary: string
  /** the layout's name on screen */
  layout: string
  /** "Statuses are relative to each place's own record, not better or worse." */
  caption: string
  /** who made the values, for the citation line (the app's name) */
  source: string
  /** the overview table's rows: indicators (places in columns) or places */
  rows: 'indicators' | 'places'
  places: ExportPlace[]
  groups: ExportGroup[]
  /** the overview table, keyed by cellKey(placeId, indicatorId) */
  cells: Record<string, ExportCell>
  sections: ExportSection[]
  /** what the on-screen report has that this file does not, in words */
  leftOut: string[]
  /** the QR code of the permalink as a module matrix (qr.ts `qrModules`); set by `withQr` */
  qr?: boolean[][]
  /** the QR drawn as a PNG, for Word */
  qrPng?: { bytes: Uint8Array; width: number; height: number } | null
}

/**
 * the colours and fonts of an exported file, resolved by the app from its light theme's tokens (a file has no stylesheet
 * to read them from, and the hex values live in the theme files only). colours as `#rrggbb`.
 */
export interface ExportTheme {
  /** body text */
  text: string
  /** headings and the title */
  strong: string
  /** captions, notes and table heads */
  muted: string
  /** rules and table borders */
  rule: string
  /** table head and group rows */
  tint: string
  /** links and the kicker */
  accent: string
  /** the page */
  surface: string
  font: string
  fontDisplay: string
  fontMono: string
}

export const cellKey =(placeId: string, indicatorId: string) => `${placeId}\u0000${indicatorId}`

/** "How to cite this report": title, the made date, the report id and manifest, and the permalink */
export function citeLine(doc: Pick<ReportDoc, 'title' | 'made' | 'reportId' | 'manifestVersion' | 'permalink' | 'source'>): string {
  return `${doc.title}. ${doc.source}, report ${doc.reportId} (manifest ${doc.manifestVersion}), made ${doc.made}. ${doc.permalink}`
}

// ---- file names ----

/** lower case, ASCII letters and digits joined by single hyphens, at most 60 characters */
export function slugify(s: string): string {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
}

/** YYYY-MM-DD of a date in the reader's own time zone */
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * `<stem>_<YYYY-MM-DD>.<ext>`: the stem is the slug of the report's own title when it has one, else the report id (a report
 * with no title of its own, or a title with no letter or digit, is named by its id)
 */
export function exportFileName(o: { title?: string | null; reportId: string; made: string; ext: string }): string {
  const slug = o.title ? slugify(o.title) : ''
  return `${slug || o.reportId}_${o.made}.${o.ext}`
}
