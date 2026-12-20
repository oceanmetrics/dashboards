// npm run coverage:build -- [catalog] [--gazetteer-index <places_index.parquet path or URL | none>] [--layers <layers.json path or URL | none>] [--as-of YYYY-MM-DD]
// reads <catalog>/indicators.json and every values file it lists, writes <catalog>/coverage.parquet and the same rows in
// parts (src/coverage/parts.ts): <catalog>/coverage/index.json and a slim and a full file per group. every series gets how
// far it goes and whether it has ended as of the build date (`--as-of`, default today in UTC; src/coverage/build.ts markSeries).
// the gazetteer index gives each place's name (for the status sentences) and its home collection (`place_coll`: the
// first of its collections in layers.json order); both files are cached under cache/gazetteer/ for a day. `none`, or
// OM_OFFLINE=1 without a cached copy, builds without them: names are place ids and `place_coll` is the values `coll`.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { asyncBufferFromFile, parquetReadObjects } from 'hyparquet'
import { parquetWriteBuffer } from 'hyparquet-writer'
import { coverageOf, displayIds, markSeries, placeCentres, placeHomes } from './build.ts'
import type { CoverageRow, IndexEntry, ManifestIndicator, ValueRow } from './build.ts'
import { PARTS_INDEX, partsIndex, rowsByGroup, SLIM_COLUMNS } from './parts.ts'
import type { CoverageParts } from './parts.ts'
import type { Centre } from './centre.ts'
import { store } from '../storage.ts'

const INDEX_URL = store('gazetteer/index/places_index.parquet')
const LAYERS_URL = store('gazetteer/index/layers.json')
const CACHE_DIR = 'cache/gazetteer'
const DAY_MS = 24 * 3600 * 1000

const isoDate = (v: unknown): string | null => {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).slice(0, 10)
}

export async function readValues(path: string): Promise<ValueRow[]> {
  const file = await asyncBufferFromFile(path)
  const rows = (await parquetReadObjects({ file })) as Record<string, unknown>[]
  return rows.map(r => ({ ...(r as unknown as ValueRow), time: isoDate(r.time), n: r.n == null ? null : Number(r.n), sd: r.sd == null ? null : Number(r.sd) }))
}

/** a local path for a file or URL: a URL is fetched into the cache (refreshed after a day); `null` for `none` or offline */
async function localCopy(src: string, cacheName: string): Promise<string | null> {
  if (src === 'none') return null
  if (!/^https?:/.test(src)) return src
  const path = join(CACHE_DIR, cacheName)
  const fresh = existsSync(path) && Date.now() - statSync(path).mtimeMs < DAY_MS
  if (fresh) return path
  if (process.env.OM_OFFLINE === '1') return existsSync(path) ? path : null
  const res = await fetch(src)
  if (!res.ok) throw new Error(`${cacheName}: ${res.status} ${src}`)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, Buffer.from(await res.arrayBuffer()))
  return path
}

export interface Gazetteer {
  names: Map<string, string>
  /** place_id -> home collection; null without an index */
  homes: Map<string, string> | null
  /** place_id -> the id of the feature that draws it, for the places of a derived layer */
  display: Map<string, string> | null
  /** place_id -> the centre of its bbox, for the places the index has a bbox for */
  centres: Map<string, Centre> | null
}

/** the collections in layers.json order (`collection`, else `slug`) */
export function layerOrder(json: unknown): string[] {
  const layers = (json as { layers?: { slug?: string; collection?: string }[] } | null)?.layers
  return Array.isArray(layers) ? layers.map(l => l.collection ?? l.slug ?? '').filter(Boolean) : []
}

/** the collections that are `derived` layers (drawn by another layer's geometry): `kind: "derived"` in layers.json */
export function derivedLayers(json: unknown): Set<string> {
  const layers = (json as { layers?: { slug?: string; collection?: string; kind?: string }[] } | null)?.layers
  return new Set(Array.isArray(layers) ? layers.filter(l => l.kind === 'derived').map(l => l.collection ?? l.slug ?? '').filter(Boolean) : [])
}

export async function readGazetteer(index: string, layers: string): Promise<Gazetteer> {
  const path = await localCopy(index, 'places_index.parquet')
  if (!path) return { names: new Map(), homes: null, display: null, centres: null }
  const rows = (await parquetReadObjects({ file: await asyncBufferFromFile(path), columns: ['place_id', 'name', 'collection', 'source_id', 'bbox'] })) as (IndexEntry & { name: string })[]
  const lpath = await localCopy(layers, 'layers.json')
  const json = lpath ? JSON.parse(readFileSync(lpath, 'utf8')) : null
  const homes = placeHomes(rows, layerOrder(json))
  return { names: new Map(rows.map(r => [r.place_id, r.name])), homes, display: displayIds(rows, homes, derivedLayers(json)), centres: placeCentres(rows, homes) }
}

