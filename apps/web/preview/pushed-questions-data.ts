import type { PushedQuestion } from '../src/components/chat/thread/QuestionsDock'

/**
 * A grill on "Export notes as PDF", as a lead would push it while it reads the
 * code: each question stands alone (decision 6), prose first with its pick
 * (decision 4) and its context in Markdown, one of them truly one of a few.
 */

export const LONG_NOTES: PushedQuestion = {
  id: 'pq_long',
  title: 'Very long notes',
  question: 'What should happen when a note is too long for a sensible PDF, say over 200 pages?',
  context: [
    'Rendering runs on the server and holds the whole document in memory:',
    '',
    '- a **500-page** note takes about 40 s and 300 MB;',
    '- the request times out at **30 s** today (`EXPORT_TIMEOUT` in `server/export.ts`).',
    '',
    'Streaming the pages out as they render fixes the timeout and keeps memory flat. The browser just can’t show a progress bar.',
    '',
    'I’d stream it: long notes are rare, and refusing one would feel broken.',
  ].join('\n'),
  pick: { answer: 'Export it anyway, streamed so it never times out' },
}

export const IMAGES: PushedQuestion = {
  id: 'pq_images',
  title: 'Pictures in notes',
  question: 'Do pictures in a note go into the PDF?',
  context: 'Notes hold pasted screenshots as links to our bucket, so the server fetches each one while it builds the PDF. Without them a PDF loses most of what people paste.',
  pick: { answer: 'Yes, at their size on screen, capped at the page width' },
}

export const PAGE_SIZE: PushedQuestion = {
  id: 'pq_page',
  title: 'Page size',
  question: 'Which page size should the PDF use?',
  context: 'Most of your users are in Europe, a fifth in the US. Following the browser locale means nobody has to choose, and nobody gets the wrong paper.',
  pick: { answer: 'Follow the browser locale' },
  options: [
    { label: 'A4', description: 'Almost everywhere outside North America' },
    { label: 'Letter', description: 'US and Canada' },
    { label: 'Follow the browser locale', description: 'A4 or Letter, from where the person is' },
  ],
}

export const FILE_NAME: PushedQuestion = {
  id: 'pq_name',
  title: 'File name',
  question: 'What should the downloaded file be called?',
  context: 'Two notes often share a title (“Meeting notes”), and the browser then adds “(1)”, “(2)”. With the date, a folder of them sorts and tells them apart.',
  pick: { answer: 'The title and the date: “Meeting notes 2026-10-26.pdf”' },
}

/** Pushed by the agent after an answer reached it, to show a question arriving. */
export const ARRIVING: PushedQuestion = {
  id: 'pq_links',
  title: 'Links between notes',
  question: 'What should links to other notes become in the PDF?',
  context: 'Notes link to each other (`[[Quarterly plan]]`), and in a PDF those links lead nowhere. Footnotes with the linked note’s title would be a feature of their own.',
  pick: { answer: 'Plain text' },
}

export const SEVERAL: PushedQuestion[] = [LONG_NOTES, IMAGES, PAGE_SIZE, FILE_NAME]
