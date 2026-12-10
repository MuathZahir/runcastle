/**
 * The install and retention maths, shared by the terminal report
 * (`scripts/ping-stats.ts`) and the admin dashboard, so both show the same
 * numbers by the same definitions. Pure: no IO, safe in the Worker.
 */

export interface PingRow {
  install_id: string
  day: string // YYYY-MM-DD, UTC
  version: string
  platform: string
}

export interface DayCount {
  day: string
  count: number
}

export interface Report {
  today: string
  installs: number
  active: { today: number; d7: number; d30: number }
  /** Installs by the day of their first ping, oldest first, ending today. */
  newPerDay: DayCount[]
  /** Installs that pinged on each day, over the same days as `newPerDay`. */
  activePerDay: DayCount[]
  retention: {
    d1: { eligible: number; returned: number }
    d7: { eligible: number; returned: number }
  }
  platforms: { name: string; count: number }[]
  versions: { name: string; count: number }[]
}

const DAY_MS = 86_400_000

/** `day` shifted by `delta` days (days are plain UTC dates, so no zones). */
export function shiftDay(day: string, delta: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10)
}

function tally(values: string[]): { name: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** `days` is how many days the per-day series cover, ending today. */
export function buildReport(rows: PingRow[], today: string, days = 14): Report {
  const perInstall = new Map<string, PingRow[]>()
  const activeByDay = new Map<string, number>()
  for (const r of rows) {
    const list = perInstall.get(r.install_id)
    if (list) list.push(r)
    else perInstall.set(r.install_id, [r])
    // Rows are one per install per day (the table's primary key).
    activeByDay.set(r.day, (activeByDay.get(r.day) ?? 0) + 1)
  }

  const cut7 = shiftDay(today, -6) // "over 7 days" = today and the 6 before
  const cut30 = shiftDay(today, -29)
  const active = { today: 0, d7: 0, d30: 0 }
  const newByDay = new Map<string, number>()
  const retention = { d1: { eligible: 0, returned: 0 }, d7: { eligible: 0, returned: 0 } }
  const recentPlatforms: string[] = []
  const recentVersions: string[] = []

  for (const installDays of perInstall.values()) {
    installDays.sort((a, b) => a.day.localeCompare(b.day))
    const first = installDays[0]!.day
    const last = installDays[installDays.length - 1]!
    newByDay.set(first, (newByDay.get(first) ?? 0) + 1)
    if (last.day === today) active.today++
    if (last.day >= cut7) active.d7++
    if (last.day >= cut30) {
      active.d30++
      // Split by each active install's newest ping.
      recentPlatforms.push(last.platform)
      recentVersions.push(last.version)
    }
    // Day-N retention: seen again on day N or later after the first day, so
    // a single return on day 2 counts for day 1 but not for day 7.
    if (first <= shiftDay(today, -1)) {
      retention.d1.eligible++
      if (last.day >= shiftDay(first, 1)) retention.d1.returned++
    }
    if (first <= shiftDay(today, -7)) {
      retention.d7.eligible++
      if (last.day >= shiftDay(first, 7)) retention.d7.returned++
    }
  }

  const newPerDay: DayCount[] = []
  const activePerDay: DayCount[] = []
  for (let i = days - 1; i >= 0; i--) {
    const day = shiftDay(today, -i)
    newPerDay.push({ day, count: newByDay.get(day) ?? 0 })
    activePerDay.push({ day, count: activeByDay.get(day) ?? 0 })
  }

  return {
    today,
    installs: perInstall.size,
    active,
    newPerDay,
    activePerDay,
    retention,
    platforms: tally(recentPlatforms),
    versions: tally(recentVersions).slice(0, 5),
  }
}
