import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type {
  YourTurnKind,
  YourTurnRow,
  YourTurnSnapshot,
  YourTurnVerdict,
  YourTurnVerified,
} from '../types'
import { demoRows } from './demo'
import { languageOf, stringsFor } from './strings'
import type { HintKey, Language, Strings } from './strings'

// The language of the pane and of the prompts: the `language` option, read in register.
let language: Language = 'en'
// The language the options name. A demo may draw in another one (`/your-turn demo ja`) until it ends.
let configuredLanguage: Language = language
// Every word the pane shows and the model reads comes from this table.
let t: Strings = stringsFor(language)

/**
 * Where this language's verdicts are kept. Each language has its own map, so a
 * verdict is only ever read by the prompt that judged it, and switching the
 * language back asks nothing again. Japanese has the plain key: it is where
 * verdicts were kept before there was a second language.
 */
const verdictsKey = (): string => (language === 'ja' ? VERDICTS_KEY : `${VERDICTS_KEY}.${language}`)

// The pane and the slash command share this name.
const PANE = 'your-turn'
const TITLE = 'Your turn'

// The desktop app's own MCP servers, spelled as their tool names are.
const SESSIONS_SERVER = 'ccd_session_mgmt'
const SIDEBAR_SERVER = 'ccd_sidebar'

// `$.store` keys: kept across sessions.
const HIDDEN_KEY = 'hiddenByPerson'
const DISMISSED_KEY = 'dismissed'
const DISMISSED_LOG_KEY = 'dismissedLog'
// The Japanese prompt's verdicts; any other language's are under `verdicts.<language>` (verdictsKey).
const VERDICTS_KEY = 'verdicts'
const VERIFICATIONS_KEY = 'verifications'
const LEASES_KEY = 'leases'
// The checker's tool errors, verbatim, for reading the store when a check fails.
const CHECKER_LOG_KEY = 'checkerLog'
// Each step of a pressed check, timestamped (`/your-turn log` prints the last ones):
// a press that shows nothing on screen can still be traced.
const CHECK_LOG_KEY = 'checkLog'
const CHECK_LOG_KEEP = 60
// Each step of an inference, the same way: which sessions were asked, what came back.
const INFER_LOG_KEY = 'inferLog'

// A pressed check makes the whole row glow green for a moment (its background
// tinted, the title and the check in this green), then fainter, then the row
// goes. Slow enough to be seen: the surface redraws at its own rate, so a
// short hold can be skipped over.
const GLOW: Color = '#3ddc84'
// The desktop draws the glow as a see-through SVG over the row, animated by its
// own CSS: a green light sweeping in from the left, held, then fading out.
const GLOW_SWEEP_MS = 900
const GLOW_SWEEP_SVG =
  // Svg without a width prop uses the markup's intrinsic width, capped to its
  // slot. A percentage alone leaves the isolated frame with a fallback width.
  `<svg xmlns="http://www.w3.org/2000/svg" width="4096" height="600" viewBox="0 0 100 100" preserveAspectRatio="none">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0">` +
  `<stop offset="0" stop-color="#22c55e" stop-opacity="0.42"/>` +
  `<stop offset="1" stop-color="#22c55e" stop-opacity="0.2"/>` +
  `</linearGradient></defs>` +
  `<style>` +
  `html,body{margin:0;width:100%;height:100%;overflow:hidden}svg{display:block;width:100%;height:100%}` +
  `.glow{animation:glow-sweep ${GLOW_SWEEP_MS}ms ease both}` +
  `@keyframes glow-sweep{0%{opacity:0;clip-path:inset(0 100% 0 0)}40%,65%{opacity:1;clip-path:inset(0)}100%{opacity:0;clip-path:inset(0)}}` +
  `</style>` +
  `<rect class="glow" width="100" height="100" fill="url(#g)"/></svg>`
// The overlay is drawn this tall and clipped to the row (a row is a few lines).
const GLOW_HEIGHT_PX = 600
// The check column's width, in cells.
const CHECK_COLUMNS = 4
// The shared count badge background; foldable headers draw it in group-toggle.tsx.
const BADGE_BACKGROUND = 'rgba(128,128,128,0.16)'
// The row's texts stay for the sweep and the hold, dim while the light fades,
// and the row goes once it is dark.
const CHECK_HOLD_MS = 650
const CHECK_FADE_MS = 350

const REFRESH_MS = 30_000
const ROSTER_LIMIT = 60
const PER_GROUP = 8
// A finished session this recent is a candidate even when the person has
// opened it since: the model, not the pane, decides whether it waits on them.
// A session the model found a todo in stays past it, until the person checks
// it off or the checker finds it done: a task left untouched for a week is
// still the person's.
const CANDIDATE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const DETAIL_CHARS = 120

// The model reads this much of a session's end, this many sessions a refresh
// (at once). Enough turns to see what the person set out to do, not only how
// the last reply ended.
const TRANSCRIPT_MESSAGES = 80
const TRANSCRIPT_CHARS = 32_000
// The transcript is compacted before the model reads it: the person's own
// words whole, each reply of the assistant cut to its head and tail, and only
// the last reply whole (what is pending is written there).
const USER_BLOCK_CHARS = 2_000
const ASSISTANT_HEAD_CHARS = 240
const ASSISTANT_TAIL_CHARS = 320
const LAST_ASSISTANT_CHARS = 4_000
const INFER_PER_REFRESH = 8
const INFER_TIMEOUT_MS = 90_000
const INFER_RETRY_MS = 10 * 60 * 1000

// The checker: the model picks read-only tools, the mod calls them, the
// model judges what came back. A few rows a refresh, one at a time.
const CHECK_PER_REFRESH = 2
const CHECK_STEPS = 8
const CHECK_CONTEXT_CHARS = 3_000
const CHECK_RESULT_CHARS = 8_000
const CHECK_TOOL_DESCRIPTION_CHARS = 420
const CHECK_RECHECK_MS = 12 * 60 * 60 * 1000
const CHECK_RETRY_UNVERIFIABLE_MS = 60 * 60 * 1000

// Another session with this pane open may be working on the same row: a
// lease this fresh means leave it to them.
const LEASE_MS = 5 * 60 * 1000

// Bumped when a prompt or the reading of an answer changes: older cached
// answers are then asked again.
const VERDICT_VERSION = 8
const VERIFY_VERSION = 4
const DEFAULT_MODEL = 'claude-opus-5-5'

const snapshot = atom({ plugin: 'your-turn', key: 'snapshot' } as const, {
  rows: [],
  fetchedAt: 0,
} as YourTurnSnapshot)
const dismissed = atom(
  { plugin: 'your-turn', key: 'dismissed' } as const,
  {} as Record<string, number>,
)
const expanded = atom(
  { plugin: 'your-turn', key: 'expanded' } as const,
  {} as Record<string, boolean>,
)
// `/your-turn demo`: this session's pane shows sample rows. While it is on the
// mod reads no session, asks no model and writes nothing to the store.
const demo = atom({ plugin: 'your-turn', key: 'demo' } as const, false)

// Groups that start folded, showing their count alone until pressed.
const FOLDED_BY_DEFAULT: ReadonlySet<YourTurnKind> = new Set(['verified'])

type Group = { kind: keyof Strings['groups']; mark: string; color: Color }

const GROUPS: readonly Group[] = [
  { kind: 'blocked', mark: '●', color: 'warning' },
  { kind: 'review', mark: '◆', color: 'suggestion' },
  { kind: 'offer', mark: '◇', color: 'subtle' },
  { kind: 'unseen', mark: '○', color: 'success' },
  { kind: 'verified', mark: '✓', color: 'success' },
  { kind: 'running', mark: '◌', color: 'inactive' },
]

const ORDER: Record<YourTurnKind, number> = {
  blocked: 0,
  review: 1,
  offer: 2,
  unseen: 3,
  verified: 4,
  running: 5,
  seen: 6,
}

/** One row of the app's `list_sessions` answer. */
type RosterEntry = {
  sessionId: string
  title?: string
  isRunning?: boolean
  isArchived?: boolean
  lastActivityAt?: string
  link?: string
}

/** What the app's own per-session metadata file says about a session. */
type SessionMeta = {
  lastFocusedAt?: number
  lastActivityAt?: number
  completedTurns?: number
  category?: string
  detail?: string
  needsAction?: string
  recap?: string
}

type MetaFile = { path: string; mtimeMs: number }

/**
 * The model's answer for a session, valid while its activity stands at `at`,
 * the prompt at version `v` and the configured model at `model`.
 */
type Verdict = {
  at: number
  v: number
  model: string
  status: Exclude<YourTurnVerdict, 'pending'>
  action?: string
  reason?: string
  verify?: string
  /** The model answered `waiting`: the next step hangs on something yet to happen. Kept beside an `unclear` status. */
  waiting?: true
  /** For a waiting one, when the thing waited on is due (ms): past it, the session is judged anew. */
  until?: number
  /** A fingerprint of the words it was asked over: the same words are not asked again. */
  input?: string
}

/** What the checker found for a session's action, valid while its activity stands at `at`. */
type Verification = {
  at: number
  v: number
  result: Exclude<YourTurnVerified, 'checking'>
  evidence?: string
  when: number
}

type Finding = Pick<Verification, 'result' | 'evidence'>

/** A read-only tool the checker may call, as the model reads it. */
type ToolBrief = { name: string; description: string }

// Parsed metadata by session id, kept while the file's mtime stands. Module
// state: a reload drops it and the next refresh reads the files again.
const metaCache = new Map<string, { mtimeMs: number; meta: SessionMeta }>()

// The model's verdicts and the checker's findings, mirrored from `$.store`
// at start and at each refresh, and written through.
let verdictCache: Record<string, Verdict> = {}
let verificationCache: Record<string, Verification> = {}

// When a session's inference last failed, so it is not retried every refresh.
const failedAt = new Map<string, number>()

// The model that infers next actions; '' turns the inference off.
let inferModel = DEFAULT_MODEL

// The model that answered last: the configured one, or the session's own
// when the configured one is refused (an id or alias the API does not serve).
let activeModel: string | undefined

// The read-only MCP tools the checker may call, from the session's own list.
let checkerTools: ToolBrief[] = []

/**
 * The arguments of the tools the checker uses most, in the model's words, since
 * the engine hands a plugin a tool's name and description but not its schema.
 * Matched by the end of the tool's name; the first match is used.
 */
