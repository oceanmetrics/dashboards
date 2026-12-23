// the colour scale's state under the Map's layer (scaleState.ts, viewer 0.11.8): the ids asked, the union of places, the domain
// held, and what `<om-ramp>`'s chooser is handed for a grid, under the difference and for Copernicus Marine's tiles
import { describe, expect, it, vi } from 'vitest'
import { SCALE_WHY } from '@oceanmetrics/map/scale'
import type { PlaceRead } from '@oceanmetrics/map/scale/read'
import { heldDomain, placesRead, scaleState, statsIds, tilesView } from './scaleState.ts'
import type { ScaleProps, ScaleView } from './scaleState.ts'

// the reads, as `@oceanmetrics/map/scale/read` gives them (its own tests read real parquet footers): a place's record by its
// first id, the dataset's range; every unit asked is kept
const asked: { place: string[][]; dataset: string[] } = { place: [], dataset: [] }
const RECORDS: Record<string, PlaceRead> = {
  'ONMS:FKNMS': { min: 14.47, max: 33.6, basis: 'cell', first: '1985-04-01', last: '2026-12-20', name: 'Florida Keys National Marine Sanctuary', placeId: 'ONMS:FKNMS' },
  'ONMS:FGBNMS': { min: 16.19, max: 32.49, basis: 'cell', first: '1985-04-01', last: '2026-12-21', name: 'Flower Garden Banks National Marine Sanctuary', placeId: 'NMS:FGBNMS' },
}
vi.mock('@oceanmetrics/map/scale/read', () => ({
  scaleReads: () => ({
    place: async (u: { ids: string[] }) => { asked.place.push(u.ids); return RECORDS[u.ids[0]] ?? { why: 'no statistics are published for this layer at this place' } },
    dataset: async (d: { dataset: string }) => { asked.dataset.push(d.dataset); return { min: -2, max: 34, source: 'colorBar', converted: false } },
  }),
}))

const fk = RECORDS['ONMS:FKNMS']
const name = (id: string) => ({ 'ONMS:FKNMS': 'Florida Keys', 'ONMS:FGBNMS': 'Flower Garden Banks', 'MRGID:1': 'Somewhere' } as Record<string, string>)[id] ?? id

describe('the ids a place\'s statistics are asked under', () => {
  it('its canonical id, the id as drawn, then each earlier one (@oceanmetrics/places/alias)', () => {
    expect(statsIds('ONMS:FKNMS')).toEqual(['ONMS:FKNMS', 'NMS:FKNMS'])
    expect(statsIds('NMS:FKNMS')).toEqual(['ONMS:FKNMS', 'NMS:FKNMS'])
    expect(statsIds('MRGID:8371')).toEqual(['MRGID:8371'])
  })
})

describe('the places drawn as one range', () => {
  it('one place: its record and its name', () => {
    expect(placesRead([fk], name, ['ONMS:FKNMS']).words).toBe('Florida Keys National Marine Sanctuary')
    expect(placesRead([fk], name, ['ONMS:FKNMS']).range).toMatchObject({ min: 14.47, max: 33.6, count: 1, missing: 0 })
  })
  it('several: the union of their records, and how many have none', () => {
    const u = placesRead([fk, RECORDS['ONMS:FGBNMS'], { why: SCALE_WHY.noStats }], name, ['ONMS:FKNMS', 'ONMS:FGBNMS', 'MRGID:1'])
    expect(u.range).toMatchObject({ min: 14.47, max: 33.6, first: '1985-04-01', last: '2026-12-21', count: 2, missing: 1 })
    expect(u.words).toBe('the 2 places drawn (1 more has no published statistics)')
  })
  it('none with a record: the first reason, the places named by their count', () => {
    expect(placesRead([{ why: SCALE_WHY.noStats }, { why: SCALE_WHY.noStats }], name, ['MRGID:1', 'MRGID:2'])).toEqual({ range: { why: SCALE_WHY.noStats }, words: 'the 2 places drawn' })
  })
})

describe('the domain the choice holds the layer to', () => {
  const ds = { min: -2, max: 34, source: 'colorBar' as const, converted: false }
  it('this day: none (the slots draw their own range, in a compare the union of both periods)', () => {
    expect(heldDomain(null, fk, ds)).toBeNull()
    expect(heldDomain('day', fk, ds)).toBeNull()
  })
  it('the place, the dataset, a custom pair', () => {
    expect(heldDomain('place', fk, ds)).toEqual([14.47, 33.6])
    expect(heldDomain('dataset', fk, ds)).toEqual([-2, 34])
    expect(heldDomain('20:30', null, null)).toEqual([20, 30])
  })
  it('a fixed mode still read, or not to be had: none (the legend line says why)', () => {
    expect(heldDomain('place', null, ds)).toBeNull()
    expect(heldDomain('place', { why: SCALE_WHY.noStats }, ds)).toBeNull()
  })
})

// ---- what the chooser is handed ----

function props(o: Partial<ScaleProps> = {}): ScaleProps {
  return {
    value: null, layer: { dataset: 'dhw_5km', variable: 'CRW_SST', baseUrl: 'https://erddap.example/erddap', erddapId: 'dhw_5km', unit: 'Celsius', grain: 'day' },
    root: 'https://storage.example/gazetteer/stats/', placeIds: ['ONMS:FKNMS'], placeName: name, slice: [22.2, 27.1], units: '°C',
    outside: null, anomaly: false, ondomain: () => {}, ...o,
  }
}
const settle = () => new Promise(r => setTimeout(r, 0))
function run(p: ScaleProps) {
  const views: ScaleView[] = []
  const s = scaleState(p, v => views.push(v))
  return { s, views, last: () => views.at(-1)! }
}

