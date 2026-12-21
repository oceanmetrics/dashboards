// the SanctuaryWatch bundle, per place (plan §7, Phase 4): a folder per figure (data.json, data.csv, settings.json and
// settings.md, captions.md, alt.txt, and with --png the figure.png and figure.svg from the embed route), one figures.csv
// and one index.json per place (the figures and their stable URLs), and with --coll an index.json of the places. the
// status is assessed exactly as the coverage builder does (@oceanmetrics/status), and the bundle's text and data come
// from src/report/sanctuarywatch.ts, which the viewer's Export uses too.
//   node --experimental-strip-types scripts/sanctuarywatch_bundle.ts (--place ONMS:CINMS | --coll noaa_sanctuaries)
//     [--catalog catalog] [--out <catalog>/sanctuarywatch] [--viewer https://oceanmetrics.io/dashboards/] [--png]
// --png opens <viewer>embed/#card=<place>|<indicator>&fig=1 (a still card) headless (the same component the viewer draws) and saves it;
// the daily job runs it so each file keeps a stable URL under indicators/sanctuarywatch/, which sites read live
// (data.csv by fk-esr-info's CsvQuery, figure.png by the plugin's External image, data.json by its Interactive figure).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asyncBufferFromFile, parquetReadObjects } from 'hyparquet'
import { assess } from '@oceanmetrics/status'
import type { MethodId, Point } from '@oceanmetrics/status'
import { readValues } from '../src/coverage/cli.ts'
import type { ManifestIndicator } from '../src/coverage/build.ts'
import { swFolder, swPlaceIndex } from '../src/report/sanctuarywatch.ts'
import type { SwFigure } from '../src/report/sanctuarywatch.ts'
import { swBundleFiles } from '../src/report/swBundle.ts'
import { configHash, configLines } from '@oceanmetrics/catalog/cards'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k: string, d?: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const ONE = arg('--place')
const COLL = arg('--coll')
if (!ONE === !COLL) throw new Error('give one of --place <place_id> or --coll <collection>')
if (ONE && !/^[A-Za-z][A-Za-z0-9_]*:[A-Za-z0-9_.\-]+$/.test(ONE)) throw new Error(`--place must be a place_id, got ${JSON.stringify(ONE)}`)
if (COLL && !/^[a-z][a-z0-9_]*$/.test(COLL)) throw new Error(`--coll must be a collection slug, got ${JSON.stringify(COLL)}`)
const CATALOG = resolve(ROOT, arg('--catalog', 'catalog') as string)
const OUT_ROOT = resolve(ROOT, arg('--out', join(CATALOG, 'sanctuarywatch')) as string)
const VIEWER = (arg('--viewer', 'https://oceanmetrics.io/dashboards/') as string).replace(/\/?$/, '/')
const placeDir = (place: string) => swFolder(place, 'x').replace(/__x$/, '')
const PUBLIC = 'https://storage.oceanmetrics.io/indicators/sanctuarywatch/'
const IMPLEMENTED = new Set(['iea-sd', 'names-pct', 'values'])

// the light theme's tokens (oceanmetrics.css): the plugin wants colours as hex, chosen here from the theme, not typed
function lightTokens(): Record<string, string> {
  const css = readFileSync(join(ROOT, 'brand/themes/oceanmetrics.css'), 'utf8')
  const light = css.slice(0, css.indexOf('[data-theme="dark"]'))
  return Object.fromEntries([...light.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,8})/g)].map(m => [m[1], m[2]]))
}
const T = lightTokens()
const COLORS = { line: T['brand'], ref: T['text-body'], window: T['bg-tint'], off: T['text-strong'] }

type Ind = ManifestIndicator & {
  title: string; series: string; lead: boolean; category: Record<string, string>; citation?: string
  method: { summary: string }; dataset: { providers: { name: string; roles: string[]; url?: string }[] }
}
const manifest = JSON.parse(readFileSync(join(CATALOG, 'indicators.json'), 'utf8'))
const onms = new Map<string, string>(manifest.vocabularies.onms.terms.map((t: { id: string; label: string }) => [t.id, t.label]))

// the place's name as coverage carries it (the gazetteer's)
const cov = (await parquetReadObjects({ file: await asyncBufferFromFile(join(CATALOG, 'coverage.parquet')), columns: ['place_id', 'place_name', 'coll', 'place_coll'] })) as
  { place_id: string; place_name: string; coll: string; place_coll?: string | null }[]
const PLACES = ONE ? [ONE] : [...new Set(cov.filter(r => (r.place_coll ?? r.coll) === COLL).map(r => r.place_id))].sort()
if (!PLACES.length) throw new Error(`no place of ${COLL} in coverage.parquet`)

// the values files read once, not once per place
const valuesCache = new Map<string, Awaited<ReturnType<typeof readValues>>>()
async function values(path: string) {
  if (!valuesCache.has(path)) valuesCache.set(path, await readValues(join(CATALOG, path)))
  return valuesCache.get(path)!
}

