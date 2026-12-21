import { describe, expect, it } from 'vitest'
import {
  dayWords, layerChoices, leftOutLine, MIN_VIEW_PX, placesBigEnough, sliceAt, slicedIds, sliceOrder, slicePlaces, slicePlacesKey, slotLegendLine, stepDate, waitingPlacesLine, waitingWords,
} from './gridLayer.ts'
import { axisSteps, boxCells, budgetLobes, collectionUrl, gridCredit, gridTitle, gridVia, producersOf, unitLabel } from './gridSlice.ts'
import type { MapPart } from './parts.ts'
import { gridOutline } from '@oceanmetrics/map'

const ind = (id: string, short: string, ds: string, title: string) => ({ id, short, dataset: { id: ds, title, providers: [] } })

describe('the picker\'s choices', () => {
  const inds = [
    ind('erddap:jplMURSST41mday:sst:mean', 'MUR SST', 'erddap:jplMURSST41mday', 'MUR SST monthly'),
    ind('erddap:dhw_5km:CRW_SST:mean', 'SST', 'erddap:dhw_5km', 'CRW 5 km'),
    ind('erddap:dhw_5km:CRW_DHW:max', 'DHW', 'erddap:dhw_5km', 'CRW 5 km'),
    ind('obis:species', 'Species', 'obis', 'OBIS'),
  ]
  it('lists none, then one grid: entry per ERDDAP variable, the shown indicator\'s dataset first', () => {
    expect(layerChoices(inds, { dataset: { id: 'erddap:dhw_5km' } } as never, null).map(c => c.value))
      .toEqual(['', 'grid:dhw_5km:CRW_SST', 'grid:dhw_5km:CRW_DHW', 'grid:jplMURSST41mday:sst'])
  })
  it('a layer the link names that is not listed comes after none', () => {
    const c = layerChoices(inds, null, 'grid:other:v')
    expect(c[1]).toEqual({ value: 'grid:other:v', label: 'other (v)', group: 'From the link' })
  })
})

describe('which places are sliced', () => {
  const home = (slug: string) => ({ slug }) as MapPart['home']
  const part = (o: Partial<MapPart>) => ({ group: 'places', kind: 'vector', derived: false, known: [], only: null, home: home('places'), ...o }) as MapPart
  it('the computed places of a vector group, from its own collection, its chosen ones when chosen in part', () => {
    const s = slicePlaces([part({ known: ['NMS:B', 'NMS:A'] }), part({ group: 'noaa_nerrs', home: home('noaa_nerrs'), known: ['NERR:1', 'NERR:2'], only: ['NERR:2'] })])
    expect(s.places).toEqual([{ coll: 'places', id: 'NMS:A' }, { coll: 'places', id: 'NMS:B' }, { coll: 'noaa_nerrs', id: 'NERR:2' }])
    expect(s.without).toEqual([])
    expect(slicePlacesKey(s)).toBe('places/NMS:A,places/NMS:B,noaa_nerrs/NERR:2')
  })
  it('a reference group (its own WMS) and a derived group have no polygon here: named, not sliced', () => {
    const s = slicePlaces([part({ group: 'fao_high_seas', derived: true, known: ['x'] }), part({ group: 'mr_eez', kind: 'raster', known: ['MRGID:1'] })])
    expect(s.places).toEqual([])
    expect(s.without).toEqual(['fao_high_seas', 'mr_eez'])
  })
})

describe('the cell budget', () => {
  it('counts the cells a box covers, a partial cell as one', () => {
    expect(boxCells([-83.15, 24.3, -80.07, 25.65], [0.05, 0.05])).toBe(62 * 27)
    expect(boxCells([0, 0, 0, 0], [0.05, 0.05])).toBe(1)
  })
  it('keeps places whole: a place with a lobe over the lobe cap is left out, so is one past the total', () => {
    const l = (w: number, e: number) => ({ bbox: [w, 0, e, 1] })
    const r = budgetLobes([
      { place: 'A', lobes: [l(0, 10)] },
      { place: 'B', lobes: [l(0, 5), l(170, 260)] },
      { place: 'C', lobes: [l(0, 30)] },
      { place: 'D', lobes: [l(0, 1)] },
    ], [1, 1], { lobe: 50, total: 35 })
    expect(r.left).toEqual(['B', 'C'])
    expect(r.kept.map(x => x.bbox[2])).toEqual([10, 1])
    expect(r.cells).toBe(11)
  })
  it('reads the axis steps of a collection, 0.05 when not stated', () => {
    expect(axisSteps({ 'cube:dimensions': { longitude: { step: 0.01 }, latitude: { step: 0.01 } } })).toEqual([0.01, 0.01])
    expect(axisSteps({})).toEqual([0.05, 0.05])
  })
})

describe('the step a period asks for', () => {
  it('is the period\'s first day; none is the latest', () => {
    expect(stepDate('2024-07')).toBe('2024-07-01')
    expect(stepDate('2024')).toBe('2024-01-01')
    expect(stepDate('2024-07-16')).toBe('2024-07-16')
    expect(stepDate(null)).toBeNull()
    expect(stepDate('latest')).toBeNull()
  })
})

