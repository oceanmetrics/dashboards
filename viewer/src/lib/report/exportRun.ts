// the Report view's Download > HTML and Word: the browser's part. reads the values of every place x indicator of the report
// that has one (cells.ts, the same reads the layouts make), builds the ReportDoc (exportDoc.ts) with the light theme's
// colours, adds the QR of the permalink, draws the PNGs Word needs, and hands the file to the browser. loaded by the
// Report view's dynamic import() when a download is asked for, never before; `docx` and `qrcode-generator` are reached
// from here only through their own dynamic import()s (src/report/export/docx.ts, qr.ts), so they are chunks of their own.
import type { ReportSpec } from '../../../../src/report/spec.ts'
import { exportFileName, isoDate } from '../../../../src/report/export/doc.ts'
import type { ReportDoc } from '../../../../src/report/export/doc.ts'
import { reportHtml } from '../../../../src/report/export/html.ts'
import { qrSvg, withQr } from '../../../../src/report/export/qr.ts'
import { svgToPng } from '../../../../src/report/export/svgToPng.ts'
import type { Catalog } from '../data.ts'
import { downloadBlob } from '../download.ts'
import { pickRow } from '../matrix.ts'
import type { ColumnGroup, CoverageIndex, Place } from '../matrix.ts'
import { loadCells } from './cells.ts'
import type { CellResult } from './cells.ts'
import { buildReportDoc } from './exportDoc.ts'
import { lightExportTheme, lightPalette } from './lightTheme.ts'

export type ExportFormat = 'html' | 'docx'

export interface RunInput {
  catalog: Catalog
  idx: CoverageIndex
  spec: ReportSpec
  places: Place[]
  groups: ColumnGroup[]
  permalink: string
  axes: 'indicators' | 'places'
  groupTitle: (coll: string) => string
  source: string
}

/** read the values of every pair that has one; resolves when all have answered (a failed read is an error result) */
function readAll(x: RunInput, progress: (s: string) => void): Promise<Map<string, CellResult>> {
  const inds = x.groups.flatMap(g => g.indicators)
  const pairs = x.places.flatMap(place => inds.filter(ind => pickRow(x.idx, place.id, ind)?.last_value != null).map(ind => ({ place, ind })))
  progress(`Reading the values of ${pairs.length} place × indicator ${pairs.length === 1 ? 'pair' : 'pairs'}…`)
  return new Promise(res => {
    if (!pairs.length) return res(new Map())
    loadCells(x.catalog, x.idx, x.spec, pairs, r => {
      if (r.size % 20 === 0) progress(`Reading the values: ${r.size} of ${pairs.length}…`)
      if (r.size >= pairs.length) res(r)
    })
  })
}

/** the report as a ReportDoc with its QR */
export async function makeDoc(x: RunInput, progress: (s: string) => void): Promise<ReportDoc> {
  const results = await readAll(x, progress)
  const doc = buildReportDoc({ ...x, results, made: isoDate(new Date()), palette: lightPalette() })
  return withQr(doc)
}

/** build the file of `format` and download it; returns the file's name and a line on what it holds */
export async function runExport(format: ExportFormat, x: RunInput, progress: (s: string) => void): Promise<{ name: string; note: string }> {
  const doc = await makeDoc(x, progress)
  const theme = lightExportTheme()
  const name = exportFileName({ title: x.spec.title, reportId: doc.reportId, made: doc.made, ext: format })
  const figures = doc.sections.flatMap(s => s.figures)
  const drawn = figures.filter(f => f.image).length
  if (format === 'html') {
    progress('Writing the HTML file…')
    downloadBlob(new Blob([reportHtml(doc, theme)], { type: 'text/html;charset=utf-8' }), name)
    return { name, note: `${name}: ${drawn} ${drawn === 1 ? 'figure' : 'figures'}, ${doc.places.length} ${doc.places.length === 1 ? 'place' : 'places'}.` }
  }
  // Word takes no SVG without a PNG beside it: every figure and the QR are drawn in a canvas first
  let k = 0, noPng = 0
  for (const f of figures) {
    if (!f.image) continue
    if (++k % 10 === 1) progress(`Drawing figure ${k} of ${drawn} for Word…`)
    f.image.png = await svgToPng(f.image.svg, f.image.width, f.image.height, { scale: 2, background: theme.surface })
    if (!f.image.png) noPng++
  }
  const qr = qrSvg(doc.qr!, { dark: theme.strong, light: theme.surface, scale: 4 })
  const qrSize = (doc.qr!.length + 8) * 4
  doc.qrPng = await svgToPng(qr, qrSize, qrSize, { scale: 1 })
  progress('Writing the Word document…')
  const { reportDocx } = await import('../../../../src/report/export/docx.ts')
  downloadBlob(await reportDocx(doc, theme), name)
  return { name, note: `${name}: ${drawn - noPng} ${drawn - noPng === 1 ? 'figure' : 'figures'}, ${doc.places.length} ${doc.places.length === 1 ? 'place' : 'places'}${noPng ? `; ${noPng} ${noPng === 1 ? 'figure' : 'figures'} this browser could not draw` : ''}.` }
}
