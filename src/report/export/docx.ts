// a report as a Word document, built with `docx` as the Atlas's report is: coded styles (no reference template), tables for
// the overview and the places, the figures as PNG images with their alt text, the QR of the permalink in the header with the
// link beside it. two steps: `docxBlocks` (pure: the doc as a list of blocks, what the tests assert) and `reportDocx`, which
// maps the blocks onto the library. `docx` is reached only through the dynamic import() in `reportDocx`; the type import
// below is erased at compile time.
import type { Paragraph as ParagraphT, Table as TableT } from 'docx'
import { cellKey, citeLine } from './doc.ts'
import type { ExportFigure, ExportTheme, ReportDoc } from './doc.ts'

/** at most this many place (or indicator) columns in one overview table: a portrait page holds no more legibly */
export const MAX_TABLE_COLS = 6
/** the figures' width on the page, in pixels at 96 dpi (two to a row) */
export const FIGURE_WIDTH = 300

type Png = { bytes: Uint8Array; width: number; height: number }

export type Block =
  | { kind: 'title'; text: string }
  | { kind: 'heading'; level: 1 | 2; text: string }
  | { kind: 'para'; text: string; tone?: 'meta' | 'caption' | 'note' }
  | { kind: 'head'; qr: Png | null; lines: string[]; href: string }
  /** a table: `head` is the header row (repeated on every page), a row of one cell with `group` spans the table */
  | { kind: 'table'; head: string[]; rows: { cells: string[][]; group?: boolean }[] }
  | { kind: 'figures'; items: FigureBlock[] }

export interface FigureBlock {
  name: string
  png: Png | null
  alt: string
  lines: string[]
}

const chunks = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, k) => xs.slice(k * n, k * n + n))

const cellLines = (doc: ReportDoc, placeId: string, indId: string): string[] => {
  const c = doc.cells[cellKey(placeId, indId)]
  if (!c) return ['—']
  const words = [c.status, c.trend].filter(Boolean).join(' · ')
  return words ? [c.value || '—', words] : [c.value || '—']
}

/** the overview as tables of at most MAX_TABLE_COLS place (or indicator) columns each, with a heading when it takes more than one */
export function overviewBlocks(doc: ReportDoc): Block[] {
  const inds = doc.groups.flatMap(g => g.indicators.map(i => ({ ...i, group: g.label })))
  const out: Block[] = []
  if (doc.rows === 'places') {
    const parts = chunks(inds, MAX_TABLE_COLS)
    parts.forEach((part, k) => {
      if (parts.length > 1) out.push({ kind: 'para', tone: 'meta', text: `Indicators ${k * MAX_TABLE_COLS + 1}–${k * MAX_TABLE_COLS + part.length} of ${inds.length}` })
      out.push({ kind: 'table', head: ['Place', ...part.map(i => `${i.title}${i.unit ? ` (${i.unit})` : ''}`)], rows: doc.places.map(p => ({ cells: [[p.name], ...part.map(i => cellLines(doc, p.id, i.id))] })) })
    })
    return out
  }
  const parts = chunks(doc.places, MAX_TABLE_COLS)
  parts.forEach((part, k) => {
    if (parts.length > 1) out.push({ kind: 'para', tone: 'meta', text: `Places ${k * MAX_TABLE_COLS + 1}–${k * MAX_TABLE_COLS + part.length} of ${doc.places.length}` })
    const rows: { cells: string[][]; group?: boolean }[] = []
    for (const g of doc.groups) {
      rows.push({ cells: [[g.label]], group: true })
      for (const i of g.indicators) rows.push({ cells: [[`${i.title}${i.unit ? ` (${i.unit})` : ''}`], ...part.map(p => cellLines(doc, p.id, i.id))] })
    }
    out.push({ kind: 'table', head: ['Indicator', ...part.map(p => p.name)], rows })
  })
  return out
}

const figureBlock = (f: ExportFigure, name: string): FigureBlock => ({
  name,
  png: f.image?.png ?? null,
  alt: f.alt,
  lines: [f.sentence, [f.value, f.status, f.trend].filter(Boolean).join(' · '), ...(f.image?.png ? [] : [f.note ?? 'No figure.']), `Cite: ${f.citation}`].filter(Boolean),
})

