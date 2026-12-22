// both entries (the viewer and the embed route) reload once into the new build when a chunk of the old one 404s after a
// deploy: the rule is @oceanmetrics/nav/fresh's (tested there); here only that each entry calls it before it mounts.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('a page left open over a deploy', () => {
  for (const [file, app] of [['main.ts', 'mount(App'], ['embed.ts', 'mount(Embed']] as const) {
    it(`regression (2026-12-22): ${file} calls reloadOnStaleChunks() before it mounts (the Map stayed on "Loading the map..." with a 404 for the old MapView chunk)`, () => {
      const code = readFileSync(resolve(SRC, file), 'utf8')
      expect(code).toContain("from '@oceanmetrics/nav/fresh'")
      const call = code.indexOf('reloadOnStaleChunks()')
      expect(call).toBeGreaterThan(-1)
      expect(call).toBeLessThan(code.indexOf(app))
    })
  }
})
