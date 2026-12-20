// the definition at the top of the app (Ocean Metrics Dashboards, named Indicators and then Reports until 2026-12-20): what this app does that a place page
// does not. shown on first load in every view of the Ocean Metrics instance, dismissible, and the dismissal is remembered in this
// browser (localStorage; a blocked store just shows it every visit). never in the embed route (its own entry never imports this).
export const ABOUT_TITLE = 'Dashboards'
export const ABOUT_LINE = 'Choose places and metrics once, then see them together as a matrix, a map or a report you can save, share, embed and watch for changes. A metric is one dataset summarised over one place, through time. It is not an indicator in the sense of a vetted measure with agreed reference points.'
export const ABOUT_PLACES_LEAD = 'For one place and everything measured there, open its page in'
export const ABOUT_PLACES_LINK = 'Places'
export const PLACES_HREF = 'https://oceanmetrics.io/places/'
export const ABOUT_KEY = 'om-reports-about'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const browserStore = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } }

/** true when the reader dismissed the definition in this browser */
export function aboutDismissed(store: Store | null = browserStore()): boolean {
  try { return store?.getItem(ABOUT_KEY) === 'hidden' } catch { return false }
}

/** remember the dismissal (`hidden`), or forget it (Help ▾ → About Dashboards brings the definition back) */
export function setAboutDismissed(hidden: boolean, store: Store | null = browserStore()): void {
  try { if (hidden) store?.setItem(ABOUT_KEY, 'hidden'); else store?.removeItem(ABOUT_KEY) } catch { /* a blocked store: the definition shows on the next visit */ }
}
