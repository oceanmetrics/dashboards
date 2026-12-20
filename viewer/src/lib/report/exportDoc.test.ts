import { describe, expect, it } from 'vitest'
import { placeCitation } from '@oceanmetrics/catalog/cards'
import { DEFAULT_SPEC, specId } from '../../../../src/report/spec.ts'
import type { ReportSpec } from '../../../../src/report/spec.ts'
import { cellKey as docKey } from '../../../../src/report/export/doc.ts'
import type { CoverageRow } from '../../../../src/coverage/build.ts'
import type { Catalog, Indicator } from '../data.ts'
import { indexCoverage } from '../matrix.ts'
import type { ColumnGroup } from '../matrix.ts'
import type { PlaceRow } from '../valuesData.ts'
import { cellKey, modelFor } from './cells.ts'
import type { CellResult } from './cells.ts'
import { buildReportDoc, EXPORT_FIGURE, exportCell, exportFigure, exportIndicator, exportSections, STATUS_CAPTION } from './exportDoc.ts'
import type { FigurePalette } from './figureSvg.ts'

const IND = (id: string, o: Partial<Indicator> = {}): Indicator => ({
  id, title: `${id} title`, short: id.toUpperCase(), kind: 'continuous', category: { onms: 'water-quality' }, series: id, lead: true, min_periods: 10,
  status_grain: 'year', status_method: 'iea-sd', recent: 5, time_grains: ['year'], method: { kind: 'x', summary: 'Yearly means.' }, producer: { name: 'erddap-places' },
  dataset: { id: 'd', title: 'D', license: 'CC-BY-4.0', providers: [{ name: 'NOAA CRW', roles: ['producer'] }, { name: 'Host Co', roles: ['host'] }, { name: 'NOAA CRW', roles: ['licensor'] }] },
  collections: [{ coll: 'places', places: 2, rows: 30, path: `values/${id}.parquet` }], unit_label: '°C', decimals: 1, citation: 'NOAA CRW (2018).', ...o,
}) as unknown as Indicator
const SST = IND('sst'), CHL = IND('chl', { citation: undefined }), CAT = IND('cls', { kind: 'categorical', classes: { a: 'Class A' } })
const manifest = { version: '2026.12.01', vocabularies: { onms: { terms: [{ id: 'water-quality', label: 'Water quality' }] } }, indicators: [SST, CHL, CAT] } as unknown as Catalog['manifest']
const cov = (id: string, name: string, ind: string, o: Partial<CoverageRow> = {}): CoverageRow => ({
  place_id: id, place_name: name, coll: 'places', indicator: ind, time_grain: 'year', last_value: 1.25, last_time: '2024-01-01', last_class: null,
  status: 'above', trend: 'up', status_method: 'iea-sd', ...o,
} as CoverageRow)
const idx = indexCoverage([cov('NMS:A', 'Alpha', 'sst'), cov('NMS:B', 'Bravo', 'sst', { status: 'within', trend: null }), cov('NMS:A', 'Alpha', 'chl', { last_value: null, status: null, trend: null })])
const [A, B] = idx.places
const G1: ColumnGroup = { term: { id: 'water-quality', label: 'Water quality' }, indicators: [SST, CHL] }
const G2: ColumnGroup = { term: { id: 'habitat', label: 'Habitat' }, indicators: [CAT] }
const PAL: FigurePalette = { line: 'P-LINE', text: 'P-TEXT', strong: 'P-STRONG', grid: 'P-GRID', axis: 'P-AXIS', window: 'P-WIN', band: 'P-BAND', surface: 'P-SURF', font: 'P-FONT' }
const rows = (id: string, ind: string, n = 20): PlaceRow[] => Array.from({ length: n }, (_, i) => ({ place_id: id, coll: 'places', indicator: ind, time_grain: 'year', time: `${2000 + i}-01-01`, class: null, value: 10 + (i % 3) + (i > 15 ? 5 : 0), n: 1, unit: '°C' }) as PlaceRow)
const ok = (ind: Indicator, p: typeof A, spec: ReportSpec = DEFAULT_SPEC): CellResult => { const r = rows(p.id, ind.id); return { s: 'ok', rows: r, model: modelFor(ind, p, r, spec) } }
const all = () => true

