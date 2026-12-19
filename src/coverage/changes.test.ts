// the change-feed CLI (src/coverage/changes.ts) on a fixture pair: the exact files, a same-day re-run, a quiet day
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parquetWriteBuffer } from 'hyparquet-writer'
import { asyncBufferFromFile, parquetReadObjects } from 'hyparquet'
import { validate } from '@oceanmetrics/catalog/validate'
import { CATALOG_OPENED, dayRows, DIFF_COLUMNS, foldOpened, inFeedNames, inLaterNames, mergeRenamed, run } from './changes.ts'
import type { ChangeRow, DiffRow } from '@oceanmetrics/catalog/changes'

type Row = Record<(typeof DIFF_COLUMNS)[number], string | number | null>
const r = (place_id: string, indicator: string, time_grain: string, last_time: string | null, last_value: number | null, status: string | null = null, status_method: string | null = null): Row =>
  ({ place_id, place_name: place_id === 'NMS:A' ? 'Alpha Sanctuary' : 'Eez One', coll: place_id.startsWith('NMS') ? 'places' : 'mr_eez', place_coll: place_id.startsWith('NMS') ? 'places' : 'mr_eez', indicator, time_grain, last_time, last_value, status_method, status })
const BEFORE = [
  r('NMS:A', 'erddap:sst:mean', 'year', '2024-01-01', 15.2, 'within', 'iea-sd'),
  r('MRGID:1', 'erddap:sst:mean', 'year', '2024-01-01', 20.1, 'within', 'iea-sd'),
]
const AFTER = [
  r('NMS:A', 'erddap:sst:mean', 'year', '2025-01-01', 16.05, 'above', 'iea-sd'),
  r('NMS:A', 'obis:records', 'year', '2024-01-01', 120, null, 'values'),
  r('MRGID:1', 'erddap:sst:mean', 'year', '2024-01-01', 20.1, 'within', 'iea-sd'),
]
const MANIFEST = {
  version: '2026.10.23',
  indicators: [
    { id: 'erddap:sst:mean', title: 'Sea surface temperature', kind: 'continuous', series: 'sst', lead: true, status_grain: 'year', status_method: 'iea-sd', unit_label: '°C', decimals: 1 },
    { id: 'obis:records', title: 'OBIS records', kind: 'continuous', series: 'obis', lead: true, status_grain: 'year', status_method: 'values', unit_label: 'records', decimals: 0 },
  ],
  place_sets: [{ id: 'political', title: 'Political boundaries', groups: ['mr_eez'] }],
}

const parquet = (rows: Row[]) => Buffer.from(parquetWriteBuffer({
  columnData: DIFF_COLUMNS.map(name => ({ name, type: name === 'last_value' ? 'DOUBLE' : 'STRING', data: rows.map(x => x[name]) as never })),
}))
function catalog(rows: Row[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'om-changes-'))
  writeFileSync(join(dir, 'coverage.parquet'), parquet(rows))
  writeFileSync(join(dir, 'indicators.json'), JSON.stringify(MANIFEST))
  return dir
}
function prevFile(rows: Row[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'om-prev-'))
  writeFileSync(join(dir, 'coverage.parquet'), parquet(rows))
  return join(dir, 'coverage.parquet')
}
const tree = (dir: string, sub: string): string[] => existsSync(join(dir, sub)) ? readdirSync(join(dir, sub)).sort().map(f => `${sub}/${f}`) : []
const json = (dir: string, p: string) => JSON.parse(readFileSync(join(dir, p), 'utf8'))
const opts = (cat: string, prev: string, published = 'none', checkedAt = '2026-10-23T08:21:40Z') => ({ catalog: cat, prev, published, date: '2026-10-23', checkedAt })

