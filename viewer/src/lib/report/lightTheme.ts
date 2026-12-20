// the light theme's colours as plain values, for files that carry no stylesheet (the SanctuaryWatch figures, the report
// export): each token is read from a hidden element that carries data-theme="light" and normalised to `#rrggbb` by a canvas.
// browser only. the hex values themselves live in brand/themes only.
import { PALETTE_TOKENS } from './figureSvg.ts'
import type { FigurePalette } from './figureSvg.ts'
import type { ExportTheme } from '../../../../src/report/export/doc.ts'

const hexOf = (value: string): string => {
  const g = document.createElement('canvas').getContext('2d')
  if (!g) return value
  g.fillStyle = 'black'
  g.fillStyle = value
  return g.fillStyle
}

/** the export theme's token for each of its colours and fonts */
export const EXPORT_TOKENS: Record<keyof ExportTheme, string> = {
  text: '--text-body', strong: '--text-strong', muted: '--text-muted', rule: '--divider', tint: '--bg-tint', accent: '--link',
  surface: '--bg-surface', font: '--font-sans', fontDisplay: '--font-display', fontMono: '--font-mono',
}

/** the values of `tokens` under the light theme: colours as hex, a token named in `fonts` as the font stack it holds */
export function readLight<K extends string>(tokens: Record<K, string>, fonts: readonly NoInfer<K>[], fallbackFont = 'sans-serif'): Record<K, string> {
  const probe = document.createElement('div')
  probe.dataset.theme = 'light'
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  try {
    const cs = getComputedStyle(probe)
    const get = (t: string) => cs.getPropertyValue(t).trim()
    return Object.fromEntries((Object.entries(tokens) as [K, string][]).map(([k, t]) => [k, fonts.includes(k) ? get(t) || fallbackFont : hexOf(get(t))])) as Record<K, string>
  } finally {
    probe.remove()
  }
}

/** the figure palette (figureSvg.ts) of the light theme */
export const lightPalette = (): FigurePalette => readLight(PALETTE_TOKENS, ['font'], 'monospace')

/** the export theme (src/report/export/doc.ts) of the light theme */
export const lightExportTheme = (): ExportTheme => readLight(EXPORT_TOKENS, ['font', 'fontDisplay', 'fontMono'])