describe('a grid in the chooser', () => {
  it('the four modes, this day drawn, the line under the bar; nothing read before the chooser opens', async () => {
    const before = asked.place.length
    const { last } = run(props())
    await settle()
    expect(last().modes).toEqual(['day', 'place', 'dataset', 'custom'])
    expect(last().value).toBeNull()
    expect(last().note).toBe('')
    expect(last().line).toBe('Colour scale: this day\'s own range (22.2 to 27.1 °C), so the colours change from day to day.')
    expect(asked.place.length).toBe(before)
  })
  it('opened: the place\'s record read under its ids and the dataset\'s range, both in the context', async () => {
    const { s, last } = run(props())
    s.open()
    await settle(); await settle()
    expect(asked.place.at(-1)).toEqual(['ONMS:FKNMS', 'NMS:FKNMS'])
    expect(asked.dataset.at(-1)).toBe('dhw_5km')
    expect(last().context).toMatchObject({ place: 'Florida Keys National Marine Sanctuary', placeRange: { min: 14.47, max: 33.6 }, datasetRange: { min: -2, max: 34 }, slice: [22.2, 27.1] })
  })
  it('a held mode: its domain goes back to the map once it is read, and the line says it', async () => {
    const held: ([number, number] | null)[] = []
    const { s, last } = run(props({ value: 'place', ondomain: d => held.push(d) }))
    await settle(); await settle()
    s.update(props({ value: 'place', ondomain: d => held.push(d) }))
    expect(held).toEqual([null, [14.47, 33.6]])
    expect(last().value).toBe('place')
    expect(last().line).toBe('Colour scale held at the lowest and highest daily cell value in Florida Keys National Marine Sanctuary, 1985\u20132026: 14.5 to 33.6 °C.')
  })
  it('several places: the union, said', async () => {
    const held: ([number, number] | null)[] = []
    const { last } = run(props({ value: 'place', placeIds: ['ONMS:FKNMS', 'ONMS:FGBNMS', 'MRGID:1'], ondomain: d => held.push(d) }))
    await settle(); await settle()
    expect(held.at(-1)).toEqual([14.47, 33.6])
    expect(last().line).toBe('Colour scale held at the lowest and highest daily cell value in the 2 places drawn (1 more has no published statistics), 1985\u20132026: 14.5 to 33.6 °C.')
  })
  it('a custom pair: its link value, its domain, the cells beyond it on the line', () => {
    const held: ([number, number] | null)[] = []
    const { last } = run(props({ value: '20:30', outside: { below: 0, above: 3 }, ondomain: d => held.push(d) }))
    expect(held).toEqual([[20, 30]])
    expect(last().value).toBe('20:30')
    expect(last().context.custom).toEqual([20, 30])
    expect(last().line).toMatch(/^Colour scale held at a custom range: 20\.0 to 30\.0 °C\. 3 cells/)
  })
  it('under the difference: the note disables every mode, and the line says why', () => {
    const { last } = run(props({ value: 'place', anomaly: true }))
    expect(last().note).toBe(SCALE_WHY.anomaly)
    expect(last().line).toBe(`Colour scale: ${SCALE_WHY.anomaly}.`)
  })
  it('another layer sends its own domain (none until read), never the last layer\'s', async () => {
    const held: ([number, number] | null)[] = []
    const { s } = run(props({ value: 'dataset', ondomain: d => held.push(d) }))
    await settle(); await settle()
    s.update(props({ value: 'dataset', ondomain: d => held.push(d), layer: { dataset: 'mur', variable: 'sst', baseUrl: 'https://erddap.example/erddap', erddapId: 'jplMURSST41', unit: 'degree_C', grain: 'month' } }))
    await settle(); await settle()
    expect(held).toEqual([null, [-2, 34], null, [-2, 34]])
    expect(asked.dataset.at(-1)).toBe('jplMURSST41')
  })
})

describe('Copernicus Marine\'s tiles in the chooser', () => {
  it('their server\'s range (the default, said as Copernicus Marine\'s) and a custom pair; no domain, nothing read', () => {
    const held: ([number, number] | null)[] = []
    const before = asked.dataset.length
    const { s, last } = run(props({ layer: null, tiles: { variable: 'thetao', range: [-1.79, 29.44] }, ondomain: d => held.push(d) }))
    s.open()
    expect(last().modes).toEqual(['dataset', 'custom'])
    expect(last().value).toBe('dataset')
    expect(last().context.datasetRange).toEqual({ min: -1.79, max: 29.44, source: 'provider', converted: false, by: 'Copernicus Marine' })
    expect(last().line).toBe('')
    expect(held).toEqual([])
    expect(asked.dataset.length).toBe(before)
  })
  it('a grid\'s mode in the link reads as their server\'s range; without it, Whole dataset is disabled with the reason', () => {
    expect(tilesView({ value: 'place', tiles: { variable: 'thetao', range: [0, 1] }, units: null }).value).toBe('dataset')
    expect(tilesView({ value: '5:25', tiles: { variable: 'thetao', range: [0, 1] }, units: null }).value).toBe('5:25')
    expect(tilesView({ value: null, tiles: { variable: 'thetao', range: null }, units: null }).context.datasetRange).toEqual({ why: SCALE_WHY.noDatasetRange })
  })
})