const PARAM_HINTS: readonly ({ test: RegExp } & ({ hint: string } | { key: HintKey }))[] = [
  { test: /__slack_search_public(_and_private)?$/, key: 'slackSearch' },
  { test: /__slack_search_users$/, key: 'slackSearchUsers' },
  { test: /__slack_search_channels$/, hint: 'keywords: string[], natural_language_query: string' },
  { test: /__slack_read_thread$/, hint: 'channel_id: string (C…), thread_ts: string' },
  { test: /__slack_read_channel$/, hint: 'channel_id: string (C…), limit?: number' },
  { test: /__slack_read_user_profile$/, hint: 'user_id: string (U…)' },
  { test: /__search_threads$/, key: 'gmailSearch' },
  { test: /__get_thread$/, hint: 'threadId: string' },
  { test: /__get_message$/, hint: 'messageId: string' },
  { test: /__search_events$/, key: 'searchEvents' },
  { test: /^mcp__(?!ccd_)[^_].*__list_events$/, key: 'calendarListEvents' },
  { test: /__get_event$/, hint: 'eventId: string, calendarId?: string' },
  { test: /__notion-search$/, key: 'notionSearch' },
  { test: /__notion-fetch$/, key: 'notionFetch' },
  { test: /^mcp__github__search_(issues|commits|code)$/, key: 'githubSearch' },
  { test: /^mcp__github__list_commits$/, key: 'githubListCommits' },
  { test: /^mcp__github__get_commit$/, hint: 'owner: string, repo: string, sha: string' },
  { test: /^mcp__github__list_branches$/, hint: 'owner: string, repo: string, perPage?: number' },
  { test: /^mcp__github__get_file_contents$/, hint: 'owner: string, repo: string, path: string, ref?: string' },
  { test: /^mcp__github__list_pull_requests$/, hint: 'owner: string, repo: string, state?: "open"|"closed"|"all", perPage?: number' },
  { test: /^mcp__github__pull_request_read$/, hint: 'method: "get"|"get_diff"|"get_status"|"get_files"|"get_reviews"|"get_review_comments"|"get_comments", owner: string, repo: string, pullNumber: number' },
  { test: /^mcp__ccd_session_mgmt__search_session_transcripts$/, key: 'transcriptSearch' },
  { test: /^mcp__ccd_session_mgmt__list_events$/, key: 'sessionEvents' },
  { test: /^mcp__ccd_session_mgmt__get_session$/, hint: 'session_id: string (local_…)' },
  { test: /^mcp__ccd_session_mgmt__list_sessions$/, hint: 'limit?: number' },
  { test: /__get_issue$/, key: 'getIssue' },
  { test: /__list_comments$/, hint: 'issueId: string' },
  { test: /__list_issues$/, hint: 'query?: string, limit?: number' },
  { test: /__search_issues$/, hint: 'query?: string, limit?: number' },
  { test: /__get_issue_messages$/, hint: 'issue_id: string' },
]

const hintFor = (name: string): string | undefined => {
  const found = PARAM_HINTS.find(one => one.test.test(name))

  return found === undefined ? undefined : 'key' in found ? t.hints[found.key] : found.hint
}

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const textOf = (result: { content: readonly { type: string; text?: string }[] }): string =>
  result.content
    .filter(block => block.type === 'text')
    .map(block => block.text ?? '')
    .join('')

/** How many cells a label takes: a full-width character two, any other one. */
const cellsOf = (text: string): number =>
  [...text].reduce(
    (cells, ch) => cells + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(ch) ? 2 : 1),
    0,
  )

const clip = (text: string, max = DETAIL_CHARS): string => {
  const line = text.replace(/\s+/g, ' ').trim()

  return line.length > max ? `${line.slice(0, max)}…` : line
}

const ago = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 1) return t.ago.now
  if (minutes < 60) return t.ago.minutes(minutes)
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t.ago.hours(hours)

  return t.ago.days(Math.floor(hours / 24))
}

/** Fire-and-forget: a refusal from the host is not an unhandled rejection. */
const quietly = (work: Promise<unknown>): void => {
  void work.catch(() => undefined)
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** The first JSON object in a reply, or undefined. */
const jsonIn = (text: string): Record<string, unknown> | undefined => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1))

    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// The store: maps written through, merged with what other sessions wrote.

const readMap = async ($: EngineInterface, key: string): Promise<Record<string, unknown>> => {
  const kept = await $.store.get(key).catch(() => undefined)

  return isRecord(kept) ? kept : {}
}

// Store patches run one at a time: each read-merge-write completes before
// the next starts, so parallel inferences do not overwrite each other's entry.
let storeQueue: Promise<unknown> = Promise.resolve()

/** Merges `patch` into the stored map under `key` (a null value removes the entry). */
const patchMap = (
  $: EngineInterface,
  key: string,
  patch: Record<string, unknown | null>,
): Promise<Record<string, unknown>> => {
  const run = storeQueue.then(async () => {
    const merged = { ...(await readMap($, key)) }
    for (const [id, value] of Object.entries(patch)) {
      if (value === null) delete merged[id]
      else merged[id] = value
    }
    await $.store.set(key, merged)

    return merged
  })
  storeQueue = run.catch(() => undefined)

  return run
}

/** The union of two maps by id, the entry whose activity is newer winning. */
const newerOf = <T extends { at: number }>(
  mine: Record<string, T>,
  theirs: Record<string, T>,
): Record<string, T> => {
  const merged = { ...theirs }
  for (const [id, entry] of Object.entries(mine)) {
    const other = merged[id]
    if (!other || entry.at > other.at) merged[id] = entry
  }

  return merged
}

const loadVerdicts = (kept: Record<string, unknown>): Record<string, Verdict> => {
  const verdicts: Record<string, Verdict> = {}
  for (const [id, value] of Object.entries(kept)) {
    if (!isRecord(value)) continue
    const at = num(value.at)
    const v = num(value.v)
    const model = str(value.model)
    const status = value.status
    if (at === undefined || v === undefined || !model || !isStatus(status)) continue
    const verdict: Verdict = { at, v, model, status }
    const action = str(value.action)
    const reason = str(value.reason)
    const verify = str(value.verify)
    const input = str(value.input)
    if (action) verdict.action = action
    if (reason) verdict.reason = reason
    if (verify) verdict.verify = verify
    if (input) verdict.input = input
    if (value.waiting === true) verdict.waiting = true
    const until = num(value.until)
    if (until !== undefined) verdict.until = until
    verdicts[id] = verdict
  }

  return verdicts
}

const loadVerifications = (kept: Record<string, unknown>): Record<string, Verification> => {
  const verifications: Record<string, Verification> = {}
  for (const [id, value] of Object.entries(kept)) {
    if (!isRecord(value)) continue
    const at = num(value.at)
    const v = num(value.v)
    const when = num(value.when)
    const result = value.result
    if (at === undefined || v === undefined || when === undefined || !isVerified(result)) continue
    const verification: Verification = { at, v, result, when }
    const evidence = str(value.evidence)
    if (evidence) verification.evidence = evidence
    verifications[id] = verification
  }

  return verifications
}

/** Re-reads what every session wrote, so this one does not redo their work; its own newer entries stay. */
const syncCaches = async ($: EngineInterface): Promise<void> => {
  const [verdicts, verifications, kept] = await Promise.all([
    readMap($, verdictsKey()),
    readMap($, VERIFICATIONS_KEY),
    readMap($, DISMISSED_KEY),
  ])
  verdictCache = newerOf(verdictCache, loadVerdicts(verdicts))
  verificationCache = newerOf(verificationCache, loadVerifications(verifications))
  // Dismissals and undos made in any session: the store is their one record,
  // and this session's view follows it at every refresh.
  await update($, dismissed, () => loadDismissed(kept))
}

/** The store's dismissals: session id → the activity time it was dismissed at. */
const loadDismissed = (kept: Record<string, unknown>): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const [id, value] of Object.entries(kept)) {
    const at = num(value)
    if (at !== undefined) out[id] = at
  }

  return out
}

/** Takes a lease on `name` unless another session holds a fresh one. */
const lease = async ($: EngineInterface, name: string, now: number): Promise<boolean> => {
  const leases = await readMap($, LEASES_KEY)
  const held = num(leases[name])
  if (held !== undefined && now - held < LEASE_MS) return false
  await patchMap($, LEASES_KEY, { [name]: now })

  return true
}

const release = ($: EngineInterface, name: string): Promise<unknown> =>
  patchMap($, LEASES_KEY, { [name]: null })

// ---------------------------------------------------------------------------
// The roster and the app's own records.

// This session as the app lists one; set by fetchSelf, read to tell it apart.
let selfEntry: RosterEntry | undefined

/** This session as a roster entry (the app's own id, title and times), or undefined when the app does not say. */
const fetchSelf = async ($: EngineInterface): Promise<RosterEntry | undefined> => {
  try {
    const result = await $.mcp.call(SESSIONS_SERVER, 'get_session', { session_id: 'self' })
    if (result.isError) return undefined
    const parsed: unknown = JSON.parse(textOf(result))
    if (!isRecord(parsed) || typeof parsed.sessionId !== 'string') return undefined
    selfEntry = parsed as RosterEntry

    return selfEntry
  } catch {
    return undefined
  }
}

/**
 * The app's sessions, newest activity first, this one included: list_sessions
 * leaves the current session out, and get_session "self" puts it back, so the
 * pane is the whole task list, this chat among the rest.
 */
const fetchRoster = async ($: EngineInterface): Promise<RosterEntry[]> => {
  const result = await $.mcp.call(SESSIONS_SERVER, 'list_sessions', { limit: ROSTER_LIMIT })
  const text = textOf(result)
  if (result.isError) throw new Error(text || 'list_sessions failed')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    // With no other session the app answers prose, not JSON: "No other sessions."
    if (!/^no other sessions\b/i.test(text.trim())) {
      throw new Error(`list_sessions answered no JSON: ${clip(text, 120)}`)
    }
    parsed = []
  }
  if (!Array.isArray(parsed)) throw new Error('list_sessions answered no list')
  const roster = parsed as RosterEntry[]
  const self = await fetchSelf($)
  if (self && !roster.some(entry => entry?.sessionId === self.sessionId)) roster.unshift(self)

  return roster
}

/** The folders where the desktop app keeps one JSON file per session. */
const metaDirs = async ($: EngineInterface): Promise<string[]> => {
  const home = await $.env.get('HOME')
  if (!home) return []
  const dirs: string[] = []
  // The app's profiles: "Claude" is the usual one, "Claude-3p" its third-party API mode; either may be absent.
  for (const profile of ['Claude', 'Claude-3p']) {
    const root = `${home}/Library/Application Support/${profile}/claude-code-sessions`
    if (!(await $.fs.exists(root))) continue
    for (const org of await $.fs.list(root)) {
      if (org.kind !== 'dir') continue
      for (const user of await $.fs.list(`${root}/${org.name}`)) {
        if (user.kind === 'dir') dirs.push(`${root}/${org.name}/${user.name}`)
      }
    }
  }

  return dirs
}

const indexMetaFiles = async ($: EngineInterface, dirs: readonly string[]) => {
  const files = new Map<string, MetaFile>()
  for (const dir of dirs) {
    for (const entry of await $.fs.list(dir)) {
      if (entry.kind !== 'file' || !entry.name.startsWith('local_') || !entry.name.endsWith('.json')) {
        continue
      }
      // The same id in both profiles: the newer file is the live one.
      const id = entry.name.slice(0, -'.json'.length)
      const kept = files.get(id)
      if (kept && kept.mtimeMs >= entry.mtimeMs) continue
      files.set(id, {
        path: `${dir}/${entry.name}`,
        mtimeMs: entry.mtimeMs,
      })
    }
  }

  return files
}

// ---------------------------------------------------------------------------
// Where the mod runs: sessions the desktop app started.

// Set once the app's sessions server has answered; a session that has it keeps it.
let isAppSession = false

