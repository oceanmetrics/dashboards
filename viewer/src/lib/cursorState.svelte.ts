// the shared time cursor of one page: the date under the pointer or the keys (`hover`, this page's alone) over the pinned
// date (the hash's `t`, which the page reads and writes). the page that has one (the Report view while it is shown, an
// embedded card) sets it as `current.cursor`; every chart draws CursorLayer while there is one, so one date reads on every
// series, and a chart of a page without one (the Place view) draws as it did. one per page, not a svelte context: the
// viewer shows one view at a time, and the context functions would add their runtime to every chunk's budget. the rules
// are cursor.ts.
import type { Cursor } from './cursor.ts'

export class SharedCursor {
  /** the period under the pointer or the keys; null when none is */
  hover = $state.raw<Cursor | null>(null)
  #pinned: () => Cursor | null
  #pin: (c: Cursor | null) => void
  /** the page says the date once (the Report's bar); else each chart's words carry it (an embed of one card) */
  readonly sayDate: boolean
  /** the id of the words that say how to move the cursor, for the charts' aria-describedby; null when the page has none */
  readonly hintId: string | null

  constructor(o: { pinned: () => Cursor | null; pin: (c: Cursor | null) => void; sayDate?: boolean; hintId?: string | null }) {
    this.#pinned = o.pinned
    this.#pin = o.pin
    this.sayDate = o.sayDate ?? false
    this.hintId = o.hintId ?? null
  }

  /** the pinned date: the hash's `t` */
  get pinned(): Cursor | null { return this.#pinned() }
  /** the date every chart shows: the hovered one, else the pinned one */
  get shown(): Cursor | null { return this.hover ?? this.#pinned() }
  /** pin a date into the hash (null unpins) */
  pin(c: Cursor | null) { this.#pin(c) }
}

/** the page's shared cursor, null on a page without one */
class Current { cursor = $state.raw<SharedCursor | null>(null) }
export const current = new Current()