const COLUMNS: [keyof CoverageRow, 'STRING' | 'DOUBLE' | 'INT32' | 'JSON' | 'BOOLEAN'][] = [
  ['place_id', 'STRING'], ['place_name', 'STRING'], ['coll', 'STRING'], ['place_coll', 'STRING'], ['display_id', 'STRING'], ['lat', 'DOUBLE'], ['lon', 'DOUBLE'], ['indicator', 'STRING'], ['time_grain', 'STRING'],
  ['t0', 'STRING'], ['t1', 'STRING'], ['n_periods', 'INT32'], ['last_time', 'STRING'], ['last_value', 'DOUBLE'],
  ['last_class', 'STRING'], ['status_method', 'STRING'], ['status', 'STRING'], ['trend', 'STRING'],
  ['recent_mean', 'DOUBLE'], ['recent_from', 'STRING'], ['recent_to', 'STRING'], ['lt_mean', 'DOUBLE'],
  ['lt_sd', 'DOUBLE'], ['why', 'STRING'], ['sentence', 'STRING'], ['spark', 'JSON'],
  ['through', 'STRING'], ['through_grain', 'STRING'], ['ended', 'BOOLEAN'],
]

/** coverage rows as parquet: every column, or only `columns` (in the table's column order) */
export function coverageParquet(rows: CoverageRow[], meta: Record<string, string>, columns: readonly (keyof CoverageRow)[] | null = null): ArrayBuffer {
  const keep = columns ? new Set<keyof CoverageRow>(columns) : null
  return parquetWriteBuffer({
    columnData: COLUMNS.filter(([name]) => !keep || keep.has(name)).map(([name, type]) => ({ name, type, data: rows.map(r => r[name] ?? null) as never })),
    kvMetadata: Object.entries(meta).map(([key, value]) => ({ key, value })),
  })
}

/** the parts of marked coverage rows: index.json and, per group, its slim and full parquet (paths relative to the catalog) */
export function coverageFiles(rows: CoverageRow[], meta: { manifest_version: string; created: string; as_of: string }): { index: CoverageParts; files: Map<string, ArrayBuffer> } {
  const index = partsIndex(rows, meta)
  const kv = { 'om:manifest_version': meta.manifest_version, 'om:created': meta.created, 'om:as_of': meta.as_of }
  const byGroup = rowsByGroup(rows)
  const files = new Map<string, ArrayBuffer>()
  for (const g of index.groups) {
    const rs = byGroup.get(g.coll)!
    files.set(g.slim, coverageParquet(rs, kv, SLIM_COLUMNS))
    files.set(g.full, coverageParquet(rs, kv))
  }
  return { index, files }
}

async function main() {
  const args = process.argv.slice(2)
  const flag = (k: string, d: string) => { const at = args.indexOf(k); return at >= 0 ? args[at + 1] : d }
  const index = flag('--gazetteer-index', flag('--index', INDEX_URL))
  const layers = flag('--layers', LAYERS_URL)
  const catalog = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'catalog'
  const created = new Date().toISOString().slice(0, 19) + 'Z'
  const asOf = flag('--as-of', created.slice(0, 10))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error(`--as-of expects YYYY-MM-DD, got ${asOf}`)
  const manifest = JSON.parse(readFileSync(join(catalog, 'indicators.json'), 'utf8'))
  const { names, homes, display, centres } = await readGazetteer(index, layers)
  const all: CoverageRow[] = []
  for (const ind of manifest.indicators as ManifestIndicator[]) {
    for (const c of ind.collections) all.push(...coverageOf(await readValues(join(catalog, c.path)), ind, names, homes, display, centres))
  }
  markSeries(all, asOf)
  const buf = coverageParquet(all, { 'om:manifest_version': manifest.version, 'om:created': created, 'om:as_of': asOf })
  writeFileSync(join(catalog, 'coverage.parquet'), Buffer.from(buf))
  const withStatus = all.filter(r => r.status != null).length
  console.log(`coverage: ${all.length} rows (${withStatus} with a status) -> ${join(catalog, 'coverage.parquet')} (${(buf.byteLength / 1024).toFixed(0)} kB)`)
  // the parts: the folder is written whole each build, so a group no longer computed leaves no file behind
  const parts = coverageFiles(all, { manifest_version: manifest.version, created, as_of: asOf })
  rmSync(join(catalog, 'coverage'), { recursive: true, force: true })
  for (const [path, b] of parts.files) {
    mkdirSync(dirname(join(catalog, path)), { recursive: true })
    writeFileSync(join(catalog, path), Buffer.from(b))
  }
  writeFileSync(join(catalog, PARTS_INDEX), JSON.stringify(parts.index) + '\n')
  const kb = (path: string) => `${((parts.files.get(path)?.byteLength ?? 0) / 1024).toFixed(0)} kB`
  console.log(`coverage parts: ${parts.index.groups.map(g => `${g.coll} ${g.rows} rows (slim ${kb(g.slim)}, full ${kb(g.full)})`).join(', ')} -> ${join(catalog, 'coverage')}/`)
  const ended = parts.index.metrics.filter(m => m.places > 0 && m.ended === m.places).map(m => m.id)
  console.log(`ended as of ${asOf}: ${all.filter(r => r.ended).length} rows; metrics ended at every place: ${ended.length ? ended.join(', ') : 'none'}`)
  const byHome = new Map<string, Set<string>>()
  for (const r of all) byHome.set(r.place_coll ?? r.coll, (byHome.get(r.place_coll ?? r.coll) ?? new Set()).add(r.place_id))
  console.log('places by home collection: ' + [...byHome].map(([c, ps]) => `${c} ${ps.size}`).join(', ') + (homes ? '' : ' (no gazetteer index: the values collection)'))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e); process.exit(1) })
}