describe('the legend and the credit', () => {
  const base = { title: 'Sea surface temperature from CRW', t: '2024-07-01', via: gridVia('pae-paha.pacioos.hawaii.edu'), problem: null, units: '°C' }
  const period = (t: string) => t.slice(0, 7)
  it('says loading until the slice is in, then its range', () => {
    expect(slotLegendLine({ ...base, ramp: null }, period)).toBe('Layer: Sea surface temperature from CRW at 2024-07 · grid slice in the browser (DuckDB-WASM) from ERDDAP at pae-paha.pacioos.hawaii.edu · loading the slice…')
    expect(slotLegendLine({ ...base, ramp: { min: 24.123, max: 30.9, colors: [] } }, period)).toBe('Layer: Sea surface temperature from CRW at 2024-07 · grid slice in the browser (DuckDB-WASM) from ERDDAP at pae-paha.pacioos.hawaii.edu · 24.1 to 30.9 °C')
  })
  it('says the problem when there is one, and "the latest time" without t', () => {
    expect(slotLegendLine({ ...base, t: null, problem: 'no data: HTTP 500' }, period)).toMatch(/at the latest time · .* · no data: HTTP 500$/)
  })
  it('names the places left out and the groups without a polygon', () => {
    expect(leftOutLine(['NMS:PMNM'], ['mr_eez'], id => ({ 'NMS:PMNM': 'Papahānaumokuākea', mr_eez: 'EEZs' })[id] ?? id))
      .toBe('not sliced (more than 250,000 cells a request at this grid): Papahānaumokuākea · no polygon to mask here (drawn by their publisher): EEZs')
    expect(leftOutLine([], [], String)).toBe('')
  })
  it('titles the layer by its variable, credits its producers and where it is read', () => {
    const t = gridTitle({ title: 'CRW 5 km' }, { name: 'CRW_SST', description: 'sea surface temperature' })
    expect(t).toBe('Sea surface temperature from CRW 5 km')
    expect(gridCredit(t, producersOf({ providers: [{ name: 'NOAA CRW', roles: ['producer', 'licensor'] }, { name: 'PacIOOS', roles: ['host'] }] }), 'pae-paha.pacioos.hawaii.edu'))
      .toBe('Sea surface temperature from CRW 5 km (NOAA CRW), sliced in the browser from ERDDAP at pae-paha.pacioos.hawaii.edu')
  })
  it('says Celsius (and Kelvin, which the engine converts) as °C', () => {
    expect(unitLabel('Celsius')).toBe('°C')
    expect(unitLabel('degree_C')).toBe('°C')
    expect(unitLabel('kelvin')).toBe('°C')
    expect(unitLabel('Celsius weeks')).toBe('Celsius weeks')
    expect(unitLabel('1')).toBeNull()
  })
  it('reads a dataset\'s collection from the gazetteer', () => {
    expect(collectionUrl('dhw_5km')).toBe('https://storage.oceanmetrics.io/gazetteer/erddap/dhw_5km/collection.json')
  })
})

describe('one row per cell', () => {
  // the two package fixes this Map found (map 0.2.2, engine 0.1.1) replaced indicators' own workarounds; the cell twice where two
  // places' boxes overlap is the engine's regression test now (`sliceSource` reads the lobes with SELECT DISTINCT)
  it('consumer check (map 0.2.2): no square outline on the grids drawn here (CRW 0.05°, MUR 0.01°), so no mesh over the data', () => {
    expect(gridOutline(0.05)).toBeNull()
    expect(gridOutline(0.01)).toBeNull()
  })
})

describe('the places whose fill gives way to the slice', () => {
  const ps = [{ coll: 'places', id: 'NMS:A' }, { coll: 'places', id: 'NMS:PMNM' }]
  it('are the sliced places less the ones left out', () => {
    expect(slicedIds(ps, ['NMS:PMNM'], { problem: null, ramp: null }, true)).toEqual(['NMS:A'])
  })
  it('none without a slot; none when the slice failed whole, so every fill comes back (regression: a 404 left the map empty)', () => {
    expect(slicedIds(ps, [], null, false)).toBeNull()
    expect(slicedIds(ps, [], { problem: 'no data: 404', ramp: null }, true)).toBeNull()
    expect(slicedIds(ps, [], { problem: 'no cells in this period', ramp: { min: 0, max: 1, colors: [] } }, true)).toEqual(['NMS:A', 'NMS:PMNM'])
  })
})

// ---- the day a slice drew (audit 2026-12-19, IND-03) ----

