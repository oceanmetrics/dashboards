// the step of a dataset's record that a period draws, in plain functions. loaded with the engine (gridSource.ts reads the
// server's time axis and asks here), never in the entry or the map chunk. the same rule as the place page of
// oceanmetrics/places (`web/src/lib/map/gridStep.ts`); it belongs in `@oceanmetrics/engine` once the engine reads a time axis.

/** the step a period draws: its day, the instant the server holds it at, and whether it lies inside the period asked */
export interface StepPick { day: string; at: string; inPeriod: boolean }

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
 * the step of a record that a period draws: the first step inside the period, else the step nearest its first day.
 * ERDDAP answers a date with the nearest step, so on a monthly record held at mid-month (MUR: the 16th) the first of
 * March drew February (the Map asked "2026-03-01T12:00:00Z" and got 16 Feb, seen live 2026-12-20), and so did every
 * year of a year range's mean. a month the record skips (December 2025) draws a neighbour, and `inPeriod` says so.
 * `steps` are the server's own instants, in any order
 */
export function pickStep(steps: readonly string[], t: string): StepPick | null {
  const d = periodDays(t)
  if (!d || !steps.length) return null
  const sorted = [...steps].sort()
  const inside = sorted.find(s => s.slice(0, 10) >= d[0] && s.slice(0, 10) <= d[1])
  if (inside) return { day: inside.slice(0, 10), at: inside, inPeriod: true }
  const from = Date.parse(`${d[0]}T00:00:00Z`)
  let best = sorted[0], gap = Infinity
  for (const s of sorted) { const g = Math.abs(Date.parse(s) - from); if (g < gap) { gap = g; best = s } }
  return { day: best.slice(0, 10), at: best, inPeriod: false }
}
