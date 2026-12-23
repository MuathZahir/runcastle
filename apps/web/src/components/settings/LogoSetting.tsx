import { useRef } from 'react'
import { initialsOf } from '../../lib/project-rail'
import { Button } from '../../ui'
import { ProjectLogo } from '../ProjectLogo'
import { SettingLine } from './SettingRow'

/**
 * This project's logo (projects-show-their-own-logo decision 7): what its tile
 * shows now and where that came from, an image of the human's own, the letters,
 * or back to the one found in the repo.
 */

export type LogoSource =
  /** Found in the repo, at `path`. */
  | { kind: 'repo'; path: string }
  /** An image the human or an agent chose. */
  | { kind: 'chosen'; by: 'human' | 'agent' }
  /** The human chose the letters. */
  | { kind: 'letters' }
  /** Nothing chosen and nothing found. */
  | { kind: 'none' }

/** The picture files a logo can be. */
export const LOGO_ACCEPT = 'image/png,image/svg+xml,image/webp,image/jpeg,image/x-icon'

export function LogoSetting({
  name,
  logo,
  source,
  repoLogo,
  error,
  onChoose,
  onLetters,
  onRepo,
}: {
  name: string
  logo?: string | null
  source: LogoSource
  /** The logo found in the repo, if any: what "Use repo logo" returns to. */
  repoLogo: string | null
  /** Why the last image was refused. */
  error?: string | null
  onChoose: (file: File) => void
  onLetters: () => void
  onRepo: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <SettingLine
      label="Logo"
      description="Shown on this project’s tile. Runcastle finds it in the repo by itself, or you can choose an image. You can also ask an agent in a project chat to make one."
      control={
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative inline-flex size-10 shrink-0 rounded-lg text-md font-medium tracking-tight select-none">
            <ProjectLogo
              src={logo}
              letters={
                <span className="absolute inset-0 inline-flex items-center justify-center rounded-[inherit] bg-fill text-text-tertiary shadow-[inset_0_0_0_1px_var(--color-border)]">
                  {initialsOf(name)}
                </span>
              }
            />
          </span>
          <span className="min-w-0 flex-1 text-xs text-text-tertiary">
            {source.kind === 'repo' && (
              <>
                From the repo
                <span className="block truncate text-left font-mono" dir="rtl" title={source.path}>
                  <bdi>{source.path}</bdi>
                </span>
              </>
            )}
            {source.kind === 'chosen' && (source.by === 'human' ? 'An image you chose' : 'Set by an agent')}
            {source.kind === 'letters' && 'Letters, as you chose'}
            {source.kind === 'none' && 'No logo found in the repo'}
          </span>
        </div>
      }
      below={
        <>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <input
              ref={input}
              type="file"
              accept={LOGO_ACCEPT}
              aria-label="Logo image"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) onChoose(file)
              }}
            />
            <Button size="sm" onClick={() => input.current?.click()}>
              Choose image…
            </Button>
            {source.kind !== 'repo' && repoLogo && (
              <Button size="sm" variant="ghost" onClick={onRepo}>
                Use repo logo
              </Button>
            )}
            {(source.kind === 'repo' || source.kind === 'chosen') && (
              <Button size="sm" variant="ghost" onClick={onLetters}>
                Use letters
              </Button>
            )}
          </div>
          {error && (
            <p role="alert" className="m-0 text-xs text-danger-text">
              {error}
            </p>
          )}
        </>
      }
    />
  )
}
