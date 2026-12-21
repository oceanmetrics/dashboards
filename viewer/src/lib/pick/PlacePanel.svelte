<script lang="ts">
  // the place picker's panel: `@oceanmetrics/places-ui`'s `<om-place-picker>` (registered here, so the element loads with the
  // panel, on the first open): the gazetteer's collections by theme, one search over places and collections, a collection's
  // places as a table beside a map (PickerMap.svelte in its `map` slot, loaded the first time a collection's places are shown).
  // multi (the Select section): the place sets above it as ticks of their own (the element has none), and the selection's
  // rules as its entries (placeEntries.ts: a whole collection is `coll:<slug>`, one chip; `choose-all="collection"`), the
  // Map's groups marked `drawn`. place (the Place view): the collections with a computed place, and a choice is handed back
  // (the caller navigates). the element keeps no selection of its own: every change is cancelled and comes back as rules.
  import { onMount } from 'svelte'
  import '@oceanmetrics/places-ui/define'
  import type { OmPlacePicker, PickBounds, PlacePickerChangeDetail, PlacePickerViewDetail } from '@oceanmetrics/places-ui'
  import { canonicalColl, expandPlaces } from '@oceanmetrics/catalog/report'
  import type { Layers, PlaceSet } from '../data.ts'
  import { computedOf, ROW_CAP } from '../matrix.ts'
  import type { CoverageIndex, Place } from '../matrix.ts'
  import type { PlaceSel } from '../selection.ts'
  import { store } from '../../../../src/storage.ts'
  import { placeGroups, placeSetInfos } from './places.ts'
  import type { PickMode } from './places.ts'
  import { applyPickerChange, pickerValue, setCheck, toggleSetRule } from './placeEntries.ts'

  interface Props {
    mode: PickMode
    idx: CoverageIndex
    universe: Place[]
    layers: Layers
    sets?: PlaceSet[]
    /** multi: the selection's place rules, and the way to set them */
    sel?: PlaceSel
    onselect?: (sel: PlaceSel) => void
    /** multi: the groups the Map draws (marked in the picker) */
    drawn?: string[]
    current: string | null
    onchoose?: (c: { coll: string; placeId: string | null }) => void
    gazetteer: boolean
    ongazetteer?: () => void
    close: () => void
  }
  let { mode, idx, universe, layers, sets = [], sel, onselect, drawn = [], current, onchoose, gazetteer, ongazetteer, close }: Props = $props()

  const multi = $derived(mode === 'multi')
  let el = $state<OmPlacePicker>()
  const chosenPlaces = $derived(multi && sel ? expandPlaces(sel, universe, sets) : [])
  const chosen = $derived(new Set(chosenPlaces.map(p => p.id)))
  const entries = $derived(multi && sel ? pickerValue(sel, universe, sets) : [])
  const setInfos = $derived(multi ? placeSetInfos(sets, placeGroups(universe, idx, layers, { all: true, gazetteer })) : [])
  // the chooser's start entry: the selection's first group (its first rule's), the current place's in the Place view
  const firstGroup = (s: PlaceSel) => {
    for (const r of s.include) {
      if (r.startsWith('coll:')) return r.slice(5)
      if (r.startsWith('set:')) { const g = sets.find(x => `set:${x.id}` === r)?.groups[0]; if (g) return g }
    }
    return chosenPlaces[0]?.coll
  }
  const start = $derived(canonicalColl((multi ? (sel ? firstGroup(sel) : undefined) : idx.places.find(p => p.id === current)?.coll) ?? 'noaa_sanctuaries'))
  // offered when the gazetteer's list cannot be read: that group, as layers.json has it
  const fallback = $derived({ slug: start, title: layers[start]?.title, n: layers[start]?.n ?? undefined, geom_type: layers[start]?.geom ?? undefined })
  // the place view offers the groups with a computed place
  const offered = $derived(multi ? null : [...new Set(idx.colls.map(canonicalColl))].join(','))

  // the selection as the element's entries (no event): again after every change of the rules
  $effect(() => { if (el && multi) el.value = entries })

  let mapOn = $state(false)
  let bounds = $state.raw<PickBounds | null>(null)
  let PickerMap = $state.raw<typeof import('./PickerMap.svelte').default | null>(null)

  function onChange(e: Event) {
    const d = (e as CustomEvent<PlacePickerChangeDetail>).detail
    e.preventDefault()
    if (!multi) {
      const p = d.places.find(x => d.added.includes(x.id))
      if (p) { onchoose?.({ coll: p.collection ?? '', placeId: p.id }); close() }
      return
    }
    if (!sel) return
    const next = applyPickerChange(sel, d, universe, sets)
    if (el) el.value = pickerValue(next, universe, sets)
    onselect?.(next)
  }
  function onView(e: Event) {
    const d = (e as CustomEvent<PlacePickerViewDetail>).detail
    // the element reads the places index now: the selection's universe takes the gazetteer's places too
    if (multi && d.view !== 'chooser' && !gazetteer) ongazetteer?.()
    if (d.view !== 'places') return
    // the box of the collection shown, for a map made after it (the binding frames the next ones itself)
    bounds = d.bounds ?? bounds
    if (!mapOn) {
      mapOn = true
      import('./PickerMap.svelte').then(m => { PickerMap = m.default })
    }
  }
  function tickSet(ref: string, on: boolean) {
    if (sel) onselect?.(toggleSetRule(sel, universe, ref, on, sets))
  }

  onMount(() => {
    const picker = el
    if (!picker) return
    picker.addEventListener('om-place-picker-change', onChange)
    picker.addEventListener('om-place-picker-view', onView)
    // the panel arrives after the button was pressed (it is loaded on the first open): the picker takes the focus now, on its start entry
    picker.focus()
    return () => {
      picker.removeEventListener('om-place-picker-change', onChange)
      picker.removeEventListener('om-place-picker-view', onView)
    }
  })
