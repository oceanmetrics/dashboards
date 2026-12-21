<script lang="ts">
  // the one place picker: a button that states the selection and the panel it opens (PlacePanel: `<om-place-picker>` of
  // `@oceanmetrics/places-ui`, loaded on the first open). modes: `multi` (the Select section above Matrix, Map and Report: place
  // sets, whole collections and places of the whole gazetteer, computed or not), `place` (Place view: one place; choosing hands it
  // back and the caller navigates).
  import Popover from './Popover.svelte'
  import type { Layers, PlaceSet } from '../data.ts'
  import type { CoverageIndex, Place } from '../matrix.ts'
  import type { PlaceSel } from '../selection.ts'
  import type { PickMode } from './places.ts'

  interface Props {
    mode: PickMode
    idx: CoverageIndex
    /** every place the selection can name: the computed ones, and the gazetteer's once read */
    universe: Place[]
    layers: Layers
    /** what the button says */
    label: string
    /** multi: the selection's place rules, and the way to set them */
    sel?: PlaceSel
    onselect?: (sel: PlaceSel) => void
    /** multi: the groups the Map draws, marked in the picker */
    drawn?: string[]
    /** place: the current place id */
    current?: string | null
    /** place: a choice */
    onchoose?: (c: { coll: string; placeId: string | null }) => void
    kicker?: string
    /** the place sets offered above the collections (multi only) */
    sets?: PlaceSet[]
    /** the gazetteer's places are read, and the way to ask for them (the first time the picker reads its places index) */
    gazetteer?: boolean
    ongazetteer?: () => void
  }
  let { mode, idx, universe, layers, label, sel, onselect, drawn = [], current = null, onchoose, kicker = mode === 'place' ? 'Place' : 'Places', sets = [], gazetteer = false, ongazetteer }: Props = $props()

  // the panel is its own chunk: nothing of it is fetched until the button is first pressed
  let Panel = $state.raw<typeof import('./PlacePanel.svelte').default | null>(null)
  const load = () => { if (!Panel) import('./PlacePanel.svelte').then(m => { Panel = m.default }) }
</script>

<Popover {label} {kicker} icon="view-place" onopen={load} wide>
  {#snippet children(close)}
    {#if Panel}
      <Panel {mode} {idx} {universe} {layers} {sets} {sel} {onselect} {drawn} {current} {onchoose} {gazetteer} {ongazetteer} {close} />
    {:else}
      <p role="status">Loading the places…</p>
    {/if}
  {/snippet}
</Popover>
