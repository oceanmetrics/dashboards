import { describe, expect, it } from 'vitest'
import { citeLine, exportFileName, isoDate, slugify } from './doc.ts'
import { docFixture } from './fixture.ts'

describe('file names', () => {
  it('slugify: lower case ASCII words joined by single hyphens, accents dropped, at most 60 characters', () => {
    expect(slugify('Sanctuary condition')).toBe('sanctuary-condition')
    expect(slugify('  Papahānaumokuākea: SST & chl!  ')).toBe('papahanaumokuakea-sst-chl')
    expect(slugify('x'.repeat(70))).toHaveLength(60)
    expect(slugify('a '.repeat(40))).not.toMatch(/-$/)
  })
  it('isoDate is the reader\'s own calendar day', () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
  it('a report with its own title is named by the slug of the title and the date', () => {
    expect(exportFileName({ title: 'Sanctuary condition', reportId: 'abc123def456', made: '2026-12-20', ext: 'html' })).toBe('sanctuary-condition_2026-12-20.html')
  })
  it('a report with no title of its own is named by its report id', () => {
    expect(exportFileName({ title: null, reportId: 'abc123def456', made: '2026-12-20', ext: 'docx' })).toBe('abc123def456_2026-12-20.docx')
    expect(exportFileName({ title: '', reportId: 'abc123def456', made: '2026-12-20', ext: 'docx' })).toBe('abc123def456_2026-12-20.docx')
  })
  it('a title with no letter or digit falls back to the report id', () => {
    expect(exportFileName({ title: '¿¡ — !?', reportId: 'abc123def456', made: '2026-12-20', ext: 'html' })).toBe('abc123def456_2026-12-20.html')
  })
})

describe('citeLine', () => {
  it('names the title, the source, the report id, the manifest, the date and the permalink', () => {
    const d = docFixture()
    expect(citeLine(d)).toBe('Reef <watch> & "friends". Test App, report abc123def456 (manifest 2026.12.01), made 2026-12-20. https://example.org/app/#view=report&pi=X:A,X:B&title=Reef')
  })
})