describe('the day a slice drew', () => {
  const period = (t: string) => t.slice(0, 7)
  it('a day in words', () => {
    expect(dayWords('2026-12-17')).toBe('17 Dec 2026')
    expect(dayWords('2026-01-01T12:00:00Z')).toBe('1 Jan 2026')
  })
  it('regression: with no t the slice is named by its own day, never by the indicator\'s latest month', () => {
    expect(sliceAt(null, '2026-12-17', period)).toBe('17 Dec 2026, its last step')
  })
  it('the latest before its slice is in, or without an extent from the server', () => {
    expect(sliceAt(null, null, period)).toBe('the latest time')
  })
  it('a month of a daily layer says which day of it was drawn', () => {
    expect(sliceAt('2026-11-01', '2026-11-01', period)).toBe('2026-11 (the step at 1 Nov 2026)')
  })
  it('a period that is its own day is said once', () => {
    expect(sliceAt('2026-11-01', '2026-11-01', t => t)).toBe('2026-11-01')
  })
  it('a link\'s day, said in words by the Map, is said once (grain=day&t=2026-12-17)', () => {
    expect(sliceAt('2026-12-17', '2026-12-17', dayWords)).toBe('17 Dec 2026')
  })
  it('a period before its slice, or moved into the record (clampLine says that), keeps the period alone', () => {
    expect(sliceAt('2026-11-01', null, period)).toBe('2026-11')
  })
  it('the legend line takes the day', () => {
    const l = { title: 'Sea surface temperature', via: 'grid slice', t: null, ramp: { min: 20, max: 30, colors: [] }, units: '°C' }
    expect(slotLegendLine(l as never, period, '2026-12-17')).toBe('Layer: Sea surface temperature at 17 Dec 2026, its last step · grid slice · 20.0 to 30.0 °C')
  })
})

// ---- the places sliced first, and what the slot waits on (audit 2026-12-19) ----

describe('which places are sliced first', () => {
  const ALL = { places: [{ coll: 'c', id: 'A' }, { coll: 'c', id: 'B' }, { coll: 'c', id: 'C' }], without: [] }
  it('the selected place alone first, then the others in view; one neither selected nor in view waits', () => {
    expect(sliceOrder(ALL, 'B', new Set(['A', 'B']))).toEqual([[{ coll: 'c', id: 'B' }], [{ coll: 'c', id: 'A' }]])
  })
  it('no place selected: the places in view; nothing in view yet: no batch', () => {
    expect(sliceOrder(ALL, null, new Set(['C']))).toEqual([[{ coll: 'c', id: 'C' }]])
    expect(sliceOrder(ALL, null, new Set())).toEqual([])
  })
  it('a selected place the slice does not cover (a reference group\'s) is no batch', () => {
    expect(sliceOrder(ALL, 'MRGID:8456', new Set(['A']))).toEqual([[{ coll: 'c', id: 'A' }]])
  })
  it('a place under MIN_VIEW_PX across waits until it is zoomed to', () => {
    expect(MIN_VIEW_PX).toBe(8)
    expect(placesBigEnough(new Map([['A', 40], ['B', 7.9], ['C', 8]]))).toEqual(['A', 'C'])
  })
  it('the legend says how many wait', () => {
    expect(waitingPlacesLine(4)).toBe('4 more places are sliced when they come into view')
    expect(waitingPlacesLine(1)).toBe('1 more place is sliced when it comes into view')
    expect(waitingPlacesLine(0)).toBe('')
  })
})

describe('what the slot waits on, in words', () => {
  const H = 'pae-paha.pacioos.hawaii.edu'
  it('names each stage: the place, the outlines, the server and the day, a retry, the engine', () => {
    expect(waitingWords({ what: 'places' }, H)).toBe('waiting for a place to come into view')
    expect(waitingWords({ what: 'outlines', n: 1 }, H)).toBe('reading the outlines of 1 place from the gazetteer')
    expect(waitingWords({ what: 'axes' }, H)).toBe('asking pae-paha.pacioos.hawaii.edu for the grid around the places')
    expect(waitingWords({ what: 'slice', day: '2026-12-17T12:00:00Z' }, H)).toBe('asking pae-paha.pacioos.hawaii.edu for 17 Dec 2026')
    expect(waitingWords({ what: 'slice', day: null }, H)).toBe('asking pae-paha.pacioos.hawaii.edu for its latest step')
    expect(waitingWords({ what: 'retry', attempt: 2, tries: 6, reason: 'HTTP 503 Service Unavailable' }, H))
      .toBe('pae-paha.pacioos.hawaii.edu did not answer (HTTP 503 Service Unavailable); asking again, try 3 of 6')
    expect(waitingWords({ what: 'compute', engine: true }, H)).toBe('starting the engine in the browser (DuckDB-WASM, once a page)')
    expect(waitingWords({ what: 'compute', engine: false }, H)).toBe('cutting the slice to the places in the browser')
  })
  it('says how long it has waited from 3 s on', () => {
    expect(waitingWords({ what: 'axes' }, H, 2)).toBe('asking pae-paha.pacioos.hawaii.edu for the grid around the places')
    expect(waitingWords({ what: 'axes' }, H, 12)).toBe('asking pae-paha.pacioos.hawaii.edu for the grid around the places · 12 s')
  })
  it('the legend line says it while the slice is loading', () => {
    const l = { title: 'SST', via: 'grid slice', t: null, problem: null }
    expect(slotLegendLine(l, t => t, null, 'asking h for 17 Dec 2026')).toBe('Layer: SST at the latest time · grid slice · loading the slice: asking h for 17 Dec 2026…')
    expect(slotLegendLine(l, t => t)).toBe('Layer: SST at the latest time · grid slice · loading the slice…')
  })
})
