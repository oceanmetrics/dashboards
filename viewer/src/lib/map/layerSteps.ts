// the layer's own steps, for the Map's step controls (◀ previous step, next step ▶, Latest): the step a period draws on the
// dataset's time axis (`@oceanmetrics/engine` `pickStep`, so the step said is the step drawn) and the steps either side of it,
// written as the hash writes a period of that layer: a day on a daily record (`t=2024-07-15`), a month on a monthly one
// (`t=2024-08`, as the Period scrubber writes it), a year on a yearly one. plain functions over an axis; loaded with the engine
// (gridSource.ts), never in the entry, the map chunk or the grid kind's chunk.
import { neighbours, pickStep } from '@oceanmetrics/engine'
import type { TimeAxis } from '@oceanmetrics/engine'

/** how the hash writes a step of a layer */
export type StepForm = 'day' | 'month' | 'year'

/** a record whose steps are a year apart is written by the year, a month apart by the month, anything finer by the day (8-day included) */
export const stepForm = (stepDays: number): StepForm => (stepDays >= 360 ? 'year' : stepDays >= 27 ? 'month' : 'day')

/** a step's day as the hash's `t` */
export const stepT = (day: string, form: StepForm): string => (form === 'year' ? day.slice(0, 4) : form === 'month' ? day.slice(0, 7) : day.slice(0, 10))

/** where a period stands on the layer's record, and where ◀ and ▶ go */
export interface LayerSteps {
  /** the day of the step drawn, and its `t` (as the hash writes it on this layer) */
  day: string
  t: string
  /** the `t` of the nearest step before and after it that the hash writes differently (null at either end of the record) */
  prev: string | null
  next: string | null
  /** the step drawn is the record's last */
  last: boolean
  form: StepForm
  /** the spacing of the record, as a word ('daily', 'monthly', ...) */
  spacing: string | null
}

/**
 * the step a period (null: the latest) draws on the axis and its neighbours as hash `t`s. two steps that write one `t` (two a
 * day on a sub-daily record) are one move: ◀ and ▶ go to the nearest step whose `t` differs, so a move always moves the map.
 * null for an empty axis or a period that is not a date
 */
export function layerSteps(axis: Pick<TimeAxis, 'steps' | 'ts' | 'stepDays' | 'stepLabel'>, period: string | null): LayerSteps | null {
  const pick = pickStep(axis, period)
  if (!pick) return null
  const form = stepForm(axis.stepDays)
  const here = stepT(pick.day, form)
  const tOf = (i: number) => stepT(axis.steps[i].slice(0, 10), form)
  // the next step on and back (engine `neighbours`), then on past the steps that write the same t
  const near = (d: 1 | -1): string | null => {
    let i = neighbours(axis, pick.index, d > 0 ? { before: 0, after: 1 } : { before: 1, after: 0 })[0]
    while (i !== undefined && i >= 0 && i < axis.steps.length) {
      if (tOf(i) !== here) return tOf(i)
      i += d
    }
    return null
  }
  return { day: pick.day, t: here, prev: near(-1), next: near(1), last: pick.index === axis.steps.length - 1, form, spacing: axis.stepLabel ?? null }
}
