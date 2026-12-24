import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// Fails after any edit to the site's CSS, JS or film that was not followed by `node scripts/stamp-site.mjs`.
test('every CSS, JS and film link in site/ carries the current version of its file', () => {
  const script = join(import.meta.dirname, 'stamp-site.mjs')
  expect(() => execFileSync('node', [script, '--check'], { stdio: 'pipe' })).not.toThrow()
})
