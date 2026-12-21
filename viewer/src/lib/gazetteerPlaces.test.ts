import { afterEach, describe, expect, it } from 'vitest'
import { parquetWriteBuffer } from 'hyparquet-writer'
import { createClient } from '@oceanmetrics/places'
import type { IndexPlace } from '@oceanmetrics/places'
import type { CoverageRow } from '../../../src/coverage/build.ts'
import { clearGazetteerClient, clearGazetteerPlaces, findPlace, gazetteerClient, indexRow, isPolygonLayer, loadGazetteerPlaces, pickerClient, placesByCollection, placeUniverse, readIndexRows, selectionNeedsGazetteer } from './gazetteerPlaces.ts'
import { indexCoverage } from './matrix.ts'
import type { Layers } from './data.ts'

const cov = (place_id: string, place_name: string, place_coll: string): CoverageRow => ({
  place_id, place_name, coll: place_coll, place_coll, indicator: 'sst', time_grain: 'year', t0: '2000-01-01', t1: '2020-01-01', n_periods: 21,
  last_time: '2020-01-01', last_value: 1, last_class: null, status_method: 'iea-sd', status: 'above', trend: 'flat', recent_mean: null, recent_from: null,
  recent_to: null, lt_mean: null, lt_sd: null, why: null, sentence: 's', spark: '[]',
}) as CoverageRow
const idx = indexCoverage([cov('NMS:A', 'Alpha', 'places'), cov('NMS:B', 'Bravo', 'places'), cov('MRGID:1', 'Zed EEZ', 'mr_eez')])
const layers: Layers = {
  places: { title: 'Sanctuaries', n: 2, geom: 'MultiPolygon' }, mr_eez: { title: 'EEZs', n: 3, geom: 'MultiPolygon' },
  noaa_nerrs: { title: 'NERRs', n: 2, geom: 'MultiPolygon' }, calcofi_stations: { title: 'Stations', n: 2, geom: 'Point' },
}
const ROWS = [
  { place_id: 'NERRS:WEL', name: 'Wells', collection: 'noaa_nerrs' }, { place_id: 'NERRS:ACE', name: 'ACE Basin', collection: 'noaa_nerrs' },
  { place_id: 'MRGID:1', name: 'Zed EEZ (index name)', collection: 'mr_eez' }, { place_id: 'MRGID:2', name: 'Other EEZ', collection: 'mr_eez' },
  { place_id: 'CALCOFI:1', name: 'Station 1', collection: 'calcofi_stations' }, { place_id: '', name: 'no id', collection: 'mr_eez' }, { place_id: 'X:1', name: 'no coll', collection: '' },
]

afterEach(() => { clearGazetteerPlaces(); clearGazetteerClient() })

// a places index as the gazetteer publishes it (three of its columns), and a fetch that serves it and counts what is asked
const BASE = 'https://gazetteer.test/gazetteer/'
const INDEX = parquetWriteBuffer({ columnData: (['place_id', 'name', 'collection'] as const).map(name => ({ name, type: 'STRING' as const, data: ROWS.map(r => r[name]) })) })
const serving = () => {
  const asked: string[] = []
  const fetch = (async (url: string) => {
    asked.push(String(url))
    if (String(url).endsWith('index/places_index.parquet')) return new Response(INDEX)
    if (String(url).endsWith('index/layers.json')) return Response.json([])
    return new Response(null, { status: 404 })
  }) as typeof globalThis.fetch
  return { asked, fetch, indexReads: () => asked.filter(u => u.endsWith('places_index.parquet')).length }
}
const place = (over: Partial<IndexPlace>): IndexPlace => ({
  place_id: 'X:1', name: 'X', authority: '', place_type: '', geom_type: null, collection: 'c', bbox: null as unknown as IndexPlace['bbox'], centroid: null,
  area_km2: null, license: null, attribution: null, version: null, updated: null, group_id: null, source_id: null, url: null, keywords: null, ...over,
}) as IndexPlace