describe('exportSections', () => {
  it('Cards and Dossier are per place, each place\'s indicators in the groups\' order', () => {
    for (const layout of ['cards', 'dossier'] as const) {
      const s = exportSections(layout, null, [A, B], [G1, G2], all)
      expect(s.map(x => x.title)).toEqual(['Alpha', 'Bravo'])
      expect(s[0].pairs.map(p => p.ind.id)).toEqual(['sst', 'chl', 'cls'])
    }
  })
  it('the Scorecard, Small multiples, Quad plot and Map sheet are per indicator, its places in the report\'s order', () => {
    for (const layout of ['scorecard', 'small-multiples', 'quad', 'map-sheet'] as const) {
      const s = exportSections(layout, null, [B, A], [G1, G2], all)
      expect(s.map(x => x.title)).toEqual(['sst title', 'chl title', 'cls title'])
      expect(s[0].pairs.map(p => p.place.id)).toEqual(['NMS:B', 'NMS:A'])
    }
  })
  it('a split report follows its split: by place, or by category', () => {
    expect(exportSections('scorecard', 'place', [A, B], [G1], all).map(x => x.title)).toEqual(['Alpha', 'Bravo'])
    const c = exportSections('cards', 'category', [A, B], [G1, G2], all)
    expect(c.map(x => x.title)).toEqual(['Water quality', 'Habitat'])
    expect(c[0].pairs.map(p => `${p.ind.id}@${p.place.id}`)).toEqual(['sst@NMS:A', 'sst@NMS:B', 'chl@NMS:A', 'chl@NMS:B'])
  })
  it('keeps only the pairs with a value, and drops a section left empty', () => {
    const s = exportSections('scorecard', null, [A, B], [G1, G2], (p, i) => i.id === 'sst' && p.id === 'NMS:B')
    expect(s).toHaveLength(1)
    expect(s[0].pairs.map(p => p.place.id)).toEqual(['NMS:B'])
  })
})

describe('exportCell', () => {
  it('a value: the Scorecard\'s value and period, the status and trend in the status package\'s words', () => {
    expect(exportCell(SST, A, idx, DEFAULT_SPEC, undefined)).toEqual({ value: '1.3 °C (2024)', status: 'above its own record', trend: 'trend up' })
    expect(exportCell(SST, B, idx, DEFAULT_SPEC, undefined)).toEqual({ value: '1.3 °C (2024)', status: 'within its own record', trend: '' })
  })
  it('an empty cell says why in the Matrix\'s words', () => {
    expect(exportCell(CHL, A, idx, DEFAULT_SPEC, undefined).status).toBe('')
    expect(exportCell(CHL, A, idx, DEFAULT_SPEC, undefined).value).toMatch(/^(not computed yet|no data here|—)$/)
  })
  it('a style the coverage rows do not hold reads the card model\'s status, not the row\'s', () => {
    const spec = { ...DEFAULT_SPEC, style: { ...DEFAULT_SPEC.style, recent: 3 } }
    const r = ok(SST, A, spec)
    const m = (r as Extract<CellResult, { s: 'ok' }>).model
    const c = exportCell(SST, A, idx, spec, r)
    expect(c.status).toBe(m.status ? { above: 'above its own record', within: 'within its own record', below: 'below its own record' }[m.status] : 'no status')
  })
})

describe('exportFigure', () => {
  const cell = { value: '1.3 °C (2024)', status: 'above its own record', trend: 'trend up' }
  it('a continuous record: the chart as an SVG of the export size, the card model\'s sentence and alt text, the place\'s citation', () => {
    const r = ok(SST, A) as Extract<CellResult, { s: 'ok' }>
    const f = exportFigure(SST, A, cell, r, DEFAULT_SPEC, PAL)
    expect(f.sentence).toBe(r.model.sentence)
    expect(f.alt).toBe(r.model.alt)
    expect(f.citation).toBe(placeCitation(SST, 'NMS:A'))
    expect(f.value).toBe('1.3 °C (2024)')
    expect(f.image).toMatchObject(EXPORT_FIGURE)
    expect(f.image!.svg).toContain(`viewBox="0 0 ${EXPORT_FIGURE.width} ${EXPORT_FIGURE.height}"`)
    expect(f.image!.svg).toContain(`<desc>${r.model.alt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}</desc>`)
    expect(f.status).toBe(r.model.status === 'above' ? 'above its own record' : r.model.status === 'within' ? 'within its own record' : r.model.status === 'below' ? 'below its own record' : 'no status')
  })
  it('a categorical record has no image, says so, and keeps its sentence', () => {
    const r: CellResult = { s: 'ok', rows: [], model: modelFor(CAT, A, [], DEFAULT_SPEC) }
    const f = exportFigure(CAT, A, cell, r, DEFAULT_SPEC, PAL)
    expect(f.image).toBeNull()
    expect(f.note).toBeTruthy()
  })
  it('values that did not load: no image, no sentence, the reason', () => {
    const f = exportFigure(SST, A, cell, { s: 'error', msg: 'HTTP 404' }, DEFAULT_SPEC, PAL)
    expect(f).toMatchObject({ image: null, sentence: '', note: 'The values did not load: HTTP 404' })
  })
})

