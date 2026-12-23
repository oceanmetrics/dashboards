// the `grid` kind of the layer slot: `@oceanmetrics/map`'s `gridSlot` (one square per cell of the dataset's own lattice,
// a ramp fill, holes where the step has no data) over a slice the engine computes in the browser. the factory reads the
// gazetteer's `erddap/<id>/collection.json` (small, here); the engine, DuckDB-WASM and the place polygons arrive with the
// first slice (gridSource.ts, a lazy chunk). the places come in batches (audit 2026-12-19: the Map sliced every sanctuary on
// load): the Map view gives the selected place first, then the places that come into view (`addPlaces`, gridLayer.ts
// `sliceOrder`); each batch has its own source and slices, a step is the rows of every batch, and a new batch draws again
// at the same step with the others from memory. the slot says what it waits on (`waiting`, gridLayer.ts `waitingWords`).
// the rules (which places, the budget, the legend line, the credit) are gridLayer.ts. the compare mode
// (compare.ts) asks the slot for a `companion`: a second grid slot of the same layer at `t2` (ids `slot:grid@t2`), or the
// anomaly `t2 - t` per cell, over the same source, the same engine and the same slices (each batch's `@oceanmetrics/engine`
// `sliceCache`, gridSource.ts); the slot at `t` and the slice at `t2` share one colour scale, the union of their ranges.
// the colour scale's range (viewer 0.11.8, the hash's `scale`): the host hands `gridKind` a getter of the domain the scale is held
// to (`scaleHeld`) (the lazy scaleState.ts reads the place's record or the dataset's range; null is this day's own range), and every
// slot of the layer but the anomaly draws on it, the first and the companion's slice at t2 alike; `repaintScale()` paints them again
// when the choice changes. the anomaly keeps its range symmetric about zero, whatever the scale.
// the layer's own steps (engine 0.2.0): once the first slice is drawn the dataset's whole time axis is read, the slot says where
// a period stands on it and the steps either side (`steps`, layerSteps.ts: the Map's ◀ ▶ and Latest), and after each slice of
// the slot at `t` the steps either side of it are fetched beforehand (`prefetch`), so a step back or on draws at once.
import { defaultRampFor, gridSlot } from '@oceanmetrics/map'
import type { GridSlot, SliceCell } from '@oceanmetrics/map'
import { anomalyDomain, isYearRange, parseYearRange, rangeMonth, unionRange, yearRangePeriods } from './compare.ts'
import type { MeanInfo } from './compare.ts'
import type { SlotFactory } from './layerSlot.ts'
import { SLICE_OPACITY } from './gridLayer.ts'
import { clampStep, collectionUrl, gridCredit, gridTitle, gridVia, hostOf, problemText, producersOf, retryOnce, unitLabel } from './gridSlice.ts'
import type { PlaceCells, SlicePlace, SlicePlaces, Stage } from './gridLayer.ts'
import type { GridSource } from './gridSource.ts'
import type { LayerSteps } from './layerSteps.ts'
import type { SliceSource, TimeAxis } from '@oceanmetrics/engine'
import { periodOf } from './gridStep.ts'

interface StacCollection {
  title?: string
  providers?: { name?: string; roles?: string[] }[]
  'cube:variables'?: Record<string, { type?: string; description?: string; unit?: string }>
  'cube:dimensions'?: Record<string, { step?: number | string | null } | undefined>
  'erddap:base_url'?: string
  'erddap:dataset_id'?: string
}

const collections = new Map<string, Promise<StacCollection>>()
function loadCollection(id: string, fetchFn: typeof fetch): Promise<StacCollection> {
  let p = collections.get(id)
  if (!p) {
    p = (async () => {
      const r = await fetchFn(collectionUrl(id))
      if (!r.ok) throw new Error(`erddap/${id}: HTTP ${r.status}`)
      const c = (await r.json()) as StacCollection
      if (!c['erddap:base_url'] || !c['erddap:dataset_id']) throw new Error(`erddap/${id} names no ERDDAP server`)
      return c
    })()
    collections.set(id, p)
    p.catch(() => collections.delete(id))
  }
  return p
}

