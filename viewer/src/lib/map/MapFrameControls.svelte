<script lang="ts">
  // the buttons on the map frame: Flat / Globe (the hash's `proj`), Full screen and, where the view gives `oncopy`, Copy
  // picture (the map with its legend and credit: picture.ts). full screen goes to `target`, the
  // wrapper that holds the map AND its legend (not MapLibre's FullscreenControl, which takes the canvas alone); where the
  // element API is missing (iPhone Safari) the wrapper is expanded to a fixed, full-viewport box instead. Esc and the
  // button leave; the map follows its box (MapCanvas observes it), and focus stays on the button.
  import { onDestroy } from 'svelte'
  import { Icon } from '../../../../src/icons/index.ts'
  import { afterChange, enterFull, escLeaves, exitFull, fullLabel, PROJ_CHOICES } from './frame.ts'
  import type { FullMode, Proj } from './frame.ts'

  interface Props {
    /** the element that goes full screen */
    target: HTMLElement | undefined
    proj: Proj
    onproj: (p: Proj) => void
    mode: FullMode
    /** Copy picture: the view makes the picture (and saves it where the browser cannot copy one) */
    oncopy?: () => void
    /** what the map waits on, under the buttons: the words read out (`said`), what is shown (with the seconds), a spinner while `busy` */
    wait?: { said: string; shown: string; busy: boolean } | null
  }
  let { target, proj, onproj, mode = $bindable('off'), oncopy, wait = null }: Props = $props()

  let button = $state<HTMLButtonElement>()

  async function toggle() {
    if (!target) return
    if (mode === 'off') mode = await enterFull(target, document)
    else {
      await exitFull(document, mode)
      mode = 'off'
    }
    button?.focus()
  }
  function onchange() {
    const next = target ? afterChange(mode, target, document) : mode
    if (next !== mode) { mode = next; button?.focus() }
  }
  function onkey(e: KeyboardEvent) {
    if (escLeaves(mode, e.key)) { e.stopPropagation(); mode = 'off'; button?.focus() }
  }
  // the expanded box covers the page: keep the page behind it from scrolling
  $effect(() => {
    const root = document.documentElement
    if (mode !== 'expanded') return
    const was = root.style.overflow
    root.style.overflow = 'hidden'
    return () => { root.style.overflow = was }
  })
  onDestroy(() => { if (mode === 'native') void exitFull(document, mode) })
</script>

<svelte:document onfullscreenchange={onchange} onkeydown={onkey} />

<div class="fc">
  <div class="seg" role="group" aria-label="Map projection">
    {#each PROJ_CHOICES as c (c.label)}
      <button type="button" aria-pressed={proj === c.proj} onclick={() => onproj(c.proj)}>
        {#if c.proj === 'globe'}<Icon name="ui-globe" size={16} />{/if}{c.label}
      </button>
    {/each}
  </div>
  <button type="button" class="full" bind:this={button} onclick={toggle}>
    <Icon name={mode === 'off' ? 'ui-fullscreen' : 'ui-fullscreen-exit'} size={16} />{fullLabel(mode)}
  </button>
  {#if oncopy}<button type="button" class="copy" onclick={oncopy} title="the map with its legend and credit, as a picture"><Icon name="ui-copy" size={16} />Copy picture</button>{/if}
  <!-- the line flows under the buttons however they wrap; the live region reads the words, never the ticking seconds -->
  <div class="row" role="status" aria-live="polite">
    {#if wait}<p class="wait">{#if wait.busy}<span class="spin" aria-hidden="true"></span>{/if}<span aria-hidden="true">{wait.shown}</span><span class="mbon-sr-only">{wait.said}</span></p>{/if}
  </div>
</div>

<style>
  .fc { position: absolute; z-index: 3; top: var(--space-2); left: var(--space-2); display: flex; flex-wrap: wrap; gap: var(--space-2); max-width: calc(100% - 3.5rem); pointer-events: none; }
  .fc > * { pointer-events: auto; }
  .seg { display: inline-flex; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); overflow: hidden; box-shadow: var(--shadow-sm); }
  button {
    display: inline-flex; align-items: center; gap: var(--space-1); height: 2rem; padding: 0 var(--space-3); border: 0; cursor: pointer;
    background: var(--pane-bg); color: var(--text-strong); font: var(--fw-semibold) var(--text-sm) / 1 var(--font-sans); white-space: nowrap;
  }
  .full, .copy { border: 1px solid var(--border-strong); border-radius: var(--radius-sm); box-shadow: var(--shadow-sm); }
  button:hover { background: var(--control-hover); }
  .seg button + button { border-left: 1px solid var(--border-strong); }
  .seg button[aria-pressed='true'] { background: var(--selected-bg); box-shadow: inset 0 -2px 0 var(--accent); }
  button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
  button :global(svg) { flex: none; }
  .row { flex-basis: 100%; pointer-events: none !important; }
  .wait {
    display: inline-flex; align-items: center; gap: var(--space-2); max-width: 100%; margin: 0; padding: var(--space-1) var(--space-3);
    background: var(--overlay-bg); border: 1px solid var(--overlay-border); border-radius: var(--radius-sm); box-shadow: var(--overlay-shadow);
    font: var(--type-small); color: var(--text-strong);
  }
  .spin { flex: none; width: 0.85rem; height: 0.85rem; border-radius: 50%; border: 2px solid var(--border-strong); border-top-color: var(--brand); animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
</style>