describe('changes:build on a fixture pair', () => {
  it('writes the exact files: the day\'s change file (json, parquet), latest.json, a feed per place, collection and set, and the index', async () => {
    const cat = catalog(AFTER)
    const { rows } = await run(opts(cat, prevFile(BEFORE)))
    expect(rows.map(x => `${x.place_id} ${x.indicator} ${x.kind}`)).toEqual(['NMS:A erddap:sst:mean status', 'NMS:A obis:records new'])
    expect(tree(cat, 'changes')).toEqual(['changes/2026-10-23.json', 'changes/2026-10-23.parquet', 'changes/latest.json'])
    expect(tree(cat, 'feeds')).toEqual([
      'feeds/all.xml', 'feeds/coll=mr_eez.xml', 'feeds/coll=places.xml', 'feeds/index.json', 'feeds/place=MRGID:1.xml', 'feeds/place=NMS:A.xml', 'feeds/set=political.xml',
    ])
    const day = json(cat, 'changes/2026-10-23.json')
    expect(day.map((x: { sentence: string }) => x.sentence)).toEqual([
      'Sea surface temperature in Alpha Sanctuary is now above its own record (2025); it was within its own record.',
      'OBIS records in Alpha Sanctuary has its first value: 120 records for 2024.',
    ])
    const pq = await parquetReadObjects({ file: await asyncBufferFromFile(join(cat, 'changes/2026-10-23.parquet')) })
    expect(pq.map(x => [x.place_id, x.kind, x.to_status, x.value])).toEqual([['NMS:A', 'status', 'above', 16.05], ['NMS:A', 'new', null, 120]])
    expect(json(cat, 'changes/latest.json')).toEqual({
      date: '2026-10-23', checked_at: '2026-10-23T08:21:40Z', manifest_version: '2026.10.23', counts: { status: 1, new: 1, period: 0 },
      hrefs: { json: 'changes/2026-10-23.json', parquet: 'changes/2026-10-23.parquet', feeds: 'feeds/index.json' },
      recent: [{ date: '2026-10-23', href: 'changes/2026-10-23.json', counts: { status: 1, new: 1, period: 0 } }],
    })
    expect(validate('changes-latest', json(cat, 'changes/latest.json')).errors).toEqual([])
    const idx = json(cat, 'feeds/index.json')
    expect(validate('feeds-index', idx).errors).toEqual([])
    expect(idx.feeds.map((f: { id: string; entries: number }) => `${f.id} ${f.entries}`)).toEqual(['all 2', 'places 2', 'mr_eez 0', 'political 0', 'NMS:A 2', 'MRGID:1 0'])
    const cinms = readFileSync(join(cat, 'feeds/place=NMS:A.xml'), 'utf8')
    expect(cinms).toContain('<id>tag:oceanmetrics.io,2026:changes/2026-10-23/NMS:A/places/erddap:sst:mean/status</id>')
    expect(readFileSync(join(cat, 'feeds/place=MRGID:1.xml'), 'utf8')).toContain('<subtitle>No change seen yet.</subtitle>')
  })

  it('a same-day re-run against the published files adds nothing and writes the same change file and feeds', async () => {
    const first = catalog(AFTER)
    await run(opts(first, prevFile(BEFORE)))
    // the publish moved coverage.parquet: the re-run diffs the new build against it, and reads the day's published file
    const again = catalog(AFTER)
    const { rows } = await run(opts(again, join(first, 'coverage.parquet'), first, '2026-10-23T09:00:00Z'))
    expect(rows).toHaveLength(2)
    for (const p of ['changes/2026-10-23.json', 'feeds/all.xml', 'feeds/place=NMS:A.xml'])
      expect(readFileSync(join(again, p), 'utf8')).toBe(readFileSync(join(first, p), 'utf8'))
    expect(json(again, 'changes/latest.json').checked_at).toBe('2026-10-23T09:00:00Z')
    expect(json(again, 'changes/latest.json').counts).toEqual({ status: 1, new: 1, period: 0 })
  })

  it('a quiet day writes latest.json and the feeds only, and keeps the last change file as the pointer', async () => {
    const quiet = catalog(AFTER)
    const { files, rows } = await run({ ...opts(quiet, prevFile(AFTER), 'none'), date: '2026-10-24' })
    expect(rows).toEqual([])
    expect(files.filter(f => f.startsWith('changes/'))).toEqual(['changes/latest.json'])
    expect(json(quiet, 'changes/latest.json')).toMatchObject({ date: null, counts: { status: 0, new: 0, period: 0 }, hrefs: { json: null, parquet: null }, recent: [] })
    // with the published history: the pointer stays on the last non-empty day
    const published = catalog(AFTER)
    await run(opts(published, prevFile(BEFORE)))
    const next = catalog(AFTER)
    await run({ ...opts(next, prevFile(AFTER), published), date: '2026-10-24' })
    expect(tree(next, 'changes')).toEqual(['changes/latest.json'])
    expect(json(next, 'changes/latest.json')).toMatchObject({ date: '2026-10-23', hrefs: { json: 'changes/2026-10-23.json' }, recent: [{ date: '2026-10-23' }] })
    expect(json(next, 'feeds/index.json').feeds[0].entries).toBe(2)
  })

  it('an old coverage table without place_name or place_coll still diffs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'om-old-'))
    const cols = DIFF_COLUMNS.filter(c => c !== 'place_name' && c !== 'place_coll')
    writeFileSync(join(dir, 'coverage.parquet'), Buffer.from(parquetWriteBuffer({
      columnData: cols.map(name => ({ name, type: name === 'last_value' ? 'DOUBLE' : 'STRING', data: BEFORE.map(x => x[name]) as never })),
    })))
    const cat = catalog(AFTER)
    const { rows } = await run(opts(cat, join(dir, 'coverage.parquet')))
    expect(rows).toHaveLength(2)
  })
})

