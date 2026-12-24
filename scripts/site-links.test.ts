import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const SITE = join(import.meta.dirname, '..', 'site')

// Without this file Cloudflare Pages answers every unknown address with the landing page and status 200.
test('site/ has a 404 page', () => {
  expect(existsSync(join(SITE, '404.html'))).toBe(true)
})

// A relative link on a page served at a made-up address points at another made-up address, without end.
test('no page in site/ has a relative link', () => {
  const pages = readdirSync(SITE, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.html'))
  expect(pages.length).toBeGreaterThan(0)
  const relative = pages.flatMap((page) =>
    [...readFileSync(join(SITE, page), 'utf8').matchAll(/\s(?:href|src|srcset|poster|action)\s*=\s*["']([^"']*)["']/g)]
      .map((m) => m[1] ?? '')
      .filter((url) => !/^(?:\/|#|[a-z][a-z0-9+.-]*:)/i.test(url))
      .map((url) => `${page}: ${url}`),
  )
  expect(relative).toEqual([])
})
