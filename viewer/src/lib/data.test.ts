import { describe, expect, it } from 'vitest'
import { absoluteBase, collTitle, GROUP_ORDER, GROUP_TITLES, groupRank, groupTitle, gazetteerHref, gazetteerPlaceHref, loadCatalog, placesPageHref, placesSearchHref, normalizeRow, parseLayers, resolveDataBase } from './data.ts'
import { fetchAll, fetchGroups, groupsOf, missingGroups, withAll, withGroups } from './data.ts'
import type { Catalog } from './data.ts'
import { parquetWriteBuffer } from 'hyparquet-writer'
import type { CoverageParts } from '../../../src/coverage/parts.ts'
import type { CoverageRow } from '../../../src/coverage/build.ts'

describe('resolveDataBase', () => {
  it('?data= wins and always ends in a slash', () => {
    expect(resolveDataBase('?data=https://example.org/ind', false)).toBe('https://example.org/ind/')
    expect(resolveDataBase('?data=./other/', true)).toBe('./other/')
  })
  it('defaults to the repo catalog in dev and the storage host in a build (catalog 0.6.0, the cutover of 2026-10-23)', () => {
    expect(resolveDataBase('', true)).toBe('./catalog/')
    expect(resolveDataBase('?brand=mbon', false)).toBe('https://storage.oceanmetrics.io/indicators/')
    expect(resolveDataBase('?data=', false)).toBe('https://storage.oceanmetrics.io/indicators/')
  })
  it('a relative base is made absolute against the page', () => {
    expect(absoluteBase('./catalog/', 'http://localhost:5181/index.html')).toBe('http://localhost:5181/catalog/')
  })
})

describe('collection titles', () => {
  const g = parseLayers({ layers: [
    { slug: 'mr_eez', title: 'Marine Regions EEZ', n: 285 }, { slug: 'x', collection: 'noaa_nerrs', title: 'NOAA National Estuarine Research Reserves', n: 30, geom_type: 'MultiPolygon' },
    { slug: 'no_title' }, { slug: 'boem_wind_leases', title: 'BOEM offshore wind lease outlines', n: 52 },
  ] })
  it('the short group title wins, then the gazetteer title, then the slug', () => {
    expect(collTitle('mr_eez', g)).toBe('Exclusive Economic Zones')
    expect(collTitle('mr_high_seas')).toBe('High seas')
    expect(collTitle('noaa_nerrs', g)).toBe('National Estuarine Research Reserves')
    expect(collTitle('noaa_sanctuaries')).toBe('National Marine Sanctuaries')
    expect(collTitle('places')).toBe('National Marine Sanctuaries')
    expect(collTitle('boem_wind_leases', g)).toBe('BOEM offshore wind lease outlines')
    expect(collTitle('mystery', g)).toBe('mystery')
  })
  it('the sanctuaries are one group: the superseded slug `places` has its title and its rank through the alias, never an entry of its own', () => {
    expect(Object.keys(GROUP_TITLES)).not.toContain('places')
    expect(GROUP_ORDER).not.toContain('places')
    expect(GROUP_ORDER[0]).toBe('noaa_sanctuaries')
    expect([groupTitle('places'), groupTitle('noaa_sanctuaries'), groupTitle('mystery')]).toEqual(['National Marine Sanctuaries', 'National Marine Sanctuaries', undefined])
    expect([groupRank('places'), groupRank('noaa_sanctuaries'), groupRank('noaa_nerrs'), groupRank('mystery')]).toEqual([0, 0, 1, 1e9])
    // the gazetteer's own title of the old collection ("erddap-places statistics places") never wins over the group's
    expect(collTitle('places', { places: { title: 'erddap-places statistics places', n: 18, geom: 'MultiPolygon' } })).toBe('National Marine Sanctuaries')
  })
  it('layers.json gives the title and the number of places of each collection', () => {
    expect(g.noaa_nerrs).toEqual({ title: 'NOAA National Estuarine Research Reserves', n: 30, geom: 'MultiPolygon' })
    expect(g.no_title).toEqual({ title: 'no_title', n: null, geom: null })
  })
  it('unreadable layers.json gives no layers', () => {
    expect(parseLayers(null)).toEqual({})
    expect(parseLayers({ layers: 'nope' })).toEqual({})
  })
  it('links to the gazetteer: a collection, and a place in it with its colons kept', () => {
    expect(gazetteerHref('noaa_nerrs')).toBe('https://oceanmetrics.io/places/?layers=noaa_nerrs')
    expect(gazetteerPlaceHref('noaa_nerrs', 'NERRS:WEL')).toBe('https://oceanmetrics.io/places/?layers=noaa_nerrs&place=NERRS:WEL')
    expect(gazetteerPlaceHref('boem_wind_leases', 'BOEM:OCS-A 0506')).toBe('https://oceanmetrics.io/places/?layers=boem_wind_leases&place=BOEM:OCS-A%200506')
  })
  it('a place name in the Matrix links to its record page on the places site, the colons kept', () => {
    expect(placesPageHref('NMS:CINMS')).toBe('https://oceanmetrics.io/places/p/NMS:CINMS/')
    expect(placesPageHref('MR:8439/a')).toBe('https://oceanmetrics.io/places/p/MR:8439%2Fa/')
  })
  it('IND-15: a place the gazetteer does not hold links to the places search for its id\'s last part', () => {
    expect(placesSearchHref('ONMS:NOPE')).toBe('https://oceanmetrics.io/places/?q=NOPE')
    expect(placesSearchHref('Florida Keys')).toBe('https://oceanmetrics.io/places/?q=Florida%20Keys')
    expect(placesSearchHref('MRGID:')).toBe('https://oceanmetrics.io/places/?q=MRGID%3A')
  })
})