/**
 * Whether the desktop app started this session: its sessions server is there
 * to ask. The list, the transcripts and the links all come from that server,
 * so in any other session (a terminal, an editor) the pane is not opened. The
 * engine rejects a call to a server it has no tool for; a session whose tools
 * do name the server, or cannot be listed, counts as the app's, so a real
 * failure still shows in the pane.
 */
const inApp = async ($: EngineInterface): Promise<boolean> => {
  if (isAppSession) return true
  try {
    await $.mcp.call(SESSIONS_SERVER, 'get_session', { session_id: 'self' })
    isAppSession = true

    return true
  } catch {
    try {
      return (await $.tool.list()).some(tool => tool.name === `mcp__${SESSIONS_SERVER}__list_sessions`)
    } catch {
      return true
    }
  }
}

const readMeta = async (
  $: EngineInterface,
  sessionId: string,
  file: MetaFile,
): Promise<SessionMeta | undefined> => {
  const cached = metaCache.get(sessionId)
  if (cached && cached.mtimeMs === file.mtimeMs) return cached.meta
  try {
    const raw = JSON.parse(await $.fs.read(file.path)) as Record<string, unknown>
    const summary = (raw.postTurnSummary ?? {}) as Record<string, unknown>
    const wrapUp = (raw.turnWrapUp ?? {}) as Record<string, unknown>
    const meta: SessionMeta = {}
    const lastFocusedAt = num(raw.lastFocusedAt)
    const lastActivityAt = num(raw.lastActivityAt)
    const completedTurns = num(raw.completedTurns)
    const category = str(summary.status_category)
    const detail = str(summary.status_detail)
    const needsAction = str(summary.needs_action)
    const recap = str(wrapUp.description) ?? str(raw.lastTurnReport)
    if (lastFocusedAt !== undefined) meta.lastFocusedAt = lastFocusedAt
    if (lastActivityAt !== undefined) meta.lastActivityAt = lastActivityAt
    if (completedTurns !== undefined) meta.completedTurns = completedTurns
    if (category) meta.category = category
    if (detail) meta.detail = detail
    if (needsAction) meta.needsAction = needsAction
    if (recap) meta.recap = recap
    metaCache.set(sessionId, { mtimeMs: file.mtimeMs, meta })

    return meta
  } catch {
    return cached?.meta
  }
}

const activityOf = (entry: RosterEntry, meta: SessionMeta | undefined): number => {
  const parsed = entry.lastActivityAt ? Date.parse(entry.lastActivityAt) : Number.NaN

  return Number.isFinite(parsed) ? parsed : (meta?.lastActivityAt ?? 0)
}

/**
 * Which group the app's own records put a session in, or none. A `seen` or
 * `unseen` session is a candidate for the model; only the model's answer
 * lists a `seen` one.
 */
const classify = (
  entry: RosterEntry,
  meta: SessionMeta | undefined,
  now: number,
  keepsTodo = false,
): YourTurnKind | undefined => {
  if (entry.isArchived) return undefined
  if (entry.isRunning) return 'running'
  const category = meta?.category
  if (
    category === 'blocked' ||
    category === 'needs_input' ||
    category === 'failed' ||
    meta?.needsAction
  ) {
    return 'blocked'
  }
  if (category === 'review_ready') return 'review'
  const activity = activityOf(entry, meta)
  if ((now - activity >= CANDIDATE_MAX_AGE_MS && !keepsTodo) || (meta?.completedTurns ?? 0) === 0) return undefined

  return (meta?.lastFocusedAt ?? 0) < activity ? 'unseen' : 'seen'
}

const detailOf = (kind: YourTurnKind, meta: SessionMeta | undefined): string | undefined => {
  if (kind === 'running') return undefined
  const text =
    kind === 'blocked'
      ? (meta?.needsAction ?? meta?.detail ?? meta?.recap)
      : (meta?.recap ?? meta?.detail)

  return text ? clip(text) : undefined
}

// ---------------------------------------------------------------------------
// Verdicts and verifications on a row.

const isStatus = (value: unknown): value is Verdict['status'] =>
  value === 'todo' || value === 'offer' || value === 'done' || value === 'unclear'

const isVerified = (value: unknown): value is Verification['result'] =>
  value === 'done' || value === 'not_done' || value === 'unverifiable'

// A verdict from a newer prompt than this code's counts as current: while open
// sessions run different versions of the mod, the newest judgement stands and
// the older sessions do not ask again and write theirs over it.
const isCurrent = (verdict: Verdict | undefined, row: YourTurnRow): verdict is Verdict =>
  verdict !== undefined &&
  verdict.at === row.lastActivityAt &&
  verdict.v >= VERDICT_VERSION &&
  verdict.model === inferModel

/**
 * Whether a session stays a candidate past CANDIDATE_MAX_AGE_MS: the model
 * found a todo in it, or found it waiting (its thing may come due later), and
 * nothing has happened in it since. Any prompt version counts, so a todo
 * judged before a version bump is not lost for being old: it is judged anew.
 */
const keepsPastAge = (verdict: Verdict | undefined, activity: number): boolean =>
  verdict !== undefined &&
  verdict.at === activity &&
  verdict.model === inferModel &&
  (verdict.status === 'todo' || verdict.waiting === true)

/**
 * A waiting verdict whose thing was due by now: the person may well have
 * something to check or do, and nothing in the session says so until it is
 * judged anew, with today's date beside it.
 */
const isOverdue = (verdict: Verdict, now: number): boolean =>
  verdict.waiting === true && verdict.until !== undefined && now >= verdict.until

/**
 * A verification stands while the activity stands; a `not_done` only for a
 * while, and an `unverifiable` (often a tool refused for now) for less.
 */
const isFresh = (
  verification: Verification | undefined,
  row: YourTurnRow,
  now: number,
): verification is Verification =>
  verification !== undefined &&
  verification.at === row.lastActivityAt &&
  verification.v >= VERIFY_VERSION &&
  (verification.result === 'done' ||
    (verification.result === 'not_done' && now - verification.when < CHECK_RECHECK_MS) ||
    (verification.result === 'unverifiable' && now - verification.when < CHECK_RETRY_UNVERIFIABLE_MS))

/** The row carrying a verdict: its status, and the action and reason when given. */
const withVerdict = (row: YourTurnRow, verdict: Verdict): YourTurnRow => {
  const next: YourTurnRow = { ...row, verdict: verdict.status }
  if (verdict.action) next.action = verdict.action
  if (verdict.reason) next.reason = verdict.reason
  if (verdict.verify) next.verify = verdict.verify
  if (verdict.waiting) next.waiting = true
  else delete next.waiting

  return next
}

const withVerification = (row: YourTurnRow, verification: Verification): YourTurnRow => {
  const next: YourTurnRow = { ...row, verified: verification.result }
  if (verification.evidence) next.evidence = verification.evidence

  return next
}

/** Whether the checker could look into this row: a todo with a way to check, and tools to check with. */
const isCheckable = (row: YourTurnRow): boolean =>
  checkerTools.length > 0 && row.verdict === 'todo' && row.verify !== undefined

/** The row with what the caches hold, or marked for inference. */
const annotate = (row: YourTurnRow, now: number): YourTurnRow => {
  if (row.kind === 'running' || !inferModel) return row
  const verdict = verdictCache[row.id]
  if (isCurrent(verdict, row) && !isOverdue(verdict, now)) {
    const judged = withVerdict(row, verdict)
    const verification = verificationCache[row.id]
    if (isCheckable(judged)) {
      return isFresh(verification, judged, now)
        ? withVerification(judged, verification)
        : { ...judged, verified: 'checking' }
    }

    return judged
  }
  const failed = failedAt.get(row.id)
  if (failed !== undefined && now - failed < INFER_RETRY_MS) return { ...row, verdict: 'unclear' }

  return { ...row, verdict: 'pending' }
}

const buildRows = async ($: EngineInterface, now: number): Promise<YourTurnRow[]> => {
  const [roster, dirs, hidden] = await Promise.all([fetchRoster($), metaDirs($), read($, dismissed)])
  const files = await indexMetaFiles($, dirs)
  const rows: YourTurnRow[] = []
  for (const entry of roster) {
    if (!entry || typeof entry.sessionId !== 'string' || entry.isArchived) continue
    const file = files.get(entry.sessionId)
    const meta = file ? await readMeta($, entry.sessionId, file) : undefined
    const activity = activityOf(entry, meta)
    const kind = classify(entry, meta, now, keepsPastAge(verdictCache[entry.sessionId], activity))
    if (!kind) continue
    // Dismissed by the person and not active since: nothing to infer or check.
    if ((hidden[entry.sessionId] ?? -1) >= activity) continue
    const row: YourTurnRow = {
      id: entry.sessionId,
      title: entry.title?.trim() || entry.sessionId,
      kind,
      lastActivityAt: activity,
    }
    const detail = detailOf(kind, meta)
    if (detail) row.detail = detail
    if (entry.link) row.link = entry.link
    const annotated = annotate(row, now)
    if (annotated.verdict !== 'done') rows.push(annotated)
  }

  return rows
}

/** Replaces one row of the snapshot, or drops it when `change` returns nothing. */
const patchRow = (
  $: EngineInterface,
  id: string,
  change: (row: YourTurnRow) => YourTurnRow | undefined,
): Promise<YourTurnSnapshot> =>
  update($, snapshot, current => ({
    ...current,
    rows: current.rows.flatMap(row => {
      if (row.id !== id) return [row]
      const next = change(row)

      return next ? [next] : []
    }),
  }))

// ---------------------------------------------------------------------------
// Inference: what the person should do next.

/** The end of another session's transcript, as the app renders it. */
const transcriptOf = async ($: EngineInterface, sessionId: string): Promise<string> => {
  // list_events refuses the current session: its transcript comes from the engine.
  if (selfEntry && sessionId === selfEntry.sessionId) return ownTranscript($)
  const result = await $.mcp.call(SESSIONS_SERVER, 'list_events', {
    session_id: sessionId,
    limit: TRANSCRIPT_MESSAGES,
  })
  const text = textOf(result)
  if (result.isError) throw new Error(text || 'list_events failed')
  // The header (title, state, paging, the untrusted-text note) ends at the first blank line.
  const blank = text.indexOf('\n\n')
  const body = blank >= 0 ? text.slice(blank + 2) : text

  return compactTranscript(body)
}

/** This session's own transcript, drawn in the lines list_events uses for the others. */
const ownTranscript = async ($: EngineInterface): Promise<string> => {
  const found = await $.session.messages()
  if (!Array.isArray(found)) throw new Error('session.messages answered no list')
  const lines: string[] = []
  for (const message of found.slice(-TRANSCRIPT_MESSAGES)) {
    const text = message.text.trim()
    if (text) lines.push(`[${message.role}] ${text}`)
    if (message.role === 'assistant') {
      for (const use of message.toolUses) lines.push(`[assistant] (called ${use.tool})`)
    }
  }

  return compactTranscript(lines.join('\n'))
}

