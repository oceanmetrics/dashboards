import { beforeAll, describe, expect, it, vi } from 'vitest'
import { interpolateColors } from '@oceanmetrics/map'
import type { SliceCell } from '@oceanmetrics/map'
import { toTimeAxis } from '@oceanmetrics/engine'
import type { TimeAxis } from '@oceanmetrics/engine'
import { gridKind, settledPool } from './gridKind.ts'
import type { GridLayerSlot } from './gridKind.ts'

// the engine chunk without DuckDB: a slice of two cells whose values say the period, and the anomaly as the engine's SQL
// gives it (t2 - t per cell; gridAnomaly.test.ts runs the real one)
const VALUES: Record<string, [number, number]> = { '2024-07-01': [18, 22], '2016-07-01': [15, 19] }
// July of 2003..2020 (but 2016, above): the value is the year less 2000 (so a mean is the mean of the years), a period in `broken` fails
for (let y = 2003; y <= 2020; y++) VALUES[`${y}-07-01`] ??= [y - 2000, y - 2000 + 1]
const fail = { next: 0 }
const broken = new Set<string>()
const asked: (string | null)[] = []
// the time axis as the engine chunk reads it: the step a period draws (gridStep.test.ts holds the rule), and the periods asked
const STEPS: Record<string, { day: string; at: string; inPeriod: boolean }> = {}
const periods: string[] = []
const axis = { down: false }
// the batches prepared (their places and the cells the earlier ones held), and a gate that holds every slice while set
const prepared: { ids: string[]; used: number }[] = []
const gate: { p: Promise<void> | null } = { p: null }
// the whole time axis the engine chunk reads after the first slice (null: the server gave none), and the steps prefetched
const whole: { axis: TimeAxis | null } = { axis: null }
vi.mock('./gridSource.ts', async () => {
  // the batch's slice cache is the engine's own (sliceCache.test.ts holds its rules), over the fake source below
  const { sliceCache } = await import('@oceanmetrics/engine')
  const { layerSteps } = await import('./layerSteps.ts')
  return {
    prepareGridSource: async (_c: unknown, _n: string, places: { id: string }[] = [], o: { used?: number; onstage?: (s: unknown) => void } = {}) => {
      if (fail.next-- > 0) return Promise.reject(new Error('jplMURSST41mday.json?longitude[...]: 404'))
      prepared.push({ ids: places.map(p => p.id), used: o.used ?? 0 })
      o.onstage?.({ what: 'outlines', n: places.length })
      const source = {
        slice: async (t: string | null) => {
          asked.push(t)
          if (gate.p) await gate.p
          if (broken.has(t ?? '')) throw new Error('404 Not Found from ERDDAP: <html>Not Found</html>')
          // a place other than CINMS (a later batch) is one cell off Florida at 30
          if (places.some(p => p.id !== 'ONMS:CINMS')) return [{ lat: 24.5, lon: -81, value: 30, weight: 1 }]
          return (VALUES[t ?? '2024-07-01'] ?? VALUES[(t ?? '').slice(0, 10)] ?? [20, 21]).map((v, i) => ({ lat: 34, lon: -120 + i * 0.25, value: v, weight: 1 }))
        },
      }
      return {
        left: [], cells: 2, lobes: 1, perPlace: places.map(p => ({ id: p.id, cells: 2, boundary: 0 })), extent: { start: '2002-06-16T00:00:00Z', end: '2026-09-16T00:00:00Z' },
        stepFor: async (p: string) => { periods.push(p); if (axis.down) throw new Error('mur.json?time[...]: 503'); return STEPS[p] ?? null },
        source,
        slices: sliceCache({ slice: (t, signal) => { o.onstage?.({ what: 'slice', day: t }); return source.slice(t) } }, { keep: 6 }),
        timeAxis: async () => whole.axis,
        stepsAt: (p: string | null) => (whole.axis ? layerSteps(whole.axis, p) : null),
        anomaly: async (then: SliceCell[], now: SliceCell[]) => now.map((c, i) => ({ ...c, value: c.value! - then[i].value! })),
        // the mean as the engine's SQL gives it (gridAnomaly.test.ts runs the real one)
        mean: async (slices: SliceCell[][]) => slices[0].map((c, i) => ({ ...c, value: slices.reduce((a, s) => a + s[i].value!, 0) / slices.length })),
      }
    },
  }
})