/** the document, in order: header with QR, caption, overview, figures by section, places, sources, how to cite, what is left out */
export function docxBlocks(doc: ReportDoc): Block[] {
  const b: Block[] = [
    { kind: 'title', text: doc.title },
    {
      kind: 'head', qr: doc.qrPng ?? null, href: doc.permalink,
      lines: [`Made ${doc.made} · ${doc.summary}`, `Report id ${doc.reportId} · manifest ${doc.manifestVersion} · on screen as ${doc.layout}`, 'Scan or follow to open the live report:'],
    },
    { kind: 'para', tone: 'caption', text: doc.caption },
    { kind: 'heading', level: 1, text: 'Overview' },
    ...overviewBlocks(doc),
    { kind: 'heading', level: 1, text: 'Figures' },
  ]
  if (!doc.sections.length) b.push({ kind: 'para', text: 'No figures.' })
  for (const s of doc.sections) {
    const onePlace = new Set(s.figures.map(f => f.placeId)).size <= 1
    const oneInd = new Set(s.figures.map(f => f.indicatorId)).size <= 1
    b.push({ kind: 'heading', level: 2, text: s.title })
    b.push({ kind: 'figures', items: s.figures.map(f => figureBlock(f, [!oneInd || onePlace ? f.indicator : '', !onePlace || oneInd ? f.place : ''].filter(Boolean).join(' · '))) })
  }
  b.push({ kind: 'heading', level: 1, text: 'Places' })
  b.push({ kind: 'table', head: ['Place', 'Id', 'Group'], rows: doc.places.map(p => ({ cells: [[p.name], [p.id], [p.group]] })) })
  b.push({ kind: 'heading', level: 1, text: 'Indicators, sources and methods' })
  for (const g of doc.groups) {
    b.push({ kind: 'heading', level: 2, text: g.label })
    b.push({
      kind: 'table', head: ['Indicator', 'Provider', 'Licence', 'Citation', 'Method'],
      rows: g.indicators.map(i => ({ cells: [[`${i.title}${i.unit ? ` (${i.unit})` : ''}`, i.id], [i.provider], [i.licence], [i.citation], [i.method]] })),
    })
  }
  b.push({ kind: 'heading', level: 1, text: 'How to cite this report' })
  b.push({ kind: 'para', text: citeLine(doc) })
  if (doc.leftOut.length) {
    b.push({ kind: 'heading', level: 1, text: 'Not in this file' })
    for (const l of doc.leftOut) b.push({ kind: 'para', tone: 'note', text: `• ${l}` })
  }
  return b
}

