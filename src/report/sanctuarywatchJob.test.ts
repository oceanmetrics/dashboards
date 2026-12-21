import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

// regression (2026-12-21): from 2026-10-23 to 2026-12-21 the daily SanctuaryWatch step failed before doing anything, because
// scripts/sanctuarywatch_bundle.ts imported configHash from a module that no longer exported it, and the step's
// continue-on-error hid it. the script's imports must link: run it with no arguments and it must reach its own argument check.
const SCRIPT = resolve(__dirname, '../../scripts/sanctuarywatch_bundle.ts')

describe('scripts/sanctuarywatch_bundle.ts', () => {
  it('links (every import resolves) and asks for --place or --coll', () => {
    const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', SCRIPT], { encoding: 'utf8', timeout: 30000 })
    expect(r.stderr).not.toMatch(/SyntaxError|does not provide an export|Cannot find module/)
    expect(r.stderr).toContain('give one of --place <place_id> or --coll <collection>')
    expect(r.status).not.toBe(0)
  })
})