const headOf = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)} …(${t.omitted(text.length - max)})` : text

const middleCut = (text: string, head: number, tail: number): string =>
  text.length > head + tail + 40
    ? `${text.slice(0, head)} …(${t.omitted(text.length - head - tail)})… ${text.slice(-tail)}`
    : text

/**
 * The transcript as the model reads it: `[user]` blocks whole, each
 * `[assistant]` block cut to its head and tail, the last real reply whole, and
 * the whole held to TRANSCRIPT_CHARS from the end.
 */
const compactTranscript = (body: string): string => {
  type Block = { role: 'user' | 'assistant' | 'other'; text: string }
  const blocks: Block[] = []
  for (const line of body.split('\n')) {
    const role = line.startsWith('[user]') ? 'user' : line.startsWith('[assistant]') ? 'assistant' : undefined
    const last = blocks[blocks.length - 1]
    if (role !== undefined || last === undefined) blocks.push({ role: role ?? 'other', text: line })
    else last.text += `\n${line}`
  }
  // A line like "[assistant] (called Bash)" is a tool call, not a reply.
  const isToolCall = (block: Block) => /^\[assistant\] \(called [^)]*\)\s*$/.test(block.text)
  let lastReply = -1
  blocks.forEach((block, i) => {
    if (block.role === 'assistant' && !isToolCall(block)) lastReply = i
  })
  const joined = blocks
    .map((block, i) => {
      if (block.role === 'user') return headOf(block.text, USER_BLOCK_CHARS)
      if (block.role === 'assistant') {
        return i === lastReply
          ? headOf(block.text, LAST_ASSISTANT_CHARS)
          : middleCut(block.text, ASSISTANT_HEAD_CHARS, ASSISTANT_TAIL_CHARS)
      }

      return block.text
    })
    .join('\n')

  const text = joined.length > TRANSCRIPT_CHARS ? joined.slice(-TRANSCRIPT_CHARS) : joined
  const watches = liveWatches(blocks.map(block => (block.role === 'user' ? undefined : toolCalled(block.text))))

  return watches.length > 0 ? `${text}\n[watch] ${t.watching(watches.join(', '))}` : text
}

/** The tool a `[assistant] (called Tool)` line names. */
const toolCalled = (line: string): string | null => /^\[assistant\] \(called ([^)]*)\)\s*(?:\n|$)/.exec(line)?.[1] ?? null

// What the assistant sets to come back by itself, and what takes each away again.
const WATCH_PAIRS: ReadonlyArray<readonly [set: string, cancel: string]> = [
  ['CronCreate', 'CronDelete'],
  ['mcp__scheduled-tasks__create_scheduled_task', 'mcp__scheduled-tasks__delete_scheduled_task'],
]
// One-shot ones: they stand only while the person has not spoken since (a wake-up arrives as a turn of its own).
const WATCH_ONCE: readonly string[] = ['ScheduleWakeup', 'Monitor']

/**
 * The watches still standing at the end of a conversation, by the tool that
 * set each: a recurring one until as many were cancelled as set, a one-shot
 * one while it is in the last turn. `calls` holds a tool's name for a tool
 * call, `undefined` for the person's turn, `null` for anything else.
 */
const liveWatches = (calls: ReadonlyArray<string | null | undefined>): string[] => {
  const standing = new Map<string, number>()
  for (const call of calls) {
    if (call === undefined) {
      for (const once of WATCH_ONCE) standing.delete(once)
      continue
    }
    if (call === null) continue
    if (WATCH_ONCE.includes(call)) standing.set(call, 1)
    for (const [set, cancel] of WATCH_PAIRS) {
      if (call === set) standing.set(set, (standing.get(set) ?? 0) + 1)
      if (call === cancel) standing.set(set, Math.max(0, (standing.get(set) ?? 0) - 1))
    }
  }

  return [...standing].filter(([, count]) => count > 0).map(([tool]) => tool)
}

/** A short fingerprint of what the model would read, so an unchanged input is not asked again. */
const hashOf = (text: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }

  return hash.toString(16).padStart(8, '0')
}

type Answer = Pick<Verdict, 'status' | 'action' | 'reason' | 'verify' | 'waiting' | 'until'>

/**
 * When a waiting one's thing is due: a date alone means the start of the next
 * day, here, so the day itself is still waited through. Nothing a past one
 * (the model waits on what was due already): that would be asked again every
 * refresh.
 */
const dueOf = (value: unknown, now: number): number | undefined => {
  const text = str(value)
  if (!text) return undefined
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim())
  const due = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]) + 1).getTime() : Date.parse(text)

  return Number.isFinite(due) && due > now ? due : undefined
}

const parseVerdict = (text: string, now: number): Answer | undefined => {
  const parsed = jsonIn(text)
  // `waiting` (the next step hangs on something yet to happen) is kept as
  // `unclear` with a mark beside it: no action of the person's to show, and
  // the row is not listed (groupOf). A status of its own would be dropped by
  // open sessions still on the older code, which would then ask again.
  const isWaiting = parsed?.status === 'waiting'
  const status = isWaiting ? 'unclear' : parsed?.status
  if (!parsed || !isStatus(status)) return undefined
  const answer: Answer = { status }
  if (isWaiting) {
    answer.waiting = true
    const until = dueOf(parsed.until, now)
    if (until !== undefined) answer.until = until
  }
  const action = str(parsed.action)
  const reason = str(parsed.reason)
  const verify = str(parsed.verify)
  if ((answer.status === 'todo' || answer.status === 'offer') && action) {
    answer.action = clip(action, 80)
  }
  if (reason) answer.reason = clip(reason, 100)
  if (answer.status === 'todo' && verify && verify.toLowerCase() !== 'null') {
    answer.verify = clip(verify, 200)
  }

  return answer
}

/** The models to try, in order: the one that answered last, else the configured one then the session's own. */
const modelsToTry = async ($: EngineInterface): Promise<string[]> => {
  if (activeModel) return [activeModel]
  const own = await $.session.model().catch(() => undefined)

  return own && own !== inferModel ? [inferModel, own] : [inferModel]
}

type Inferred = { verdict?: Verdict; error?: string }

type ModelReply = Awaited<ReturnType<EngineInterface['model']['complete']>>
type ModelFailure = Exclude<ModelReply, { isAnswered: true }>

/** One completion for the inference, at the given effort; the cap covers the model's thinking too. */
const complete = ($: EngineInterface, model: string, prompt: string, effort: 'high' | 'medium'): Promise<ModelReply> =>
  $.model.complete({ model, system: t.infer.rules, prompt, maxTokens: 8_000, effort, timeoutMs: INFER_TIMEOUT_MS })

/** Why the model gave no verdict, in words the pane can show under the rows (an empty reply never gets here). */
const describeFailure = (model: string, reply: ModelFailure): string => {
  const reason: string = reply.reason
  if (reply.reason === 'api-error') return t.infer.apiError(model, reply.error, reply.status)
  if (reply.reason === 'aborted') return t.infer.aborted(model)

  return t.infer.noAnswer(model, reason)
}

/** Asks the model what the person should do next in one session, over its compacted transcript; `error` says why it could not. */
const infer = async ($: EngineInterface, row: YourTurnRow, transcript: string): Promise<Inferred> => {
  const now = await $.clock.now()
  const prompt = t.infer.prompt({
    title: row.title,
    lastActivity: `${ago(now - row.lastActivityAt)} (${new Date(row.lastActivityAt).toISOString()})`,
    now: new Date(now).toISOString(),
    detail: row.detail,
    maxMessages: TRANSCRIPT_MESSAGES,
    transcript,
  })
  let error = t.infer.noReply
  for (const model of await modelsToTry($)) {
    // A high-effort reply that spends the whole cap on thinking comes back
    // empty: such a reply is asked once more with less thinking before it
    // counts as a failure.
    let reply = await complete($, model, prompt, 'high')
    if (!reply.isAnswered && reply.reason === 'empty-reply') {
      reply = await complete($, model, prompt, 'medium')
    }
    if (!reply.isAnswered && reply.reason === 'empty-reply') {
      // Silent twice: the model declines to speak about this conversation (a
      // safeguard on its topic, say). That is the model not knowing, as a
      // non-JSON reply is: kept as `unclear` under the input's hash, shown as
      // no failure, and not asked again until the words change.
      return {
        verdict: { at: row.lastActivityAt, v: VERDICT_VERSION, model: inferModel, status: 'unclear' },
      }
    }
    if (reply.isAnswered) {
      activeModel = model
      // A reply that is not the JSON asked for counts as the model not knowing.
      const answer = parseVerdict(reply.text, now) ?? { status: 'unclear' as const }

      return {
        verdict: { at: row.lastActivityAt, v: VERDICT_VERSION, model: inferModel, ...answer },
      }
    }
    error = describeFailure(model, reply)
    // A model the API refuses outright (unknown, not allowed): try the next one.
    // Anything else (rate limit, overload, a cut) is left for the retry later.
    const isRefused =
      reply.reason === 'api-error' &&
      reply.status !== null &&
      reply.status < 500 &&
      reply.status !== 429
    if (!isRefused) break
  }

  return { error }
}

const applyVerdict = ($: EngineInterface, id: string, verdict: Verdict): Promise<YourTurnSnapshot> =>
  patchRow($, id, row => (verdict.status === 'done' ? undefined : withVerdict(row, verdict)))

/** Infers one pending row and writes the answer through to the cache and the pane. */
const analyzeOne = async ($: EngineInterface, row: YourTurnRow): Promise<YourTurnRow | undefined> => {
  const now = await $.clock.now()
  if (!(await lease($, `infer:${row.id}`, now))) {
    quietly(trace($, row.id, 'lease held elsewhere', undefined, INFER_LOG_KEY))

    return undefined
  }
  quietly(trace($, row.id, 'asked', row.kind, INFER_LOG_KEY))
  try {
    let inferred: Inferred = { error: t.infer.noTranscript }
    let transcript: string | undefined
    try {
      transcript = await transcriptOf($, row.id)
    } catch (error) {
      inferred = { error: t.infer.unreadable(messageOf(error)) }
    }
    if (transcript !== undefined) {
      const input = hashOf(`${VERDICT_VERSION}|${inferModel}|${transcript}`)
      const cached = verdictCache[row.id]
      if (
        cached &&
        cached.input === input &&
        cached.v === VERDICT_VERSION &&
        cached.model === inferModel &&
        !isOverdue(cached, now)
      ) {
        // The same words as last time: the answer stands, only its activity time moves on,
        // and so does the checker's finding over it.
        const verdict: Verdict = { ...cached, at: row.lastActivityAt }
        verdictCache = loadVerdicts(await patchMap($, verdictsKey(), { [row.id]: verdict }))
        const verification = verificationCache[row.id]
        if (verification && verification.at === cached.at) {
          verificationCache = loadVerifications(
            await patchMap($, VERIFICATIONS_KEY, { [row.id]: { ...verification, at: row.lastActivityAt } }),
          )
        }
        failedAt.delete(row.id)
        await applyVerdict($, row.id, verdict)
        quietly(trace($, row.id, 'reused', verdict.status, INFER_LOG_KEY))

        return verdict.status === 'done' ? undefined : withVerdict(row, verdict)
      }
      try {
        inferred = await infer($, row, transcript)
      } catch (error) {
        inferred = { error: t.infer.crashed(messageOf(error)) }
      }
      if (inferred.verdict) inferred.verdict.input = input
    }
    if (!inferred.verdict) {
      quietly(trace($, row.id, 'failed', inferred.error, INFER_LOG_KEY))
      failedAt.set(row.id, await $.clock.now())
      // Said under the rows: which session, and why. The row itself keeps the app's words.
      const inferError = t.infer.failedFor(row.title, inferred.error)
      await update($, snapshot, current => ({ ...current, inferError }))
      await applyVerdict($, row.id, {
        at: row.lastActivityAt,
        v: VERDICT_VERSION,
        model: inferModel,
        status: 'unclear',
      })

      return undefined
    }
    const verdict = inferred.verdict
    quietly(trace($, row.id, 'judged', verdict.status, INFER_LOG_KEY))
    failedAt.delete(row.id)
    verdictCache = loadVerdicts(await patchMap($, verdictsKey(), { [row.id]: verdict }))
    await update($, snapshot, current => {
      const { inferError: _cleared, ...rest } = current

      return rest
    })
    const judged = withVerdict(row, verdict)
    await applyVerdict($, row.id, verdict)

    return verdict.status === 'done' ? undefined : judged
  } finally {
    quietly(release($, `infer:${row.id}`))
  }
}

/**
 * Infers the pending rows, a few per refresh and at once; while no model has
 * answered yet, the first row goes alone so one call settles which model does.
 * Then the checker looks into a few of the todos it can, one at a time.
 */
const analyze = async ($: EngineInterface, rows: readonly YourTurnRow[]): Promise<void> => {
  // The sessions the app itself flags go first; `seen` ones last.
  let queue = rows
    .filter(row => row.verdict === 'pending')
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || b.lastActivityAt - a.lastActivityAt)
    .slice(0, INFER_PER_REFRESH)
  const judged: YourTurnRow[] = []
  const first = queue[0]
  if (activeModel === undefined && first) {
    const one = await analyzeOne($, first)
    if (one) judged.push(one)
    queue = queue.slice(1)
  }
  for (const one of await Promise.all(queue.map(row => analyzeOne($, row)))) {
    if (one) judged.push(one)
  }
  const now = await $.clock.now()
  const toCheck = [
    ...judged.filter(isCheckable),
    ...rows.filter(row => row.verified === 'checking'),
  ]
    .filter(row => !isFresh(verificationCache[row.id], row, now))
    .slice(0, CHECK_PER_REFRESH)
  for (const row of toCheck) await checkOne($, row)
}

// ---------------------------------------------------------------------------
// Verification: was the action carried out? The model picks a read-only
// tool, the mod calls it, the model reads what came back; a few rounds.

/** Whether an MCP tool only reads, judged by its name's verb. */
const isReadOnlyTool = (name: string): boolean => {
  if (!name.startsWith('mcp__')) return false
  const tool = name.slice(name.lastIndexOf('__') + 2).toLowerCase()
  const reads =
    /^(search|read|get|list|fetch|find|query|lookup|describe|ask)/.test(
      tool,
    ) || /^(slack|notion|gmail|calendar)_(search|read|get|list|fetch)/.test(tool)
  const writes =
    /(send|create|update|delete|write|reply|add|mark|label|trash|forward|respond|move|upload|publish|snooze|assign|archive|complete|set|schedule|merge|post|put|remove|restore|resolve|cancel|start|stop|spawn|save|share|unshare|submit|dismiss|open|close|pin|notify|request|duplicate|convert|download|export|wait|clear|detach|login|reconnect|enable|disable|run_scheduled|trigger)/.test(
      tool,
    )

  return reads && !writes
}

/**
 * The tools the checker may use, by the end of their names: where a person's
 * action leaves a trace (Slack, mail, the calendar, GitHub, Notion, issue
 * trackers, the other sessions). A short list keeps the checker's prompt short.
 * Under auto mode these same names need an `allow` rule in the person's
 * permissions, since a plugin's call has no model request for the classifier
 * to judge by.
 */
const CHECKER_TOOL_PATTERNS: readonly RegExp[] = [
  /__slack_(search_public_and_private|search_public|read_thread|read_channel|search_users|read_user_profile|search_channels)$/,
  /__(search_threads|get_thread|get_message)$/,
  /__(search_events|list_events|get_event)$/,
  /^mcp__github__(search_issues|search_commits|search_code|list_commits|get_commit|list_branches|get_file_contents|list_pull_requests|pull_request_read)$/,
  /__notion-(search|fetch)$/,
  /__(list_issues|get_issue|list_comments|search_issues|get_issue_messages)$/,
  /^mcp__ccd_session_mgmt__(search_session_transcripts|list_events|get_session|list_sessions)$/,
]

const isCheckerTool = (name: string): boolean =>
  isReadOnlyTool(name) && CHECKER_TOOL_PATTERNS.some(pattern => pattern.test(name))

/**
 * The checker's tools among the session's, with their descriptions. Asked at
 * every refresh, not once: a session's MCP servers connect after it starts
 * (its tool list holds none of their tools at `session.start`), and can come
 * and go later. When the tools cannot be listed, the ones known before stand.
 */
const listCheckerTools = async ($: EngineInterface, known: ToolBrief[] = []): Promise<ToolBrief[]> => {
  try {
    return (await $.tool.list())
      .filter(tool => tool.mcp && isCheckerTool(tool.name))
      .map(tool => ({ name: tool.name, description: clip(tool.description, CHECK_TOOL_DESCRIPTION_CHARS) }))
  } catch {
    return known
  }
}

/** `mcp__<server>__<tool>` → the server and the tool, as `$.mcp.call` takes them. */
const splitTool = (name: string): { server: string; tool: string } | undefined => {
  if (!name.startsWith('mcp__')) return undefined
  const rest = name.slice('mcp__'.length)
  const cut = rest.lastIndexOf('__')
  if (cut <= 0) return undefined

  return { server: rest.slice(0, cut), tool: rest.slice(cut + 2) }
}

const parseFinding = (value: unknown): Finding | undefined => {
  if (!isRecord(value) || !isVerified(value.result)) return undefined
  const evidence = str(value.evidence)

  return evidence ? { result: value.result, evidence: clip(evidence, 120) } : { result: value.result }
}

/** Runs the checker's rounds for one row; `evidence` says how it ended. */
const checkWithTools = async ($: EngineInterface, row: YourTurnRow): Promise<Finding> => {
  const [transcript, now] = await Promise.all([
    transcriptOf($, row.id).catch(() => ''),
    $.clock.now(),
  ])
  const context =
    transcript.length > CHECK_CONTEXT_CHARS ? transcript.slice(-CHECK_CONTEXT_CHARS) : transcript
  const header = t.checker.header({
    title: row.title,
    action: row.action,
    verify: row.verify,
    lastActivity: `${new Date(row.lastActivityAt).toISOString()} (${ago(now - row.lastActivityAt)})`,
    now: new Date(now).toISOString(),
    detail: row.detail,
    tools: checkerTools.map(tool => {
      const hint = hintFor(tool.name)

      return hint ? { ...tool, hint } : tool
    }),
    transcript: context,
  })
  const rounds: string[] = []
  const model = activeModel ?? inferModel
  // The last tool error, verbatim: an `unverifiable` carries it in its tip, for debugging.
  let lastToolError: string | undefined
  const withDebug = (finding: Finding): Finding =>
    finding.result === 'unverifiable' && lastToolError
      ? { ...finding, evidence: `${finding.evidence ?? ''} ${t.checker.toolError(clip(lastToolError, 260))}`.trim() }
      : finding
  for (let step = 0; step <= CHECK_STEPS; step++) {
    const prompt = [
      header,
      '',
      ...rounds,
      '',
      step < CHECK_STEPS ? t.checker.askStep : t.checker.askFinal,
    ].join('\n')
    const reply = await $.model.complete({
      model,
      system: t.checker.rules({ resultChars: CHECK_RESULT_CHARS, steps: CHECK_STEPS }),
      prompt,
      maxTokens: 8_000,
      effort: 'high',
      timeoutMs: INFER_TIMEOUT_MS,
    })
    if (!reply.isAnswered) {
      const why = reply.reason === 'api-error' ? `${reply.error}${reply.status === null ? '' : ` (${reply.status})`}` : reply.reason
      return { result: 'unverifiable', evidence: t.checker.askFailed(model, why) }
    }
    const parsed = jsonIn(reply.text)
    const final = parseFinding(parsed?.final)
    if (final) return withDebug(final)
    const call = isRecord(parsed?.call) ? parsed.call : undefined
    const name = str(call?.tool)
    if (!call || !name) {
      return withDebug({ result: 'unverifiable', evidence: t.checker.badAnswer })
    }
    const args = isRecord(call.args) ? call.args : {}
    const target = checkerTools.some(tool => tool.name === name) ? splitTool(name) : undefined
    let outcome: string
    if (!target) {
      outcome = t.checker.error(t.checker.notListed)
    } else {
      // The server as the tool's name spells it (a connector's id is accepted).
      // The auto-mode classifier has no request to judge a plugin's call by and
      // asks for the call to be issued once more as-is: so a refusal is retried once.
      // What went wrong with the call, in the tool's or the engine's words; undefined once it answers.
      let problem: string | undefined = t.checker.notCalled
      outcome = t.checker.error(problem)
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const result = await $.mcp.call(target.server, target.tool, args)
          const text = clip(textOf(result) || t.checker.emptyResult, CHECK_RESULT_CHARS)
          problem = result.isError ? text : undefined
          outcome = result.isError ? t.checker.error(text) : text
        } catch (error) {
          problem = clip(messageOf(error), 400)
          outcome = t.checker.error(problem)
        }
        if (!outcome.includes('Issue the action again')) break
      }
      if (problem !== undefined) {
        lastToolError = `${name}: ${problem}`
        // Kept verbatim in the store, so a failing tool can be looked into later.
        quietly(
          patchMap($, CHECKER_LOG_KEY, {
            [`${now}:${row.id}:${name}`]: { args, error: outcome.slice(0, 800) },
          }),
        )
      }
    }
    rounds.push(...t.checker.round(step + 1, `${name} ${JSON.stringify(args)}`, outcome))
  }

  return withDebug({ result: 'unverifiable', evidence: t.checker.outOfSteps })
}

/** Checks one row: the finding goes to the cache and the pane, a `done` to the confirmed group. */
const checkOne = async ($: EngineInterface, row: YourTurnRow): Promise<void> => {
  const now = await $.clock.now()
  if (!(await lease($, `verify:${row.id}`, now))) return
  try {
    await patchRow($, row.id, current => ({ ...current, verified: 'checking' }))
    let finding: Finding
    try {
      finding = await checkWithTools($, row)
    } catch (error) {
      finding = { result: 'unverifiable', evidence: clip(t.checker.failed(messageOf(error)), 160) }
    }
    const verification: Verification = {
      at: row.lastActivityAt,
      v: VERIFY_VERSION,
      when: await $.clock.now(),
      ...finding,
    }
    verificationCache = loadVerifications(
      await patchMap($, VERIFICATIONS_KEY, { [row.id]: verification }),
    )
    await patchRow($, row.id, current => withVerification(current, verification))
  } finally {
    quietly(release($, `verify:${row.id}`))
  }
}

// ---------------------------------------------------------------------------
// The refresh, the pane, the person's acts.

// One refresh at a time. An ask while one runs is not lost: the pane shows
// its refreshing note at once, and the rows are fetched again when the running one ends.
let inFlight: Promise<void> | undefined
let askedAgain = false

const refresh = ($: EngineInterface): Promise<void> => {
  if (inFlight) {
    askedAgain = true
    quietly(update($, snapshot, current => ({ ...current, isRefreshing: true })))

    return inFlight
  }
  inFlight = (async () => {
    try {
      do {
        askedAgain = false
        const fetchedAt = await $.clock.now()
        // The sample rows stay as they are: nothing is fetched, nothing is asked.
        if (await read($, demo)) {
          await update($, snapshot, current => ({ rows: current.rows, fetchedAt }))
          continue
        }
        try {
          await update($, snapshot, current => ({ ...current, isRefreshing: true }))
          await syncCaches($)
          if (inferModel) checkerTools = await listCheckerTools($, checkerTools)
          const rows = await buildRows($, fetchedAt)
          // The last inference failure stays on show while a session still waits out its retry.
          // A row lit by a press is already dismissed, so the build leaves it out: it
          // stays for the rest of its glow.
          await update($, snapshot, current => {
            const lit = current.rows.filter(row => row.checked !== undefined && !rows.some(one => one.id === row.id))
            const next = [...rows, ...lit]

            return current.inferError && failedAt.size > 0
              ? { rows: next, fetchedAt, inferError: current.inferError }
              : { rows: next, fetchedAt }
          })
          if (inferModel && (await isOpen($))) await analyze($, rows)
        } catch (error) {
          await update($, snapshot, current => ({
            ...current,
            fetchedAt,
            error: messageOf(error),
            isRefreshing: false,
          }))
        }
      } while (askedAgain)
    } catch {
      // The host refused the write (the session is going away): nothing to show it in.
    } finally {
      inFlight = undefined
    }
  })()

  return inFlight
}

const isOpen = async ($: EngineInterface): Promise<boolean> =>
  (await $.ui.panes()).some(pane => pane.id === PANE)

const openPane = async ($: EngineInterface): Promise<string> => {
  const opened = await $.ui.open({ id: PANE, title: TITLE })
  quietly(refresh($))

  return opened.isPlaced ? t.command.opened(TITLE) : t.command.openedNotDrawn(TITLE, opened.reason)
}

/** Shows the session in the app: the `claude://` link, opened by the OS. */
const openSession = async ($: EngineInterface, row: YourTurnRow): Promise<void> => {
  if (await read($, demo)) {
    $.ui.toast(t.toast.sampleRow)

    return
  }
  if (!row.link) {
    $.ui.toast(t.toast.noLink(row.title))

    return
  }
  const ran = await $.process
    .run(['open', row.link], { timeoutMs: 10_000 })
    .catch((error: unknown) => ({ exitCode: -1, stderr: messageOf(error) }))
  if (ran.exitCode !== 0) {
    $.ui.toast(t.toast.openFailed(ran.stderr.trim() || row.link))
  }
}