describe('the catalog opening in the feeds', () => {
  const row = (place_id: string, indicator: string, kind: ChangeRow['kind'], seen: string): ChangeRow => ({
    place_id, place_name: place_id === 'NMS:A' ? 'Alpha Sanctuary' : null, coll: 'places', place_coll: 'places', indicator, kind, time_grain: 'year',
    from_status: null, to_status: null, from_time: null, to_time: '2025-01-01', value: 1, unit: null, sentence: `${indicator} ${kind}`, seen,
  })
  it('folds the opening day\'s new rows to one entry per place, in place of its first; other days and kinds untouched', () => {
    expect(CATALOG_OPENED).toBe('2026-10-20')
    const rows = [
      row('NMS:A', 'a:1', 'new', '2026-10-23'),
      row('NMS:A', 'a:1', 'new', '2026-10-20'), row('NMS:B', 'a:1', 'new', '2026-10-20'), row('NMS:A', 'a:2', 'new', '2026-10-20'),
      row('NMS:A', 'a:3', 'status', '2026-10-20'),
    ]
    expect(foldOpened(rows).map(r => [r.place_id, r.indicator, r.kind, r.seen, r.sentence])).toEqual([
      ['NMS:A', 'a:1', 'new', '2026-10-23', 'a:1 new'],
      ['NMS:A', '', 'new', '2026-10-20', 'Catalog opened: 2 indicators in Alpha Sanctuary have their first values (the first full build, 2026-10-20).'],
      ['NMS:B', '', 'new', '2026-10-20', 'Catalog opened: 1 indicator in NMS:B has its first values (the first full build, 2026-10-20).'],
      ['NMS:A', 'a:3', 'status', '2026-10-20', 'a:3 status'],
    ])
  })
  it('the change file keeps every row; the feed links the place view with no indicator', async () => {
    const cat = catalog(AFTER)
    await run({ ...opts(cat, prevFile(BEFORE)), date: '2026-10-20' })
    expect(json(cat, 'changes/2026-10-20.json')).toHaveLength(2)
    const feed = readFileSync(join(cat, 'feeds/place=NMS:A.xml'), 'utf8')
    expect(feed.match(/<entry>/g)).toHaveLength(2)   // the status row and one fold
    expect(feed).toContain('Catalog opened: 1 indicator in Alpha Sanctuary has its first values')
    expect(feed).toContain('href="https://oceanmetrics.io/indicators/#view=place&amp;place=NMS:A&amp;coll=places"/>')
    expect(validate('feeds-index', json(cat, 'feeds/index.json')).errors).toEqual([])
  })
})