const COLLECTION = { title: 'MUR monthly', 'erddap:base_url': 'https://erddap.example.org/erddap', 'erddap:dataset_id': 'mur', 'cube:variables': { sst: { type: 'data', description: 'sea surface temperature', unit: 'degree_C' } } }
const fetchJson = (async () => ({ ok: true, json: async () => COLLECTION })) as unknown as typeof fetch

// a map that keeps sources and layers by id and refuses a duplicate, as MapLibre does
function strictMap() {
  const sources = new Set<string>()
  const layers = new Map<string, Record<string, unknown>>()
  // the number of squares each setData drew
  const drawn: number[] = []
  return {
    sources, layers, drawn,
    addSource(id: string) { if (sources.has(id)) throw new Error(`There is already a source with ID "${id}".`); sources.add(id) },
    addLayer(l: { id: string; paint: Record<string, unknown> }) { if (layers.has(l.id)) throw new Error(`Layer "${l.id}" already exists`); layers.set(l.id, { ...l.paint }) },
    getSource: (id: string) => (sources.has(id) ? { setData(d: { features: unknown[] }) { drawn.push(d.features.length) } } : undefined),
    getLayer: (id: string) => layers.get(id),
    removeLayer(id: string) { layers.delete(id) },
    removeSource(id: string) { sources.delete(id) },
    setPaintProperty(id: string, k: string, v: unknown) { layers.get(id)![k] = v },
  }
}
const settle = () => new Promise(r => setTimeout(r, 20))
// the engine chunk (the mock above, with the engine's slice cache) is loaded once before the first slot asks for it
beforeAll(async () => { await import('./gridSource.ts') })
const make = async () => (await gridKind(() => ({ places: [{ coll: 'noaa_sanctuaries', id: 'ONMS:CINMS' }], without: [] }))({ kind: 'grid', id: 'mur', variable: 'sst' }, { fetch: fetchJson })) as GridLayerSlot