</script>

{#if multi && setInfos.length}
  <fieldset class="sets om-stack-s" style="border:0;margin:0;padding:0;min-width:0">
    <legend class="mbon-label" style="padding:0;margin-bottom:var(--space-1)">Place sets</legend>
    {#each setInfos as s (s.ref)}
      {@const st = setCheck(s, chosen)}
      <label class="om-note" style="display:flex;gap:var(--space-2);align-items:baseline" title={s.note ?? undefined}>
        <input type="checkbox" checked={st === 'checked'} indeterminate={st === 'mixed'} onchange={e => tickSet(s.ref, e.currentTarget.checked)} />
        <span><strong style="color:var(--text-strong)">{s.title}</strong>: {s.desc} ({computedOf(s.computed, s.total)} computed)</span>
      </label>
    {/each}
  </fieldset>
{/if}
<om-place-picker bind:this={el} base={store('gazetteer/')} label="Search places by name or id" max={multi ? String(ROW_CAP) : '1'}
  choose-all={multi ? 'collection' : 'places'} collections={offered} focus-slug={start} drawn={multi ? drawn.join(',') : null} drawn-label="on the map"
  {fallback} style="display:block;--om-place-picker-height:min(36rem, 62dvh);--om-place-picker-font:inherit">
  <div slot="map" style="width:100%;height:100%">
    <!-- the map's pane, by a nested style (inserted as it is: no stylesheet of its own, the CSS outside the map is at its budget).
         beside the table it keeps its own height and stays in view while the table scrolls (the element's places pane takes the
         table's height); on a phone it is a band above the table -->
    <style>
      om-place-picker::part(map) { height: min(12rem, 28dvh) }
      @media (min-width: 601px) { om-place-picker::part(map) { position: sticky; top: 0; align-self: start; height: min(22rem, 34dvh) } }
    </style>
    {#if mapOn && PickerMap && el}<PickerMap picker={el} {bounds} />{/if}
  </div>
</om-place-picker>
{#if multi}
  <p class="om-note">Every area collection of the gazetteer is offered, computed or not: a place with no value yet shows empty cells you can compute or ask for. "All" chooses a whole collection as one entry. Lines and points (cables, stations) are not offered.</p>
{/if}