/**
 * The person says the session needs nothing: the row goes, stays gone until
 * the session is active again, and the app's own "needs input" dot is cleared.
 */
const markDone = async ($: EngineInterface, row: YourTurnRow): Promise<void> => {
  await recordDismissal($, row)
  await finishCheck($, row)
}

/**
 * The dismissal itself: kept in the atom (this session's view) and the store
 * (every session, and the next start), and logged for `/your-turn undo`. The
 * verdict stays as it was: an undo brings the row back without asking the
 * model again.
 */
const recordDismissal = async ($: EngineInterface, row: YourTurnRow): Promise<void> => {
  // Merged into the store entry by entry, so other sessions' dismissals are kept.
  const merged = await patchMap($, DISMISSED_KEY, { [row.id]: row.lastActivityAt })
  await update($, dismissed, () => loadDismissed(merged))
  const log = await $.store.get(DISMISSED_LOG_KEY).catch(() => undefined)
  const kept = Array.isArray(log) ? log.filter((id): id is string => typeof id === 'string') : []
  await $.store.set(DISMISSED_LOG_KEY, [...kept.filter(id => id !== row.id), row.id])
}

/** The row leaves the pane, and the app's own "needs input" dot is cleared with it (a sample row has none). */
const finishCheck = async ($: EngineInterface, row: YourTurnRow, isSample = false): Promise<void> => {
  await patchRow($, row.id, () => undefined)
  if (isSample) return
  await $.mcp.call(SIDEBAR_SERVER, 'mark_completed', { session_id: row.id }).catch(() => undefined)
}

