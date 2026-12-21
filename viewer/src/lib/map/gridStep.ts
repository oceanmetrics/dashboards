// the period a date stands for on a layer, and the stretch of the dataset's time axis read to find its step, in plain functions.
// the step itself is `@oceanmetrics/engine`'s `pickStep` (engine 0.2.0: the rule this file held until then, the same as the
// place page of oceanmetrics/places): gridSource.ts reads the axis and picks there, in the engine chunk. no engine import
// here, so the grid kind's chunk (gridKind.ts reads `periodOf`) stays small.

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * the period a date stands for on a layer: its month on a record held by the month (`cube:dimensions.time.step` "P1M"),
 * else the day itself. the Map hands the slot the first day of the period it shows ("2026-03" -> "2026-03-01", `stepDate`)
 */
export const periodOf = (day: string, monthly: boolean): string => (monthly ? day.slice(0, 7) : day.slice(0, 10))

/** the first and last day of a period: a year, a month or a day */
export function periodDays(t: string): [string, string] | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(t.slice(0, 10))
  if (!m) return null
  const y = Number(m[1])
  if (!m[2]) return [`${m[1]}-01-01`, `${m[1]}-12-31`]
  if (m[3]) return [t.slice(0, 10), t.slice(0, 10)]
  return [`${m[1]}-${m[2]}-01`, `${m[1]}-${m[2]}-${pad(new Date(Date.UTC(y, Number(m[2]), 0)).getUTCDate())}`]
}

/**
 * the stretch of the time axis read to find a period's step: from the first day of the month before the period to the
 * last day of the month after it (a step either side on a monthly record). whole months, so every day of a month reads
 * the same stretch: stepping day by day asks the server for its axis once a month, not once a step (it was a second
 * request for every day stepped, slower than the slice itself on Coral Reef Watch's server)
 */
export function stepWindow(t: string): [string, string] | null {
  const d = periodDays(t)
  if (!d) return null
  const [y0, m0] = d[0].split('-').map(Number), [y1, m1] = d[1].split('-').map(Number)
  return [iso(Date.UTC(y0, m0 - 2, 1)), iso(Date.UTC(y1, m1 + 1, 0))]
}

/**
 * the stretch of the time axis to read for a period (`stepWindow`), kept inside the record: ERDDAP refuses a range beyond it, so
 * an end past the record's last step is that step's instant (and before its first, the first's); a day inside is the whole day
 */
export function axisWindow(t: string, extent: { start: string; end: string }): { from: string; to: string } | null {
  const w = stepWindow(t)
  if (!w) return null
  const lo = extent.start.slice(0, 10), hi = extent.end.slice(0, 10)
  const from = w[0] <= lo ? extent.start : w[0] > hi ? extent.end : `${w[0]}T00:00:00Z`
  const to = w[1] >= hi ? extent.end : w[1] < lo ? extent.start : `${w[1]}T23:59:59Z`
  return { from, to }
}
