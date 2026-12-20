// a small synthetic ReportDoc and theme for the exporters' tests (no real place, no real data). the theme's colours are
// written without the '#' (docx.ts takes either): hex literals live in the theme files only (brand/icons.test.ts)
import type { ExportTheme, ReportDoc } from './doc.ts'
import { cellKey } from './doc.ts'

export const THEME: ExportTheme = {
  text: '111111', strong: '222222', muted: '333333', rule: '444444', tint: '555555', accent: '666666', surface: 'fefefe',
  font: 'T-FONT, sans-serif', fontDisplay: 'T-DISPLAY, serif', fontMono: 'T-MONO, monospace',
}

export const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" width="40" height="20"><rect width="40" height="20" fill="white"/></svg>'
export const PNG = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), width: 40, height: 20 }

/** two places, three indicators in two groups, one section per place, one figure without an image */
export function docFixture(o: Partial<ReportDoc> = {}): ReportDoc {
  const fig = (place: string, placeId: string, indicator: string, indicatorId: string, image = true) => ({
    place, placeId, indicator, indicatorId, value: '1.5 °C (2024)', status: 'above its own record', trend: 'trend up',
    sentence: `${indicator} at ${place} was above.`, alt: `Time series of ${indicator} at ${place}.`, citation: `Cite ${indicatorId} at ${placeId}.`,
    image: image ? { svg: SVG, width: 40, height: 20, png: PNG } : null, ...(image ? {} : { note: 'A categorical record.' }),
  })
  return {
    title: 'Reef <watch> & "friends"',
    made: '2026-12-20',
    permalink: 'https://example.org/app/#view=report&pi=X:A,X:B&title=Reef',
    reportId: 'abc123def456',
    manifestVersion: '2026.12.01',
    summary: '2 places × 3 indicators · Cards · iea-sd',
    layout: 'Cards',
    caption: "Statuses are relative to each place's own record, not better or worse.",
    source: 'Test App',
    rows: 'indicators',
    places: [{ id: 'X:A', name: 'Alpha Bay', group: 'Group One' }, { id: 'X:B', name: 'Bravo Reef', group: 'Group One' }],
    groups: [
      { label: 'Water quality', indicators: [
        { id: 'sst', title: 'Sea surface temperature', unit: '°C', provider: 'Prov A', licence: 'CC BY 4.0', citation: 'Prov A (2020).', method: 'Method words.' },
        { id: 'chl', title: 'Chlorophyll', unit: 'mg m-3', provider: 'Prov B', licence: 'values CC BY 4.0; source data under the provider\'s own terms', citation: 'Prov B (2021).', method: 'Other words.' },
      ] },
      { label: 'Habitat', indicators: [{ id: 'cls', title: 'Cover classes', unit: '', provider: 'Prov C', licence: 'not stated', citation: 'Each figure carries its own citation.', method: 'Values.' }] },
    ],
    cells: {
      [cellKey('X:A', 'sst')]: { value: '1.5 °C (2024)', status: 'above its own record', trend: 'trend up' },
      [cellKey('X:B', 'sst')]: { value: '2.5 °C (2024)', status: 'within its own record', trend: '' },
      [cellKey('X:A', 'chl')]: { value: 'not computed yet', status: '', trend: '' },
    },
    sections: [
      { title: 'Alpha Bay', figures: [fig('Alpha Bay', 'X:A', 'Sea surface temperature', 'sst'), fig('Alpha Bay', 'X:A', 'Cover classes', 'cls', false)] },
      { title: 'Bravo Reef', figures: [fig('Bravo Reef', 'X:B', 'Sea surface temperature', 'sst')] },
    ],
    leftOut: ['The locator map: a live map is not drawn into a file; the permalink opens it.'],
    ...o,
  }
}
