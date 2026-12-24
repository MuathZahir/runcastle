/**
 * Mixes the launch film's sound and puts it on the picture: the voice cut at
 * its pauses, the sound effects on their moments, and a quiet low tone under
 * both. The times come from timeline.mjs, which the picture is drawn from too,
 * and from what was clicked and typed while the scenes were filmed. The
 * captions are written beside the film, as <out>.vtt.
 *
 *   node scripts/social-studio/launch/mix.mjs <voice.mp3> <effects folder> <scenes folder> <silent.mp4> <out.mp4>
 *
 * Needs ffmpeg on the PATH (or FFMPEG=<path>). No network and no key.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { timeline } from './timeline.mjs'

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const here = dirname(fileURLToPath(import.meta.url))
const opening = read(join(here, 'opening.json'))
const { card, scenes, end, seconds, voice } = timeline(opening, read(join(here, 'film.json')))
const B = opening.beats
const [voiceFile, effects, filmed, picture, out] = process.argv.slice(2)
if (!out) {
  console.error('usage: node scripts/social-studio/launch/mix.mjs <voice.mp3> <effects folder> <scenes folder> <silent.mp4> <out.mp4>')
  process.exit(1)
}

/** Runs ffmpeg and gives back what it wrote to stderr. */
function ffmpeg(args) {
  const r = spawnSync(process.env.FFMPEG ?? 'ffmpeg', ['-hide_banner', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.status !== 0) throw new Error(r.error?.message ?? r.stderr.slice(-2000))
  return r.stderr
}
const peak = (file) => Number(/max_volume: (-?[\d.]+) dB/.exec(ffmpeg(['-i', file, '-af', 'volumedetect', '-f', 'null', '-']))[1])

/** What was clicked, pressed and typed in the filmed scenes, and the sounds film.json asks for, in the film's own seconds. */
const done = { click: [], enter: [], typed: [], pop: [], ping: [], shown: [], struck: [] }
for (const scene of scenes) {
  // What appears and what is crossed out: the titles, and the drawn scenes' own lines.
  if (scene.title) done.struck.push(scene.at + scene.swap)
  if (scene.beats) {
    done.shown.push(...(scene.beats.rows ?? scene.beats.shown).map((s) => scene.at + s))
    if (Array.isArray(scene.beats.struck)) done.struck.push(...scene.beats.struck.map((s) => scene.at + s))
    if (scene.beats.button) done.pop.push(scene.at + scene.beats.button)
  }
  if (scene.drawn) continue
  const track = read(join(filmed, scene.name, 'track.json'))
  const at = (f) => scene.at + f / track.fps
  done.click.push(...track.clicks.filter((c) => c.f / track.fps < scene.seconds).map((c) => at(c.f)))
  done.enter.push(...track.keys.map((k) => at(k.f + 8)))
  // The scene that types says when with a caption nobody sees.
  track.captions.forEach((c, i) => c.text === 'typing' && done.typed.push([at(c.f), at(track.captions[i + 1].f)]))
  for (const [name, s] of scene.sounds ?? []) done[name].push(scene.at + s)
}

/**
 * Each effect: the part of its file used, its loudness (peak, dB), and when it
 * plays. A moment may carry its own length, extra dB, pan (-1 to 1) and pitch.
 * After the card the sounds are the same ones, quieter: nothing shouts at you.
 */
const wall = B.needsYou.map((at, i) => ({ at, i })).sort((a, b) => a.at - b.at)
const PLAN = {
  pop: { cut: [0, 0.3], db: -19, at: [...B.open.map((at, i) => ({ at, pan: [-0.4, 0, 0.45, -0.4, 0, 0.45][i], pitch: 1 + i * 0.03 })), { at: B.look, pan: 0.3 }, ...done.pop.map((at) => ({ at, add: -2 })), ...done.shown.map((at) => ({ at, add: -8, pitch: 0.8 }))] },
  keys: { cut: [0, 2.4], db: -20, at: [...[B.request, B.tell, B.tellAgain, B.tellThird].map(([from, to], i) => ({ at: from, length: to - from + 0.06, add: i, pan: -0.25 })), ...done.typed.map(([from, to]) => ({ at: from, length: to - from + 0.06 }))] },
  ping: { cut: [0, 0.8], db: -15, at: [{ at: B.ping, pan: 0.4 }, { at: B.toast, pan: 0.4, add: -3 }, ...wall.map(({ at, i }, n) => ({ at, add: -6 + n, pan: [-0.5, 0, 0.5, -0.5, 0, 0.5][i], pitch: 1 + n * 0.045 })), ...done.ping.map((at) => ({ at, add: -7, pitch: 0.84 }))] },
  click: { cut: [0.07, 0.2], db: -20, at: [...[B.wrong, B.wrongAgain, B.found, B.yes, B.send, B.retry, B.retryAgain, ...done.click].map((at) => ({ at })), ...done.enter.map((at) => ({ at, add: 2, pitch: 0.8 })), ...done.struck.map((at) => ({ at, add: -3, pitch: 0.62 }))] },
  error: { cut: [0, 0.4], db: -14, at: [B.error, B.errorAgain, B.errorThird].map((at, n) => ({ at, add: n, pan: 0.2 })) },
  hit: { cut: [0, 3], db: -5, at: [{ at: B.hit - 0.03 }, { at: end.at + 0.24, add: -5 }] },
}

const inputs = ['-i', voiceFile]
const chains = []
// amix takes its clock from its first input, so that one is silence from the very first moment.
const mixed = ['[clock]']
const place = (at) => `adelay=${Math.round(Math.max(0, at) * 1000)}:all=1`

// The voice, brought to a steady level first so the effects can be set against it.
chains.push(`[0:a]aresample=48000,highpass=f=70,loudnorm=I=-16:TP=-2:LRA=9,aresample=48000,asplit=${voice.length}${voice.map((_, i) => `[v${i}]`).join('')}`)
voice.forEach((s, i) => {
  const length = s.to - s.from
  chains.push(`[v${i}]atrim=${s.from}:${s.to},asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st=${length - 0.08}:d=0.08,aformat=channel_layouts=stereo,${place(s.at)}[vo${i}]`)
  mixed.push(`[vo${i}]`)
})

Object.entries(PLAN).forEach(([name, { cut, db, at }], n) => {
  const file = join(effects, `${name}.mp3`)
  inputs.push('-i', file)
  const lift = db - peak(file)
  chains.push(`[${n + 1}:a]aresample=48000,aformat=channel_layouts=mono,atrim=${cut[0]}:${cut[1]},asetpts=PTS-STARTPTS,asplit=${at.length}${at.map((_, i) => `[${name}${i}]`).join('')}`)
  at.forEach((e, i) => {
    const length = Math.min(e.length ?? Infinity, cut[1] - cut[0])
    const pitch = e.pitch && e.pitch !== 1 ? `asetrate=${Math.round(48000 * e.pitch)},aresample=48000,` : ''
    const side = e.pan ?? 0
    const [l, r] = [Math.cos(((side + 1) * Math.PI) / 4) * 1.414, Math.sin(((side + 1) * Math.PI) / 4) * 1.414]
    chains.push(`[${name}${i}]atrim=0:${length},asetpts=PTS-STARTPTS,afade=t=out:st=${Math.max(0, length - 0.06)}:d=0.06,${pitch}volume=${lift + (e.add ?? 0)}dB,pan=stereo|c0=${l.toFixed(3)}*c0|c1=${r.toFixed(3)}*c0,${place(e.at)}[${name}o${i}]`)
    mixed.push(`[${name}o${i}]`)
  })
})

// The tone: three low notes that breathe slowly. It stops dead at the opening's cut, so the card lands in silence, and comes back with runcastle.
const breath = '(0.8+0.2*sin(2*PI*0.11*t))'
const tone = (wide) => `${breath}*(0.5*sin(2*PI*65.4*t)+0.42*sin(2*PI*130.8*t+${wide})+0.2*sin(2*PI*196.2*t+${wide * 2}))`
const TONES = [
  { from: 0, to: B.cut, rise: 1.2, fall: 0.03 },
  { from: card.at + 0.6, to: seconds, rise: 2, fall: 3 },
]
TONES.forEach(({ from, to, rise, fall }, i) => {
  const length = to - from
  chains.push(`aevalsrc='${tone(0)}|${tone(0.7)}':s=48000:d=${length},volume=-33dB,afade=t=in:d=${rise},afade=t=out:st=${length - fall}:d=${fall},${place(from)}[tone${i}]`)
  mixed.push(`[tone${i}]`)
})

const raw = `${out}.wav`
chains.push(`anullsrc=r=48000:cl=stereo:d=${seconds}[clock]`)
chains.push(`${mixed.join('')}amix=inputs=${mixed.length}:normalize=0:duration=longest,apad,atrim=0:${seconds}[out]`)
ffmpeg([...inputs, '-filter_complex', chains.join(';'), '-map', '[out]', '-c:a', 'pcm_f32le', raw])

// Mastered to -14 LUFS with one steady gain, so the quiet parts stay quiet; the limiter only catches peaks.
const loudness = (file) => Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(ffmpeg(['-i', file, '-af', 'ebur128', '-f', 'null', '-']).split('Summary:')[1])[1])
const gain = -14 - loudness(raw)
ffmpeg(['-i', picture, '-i', raw, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `volume=${gain}dB,alimiter=limit=0.87:level=false:attack=2:release=60`, '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out])
rmSync(raw)

// The spoken words as captions a visitor can switch on, a line each, held until just after it is said.
const clock = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23)
const cues = voice.map((v, i) => `${clock(v.at)} --> ${clock(Math.min(v.at + v.to - v.from + 0.25, voice[i + 1]?.at ?? seconds))}\n${v.text}`)
writeFileSync(out.replace(/\.mp4$/, '.vtt'), `WEBVTT\n\n${cues.join('\n\n')}\n`)
console.log(`${out}: ${loudness(out)} LUFS`)
