/// <reference types="svelte" />
/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** the storage host (@oceanmetrics/catalog/storage): storage | s3 | preview | an https url; default the package's */
  readonly VITE_OM_STORAGE?: string
  /** the GA4 measurement id (the repository variable VITE_GA_ID); unset = no analytics */
  readonly VITE_GA_ID?: string
}

// the colour scale (@oceanmetrics/map/ramp, map 0.5.0), a custom element: its attributes as Svelte sees them
declare namespace svelteHTML {
  interface IntrinsicElements {
    'om-ramp': import('svelte/elements').HTMLAttributes<HTMLElement> & {
      colors?: string; min?: number; max?: number; units?: string; ticks?: string | number; palette?: string; 'default-palette'?: string
      palettes?: string; 'no-reverse'?: string; choose?: string; quiet?: boolean | string; marker?: number; 'marker-label'?: string; label?: string
      onpalettechange?: (e: CustomEvent<{ palette: string }>) => void
      /** the colour scale in the bar's chooser (map 0.10.0) */
      'scale-modes'?: string; scale?: string; 'scale-context'?: string; 'scale-note'?: string
      onscalechange?: (e: CustomEvent<{ scale: string | null }>) => void
      onchooseropen?: (e: Event) => void
    }
  }
}