// the one sanctuary collection (2026-12-19): `places` / `NMS:<CODE>` became `noaa_sanctuaries` / `ONMS:<CODE>`. the
// alias is @oceanmetrics/catalog's; the synthetic NMS:A is ONMS:A by it
describe('one place across a rename', () => {
  /** a row as the catalog names it after the cut */
  const cut = (x: Row): Row => (String(x.place_id).startsWith('NMS:') ? { ...x, place_id: `O${x.place_id}`, coll: 'noaa_sanctuaries', place_coll: 'noaa_sanctuaries' } : x)
  const diff = (before: Row[], after: Row[], published: ChangeRow[] = []) =>
    dayRows(before as unknown as DiffRow[], after as unknown as DiffRow[], '2026-12-19', MANIFEST as never, published)
  const SST = (place: string, time: string, value: number, status: string) => r(place, 'erddap:sst:mean', 'year', time, value, status, 'iea-sd')

  it('regression: a pure rename is no change (earlier NMS:A in places, later ONMS:A in noaa_sanctuaries, equal values)', () => {
    expect(diff(AFTER, AFTER.map(cut))).toEqual([])
  })

  it('a real status change across the rename is exactly one row, under the later names', () => {
    const rows = diff(BEFORE, AFTER.filter(x => x.indicator === 'erddap:sst:mean').map(cut))
    expect(rows.map(x => [x.place_id, x.coll, x.place_coll, x.indicator, x.kind, x.from_status, x.to_status, x.from_time, x.to_time])).toEqual([
      ['ONMS:A', 'noaa_sanctuaries', 'noaa_sanctuaries', 'erddap:sst:mean', 'status', 'within', 'above', '2024-01-01', '2025-01-01'],
    ])
  })

  it('a later period across the rename is a period row, and a first value under the new names is still new', () => {
    const before = [SST('NMS:A', '2024-01-01', 15.2, 'within')]
    const after = [cut(SST('NMS:A', '2025-01-01', 15.3, 'within')), cut(r('NMS:A', 'obis:records', 'year', '2024-01-01', 120, null, 'values'))]
    expect(diff(before, after).map(x => `${x.place_id} ${x.indicator} ${x.kind}`)).toEqual(['ONMS:A erddap:sst:mean period', 'ONMS:A obis:records new'])
  })

  it('a table that still holds the old names matches its own earlier cells: nothing is renamed and nothing is new', () => {
    const prev = AFTER as unknown as DiffRow[]
    expect(inLaterNames(prev, prev)).toBe(prev)
    expect(diff(AFTER, AFTER)).toEqual([])
  })

  it('regression: a place still under its old name for one indicator and under the new one for another gives no row', () => {
    // Florida Keys before its statistic is recomputed: the ERDDAP cell stays NMS:A in places, the others move. rewriting
    // the earlier table to canonical names alone would make the ERDDAP cell `new` on every build
    const obis = r('NMS:A', 'obis:records', 'year', '2024-01-01', 120, null, 'values')
    const before = [SST('NMS:A', '2025-01-01', 16.05, 'above'), obis]
    expect(diff(before, [SST('NMS:A', '2025-01-01', 16.05, 'above'), cut(obis)])).toEqual([])
  })

  it('the rename is read back too: a later table under the old names after an earlier one under the new gives no row', () => {
    expect(diff(AFTER.map(cut), AFTER)).toEqual([])
  })

  it('every grain of the earlier cell is carried: a month row beside the year row is no change', () => {
    const month = r('NMS:A', 'erddap:sst:mean', 'month', '2025-06-01', 17.1, null, null)
    const before = [SST('NMS:A', '2025-01-01', 16.05, 'above'), month]
    const named = inLaterNames(before as unknown as DiffRow[], before.map(cut) as unknown as DiffRow[])
    expect(named.map(x => `${x.place_id} ${x.coll} ${x.time_grain}`)).toEqual([
      'NMS:A places year', 'NMS:A places month', 'ONMS:A noaa_sanctuaries year', 'ONMS:A noaa_sanctuaries month'])
    expect(diff(before, before.map(cut))).toEqual([])
  })

  it('a retired id is not an alias: a place under an id with no canonical counterpart earlier is new', () => {
    // the 47 unit rows noaa_sanctuaries held (ONMS:alpha-sanctuary) are not the sanctuary ONMS:A
    const before = [{ ...SST('NMS:Z', '2025-01-01', 16.05, 'above'), place_id: 'ONMS:alpha-sanctuary', coll: 'noaa_sanctuaries', place_coll: 'noaa_sanctuaries' }]
    expect(diff(before, [cut(SST('NMS:A', '2025-01-01', 16.05, 'above'))]).map(x => `${x.place_id} ${x.kind}`)).toEqual(['ONMS:A new'])
  })

  it('a same-day re-run across the rename adds nothing twice', () => {
    const [status, fresh] = diff(BEFORE, AFTER)                           // the day's published file, under the old names
    const again = diff(BEFORE, AFTER.map(cut), [status])                  // the re-run diffs the same earlier table
    expect(again.map(x => `${x.place_id} ${x.indicator} ${x.kind}`)).toEqual(['NMS:A erddap:sst:mean status', 'ONMS:A obis:records new'])
    expect(mergeRenamed([status, fresh], diff(BEFORE, AFTER.map(cut)))).toEqual([status, fresh])
  })

  it('the feeds file the earlier changes under the names the catalog has now, each entry as it was written', async () => {
    const first = catalog(AFTER)
    await run(opts(first, prevFile(BEFORE)))                              // 2026-10-23, published under NMS:A / places
    const later = catalog(AFTER.map(cut))
    const { rows } = await run({ ...opts(later, join(first, 'coverage.parquet'), first, '2026-12-19T09:30:00Z'), date: '2026-12-19' })
    expect(rows).toEqual([])
    expect(tree(later, 'changes')).toEqual(['changes/latest.json'])
    // no feed under a superseded name
    expect(tree(later, 'feeds')).toEqual([
      'feeds/all.xml', 'feeds/coll=mr_eez.xml', 'feeds/coll=noaa_sanctuaries.xml', 'feeds/index.json', 'feeds/place=MRGID:1.xml', 'feeds/place=ONMS:A.xml', 'feeds/set=political.xml',
    ])
    const idx = json(later, 'feeds/index.json')
    expect(validate('feeds-index', idx).errors).toEqual([])
    expect(idx.feeds.map((f: { id: string; entries: number }) => `${f.id} ${f.entries}`)).toEqual(['all 2', 'noaa_sanctuaries 2', 'mr_eez 0', 'political 0', 'ONMS:A 2', 'MRGID:1 0'])
    // the place's feed keeps its history, and an entry's id and link are those it was published with
    const feed = readFileSync(join(later, 'feeds/place=ONMS:A.xml'), 'utf8')
    expect(feed.match(/<entry>/g)).toHaveLength(2)
    expect(feed).toContain('<id>tag:oceanmetrics.io,2026:changes/2026-10-23/NMS:A/places/erddap:sst:mean/status</id>')
    expect(feed).toContain('<id>tag:oceanmetrics.io,2026:feeds/place=ONMS:A</id>')
    expect(readFileSync(join(later, 'feeds/all.xml'), 'utf8').match(/<entry>[\s\S]*?<\/entry>/g))
      .toEqual(readFileSync(join(first, 'feeds/all.xml'), 'utf8').match(/<entry>[\s\S]*?<\/entry>/g))
  })

  it('inFeedNames: a place the index holds under another name, a collection under another slug, and a row already named', () => {
    const row = (place_id: string, coll: string): ChangeRow => ({
      place_id, place_name: null, coll, place_coll: coll, indicator: 'a:1', kind: 'status', time_grain: 'year', from_status: 'within', to_status: 'above',
      from_time: '2024-01-01', to_time: '2025-01-01', value: 1, unit: null, sentence: 's', seen: '2026-10-23',
    })
    const index = { places: [{ id: 'ONMS:A', name: 'Alpha', coll: 'noaa_sanctuaries' }, { id: 'MRGID:1', name: 'Eez', coll: 'mr_eez' }] }
    const rows = [row('NMS:A', 'places'), row('NMS:GONE', 'places'), row('MRGID:1', 'mr_eez'), row('ONMS:A', 'noaa_sanctuaries'), row('X:1', 'elsewhere')]
    const named = inFeedNames(rows, index)
    expect(named.map(x => `${x.place_id} ${x.place_coll} ${x.coll}`)).toEqual([
      'ONMS:A noaa_sanctuaries places',          // the same place: its id and group now; the values collection as written
      'NMS:GONE noaa_sanctuaries places',        // no such place now: its group under the slug the catalog has
      'MRGID:1 mr_eez mr_eez', 'ONMS:A noaa_sanctuaries noaa_sanctuaries', 'X:1 elsewhere elsewhere',
    ])
    expect([named[2], named[3], named[4]]).toEqual([rows[2], rows[3], rows[4]])
    expect(named[2]).toBe(rows[2])
    // a catalog that still names the place the old way keeps the row as it is
    const old = { places: [{ id: 'NMS:A', name: 'Alpha', coll: 'places' }] }
    expect(inFeedNames([rows[0]], old)[0]).toBe(rows[0])
    expect(inFeedNames([rows[3]], old).map(x => `${x.place_id} ${x.place_coll}`)).toEqual(['NMS:A places'])
  })
})
