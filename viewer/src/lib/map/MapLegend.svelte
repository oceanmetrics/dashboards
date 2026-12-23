<script lang="ts">
  // the key to the colours: one row per class with its swatch, its words and (status, trend) its glyph, the places in
  // it, and the outline that means "no value". it reads without colour: the words and glyphs say everything the
  // swatch says. under it the layer: its colours (a click or a tap opens <om-ramp>'s own chooser: the palettes, Reversed and the colour scale, whose state is scaleState.ts, a lazy chunk), the scale held, its line, a Retry when its slice failed (and another layer to show instead, when one can stand in), the cells sliced (in all and per place), and the
  // cell under the pointer.
  import { untrack } from 'svelte'
  import { Button } from '@marinebon/ui'
  import { Icon } from '../../../../src/icons/index.ts'
  import { MODE_LABELS } from './classes.ts'
  import type { MapModel } from './classes.ts'
  import type { ScaleProps, ScaleState, ScaleView } from './scaleState.ts'

  interface Props {
    model: MapModel
    /** the unit, for value legends that name it in their title */
    unit?: string
    /** the line of the layer under the map (its title, period and source), or nothing */
    layer?: string
    /** the layer's colour ramp, low to high (its numbers are in the layer line too) */
    ramp?: { min: number; max: number; colors: string[] } | null
    rampUnit?: string | null
    /** the palette chosen ('' = the layer's own), the layer's own, and those its server draws (Copernicus Marine's tiles) */
    palette?: string
    ownPalette?: string
    palettes?: readonly string[] | null
    /** set when the palette can be chosen (a click on the scale): the choice, '' for the layer's own */
    onpalette?: ((id: string) => void) | null
    /** the cells sliced, in one line (gridLayer.ts `cellCountLine`), and per place (`cellRows`) */
    counts?: string | null
    rows?: { id: string; name: string; cells: string; boundary: string }[]
    /** the cell under the pointer or the last tap, in one line (gridLayer.ts `cellReadout`) */
    cell?: string
    /** set when the slice failed: asks for it again */
    onretry?: (() => void) | null
    /** set when another layer can stand in for a failed one (startLayer.ts `fallbackLayer`): its button */
    alt?: { label: string; onclick: () => void } | null
    /** the layer's colour scale: what its state reads (MapView `scaleProps`); null for none */
    scale?: ScaleProps | null
    /** a colour scale chosen in the chooser: the hash's `scale` (null: this day, or the tiles' own range) */
    onscale?: ((value: string | null) => void) | null
  }
  let { model, unit = '', layer = '', ramp = null, rampUnit = '', palette = '', ownPalette = '', palettes = null, onpalette = null, counts = null, rows = [], cell = '', onretry = null, alt = null, scale = null, onscale = null }: Props = $props()
  // the scale is @oceanmetrics/map's <om-ramp> (as on the places pages and the Atlas), defined by a chunk of its own
  $effect(() => { if (ramp) import('@oceanmetrics/map/ramp/define').catch(() => {}) })
  const none = $derived(model.items.filter(i => i.k == null).length)
  // the colour scale's state: plain TS from its own chunk, made once there is a layer with a scale, then handed each change; its
  // view goes to <om-ramp> (scale-modes, scale, scale-context, scale-note), a choice comes back as `scalechange`
  let st = $state.raw<ScaleState | null>(null)
  let sv = $state.raw<ScaleView | null>(null)
  const hasScale = $derived(!!scale)
  $effect(() => {
    if (!hasScale) return
    let live = true
    let made: ScaleState | null = null
    import('./scaleState.ts').then(m => { if (live) { made = m.scaleState(untrack(() => scale!), v => { if (live) sv = v }); st = made } }, () => {})
    return () => { live = false; made?.destroy(); st = null; sv = null }
  })
  $effect(() => { const s = scale; if (st && s) st.update(s) })
</script>

