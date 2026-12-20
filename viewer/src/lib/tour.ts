// the tour for meetings: a link that steps through a short list of views with Next and Back, for presenting. a tour is a list of
// steps, each a view's hash (the grammar of hash.ts) and a title; the hash key `tour=<id>:<step>` (1-based) says which tour and
// step is on, and every link of the app carries it (hash.ts `carryOver`), so a presenter can click around and still go on. the
// tour bar (TourBar.svelte) shows the step, its title, Back, Next and End. the link to start is `#tour=meeting:1`: the first step
// of a tour is the default Matrix, so the key alone is the whole link. a tour's steps avoid layers a server may not answer.

export interface TourStep {
  /** what the presenter says the view shows */
  title: string
  /** the view's hash, without `#` and without `tour=` */
  hash: string
}

export interface Tour {
  title: string
  steps: readonly TourStep[]
}

export const TOURS: Readonly<Record<string, Tour>> = {
  meeting: {
    title: 'Dashboards in six views',
    steps: [
      { title: 'The sanctuaries by their metrics: one row a metric, one column a place', hash: '' },
      { title: 'One cell: sea surface temperature in the Florida Keys', hash: 'cell=ONMS:FKNMS|erddap:dhw_5km:CRW_SST:mean' },
      { title: 'One place: every metric of the Florida Keys, a row each', hash: 'view=place&place=ONMS:FKNMS' },
      { title: 'The Map: each sanctuary by the status of its sea surface temperature', hash: 'view=map&ind=erddap:dhw_5km:CRW_SST:mean&color=status' },
      { title: 'Under the places: Copernicus Marine’s sea temperature, July 2024', hash: 'view=map&ind=erddap:dhw_5km:CRW_SST:mean&place=ONMS:FKNMS&grain=month&t=2024-07&layer=cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao' },
      { title: 'A report to share: the sanctuaries’ scorecard', hash: 'view=report&layout=scorecard&title=Sanctuary%20condition' },
    ],
  },
}

/** the hash key's value: `meeting:3`; a tour id is lowercase letters, digits and dashes */
export const TOUR_KEY = /^([a-z0-9-]+):(\d+)$/

export interface TourAt {
  id: string
  tour: Tour
  /** 1-based */
  step: number
  n: number
}

/** the tour and step a `tour=` value names, or null for none, an unknown tour or a step out of range */
export function tourAt(value: string | null | undefined): TourAt | null {
  const m = TOUR_KEY.exec(value ?? '')
  const tour = m ? TOURS[m[1]] : undefined
  const step = m ? Number(m[2]) : 0
  return m && tour && step >= 1 && step <= tour.steps.length ? { id: m[1], tour, step, n: tour.steps.length } : null
}

/** the href of a step (with `#`): its view's hash and the tour key */
export function stepHref(id: string, step: number): string {
  const s = TOURS[id]?.steps[step - 1]
  if (!s) return '#'
  return `#${s.hash ? s.hash + '&' : ''}tour=${id}:${step}`
}