describe('the compare slot of the grid kind', () => {
  it('mounts beside the first with its own ids, and both draw on one scale: the union of the two periods', async () => {
    const m = strictMap()
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    expect(first.legend()!.ramp).toMatchObject({ min: 18, max: 22 })
    const second = first.companion({ anom: false })
    second.mount(m as never, null, '2016-07-01')
    await settle()
    expect([...m.sources]).toEqual(['slot:grid', 'slot:grid@t2'])
    expect(second.legend()!.ramp).toMatchObject({ min: 15, max: 22 })
    expect(first.legend()!.ramp).toMatchObject({ min: 15, max: 22 })
    // compare off: the first goes back to its own range
    second.unmount(m as never)
    expect([...m.layers.keys()]).toEqual(['slot:grid:fill'])
    expect(first.legend()!.ramp).toMatchObject({ min: 18, max: 22 })
  })
  it('the anomaly is t2 - t per cell on a domain symmetric about 0, on the diverging ramp, and leaves the first slot\'s scale alone', async () => {
    const m = strictMap()
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    const anom = first.companion({ anom: true })
    anom.mount(m as never, null, '2016-07-01')
    await settle()
    expect(anom.cellRange()).toEqual([-3, -3])
    expect(anom.legend()!.ramp).toMatchObject({ min: -3, max: 3 })
    expect(anom.legend()!.ramp!.colors).toEqual(interpolateColors(7, 'balance'))
    expect(first.legend()!.ramp).toMatchObject({ min: 18, max: 22 })
  })
  it('the held scale (viewer 0.11.8): every slot but the anomaly draws on it, across periods; repaintScale paints them again; null is this day\'s own', async () => {
    const m = strictMap()
    const hold: { d: [number, number] | null } = { d: [10, 30] }
    const first = (await gridKind(() => ({ places: [{ coll: 'noaa_sanctuaries', id: 'ONMS:CINMS' }], without: [] }), () => hold.d)({ kind: 'grid', id: 'mur', variable: 'sst' }, { fetch: fetchJson })) as GridLayerSlot
    first.mount(m as never, null, '2024-07-01')
    await settle()
    expect(first.legend()!.ramp).toMatchObject({ min: 10, max: 30 })
    expect(first.dayRange()).toEqual([18, 22])
    first.update('2016-07-01')                                         // another period: the scale is held
    await settle()
    expect(first.legend()!.ramp).toMatchObject({ min: 10, max: 30 })
    first.update('2024-07-01')
    await settle()
    const second = first.companion({ anom: false })
    second.mount(m as never, null, '2016-07-01')
    await settle()
    expect(second.legend()!.ramp).toMatchObject({ min: 10, max: 30 })
    expect(first.dayRange()).toEqual([15, 22])                         // this day's own in a compare: the union of both periods
    hold.d = null
    first.repaintScale()
    expect(first.legend()!.ramp).toMatchObject({ min: 15, max: 22 })
    expect(second.legend()!.ramp).toMatchObject({ min: 15, max: 22 })
    second.unmount(m as never)
    hold.d = [10, 30]
    first.repaintScale()
    const anom = first.companion({ anom: true })
    anom.mount(m as never, null, '2016-07-01')
    await settle()
    expect(anom.legend()!.ramp).toMatchObject({ min: -3, max: 3 })     // the anomaly keeps its symmetric domain
    expect(first.legend()!.ramp).toMatchObject({ min: 10, max: 30 })
  })
  it('the layer as the colour scale reads it: the statistics\' dataset and variable, its ERDDAP and dataset there, the unit and grain', async () => {
    const first = await make()
    expect(first.scaleLayer).toEqual({ dataset: 'mur', variable: 'sst', baseUrl: 'https://erddap.example.org/erddap', erddapId: 'mur', unit: 'degree_C', grain: 'day' })
  })
  it('regression: a source that fails once (the mirror 404 on a lobe\'s axis) is asked once more before the slot says so', async () => {
    const m = strictMap()
    fail.next = 1
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await new Promise(r => setTimeout(r, 1700))
    expect(first.legend()!.problem).toBeNull()
    expect(first.legend()!.ramp).toMatchObject({ min: 18, max: 22 })
  })
  it('a source that fails twice says so in the legend', async () => {
    const m = strictMap()
    fail.next = 2
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await new Promise(r => setTimeout(r, 1700))
    expect(first.legend()!.problem).toBe('no data: jplMURSST41mday.json?longitude[...]: 404')
    fail.next = 0
  })
})

