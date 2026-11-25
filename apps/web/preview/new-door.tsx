import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Composer } from '../src/components/chat/thread/Composer'
import { OrchestratorTile } from '../src/components/SidebarParts'
import type { Attachment } from '../src/lib/chat-thread'

/**
 * The Ask box as a door (new-work-finds-its-own-home decision 9): clicking the
 * sidebar's "What are we building?", typing in it or pasting into it opens the
 * New screen with the full composer, carrying what was typed or pasted. The box
 * slides out through the sidebar's edge and the composer slides in through
 * New's (`MOTION`); leaving New brings the box back. Design page only.
 */

/** What the sidebar box needs to be a door. */
export type Door = {
  /** Open New, seeded with typed or pasted words and pasted pictures. */
  open: (seed: string, images: File[]) => void
  /** New's words not sent yet: the box shows them once you leave New. */
  draft: string
}

export type NewDraft = {
  text: string
  attachments: Attachment[]
  sent: string | null
}

export const EMPTY_DRAFT: NewDraft = { text: '', attachments: [], sent: null }

let nextAttachment = 0
export const toAttachments = (files: File[]): Attachment[] =>
  files.map((f) => ({
    id: `a${++nextAttachment}`,
    name: f.name || 'Pasted picture',
    src: URL.createObjectURL(f),
  }))

/**
 * The handoff between the sidebar box and New's composer, one throw in two
 * halves. The box accelerates right and is cut off by the sidebar's edge;
 * the slot it left closes and the list slides up. As it vanishes, the
 * composer arrives from New's left edge, decelerating, at the speed the box
 * left with; the page's words settle in behind it. Leaving New runs the box
 * back in from the right. Easings: an expo-in out, an expo-out in.
 */
export const MOTION = {
  /** The box leaving: quick, accelerating. */
  exit: '200ms cubic-bezier(.7,0,.84,0) both',
  /** The slot closing behind it. */
  collapse: '320ms cubic-bezier(.65,0,.35,1) 110ms both',
  /** The composer arriving: starts as the box is gone, long decelerating tail. */
  enter: '520ms cubic-bezier(.16,1,.3,1) 170ms both',
  /** The slot opening again on the way back, then the box gliding in. */
  expand: '260ms cubic-bezier(.65,0,.35,1) both',
  back: '460ms cubic-bezier(.16,1,.3,1) 140ms both',
  /** The page's words: a short rise, one after another. */
  rise: (delay: number) => `380ms cubic-bezier(.16,1,.3,1) ${delay}ms both`,
}

const DOOR_CSS = `
@keyframes ndExitRight { to { transform: translateX(calc(100% + 16px)) } }
@keyframes ndBackFromRight { from { transform: translateX(calc(100% + 16px)) } }
@keyframes ndCollapse { from { height: var(--h); margin-bottom: 0 } to { height: 0; margin-bottom: -10px } }
@keyframes ndExpand { from { height: 0; margin-bottom: -10px } to { height: var(--h); margin-bottom: 0 } }
@keyframes ndEnterLeft { from { transform: translateX(var(--from, -110%)) } }
@keyframes ndRise { from { opacity: 0; transform: translateY(8px) } }
@media (prefers-reduced-motion: reduce) {
  [data-door] *, [data-door] { animation: none !important }
}
`

export function DoorStyles() {
  return <style>{DOOR_CSS}</style>
}

/**
 * The New screen as the door opens on it: the question as its heading, a
 * line on where the work can go, and the full composer holding what the box
 * caught. Sending shows the message; the reply that routes it is its own design.
 */
export function NewScreen({ draft, setDraft }: { draft: NewDraft; setDraft: (d: NewDraft) => void }) {
  const input = useRef<HTMLTextAreaElement | null>(null)
  // The caret goes after what the box caught, so typing carries straight on.
  useEffect(() => {
    const el = input.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  // The composer starts just past New's left edge, wherever the column sits.
  const arriving = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const el = arriving.current
    const edge = el?.closest('section')?.getBoundingClientRect().left
    if (!el || edge === undefined) return
    const box = el.getBoundingClientRect()
    el.style.setProperty('--from', `${edge - box.right - 8}px`)
  }, [])
  const [sending, setSending] = useState(false)
  return (
    <div data-door className="relative flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-(--content-max) flex-col pt-[12vh] pb-48">
          {draft.sent === null ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <span style={{ animation: `ndRise ${MOTION.rise(220)}` }}>
                <OrchestratorTile large />
              </span>
              <div className="flex flex-col items-center gap-1.5">
                <h2 className="m-0 text-xl font-semibold tracking-tight text-text" style={{ animation: `ndRise ${MOTION.rise(270)}` }}>
                  What are we building?
                </h2>
                <p className="m-0 max-w-[46ch] text-sm text-pretty text-text-tertiary" style={{ animation: `ndRise ${MOTION.rise(320)}` }}>
                  Say what you want, as long as you like. A small fix becomes a quick feature, something bigger becomes an epic, and work that fits an
                  epic you have goes there. You always choose.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex animate-rise-in flex-col items-end gap-3">
              <p className="m-0 max-w-[80%] rounded-lg bg-surface-raised px-3.5 py-2.5 text-md whitespace-pre-wrap text-text">{draft.sent}</p>
              <p className="m-0 self-start text-sm text-text-tertiary">
                The agent’s reply comes here: where it would send this, with every other choice beside it. That reply is the next design.
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 px-6 pb-4">
        <div className="absolute inset-x-0 -top-6 bottom-0 bg-[linear-gradient(to_bottom,transparent,var(--color-surface)_24px)]" />
        <div className="pointer-events-auto relative mx-auto flex w-full max-w-(--content-max) flex-col gap-1.5">
          <div ref={arriving} style={{ animation: `ndEnterLeft ${MOTION.enter}` }}>
            <Composer
              value={draft.text}
              onChange={(text) => setDraft({ ...draft, text })}
              attachments={draft.attachments}
              onAttach={(files) =>
                setDraft({
                  ...draft,
                  attachments: [...draft.attachments, ...toAttachments(files)],
                })
              }
              onRemoveAttachment={(id) =>
                setDraft({
                  ...draft,
                  attachments: draft.attachments.filter((a) => a.id !== id),
                })
              }
              state={sending ? 'working' : 'idle'}
              placeholder="Describe the work. Paste a spec or drop pictures in."
              inputRef={input}
              onSend={() => {
                if (!draft.text.trim()) return
                setDraft({ text: '', attachments: [], sent: draft.text })
                setSending(true)
              }}
              onStop={() => setSending(false)}
            />
          </div>
          <span className="px-4 text-xs text-text-tertiary" style={{ animation: `ndRise ${MOTION.rise(420)}` }}>
            Lands on main
          </span>
        </div>
      </div>
    </div>
  )
}
