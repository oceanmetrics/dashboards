// the lazy-import rule of the report export: `docx` and `qrcode-generator` are reached only through a dynamic import(), so
// neither is in the entry (viewer/src/main.ts, the embed page) nor in the Report view's own chunk. this walks the static
// import graph of the sources (import ... from, import '...', export ... from; `import type` is erased and skipped) the way
// the bundler does; scripts/size-budget.mjs checks the same on the built manifest.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '../../..')
const LAZY = ['docx', 'qrcode-generator']

const STATIC = /(?:^|[\n;])\s*(?:import|export)\s+(?!type\b)(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]/g
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g

function source(file: string): string {
  const text = readFileSync(file, 'utf8')
  if (!file.endsWith('.svelte')) return text
  return [...text.matchAll(/<script[^>]*>([^]*?)<\/script>/g)].map(m => m[1]).join('\n')
}

function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null
  const p = resolve(dirname(from), spec)
  for (const c of [p, `${p}.ts`, `${p}/index.ts`]) if (existsSync(c) && !c.endsWith('/')) return c
  return null
}

/** the static closure of a source file: the local files it reaches and the packages they import */
function closure(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>(), packages = new Set<string>()
  const walk = (f: string) => {
    if (files.has(f) || !/\.(ts|svelte|js)$/.test(f)) return
    files.add(f)
    for (const m of source(f).matchAll(STATIC)) {
      const spec = m[1]
      const local = resolveSpec(f, spec)
      if (local) walk(local)
      else if (!spec.startsWith('.')) packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
    }
  }
  walk(entry)
  return { files, packages }
}

const at = (p: string) => resolve(ROOT, p)

describe('the report export is lazy', () => {
  it('the walker sees static imports and skips type imports and dynamic ones', () => {
    // the entry reaches the app's many modules and packages (a walker that saw nothing would pass every check below)
    const main = closure(at('viewer/src/main.ts'))
    expect(main.files.size).toBeGreaterThan(40)
    expect(main.packages.has('@oceanmetrics/status')).toBe(true)
    const { packages } = closure(at('src/report/export/docx.ts'))
    expect(packages.has('docx')).toBe(false)
    const { files } = closure(at('viewer/src/lib/report/exportRun.ts'))
    expect(files.has(at('src/report/export/html.ts'))).toBe(true)
    expect(files.has(at('src/report/export/docx.ts'))).toBe(false)
  })
  for (const entry of ['viewer/src/main.ts', 'viewer/src/embed.ts', 'viewer/src/lib/report/ReportView.svelte', 'viewer/src/lib/report/exportRun.ts']) {
    it(`${entry} does not reach ${LAZY.join(' or ')} statically`, () => {
      const { files, packages } = closure(at(entry))
      expect(files.size).toBeGreaterThan(0)
      for (const p of LAZY) expect(packages.has(p)).toBe(false)
    })
  }
  it('the entry and the Report view do not reach the export modules statically (they are the Download\'s chunks)', () => {
    for (const entry of ['viewer/src/main.ts', 'viewer/src/lib/report/ReportView.svelte']) {
      const { files } = closure(at(entry))
      for (const f of ['exportRun.ts', 'exportDoc.ts']) expect(files.has(at(`viewer/src/lib/report/${f}`))).toBe(false)
      for (const f of ['qr.ts', 'docx.ts', 'html.ts', 'svgToPng.ts']) expect(files.has(at(`src/report/export/${f}`))).toBe(false)
    }
  })
  it('each library is imported in exactly one module, by a dynamic import()', () => {
    const imports = (f: string) => [...source(at(f)).matchAll(DYNAMIC)].map(m => m[1])
    expect(imports('src/report/export/docx.ts')).toContain('docx')
    expect(imports('src/report/export/qr.ts')).toContain('qrcode-generator')
    expect(imports('viewer/src/lib/report/ReportView.svelte')).toEqual(expect.arrayContaining(['./exportRun.ts', '../../../../src/report/export/qr.ts']))
  })
})
