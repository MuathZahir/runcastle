import type { PushedQuestion } from '../src/components/chat/thread/QuestionsDock'

/**
 * A grill on "Export notes as PDF", as a lead would push it while it reads the
 * code: each question stands alone (decision 6), prose first with its pick
 * (decision 4), one of them truly one of a few.
 */

export const LONG_NOTES: PushedQuestion = {
  id: 'pq_long',
  title: 'Very long notes',
  question: 'What should happen when a note is too long for a sensible PDF, say over 200 pages?',
  context:
    'Rendering runs on the server and holds the whole document in memory. A 500-page note takes about 40 seconds and 300 MB, and the request times out at 30 seconds today. ' +
    'Streaming the pages out as they render fixes the timeout and keeps memory flat, at the cost of a progress bar the browser cannot show, since the size is not known up front. ' +
    'Refusing over a limit is one line of code but needs a message that explains it.',
  recommendation: 'Export it anyway but stream it, so it never times out. Long notes are rare and refusing one would feel broken.',
}

export const IMAGES: PushedQuestion = {
  id: 'pq_images',
  title: 'Pictures in notes',
  question: 'Do pictures in a note go into the PDF?',
  context: 'Notes can hold pasted screenshots. Today they are stored as links to our bucket, so the server would fetch each one while it builds the PDF.',
  recommendation: 'Yes, at their size on screen, capped at the page width. A PDF without the screenshots loses most of what people paste.',
}

export const PAGE_SIZE: PushedQuestion = {
  id: 'pq_page',
  title: 'Page size',
  question: 'Which page size should the PDF use?',
  context: 'Most of your users are in Europe, a fifth in the US.',
  recommendation: 'Follow the browser’s locale: nobody has to choose, and nobody gets the wrong paper.',
  options: [
    { label: 'A4', description: 'The default almost everywhere outside North America' },
    { label: 'Letter', description: 'US and Canada' },
    { label: 'Follow the browser locale', description: 'A4 or Letter, from where the person is' },
  ],
}

export const FILE_NAME: PushedQuestion = {
  id: 'pq_name',
  title: 'File name',
  question: 'What should the downloaded file be called?',
  context: 'Two notes often share a title (“Meeting notes”), and the browser then adds “(1)”, “(2)”.',
  recommendation: 'The title and the date, “Meeting notes 2026-10-26.pdf”, so a folder of them sorts and tells them apart.',
}

/** Pushed by the agent after an answer reached it, to show a question arriving. */
export const ARRIVING: PushedQuestion = {
  id: 'pq_links',
  title: 'Links between notes',
  question: 'What should links to other notes become in the PDF?',
  context: 'Notes link to each other (`[[Quarterly plan]]`), and in a PDF those links lead nowhere. I can print them as plain text, or add the linked note’s title and date in a footnote.',
  recommendation: 'Plain text. Footnotes are a feature of their own; park it if you want it later.',
}

export const SEVERAL: PushedQuestion[] = [LONG_NOTES, IMAGES, PAGE_SIZE, FILE_NAME]