describe('the year range Then (row 32), the counts, the palette and the retry', () => {
  it('t2 = 2003-2012 draws the mean of July 2003..2012 (the month of t), each slice asked once, one scale with t', async () => {
    const m = strictMap()
    asked.length = 0
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    const then = first.companion({ anom: false })
    then.mount(m as never, null, '2003-2012')
    await settle()
    // the mean of 3..12 is 7.5 and of 4..13 is 8.5
    expect(then.cellRange()).toEqual([7.5, 8.5])
    expect(then.meanInfo()).toMatchObject({ periods: ['2003-07-01', '2004-07-01', '2005-07-01', '2006-07-01', '2007-07-01', '2008-07-01', '2009-07-01', '2010-07-01', '2011-07-01', '2012-07-01'], capped: false, failed: [] })
    expect(asked.filter(t => t?.endsWith('-07-01')).sort()).toEqual(['2003-07-01', '2004-07-01', '2005-07-01', '2006-07-01', '2007-07-01', '2008-07-01', '2009-07-01', '2010-07-01', '2011-07-01', '2012-07-01', '2024-07-01'])
    expect(first.legend()!.ramp).toMatchObject({ min: 7.5, max: 22 })
  })
  it('a range past 12 periods averages the first 12 and says it was capped; the anomaly reads the same mean', async () => {
    const m = strictMap()
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    const anom = first.companion({ anom: true })
    anom.mount(m as never, null, '2003-2020')
    await settle()
    expect(anom.meanInfo()).toMatchObject({ capped: true, inside: 18 })
    expect(anom.meanInfo()!.periods).toHaveLength(12)
    // mean of 3..14 = 8.5, of 4..15 = 9.5: minus 18 and 22
    expect(anom.cellRange()).toEqual([-12.5, -9.5])
  })
  it('a period that fails is left out of the mean and named; every period failing is the slot\'s problem, in the host\'s words', async () => {
    const m = strictMap()
    broken.add('2005-07-01')
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    const then = first.companion({ anom: false })
    then.mount(m as never, null, '2003-2005')
    await settle()
    expect(then.meanInfo()).toMatchObject({ failed: ['2005-07-01'] })
    expect(then.cellRange()).toEqual([3.5, 4.5])
    broken.clear()
    for (let y = 2006; y <= 2007; y++) broken.add(`${y}-07-01`)
    then.update('2006-2007')
    await settle()
    expect(then.legend()!.problem).toBe('no data: erddap.example.org answered HTTP 404 Not Found')
    // Retry asks again (the failed slices are not kept), and the slot draws once the server answers
    broken.clear()
    then.retry()
    await settle()
    expect(then.legend()!.problem).toBeNull()
    expect(then.cellRange()).toEqual([6.5, 7.5])
  })
  it('the cells per place come from the source; the palette repaints the slot and its default stays named', async () => {
    const m = strictMap()
    const first = await make()
    expect(first.perPlace()).toBeNull()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    expect(first.perPlace()).toEqual([{ id: 'ONMS:CINMS', cells: 2, boundary: 0 }])
    expect(first.counts()).toEqual({ cells: 2, withValue: 2, boundary: 0 })
    expect(first.defaultRamp).toBe('thermal')
    first.setRamp('viridis')
    expect(first.legend()!.ramp!.colors).toEqual(interpolateColors(7, 'viridis'))
    first.setRamp(null)
    expect(first.legend()!.ramp!.colors).toEqual(interpolateColors(7, 'thermal'))
    expect(first.cellAt(-119.76, 34.1)).toEqual({ lon: -119.75, lat: 34, weight: 1, value: 22 })
  })
  it('settledPool: every item, at most n at once, a failure kept beside the others', async () => {
    let running = 0, most = 0
    const r = await settledPool([1, 2, 3, 4, 5], 2, async x => { running++; most = Math.max(most, running); await new Promise(q => setTimeout(q, 5)); running--; if (x === 3) throw new Error('three'); return x * 10 })
    expect(most).toBe(2)
    expect(r.map(x => (x.status === 'fulfilled' ? x.value : (x.reason as Error).message))).toEqual([10, 20, 'three', 40, 50])
  })
})

describe('a period outside the dataset\'s record (rows 18, 33: t clamped to the dataset\'s last step)', () => {
  it('a period past the record asks for its last step, says which, and draws it; one inside is asked as it is', async () => {
    const m = strictMap()
    asked.length = 0
    VALUES['2026-09-16'] = [20, 24]
    const first = await make()
    first.mount(m as never, null, '2026-11-01')
    await settle()
    expect(asked).toEqual(['2026-09-16'])
    expect(first.stepOf('2026-11-01')).toEqual({ day: '2026-09-16', clamped: 'end' })
    expect(first.legend()!.ramp).toMatchObject({ min: 20, max: 24 })
    expect(first.legend()!.problem ?? null).toBeNull()
    first.update('2024-07-01')
    await settle()
    expect(asked).toEqual(['2026-09-16', '2024-07-01'])
    expect(first.stepOf('2024-07-01')).toBeNull()
    first.unmount(m as never)
  })
  it('a period before the record asks for its first step', async () => {
    const m = strictMap()
    asked.length = 0
    VALUES['2002-06-16'] = [10, 12]
    const first = await make()
    first.mount(m as never, null, '1999-01-01')
    await settle()
    expect(asked).toEqual(['2002-06-16'])
    expect(first.stepOf('1999-01-01')).toEqual({ day: '2002-06-16', clamped: 'start' })
    first.unmount(m as never)
  })
})