const hex = (c: string) => c.replace(/^#/, '').slice(0, 6).toUpperCase()
// Word's own default family: the theme's web fonts are not on most readers' machines and a document embeds none
const BODY_FONT = 'Calibri'

/** the Word document of a ReportDoc, as a Blob */
export async function reportDocx(doc: ReportDoc, theme: ExportTheme): Promise<Blob> {
  const d = await import('docx')
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, ImageRun, WidthType, BorderStyle, ExternalHyperlink, VerticalAlign } = d
  const C = { text: hex(theme.text), strong: hex(theme.strong), muted: hex(theme.muted), rule: hex(theme.rule), tint: hex(theme.tint), accent: hex(theme.accent) }
  const tone = { meta: { size: 18, color: C.muted }, caption: { size: 20, color: C.strong }, note: { size: 18, color: C.text } }
  const small = (text: string, o: { bold?: boolean; color?: string } = {}) => new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text, size: 17, bold: o.bold, color: o.color })] })
  const image = (png: Png, w: number, alt: { name: string; description: string }) => new ImageRun({
    type: 'png', data: png.bytes, transformation: { width: w, height: Math.round(w * png.height / png.width) }, altText: { name: alt.name, title: alt.name, description: alt.description },
  })
  const link = (href: string) => new ExternalHyperlink({ link: href, children: [new TextRun({ text: href, style: 'Hyperlink', color: C.accent, underline: {} })] })
  const noBorders = { top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } }
  const ruled = { top: { style: BorderStyle.SINGLE, size: 4, color: C.rule }, bottom: { style: BorderStyle.SINGLE, size: 4, color: C.rule }, left: { style: BorderStyle.SINGLE, size: 4, color: C.rule }, right: { style: BorderStyle.SINGLE, size: 4, color: C.rule }, insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: C.rule }, insideVertical: { style: BorderStyle.SINGLE, size: 4, color: C.rule } }

  const children: (ParagraphT | TableT)[] = []
  for (const blk of docxBlocks(doc)) {
    switch (blk.kind) {
      case 'title': children.push(new Paragraph({ text: blk.text, heading: HeadingLevel.TITLE })); break
      case 'heading': children.push(new Paragraph({ text: blk.text, heading: blk.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2 })); break
      case 'para': children.push(new Paragraph({ spacing: { before: blk.tone === 'caption' ? 200 : 0, after: 120 }, children: [new TextRun({ text: blk.text, ...(blk.tone ? tone[blk.tone] : {}) })] })); break
      case 'head': {
        const text = [...blk.lines.map((l, n) => new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: l, size: 18, color: n < 2 ? C.muted : C.text })] })), new Paragraph({ children: [link(blk.href)] })]
        children.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE }, borders: noBorders,
          rows: [new TableRow({
            children: [
              new TableCell({ width: { size: 78, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER, children: text }),
              new TableCell({ width: { size: 22, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ children: blk.qr ? [image(blk.qr, 112, { name: 'QR code of the permalink', description: `QR code that opens ${blk.href}` })] : [] })] }),
            ],
          })],
        }))
        break
      }
      case 'table': {
        const n = blk.head.length
        children.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE }, borders: ruled,
          rows: [
            new TableRow({ tableHeader: true, children: blk.head.map(h => new TableCell({ shading: { fill: C.tint }, children: [small(h, { bold: true, color: C.strong })] })) }),
            ...blk.rows.map(r => r.group
              ? new TableRow({ children: [new TableCell({ columnSpan: n, shading: { fill: C.tint }, children: [small(r.cells[0][0], { bold: true, color: C.muted })] })] })
              : new TableRow({ cantSplit: true, children: r.cells.map((lines, k) => new TableCell({ children: lines.map((l, j) => small(l, { bold: k === 0 && j === 0, color: j > 0 ? C.muted : C.text })) })) })),
          ],
        }))
        break
      }
      case 'figures': {
        const cell = (f: FigureBlock | undefined) => new TableCell({
          width: { size: 50, type: WidthType.PERCENTAGE },
          children: f ? [
            small(f.name, { bold: true, color: C.strong }),
            ...(f.png ? [new Paragraph({ children: [image(f.png, FIGURE_WIDTH, { name: f.name, description: f.alt })] })] : []),
            ...f.lines.map((l, j) => small(l, { color: j === 0 ? C.text : C.muted })),
          ] : [new Paragraph('')],
        })
        children.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE }, borders: noBorders,
          rows: chunks(blk.items, 2).map(pair => new TableRow({ cantSplit: true, children: [cell(pair[0]), cell(pair[1])] })),
        }))
        break
      }
    }
  }
  const body = BODY_FONT, display = BODY_FONT
  const document = new Document({
    title: doc.title,
    description: `${doc.summary}. ${doc.permalink}`,
    creator: doc.source,
    styles: {
      default: { document: { run: { font: body, size: 21, color: C.text } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { size: 44, bold: true, color: C.strong, font: display }, paragraph: { spacing: { after: 120 } } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', run: { size: 30, bold: true, color: C.strong, font: display }, paragraph: { spacing: { before: 320, after: 120 }, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: C.rule, space: 4 } } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', run: { size: 24, bold: true, color: C.strong, font: display }, paragraph: { spacing: { before: 200, after: 80 } } },
      ],
    },
    sections: [{
      properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } },
      children,
    }],
  })
  return Packer.toBlob(document)
}
