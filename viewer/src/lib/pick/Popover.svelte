<script lang="ts">
  // the shell of the two pickers: a button that states the selection, and the panel it opens (a popover under the button on
  // a wide screen, a full-width sheet at 600 px and below). Esc closes it and focus returns to the button; Tab stays inside
  // while it is open (through a custom element's shadow tree too: the place picker's <om-place-picker>); a click outside closes
  // it. the panel's content is the caller's, and loaded only on the first open.
  import { tick } from 'svelte'
  import { Button } from '@marinebon/ui'
  import type { Snippet } from 'svelte'
  import { Icon } from '../../../../src/icons/index.ts'
  import type { IconName } from '../../../../src/icons/index.ts'

  interface Props {
    /** what the button says: the selection */
    label: string
    /** the small word above the button and the panel's name ("Places") */
    kicker: string
    icon: IconName
    /** no small word above the button (it names the panel only): the Matrix's key */
    bare?: boolean
    /** the panel under the button's right edge (a button at the end of a row) */
    end?: boolean
    /** called when the panel opens (the caller loads its content then) */
    onopen?: () => void
    /** a wider and taller panel (the place picker: its table beside a map) */
    wide?: boolean
    children: Snippet<[() => void]>
  }
  let { label, kicker, icon, bare = false, end = false, onopen, wide = false, children }: Props = $props()

  let open = $state(false)
  let host = $state<HTMLDivElement>()
  const trigger = () => host?.querySelector<HTMLButtonElement>('button.trig')
  let panel = $state<HTMLDivElement>()

  const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]'
  /** the focus as deep as it goes (inside a custom element's shadow root) */
  const deepActive = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a }
  /** the panel's tab stops in the order Tab visits them: the flat tree, shadow roots and slots followed */
  function focusables(): HTMLElement[] {
    const out: HTMLElement[] = []
    const at = deepActive()
    const visit = (n: Element) => {
      if (n instanceof HTMLSlotElement) { for (const a of n.assignedElements({ flatten: true })) visit(a); return }
      if (n instanceof HTMLElement && n.matches(TABBABLE) && n.tabIndex >= 0 && (n === at || (typeof n.checkVisibility === 'function' ? n.checkVisibility() : n.offsetParent !== null))) out.push(n)
      for (const k of n.shadowRoot ? n.shadowRoot.children : n.children) visit(k)
    }
    for (const k of panel?.children ?? []) visit(k)
    return out
  }

  async function toggle() {
    open = !open
    if (!open) return
    onopen?.()
    await tick()
    ;(panel?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[0])?.focus()
  }
  function close() {
    open = false
    trigger()?.focus()
  }
  /** open the panel (the Map's "another indicator" opens the metric picker of the Select section) */
  export function show() { setTimeout(() => { if (!open) void toggle() }, 0) }
  function onkey(e: KeyboardEvent) {
    if (!open) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') {
      const f = focusables()
      if (!f.length) return
      const first = f[0], last = f[f.length - 1], at = deepActive()
      if (e.shiftKey && (at === first || !panel?.contains(document.activeElement))) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (at === last || !panel?.contains(document.activeElement))) { e.preventDefault(); first.focus() }
    }
  }
  function onclick(e: MouseEvent) {
    const t = e.target as Node
    if (open && panel && !panel.contains(t) && !trigger()?.contains(t)) open = false
  }
</script>

<svelte:window onkeydown={onkey} {onclick} />

<div class="pk" class:end bind:this={host}>
  {#if !bare}<span class="mbon-label">{kicker}</span>{/if}
  <Button variant="quiet" size="sm" class="trig" aria-haspopup="dialog" aria-expanded={open} pressed={open} onclick={toggle}>
    <Icon name={icon} size={16} /><span class="val">{label}</span><Icon name="ui-expand" size={14} />
  </Button>
  {#if open}
    <div bind:this={panel} class="pop" role="dialog" aria-label={kicker} style:--pop-w={wide ? '64rem' : null} style:--pop-h={wide ? '48rem' : null}>
      <div class="hd">
        <span class="mbon-label">{kicker}</span>
        <Button variant="quiet" size="sm" onclick={close}>Done</Button>
      </div>
      <div class="body">{@render children(close)}</div>
    </div>
  {/if}
</div>

<style>
  .pk { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: var(--space-2); min-width: 0; max-width: 100%; }
  .pk :global(.trig) { max-width: 100%; min-width: 0; justify-content: flex-start; text-align: left; }
  .pk :global(.trig svg) { flex: none; }
  .val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pop {
    position: absolute; z-index: 40; top: calc(100% + var(--space-1)); left: 0; display: grid; grid-template-rows: auto minmax(0, 1fr);
    width: min(var(--pop-w, 34rem), calc(100vw - 2 * var(--space-4))); max-height: min(var(--pop-h, 34rem), 72dvh); background: var(--overlay-bg);
    border: 1px solid var(--overlay-border); border-radius: var(--radius-md); box-shadow: var(--overlay-shadow);
  }
  @media (min-width: 601px) { .end .pop { left: auto; right: 0; } }
  .hd { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) var(--space-3); }
  .body { display: grid; gap: var(--space-3); align-content: start; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: var(--space-3); }
  /* what the panels hold (PlacePanel, IndicatorPanel, PickSearch): the panel's body is their grid */
  .pop :global(.pc) { display: contents; }
  .pop :global(.search) { display: flex; align-items: center; gap: var(--space-2); height: 2rem; padding: 0 var(--space-3); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--control-bg); color: var(--text-body); }
  .pop :global(.search:focus-within) { border-color: var(--accent); }
  .pop :global(.search input) { flex: 1; min-width: 0; border: 0; background: none; outline: none; font: var(--type-small); color: var(--text-strong); }
  @media (max-width: 600px) {
    /* a phone: the small word beside its button, not above it */
    .pk:not(.end) { grid-template-columns: 4.5rem minmax(0, 1fr); align-items: center; }
    .pop { position: fixed; z-index: 40; inset: auto 0 0 0; width: auto; max-height: 85dvh; border-radius: var(--radius-md) var(--radius-md) 0 0; }
  }
</style>