/** a grid slot with what its legend adds: the places left out of the slice, and the time the first slice took */
export interface GridLayerSlot extends GridSlot {
  /** the places over the cell budget or without a polygon in the gazetteer */
  leftOut(): string[]
  /** the groups of the map with no polygon to mask (reference and derived groups) */
  without(): string[]
  /** ms from mount to the first slice drawn (null until then) */
  firstMs(): number | null
  /** the cells of the mask per place (null until the source is ready) */
  perPlace(): PlaceCells[] | null
  /** with a year range at `t2`: what its mean was made of (null otherwise, and until its slices are in) */
  meanInfo(): MeanInfo | null
  /** the ramp the slot draws with when the hash names none (`defaultRampFor`) */
  defaultRamp: string
  /** the step drawn for a period outside the dataset's record (its last or first step, `clampStep`); null inside it, and until its slice */
  stepOf(t: string | null): { day: string; clamped: 'end' | 'start' } | null
  /** the day the slice at `t` drew (null `t`: the dataset's last step); null until its slice, and when the server gave no extent for the latest */
  dayOf(t: string | null): string | null
  /** a second slot of this layer for the compare mode: the slice at its own `t` (`t2`) under the same scale as this one, or
   * with `anom` the difference `t2 - t` per cell (this slot's `t`, read at each slice) on a diverging ramp */
  companion(o: { anom: boolean; onchange?: () => void }): GridLayerSlot
  /** where a period (null: the latest) stands on the layer's own record and the `t` of the steps either side (layerSteps.ts); null
   * until the dataset's time axis is in (it is read after the first slice), and for a server that does not give it */
  steps(t: string | null): LayerSteps | null
  /** slice these batches of places too, in order (the ones the slot holds are skipped); every slot of the layer draws again */
  addPlaces(batches: readonly (readonly SlicePlace[])[]): void
  /** the ids of the places the slot slices (asked for, in or on their way) */
  added(): string[]
  /** what the slot waits on while its slice is not drawn (null once it is, or failed), since when (performance.now()), and the server asked */
  waiting(): { stage: Stage; since: number; host: string } | null
  /** the layer as the colour scale reads it: the statistics' dataset and variable, its ERDDAP and dataset there, the unit, the grain */
  scaleLayer: ScaleLayer
  /** this day's own range: the slice's lowest and highest cell, in a compare the union of both periods (null until a slice) */
  dayRange(): [number, number] | null
  /** paint every slot of the layer's scale again (the held domain changed); the anomaly keeps its own */
  repaintScale(): void
}

/** the layer as the colour scale reads it (scaleState.ts) */
export interface ScaleLayer {
  /** the gazetteer's dataset id, which names the place statistics (`<dataset>_<variable>_<place>`) */
  dataset: string
  variable: string
  /** the ERDDAP that serves it and the dataset's id there (its `info/<id>/index.json` states the dataset's range) */
  baseUrl: string
  erddapId: string
  unit: string | null
  grain: 'day' | 'month'
}

/** the held domain: none, so the slots draw this day's own range */
const NO_HOLD = (): [number, number] | null => null

/** the pause before the slice's axes and polygons are asked for a second time */
export const RETRY_MS = 1500

/** the instance name of the compare slot's ids (`slot:grid@t2`) */
export const COMPARE_INSTANCE = 't2'
/** the year range's slices asked at once (the mirror drops requests under parallel load) */
export const MEAN_CONCURRENCY = 3

