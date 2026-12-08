import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

/**
 * Stands in for the design pass-through for the clips that show pagekiln's
 * Seats page design (designs, phone): every address on its port is
 * apps/web/preview/clip-seats-design.html.
 */

/** The design pass-through's port, as clip-designs-data.ts names it. */
export const PASS_PORT = 4627
const DESIGN = join(import.meta.dirname, '../../apps/web/preview/clip-seats-design.html')

/** Starts the server, or leaves one already up (a run before this one, still serving) to do the job. */
export function serveDesign() {
  return new Promise((done) => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(readFileSync(DESIGN))
    })
    server.once('error', () => done())
    server.listen(PASS_PORT, () => {
      server.unref()
      done()
    })
  })
}
