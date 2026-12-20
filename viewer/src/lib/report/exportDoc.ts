// the report as the plain data object the exporters read (src/report/export/doc.ts ReportDoc): the report's places and
// indicators in its own order, the overview table's cells, the figures by section with their sentence and alt text, and
// per indicator the provider, licence, citation and method words the viewer shows. plain functions, no DOM: the browser
// part (reading the values, the theme's colours, the PNGs, the download) is exportRun.ts. nothing here computes a status:
// the cells are scorecard.ts's (coverage rows, or the card model's result when the style asks for another), the sentence,
// alt text, status and trend the card model's (@oceanmetrics/status), the citation @oceanmetrics/catalog's placeCitation.
import { placeCitation } from '@oceanmetrics/catalog/cards'
import { METHOD_NOTES, STATUS_NOTE, STATUS_WORDS, TREND_WORDS } from '@oceanmetrics/status'
import type { Status } from '@oceanmetrics/status'
import { LAYOUTS, specId } from '../../../../src/report/spec.ts'
import type { Layout, ReportSpec } from '../../../../src/report/spec.ts'
import { cellKey as docKey } from '../../../../src/report/export/doc.ts'
import type { ExportCell, ExportFigure, ExportIndicator, ExportSection, ReportDoc } from '../../../../src/report/export/doc.ts'
import type { Catalog, Indicator } from '../data.ts'
import { licenceText, providerNames } from '../delivery.ts'
import { pickRow, STATE_WORDS } from '../matrix.ts'
import type { ColumnGroup, CoverageIndex, Place } from '../matrix.ts'
import { cellKey } from './cells.ts'
import type { CellResult } from './cells.ts'
import { figureSvg } from './figureSvg.ts'
import type { FigurePalette } from './figureSvg.ts'
import { reportTitle, summaryLine } from './report.ts'
import { methodFor, needsRecompute, recentFor, scoreCell } from './scorecard.ts'

/** the size a figure is drawn at in an exported file (CSS pixels; the Word PNG is twice this) */
export const EXPORT_FIGURE = { width: 440, height: 240 }

/** the words every report uses beside its statuses */
export const STATUS_CAPTION = "Statuses are relative to each place's own record, not better or worse."

export interface PairRef { place: Place; ind: Indicator }
export interface SectionPlan { title: string; pairs: PairRef[] }

/**
 * the figures' sections, in the report's own order: one per place when the report is split by place or its layout is per
 * place (Cards, Dossier), one per category when split by category, else one per indicator (Scorecard, Small multiples,
 * Quad plot, Map sheet: the layouts that read across places). `has` keeps the pairs that have a value.
 */
export function exportSections(layout: Layout, split: 'place' | 'category' | null, places: Place[], groups: ColumnGroup[], has: (p: Place, i: Indicator) => boolean): SectionPlan[] {
  const inds = groups.flatMap(g => g.indicators)
  const out: SectionPlan[] = split === 'place' || (split == null && (layout === 'cards' || layout === 'dossier'))
    ? places.map(place => ({ title: place.name, pairs: inds.map(ind => ({ place, ind })) }))
    : split === 'category'
      ? groups.map(g => ({ title: g.term.label, pairs: g.indicators.flatMap(ind => places.map(place => ({ place, ind }))) }))
      : inds.map(ind => ({ title: ind.title, pairs: places.map(place => ({ place, ind })) }))
  return out.map(s => ({ ...s, pairs: s.pairs.filter(x => has(x.place, x.ind)) })).filter(s => s.pairs.length > 0)
}

/** a cell of the overview: the Scorecard's own cell (scorecard.ts), in words */
export function exportCell(ind: Indicator, place: Place, idx: CoverageIndex, spec: ReportSpec, result: CellResult | undefined): ExportCell {
  const row = pickRow(idx, place.id, ind)
  const recomputed = needsRecompute(ind, row, spec) && result?.s === 'ok' ? result.model.result : null
  const c = scoreCell(ind, place, row, recomputed)
  if (c.kind !== 'value' && c.kind !== 'class') return { value: STATE_WORDS[c.kind], status: '', trend: '' }
  return {
    value: `${c.value}${c.period ? ` (${c.period})` : ''}`,
    status: c.statusIcon ? STATUS_WORDS[c.statusIcon.slice(3) as Status | 'none'] : '',
    trend: c.trendIcon ? `trend ${TREND_WORDS[c.trendIcon.slice(3) as keyof typeof TREND_WORDS]}` : '',
  }
}

