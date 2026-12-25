// The values the your-turn mod keeps in `$.state`, declared for the engine
// and for every plugin that reads them.

/**
 * Where a session is listed: it waits on the person (`blocked`), waits for a
 * review (`review`), finished unseen (`unseen`), ended on a proposal of
 * Claude's own that the person never asked for (`offer`), had its next action
 * found already carried out (`verified`), or is still working. A `seen`
 * session (finished, and opened since) is listed only once the model finds
 * something in it.
 */
export type YourTurnKind =
  | 'blocked'
  | 'review'
  | 'offer'
  | 'unseen'
  | 'verified'
  | 'seen'
  | 'running'

/**
 * What the model concluded from the session's recent transcript: the person
 * still has something to do (`todo`), Claude ended on an unasked-for proposal
 * the person may take or leave (`offer`), nothing is left (`done`, and the row
 * is not shown), it could not tell (`unclear`), or it has not answered yet.
 */
export type YourTurnVerdict = 'todo' | 'offer' | 'done' | 'unclear' | 'pending'

/**
 * Whether the next action was found carried out, by a checker with read-only
 * tools: `done` (the row moves to the confirmed group), `not_done`, `unverifiable`, or
 * `checking` while the checker runs.
 */
export type YourTurnVerified = 'done' | 'not_done' | 'unverifiable' | 'checking'

/** One session in the pane. */
export type YourTurnRow = {
  /** The app's session id (`local_…`). */
  id: string
  title: string
  /** The `claude://` link that opens the session in the app, when known. */
  link?: string
  kind: YourTurnKind
  /** What the app itself recorded: its needs-action text or the last recap. */
  detail?: string
  /** The model's verdict on the session; absent for a running one. */
  verdict?: YourTurnVerdict
  /** The next action for the person (`todo`), or what Claude proposed (`offer`), in the model's words. */
  action?: string
  /** Why the model concluded so, in one sentence, when it gave one. */
  reason?: string
  /** The model found the next step hanging on something yet to happen: the row is not listed. */
  waiting?: true
  /** How a checker could confirm the action was carried out, when the model saw a way. */
  verify?: string
  /** What the checker found, when one ran. */
  verified?: YourTurnVerified
  /** The checker's evidence, in one sentence. */
  evidence?: string
  /** The session's last activity, in milliseconds since the epoch. */
  lastActivityAt: number
  /** The person pressed the row's check: it lights up (`on`), fades, then the row goes. */
  checked?: 'on' | 'fading'
}

/** The pane's data: the rows of the last refresh and when it ran. */
export type YourTurnSnapshot = {
  rows: YourTurnRow[]
  fetchedAt: number
  error?: string
  /** Why the last inference got no answer from the model, when it did not. */
  inferError?: string
  /** True from a refresh's start (or a press on the refresh button) until the rows are drawn anew. */
  isRefreshing?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'your-turn': {
      snapshot: YourTurnSnapshot
      /** Session id → the lastActivityAt the person dismissed it at. */
      dismissed: Record<string, number>
      /** Group kind → whether the person opened it (the confirmed group starts folded). */
      expanded: Record<string, boolean>
      /** True while this session's pane shows the sample rows of `/your-turn demo` in place of the person's sessions. */
      demo: boolean
    }
  }
}
