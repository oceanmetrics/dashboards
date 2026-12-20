import { describe, expect, it } from 'vitest'
import qrcode from 'qrcode-generator'
import { docFixture } from './fixture.ts'
import { modulesOfSvg, qrModules, qrSvg, svgDataUrl, withQr } from './qr.ts'

// the library's own matrix for a string, the reference every drawing is held to
function reference(text: string): boolean[][] {
  const q = qrcode as unknown as typeof qrcode & { stringToBytes: (s: string) => number[]; stringToBytesFuncs: Record<string, (s: string) => number[]> }
  q.stringToBytes = q.stringToBytesFuncs['UTF-8']
  const qr = qrcode(0, 'M')
  qr.addData(text, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)))
}

const LINK = 'https://example.org/app/#view=report&pi=X:A,X:B&title=Reef'

describe('qr', () => {
  it('qrModules is the library\'s matrix of the text (error correction M, smallest version)', async () => {
    const m = await qrModules(LINK)
    expect(m).toEqual(reference(LINK))
    expect(m.length).toBe(m[0].length)
    expect(m.length).toBeGreaterThanOrEqual(21)
  })
  it('the payload of a doc\'s QR is its permalink', async () => {
    const d = await withQr(docFixture())
    expect(d.qr).toEqual(reference(d.permalink))
    expect(d.qr).not.toEqual(reference(d.permalink + 'x'))
  })
  it('non-ASCII text is encoded as UTF-8 bytes', async () => {
    expect(await qrModules('https://x/#title=Papahānaumokuākea')).toEqual(reference('https://x/#title=Papahānaumokuākea'))
  })
  it('qrSvg draws exactly the matrix, with a 4-module quiet zone by default', async () => {
    const m = await qrModules(LINK)
    const svg = qrSvg(m)
    expect(svg).toContain(`viewBox="0 0 ${m.length + 8} ${m.length + 8}"`)
    expect(svg).toContain(`width="${(m.length + 8) * 4}"`)
    expect(modulesOfSvg(svg)).toEqual(m)
    expect(modulesOfSvg(qrSvg(m, { margin: 2, scale: 3 }))).toEqual(m)
  })
  it('is decorative unless labelled, and takes the theme\'s colours', () => {
    const m = [[true, false], [false, true]]
    expect(qrSvg(m)).toContain('aria-hidden="true"')
    expect(qrSvg(m, { label: 'QR "x"', dark: 'navy', light: 'ivory' })).toMatch(/role="img" aria-label="QR &quot;x&quot;".*fill="ivory".*fill="navy"/)
  })
  it('svgDataUrl is a data: URL of the svg', () => {
    expect(svgDataUrl('<svg a="1"/>')).toBe('data:image/svg+xml;charset=utf-8,%3Csvg%20a%3D%221%22%2F%3E')
  })
})
