<script lang="ts">
  // the Report's one date: the bar above its charts that says the shared time cursor's date once (every chart says only its
  // own value there, cursorState.svelte.ts and CursorLayer.svelte), whether it is pinned (the hash's `t`, which the Map reads
  // too); Clear unpins (and leaves the focus on the bar). it stays at the top of the screen while the report scrolls; how to
  // move the date is said once above it, so the bar stays one line on a phone. a pin or an unpin is said to a screen reader;
  // the date under the pointer is not (the focused chart's slider says its own).
  import { Button } from '@marinebon/ui'
  import { cursorLabel, sameCursor } from '../cursor.ts'
  import type { SharedCursor } from '../cursorState.svelte.ts'

  let { cur, hintId }: { cur: SharedCursor; hintId: string } = $props()

  const shown = $derived(cur.shown)
  const pinnedShown = $derived(!!shown && sameCursor(shown, cur.pinned))
  let bar: HTMLElement | undefined = $state()
</script>

<p class="hint om-note-s" id={hintId}>Point at a chart (or Tab to it, then ← →) to read every chart at that date; click, tap or Enter pins it to the link, Esc or Clear unpins.</p>
<div class="cb" role="group" aria-label="The date on every chart" tabindex="-1" bind:this={bar}>
  <p class="now">
    <span class="mbon-label">{pinnedShown ? 'Pinned' : 'Date'}</span>
    {#if shown}<strong>{cursorLabel(shown)}</strong> <span class="om-note">on every chart, or the nearest period of each</span>{:else}<span class="om-note">none chosen</span>{/if}
  </p>
  {#if cur.pinned}
    <Button variant="quiet" size="sm" onclick={() => { cur.pin(null); bar?.focus() }}>Clear the date</Button>
  {/if}
  <p class="mbon-sr-only" aria-live="polite">{cur.pinned ? `Date pinned at ${cursorLabel(cur.pinned)}.` : 'No date pinned.'}</p>
</div>

<style>
  .cb {
    position: sticky; top: 0; z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-3);
    padding: var(--space-2) var(--space-3); background: var(--overlay-bg); border: 1px solid var(--overlay-border); border-radius: var(--radius-md); box-shadow: var(--overlay-shadow);
  }
  .now { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-2); min-width: 0; }
  strong { font: var(--fw-bold) var(--text-lg) / 1.1 var(--font-display); color: var(--text-strong); font-variant-numeric: tabular-nums; }
  .hint { margin-bottom: calc(-1 * var(--space-2)); }
  @media (max-width: 640px) { .now .om-note { display: none; } }
  @media print { .cb { position: static; box-shadow: none; } .cb :global(button), .hint { display: none; } }
</style>
