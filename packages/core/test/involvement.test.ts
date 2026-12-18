import { describe, expect, it } from 'vitest'
import { DECIDED_WITHOUT_YOU_MARK, decidedWithoutYou, summaryDecisions } from '../src/involvement'

describe('decidedWithoutYou', () => {
  it('lists only the numbered entries carrying the mark, in file order', () => {
    const md = [
      '# X: decisions',
      '',
      '## 1. Asked',
      '**Decision:** a',
      '**Why:** "yes"',
      '',
      '## 4. Expired cards stay',
      DECIDED_WITHOUT_YOU_MARK,
      '**Decision:** keep them',
      '',
      '## Unnumbered',
      DECIDED_WITHOUT_YOU_MARK,
      '',
      '## 7. A card is removed with one tap  ',
      '**Decision:** b',
      DECIDED_WITHOUT_YOU_MARK,
    ].join('\n')
    expect(decidedWithoutYou(md)).toEqual([
      { n: 4, title: 'Expired cards stay' },
      { n: 7, title: 'A card is removed with one tap' },
    ])
  })

  it('reads ### entries under a brief.md’s ## Decisions, not the sections around them', () => {
    const md = [
      '## Purpose',
      DECIDED_WITHOUT_YOU_MARK,
      '',
      '## Decisions',
      '',
      '### 1. Asked',
      '**Decision:** a',
      '',
      '### 2. Screens stay',
      '**Why:** b',
      DECIDED_WITHOUT_YOU_MARK,
      '',
      '## Build notes',
      'c',
    ].join('\n')
    expect(decidedWithoutYou(md)).toEqual([{ n: 2, title: 'Screens stay' }])
  })

  it('joins a worth-knowing line the writer wrapped, up to the next mark or blank line', () => {
    const md = [
      '### 4. Sessions per message',
      '**Decided without you.**',
      '**Worth knowing:** Starts a new session per message,',
      '  not one long one; replies forget',
      'earlier turns.',
      '**Why:** cheaper.',
      '',
      '### 5. Next',
      '**Decided without you.**',
      '**Worth knowing:** Short.',
      '',
      'A loose paragraph after it.',
    ].join('\n')
    expect(summaryDecisions(md).worthKnowing.map((d) => d.line)).toEqual([
      'Starts a new session per message, not one long one; replies forget earlier turns.',
      'Short.',
    ])
  })

  it('is empty for a file with no marks', () => {
    expect(decidedWithoutYou('## 1. A\n**Decision:** b')).toEqual([])
  })
})

describe('summaryDecisions', () => {
  it('splits a brief’s own decisions into worth knowing and the rest, skipping the human’s', () => {
    const md = [
      '## Decisions',
      '',
      '### 1. Asked',
      '**Decision:** a',
      '**Worth knowing:** the human made this one, so it stays out',
      '',
      '### 2. New session per message',
      '**Decision:** each message starts a fresh session',
      '**Why:** cheaper',
      DECIDED_WITHOUT_YOU_MARK,
      '**Worth knowing:**   Starts a new session per message, not one long one; replies forget earlier turns.  ',
      '',
      '### 3. Blue buttons',
      '**Decision:** blue',
      DECIDED_WITHOUT_YOU_MARK,
      '',
      '## Build notes',
      '**Worth knowing:** not a decision',
    ].join('\n')
    expect(summaryDecisions(md)).toEqual({
      worthKnowing: [
        { n: 2, title: 'New session per message', line: 'Starts a new session per message, not one long one; replies forget earlier turns.' },
      ],
      otherDecisions: [{ n: 3, title: 'Blue buttons' }],
    })
  })

  it('folds every marked decision away when none is worth knowing', () => {
    const md = ['## Decisions', '### 4. Kept', DECIDED_WITHOUT_YOU_MARK, '### 5. Also kept', DECIDED_WITHOUT_YOU_MARK].join('\n')
    expect(summaryDecisions(md)).toEqual({ worthKnowing: [], otherDecisions: [{ n: 4, title: 'Kept' }, { n: 5, title: 'Also kept' }] })
  })

  it('reads an older decisions.md', () => {
    const md = [
      '# X: decisions',
      '',
      '## 1. Asked',
      '**Decision:** a',
      '',
      '## 2. Deleted notes are kept for 30 days',
      DECIDED_WITHOUT_YOU_MARK,
      '**Worth knowing:** Keeps them 30 days, not forever; the disk fills slower.',
      '',
      '## 3. Trash icon',
      DECIDED_WITHOUT_YOU_MARK,
    ].join('\n')
    expect(summaryDecisions(md)).toEqual({
      worthKnowing: [{ n: 2, title: 'Deleted notes are kept for 30 days', line: 'Keeps them 30 days, not forever; the disk fills slower.' }],
      otherDecisions: [{ n: 3, title: 'Trash icon' }],
    })
  })

  it('is empty for a file with no marks', () => {
    expect(summaryDecisions('## 1. A\n**Worth knowing:** b')).toEqual({ worthKnowing: [], otherDecisions: [] })
  })
})

describe('a replaced decision', () => {
  const entry = (heading: string, ...lines: string[]) => [`### ${heading}`, ...lines, ''].join('\n')
  const listed = (...entries: string[]) => decidedWithoutYou(entries.join('\n')).map((d) => d.n)

  it('is left out when a later entry’s Supersedes line names it', () => {
    expect(
      listed(
        entry('1. a', DECIDED_WITHOUT_YOU_MARK),
        entry('2. b', DECIDED_WITHOUT_YOU_MARK),
        entry('3. c', DECIDED_WITHOUT_YOU_MARK),
        entry('4. d', DECIDED_WITHOUT_YOU_MARK),
        entry('5. the human’s own', 'Supersedes: 1'),
        entry('6. e', DECIDED_WITHOUT_YOU_MARK, '**Supersedes:** 2, 3 and 4.'),
      ),
    ).toEqual([6])
  })

  it('is left out when a heading says it replaces or was replaced', () => {
    expect(
      listed(
        entry('11. old (replaced by 13)', DECIDED_WITHOUT_YOU_MARK),
        entry('12. older', DECIDED_WITHOUT_YOU_MARK),
        entry('13. new (replaces 12)', DECIDED_WITHOUT_YOU_MARK),
      ),
    ).toEqual([13])
  })

  it('stays listed when only part of it was replaced', () => {
    expect(
      listed(
        entry('1. a', DECIDED_WITHOUT_YOU_MARK),
        entry('2. b', 'Supersedes: the wording in 1'),
        entry('3. c', '**Supersedes:** 1 (the chat half).'),
      ),
    ).toEqual([1])
  })
})
