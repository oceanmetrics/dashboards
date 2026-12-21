<script lang="ts">
  // the layer's own time, under the map: a lazy chunk, loaded with the first grid layer (`time JS` in scripts/size-budget.mjs).
  // ◀ and ▶ step through the layer's own steps (the dataset's time axis, gridKind.ts `steps`: a day of a daily record is written
  // `t=2024-07-15`, a month of a monthly one `t=2024-08`, as the Period writes it) and Latest goes back to its last step (no
  // `t`). under them the time bar, `@oceanmetrics/timebar`'s `<om-timebar>` (registered here, the first time it shows): the
  // selected place's record of the map's metric, from the values file the Map already read (layerTime.ts), its cursor at `t`.
  // a move of the cursor, a key or Play sets `t` (the history replaced, as for every change but compare); Play steps on once
  // the map has drawn the step (`drawn`) and stops when the slice failed (`problem`). the element fetches nothing.
  import { Button } from '@marinebon/ui'
  import type { Indicator } from '../data.ts'
  import { Icon } from '../../../../src/icons/index.ts'
  import type { ViewState } from '../hash.ts'
  import type { PlaceRow } from '../valuesData.ts'
  import type { MapModel } from './classes.ts'
  import type { GridLayerSlot } from './gridKind.ts'
  import { stepDate } from './gridLayer.ts'
  import { barRecord, barStatus, barT, recordPlace, stepWords } from './layerTime.ts'

  interface Props {
    slot: GridLayerSlot
    /** the slot's change count (MapView's slotTick): its steps, legend and wait are read again on each */
    tick: number
    view: ViewState
    /** the values file of the map's metric (null while it is read, `loading` until it is in or failed) */
    values: Map<string, PlaceRow[]> | null
    loading: boolean
    model: Pick<MapModel, 'items' | 'grain'>
    ind: Pick<Indicator, 'short'> & { unit_label?: string | null }
    onpatch: (p: Partial<ViewState>) => void
  }
  let { slot, tick, view, values, loading, model, ind, onpatch }: Props = $props()
  const t = $derived(view.t)
  const grain = $derived(model.grain)

  // ---- ◀ ▶ Latest: the layer's own steps ----
  const steps = $derived.by(() => { void tick; return slot.steps(stepDate(t)) })

  // ---- the time bar: the place's record, the cursor at t ----
  const place = $derived(recordPlace(view.place, model.items))
  const placeName = $derived(model.items.find(i => i.placeId === place)?.name ?? place ?? '')
  const rec = $derived(place ? barRecord(values?.get(place), grain) : null)
  const status = $derived(barStatus(loading, rec))
  // registered on first use: the element and its rules are their own chunk, never in the Map's
  let ready = $state(false)
  $effect(() => { if (place && !ready) import('@oceanmetrics/timebar/define').then(() => { ready = true }) })
  let bar = $state<HTMLElement & { record: unknown }>()
  // the cursor and the step the map has drawn are said at the record's grain: a day of a daily layer stands in its year on a
  // yearly record (the places read that year too), not on the nearer 1 January after it
  const at = $derived(barT(t, grain))
  // the step drawn: the slot's t once its slice is in (`latest` for none), kept while the next one is sliced
  let drawn = $state<string | null>(null)
  $effect(() => { void tick; if (!slot.waiting()) drawn = barT(slot.legend()?.t ?? null, grain) ?? 'latest' })
  const problem = $derived.by(() => { void tick; return slot.legend()?.problem ?? null })
  $effect(() => { if (bar) bar.record = rec && !rec.categorical && rec.rows.length ? rec.rows : null })
  $effect(() => {
    const el = bar
    if (!el) return
    const attrs: Record<string, string | null> = { t: at, unit: ind.unit_label || null, label: ind.short, place: placeName, status, drawn, problem }
    for (const [k, v] of Object.entries(attrs)) { if (v == null) el.removeAttribute(k); else el.setAttribute(k, v) }
  })
  // a move: the hash names the step (written at the record's grain), and the bar follows the hash, not its own guess
  $effect(() => {
    const el = bar
    if (!el) return
    const on = (e: Event) => { e.preventDefault(); onpatch({ t: barT((e as CustomEvent<{ t: string | null }>).detail.t, grain) }) }
    el.addEventListener('om-timebar-change', on)
    return () => el.removeEventListener('om-timebar-change', on)
  })
</script>

<!-- no stylesheet of its own (the CSS outside the map is at its budget): the layout is inline, the words the kit's -->
{#if steps}
  <div class="steps" role="group" aria-label="The layer's own steps" style="display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-1) var(--space-2)">
    <span class="mbon-label">Layer</span>
    <Button variant="quiet" size="sm" disabled={!steps.prev} onclick={() => onpatch({ t: steps.prev })} aria-label={steps.prev ? `Previous step: ${stepWords(steps.prev)}` : 'No step before this one'}>
      <Icon name="ui-prev" size={14} />{steps.prev ? stepWords(steps.prev) : 'first step'}
    </Button>
    <strong aria-live="polite" style="font:var(--fw-semibold) var(--text-sm)/1.2 var(--font-mono);color:var(--text-strong)">{stepWords(steps.t)}{steps.last ? ' (latest)' : ''}</strong>
    <Button variant="quiet" size="sm" disabled={!steps.next} onclick={() => onpatch({ t: steps.next })} aria-label={steps.next ? `Next step: ${stepWords(steps.next)}` : 'No step after this one'}>
      {steps.next ? stepWords(steps.next) : 'last step'}<Icon name="ui-next" size={14} />
    </Button>
    <Button variant="quiet" size="sm" disabled={t === null} onclick={() => onpatch({ t: null })}>Latest</Button>
    {#if steps.spacing}<span style="font:var(--type-small);color:var(--text-body)">{steps.spacing} record</span>{/if}
  </div>
{/if}
{#if place && ready}
  <om-timebar bind:this={bar} style="display:block"></om-timebar>
{:else if !place}
  <p style="margin:0;font:var(--type-small);color:var(--text-body)">Pick a place on the map for its record of {ind.short} under it.</p>
{/if}
