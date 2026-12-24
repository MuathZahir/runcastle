/**
 * When everything in the launch film happens, in seconds from its first frame.
 * The picture (remotion/Launch.tsx) and the sound (mix.mjs) both ask here, so
 * they cannot drift apart. opening.json holds the opening's times, film.json
 * the card's, the scenes' and the end card's, each counted from its own start.
 *
 * @param {typeof import('./opening.json')} opening
 * @param {typeof import('./film.json')} film
 */
export function timeline(opening, film) {
  const card = { ...film.card, at: opening.seconds }
  let at = card.at + card.seconds
  const scenes = film.scenes.map((scene) => {
    // A scene's title is what used to go wrong, struck out for what happens now: `swap` seconds in.
    const placed = { ...scene, at, swap: scene.swap ?? 1.3 }
    at += scene.seconds
    return placed
  })
  const end = { ...film.end, at }
  const said = (/** @type {{ from: number, to: number, at: number, text: string }} */ line, from = 0) => ({ ...line, at: from + line.at })
  return {
    card,
    scenes,
    end,
    seconds: at + film.end.seconds,
    /** Every spoken line: the part of the voice's file it is, and when it starts. */
    voice: [...opening.voice.map((v) => said(v)), said(film.card.voice, card.at), ...scenes.flatMap((s) => s.voice.map((v) => said(v, s.at)))],
  }
}