/** The clear button on a group: every row in it is marked done, one after another; sample rows just leave. */
const clearRows = async ($: EngineInterface, rows: readonly YourTurnRow[]): Promise<void> => {
  const isSample = await read($, demo)
  for (const row of rows) await (isSample ? finishCheck($, row, true) : markDone($, row))
}

// `/your-turn demo play` fills the sample rows in as a first run does: a row
// gets its verdict every DEMO_STEP_MS, in the order a real refresh asks (the
// sessions the app flags first), and a row with something to look up shows the
// checker at work for DEMO_CHECK_MS before its finding. A real inference
// takes seconds, so the steps are unhurried. The check is no multiple of the
// step, so no two changes land together, and both findings are in before the
// last rows fill: the play ends on a quiet step, not on a row jumping to
// another group after everything looked settled.
const DEMO_START_MS = 1_500
const DEMO_STEP_MS = 1_500
const DEMO_CHECK_MS = 2_200
// Counted up at each start and stop, so the timers of an earlier play do nothing.
let demoRun = 0

/** A sample row as it stands before the model has answered: the app's own words, and the note that it is being read. */
const beforeVerdict = (row: YourTurnRow): YourTurnRow => {
  const { action: _action, reason: _reason, verify: _verify, verified: _verified, evidence: _evidence, ...rest } = row

  return { ...rest, verdict: 'pending' }
}

/** A sample row once judged but before the checker has answered. */
const beforeFinding = (row: YourTurnRow): YourTurnRow => {
  const { evidence: _evidence, ...rest } = row

  return { ...rest, verified: 'checking' }
}

/**
 * `/your-turn demo`: the sample rows take the pane, every group open, in this
 * session alone. `in` draws them, and the pane, in that language until the
 * demo ends; `play` starts them unjudged and fills them in one by one.
 */
const startDemo = async ($: EngineInterface, how: { in?: Language; play?: boolean } = {}): Promise<string> => {
  await update($, demo, () => true)
  const run = ++demoRun
  language = how.in ?? configuredLanguage
  t = stringsFor(language)
  // A refresh under way would draw the person's sessions over the samples: let it end first.
  if (inFlight) await inFlight.catch(() => undefined)
  const now = await $.clock.now()
  const rows = demoRows(language, now)
  const judged = rows
    .filter(row => row.kind !== 'running')
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || b.lastActivityAt - a.lastActivityAt)
  await update($, snapshot, () => ({
    rows: how.play ? rows.map(row => (row.kind === 'running' ? row : beforeVerdict(row))) : rows,
    fetchedAt: now,
  }))
  await update($, expanded, current => ({ ...current, verified: true }))
  await $.ui.open({ id: PANE, title: TITLE })
  if (how.play) {
    const still = async (): Promise<boolean> => run === demoRun && (await read($, demo))
    judged.forEach((row, i) => {
      const at = DEMO_START_MS + i * DEMO_STEP_MS
      const hasFinding = row.verified !== undefined
      $.clock.after(at, () => quietly((async () => {
        if (await still()) await patchRow($, row.id, () => (hasFinding ? beforeFinding(row) : row))
      })()))
      if (hasFinding) {
        $.clock.after(at + DEMO_CHECK_MS, () => quietly((async () => {
          if (await still()) await patchRow($, row.id, () => row)
        })()))
      }
    })
  }

  return t.command.demoStarted
}

/** Leaves the demo: the pane is in the configured language again, and the person's own sessions are fetched. */
const stopDemo = async ($: EngineInterface): Promise<string> => {
  demoRun += 1
  language = configuredLanguage
  t = stringsFor(language)
  await update($, demo, () => false)
  await update($, expanded, current => ({ ...current, verified: false }))
  await update($, snapshot, () => ({ rows: [], fetchedAt: 0 }))
  quietly(refresh($))

  return t.command.demoStopped
}

const UNDO_TITLE_CHARS = 60

/**
 * A dismissed session as the app names it now: its title (its id when the app
 * does not say) and whether it is archived, which keeps it out of the list.
 */
const nameOf = async ($: EngineInterface, id: string): Promise<{ label: string; isArchived: boolean }> => {
  try {
    const result = await $.mcp.call(SESSIONS_SERVER, 'get_session', { session_id: id })
    if (!result.isError) {
      const parsed: unknown = JSON.parse(textOf(result))
      if (isRecord(parsed)) {
        const title = str(parsed.title)

        return { label: title ? clip(title, UNDO_TITLE_CHARS) : id, isArchived: parsed.isArchived === true }
      }
    }
  } catch {
    // The id alone, below.
  }

  return { label: id, isArchived: false }
}

/**
 * Brings back the row the person dismissed last, and says which: its title,
 * the action its verdict holds, and what the next undo would bring back. Or
 * that there is none.
 */
const undoDismiss = async ($: EngineInterface): Promise<string> => {
  const log = await $.store.get(DISMISSED_LOG_KEY).catch(() => undefined)
  const kept = Array.isArray(log) ? log.filter((id): id is string => typeof id === 'string') : []
  const id = kept[kept.length - 1]
  if (!id) return t.command.nothingToUndo
  const rest = kept.slice(0, -1)
  await $.store.set(DISMISSED_LOG_KEY, rest)
  await restore($, [id])
  quietly(refresh($))

  const nextId = rest[rest.length - 1]
  const [back, next] = await Promise.all([nameOf($, id), nextId ? nameOf($, nextId) : undefined])
  const verdict = verdictCache[id]
  const action =
    (verdict?.status === 'todo' || verdict?.status === 'offer') && verdict.action
      ? `${verdict.status === 'offer' ? t.ui.offerPrefix : t.ui.todoPrefix}${verdict.action}`
      : ''

  return [
    back.isArchived ? t.command.restoredArchived(back.label) : t.command.restored(back.label, action),
    next ? t.command.nextUndo(next.label, rest.length - 1, next.isArchived) : t.command.noMoreUndo,
  ].join('\n')
}

/** Forgets the person's dismissal of these sessions; their verdicts stand. */
const restore = async ($: EngineInterface, ids: readonly string[]): Promise<void> => {
  const merged = await patchMap($, DISMISSED_KEY, Object.fromEntries(ids.map(id => [id, null])))
  await update($, dismissed, () => loadDismissed(merged))
}

const setChecked = ($: EngineInterface, id: string, checked: YourTurnRow['checked']) =>
  patchRow($, id, row => ({ ...row, checked }))

