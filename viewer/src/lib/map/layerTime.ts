// the rules of the layer's own time under the map (LayerTime.svelte, a lazy chunk loaded with the first grid layer): the words
// of a step, the place whose record the time bar shows, that record as `<om-timebar>` takes it (the rows of the values file the
// Map already read: no request of its own), and the `t` a date the bar sends is written as. plain functions, tested
import { periodLabel } from '@oceanmetrics/status'
import type { Grain } from '@oceanmetrics/status'
import { dayWords } from './gridLayer.ts'

/** a hash `t` of a layer's step as words: a day "15 Jul 2024", a month "2024-07" (as the Period says it), a year "2024" */
export const stepWords = (t: string): string => (t.length === 10 ? dayWords(t) : periodLabel(t, t.length === 7 ? 'month' : 'year'))

/** the place whose record the bar shows: the selected one, else the one place the map draws (a link with `pi=` and no `place=`) */
export function recordPlace(selected: string | null, items: readonly { placeId: string }[]): string | null {
  return selected ?? (items.length === 1 ? items[0].placeId : null)
}

/** a row of a values file, as far as the bar reads it */
export interface RecordRowLike { time_grain: string; time: string | null; value: number | null; sd?: number | null; class?: string | null }
/** a row of the bar's record (`<om-timebar>` `record`: the date, the place's value, its SD across the place's cells) */
export interface BarRow { date: string; value: number; sd?: number }

/**
 * the place's record at the map's grain, oldest first: the rows with a date and a value (an SD only where the file has one).
 * `categorical` when the rows are classes (the bar charts no classes: it says so). null when the place has no rows at all
 */
export function barRecord(rows: readonly RecordRowLike[] | null | undefined, grain: Grain): { rows: BarRow[]; categorical: boolean } | null {
  if (!rows) return null
  const at = rows.filter(r => r.time_grain === grain && r.time)
  if (at.some(r => r.class != null)) return { rows: [], categorical: true }
  const out = at.filter(r => r.value != null && Number.isFinite(r.value))
    .map(r => ({ date: r.time!.slice(0, 10), value: r.value!, ...(r.sd != null && Number.isFinite(r.sd) ? { sd: r.sd } : {}) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return { rows: out, categorical: false }
}

/**
 * a date at the record's grain: the hash's `t` for a date the bar sends (a month `2024-07`, a year `2024`; null, Latest, stays
 * null), and the bar's cursor for the map's `t` (a day of a daily layer stands in its year on a yearly record)
 */
export function barT(day: string | null, grain: Grain): string | null {
  if (!day) return null
  return grain === 'day' ? day.slice(0, 10) : grain === 'month' ? day.slice(0, 7) : day.slice(0, 4)
}

/** `<om-timebar>`'s `status`: reading the values file, no rows for the place, classes, or none (it charts the record) */
export function barStatus(loading: boolean, rec: ReturnType<typeof barRecord>): 'loading' | 'none' | 'categorical' | null {
  if (loading) return 'loading'
  if (!rec || (!rec.categorical && !rec.rows.length)) return 'none'
  return rec.categorical ? 'categorical' : null
}
