/**
 * Makes the launch film's sound effects with ElevenLabs, one short file each.
 *
 *   node scripts/social-studio/launch/effects.mjs <folder> [name …]
 *
 * Needs ELEVENLABS_API_KEY in the environment, and spends the account's credits.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const EFFECTS = {
  pop: [0.5, 'A single soft, short UI pop as an app window opens on a computer. Dry, clean, close, no reverb, no music.'],
  ping: [1.2, 'A single polite computer notification chime, two soft glassy notes, dry and short, no music.'],
  keys: [2.5, 'Fast typing on a quiet laptop keyboard, continuous, close, dry, no voice, no room noise.'],
  click: [0.5, 'One single crisp computer mouse click, close and dry.'],
  error: [0.7, 'A short dull computer error sound, one low muted double thud, dry, understated, not alarming.'],
  hit: [3, 'One single deep cinematic low hit, soft and heavy, with a short dark tail fading to silence. No melody, no riser.'],
}

const [folder, ...only] = process.argv.slice(2)
if (!folder || !process.env.ELEVENLABS_API_KEY) {
  console.error('usage: ELEVENLABS_API_KEY=… node scripts/social-studio/launch/effects.mjs <folder> [name …]')
  process.exit(1)
}
mkdirSync(folder, { recursive: true })
// One after another: small ElevenLabs plans refuse more than a few requests at once.
for (const [name, [seconds, text]] of Object.entries(EFFECTS)) {
  if (only.length && !only.includes(name)) continue
  const res = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ text, duration_seconds: seconds, prompt_influence: 0.6, model_id: 'eleven_text_to_sound_v2' }),
  })
  if (!res.ok) throw new Error(`${name}: ${res.status} ${(await res.text()).slice(0, 300)}`)
  writeFileSync(join(folder, `${name}.mp3`), Buffer.from(await res.arrayBuffer()))
  console.log(name, 'made')
}
