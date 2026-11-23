import type { PackageCall, PackageFinding, PackageGroup, PackageShot, ReviewPackage } from '@runcastle/core'

/** One thing a package's page can put on its stage, in the order the arrows step through; `group` is its group's id. */
export type PackageStop =
  | { id: 'video'; kind: 'video'; group: null; title: string }
  | { id: 'findings'; kind: 'findings'; group: null; title: string; findings: PackageFinding[] }
  | { id: string; kind: 'shot'; group: string | null; title: string; shot: PackageShot }
  | { id: string; kind: 'call'; group: string | null; title: string; call: PackageCall }

const count = (n: number, word: string): string | null => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : null)

/** Every picture in the package, in order. */
export function packageShots(pack: ReviewPackage): PackageShot[] {
  return pack.groups.flatMap((group) => group.shots)
}

/** The findings in a few words: `1 defect, 1 observation`. */
export function findingsWords(findings: readonly PackageFinding[]): string {
  return [
    count(findings.filter((f) => f.kind === 'defect').length, 'defect'),
    count(findings.filter((f) => f.kind === 'observation').length, 'observation'),
  ]
    .filter(Boolean)
    .join(', ')
}

/**
 * When the branch has moved on since the pictures were taken, the sentence that
 * says so beside them; null when they show this build or that cannot be known.
 */
export function packageStale(pack: ReviewPackage): string | null {
  if (!pack.commitsSince) return null
  return `${count(pack.commitsSince, 'commit')} since these pictures. They may be out of date.`
}

/** The scenarios a human can drive from the package, handed ones first as the server orders them. */
export function packageScenarios(pack: ReviewPackage): (PackageGroup & { file: string })[] {
  return pack.groups.filter((group): group is PackageGroup & { file: string } => !!group.file)
}

/** The page's list, in order: the walkthrough, the findings, then each group. */
export function packageStops(pack: ReviewPackage): PackageStop[] {
  const stops: PackageStop[] = []
  if (pack.hasWalkthrough) stops.push({ id: 'video', kind: 'video', group: null, title: 'Walkthrough' })
  if (pack.findings.length > 0) {
    stops.push({ id: 'findings', kind: 'findings', group: null, title: 'Findings', findings: pack.findings })
  }
  for (const group of pack.groups) {
    for (const shot of group.shots) stops.push({ id: shot.id, kind: 'shot', group: group.id, title: shot.caption, shot })
    for (const call of group.calls) stops.push({ id: call.id, kind: 'call', group: group.id, title: `${call.method} ${call.url}`, call })
  }
  return stops
}

/** What the page opens on: the first picture, since pictures are why it was opened. */
export function firstStop(stops: readonly PackageStop[]): PackageStop | undefined {
  return stops.find((stop) => stop.kind === 'shot') ?? stops[0]
}