describe('loading', () => {
  it('bigint counts become numbers', () => {
    expect(normalizeRow({ n_periods: 12n, last_value: 1.5, place_id: 'x' }).n_periods).toBe(12)
  })
  it('a missing file names the file and the base in the error', async () => {
    const fake = (async (u: string) => ({ ok: !u.endsWith('coverage.parquet'), status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) })) as unknown as typeof fetch
    await expect(loadCatalog('http://localhost/c/', fake)).rejects.toThrow('coverage.parquet: HTTP 404 at http://localhost/c/')
  })
})

// ---- the coverage in parts (src/coverage/parts.ts): the first load reads the slim files of the groups the selection shows ----

const crow = (place_id: string, coll: string, extra: Partial<CoverageRow> = {}) => ({ place_id, coll, place_coll: coll, indicator: 'sst', time_grain: 'year', last_value: 1, ...extra }) as CoverageRow
const pq = (rows: CoverageRow[]) => parquetWriteBuffer({ columnData: (['place_id', 'coll', 'place_coll', 'indicator', 'time_grain', 'last_value'] as const).map(name => ({ name, type: name === 'last_value' ? 'DOUBLE' as const : 'STRING' as const, data: rows.map(r => r[name]) as never })) })
const INDEX: CoverageParts = {
  format: 1, manifest_version: 'v', created: 'c', as_of: '2026-12-20', ended_after: {}, columns: [], metrics: [],
  groups: [
    { coll: 'mr_eez', slim: 'coverage/coll=mr_eez/slim.parquet', full: 'coverage/coll=mr_eez/full.parquet', rows: 1, places: [{ id: 'MRGID:1', name: 'One', colls: ['mr_eez', 'places'], display_id: null, lat: null, lon: null }] },
    { coll: 'noaa_sanctuaries', slim: 'coverage/coll=noaa_sanctuaries/slim.parquet', full: 'coverage/coll=noaa_sanctuaries/full.parquet', rows: 1, places: [{ id: 'ONMS:CINMS', name: 'Channel Islands', colls: ['noaa_sanctuaries'], display_id: null, lat: null, lon: null }] },
  ],
}
function fakeStore(files: Record<string, unknown>) {
  const asked: string[] = []
  const fn = (async (u: string) => {
    const key = u.replace('http://localhost/c/', '')
    asked.push(key)
    const f = files[key]
    if (f === undefined) return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }
    return { ok: true, status: 200, json: async () => f, arrayBuffer: async () => f as ArrayBuffer }
  }) as unknown as typeof fetch
  return { fn, asked }
}
const FILES = {
  'indicators.json': { version: 'v', indicators: [], vocabularies: {}, place_sets: [{ id: 'us', title: 'US', groups: ['places', 'mr_eez'] }] },
  'coverage/index.json': INDEX,
  'coverage/coll=mr_eez/slim.parquet': pq([crow('MRGID:1', 'mr_eez')]),
  'coverage/coll=mr_eez/full.parquet': pq([crow('MRGID:1', 'mr_eez', { last_value: 2 })]),
  'coverage/coll=noaa_sanctuaries/slim.parquet': pq([crow('ONMS:CINMS', 'noaa_sanctuaries')]),
  'coverage/coll=noaa_sanctuaries/full.parquet': pq([crow('ONMS:CINMS', 'noaa_sanctuaries', { last_value: 3 })]),
  'coverage.parquet': pq([crow('MRGID:1', 'mr_eez', { last_value: 2 }), crow('ONMS:CINMS', 'noaa_sanctuaries', { last_value: 3 })]),
}

