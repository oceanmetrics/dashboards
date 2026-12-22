// the names a view state carries (place ids and collection slugs), read through an alias. plain functions, tested without a browser.
// the gazetteer renamed the sanctuaries' collection (2026-12-19: `places` / `NMS:<CODE>` became `noaa_sanctuaries` /
// `ONMS:<CODE>`), and the alias is @oceanmetrics/catalog's (`canonicalPlaceId`, `canonicalColl`): never copied here.
// - the hash is always read and written in the canonical form (`CANONICAL`, hash.ts): an old link opens the same place.
// - the views compare ids and slugs with the catalog's own (a coverage row's `place_id`, a group's slug). a catalog that
//   still holds a place or a collection only under a superseded name (one built before the cut) is read with
//   `catalogNames()`: the state is put in that catalog's names once, where the hash is read, so nothing downstream
//   compares across the alias. for a catalog of today it is null and the state stays as it is.
// - metric ids too, in the canonical names only: the 15 Copernicus Marine metrics were `erddap:cmems_*` ids of USF's
//   ERDDAP re-serves until 2026-12-21 and are `copernicus:<dataset>:<variable>:mean` since (dashboards 0.10.0, computed from
//   Copernicus Marine's own stores), so an old link opens the same metric (`RENAMED_METRICS`, the history of
//   config/indicators.yml: never extended to a metric that is not renamed).
import { canonicalColl, canonicalPlaceId } from '@oceanmetrics/catalog/report'
import type { ReportSpec } from '../../../src/report/spec.ts'

export interface Names {
  place: (id: string) => string
  coll: (slug: string) => string
  /** a metric id under its name of today; only the canonical names carry it (a catalog's own names leave metrics alone) */
  metric?: (id: string) => string
}

/** the metrics renamed: the USF ERDDAP id of each Copernicus Marine metric, and its id since 2026-12-21 */
export const RENAMED_METRICS: Readonly<Record<string, string>> = {
  'erddap:cmems_altimetry:tob:mean': 'copernicus:cmems_mod_glo_phy_anfc_0.083deg_P1D-m:tob:mean',
  'erddap:cmems_altimetry:mlotst:mean': 'copernicus:cmems_mod_glo_phy_anfc_0.083deg_P1D-m:mlotst:mean',
  'erddap:cmems_salinity:so:mean': 'copernicus:cmems_mod_glo_phy-so_anfc_0.083deg_P1M-m:so:mean',
  'erddap:cmems_biogeochem_carbon:ph:mean': 'copernicus:cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:ph:mean',
  'erddap:cmems_biogeochem_carbon:dissic:mean': 'copernicus:cmems_mod_glo_bgc-car_anfc_0.25deg_P1M-m:dissic:mean',
  'erddap:cmems_biogeochem_co2:spco2:mean': 'copernicus:cmems_mod_glo_bgc-co2_anfc_0.25deg_P1M-m:spco2:mean',
  'erddap:cmems_biogeochem_pp:o2:mean': 'copernicus:cmems_mod_glo_bgc-bio_anfc_0.25deg_P1M-m:o2:mean',
  'erddap:cmems_biogeochem_nutrients:no3:mean': 'copernicus:cmems_mod_glo_bgc-nut_anfc_0.25deg_P1M-m:no3:mean',
  'erddap:cmems_biogeochem_nutrients:po4:mean': 'copernicus:cmems_mod_glo_bgc-nut_anfc_0.25deg_P1M-m:po4:mean',
  'erddap:cmems_biogeochem_nutrients:si:mean': 'copernicus:cmems_mod_glo_bgc-nut_anfc_0.25deg_P1M-m:si:mean',
  'erddap:cmems_biogeochem_nutrients:fe:mean': 'copernicus:cmems_mod_glo_bgc-nut_anfc_0.25deg_P1M-m:fe:mean',
  'erddap:cmems_biogeochem_phyto:chl:mean': 'copernicus:cmems_mod_glo_bgc-pft_anfc_0.25deg_P1M-m:chl:mean',
  'erddap:cmems_biogeochem_phyto:phyc:mean': 'copernicus:cmems_mod_glo_bgc-pft_anfc_0.25deg_P1M-m:phyc:mean',
  'erddap:cmems_biogeochem_zoo:zooc:mean': 'copernicus:cmems_mod_glo_bgc-plankton_anfc_0.25deg_P1M-m:zooc:mean',
  'erddap:cmems_biogeochem_pp:nppv:mean': 'copernicus:cmems_mod_glo_bgc-bio_anfc_0.25deg_P1M-m:nppv:mean',
}

