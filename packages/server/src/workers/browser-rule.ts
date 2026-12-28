/**
 * The browser rule a worker carries (agents-leave-no-browsers-behind), in the
 * words the lead's skill holds. Runcastle closes what is left when the agent
 * stops; this keeps a long conversation from piling browsers up until then.
 */
export const BROWSER_RULE =
  "Close each `agent-browser` session, even when a script fails: `trap 'agent-browser --session <name> close' EXIT`."
