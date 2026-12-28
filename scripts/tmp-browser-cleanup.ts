import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.RUNCASTLE_DATA_DIR ??= mkdtempSync(join(tmpdir(), 'rc-'))
const { agentBrowserEnv, browsersDir, closeBrowsers, closeLeftoverBrowsers, findOnPath, runCommand } = await import('../packages/server/src/services/agent-browsers')
const { listProcesses } = await import('../packages/server/src/services/leftover-agents')
const { probeDriveHostAsync } = await import('../packages/server/src/services/drive-host')
const { reviewToolProbes } = await import('../packages/server/src/doctor/doctor')

const win = process.platform === 'win32'
const bin = findOnPath('agent-browser')!
let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++ }
const ab = async (id: string, ...args: string[]) => {
  const ok = await runCommand(bin, args, { env: agentBrowserEnv(id), timeoutMs: 60_000 })
  if (!ok) console.log(`  (agent-browser ${args.join(' ')} failed)`)
  return ok
}
const pidOf = (id: string, s: string) => Number(readFileSync(join(browsersDir(id), `${s}.pid`), 'utf8'))
type P = Awaited<ReturnType<typeof listProcesses>>[number]
const name = (p: P) => `${(p.exe ?? p.command).split(/[\\/]/).pop()}(${p.pid})`
function tree(procs: P[], root: number): P[] {
  const pids = new Set([root])
  for (let grew = true; grew; ) { grew = false; for (const p of procs) if (!pids.has(p.pid) && pids.has(p.ppid)) { pids.add(p.pid); grew = true } }
  return procs.filter((p) => pids.has(p.pid))
}
const still = async (was: P[]) => (await listProcesses()).filter((p) => was.some((w) => w.pid === p.pid && Math.abs((w.startedAt ?? 0) - (p.startedAt ?? 0)) < 5000))
function freeze(pid: number) {
  if (!win) return void process.kill(pid, 'SIGSTOP')
  execFileSync('powershell.exe', ['-NoProfile', '-Command',
    `$t = Add-Type -PassThru -Name N -Namespace W -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);'; $h=(Get-Process -Id ${pid}).Handle; exit $t::NtSuspendProcess($h)`], { stdio: 'inherit' })
}
const page = 'data:text/html,<h1>hi</h1>'

console.log(reviewToolProbes(await probeDriveHostAsync(), process.platform))

// Must survive everything: another chat's session, and a Chrome of the person's own.
await ab('other', '--session', 'other1', 'open', page)
const otherTree = tree(await listProcesses(), pidOf('other', 'other1'))
const chrome = otherTree.find((p) => /chrome/i.test(name(p)) && /user-data-dir/.test(p.command))
const exe = win && chrome ? /^"([^"]+)"|^(\S+)/.exec(chrome.command)?.slice(1).find(Boolean) : chrome?.exe
const own = spawn(exe!, ['--headless=new', '--no-sandbox', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'own-'))}`, 'about:blank'], { stdio: 'ignore', detached: !win })
await Bun.sleep(3000)
const ownTree = tree(await listProcesses(), own.pid!)
console.log('other:', otherTree.map(name).join(' '), '\nown chrome:', ownTree.map(name).join(' '))
check(otherTree.length > 1 && ownTree.length > 1, 'the two that must survive are running')

for (const mode of ['clean', 'frozen', 'helper-gone', 'boot'] as const) {
  console.log(`\n== ${mode}`)
  const id = `chat-${mode}`
  await ab(id, '--session', `${mode}1`, 'open', page)
  await ab(id, '--session', `${mode}2`, 'open', page)
  const video = join(process.env.RUNCASTLE_DATA_DIR!, `${mode}.webm`)
  await ab(id, '--session', `${mode}1`, 'record', 'start', video)
  await Bun.sleep(3000)
  const procs = await listProcesses()
  const mine = [...tree(procs, pidOf(id, `${mode}1`)), ...tree(procs, pidOf(id, `${mode}2`))]
  console.log('before:', mine.map(name).join(' '))
  check(mine.some((p) => /ffmpeg/i.test(name(p))), 'a recorder is running')
  check(mine.filter((p) => /^agent-browser/i.test(name(p))).length === 2, 'two helpers are running')
  if (mode === 'frozen') freeze(pidOf(id, `${mode}1`))
  if (mode === 'helper-gone') for (const s of [1, 2]) process.kill(pidOf(id, `${mode}${s}`), 'SIGKILL')
  const t = Date.now()
  if (mode === 'boot') console.log(await closeLeftoverBrowsers((x) => x === 'other'))
  else console.log(await closeBrowsers(id))
  const left = await still(mine)
  check(left.length === 0, `${mode}: nothing left after ${Date.now() - t} ms${left.length ? `: ${left.map(name).join(' ')}` : ''}`)
  check(!existsSync(browsersDir(id)), `${mode}: its folder is gone${existsSync(browsersDir(id)) ? `: ${readdirSync(browsersDir(id))}` : ''}`)
  check((await still(otherTree.filter((p) => /^agent-browser/i.test(name(p)) || p === chrome))).length === 2, `${mode}: the other chat's session survives`)
  check((await still(ownTree.slice(0, 1))).length === 1, `${mode}: the person's own Chrome survives`)
}
console.log('\n== end')
await closeBrowsers('other')
check((await still(otherTree)).length === 0, 'the other chat closes when its turn comes')
if (win) execFileSync('taskkill', ['/T', '/F', '/PID', String(own.pid)]); else process.kill(-own.pid!, 'SIGKILL')
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