/** Notes one step in a store log (the check log unless `key` says otherwise), keeping the last CHECK_LOG_KEEP; never fails the caller. */
const trace = async ($: EngineInterface, id: string, step: string, detail?: string, key = CHECK_LOG_KEY): Promise<void> => {
  try {
    if (await read($, demo)) return
    const now = await $.clock.now()
    const keys = Object.keys(await readMap($, key)).sort()
    const patch: Record<string, unknown | null> = {}
    for (const old of keys.slice(0, Math.max(0, keys.length + 1 - CHECK_LOG_KEEP))) patch[old] = null
    patch[`${now}:${id}:${step}`] = detail ?? ''
    await patchMap($, key, patch)
  } catch {
    // Nothing: the trace is for reading afterwards, not part of the work.
  }
}

/** The last steps of one log, newest last, as lines for `/your-turn log`. */
const traceLines = async ($: EngineInterface, count: number, key = CHECK_LOG_KEY): Promise<string[]> => {
  const kept = await readMap($, key)

  return Object.entries(kept)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(-count)
    .map(([entry, detail]) => {
      const [at, id, step] = entry.split(':')
      const when = new Date(Number(at)).toLocaleTimeString(t.locale, { hour12: false })
      const what = detail ? ` (${String(detail)})` : ''

      return `${when} ${(id ?? '').slice(0, 14)} ${step ?? ''}${what}`
    })
}

// Reserve synchronously before any state write: the same gesture can be posted
// twice before the first redraw takes the check away.
const checkingRows = new Set<string>()

/**
 * The press on a row's check: the dismissal is recorded at once, then ☑ lights
 * up, fades, and the row leaves. Recording first means the row stays gone even
 * when the glow's timers never fire (a reload of the mod cancels them): the
 * next refresh drops it. `via` says which control delivered the press.
 */
const check = async ($: EngineInterface, row: YourTurnRow, via: string): Promise<void> => {
  if (checkingRows.has(row.id)) {
    quietly(trace($, row.id, 'ignored', `already checking, via ${via}`))

    return
  }
  checkingRows.add(row.id)
  quietly(trace($, row.id, 'pressed', via))
  try {
    // A sample row glows and leaves like any other, with nothing recorded.
    const isSample = await read($, demo)
    if (!isSample) await recordDismissal($, row)
    await setChecked($, row.id, 'on')
    quietly(trace($, row.id, 'lit'))
    $.clock.after(CHECK_HOLD_MS, () => quietly(setChecked($, row.id, 'fading')))
    $.clock.after(CHECK_HOLD_MS + CHECK_FADE_MS, () => quietly(
      finishCheck($, row, isSample)
        .then(() => trace($, row.id, 'gone'))
        .finally(() => checkingRows.delete(row.id)),
    ))
  } catch (error) {
    checkingRows.delete(row.id)
    quietly(trace($, row.id, 'error', messageOf(error)))
    throw error
  }
}

/** What the checker found (or is doing), as a tip the row shows on hover; undefined when there is nothing to tell. */
const tipOf = (row: YourTurnRow): string | undefined => {
  if (row.verified === 'checking') {
    return t.tip.checking(row.verify)
  }
  if (row.evidence) {
    if (row.verified === 'done') return t.tip.done(row.evidence)
    if (row.verified === 'not_done') return t.tip.notDone(row.evidence)
    if (row.verified === 'unverifiable') return t.tip.unverifiable(row.evidence)
  }
  // A todo the checker never looks into: say so, so silence is not read as a failure.
  if (row.verdict === 'todo' && row.verified === undefined) {
    if (!row.verify) return t.tip.noVerify
    if (checkerTools.length === 0) return t.tip.noTools
  }

  return undefined
}

const xmlText = (text: string): string =>
  text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch] ?? ch)

/**
 * A see-through drawing that carries the tip as its `<title>`: laid over the
 * action line, so the pointer resting there gets the surface's own tooltip.
 */