describe('the groups a selection shows', () => {
  const sets = FILES['indicators.json'].place_sets
  it('coll: its group (a superseded slug is its collection), set: its groups, a place id the group that lists it; in the index’s order', () => {
    expect(groupsOf({ include: ['coll:places'] }, INDEX)).toEqual(['noaa_sanctuaries'])
    expect(groupsOf({ include: ['set:us'] }, INDEX, sets)).toEqual(['mr_eez', 'noaa_sanctuaries'])
    expect(groupsOf({ include: ['NMS:CINMS', 'MRGID:1'] }, INDEX)).toEqual(['mr_eez', 'noaa_sanctuaries'])
  })
  it('a slug no group has: the groups whose places its values collection holds; a group not computed: none', () => {
    expect(groupsOf({ include: ['coll:noaa_nerrs'] }, { groups: [{ ...INDEX.groups[0], places: [{ ...INDEX.groups[0].places[0], colls: ['noaa_nerrs'] }] }] })).toEqual(['mr_eez'])
    expect(groupsOf({ include: ['coll:boem_wind_leases'] }, INDEX)).toEqual([])
  })
  it('every place (*) needs every group; a place no group lists (not computed: no coverage row) needs none', () => {
    expect(groupsOf({ include: ['*'] }, INDEX)).toBe('all')
    expect(groupsOf({ include: ['coll:mr_eez', 'NERRS:WEL'] }, INDEX)).toEqual(['mr_eez'])
  })
})

describe('reading the coverage in parts', () => {
  it('the first load reads the index and the slim files of the groups asked for, not coverage.parquet', async () => {
    const { fn, asked } = fakeStore(FILES)
    const c = await loadCatalog('http://localhost/c/', fn, (m, ix) => groupsOf({ include: ['coll:places'] }, ix, m.place_sets))
    expect(asked.sort()).toEqual(['coverage/coll=noaa_sanctuaries/slim.parquet', 'coverage/index.json', 'indicators.json'])
    expect(c.coverage.map(r => r.place_id)).toEqual(['ONMS:CINMS'])
    expect([c.parts?.all, [...c.parts!.loaded]]).toEqual([false, [['noaa_sanctuaries', 'slim']]])
  })
  it('without the index, of another format, or for every group, the whole coverage.parquet; without `want`, no index is asked for', async () => {
    for (const files of [{ ...FILES, 'coverage/index.json': undefined }, { ...FILES, 'coverage/index.json': { ...INDEX, format: 2 } }]) {
      const c = await loadCatalog('http://localhost/c/', fakeStore(files).fn, () => ['mr_eez'])
      expect([c.coverage.length, c.parts ?? null]).toEqual([2, null])
    }
    const all = await loadCatalog('http://localhost/c/', fakeStore(FILES).fn, () => 'all')
    expect([all.coverage.length, all.parts?.all]).toEqual([2, true])
    const { fn, asked } = fakeStore(FILES)
    expect((await loadCatalog('http://localhost/c/', fn)).parts ?? null).toBeNull()
    expect(asked.sort()).toEqual(['coverage.parquet', 'indicators.json'])
  })
  it('a group is read once at a level; a full read counts as slim, and a group the index lacks is skipped', async () => {
    const { fn, asked } = fakeStore(FILES)
    let c = await loadCatalog('http://localhost/c/', fn, () => ['noaa_sanctuaries'])
    expect(missingGroups(c, ['noaa_sanctuaries', 'mr_eez', 'nowhere'], 'slim')).toEqual(['mr_eez'])
    c = withGroups(c, await fetchGroups(c, ['noaa_sanctuaries'], 'full', fn), 'full')
    expect(missingGroups(c, ['noaa_sanctuaries'], 'slim')).toEqual([])
    expect(c.coverage.map(r => [r.place_id, r.last_value])).toEqual([['ONMS:CINMS', 3]])
    c = withGroups(c, await fetchGroups(c, ['noaa_sanctuaries'], 'full', fn), 'full')
    expect(asked.filter(k => k.includes('noaa_sanctuaries/full')).length).toBe(1)
  })
  it('a read that lands late merges into the catalog of the moment: slim rows never replace a full group, nothing replaces the whole table', async () => {
    const base = await loadCatalog('http://localhost/c/', fakeStore(FILES).fn, () => ['noaa_sanctuaries'])
    const full = withGroups(base, new Map([['noaa_sanctuaries', [crow('ONMS:CINMS', 'noaa_sanctuaries', { last_value: 3 })]]]), 'full')
    const late = withGroups(full, new Map([['noaa_sanctuaries', [crow('ONMS:CINMS', 'noaa_sanctuaries')]], ['mr_eez', [crow('MRGID:1', 'mr_eez')]]]), 'slim')
    expect(late.coverage.map(r => [r.place_id, r.last_value])).toEqual([['ONMS:CINMS', 3], ['MRGID:1', 1]])
    expect([...late.parts!.loaded]).toEqual([['noaa_sanctuaries', 'full'], ['mr_eez', 'slim']])
    const whole: Catalog = withAll(late, await fetchAll(late, fakeStore(FILES).fn))
    expect([whole.coverage.length, whole.parts?.all, withGroups(whole, new Map([['mr_eez', []]]), 'full')]).toEqual([2, true, whole])
  })
})
