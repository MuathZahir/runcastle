// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jumpIndex, jumpInChat, type JumpRow } from '../src/lib/chat-jump'

/**
 * Where the status's click lands (a-simpler-feature-top-bar decision 10):
 * "Needs you" on the lead's newest message, "Ready to test" on the newest full
 * review package, or the newest message when no review ran.
 */

const row = (kind: string, older = false): JumpRow => ({ kind, older })

describe('where a status click lands', () => {
  const chat = [row('human'), row('agent'), row('review_package', true), row('agent'), row('review_package'), row('agent'), row('tool')]

  it('lands Needs you on the lead’s newest message', () => {
    expect(jumpIndex(chat, 'message')).toBe(5)
  })

  it('lands Ready to test on the newest full package, never a shrunk older copy', () => {
    expect(jumpIndex(chat, 'package')).toBe(4)
    expect(jumpIndex([row('review_package'), row('agent'), row('review_package', true)], 'package')).toBe(0)
  })

  it('lands Ready to test on the newest message when no review ran', () => {
    expect(jumpIndex([row('agent'), row('agent'), row('human')], 'package')).toBe(1)
  })

  it('lands nowhere in a chat with no message', () => {
    expect(jumpIndex([row('human')], 'message')).toBe(-1)
    expect(jumpIndex([], 'package')).toBe(-1)
  })
})

describe('the jump itself', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('scrolls the landing row into view once the chat shows its rows', () => {
    document.body.innerHTML = `
      <div data-thread-item="a" data-item-kind="agent"><p>first</p></div>
      <div data-thread-item="b" data-item-kind="review_package"><section>package</section></div>
      <div data-thread-item="c" data-item-kind="agent"><p>last</p></div>`
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const scrolled: string[] = []
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.textContent ?? '')
    }
    jumpInChat(document.body, 'package')
    expect(scrolled).toEqual(['package'])
    jumpInChat(document.body, 'message')
    expect(scrolled).toEqual(['package', 'last'])
  })
})