/** one figure: the card model's chart drawn as an SVG (continuous records), its sentence and alt text, the place's citation */
export function exportFigure(ind: Indicator, place: Place, cell: ExportCell, result: CellResult | undefined, spec: ReportSpec, palette: FigurePalette): ExportFigure {
  const base = { place: place.name, placeId: place.id, indicator: ind.title, indicatorId: ind.id, value: cell.value, citation: placeCitation(ind, place.id) }
  if (!result || result.s === 'error') {
    const why = result?.s === 'error' ? `The values did not load: ${result.msg}` : 'The values did not arrive.'
    return { ...base, status: cell.status, trend: cell.trend, sentence: '', alt: '', image: null, note: why }
  }
  const m = result.model
  const words = {
    status: m.kind === 'continuous' && m.method !== 'values' ? STATUS_WORDS[m.status ?? 'none'] : '',
    trend: m.kind === 'continuous' && m.trend ? `trend ${TREND_WORDS[m.trend]}` : '',
  }
  if (m.kind !== 'continuous' || !m.result || !m.grain || m.series.every(p => p.v == null)) {
    const note = m.kind === 'categorical' ? 'A categorical record: its class shares are drawn in the live report.' : 'No values to draw.'
    return { ...base, ...words, sentence: m.sentence, alt: m.alt, image: null, note }
  }
  const svg = figureSvg({ points: m.series, result: m.result, method: m.method, title: `${ind.short} · ${place.name}`, unit: ind.unit_label ?? '', alt: m.alt, recent: recentFor(ind, spec), grain: m.grain }, palette, EXPORT_FIGURE)
  return { ...base, ...words, sentence: m.sentence, alt: m.alt, image: { svg, ...EXPORT_FIGURE } }
}

/** the provider, licence, citation and method of an indicator, as the viewer shows them */
export function exportIndicator(ind: Indicator, spec: ReportSpec): ExportIndicator {
  const method = methodFor(ind, spec) ?? 'values'
  return {
    id: ind.id,
    title: ind.title,
    unit: ind.unit_label ?? '',
    provider: providerNames(ind).join(', ') || ind.producer.name,
    licence: licenceText(ind),
    citation: ind.citation?.trim() || 'Each figure carries its own citation.',
    method: [METHOD_NOTES[method], method !== 'values' ? STATUS_NOTE : '', ind.method.summary].filter(Boolean).join(' '),
  }
}

export interface DocInput {
  catalog: Pick<Catalog, 'manifest'>
  idx: CoverageIndex
  spec: ReportSpec
  places: Place[]
  groups: ColumnGroup[]
  /** the values read, by cells.ts cellKey */
  results: Map<string, CellResult>
  permalink: string
  /** YYYY-MM-DD */
  made: string
  axes: 'indicators' | 'places'
  /** the title of a place group (a gazetteer collection) */
  groupTitle: (coll: string) => string
  palette: FigurePalette
  /** the app's name, for the citation line */
  source: string
}

/** the report as a ReportDoc (without the QR, which qr.ts `withQr` adds from the permalink) */
export function buildReportDoc(x: DocInput): ReportDoc {
  const { spec, idx, places, groups, results } = x
  const cells: Record<string, ExportCell> = {}
  for (const p of places) for (const g of groups) for (const i of g.indicators) cells[docKey(p.id, i.id)] = exportCell(i, p, idx, spec, results.get(cellKey(p, i)))
  const has = (p: Place, i: Indicator) => { const v = pickRow(idx, p.id, i)?.last_value; return v != null }
  const plans = exportSections(spec.layout, spec.split, places, groups, has)
  const sections: ExportSection[] = plans.map(s => ({
    title: s.title,
    figures: s.pairs.map(({ place, ind }) => exportFigure(ind, place, cells[docKey(place.id, ind.id)], results.get(cellKey(place, ind)), spec, x.palette)),
  }))
  const figures = sections.flatMap(s => s.figures)
  const undrawn = figures.filter(f => !f.image && f.sentence).length
  const failed = figures.filter(f => !f.image && !f.sentence).length
  const leftOut = [
    spec.layout === 'map-sheet' ? 'The Map sheet\u2019s map: a live map is not drawn into a file; each indicator\u2019s figures stand in for it, and the permalink opens the map.' : 'The locator map: a live map is not drawn into a file; the permalink opens it.',
    ...(spec.layout === 'quad' ? ['The Quad plot: each figure\u2019s status and trend are given in words instead.'] : []),
    'The status and trend glyphs: their words are given in the overview and under each figure.',
    ...(undrawn ? [`${undrawn} ${undrawn === 1 ? 'chart' : 'charts'} of a categorical record or of no values: the sentence is given, the chart is in the live report.`] : []),
    ...(failed ? [`${failed} ${failed === 1 ? 'figure' : 'figures'} whose values did not load when this file was made.`] : []),
  ]
  const nInds = groups.reduce((n, g) => n + g.indicators.length, 0)
  return {
    title: reportTitle(spec),
    made: x.made,
    permalink: x.permalink,
    reportId: specId(spec, x.catalog.manifest.version),
    manifestVersion: x.catalog.manifest.version,
    summary: summaryLine(spec, places.length, nInds),
    layout: LAYOUTS[spec.layout].title,
    caption: STATUS_CAPTION,
    source: x.source,
    rows: x.axes,
    places: places.map(p => ({ id: p.id, name: p.name, group: x.groupTitle(p.coll) })),
    groups: groups.map(g => ({ label: g.term.label || 'Indicators', indicators: g.indicators.map(i => exportIndicator(i, spec)) })),
    cells,
    sections,
    leftOut,
  }
}