describe('the step of the record a period draws (audit follow-up 2026-12-20: March drew February)', () => {
  // a record held by the month, as the catalog says it (`cube:dimensions.time.step`), under its own id (collections are kept by id)
  const MONTHLY = { ...COLLECTION, 'cube:dimensions': { time: { step: 'P1M' } } }
  const fetchMonthly = (async () => ({ ok: true, json: async () => MONTHLY })) as unknown as typeof fetch
  const makeMonthly = async () => (await gridKind(() => ({ places: [{ coll: 'noaa_sanctuaries', id: 'ONMS:CINMS' }], without: [] }))({ kind: 'grid', id: 'murm', variable: 'sst' }, { fetch: fetchMonthly })) as GridLayerSlot
  const reset = () => { asked.length = 0; periods.length = 0; axis.down = false; for (const k of Object.keys(STEPS)) delete STEPS[k] }

  it('regression: a month on a record held at mid-month asks for that month\'s own step, and the day said is the step\'s', async () => {
    reset()
    STEPS['2026-03'] = { day: '2026-03-16', at: '2026-03-16T00:00:00Z', inPeriod: true }
    VALUES['2026-03-16T00:00:00Z'] = [21, 23]
    const m = strictMap()
    const first = await makeMonthly()
    first.mount(m as never, null, '2026-03-01')
    await settle()
    // the first of March was asked as it is, and ERDDAP answered with 16 February, the nearer step
    expect([periods, asked]).toEqual([['2026-03'], ['2026-03-16T00:00:00Z']])
    expect(first.dayOf('2026-03-01')).toBe('2026-03-16')
    expect(first.stepOf('2026-03-01')).toBeNull()
    expect(first.legend()!.ramp).toMatchObject({ min: 21, max: 23 })
    first.unmount(m as never)
  })

  it('a month the record skips draws the nearest step and names its day', async () => {
    reset()
    STEPS['2025-12'] = { day: '2025-11-16', at: '2025-11-16T00:00:00Z', inPeriod: false }
    VALUES['2025-11-16T00:00:00Z'] = [24, 27]
    const m = strictMap()
    const first = await makeMonthly()
    first.mount(m as never, null, '2025-12-01')
    await settle()
    expect(asked).toEqual(['2025-11-16T00:00:00Z'])
    expect(first.dayOf('2025-12-01')).toBe('2025-11-16')
    first.unmount(m as never)
  })

  it('a period past the record is looked up at the record\'s last step, in its month', async () => {
    reset()
    STEPS['2026-09'] = { day: '2026-09-16', at: '2026-09-16T00:00:00Z', inPeriod: true }
    VALUES['2026-09-16T00:00:00Z'] = [20, 24]
    const m = strictMap()
    const first = await makeMonthly()
    first.mount(m as never, null, '2026-11-01')
    await settle()
    expect([periods, asked]).toEqual([['2026-09'], ['2026-09-16T00:00:00Z']])
    expect(first.stepOf('2026-11-01')).toEqual({ day: '2026-09-16', clamped: 'end' })
    first.unmount(m as never)
  })

  it('a record not held by the month is looked up by the day, and asked at the hour the server holds it', async () => {
    reset()
    STEPS['2024-07-01'] = { day: '2024-07-01', at: '2024-07-01T12:00:00Z', inPeriod: true }
    VALUES['2024-07-01T12:00:00Z'] = [18, 22]
    const m = strictMap()
    const first = await make()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    expect([periods, asked]).toEqual([['2024-07-01'], ['2024-07-01T12:00:00Z']])
    expect(first.dayOf('2024-07-01')).toBe('2024-07-01')
    first.unmount(m as never)
  })

  it('a time axis that does not answer leaves the date as it is: the slice is still drawn', async () => {
    reset()
    axis.down = true
    VALUES['2026-03-01'] = [19, 21]
    const m = strictMap()
    const first = await makeMonthly()
    first.mount(m as never, null, '2026-03-01')
    await settle()
    expect(asked).toEqual(['2026-03-01'])
    expect(first.legend()!.problem ?? null).toBeNull()
    expect(first.dayOf('2026-03-01')).toBe('2026-03-01')
    first.unmount(m as never)
    axis.down = false
  })

  it('the latest is the record\'s last step by the extent: no period is looked up', async () => {
    reset()
    const m = strictMap()
    const first = await makeMonthly()
    first.mount(m as never, null, null)
    await settle()
    // the instant the engine asks for null, asked by name, so the latest is one slice in the cache before and after the axis is in
    expect([periods, asked]).toEqual([[], ['2026-09-16T00:00:00Z']])
    expect(first.dayOf(null)).toBe('2026-09-16')
    first.unmount(m as never)
  })
})

