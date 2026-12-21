// the shared time cursor of a page of series (the Report, an embedded card): one date for every chart, as plain rules.
// a cursor is a period at its own grain (the period of the chart it was set on, or the hash's `t`); each series reads it at
// its own grain: the period that holds it, or, for a cursor coarser than the series (a year on a monthly record), the first
// period inside it with a value, as the Map reads a year; a cursor outside a record stands on the record's nearest end and
// says so. the words of a value are the caller's (fmt of @oceanmetrics/status); the period words are periodLabel's.
// the places page (oceanmetrics/places web/src/lib/cursor.ts) keeps a tested copy of these rules, without the status
// package: a change to a rule here is a change there too.
import { fmt, nextPeriod, periodLabel, periodX } from '@oceanmetrics/status'
import type { Grain } from '@oceanmetrics/status'

/** a cursor: the first day of a period (`2016-01-01`) and the grain of that period */
export interface Cursor { t: string; grain: Grain }

const T = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/

/** the hash's `t` as a cursor: `2016` a year, `2016-07` a month, `2016-07-15` a day; null for none or anything else */
export function cursorFromT(t: string | null | undefined): Cursor | null {
  const m = T.exec(t ?? '')
  if (!m) return null
  const [, y, mo, d] = m
  if (mo && (Number(mo) < 1 || Number(mo) > 12)) return null
  if (d && (Number(d) < 1 || Number(d) > 31)) return null
  return { t: `${y}-${mo ?? '01'}-${d ?? '01'}`, grain: d ? 'day' : mo ? 'month' : 'year' }
}

/** a cursor as the hash's `t`: a day `2016-07-15`, a month `2016-07`, else its year (a decade is its first year) */
export function tFromCursor(c: Cursor): string {
  return c.grain === 'day' ? c.t.slice(0, 10) : c.grain === 'month' ? c.t.slice(0, 7) : c.t.slice(0, 4)
}

/** the cursor of a series' period (a period start, `2016-01-01`, at the series' grain) */
export const cursorAt = (t: string, grain: Grain): Cursor => ({ t: t.slice(0, 10), grain })

/** two cursors name the same period */
export const sameCursor = (a: Cursor | null, b: Cursor | null): boolean => (!a || !b ? a === b : a.t === b.t && a.grain === b.grain)

/** a cursor as a reader says it: 2016, 2016-07, the 2010s, 2016-07-15 (the status package's period words) */
export const cursorLabel = (c: Cursor): string => periodLabel(c.t, c.grain)

const spanOf = (t: string, grain: Grain): [number, number] => [periodX(t), periodX(nextPeriod(t, grain === 'all' ? 'year' : grain))]

/**
 * where a cursor stands on a series: the index of a period, and how. `at`: the cursor's period (`gap` when that period has no
 * value); `first` or `last`: the cursor is before or after the record, which is read at that end; `nearest`: the cursor falls
 * between two periods of a record that is not on a complete grid (a categorical record's periods), read at the nearer one
 */
export interface Resolved { i: number; kind: 'at' | 'gap' | 'first' | 'last' | 'nearest' }

/**
 * the period of a series (its periods' starts at `grain`, in time order, with `has[i]` false for a gap) a cursor stands on:
 * of the periods that overlap the cursor's span, the first with a value, else the first (a gap); a cursor outside the record
 * stands on its nearest end with a value, one inside it on no period on the nearest period with a value. null without a
 * cursor, for the `all` grain or for a series with no value
 */
export function resolve(periods: readonly string[], has: readonly boolean[], grain: Grain, c: Cursor | null): Resolved | null {
  if (!c || grain === 'all' || !periods.length) return null
  const first = has.indexOf(true), last = has.lastIndexOf(true)
  if (first < 0) return null
  const [a, b] = spanOf(c.t, c.grain)
  let gap = -1
  for (let i = 0; i < periods.length; i++) {
    const [s, e] = spanOf(periods[i], grain)
    if (s >= b || e <= a) continue
    if (has[i]) return { i, kind: 'at' }
    if (gap < 0) gap = i
  }
  if (gap >= 0) return { i: gap, kind: 'gap' }
  if (b <= periodX(periods[first])) return { i: first, kind: 'first' }
  if (a >= spanOf(periods[last], grain)[1]) return { i: last, kind: 'last' }
  return { i: nearestIndex(periods.map(periodX), has, a), kind: 'nearest' }
}

/** the period with a value nearest a pointer's x (`xs[i]` the x of period i); -1 when none has a value */
export function nearestIndex(xs: readonly number[], has: readonly boolean[], x: number): number {
  let best = -1
  for (let i = 0; i < xs.length; i++) if (has[i] && (best < 0 || Math.abs(xs[i] - x) < Math.abs(xs[best] - x))) best = i
  return best
}

/** the next period with a value from `i` (dir 1 on, -1 back), staying put at either end; from -1 a step lands on an end */
export function stepIndex(has: readonly boolean[], i: number, dir: 1 | -1): number {
  if (i < 0) return dir > 0 ? has.indexOf(true) : has.lastIndexOf(true)
  for (let j = i + dir; j >= 0 && j < has.length; j += dir) if (has[j]) return j
  return i
}

/** the first or last period with a value (Home, End); -1 when none has one */
export const edgeIndex = (has: readonly boolean[], end: 'first' | 'last'): number => (end === 'first' ? has.indexOf(true) : has.lastIndexOf(true))

/**
 * a series' words at the cursor: its value (`text`, the caller's words for period i's value) and, when its own period is
 * not the cursor's, that period; a gap says "no value"; a period that is not the cursor's says which it is (the record's
 * first or last, the nearest)
 */
export function readout(r: Resolved, period: string, grain: Grain, text: string | null, c: Cursor): string {
  const own = periodLabel(period, grain)
  const note = r.kind === 'first' || r.kind === 'last' ? `${own}, the record's ${r.kind}` : r.kind === 'nearest' ? `${own}, the nearest` : own === cursorLabel(c) ? '' : own
  const v = r.kind === 'gap' || text == null ? 'no value' : text
  return note ? `${v} (${note})` : v
}

/** a value with its unit as a chart's cursor says it (the status package's number words); null for none */
export const valueText = (v: number | null, decimals: number, unit: string): string | null => (v == null ? null : unit ? `${fmt(v, decimals)} ${unit}` : fmt(v, decimals))
