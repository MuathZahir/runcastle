import { createTRPCClient } from '@trpc/client'
import { initTRPC } from '@trpc/server'
import { fetchRequestHandler } from '@trpc/server/adapters/fetch'
import { describe, expect, it } from 'vitest'
import { appRouter } from '../../../packages/server/src/trpc/router'
import { EVERY_PROJECT_PATHS, trpcLinks, UNBATCHED_PATHS } from '../src/trpc'

// A stand-in server with the real paths: `feature.get` answers at once, the
// doctor and the overviews answer only when the test lets them. The router's shape is what the
// links split on, so nothing of the real services is needed.
function standInServer() {
  let releaseSlow = () => {}
  const slowGate = new Promise<void>((resolve) => {
    releaseSlow = resolve
  })
  const t = initTRPC.create()
  const router = t.router({
    feature: t.router({
      get: t.procedure.query(() => ({ id: 'feat_1' })),
      list: t.procedure.query(() => []),
      overview: t.procedure.query(async () => {
        await slowGate
        return { total: 0 }
      }),
    }),
    setup: t.router({
      doctor: t.procedure.query(async () => {
        await slowGate
        return { results: [] }
      }),
    }),
  })
  const requests: string[] = []
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(String(input), init)
    requests.push(new URL(req.url).pathname)
    return fetchRequestHandler({ endpoint: '/api/trpc', req, router, createContext: () => ({}) })
  }) as typeof fetch
  // The links are typed against the real AppRouter; the stand-in shares the
  // paths it exercises, which is all this test relies on.
  const client = createTRPCClient<typeof router>({
    links: trpcLinks('http://localhost/api/trpc', fetchImpl) as never,
  })
  return { client, requests, releaseSlow }
}

describe('tRPC links', () => {
  it('answers the feature page without waiting on a slow query fired beside it', async () => {
    const { client, requests, releaseSlow } = standInServer()
    let doctorDone = false
    const doctor = client.setup.doctor.query().then(() => {
      doctorDone = true
    })
    const [feature] = await Promise.all([client.feature.get.query(), client.feature.list.query()])

    expect(feature).toEqual({ id: 'feat_1' })
    expect(doctorDone).toBe(false)
    releaseSlow()
    await doctor
    // The fast reads still share one batched request; the doctor went alone.
    expect(requests.sort()).toEqual(['/api/trpc/feature.get,feature.list', '/api/trpc/setup.doctor'])
  })

  it("answers the open project's features without waiting on every project's marks", async () => {
    const { client, requests, releaseSlow } = standInServer()
    const marks = Promise.all([client.feature.overview.query(), client.feature.overview.query()])
    expect(await client.feature.list.query()).toEqual([])
    releaseSlow()
    await marks
    expect(requests.sort()).toEqual(['/api/trpc/feature.list', '/api/trpc/feature.overview,feature.overview'])
  })

  it('names only procedures the server actually has', () => {
    const procedures = Object.keys(appRouter._def.procedures)
    for (const path of [...UNBATCHED_PATHS, ...EVERY_PROJECT_PATHS]) expect(procedures).toContain(path)
  })
})