describe('one read of the places index for the viewer and the place picker', () => {
  it('the viewer\'s read and the picker\'s (its client, search with the total) fetch the index once, whichever asks first', async () => {
    const s = serving()
    let made = 0
    void gazetteerClient(async () => { made++; return createClient({ base: BASE, fetch: s.fetch }) })
    // the picker asks first (a collection opened), the viewer at once after (the same view event), then a search
    const [rows, gaz] = await Promise.all([pickerClient.loadIndex(), loadGazetteerPlaces()])
    const found = await pickerClient.searchWithTotal!('wells', {})
    expect(s.indexReads()).toBe(1)
    expect(made).toBe(1)
    expect(rows.length).toBe(ROWS.length)
    expect(gaz.get('noaa_nerrs')!.map(p => p.id)).toEqual(['NERRS:ACE', 'NERRS:WEL'])
    expect(found.hits.map(h => h.place_id)).toEqual(['NERRS:WEL'])
    expect(found.total).toBe(1)
    // the viewer's later reads (another view, the Place view's lookup) and the picker's next open read nothing more
    await readIndexRows()
    await pickerClient.loadIndex()
    expect(s.indexReads()).toBe(1)
  })
  it('the picker\'s client is the viewer\'s: its manifest comes from the same client', async () => {
    const s = serving()
    void gazetteerClient(async () => createClient({ base: BASE, fetch: s.fetch }))
    await pickerClient.listLayers()
    await (await gazetteerClient()).listLayers()
    expect(s.asked.filter(u => u.endsWith('layers.json'))).toEqual([`${BASE}index/layers.json`])
  })
  it('the client is made once; a failure to make it is not kept', async () => {
    let n = 0
    const make = async () => { n++; return createClient({ base: BASE, fetch: serving().fetch }) }
    const a = await gazetteerClient(make)
    expect(await gazetteerClient(make)).toBe(a)
    expect(n).toBe(1)
    clearGazetteerClient()
    await expect(gazetteerClient(async () => { throw new Error('offline') })).rejects.toThrow('offline')
    expect(await gazetteerClient(make)).not.toBe(a)
    expect(n).toBe(2)
  })
  it('a row of the client\'s index is the viewer\'s: its bbox [xmin, ymin, xmax, ymax] gives the same centre as the coverage builder\'s', () => {
    const g = placesByCollection([
      indexRow(place({ place_id: 'X:1', name: 'Aleutian', collection: 'c', bbox: [167.64, 47.8, 195, 54] })),
      indexRow(place({ place_id: 'X:2', name: '', collection: 'c' })),
    ])
    const at = (id: string) => g.get('c')!.find(p => p.id === id)!
    expect([at('X:1').lat, at('X:1').lon]).toEqual([50.9, -178.68])
    expect([at('X:2').name, at('X:2').lat]).toEqual(['X:2', undefined])
  })
})

describe('the gazetteer index as places', () => {
  it('a place carries the centre of its bbox, the same number the coverage builder writes; a place with no bbox has none', () => {
    const g = placesByCollection([
      { place_id: 'X:1', name: 'Aleutian', collection: 'c', bbox: { xmin: 167.64, ymin: 47.8, xmax: 195, ymax: 54 } },
      { place_id: 'X:2', name: 'Wells', collection: 'c', bbox: { xmin: -70.7, ymin: 43.2, xmax: -70.3, ymax: 43.4 } },
      { place_id: 'X:3', name: 'Nowhere', collection: 'c', bbox: null },
      { place_id: 'X:4', name: 'Nobbox', collection: 'c' },
    ])
    const at = (id: string) => g.get('c')!.find(p => p.id === id)!
    expect([at('X:1').lat, at('X:1').lon]).toEqual([50.9, -178.68])
    expect([at('X:2').lat, at('X:2').lon]).toEqual([43.3, -70.5])
    expect([at('X:3').lat, at('X:3').lon, at('X:4').lat]).toEqual([undefined, undefined, undefined])
  })
  it('groups rows by collection, by name; a row without an id or a collection is skipped; a missing name is the id', () => {
    const g = placesByCollection([...ROWS, { place_id: 'NERRS:X', name: null, collection: 'noaa_nerrs' }])
    expect([...g.keys()]).toEqual(['noaa_nerrs', 'mr_eez', 'calcofi_stations'])
    expect(g.get('noaa_nerrs')!.map(p => [p.id, p.name])).toEqual([['NERRS:ACE', 'ACE Basin'], ['NERRS:X', 'NERRS:X'], ['NERRS:WEL', 'Wells']])
    expect(g.get('mr_eez')!.map(p => p.id)).toEqual(['MRGID:2', 'MRGID:1'])
  })
  it('loads once and caches the answer; a failure is not cached', async () => {
    let n = 0
    const read = async () => { n++; return ROWS }
    const a = await loadGazetteerPlaces(read)
    const b = await loadGazetteerPlaces(read)
    expect(a).toBe(b)
    expect(n).toBe(1)
    clearGazetteerPlaces()
    await expect(loadGazetteerPlaces(async () => { throw new Error('offline') })).rejects.toThrow('offline')
    await expect(loadGazetteerPlaces(async () => ROWS)).resolves.toBeInstanceOf(Map)
  })
})

