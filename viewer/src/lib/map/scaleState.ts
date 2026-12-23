// the colour scale under the Map's layer (viewer 0.11.8; a reader asked whether the scale was rescaled for every day: it was,
// and stays so by default). the choice is made in the layer's `<om-ramp>` itself (map 0.10.0: one chooser, the same in every
// app, with the palettes and Reversed; Ben 2026-12-23: "We need consistency across apps"); this module hands it what to show and
// reads the ranges. a grid offers the four modes: this day (or month), the place's whole record (with several places drawn, the
// union of their records), the whole dataset (its ERDDAP's range) and a custom pair; under the difference (anom=1) every mode is
// disabled and the note says why (its scale stays centred on zero). Copernicus Marine's tiles offer their server's range (the
// default) and a custom pair, which the server draws over (`CmemsSlot.setRange`, MapView). a grid's choice is the hash's `scale`;
// the domain it holds the layer to goes back by `ondomain`, which the grid kind reads (gridKind.ts `scaleHeld`) for every slot
// but the anomaly. plain TS in a lazy chunk of its own (`range JS`, scripts/size-budget.mjs): the words and the context are
// `@oceanmetrics/map/scale`'s, the reads `@oceanmetrics/map/scale/read`'s (import()ed when a fixed mode or the open chooser needs
// them, with hyparquet), the earlier ids `@oceanmetrics/places/alias`'s. no rule is written here.
import {
  domainFor, formatScale, isUnavailable, outsideLine, parseScale, placesWords, providerRange, SCALE_MODES, SCALE_TITLE, SCALE_WHY, scaleLine,
  scaleWithin, TILE_SCALE_MODES, unionPlaceRanges,
  type DatasetRange, type PlaceRange, type PlacesRange, type ScaleContext, type ScaleMode, type ScaleRead,
} from '@oceanmetrics/map/scale'
import type { PlaceRead, ScaleReads } from '@oceanmetrics/map/scale/read'
import { canonicalPlaceId, earlierPlaceIds } from '@oceanmetrics/places/alias'
import type { ScaleLayer } from './gridKind.ts'

type Outside = Parameters<typeof outsideLine>[0]

/** what the Map hands the state, again on every change */
export interface ScaleProps {
  /** the hash's `scale` (null: this day; on tiles, their server's range) */
  value: string | null
  /** a grid layer as the scale reads it (gridKind.ts `scaleLayer`); null for tiles */
  layer: ScaleLayer | null
  /** Copernicus Marine's tiles: the variable and their server's own range (`CmemsSlot.ownRange()`); null for a grid */
  tiles?: { variable: string; range: [number, number] | null } | null
  /** the statistics root (`<storage>/gazetteer/stats/`) */
  root: string
  /** the places the layer is sliced over (their records make the place mode), and a place's name */
  placeIds: readonly string[]
  placeName: (id: string) => string
  /** this day's own range (in a compare, the union of both periods), the units and the cells beyond the range drawn */
  slice: [number, number] | null
  units: string | null
  outside: Outside
  /** the difference t2 - t is drawn (anom=1): its scale stays centred on zero, so no mode can be chosen (`SCALE_WHY.anomaly`) */
  anomaly: boolean
  ondomain: (d: [number, number] | null) => void
}

/** what `<om-ramp>` is handed (`scale-modes`, `scale`, `scale-context`, `scale-note`) and the line under the bar */
export interface ScaleView {
  modes: readonly ScaleMode[]
  value: string | null
  context: ScaleContext
  note: string
  line: string
}

export interface ScaleState {
  update(p: ScaleProps): void
  /** the chooser opened: read the places' and the dataset's ranges (each once a page) */
  open(): void
  destroy(): void
}

// ---- the reads: one set a page, each answer kept, a failure forgotten ----

let readsP: Promise<ScaleReads> | null = null
const reads = () => (readsP ??= import('@oceanmetrics/map/scale/read').then((m) => m.scaleReads()))

/** the ids a place's statistics may be published under: its canonical id, the id as drawn, then each earlier one */
export function statsIds(id: string): string[] {
  const c = canonicalPlaceId(id)
  return [...new Set([c, id, ...earlierPlaceIds(c)])]
}

/** the places' records as one range (`unionPlaceRanges`), with the words that name them; null while any is read */
export function placesRead(got: readonly ScaleRead<PlaceRead>[], name: (id: string) => string, ids: readonly string[]): { range: ScaleRead<PlacesRange>; words: string } {
  const range = unionPlaceRanges(got)
  const one = got.length === 1 && got[0] && !isUnavailable(got[0]) ? got[0].name ?? name(ids[0]) : ids.length === 1 ? name(ids[0]) : null
  const words = range && !isUnavailable(range) ? placesWords(range, one) : one ?? `the ${ids.length} places drawn`
  return { range, words }
}

/** the domain the choice holds the layer to: null for this day (and while a fixed mode's range is read or cannot be had) */
export function heldDomain(value: string | null, place: ScaleRead<PlaceRange>, dataset: ScaleRead<DatasetRange>): [number, number] | null {
  const c = parseScale(value)
  if (c.mode === 'day') return null
  if (c.mode === 'custom') return domainFor('custom', { custom: c.custom })
  const r = c.mode === 'place' ? place : dataset
  if (!r || isUnavailable(r)) return null
  return domainFor(c.mode, c.mode === 'place' ? { place: r } : { dataset: r })
}

