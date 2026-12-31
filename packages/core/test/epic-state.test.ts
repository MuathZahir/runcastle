import { describe, expect, it } from 'vitest'
import { epicBlockedReason, epicIsOpen } from '../src/epic-state'

/** An epic's lifecycle rules (close-and-delete-epics decisions 1, 7). */

const chat = (over: Partial<Parameters<typeof epicIsOpen>[0]> = {}) =>
  ({ id: 'c1', role: 'project', epicNamed: true, ...over }) as Parameters<typeof epicIsOpen>[0]

describe('epicIsOpen', () => {
  it('is a named project chat, or one holding a feature', () => {
    expect(epicIsOpen(chat(), [])).toBe(true)
    expect(epicIsOpen(chat({ epicNamed: false, humanNamed: true }), [])).toBe(true)
    expect(epicIsOpen(chat({ epicNamed: false }), [{ chatId: 'c1' }])).toBe(true)
    expect(epicIsOpen(chat({ epicNamed: false }), [{ chatId: 'other' }, { chatId: null }])).toBe(false)
  })

  it('is never the project’s orchestrator, named or holding a feature', () => {
    expect(epicIsOpen(chat({ orchestrator: true, humanNamed: true }), [{ chatId: 'c1' }])).toBe(false)
  })

  it('is never a closed, hidden or non-project chat', () => {
    expect(epicIsOpen(chat({ closedAt: 1 }), [{ chatId: 'c1' }])).toBe(false)
    expect(epicIsOpen(chat({ archivedAt: 1 }), [{ chatId: 'c1' }])).toBe(false)
    expect(epicIsOpen(chat({ hidden: true }), [])).toBe(false)
    expect(epicIsOpen(chat({ role: 'main' }), [])).toBe(false)
  })
})

describe('epicBlockedReason', () => {
  it('counts features in progress first', () => {
    expect(epicBlockedReason({ working: true, features: [{ status: 'active' }] })).toBe('1 feature still in progress')
    expect(epicBlockedReason({ working: false, features: [{ status: 'active' }, { status: 'active' }, { status: 'draft' }] })).toBe(
      '2 features still in progress',
    )
  })

  it('then its own agent working', () => {
    expect(epicBlockedReason({ working: true, features: [{ status: 'shipped' }] })).toBe('Working — wait for it or stop it')
  })

  it('is null when nothing is in motion', () => {
    expect(epicBlockedReason({ working: false, features: [{ status: 'draft' }, { status: 'shipped' }, { status: 'archived' }] })).toBeNull()
  })
})