/** `fn` over `items`, at most `n` at once, every result kept (a failure does not stop the others) */
export async function settledPool<T, R>(items: readonly T[], n: number, fn: (x: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      try { out[i] = { status: 'fulfilled', value: await fn(items[i]) } } catch (e) { out[i] = { status: 'rejected', reason: e } }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
  return out
}

/** the factory of the `grid` kind over the places `places()` names when the slot is made; `scaleHeld()` is the domain the colour scale is held to (null: this day's own range) */
export function gridKind(places: () => SlicePlaces, scaleHeld: () => [number, number] | null = NO_HOLD): SlotFactory {
  return async (spec, opts) => {
    const coll = await loadCollection(spec.id, opts.fetch ?? fetch)
    const vars = Object.entries(coll['cube:variables'] ?? {}).filter(([, v]) => (v.type ?? 'data') === 'data')
    const name = spec.variable ?? vars[0]?.[0]
    const v = vars.find(([k]) => k === name)?.[1]
    if (!name || !v) throw new Error(`erddap/${spec.id} has no variable ${spec.variable ?? 'to draw'}`)
    const host = hostOf(coll['erddap:base_url']!)
    const title = gridTitle({ title: coll.title ?? spec.id }, { name, description: v.description })
    const sel = places()
    // a record held by the month: a date the Map asks for stands for its month (gridStep.ts `periodOf`)
    const monthly = coll['cube:dimensions']?.time?.step === 'P1M'

    // ---- what the slot waits on: one stage for the layer, said by every slot of it still slicing ----
    let stage: Stage | null = null
    let since = 0
    const notes = new Set<() => void>()
    const tell = () => { for (const n of notes) n() }
    // a step fetched beforehand (the prefetch) is said by no slot: only a slot that waits says what it waits on
    const setStage = (s: Stage | null) => { stage = s; since = performance.now(); if ([...live].some(x => x.busy())) tell() }

    // ---- the places, batch by batch: the selected one first, then those that come into view ----
    interface Batch { places: SlicePlace[]; src: Promise<GridSource> | null; got: GridSource | null; slices: SliceSource }
    const batches: Batch[] = []
    const held = new Set<string>()
    let firstIn: (() => void) | null = null
    const firstBatch = new Promise<void>(r => { firstIn = r })
    // the batch's polygons, axes and mask, after the batches before it (their cells count against the budget). the axes and
    // polygons are read once a batch; a server that drops one of those requests (the mirror answered 404 to a lobe's longitude
    // axis on 2026-10-23, then the same request again) is asked once more after a pause before the slot says so (a server that
    // does not hold the dataset is not asked a second round: gridLayer.ts retryOnce); a failure is not kept, so Retry asks again
    const ready = (b: Batch): Promise<GridSource> => {
      if (!b.src) {
        const i = batches.indexOf(b)
        const p = (async () => {
          await Promise.all(batches.slice(0, i).map(x => x.src?.catch(() => null)))
          const used = batches.slice(0, i).reduce((n, x) => n + (x.got?.cells ?? 0), 0)
          const m = await import('./gridSource.ts')
          return retryOnce(() => m.prepareGridSource(coll, name, b.places, { used, onstage: setStage }), RETRY_MS)
        })()
        b.src = p
        p.then(g => { b.got = g; if (axis) g.slices.setAxis(axis) }, () => { if (b.src === p) b.src = null })
      }
      return b.src
    }
    function addBatch(ps: readonly SlicePlace[]): boolean {
      const fresh = ps.filter(p => !held.has(`${p.coll}/${p.id}`))
      if (!fresh.length) return false
      for (const p of fresh) held.add(`${p.coll}/${p.id}`)
      const b: Batch = {
        places: fresh, src: null, got: null,
        // one slice per step for the slots of the layer (the batch's slice cache): the anomaly reads the slice at t the first slot drew
        slices: { slice: async (at, signal) => (await ready(b)).slices.slice(at, signal) },
      }
      batches.push(b)
      firstIn?.()
      firstIn = null
      return true
    }
    addBatch(sel.places)
    // the first batch's source: the dataset's extent, its time axis and the engine's SQL (the same for every batch)
    const source = async (signal?: AbortSignal): Promise<GridSource> => {
      if (!batches.length) {
        setStage({ what: 'places' })
        await new Promise<void>((res, rej) => {
          firstBatch.then(res)
          signal?.addEventListener('abort', () => rej(signal.reason ?? new DOMException('aborted', 'AbortError')), { once: true })
        })
      }
      return ready(batches[0])
    }
    const got = () => batches.flatMap(b => (b.got ? [b.got] : []))

    // a period outside the dataset's record asks for its last (or first) step: the day drawn, by the period asked
    const moved = new Map<string, { day: string; clamped: 'end' | 'start' }>()
    // the day each slice drew, by the period asked ('' is the latest: the extent's last step)
    const days = new Map<string, string>()
    // the step of the record a period draws, once a period
    const steps = new Map<string, Promise<string | null>>()
    const stepAt = (t: string | null, signal?: AbortSignal): Promise<string | null> => {
      const k = t ?? ''
      let p = steps.get(k)
      if (!p) {
        p = (async () => {
          const g = await source(signal)
          const c = clampStep(t, g.extent)
          if (t && c.clamped && c.day) moved.set(t, { day: c.day, clamped: c.clamped })
          // the step of the record that the period draws, asked at the instant the server holds it (gridStep.ts): ERDDAP answers
          // a date with the nearest step, so the first of March on a record held at mid-month drew February. a time axis
          // that does not answer leaves the date as it is
          const step = c.day ? await g.stepFor(periodOf(c.day, monthly)).catch(() => null) : null
          const day = (step?.day ?? c.day ?? g.extent?.end ?? '').slice(0, 10)
          if (day) days.set(k, day)
          // the latest is the extent's last step by its instant, so it is one slice in the cache before and after the axis is in
          return step?.at ?? c.day ?? g.extent?.end ?? null
        })()
        steps.set(k, p)
        p.catch(() => { if (steps.get(k) === p) steps.delete(k) })
      }
      return p
    }
    // a step is the rows of every batch held when it is asked (a batch added later draws again: addPlaces)
    const slices = {
      async slice(t: string | null, signal?: AbortSignal): Promise<SliceCell[]> {
        const at = await stepAt(t, signal)
        return (await Promise.all([...batches].map(b => b.slices.slice(at, signal)))).flat()
      },
    }
    // ---- the layer's own steps: the whole time axis, read once its first slice is drawn; the steps either side fetched beforehand ----
    let axis: TimeAxis | null = null
    let axisAsked: Promise<TimeAxis | null> | null = null
    const loadAxis = (): Promise<TimeAxis | null> => (axisAsked ??= source().then(g => g.timeAxis()).then(a => {
      if (!a) { axisAsked = null; return null }
      axis = a
      for (const g of got()) g.slices.setAxis(a)
      tell()
      return a
    }, () => { axisAsked = null; return null }))
    // after a slice of the slot at t, the steps either side of it (one back, one on), batch by batch. a slice asked meanwhile goes
    // first (the cache's prefetch gives way, or hands over the step it is fetching); the next slice drawn at t starts a new run
    let warming: AbortController | null = null
    function warm(t: string | null) {
      warming?.abort()
      const ctl = (warming = new AbortController())
      void (async () => {
        if (!(await loadAxis()) || ctl.signal.aborted) return
        const at = await stepAt(t).catch(() => null)
        for (const g of got()) {
          if (ctl.signal.aborted) return
          await g.slices.prefetch(at, { signal: ctl.signal })
        }
      })()
    }

    // a failure in the host's words; an abort passes as it is
    const plain = <T>(p: Promise<T>, signal?: AbortSignal) => p.catch((e: unknown) => { throw signal?.aborted ? e : new Error(problemText(e, host)) })
    // the mean of a year range at a month, the last two kept (the anomaly asks for the one the swipe drew)
    const means = new Map<string, Promise<{ rows: SliceCell[]; info: MeanInfo }>>()
    async function meanOf(range: { y0: number; y1: number }, month: string, signal?: AbortSignal): Promise<{ rows: SliceCell[]; info: MeanInfo }> {
      const g = await source(signal)
      const plan = yearRangePeriods(range, month, g.extent)
      const key = `${range.y0}-${range.y1}@${month}`
      let p = means.get(key)
      if (!p) {
        p = (async () => {
          const got = await settledPool(plan.periods, MEAN_CONCURRENCY, d => slices.slice(d, signal))
          if (signal?.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError')
          const failed = plan.periods.filter((_, i) => got[i].status === 'rejected')
          const ok = got.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []))
          if (plan.periods.length && !ok.length) throw (got[0] as PromiseRejectedResult).reason
          return { rows: await g.mean(ok), info: { ...plan, failed } }
        })()
        means.set(key, p)
        while (means.size > 2) means.delete(means.keys().next().value!)
        // a failure (or an abort) is not kept: a retry asks again
        p.catch(() => { if (means.get(key) === p) means.delete(key) })
      }
      return p
    }
    // the slots drawn on one scale (the first, and the companion's slice at t2; never the anomaly)
    const scale = new Set<GridSlot>()
    const shared = () => unionRange([...scale].map(s => s.cellRange()))
    const unit = v.unit
    // the slice at SLICE_OPACITY, so the GEBCO relief and isobaths read through it (gridLayer.ts)
    const base = { title, credit: gridCredit(title, producersOf(coll), host), units: unitLabel(unit), via: gridVia(host), opacity: SLICE_OPACITY, ramp: defaultRampFor(name, { units: unit }) }

    // the slots of the layer on the map (the first and its companion): a new batch draws each again, once its slice is in
    const live = new Set<{ slot: GridSlot; busy: () => boolean; stale: boolean }>()
    function refresh() {
      for (const x of live) {
        if (x.busy()) x.stale = true
        else x.slot.retry()
      }
    }

    function make(o: { instance?: string; anomOf?: () => string | null; firstT?: () => string | null; onchange?: () => void }): GridLayerSlot {
      let t0 = 0
      let first: number | null = null
      let mean: MeanInfo | null = null
      let busy = 0
      let slot: GridSlot
      // the rows of a period, or of a year range's mean at the month of the first slot's t
      const rowsAt = async (t: string | null, signal?: AbortSignal): Promise<SliceCell[]> => {
        const range = parseYearRange(t)
        if (!range) return slices.slice(t, signal)
        const g = await source(signal)
        const r = await meanOf(range, rangeMonth(o.firstT?.() ?? null, g.extent?.end ?? null), signal)
        mean = r.info
        return r.rows
      }
      const label = o.instance ? `${spec.id}:${name}@${o.instance}` : `${spec.id}:${name}`
      const anomOf = o.anomOf
      const me = { slot: null as unknown as GridSlot, busy: () => busy > 0, stale: false }
      slot = gridSlot({ ...spec, variable: name }, {
        async slice(t, signal) {
          busy++
          try {
            const s0 = performance.now()
            let rows
            if (!isYearRange(t)) mean = null
            if (anomOf) {
              const t1 = anomOf()
              const [then, now] = await plain(Promise.all([slices.slice(t1, signal), rowsAt(t, signal)]), signal)
              if (signal?.aborted) return now
              rows = await (await source()).anomaly(then, now)
            } else rows = await plain(rowsAt(t, signal), signal)
            if (signal?.aborted) return rows
            const ms = Math.round(performance.now() - s0)
            const isFirst = first === null
            if (isFirst) first = Math.round(performance.now() - t0)
            // the slot at t: the steps either side of it next, while nothing else is asked for
            if (!anomOf && !o.instance && !isYearRange(t)) warm(t)
            console.info(`[om] grid slice ${label} at ${t ?? 'latest'}${anomOf ? ` minus ${anomOf() ?? 'latest'}` : ''}: ${rows.length} cells, ${got().reduce((n, g) => n + g.lobes, 0)} lobes in ${batches.length} batch${batches.length === 1 ? '' : 'es'}, ${isFirst ? `first slice in ${first} ms from mount` : `step in ${ms} ms`}`)
            return rows
          } finally {
            if (--busy === 0 && ![...live].some(x => x.busy())) stage = null
          }
        },
      }, {
        ...base,
        ramp: anomOf ? defaultRampFor(name, { units: unit, anomaly: true }) : base.ramp,
        instance: o.instance,
        domain: anomOf ? () => anomalyDomain(slot.cellRange()) : () => scaleHeld() ?? shared(),
        onchange: () => {
          o.onchange?.()
          // the other slot of the scale paints again under the union (a no-op when it did not move)
          if (!anomOf) for (const s of scale) if (s !== slot) s.repaint()
          // a batch that came while this slot was slicing: draw again, now that its slice is in (the others from memory)
          if (me.stale && !busy) { me.stale = false; queueMicrotask(() => slot.retry()) }
        },
      })
      me.slot = slot
      const mount = slot.mount
      const unmount = slot.unmount
      // no outline override: since map 0.2.2 the squares of a grid at 0.05° or finer have none (the 12 % black mesh it drew
      // over MUR's 0.01° grid was a package default, now `gridOutline`)
      const out: GridLayerSlot = {
        ...slot,
        mount(m, beforeId, t) {
          t0 = performance.now()
          if (!anomOf) scale.add(slot)
          live.add(me)
          if (o.onchange) notes.add(o.onchange)
          mount(m, beforeId, t)
        },
        unmount(m) {
          unmount(m)
          live.delete(me)
          if (o.onchange) notes.delete(o.onchange)
          scale.delete(slot)
          for (const s of scale) s.repaint()
        },
        leftOut: () => got().flatMap(g => g.left),
        without: () => sel.without,
        firstMs: () => first,
        perPlace: () => (got().length ? got().flatMap(g => g.perPlace) : null),
        meanInfo: () => mean,
        defaultRamp: base.ramp,
        stepOf: t => (t ? moved.get(t) ?? null : null),
        dayOf: t => days.get(t ?? '') ?? null,
        steps(t) {
          const g = got()[0]
          if (!axis || !g) return null
          const c = clampStep(t, g.extent)
          return g.stepsAt(c.day ? periodOf(c.day, monthly) : null)
        },
        companion: c => make({ instance: COMPARE_INSTANCE, anomOf: c.anom ? () => out.legend()?.t ?? null : undefined, firstT: () => out.legend()?.t ?? null, onchange: c.onchange }),
        addPlaces(bs) {
          const had = batches.length
          let more = false
          for (const b of bs) more = addBatch(b) || more
          // the first batch is waited for by the slice in flight; a later one draws every slot again
          if (more && had) refresh()
        },
        added: () => batches.flatMap(b => b.places.map(p => p.id)),
        waiting: () => (busy ? { stage: stage ?? { what: 'slice', day: null }, since, host } : null),
        scaleLayer: { dataset: spec.id, variable: name, baseUrl: coll['erddap:base_url']!, erddapId: coll['erddap:dataset_id']!, unit: unit ?? null, grain: monthly ? 'month' : 'day' },
        dayRange: shared,
        repaintScale: () => { for (const s of scale) s.repaint() },
      }
      return out
    }
    return make({ onchange: opts.onchange })
  }
}