/** the view of a tile layer's scale: their server's range (the default) or a custom pair; nothing is read */
export function tilesView(p: Pick<ScaleProps, 'value' | 'tiles' | 'units'>): ScaleView {
  const choice = scaleWithin(parseScale(p.value), TILE_SCALE_MODES)
  const own = p.tiles?.range ?? null
  return {
    modes: TILE_SCALE_MODES, value: formatScale(choice), note: '', line: '',
    context: {
      place: 'this place', variable: p.tiles?.variable ?? '', units: p.units, custom: choice.custom,
      datasetRange: own ? providerRange(own[0], own[1]) : { why: SCALE_WHY.noDatasetRange },
    },
  }
}

/** the state of the scale for the layer shown, handing each new view to `onview` */
export function scaleState(first: ScaleProps, onview: (v: ScaleView) => void): ScaleState {
  let p = first
  let dead = false
  let asked = false
  // the two ranges, each for the key it was read for (the places' key: the layer and the ids in order)
  let placeR: { key: string; v: ScaleRead<PlacesRange>; words: string } | null = null
  let datasetR: { key: string; v: ScaleRead<DatasetRange> } | null = null
  let sent: string | null = null
  const layerKey = () => (p.layer ? `${p.layer.dataset}|${p.layer.variable}` : '')
  const placesKey = () => `${layerKey()}|${p.placeIds.join(',')}`
  const choice = () => parseScale(p.value)

  // ---- what is read: a fixed mode's range when the link names it, both once the chooser has opened ----
  function load() {
    const l = p.layer
    if (!l) return
    const mode = choice().mode
    const lk = layerKey(), pk = placesKey()
    if ((asked || mode === 'place') && placeR?.key !== pk) {
      const ids = [...p.placeIds], name = p.placeName, root = p.root
      // more places came into view: the range of those before stays drawn until theirs is read with them (no flash of the day's)
      const before = placeR && placeR.key.startsWith(`${lk}|`) && placeR.v && !isUnavailable(placeR.v) ? placeR : null
      placeR = { key: pk, v: ids.length ? before?.v ?? null : { why: SCALE_WHY.noStats }, words: before?.words ?? '' }
      if (ids.length) {
        void reads().then((r) => Promise.all(ids.map((id) => r.place({ root, dataset: l.dataset, variable: l.variable, ids: statsIds(id) })))).then((got) => {
          if (dead || placesKey() !== pk) return
          const u = placesRead(got, name, ids)
          placeR = { key: pk, v: u.range, words: u.words }
          draw()
        }, () => { if (!dead && placesKey() === pk) { placeR = { key: pk, v: { why: SCALE_WHY.statsFailed }, words: '' }; draw() } })
      }
    }
    if ((asked || mode === 'dataset') && datasetR?.key !== lk) {
      datasetR = { key: lk, v: null }
      void reads().then((r) => r.dataset({ baseUrl: l.baseUrl, dataset: l.erddapId, variable: l.variable, unit: l.unit })).then((v) => {
        if (!dead && layerKey() === lk) { datasetR = { key: lk, v }; draw() }
      }, () => { if (!dead && layerKey() === lk) { datasetR = { key: lk, v: { why: SCALE_WHY.datasetFailed } }; draw() } })
    }
  }

  function context(): ScaleContext {
    const pr = placeR?.key === placesKey() ? placeR : null
    return {
      place: pr?.words || (p.placeIds.length === 1 ? p.placeName(p.placeIds[0]) : `the ${p.placeIds.length} places drawn`),
      variable: p.layer?.variable ?? '', grain: p.layer?.grain, units: p.units, slice: p.slice,
      placeRange: pr?.v ?? null, datasetRange: datasetR?.key === layerKey() ? datasetR.v : null, custom: choice().custom,
    }
  }

  // ---- the view, and the domain sent back when it changes ----
  function draw() {
    if (dead) return
    if (!p.layer) { onview(tilesView(p)); return }
    const c = context(), ch = choice()
    const d = heldDomain(p.value, c.placeRange ?? null, c.datasetRange ?? null)
    const k = d ? d.join(':') : ''
    if (k !== sent) { sent = k; p.ondomain(d) }
    const beyond = ch.mode === 'day' ? null : outsideLine(p.outside)
    const line = p.anomaly ? `${SCALE_TITLE}: ${SCALE_WHY.anomaly}.` : beyond ? `${scaleLine(ch, c)} ${beyond}` : scaleLine(ch, c)
    onview({ modes: SCALE_MODES, value: formatScale(ch), context: c, note: p.anomaly ? SCALE_WHY.anomaly : '', line })
  }

  load()
  draw()
  return {
    update(next) {
      // another layer: its domain is sent again (null until its range is read), never the last layer's
      if ((next.layer ? `${next.layer.dataset}|${next.layer.variable}` : '') !== layerKey()) { sent = null; asked = false }
      p = next
      load()
      draw()
    },
    open() { asked = true; load(); draw() },
    destroy() { dead = true },
  }
}
