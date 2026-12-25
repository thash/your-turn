# your-turn

A [mod](https://code.claude.com/docs/en/plugins/mods/overview) for Claude Code in the Claude desktop app on macOS. It adds a list of the sessions waiting on you beside the chat.

[日本語](README_ja.md)

<img src="docs/fill-en.gif" width="460" alt="The Your turn pane reading sample sessions: each row gets its next step, one after another, until six groups are filled in">

Run several Claude Code sessions side by side in the desktop app and you lose track of which ones are waiting on you. Claude has drafted the PR description but the PR isn't open, say. Its part is done and yours isn't. Those pile up, and it's easy to forget them.

your-turn reads where each session's conversation stopped, works out whether anything is left for you to do, and lists it.

## What you get

It reads the history of the sessions that were active in the past week and has an LLM work out one thing for each: is there anything left for the person to do? If there is, the session goes on a list in a pane beside the chat. A session that still has something for you stays on the list after the week is up. The list is split into groups:

| Group | What's in it |
| --- | --- |
| **Needs you** | Stopped until you answer, approve, or do something by hand |
| **Ready for review** | The app marked it ready for review |
| **Suggestions** | Claude offered something you didn't ask for |
| **Finished, unread** | Claude finished, and you haven't opened it since |
| **Confirmed done** | Your next step turned out to be done already |
| **Working** | Claude is running right now |

Rows under **Needs you** show the next step and why. **Suggestions** are things like "Shall I write release notes while I'm at it?": Claude getting ahead of you, so feel free to ignore them.
**Confirmed done** holds steps that left a trace somewhere Claude Code can reach, like a message sent or a PR opened, and the trace was found.

When you've done your part, click the box at the right end of the row and it goes away. You can think of the pane as a to-do list that keeps itself up to date. If you'd rather be polite about it, tell the session you're done and let the next turn take it off the list.

The list refreshes every 30 seconds and whenever a turn ends.

<img src="docs/check-en.gif" width="460" alt="Clicking a row's box: the row glows green and leaves, then Clear empties the Confirmed done group">

*Check a row and it leaves. **Clear** empties **Confirmed done**.*

## Install

You need macOS and the Claude desktop app.

```bash
claude plugin marketplace add thash/claude-plugins
```

```bash
claude plugin install your-turn@thash
```

Run both in a terminal. The mod loads in the next session you start in the desktop app. The pane shows only there, not in a terminal `claude` session.

To add it from the app instead, follow [Find and add a plugin](https://claude.com/docs/plugins/overview#find-and-add-a-plugin) in the Claude docs. The marketplace to add is `thash/claude-plugins`.

The first time, it has a week of sessions to read, so it can take a few minutes before everything is filled in. After that, a session is only read again when something new has been said in it.

To see what it looks like, type `/your-turn demo` and try it on sample data.

To update:

```bash
claude plugin update your-turn@thash
```

To remove it:

```bash
claude plugin uninstall your-turn@thash
```

And to drop the marketplace as well:

```bash
claude plugin marketplace remove thash
```

## Using it

- Click a title to jump to that session.
- Click the box on the right when you've dealt with a row, or when the guess was off. The row stays gone until that session moves again.
- Hover over the next step to see what the checker found.
- Close the pane and it stays closed in every session until you type `/your-turn`.

| Command | What it does |
| --- | --- |
| `/your-turn` | Open the pane |
| `/your-turn off` | Close the pane in this session |
| `/your-turn undo` | Bring back the row you dismissed last |
| `/your-turn recheck` | Check every next step again |
| `/your-turn log` | Print recent clicks and model calls |
| `/your-turn demo` | Show sample rows instead of your sessions |
| `/your-turn demo off` | Leave the demo |

`/your-turn log` is there for the day a click seems to do nothing. `/your-turn demo play` replays how the pane fills in on a first run.

## Settings

Change them under `/plugin`, **Installed**, your-turn, **Configure options**. Or from the shell:

```bash
echo '{"language":"ja"}' | claude plugin configure your-turn@thash --values-stdin
```

| Setting | Default | What it does |
| --- | --- | --- |
| `language` | `en` | Language of the pane: `en` or `ja` |
| `inferModel` | `claude-opus-5-5` | Model that reads your sessions |
| `autoOpen` | `true` | Open the pane when a session starts |

- The next step is written in whatever language the conversation is in, whichever `language` you pick.
- `inferModel` takes a model id or an alias like `haiku`. If your account or provider doesn't have the default, your-turn uses the model your session is running on.
- Changing `inferModel` makes the pane read every listed session again.
- Set `inferModel` to nothing and no model is called at all. The pane then shows only what the app itself recorded about each session.

## How it works

your-turn gets the list of sessions from the desktop app and reads the notes the app keeps on each one. It never writes to your sessions. Checking a row off does clear the dot the sidebar shows on that session, though: the one for needs input, failed, or unread.

For each session it sends the end of the conversation, 32,000 characters at most, to the model. The answer is one of five: (1) something is left for you, (2) Claude made an offer, (3) you're waiting on something that hasn't happened yet, (4) it's done, (5) it can't tell.

When the next step is something that can be checked from outside, a second pass lets the model call tools the session already has connected (Slack, mail, calendar, GitHub, Notion, issue trackers, your other sessions' transcripts) to see whether you've done it. Only tools whose names say they read are offered to it. If that turns up proof that you did, the row moves to **Confirmed done**.

LLM calls go through the session's own API client and account, and tool calls through its MCP connections. So the ends of your recent conversations are sent to the LLM, and that adds to your usage.

[DEVELOPMENT.md](DEVELOPMENT.md) has the details.

## Caveats

- In auto mode, the checker's tool calls are refused unless you've put those tools in `permissions.allow`. Add them, then run `/your-turn recheck`.
- It only reads the end of a conversation, so it's sometimes wrong. Dismiss the row and move on.
- It relies on files the desktop app doesn't document, so an app update can break it.
- This is a personal project.

## License

[Apache License 2.0](LICENSE)