describe('the places in batches: the selected place first, the others as they come into view (audit 2026-12-19)', () => {
  const CI = { coll: 'noaa_sanctuaries', id: 'ONMS:CINMS' }
  const FK = { coll: 'noaa_sanctuaries', id: 'ONMS:FKNMS' }
  const makeWith = async (ps: typeof CI[]) => (await gridKind(() => ({ places: ps, without: [] }))({ kind: 'grid', id: 'mur', variable: 'sst' }, { fetch: fetchJson })) as GridLayerSlot
  const reset = () => { asked.length = 0; prepared.length = 0; gate.p = null }

  it('with no place in view yet the slot asks the server nothing and says it waits for one; the first batch then draws', async () => {
    reset()
    const m = strictMap()
    const s = await makeWith([])
    s.mount(m as never, null, '2024-07-01')
    await settle()
    expect([asked, prepared]).toEqual([[], []])
    expect(s.waiting()?.stage).toEqual({ what: 'places' })
    s.addPlaces([[CI]])
    await settle()
    expect(s.waiting()).toBeNull()
    expect(s.legend()!.ramp).toMatchObject({ min: 18, max: 22 })
    expect(prepared).toEqual([{ ids: ['ONMS:CINMS'], used: 0 }])
    s.unmount(m as never)
  })
  it('a place that comes into view is a batch of its own, within what the first left of the budget; the first is not asked again', async () => {
    reset()
    const m = strictMap()
    const s = await makeWith([CI])
    s.mount(m as never, null, '2024-07-01')
    await settle()
    // CINMS is held: only Florida Keys is new
    s.addPlaces([[CI], [FK]])
    await settle()
    expect(prepared).toEqual([{ ids: ['ONMS:CINMS'], used: 0 }, { ids: ['ONMS:FKNMS'], used: 2 }])
    expect(asked).toEqual(['2024-07-01', '2024-07-01'])
    expect(m.drawn).toEqual([2, 3])
    expect(s.counts()).toEqual({ cells: 3, withValue: 3, boundary: 0 })
    expect(s.added()).toEqual(['ONMS:CINMS', 'ONMS:FKNMS'])
    expect(s.perPlace()!.map(p => p.id)).toEqual(['ONMS:CINMS', 'ONMS:FKNMS'])
    expect(s.legend()!.ramp).toMatchObject({ min: 18, max: 30 })
    // nothing new: nothing drawn again
    s.addPlaces([[FK]])
    await settle()
    expect(m.drawn).toEqual([2, 3])
    s.unmount(m as never)
  })
  it('regression: a batch that comes while the selected place is slicing never throws its slice away: it is drawn, then both', async () => {
    reset()
    let open = () => {}
    gate.p = new Promise(r => { open = r })
    const m = strictMap()
    const s = await makeWith([CI])
    s.mount(m as never, null, '2024-07-01')
    await settle()
    expect(s.waiting()?.stage).toMatchObject({ what: 'slice' })
    s.addPlaces([[FK]])
    gate.p = null
    open()
    await settle()
    expect(m.drawn).toEqual([2, 3])
    expect(asked.filter(t => t === '2024-07-01')).toHaveLength(2)
    expect(s.waiting()).toBeNull()
    s.unmount(m as never)
  })
  it('the compare slot draws the new batch too, on the shared scale', async () => {
    reset()
    const m = strictMap()
    const s = await makeWith([CI])
    s.mount(m as never, null, '2024-07-01')
    await settle()
    const then = s.companion({ anom: false })
    then.mount(m as never, null, '2016-07-01')
    await settle()
    s.addPlaces([[FK]])
    await settle()
    expect(then.counts()).toEqual({ cells: 3, withValue: 3, boundary: 0 })
    expect(then.legend()!.ramp).toMatchObject({ min: 15, max: 30 })
    then.unmount(m as never)
    s.unmount(m as never)
  })
})