describe('exportIndicator', () => {
  it('the provider (producers and licensors, each once), the licence line, the citation and the method words', () => {
    const i = exportIndicator(SST, DEFAULT_SPEC)
    expect(i).toMatchObject({ id: 'sst', title: 'sst title', unit: '°C', provider: 'NOAA CRW', licence: 'CC-BY-4.0', citation: 'NOAA CRW (2018).' })
    expect(i.method).toMatch(/^The recent mean against the long-term mean ± 1 SD of the place’s own record \(CCIEA\)\. Relative to its own record, not better or worse.*Yearly means\.$/)
  })
  it('an indicator with no citation points to each figure\'s', () => {
    expect(exportIndicator(CHL, DEFAULT_SPEC).citation).toBe('Each figure carries its own citation.')
  })
})

describe('buildReportDoc', () => {
  const spec: ReportSpec = { ...DEFAULT_SPEC, layout: 'cards', title: 'My report' }
  const results = new Map<string, CellResult>([[cellKey(A, SST), ok(SST, A)], [cellKey(B, SST), { s: 'error', msg: 'HTTP 500' }]])
  const doc = buildReportDoc({ catalog: { manifest }, idx, spec, places: [A, B], groups: [G1], results, permalink: 'https://x/#view=report', made: '2026-12-20', axes: 'indicators', groupTitle: c => `T:${c}`, palette: PAL, source: 'Test App' })
  it('the header: title, date, permalink, report id, manifest, summary, layout and the status caption', () => {
    expect(doc).toMatchObject({ title: 'My report', made: '2026-12-20', permalink: 'https://x/#view=report', reportId: specId(spec, '2026.12.01'), manifestVersion: '2026.12.01', layout: 'Cards', caption: STATUS_CAPTION, source: 'Test App', rows: 'indicators' })
    expect(doc.summary).toBe('2 places × 2 indicators · Cards · iea-sd')
  })
  it('the places with their group titles, the groups with their indicators, every cell of the overview', () => {
    expect(doc.places).toEqual([{ id: 'NMS:A', name: 'Alpha', group: 'T:places' }, { id: 'NMS:B', name: 'Bravo', group: 'T:places' }])
    expect(doc.groups.map(g => [g.label, g.indicators.map(i => i.id)])).toEqual([['Water quality', ['sst', 'chl']]])
    expect(Object.keys(doc.cells).sort()).toEqual([docKey('NMS:A', 'chl'), docKey('NMS:A', 'sst'), docKey('NMS:B', 'chl'), docKey('NMS:B', 'sst')].sort())
  })
  it('the figures per place (Cards), only the pairs with a value, a failed read counted in what is left out', () => {
    expect(doc.sections.map(s => [s.title, s.figures.map(f => f.indicatorId)])).toEqual([['Alpha', ['sst']], ['Bravo', ['sst']]])
    expect(doc.sections[0].figures[0].image).not.toBeNull()
    expect(doc.leftOut).toContain('1 figure whose values did not load when this file was made.')
    expect(doc.leftOut[0]).toMatch(/^The locator map/)
  })
  it('a report with no title of its own is titled "Report"', () => {
    expect(buildReportDoc({ catalog: { manifest }, idx, spec: DEFAULT_SPEC, places: [A], groups: [G1], results, permalink: 'p', made: 'd', axes: 'places', groupTitle: c => c, palette: PAL, source: 's' }).title).toBe('Report')
  })
})