const tipOverlay = (tip: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">` +
  `<title>${xmlText(tip)}</title><rect width="100" height="100" fill="transparent" pointer-events="all"/></svg>`

/**
 * Where a row is shown: the checker's `done`, then the model's `todo` and
 * `offer`, outrank the app's grouping; a `seen` session with nothing found
 * in it (yet) is not shown. Nor is one that waits on something yet to happen,
 * finished and unread or up for review as it may be: there is nothing in it
 * for the person until that happens, and the turn that reports it is judged
 * anew. Only the app's own "needs you" (a question, a failure) still lists it.
 */
const groupOf = (row: YourTurnRow): YourTurnKind | undefined => {
  if (row.verified === 'done') return 'verified'
  if (row.verdict === 'todo') return 'blocked'
  if (row.verdict === 'offer') return 'offer'
  if (row.waiting && row.kind !== 'blocked') return undefined

  return row.kind === 'seen' ? undefined : row.kind
}

export const register: Register = (on, options) => {
  inferModel = typeof options.inferModel === 'string' ? options.inferModel.trim() : DEFAULT_MODEL
  configuredLanguage = languageOf(options.language)
  language = configuredLanguage
  t = stringsFor(language)

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'your-turn',
      description: t.command.description,
    })

    const [kept, log, isHidden] = await Promise.all([
      $.store.get(DISMISSED_KEY),
      $.store.get(DISMISSED_LOG_KEY),
      $.store.get(HIDDEN_KEY),
    ])
    await update($, dismissed, () => loadDismissed(isRecord(kept) ? kept : {}))
    await syncCaches($)
    // Dismissals from before the log existed cannot be undone one by one: bring them back once.
    if (log === undefined && isRecord(kept) && Object.keys(kept).length > 0) {
      await restore($, Object.keys(kept))
      await $.store.set(DISMISSED_LOG_KEY, [])
    }

    checkerTools = inferModel ? await listCheckerTools($) : []

    // A surface may attach after the start (the desktop app does, moments
    // later). An open with none attached is kept and drawn once one arrives,
    // but the engine also prints "ui.open: no-surface…" into the transcript —
    // so wait for the attach instead, and give up quietly in a session that
    // never draws (a background run); the refresh loop opens it if one appears.
    // Nor is it opened in a session the desktop app did not start.
    if (options.autoOpen !== false && isHidden !== true) {
      quietly(
        (async () => {
          for (let tries = 0; tries < 20; tries += 1) {
            if ((await $.session.surfaces()).length > 0 && (await inApp($))) {
              await $.ui.open({ id: PANE, title: TITLE })

              return
            }
            await $.clock.sleep(250)
          }
        })(),
      )
    }

    $.clock.every(REFRESH_MS, () => {
      quietly(
        (async () => {
          // The pane's open or closed state is shared through the store: closed by
          // the person in one session, it closes in every session; `/your-turn`
          // anywhere opens it everywhere (unless this session has autoOpen off).
          // A demo stands apart from all of it.
          if (await read($, demo)) return
          // Not the desktop app's session: no pane, nothing to fetch.
          if (!(await inApp($))) return
          const hidden = (await $.store.get(HIDDEN_KEY).catch(() => undefined)) === true
          const open = await isOpen($)
          if (hidden) {
            if (open) await $.ui.close({ id: PANE })

            return
          }
          if (!open) {
            if (options.autoOpen === false) return
            // No surface, nothing to draw in: opening now would only put the
            // engine's "ui.open: no-surface…" line into the transcript.
            if ((await $.session.surfaces()).length === 0) return
            await $.ui.open({ id: PANE, title: TITLE })
          }
          await refresh($)
        })(),
      )
    })
    quietly(inApp($).then(isApp => (isApp ? refresh($) : undefined)))

    return next(e)
  })

  on('command.run', { command: 'your-turn' }, async ($, e) => {
    // Every form of the command draws the pane or reads the app's sessions.
    if (!(await inApp($))) return { text: t.command.desktopOnly(TITLE) }
    if (/^\s*demo\b/i.test(e.args)) {
      const words = e.args.toLowerCase().split(/\s+/).filter(Boolean).slice(1)
      if (words.some(word => word === 'off' || word === 'stop' || word === 'end')) return { text: await stopDemo($) }
      const named = words.find(word => word === 'en' || word === 'ja')

      return { text: await startDemo($, { ...(named ? { in: languageOf(named) } : {}), play: words.includes('play') }) }
    }
    if (/^\s*(off|close)\b/i.test(e.args)) {
      await $.ui.close({ id: PANE })

      return { text: t.command.closed(TITLE) }
    }
    if (/^\s*undo\b/i.test(e.args)) {
      return { text: await undoDismiss($) }
    }
    if (/^\s*log\b/i.test(e.args)) {
      const checks = await traceLines($, 20)
      const infers = await traceLines($, 20, INFER_LOG_KEY)

      return {
        text: [
          t.command.logChecks,
          ...(checks.length > 0 ? checks : [t.command.logEmpty]),
          t.command.logInfers,
          ...(infers.length > 0 ? infers : [t.command.logEmpty]),
        ].join('\n'),
      }
    }
    if (/^\s*recheck\b/i.test(e.args)) {
      // Forget every finding: each checkable row is looked into again (after a permission change, say).
      verificationCache = {}
      await $.store.set(VERIFICATIONS_KEY, {})
      quietly(refresh($))

      return { text: t.command.rechecked }
    }
    // A plain /your-turn asks for the person's own list: it ends a demo too.
    if (await read($, demo)) await stopDemo($)
    await $.store.delete(HIDDEN_KEY)

    return { text: await openPane($) }
  })

  // Closed by the person (the close mark, Esc): stay closed in every session
  // until /your-turn asks for the pane again.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    // (Closing a demo's pane says nothing about the real one.)
    if (e.origin.kind === 'person' && !(await read($, demo))) await $.store.set(HIDDEN_KEY, true)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined && (await isOpen($))) quietly(refresh($))

    return done
  })

  // A press on a row's check column (its surface module posts `{ type: 'check' }`).
  on('ui.message', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const data = isRecord(e.data) ? e.data : undefined
    if (data?.type === 'check' && e.element.startsWith('check:')) {
      const id = e.element.slice('check:'.length)
      const row = (await read($, snapshot)).rows.find(one => one.id === id)
      if (row && !row.checked) quietly(check($, row, 'client'))
      else quietly(trace($, id, 'ignored', row ? 'already lit, via client' : 'not in the snapshot, via client'))
    }

    if (data?.type === 'toggle' && e.element.startsWith('toggle:')) {
      const kind = e.element.slice('toggle:'.length) as YourTurnKind
      if (FOLDED_BY_DEFAULT.has(kind)) {
        // Toggle the current atom, not a stale open value captured by a surface.
        await update($, expanded, current => ({ ...current, [kind]: current[kind] !== true }))
      }
    }

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    // The pane is drawn for the desktop app alone: its check column and its folding
    // header are regions of our own (Client), which the other surfaces do not have.
    if (e.surface !== 'desktop') {
      const { Box, Text } = $.ui.resolve(e)

      return (
        <Box paddingX={1}>
          <Text color="inactive" wrap="wrap">{t.ui.desktopOnly}</Text>
        </Box>
      )
    }
    const { Box, Text, Button, Client, Svg } = $.ui.resolve(e)
    const [snap, hidden, opened, now] = await Promise.all([
      read($, snapshot),
      read($, dismissed),
      read($, expanded),
      $.clock.now(),
    ])
    // A lit row is already dismissed: it stays for its glow, and leaves when that ends.
    const live = snap.rows.filter(row => row.checked !== undefined || (hidden[row.id] ?? -1) < row.lastActivityAt)
    const visible = live
      .filter(row => groupOf(row) !== undefined)
      .sort(
        (a, b) =>
          ORDER[groupOf(a) ?? 'seen'] - ORDER[groupOf(b) ?? 'seen'] ||
          b.lastActivityAt - a.lastActivityAt,
      )
    const groups = GROUPS.map(group => ({
      ...group,
      label: t.groups[group.kind],
      rows: visible.filter(row => groupOf(row) === group.kind),
    })).filter(group => group.rows.length > 0)
    const pendingCount = live.filter(row => row.verdict === 'pending').length
    const checkingCount = live.filter(row => row.verified === 'checking').length

    return (
      <Box flexDirection="column" gap={1}>
        {/* No title of our own: the pane's frame already carries it. */}
        <Box flexDirection="row" justifyContent="flex-end" alignItems="center" columnGap={2}>
          {/* The age of the list, then the one action: a real button, nothing else in it. */}
          {snap.isRefreshing ? (
            <Text color="inactive" size="footnote">
              {t.ui.refreshing}
            </Text>
          ) : (
            snap.fetchedAt > 0 && (
              <Text color="inactive" size="footnote">
                {t.ui.fetched(ago(now - snap.fetchedAt))}
              </Text>
            )
          )}
          <Button key="refresh" variant="secondary" onPress={() => quietly(refresh($))}>
            {t.ui.refresh}
          </Button>
        </Box>
        {snap.error && (
          <Text color="warning" wrap="wrap">
            {t.ui.fetchFailed(snap.error)}
          </Text>
        )}
        {groups.length === 0 && !snap.error && (
          <Text color="inactive" size="footnote">
            {!snap.fetchedAt
              ? t.ui.loading
              : pendingCount > 0
                ? t.ui.inferring
                : t.ui.empty}
          </Text>
        )}
        {/* The groups, set well apart from one another. */}
        <Box flexDirection="column" rowGap={2}>
        {groups.map(group => {
          // A group that starts folded shows its count alone; its header press opens it.
          const isFoldable = FOLDED_BY_DEFAULT.has(group.kind)
          const isOpen = !isFoldable || opened[group.kind] === true

          return (
          <Box key={group.kind} flexDirection="column" rowGap={1}>
            {isFoldable ? (
              /* One surface owns the whole left-hand disclosure. Hover/press tint
                 is local state, not native hover styling or a Button's child colour.
                 The clear action lives outside that surface's hit region. */
              <Box flexDirection="row" justifyContent="space-between" alignItems="center" columnGap={2}>
                <Box flexShrink={1} minWidth={0} overflow="hidden">
                  <Client
                    key={`toggle:${group.kind}`}
                    module="./group-toggle.tsx"
                    props={{ label: group.label, count: group.rows.length, open: isOpen }}
                    width={Math.max(1, Math.min(cellsOf(group.label) + String(group.rows.length).length + 8, e.props.bodyColumns - 12))}
                    height={1}
                  />
                </Box>
                {/* A visible action button, separate from the disclosure hit region. */}
                <Box flexShrink={0}>
                  <Button key={`clear:${group.kind}`} variant="secondary" onPress={() => quietly(clearRows($, group.rows))}>
                    {t.ui.clear}
                  </Button>
                </Box>
              </Box>
            ) : (
              <Box
                key={`header:${group.kind}`}
                flexDirection="row"
                alignItems="center"
                columnGap={1}
                paddingX={1}
                minHeight={2}
              >
                <Text weight="medium" size="footnote" color={group.kind === 'blocked' || group.kind === 'review' ? group.color : 'subtle'}>
                  {group.label}
                </Text>
                <Box key={`count:${group.kind}`} paddingX={1} backgroundColor={BADGE_BACKGROUND}>
                  <Text size="footnote" color="text" tabular>
                    {group.rows.length}
                  </Text>
                </Box>
              </Box>
            )}
            {isOpen && (
            <Box flexDirection="column" rowGap={1}>
              {group.rows.slice(0, PER_GROUP).map(row => {
                // While the check is lit, a green light sweeps over the row (an animated
                // SVG) and its texts dim as the light fades.
                const lit = row.checked !== undefined
                const fading = row.checked === 'fading'

                // A row the checker found done needs no check of its own: the group's clear button covers it.
                const hasCheck = row.kind !== 'running' && row.verified !== 'done'
                const fullColumn = hasCheck && !lit

                return (
                <Box
                  key={row.id}
                  flexDirection="row"
                  alignItems="stretch"
                  columnGap={2}
                  paddingLeft={1}
                  paddingRight={1}
                  overflow="hidden"
                >
                  {/* The glow: taller than any row and clipped by the row's own bounds,
                      since the overlay cannot know the row's height in pixels. */}
                  {lit && (
                    <Box position="absolute" top={0} left={0} right={0} bottom={0} width="100%" flexDirection="column" alignItems="stretch" overflow="hidden">
                      <Svg isInteractive alt={t.ui.done} source={GLOW_SWEEP_SVG} height={GLOW_HEIGHT_PX} />
                    </Box>
                  )}
                  {fullColumn && (
                    <Client key={`check:${row.id}`} module="./check-row.tsx" width="100%"
                      props={{
                        title: row.title, mark: group.mark, age: ago(now - row.lastActivityAt), columns: CHECK_COLUMNS,
                        action: (row.verdict === 'todo' || row.verdict === 'offer') && row.action
                          ? `${row.verdict === 'offer' ? t.ui.offerPrefix : t.ui.todoPrefix}${row.action}` : '',
                        strong: row.verdict === 'todo' && row.verified !== 'done',
                        reason: row.verdict === 'todo' && row.verified !== 'done' ? row.reason ?? '' : '',
                        detail: row.detail ?? '',
                        progress: [row.verdict === 'pending' ? t.ui.rowInferring : '', row.verified === 'checking' ? t.ui.rowChecking : ''].filter(Boolean),
                      }} />
                  )}
                  {/* The row's words: the title with its age, then the action and the notes.
                      minWidth 0 lets the column shrink under a long title instead of
                      pushing the check out of the row. */}
                  <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden" rowGap="xs"
                    {...(fullColumn ? { position: 'absolute' as const, top: 0, left: 1, right: CHECK_COLUMNS + 3 } : {})}>
                  <Box flexDirection="row" justifyContent="space-between" columnGap={2}>
                    <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                      {/* While the check is lit the row is plain text: a desktop draws a
                          Button's children in its own colors, and the green would not show. */}
                      {lit ? (
                        <Box flexDirection="row" alignItems="flex-start" columnGap={1}>
                          <Text color={GLOW} dimColor={fading}>{group.mark}</Text>
                          <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                            <Text color={GLOW} bold={!fading} dimColor={fading} wrap="truncate-end">
                              {row.title}
                            </Text>
                          </Box>
                        </Box>
                      ) : (
                        <Box flexDirection="row" alignItems="flex-start" columnGap={1}>
                          {/* Keep the status colour outside the native Button. */}
                          <Text color={group.color}>{group.mark}</Text>
                          <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                            <Button
                              key={`open:${row.id}`}
                              plain
                              dimColor={group.kind !== 'blocked' && group.kind !== 'review'}
                              onPress={() => quietly(openSession($, row))}
                            >
                              {row.title}
                            </Button>
                          </Box>
                        </Box>
                      )}
                    </Box>
                    {/* The age never shrinks; the title stays within its own column. */}
                    <Box flexShrink={0}>
                      <Text color="inactive" size="footnote" tabular>{ago(now - row.lastActivityAt)}</Text>
                    </Box>
                  </Box>
                  {/* The body: the action (or the app's words) and the notes. What the
                      checker found or is doing rides over the whole body as a see-through
                      drawing whose tooltip the pointer brings up. */}
                  {/* Verification tooltips belong to the body; the check column
                      has its own independent hover scope. */}
                  <Box flexDirection="column">
                  {tipOf(row) && (
                    <Box position="absolute" top={0} left={0} right={0} bottom={0}>
                      <Svg isInteractive alt={tipOf(row) ?? ''} source={tipOverlay(tipOf(row) ?? '')} />
                    </Box>
                  )}
                  {(row.verdict === 'todo' || row.verdict === 'offer') && row.action ? (
                    <Box flexDirection="column" rowGap="xs">
                      <Text
                        wrap="wrap"
                        color={row.verdict === 'todo' && row.verified !== 'done' ? 'text' : 'subtle'}
                        bold={row.verdict === 'todo' && row.verified !== 'done' && !fading}
                        dimColor={fading || row.verdict === 'offer' || row.verified === 'done'}
                      >
                        {row.verdict === 'offer' ? t.ui.offerPrefix : t.ui.todoPrefix}
                        {row.action}
                      </Text>
                      {/* The reason only under a todo still open: being under the offer or the confirmed group already says why. */}
                      {row.verdict === 'todo' && row.verified !== 'done' && row.reason && (
                        <Text color="inactive" size="footnote" wrap="wrap">
                          {row.reason}
                        </Text>
                      )}
                    </Box>
                  ) : (
                    row.detail && (
                      <Text color="inactive" size="footnote" wrap="wrap">
                        {row.detail}
                      </Text>
                    )
                  )}
                  {/* Progress notes stay secondary to the next action. */}
                  {row.verdict === 'pending' && (
                    <Text color="inactive" size="footnote">
                      {t.ui.rowInferring}
                    </Text>
                  )}
                  {row.verified === 'checking' && (
                    <Text color="inactive" size="footnote">
                      {t.ui.rowChecking}
                    </Text>
                  )}
                  </Box>
                  </Box>
                  {/* While the check is lit, its column holds the lit glyph alone. */}
                  {hasCheck && lit && (
                    <Box
                      key={`check-zone:${row.id}`}
                      flexShrink={0}
                      width={CHECK_COLUMNS}
                      minHeight={1}
                      flexDirection="column"
                      justifyContent="center"
                      alignItems="center"
                    >
                      <Text color={GLOW} bold={!fading} dimColor={fading}>☑</Text>
                    </Box>
                  )}
                </Box>
                )
              })}
            </Box>
            )}
            {isOpen && group.rows.length > PER_GROUP && (
              <Text dimColor>{t.ui.more(group.rows.length - PER_GROUP)}</Text>
            )}
          </Box>
          )
        })}
        </Box>
        {(pendingCount > 0 || checkingCount > 0) && (
          <Text color="inactive" size="footnote">
            {[pendingCount > 0 ? t.ui.inferringCount(pendingCount) : '', checkingCount > 0 ? t.ui.checkingCount(checkingCount) : ''].filter(Boolean).join(' · ')}
          </Text>
        )}
        {snap.inferError && (
          <Text color="inactive" size="footnote" wrap="wrap">
            {t.ui.inferFailed(Math.round(INFER_RETRY_MS / 60_000), snap.inferError)}
          </Text>
        )}
      </Box>
    )
  })
}