/** a metric id as it is named now: a renamed one under its new id, any other id or rule (`*`, `cat:`, `series:`, `g:`) as it is */
export const canonicalMetricId = (id: string): string => RENAMED_METRICS[id] ?? id

/** the names as the gazetteer and the catalog write them now */
export const CANONICAL: Names = { place: canonicalPlaceId, coll: canonicalColl, metric: canonicalMetricId }

/** a place rule under other names: `coll:<slug>` or a place id; `*`, `none` and `set:<id>` name nothing that is renamed */
export const renameRule = (rule: string, n: Names): string =>
  rule.startsWith('coll:') ? `coll:${n.coll(rule.slice(5))}` : rule === '*' || rule === 'none' || rule.startsWith('set:') ? rule : n.place(rule)

/** an entry of a custom place order (src/report/order.ts): `g:<collection>` or a place id */
const renameEntry = (e: string, n: Names): string => (e.startsWith('g:') ? `g:${n.coll(e.slice(2))}` : n.place(e))

const renamed = (xs: string[], f: (x: string) => string): string[] => {
  const out = xs.map(f)
  return out.every((x, i) => x === xs[i]) ? xs : out
}

/** what of a view state names a place, a collection or a metric */
export interface Named {
  place?: string | null
  coll?: string | null
  cell?: { place: string; indicator: string } | null
  ind?: string | null
  spec?: ReportSpec
}

/**
 * a state with every place id and collection slug it carries through `n`: the place, the Place view's group, the open
 * cell, the selection's place rules (`pi`, `px`) and the custom place order (`po`); with `n.metric` (the canonical names)
 * every metric id too: the open cell's, the Map's `ind`, the metric rules (`ii`, `ix`) and the custom order (`io`). the
 * same object when nothing changes.
 */
export function renameState<T extends Named>(s: T, n: Names | null): T {
  if (!n) return s
  const m = n.metric ?? ((id: string) => id)
  const place = s.place ? n.place(s.place) : s.place
  const coll = s.coll ? n.coll(s.coll) : s.coll
  const ind = s.ind ? m(s.ind) : s.ind
  const cell = s.cell && (n.place(s.cell.place) !== s.cell.place || m(s.cell.indicator) !== s.cell.indicator)
    ? { place: n.place(s.cell.place), indicator: m(s.cell.indicator) } : s.cell
  let spec = s.spec
  if (spec) {
    const include = renamed(spec.places.include, r => renameRule(r, n))
    const exclude = renamed(spec.places.exclude, r => renameRule(r, n))
    const was = spec.order?.places.custom ?? []
    const custom = renamed(was, e => renameEntry(e, n))
    if (include !== spec.places.include || exclude !== spec.places.exclude || custom !== was) {
      spec = { ...spec, places: { ...spec.places, include, exclude }, ...(custom !== was ? { order: { ...spec.order, places: { ...spec.order.places, custom } } } : {}) }
    }
    const iInclude = renamed(spec.indicators.include, m)
    const iExclude = renamed(spec.indicators.exclude, m)
    const iWas = spec.order?.indicators.custom ?? []
    const iCustom = renamed(iWas, m)
    if (iInclude !== spec.indicators.include || iExclude !== spec.indicators.exclude || iCustom !== iWas) {
      spec = { ...spec, indicators: { include: iInclude, exclude: iExclude }, ...(iCustom !== iWas ? { order: { ...spec.order, indicators: { ...spec.order.indicators, custom: iCustom } } } : {}) }
    }
  }
  return place === s.place && coll === s.coll && cell === s.cell && ind === s.ind && spec === s.spec ? s : { ...s, place, coll, cell, ind, spec }
}

/**
 * the names of a catalog that holds a place or a collection only under a superseded name: its own id for the canonical
 * one (`ONMS:CINMS` is its `NMS:CINMS`), its own slug likewise. a name the catalog holds in its canonical form, or not
 * at all, is left as it is. null when the catalog needs none (every catalog built since the cut).
 */
export function catalogNames(placeIds: Iterable<string>, colls: Iterable<string>): Names | null {
  const only = (xs: Iterable<string>, canon: (x: string) => string) => {
    const all = new Set(xs), own = new Map<string, string>()
    for (const x of all) { const c = canon(x); if (c !== x && !all.has(c)) own.set(c, x) }
    return own
  }
  const p = only(placeIds, canonicalPlaceId), c = only(colls, canonicalColl)
  if (!p.size && !c.size) return null
  return { place: id => p.get(canonicalPlaceId(id)) ?? id, coll: slug => c.get(canonicalColl(slug)) ?? slug }
}