describe('the layer\'s own steps and the steps fetched beforehand (engine 0.2.0: the time axis and the slice cache\'s prefetch)', () => {
  // a daily record at noon: the 30th of June to the 3rd of July
  const DAYS = ['2024-06-30', '2024-07-01', '2024-07-02', '2024-07-03']
  const at = (d: string) => `${d}T12:00:00Z`
  const daily = async () => (await gridKind(() => ({ places: [{ coll: 'noaa_sanctuaries', id: 'ONMS:CINMS' }], without: [] }))({ kind: 'grid', id: 'crw', variable: 'sst' }, { fetch: fetchJson })) as GridLayerSlot
  const reset = () => {
    asked.length = 0
    for (const k of Object.keys(STEPS)) delete STEPS[k]
    for (const d of DAYS) STEPS[d] = { day: d, at: at(d), inPeriod: true }
    whole.axis = toTimeAxis(DAYS.map(at))
  }

  it('after the slice at t, the steps either side are fetched (the next first), so a step on is drawn from memory', async () => {
    reset()
    const m = strictMap()
    const first = await daily()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    expect(asked).toEqual([at('2024-07-01'), at('2024-07-02'), at('2024-06-30')])
    first.update('2024-07-02')
    await settle()
    // the 2nd from memory: only the step after it (the 3rd) is asked, beforehand; the 1st is held
    expect(asked).toEqual([at('2024-07-01'), at('2024-07-02'), at('2024-06-30'), at('2024-07-03')])
    expect(first.dayOf('2024-07-02')).toBe('2024-07-02')
    first.unmount(m as never)
    whole.axis = null
  })

  it('the slot says where a day stands on the record and the days either side, once the axis is in; Latest has nothing after it', async () => {
    reset()
    const m = strictMap()
    const first = await daily()
    expect(first.steps('2024-07-01')).toBeNull()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    expect(first.steps('2024-07-01')).toMatchObject({ day: '2024-07-01', prev: '2024-06-30', next: '2024-07-02', last: false, form: 'day' })
    expect(first.steps(null)).toMatchObject({ day: '2024-07-03', prev: '2024-07-02', next: null, last: true })
    first.unmount(m as never)
    whole.axis = null
  })

  it('a server that gives no time axis: no steps to offer and nothing fetched beforehand, the slice drawn as before', async () => {
    reset()
    whole.axis = null
    const m = strictMap()
    const first = await daily()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    expect(asked).toEqual([at('2024-07-01')])
    expect(first.steps('2024-07-01')).toBeNull()
    expect(first.legend()!.ramp).toMatchObject({ min: 18, max: 22 })
    first.unmount(m as never)
  })

  it('the compare slot fetches nothing beforehand: only the slot at t warms its neighbours', async () => {
    reset()
    const m = strictMap()
    const first = await daily()
    first.mount(m as never, null, '2024-07-01')
    await settle()
    const n = asked.length
    const then = first.companion({ anom: false })
    then.mount(m as never, null, '2024-07-03')
    await settle()
    expect(asked.slice(n)).toEqual([at('2024-07-03')])
    then.unmount(m as never)
    first.unmount(m as never)
    whole.axis = null
  })
})