<section class="legend" aria-labelledby="map-legend-h">
  <h2 id="map-legend-h" class="mbon-label">Legend · {MODE_LABELS[model.color]}{model.color === 'value' && unit ? ` (${unit})` : ''}</h2>
  <ul>
    {#each model.legend as l (l.k)}
      <li class:empty={l.count === 0}>
        <span class="sw" style:background="var({l.token})" aria-hidden="true"></span>
        {#if l.glyph}<Icon name={l.glyph} size={18} />{/if}
        <span class="w">{l.label}</span>
        <span class="n">{l.count}</span>
      </li>
    {/each}
    <li class:empty={none === 0}>
      <span class="sw none" style:border-color="var({model.none})" aria-hidden="true"></span>
      <span class="w">{model.noneLabel}</span>
      <span class="n">{none}</span>
    </li>
  </ul>
  {#if model.color === 'status' || model.color === 'trend'}
    <p class="note">Relative to each place’s own record, not better or worse.</p>
  {/if}
  {#if ramp}
    <!-- the layer's colours, low and high at ticks under the ends; with a palette to choose, a click opens the palettes -->
    <om-ramp class="ramp" label="Layer colours" colors={ramp.colors.join(',')} min={ramp.min} max={ramp.max} units={rampUnit ?? ''}
      choose={onpalette ? '' : undefined} palette={palette} default-palette={ownPalette} palettes={palettes?.join(',') ?? ''}
      scale-modes={scale && sv ? sv.modes.join(' ') : ''} scale={sv?.value ?? ''} scale-context={sv ? JSON.stringify(sv.context) : ''} scale-note={sv?.note ?? ''}
      onpalettechange={(e: CustomEvent<{ palette: string }>) => onpalette?.(e.detail.palette)}
      onscalechange={(e: CustomEvent<{ scale: string | null }>) => onscale?.(e.detail.scale)} onchooseropen={() => st?.open()}></om-ramp>
  {/if}
  {#if scale && sv?.line}<p class="note" aria-live="polite">{sv.line}</p>{/if}
  {#if layer}<p class="note">{layer}</p>{/if}
  {#if onretry || alt}
    <p class="retry">
      {#if onretry}<Button variant={alt ? 'quiet' : 'primary'} size="sm" onclick={onretry}>Retry</Button>{/if}
      {#if alt}<Button variant="primary" size="sm" onclick={alt.onclick}>{alt.label}</Button>{/if}
      {#if onretry && !alt}<span class="note">asks the server for the slice that failed again</span>{/if}
    </p>
  {/if}
  {#if counts}<p class="note">{counts}</p>{/if}
  {#if rows.length}
    <details class="cells">
      <summary class="note">Cells per place</summary>
      <table>
        <thead><tr><th scope="col">place</th><th scope="col">cells</th><th scope="col">on the boundary</th></tr></thead>
        <tbody>{#each rows as r (r.id)}<tr><th scope="row">{r.name}</th><td>{r.cells}</td><td>{r.boundary}</td></tr>{/each}</tbody>
      </table>
    </details>
  {/if}
  {#if cell}<p class="note cell">{cell}</p>{/if}
</section>

<style>
  .legend { display: grid; gap: var(--space-2); }
  h2 { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
  li { display: flex; align-items: center; gap: var(--space-2); font: var(--type-small); color: var(--text-body); min-width: 0; }
  li :global(svg) { color: var(--text-strong); flex: none; }
  .sw { flex: none; width: 1.25rem; height: 1rem; border-radius: 2px; border: 1px solid var(--border-strong); }
  .sw.none { background: transparent; border-width: 2px; }
  .w { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--text-strong); }
  .n { flex: none; font-variant-numeric: tabular-nums; color: var(--text-body); }
  .empty .w, .empty .n { color: var(--text-body); }
  .ramp { display: block; font: var(--text-xs) / 1.2 var(--font-mono); }
  .note { margin: 0; font: var(--type-small); color: var(--text-body); overflow-wrap: anywhere; }
  .cell { color: var(--text-strong); font-variant-numeric: tabular-nums; }
  .retry { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin: 0; }
  .cells summary { cursor: pointer; }
  .cells table { width: 100%; border-collapse: collapse; font: var(--type-small); color: var(--text-body); font-variant-numeric: tabular-nums; }
  .cells th, .cells td { padding: 2px var(--space-1); text-align: right; border-bottom: 1px solid var(--border); }
  .cells th[scope='row'], .cells thead th:first-child { text-align: left; font-weight: normal; color: var(--text-strong); overflow-wrap: anywhere; }
</style>
