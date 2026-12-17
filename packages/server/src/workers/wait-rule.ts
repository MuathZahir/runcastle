/**
 * The waiting rule a worker carries (agents-test-and-wait-without-wasting-time
 * decisions 2 and 6): the lead's skill holds the same words, plus "when you wait
 * for a worker, end your turn", which a worker has no use for. Build and drive
 * workers carry it; the Review worker's briefing is left alone.
 */
export const WAIT_RULE =
  'Never sleep for a fixed time. Wait with a command that returns the moment the thing finishes, checking every few seconds, with a time limit.'