describe('a place link checked against the gazetteer (IND-15)', () => {
  const g = placesByCollection([...ROWS, { place_id: 'ONMS:CINMS', name: 'Channel Islands', collection: 'noaa_sanctuaries' }])
  it('finds a place of any collection, a point layer too, and under its other id', () => {
    expect(findPlace(g, 'NERRS:WEL')?.name).toBe('Wells')
    expect(findPlace(g, 'CALCOFI:1')?.coll).toBe('calcofi_stations')
    expect(findPlace(g, 'NMS:CINMS')?.id).toBe('ONMS:CINMS')
  })
  it('a place the gazetteer does not hold is null', () => {
    expect(findPlace(g, 'ONMS:NOPE')).toBeNull()
  })
})

describe('the universe of places a selection can name', () => {
  it('is the computed places before the gazetteer is read', () => {
    expect(placeUniverse(idx, null, layers)).toBe(idx.places)
  })
  it('adds the gazetteer\'s places of polygon collections that the coverage lacks; a computed place keeps its coverage name', () => {
    const u = placeUniverse(idx, placesByCollection(ROWS), layers)
    expect(u.map(p => p.id)).toEqual(['NMS:A', 'NMS:B', 'MRGID:1', 'NERRS:ACE', 'NERRS:WEL', 'MRGID:2'])
    expect(u.find(p => p.id === 'MRGID:1')!.name).toBe('Zed EEZ')
  })
  it('leaves out the line and point layers', () => {
    expect(isPolygonLayer('MultiPolygon')).toBe(true)
    expect(isPolygonLayer('Point')).toBe(false)
    expect(isPolygonLayer(null)).toBe(false)
    expect(placeUniverse(idx, placesByCollection(ROWS), layers).some(p => p.coll === 'calcofi_stations')).toBe(false)
  })
})

describe('when the selection needs the gazetteer', () => {
  const sets = [{ id: 'political', title: 'Ocean by jurisdiction', groups: ['mr_eez', 'fao_high_seas'] }]
  const sel = (...include: string[]) => ({ include, exclude: [], context: false })
  it('not for a group whose places are all computed (the default sanctuaries)', () => {
    expect(selectionNeedsGazetteer(sel('coll:places'), idx, layers, sets)).toBe(false)
    expect(selectionNeedsGazetteer(sel('*'), idx, layers, sets)).toBe(false)
    expect(selectionNeedsGazetteer(sel('none'), idx, layers, sets)).toBe(false)
  })
  it('for a group nothing of which is computed', () => {
    expect(selectionNeedsGazetteer(sel('coll:noaa_nerrs'), idx, layers, sets)).toBe(true)
  })
  it('for a group with more places in the gazetteer than computed (EEZs: 1 of 3)', () => {
    expect(selectionNeedsGazetteer(sel('coll:mr_eez'), idx, layers, sets)).toBe(true)
    expect(selectionNeedsGazetteer(sel('set:political'), idx, layers, sets)).toBe(true)
  })
  it('for a place id the coverage does not know, not for one it knows', () => {
    expect(selectionNeedsGazetteer(sel('NERRS:WEL'), idx, layers, sets)).toBe(true)
    expect(selectionNeedsGazetteer(sel('NMS:A'), idx, layers, sets)).toBe(false)
  })
  it('not while layers.json has not loaded and the group has computed places (the count is not known yet)', () => {
    expect(selectionNeedsGazetteer(sel('coll:mr_eez'), idx, {}, sets)).toBe(false)
  })
})
