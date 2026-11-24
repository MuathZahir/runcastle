import { describe, expect, it } from 'vitest'
import { createAccountHolds } from '../src/services/account-holds'

/** The account hold on worker turns (burns-become-workers decision 21). */
describe('an account hold', () => {
  it('lets a turn go at once when its runtime is not held', async () => {
    const holds = createAccountHolds()
    let went = false
    void holds.clear('claude-code').then(() => (went = true))
    await Promise.resolve()
    expect(went).toBe(true)
  })

  it('keeps a turn on the held runtime waiting, lets other runtimes by, and lets the held ones go once lifted', async () => {
    const holds = createAccountHolds()
    holds.hold('claude-code', 'Invalid API key')
    expect(holds.holdOf('claude-code')).toBe('Invalid API key')

    const order: string[] = []
    void holds.clear('claude-code').then(() => order.push('claude'))
    void holds.clear('codex').then(() => order.push('codex'))
    await Promise.resolve()
    expect(order).toEqual(['codex'])

    expect(holds.lift()).toBe(true)
    await Promise.resolve()
    expect(order).toEqual(['codex', 'claude'])
    expect(holds.holdOf('claude-code')).toBeUndefined()
    expect(holds.lift()).toBe(false)
  })

  it('keeps the first reason when held again', () => {
    const holds = createAccountHolds()
    holds.hold('codex', 'not logged in')
    holds.hold('codex', 'insufficient_quota')
    expect(holds.holdOf('codex')).toBe('not logged in')
  })

  it('lets a waiting turn withdraw', async () => {
    const holds = createAccountHolds()
    holds.hold('codex', 'usage limit')
    const withdraw = new AbortController()
    let went = false
    void holds.clear('codex', withdraw.signal).then(() => (went = true))
    await Promise.resolve()
    expect(went).toBe(false)
    withdraw.abort()
    await Promise.resolve()
    expect(went).toBe(true)
    expect(holds.holdOf('codex')).toBe('usage limit')
  })
})
