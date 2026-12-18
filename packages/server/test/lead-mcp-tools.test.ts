
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, markSessionLive } from '../src/launcher/sessions'
import mcpApp, { featureContext, toolsForAudience } from '../src/mcp/server'
import { listAfter } from '../src/services/events'
import { getFeatureRow } from '../src/services/repo'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject, tmpRepo } from './helpers/fixtures'

/**
 * The lead's MCP surface, called over the real `/mcp` route as a feature chat
 * calls it: declare_ready, wait_for_you, show_panel. The ticket and round tools
 * are gone (burns-become-workers); the lead delegates to workers.
 */

describe('the lead’s MCP tools', () => {
  let ctx: AppCtx
  let app: Hono
  let featureId: string
  let sessionId: string

  beforeEach(async () => {
    ctx = await makeTestCtx()
    const repoPath = tmpRepo()
    const project = seedProject(ctx, repoPath)
    featureId = seedFeature(ctx, project.id, { slug: 'coupons' }).id
    sessionId = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: repoPath }).id
    markSessionLive(ctx, sessionId)
    setRuntimeCtx(ctx)
    app = new Hono()
    app.route('/mcp', mcpApp)
  })

  afterEach(() => clearRuntimeCtx())

  /** The tool's answer, unwrapped from the JSON-RPC envelope, with its error flag. */
  async function call(name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string }> {
    const res = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'X-Runcastle-Session': sessionId,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    })
    expect(res.status).toBe(200)
    const envelope = (await res.json()) as { result: { isError?: boolean; content: [{ text: string }] } }
    return { isError: !!envelope.result.isError, text: envelope.result.content[0].text }
  }

  it('offers the lead tools to the feature chat only, and no ticket or round tool to anyone', () => {
    for (const tool of ['declare_ready', 'wait_for_you']) {
      expect(toolsForAudience('chat')).toContain(tool)
      expect(toolsForAudience('fix-drive-worker')).not.toContain(tool)
      expect(toolsForAudience('review')).not.toContain(tool)
    }
    expect(toolsForAudience('project')).not.toContain('declare_ready')
    // The project session waits on the human with its own wait_for_you (needs-you decision 6).
    expect(toolsForAudience('project')).toContain('wait_for_you')
  })

  /** The named tool's published input properties, from `tools/list`. */
  async function inputProperties(name: string): Promise<string[]> {
    const res = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'X-Runcastle-Session': sessionId,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    const envelope = (await res.json()) as {
      result: { tools: { name: string; inputSchema: { properties?: Record<string, unknown> } }[] }
    }
    const tool = envelope.result.tools.find((t) => t.name === name)
    return Object.keys(tool?.inputSchema.properties ?? {})
  }

  it('declare_ready takes the scenarios to hand over, whether the checks passed and the summary, needs no Go, and puts the feature under Needs you', async () => {
    expect(await inputProperties('declare_ready')).toEqual(['scenarios', 'checksPassed', 'summary'])
    expect((await call('declare_ready', { scenarios: [] })).isError).toBe(true)
    const out = await call('declare_ready', { scenarios: [], summary: { got: 'It works.', leftUndone: [] } })
    expect(out.isError).toBe(false)
    expect(JSON.parse(out.text)).toMatchObject({ ok: true, need: { why: 'Ready to test', threadId: sessionId, by: 'agent' } })
    expect(getFeatureRow(ctx, featureId)).toMatchObject({ status: 'active' })
    expect(featureContext(ctx, { featureId }).need).toMatchObject({ why: 'Ready to test' })
    expect(featureContext(ctx, { featureId }).latestReady).toMatchObject({ scenario: '', scenarios: [] })
  })

  it('declare_ready refuses a check longer than one short line', async () => {
    const out = await call('declare_ready', {
      scenarios: [{ file: '.runcastle/scenarios/a.ts', check: 'x'.repeat(161) }],
      summary: { got: 'It works.', leftUndone: [] },
    })
    expect(out.isError).toBe(true)
  })

  it('show_panel accepts its four views and refuses the plan and a design, naming the tools that show them', async () => {
    for (const view of ['work', 'review', 'details', 'drive']) {
      expect((await call('show_panel', { view })).isError, view).toBe(false)
    }
    for (const view of ['plan', 'design']) {
      const out = await call('show_panel', { view })
      expect(out.isError, view).toBe(true)
      expect(out.text, view).toMatch(/show_design.*show_file/)
    }
    for (const view of ['body', 'preview']) {
      expect((await call('show_panel', { view })).isError, view).toBe(true)
    }
    expect(
      listAfter(ctx, featureId, 0)
        .filter((e) => e.type === 'panel.show')
        .map((e) => (e.data as { view: string }).view),
    ).toEqual(['work', 'review', 'details', 'drive'])
  })

  it('wait_for_you takes a line or a withdraw, and the context shows the need', async () => {
    expect((await inputProperties('wait_for_you')).sort()).toEqual(['why', 'withdraw'])
    const out = await call('wait_for_you', { why: 'Plan ready for your yes' })
    expect(JSON.parse(out.text)).toMatchObject({ ok: true, need: { why: 'Plan ready for your yes', threadId: sessionId, by: 'agent' } })
    expect(featureContext(ctx, { featureId }).need).toMatchObject({ why: 'Plan ready for your yes' })
    const waited = listAfter(ctx, featureId).filter((e) => e.type === 'session.waiting').at(-1)
    expect(waited?.data).toMatchObject({ why: 'Plan ready for your yes', sessionId })

    expect(JSON.parse((await call('wait_for_you', { withdraw: true })).text)).toEqual({ ok: true, need: null })
    expect(featureContext(ctx, { featureId }).need).toBeNull()
  })

})
