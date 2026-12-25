# Developing your-turn

your-turn is a [mod](https://code.claude.com/docs/en/plugins/mods/overview): one hooks module, a few surface modules for the pane's pointer regions, and a test file. There is no build step and no dependency to install.

## Run it from a clone

```bash
git clone https://github.com/thash/your-turn.git
```

```bash
ln -s "$PWD/your-turn" ~/.claude/skills/your-turn
```

Then start a new session in the desktop app. The mod only runs there: a session started in a terminal has no pane (see [Where it runs](#where-it-runs)), so `claude --plugin-dir` is of no use here. A session reloads the linked copy each time you save a file. If you also have your-turn installed from the marketplace, that copy is the one that loads: uninstall it, or disable it, while you work on the clone. Remove the link when you are done.

`/your-turn demo` shows sample rows without reading your sessions or calling a model, which makes it the quickest way to look at a change to the pane. It takes two words, in any order:

- `play` starts the rows unjudged and fills them in over about nine seconds, as a first run does: a verdict per row, and the checker at work on the two rows that have something to look up. Both findings land mid-way, so the play ends on a quiet step.
- `en` or `ja` draws the pane and the samples in that language until the demo ends, whatever `language` is set to.

So `/your-turn demo ja play` is the Japanese pane filling in. This is also how the screenshots and clips in `docs/` are made.

## Test and validate

```bash
claude plugin test .
```

```bash
claude plugin validate .
```

It passes with one warning, `No version specified`. That is on purpose (see [Release](#release)), and it is why `--strict` is left off: with it, the warning fails the run.

The tests run against Claude Code's own test engine. No session, sign-in or network is needed, and the model is always mocked.

- Every test is registered with `each(...)`, which runs it once per language. A test gets that language's words as its third argument (`w`) and looks for those, so the Japanese and the English pane are held to the same behaviour.
- `world(on, w, setup)` stands in for everything outside the mod: the app's session list and files, the store, the clock, the model, and the MCP tools the checker calls. What the mod did is on the object it returns (`inferred`, `toolCalls`, `completed`, …).
- The words a test expects are spelled out in `WORDS` at the top of the test file. They are not read from `strings.ts`, so a changed label fails a test until you change it in both places.

`validate` also type-checks the module and the tests, and lists every event the mod hooks and every call it makes.

## Files

| File | What it holds |
| --- | --- |
| `hooks/register.tsx` | The mod: roster, inference, checker, pane |
| `hooks/strings.ts` | Labels and prompts, by language |
| `hooks/demo.ts` | Sample rows for `/your-turn demo` |
| `hooks/check-row.tsx`, `group-toggle.tsx` | The pane's pointer regions |
| `types/index.d.ts` | Values kept in `$.state` |
| `tests/your-turn.test.tsx` | Tests |
| `.claude-plugin/plugin.json` | The manifest |

## How a refresh runs

Every 30 seconds, at the end of a turn, and on **Refresh**, `refresh()` in `register.tsx` does this in order:

1. **Roster.** `fetchRoster` asks the app's `ccd_session_mgmt` server for the sessions, and adds this one.
2. **Classify.** `classify` puts each session in a group from the app's own record of it. A finished session becomes a candidate if it was active in the last 7 days, or, whatever its age, if the model last found a todo in it or found it waiting and nothing has happened in it since. A waiting verdict carries the time its thing is due (`until`): once that has passed, the session is judged anew.
3. **Infer.** `analyze` asks the model about up to 8 candidates that have no current verdict. `compactTranscript` cuts the conversation down first.
4. **Check.** For up to 2 todos that came with a way to check, `checkWithTools` runs the checker: the model names a read-only tool and its arguments, the mod calls it, the model reads the result, for at most 8 rounds.
5. **Draw.** The rows go into `$.state`, and the `ui.render` hook draws them.

The checker is a loop inside the mod and not a subagent, because in auto mode a subagent started by a mod is refused.

## What is kept where

`$.state` (this session only, survives a reload): `snapshot` (the rows), `dismissed`, `expanded`, `demo`.

`$.store` (shared by every session, one JSON file under `~/.claude/plugins/store/`):

| Key | What it holds |
| --- | --- |
| `verdicts`, `verdicts.en` | The model's verdict per session: Japanese prompt, English prompt |
| `verifications` | What the checker found per session |
| `dismissed`, `dismissedLog` | Rows the person dismissed, and their order for `undo` |
| `hiddenByPerson` | The person closed the pane |
| `leases` | Which session is working on which row right now |
| `checkLog`, `inferLog` | Recent steps, printed by `/your-turn log` |
| `checkerLog` | The checker's tool errors, verbatim |

Sessions do not talk to each other. Each one re-reads the store at every refresh, and takes a 5-minute lease on a row before asking the model about it, so two open sessions do not ask about the same row twice.

A verdict stays valid while the session's last activity, the prompt version, the model and the language are the same. It also carries a hash of the text the model read, so a session that became active without its words changing is not asked about again.

## Changing things

- **A label or a prompt**: edit `strings.ts`, in both languages. If a prompt change should make every session be asked again, raise `VERDICT_VERSION` (or `VERIFY_VERSION` for the checker) in `register.tsx`.
- **A new language**: in `strings.ts`, add one more object of the `Strings` type and name it in `Language`, `TABLES` and `languageOf`. Then give it sample rows in `demo.ts`, list it under `options` in `plugin.json`, and add its words to `WORDS` in the tests. Its verdicts get their own store key automatically.
- **A tool for the checker**: add a pattern to `CHECKER_TOOL_PATTERNS`. A tool is only handed to the model if its name also passes `isReadOnlyTool`. The mod gets a tool's description but not its schema, so if the model keeps getting the arguments wrong, describe them in `PARAM_HINTS`.
- **The sample rows**: `demo.ts`, one list per language.

## The inference in detail

- **What the model reads.** The last 80 messages of the session: the person's messages whole (up to 2,000 characters each), Claude's earlier replies cut to their first 240 and last 320 characters, the last reply whole (up to 4,000), and the lot held to 32,000 characters from the end. The prompt tells the model to treat it as data and follow nothing inside it.
- **How it is asked.** At high effort, with a 90-second timeout. Until some model has answered, the first row goes alone, so one call settles which model works; after that, up to 8 rows are asked at once.
- **An empty reply** is asked once more at medium effort. Empty twice is taken as the model declining to talk about that conversation: it is stored as `unclear` under the input's hash, nothing is shown, and the session is not asked about again until its words change. A reply that is not the JSON asked for is `unclear` too.
- **A failure** (an API error, a transcript that cannot be read) is shown under the rows with the session's title and the reason, and that session is tried again after 10 minutes.
- **A refused model.** If the API rejects the configured model with a 4xx other than 429, the session's own model is tried, and whichever model answered is used from then on.
- **Versions.** A stored verdict from a newer `VERDICT_VERSION` than the running code counts as current, so sessions still running older code do not overwrite it and ask again.

## The checker in detail

- It runs only for a `todo` whose verdict came with a `verify` sentence, and only if the session has a tool it may use.
- **Which tools.** MCP tools whose names pass both `isReadOnlyTool` (a reading verb, no writing verb) and `CHECKER_TOOL_PATTERNS`. Bash and other built-in tools are never offered. The list is taken at every refresh: a session's MCP servers connect after `session.start`, when `$.tool.list()` still holds none of their tools.
- **Each round.** The model answers with JSON: either a tool call or a final result. The mod makes the call with `$.mcp.call`, cuts the result to 8,000 characters, and adds it to the next prompt. At most 8 rounds.
- **In auto mode** a mod's MCP call has no model request behind it for the permission classifier to judge, so it is refused unless the tool is in `permissions.allow`. A refusal that asks for the call to be issued again is retried once.
- **How long a finding stands.** `done` stands while the session does not move. `not_done` is looked into again after 12 hours, `unverifiable` after 1 hour. `/your-turn recheck` forgets them all.

## What is read from the app

- **The list**: `list_sessions` on the app's `ccd_session_mgmt` server. It leaves out the current session, which `get_session` with `"self"` puts back.
- **Each session's record**: `~/Library/Application Support/Claude/claude-code-sessions/<org>/<user>/local_<id>.json` (and the same under `Claude-3p`). From it: `postTurnSummary.status_category` and `needs_action`, `turnWrapUp.description`, `lastFocusedAt`, `lastActivityAt`, `completedTurns`.
- **Groups from the record**: `blocked`, `needs_input`, `failed` or a `needs_action` text put a session under "needs you"; `review_ready` under review; a finished session not focused since its last activity is unread.
- **Transcripts**: `list_events` for other sessions, `$.session.messages()` for this one, since `list_events` refuses the current session.
- **The one write**: `mark_completed` on `ccd_sidebar` when a row is dismissed.

## Where it runs

Only in sessions the desktop app started. The list, the transcripts and the links all come from the app's `ccd_session_mgmt` server, which no other session has.

- `inApp` asks the server for this session. Once it has answered, the session counts as the app's for good.
- When the call is rejected and the tool is not in `$.tool.list()` either, the session is not the app's (a terminal, an editor): the pane is not opened, nothing is fetched, and `/your-turn` answers that the mod needs the desktop app.
- A "no" is not kept, so a server that connects late is picked up at the next 30-second beat.

## The pane's drawing

A few things are the way they are because of how each surface draws:

- **The check column** is a surface module (`check-row.tsx`) that lays out the row's text transparently, to get the row's height, with the column beside it. The visible title button, text and tooltip are native elements laid over it. If you change a text's size, weight or spacing, change it in both.
- **Tooltips** are a see-through SVG with a `<title>`, laid over the action line.
- **The green sweep** after a check is an animated SVG.
- **Other surfaces** (mobile, an editor) have no surface modules for the check and the folding header. The mod does not draw the pane there: it shows one line saying the pane is in the desktop app.
- **The dismissal is recorded before the row lights up.** If a reload cancels the timers, the next refresh still drops the row.
- **Transparency is spelled `rgba(0,0,0,0)`.** The keyword `transparent` left a black border on the desktop.
- **A press is taken once.** The same click can be posted twice before the redraw takes the check away, so `check` reserves the row's id before its first `await`.
- **Pointer rules.** A press counts when a left-button down and up both land inside the region. A right click, an up with no down, or a leave in between cancels it. Some hosts deliver input before they report the region's size. Until a size is known, the folding header counts only negative coordinates as outside; the check row takes no press, since it cannot tell where its column is.
- **The sweep's width.** The SVG has an intrinsic width of 4096px and no `width` prop, so it shrinks to the row. A percentage width alone made the isolated frame fall back to a default width and cut the sweep short.
- **The folding header** tints itself from its own pointer events, not from `Box` hover or a button's child colours, so the label and the count light up as one region.
- **The test kit injects sizes.** It checks structure and input handling, not how the desktop lays things out. Look at the real pane after a change to the drawing.

## When something does not work

- `/your-turn log` prints the last check presses and inferences.
- A checker call that was refused shows in the row's tooltip as `Could not check: …`, and its full error is in the store under `checkerLog`. In auto mode this usually means the tool is not in `permissions.allow`.
- For a mod that is installed, not loaded with `--plugin-dir`, load failures go to the debug log: start with `claude --debug` and look under `~/.claude/debug/` for lines that name `your-turn`.
- `claude plugin validate .` reads the files as Claude Code will, without starting a session.

## Release

`plugin.json` has no `version`, on purpose. Without one, Claude Code takes the commit it installed as the version, so every commit on `main` is a release: `claude plugin update your-turn@thash` fetches whatever `main` holds. Keep `main` in a state you would ship.

If a `version` is ever added back, a push that does not raise it reaches nobody: the update compares that string alone.