/** one place's figures: one per continuous series lead with year values for the place */
async function placeFigures(PLACE: string): Promise<{ name: string; figures: SwFigure[] }> {
  const name = cov.find(r => r.place_id === PLACE)?.place_name ?? PLACE
  const PLACE_DIR = placeDir(PLACE)
  const figures: SwFigure[] = []
  for (const ind of manifest.indicators as Ind[]) {
    if (ind.kind !== 'continuous' || !ind.lead) continue
    for (const c of ind.collections) {
      const rows = (await values(c.path)).filter(r => r.place_id === PLACE && r.time_grain === 'year')
      const points: Point[] = rows.filter(r => r.time != null).map(r => ({ t: r.time as string, v: r.value })).sort((a, b) => a.t.localeCompare(b.t))
      if (points.filter(p => p.v != null).length === 0) continue
      const method: MethodId = IMPLEMENTED.has(ind.status_method) ? (ind.status_method as MethodId) : 'values'
      const ctx = { title: ind.short, place: name, unit: ind.unit_label ?? '', decimals: ind.decimals ?? 2 }
      const a = assess(points, method, { grain: 'year', recent: ind.recent, minPeriods: ind.min_periods }, ctx)
      const producer = ind.dataset.providers.find(p => p.roles.includes('producer')) ?? ind.dataset.providers[0]
      figures.push({
        indicator: { id: ind.id, title: ind.title, short: ind.short, unit: ind.unit_label ?? '', decimals: ind.decimals ?? 2, citation: ind.citation ?? null, method: ind.method.summary },
        place: { id: PLACE, name },
        points, method, recent: ind.recent, result: a.result, sentence: a.sentence, alt: a.alt,
        program: { title: producer?.name ?? ind.producer.name, url: producer?.url },
        permalink: `${VIEWER}#view=place&place=${PLACE}&coll=${c.coll}&ind=${ind.id}`,
        configHash: configHash(configLines(ind, PLACE, manifest.version)),
        manifestVersion: manifest.version,
        tab: onms.get(ind.category.onms) ?? '',
        pngUrl: `${PUBLIC}${PLACE_DIR}/${swFolder(PLACE, ind.id)}/figure.png`,
      })
    }
  }
  return { name, figures }
}

// ---- figure.png and figure.svg from the embed route ----
const browser = args.includes('--png')
  ? await (await import('puppeteer-core')).default.launch({
    executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true, defaultViewport: { width: 760, height: 520, deviceScaleFactor: 2 },
  })
  : null
const page = browser ? await browser.newPage() : null
async function shoot(place: string, out: string, figures: SwFigure[]) {
  if (!page) return
  for (const f of figures) {
    const dir = join(out, swFolder(place, f.indicator.id))
    await page.goto('about:blank')
    await page.goto(`${VIEWER}embed/?theme=light#card=${place}|${f.indicator.id}&fig=1`, { waitUntil: 'networkidle0' })
    await page.waitForSelector('[data-state=done]', { timeout: 30000 })
    await (await page.$('[data-state=done]'))!.screenshot({ path: join(dir, 'figure.png') })
    const svg = await page.evaluate(() => document.querySelector('[data-state=done] svg')?.outerHTML ?? '')
    if (svg) writeFileSync(join(dir, 'figure.svg'), svg)
  }
}

// ---- every place: its files, its index.json ----
const written: { place_id: string; name: string; figures: number; index: string }[] = []
const failed: string[] = []
for (const PLACE of PLACES) {
  const { name, figures } = await placeFigures(PLACE)
  if (!figures.length) {
    // one place without a figure is said, not fatal, when a whole collection is asked for
    if (ONE) throw new Error(`no continuous lead indicator has year values for ${PLACE}`)
    console.warn(`${PLACE}: no continuous lead indicator has year values; skipped`)
    continue
  }
  const out = join(OUT_ROOT, placeDir(PLACE))
  // the text files are src/report/swBundle.ts's, the same ones the viewer's Export menu zips
  for (const f of swBundleFiles(figures, COLORS, 'External')) {
    const file = join(out, f.path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, f.text)
  }
  writeFileSync(join(out, 'index.json'), JSON.stringify(swPlaceIndex(figures, PUBLIC), null, 1) + '\n')
  try {
    await shoot(PLACE, out, figures)
  } catch (e) {
    // a figure the embed route could not draw leaves the place's data files published, and is listed at the end
    failed.push(`${PLACE}: ${(e as Error).message}`)
  }
  written.push({ place_id: PLACE, name, figures: figures.length, index: `${PUBLIC}${placeDir(PLACE)}/index.json` })
  console.log(`${figures.length} figures for ${name} (${PLACE}) -> ${out}`)
}
await browser?.close()
if (COLL) {
  writeFileSync(join(OUT_ROOT, 'index.json'), JSON.stringify({ coll: COLL, manifest: manifest.version, places: written }, null, 1) + '\n')
}
if (failed.length) {
  console.error(`figure.png not drawn for ${failed.length} place(s):\n${failed.join('\n')}`)
  process.exit(1)
}
