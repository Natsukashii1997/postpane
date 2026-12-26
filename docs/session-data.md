# Local session data

The broadcast snapshot is the HUD projection, not the history database. Its
`sessionScope: "recent"` includes sessions that are running/waiting or have
presentation activity within 24 hours. `totals`, provider session counts and
interval statistics still cover their complete canonical facts; they are not
recomputed from that smaller array.

The mounted Sessions page queries the same runtime with `sessions`:

```json
{ "scope": "recent", "offset": 0, "limit": 100, "rootsOnly": true }
```

`recent` lists seven days or sessions in flight; `active` lists 24 hours or
sessions in flight; explicit `all` includes retained indexed history. `source`
and `project` are exact filters; an omitted project means all, while `null`
selects unassigned sessions. Search matches the recorded ID, title, source,
model or project path. `parentId` selects direct children and overrides
`rootsOnly`. Sources/projects are facets of the scope and relationship filter,
before the source, project and search filters. Pages are ordered by presentation time
descending, then source, ID and path; limits default to 100 and cap at 200.

`turnBars: true` (the Sessions page) adds to each row what its card draws:
`turnCount`, `turnBars` (the newest 64 turns' new tokens by kind, the
sub-agents' part apart, the compacted turns; 15-minute periods for a log that
marks no prompts), `contextTokens` and `contextFill`. They come from the same
ledger breakdown as `session_detail` and are kept per session until one of its
logs, sub-agents' included, is read further, so a page of unchanged sessions
queries nothing again. Other lists (the HUD, MCP) leave them out.

`Session.updatedAt` is that presentation time: the latest authoritative source
event or active-child event, with the file's recorded update used only when no
authoritative event exists. Scope membership, ordering and non-running day
groups use this time. Raw checkpoint timestamps remain separate for ingestion
and duplicate resolution; this presentation rule does not change token accounting.

The response has `kind: "sessions"`, `revision`, `generatedAt`, `items`, `total`,
`nextOffset`, `sources` and `projects`. A changed revision restarts pagination
at offset zero; clients never combine pages from different revisions.
`sessionsRevision` changes for session facts, canonical selection and rolling
scope boundaries, independently of the snapshot clock. Hidden Sessions windows
stop querying and retain their last display. Partially loaded list summaries
are labelled as covering loaded sessions.

## Sessions off the sidebar (#796)

A row's `offSidebar` says why the sidebar leaves it out; both sidebars, the
receipts and the Bots go by that mark alone, and quota reading, relays,
messages, the Sessions page and MCP still list every session. Core sets it in
one place (`src/crates/core/src/presentation/off_sidebar.rs`):

- `script`: a script or another session started it. Its log names an SDK
  client (`claude -p`, `codex exec`), or Claude Code's Codex plugin, or a
  desktop entrypoint it inherited (`entrypointInherited: true`, which Claude
  Code writes since 2.1.334 at the latest);
- `earlier`: a desktop tab went on from it in another session, and no process
  holds it now, as one that took it up again in a terminal would;
- `orphan`: a sub-agent whose session is not listed, or is off the sidebar.

A session waiting on the person's approval or answer carries no mark until that
is given, whoever started it.

A session a desktop tab holds, or that runs as a background job, is the
person's whatever its log says.

## Turns gone quiet (#796)

A turn whose log says nothing for 30 minutes counts as abandoned, unless its
client itself has it at work: Claude Code's register says `busy` for a process
that still runs, or OpenAI's desktop app lists the Codex thread in
`active_chat_turns` (`~/.codex/sqlite/codex.db`) and still runs, by the
`SingletonLock` of its profile. An end the log records stands whatever the
client says. When the app's list cannot be read, what was read before stands
for a minute, and PostPane's log says so.

## Claude's cards after a relaunch (#796)

A checkpoint keeps nothing a session said, so the words of what waits on the
person are read again from the logs: a next-step box or a handoff card from
the line that asked it, and a reply whose closing lines ask for something
(「**当前状态**：〔等你决定〕」, #562) from the end of its log. The reply is
looked for in the person's own sessions whose last turn ended within seven
days; older ones, hundreds of them, would bury the backlog. Seven days bounds
this one look only: a log read whole again, as after its file was touched, has
its words back however old, and a card already shown stands on. A card answered
or put away stays away: `ingestion_meta` keeps its key, a hash, under
`put_away_asks`.

## Questions a Codex thread asks while it works on (#796)

`request_user_input_async` returns at once, so its question is read from the
thread's log: it stands until a reply names it or its turn ends, as a request
card that is answered in Codex. The app takes no answer from outside. A turn
gone quiet as above, as one the app left behind when it quit, takes no answer
either: the card goes, and the session's row is 「待核对」.

## The ChatGPT app's conversations (#796)

They run on OpenAI's servers and leave no log here. The app
(`com.openai.codex`, which holds Codex and ChatGPT alike) keeps two files that
are read as they stand, at a look (3 s) after either changed
(`src/crates/agents/src/chatgpt/desktop.rs`):

- `~/.codex/sqlite/codex.db`, `local_thread_catalog`: each conversation's
  title, project and time, and for its Work conversations whether the server
  has them at work;
- `~/.codex/.codex-global-state.sqlite`, the key
  `chatgpt-conversation-resume-tokens-v1`: for each turn the app sent, the
  conversation and the record's end, four hours after it was sent. The
  record's `token` is a key to the conversation and is never read.

A turn sent here shows as running within seconds. What follows depends on the
conversation:

- A Work conversation (`conversation_origin` is `tpp`) is at work, or
  answered, by its status. Its end shows once the app has brought the
  catalogue up to date, which it does while it is in use, so it can come
  a quarter of an hour late and more. At work with nothing heard for 30
  minutes, it is `unverified` (「待核对」).
- Of an ordinary chat the app never tells the end: its status can stay at
  work for weeks, and its time moves seconds after a turn is sent. So it is
  `unverified` from then on, and 30 minutes after it last changed it is idle
  with no `outcome`. It is never said to be answered, unless the Chrome
  extension saw the answer.

A conversation counts as answered (「已回」) by `liveFacts.outcome` alone. An
answer to a turn sent from this Mac in a Work conversation gives a receipt
too; none has the answer's words. A Work conversation that changes for another
reason, as when it is renamed, stands among the day's answers as well: the
catalogue does not tell the two apart. Nor does it tell whether an answer has
been read: a status can go from at work to none at all with no one looking.

So the sidebar goes by what was opened from it (`opened-chats.ts`, #803): an
answered chat leaves 「等待处理」 once PostPane has brought it to the front, and
is listed again when its `lastMessageAt` is over 10 seconds later than that. A
page not shown tells of its answer's end only once it is, and the app moves the
time of the same answer by seconds: up to then it was read there. An answer
only read in ChatGPT stays listed for the day, and a Work conversation renamed
after it was opened is listed again. The stub and the hover receipt count and
list the same chats as the card (`chatgptDesk`, #805), and also one whose row
was taken off the card by hand.

A chat on chatgpt.com is told of by the Chrome extension: each turn's start,
and its end only while its page is open. Its `lastMessageAt` is the
question's until the end is told, then the answer's. With no end told, it runs
for 15 minutes and is `unverified` for the rest of its day (half an hour at
the least), then idle with no `outcome`. A review is its relay's to follow,
and is idle after the 15 minutes.

One the app takes out of its catalogue (archived, deleted) leaves the list at
once, though the record of its last turn stays; one never catalogued (a
temporary chat) leaves it after 30 minutes. PostPane's own reviews and
self-checks are left out by conversation and project. When the files cannot be
read for a minute, ChatGPT's card says that conversations may be missing.

## Claude Code processes that have gone (#251)

Claude Code registers each live process in `sessions/<pid>.json` under its
config home: its pid, when it started (`procStart`, UTC) and the session it
runs. It removes the file as it exits cleanly; a process killed outright
(`kill -9`, a crash) leaves the file behind. Every look (3 s) and collection
pass reads the registry, a file again only when it changed, and asks the
platform layer whether each pid still runs the process that started when the
file says (macOS: signal 0 and the process's start time; Linux: signal 0;
Windows: every process counts as running).

A Claude session a file named whose process has gone (the file left, or its
pid no longer runs) is idle, with no requests or attention, unless something
happened in it after the process went. A session no file ever named keeps the
transcript's 30 minutes: a terminal session may not register before its first
reply, so the absence of a file is no sign of an ended session.

A permission hook (`PostPane --permission-hook`) waiting on the HUD stops
waiting once the process that ran it is gone (launchd took it in), so its
card leaves the sidebar within a second instead of the approval wait.

`session_detail {id}` loads only the requested parser checkpoint and returns
its session, recorded usage entries, parent and children, including relationships
outside the HUD projection. With the usage ledger it also returns `sessionUsage`,
the same breakdown as agent-hud-native-open's `SessionUsage` for a host to publish:
every model and each model's 15-minute periods by agent id, the sub-agents' part
and the kept turns, with times in milliseconds and money as exact decimal
strings. For a requested `turn`, `turnCalls` lists that turn's calls
(each with the `log` it was recorded in) and `agents`: the sub-agents with calls
in it, each with its log, name and type (Claude Code's `agent-*.meta.json`
beside the log, else the log's title), the log that started it, when it began
and was last heard from, and whether it still runs. The session page draws them
as the turn's sub-agent timeline. Existing content stays visible while that session's
facts refresh; unrelated snapshots do not re-read a cold detail. These queries
use committed local facts and do not start collection or provider requests.
Local MCP exposes the same queries as `hud_sessions` and `hud_session`. Listings and the snapshot
cut texts over 500 characters and say their full length (#765); a session's
own texts are whole in `hud_session`, while a waiting approval's plan or diff
is given only by its start. One answer of the snapshot or the
session list holds at most 36,000 bytes of JSON (#776, `src/apps/mcp/src/pages.ts`
and `fit.ts`), about 18,000 tokens: above 25,000 tokens or 50,000
characters Claude Code sets an MCP answer aside in a file. `hud_snapshot`, `hud_refresh` and
`hud_set_preference` answer at a glance: sessions not idle, handoffs not
closed and the newest approvals, with their main fields; `listed` counts each whole
list and names the call that gives the rest. A section that grew past 12,000 bytes, or the
longest of them when all together pass 24,000, is only named there. `hud_snapshot`
with `section` gives one section whole, or a part of one after dots
(`handoffs.<id>.steps`), which is where a row too long for a page points to;
`hud_sessions` gives as many sessions as fit, and with `list` the projects or days they
cover. Each goes on from `nextOffset`. Synthetic
responses are available only after explicit `--demo`; failures never activate
sample data.

## Claude cloud sessions

Sessions that run on Anthropic's servers leave no transcript on this computer.
The `claude-cloud` account reader (`src/crates/agents/src/claude/cloud.rs`)
lists them every 60 s from `api.anthropic.com/v1/sessions` with Claude Code's
own sign-in (the `Claude Code-credentials` keychain item, read through
`/usr/bin/security`) and the `ccr-byoc-2025-07-29` beta header. Only
`environment_kind: anthropic_cloud` sessions that are `running`, or whose
`status_bucket` is `blocked` (waiting on the user), come back; a session this
computer runs with Remote Control is listed as `bridge` and is read from its
transcript instead. They reach the snapshot as `Reading.live_sessions` →
`AccountProjection.live_sessions`, are added to `sessions` (and found by
`session_detail`) only while the reading is good, and are never written to the
usage ledger, so Statistics does not list them. Their rows carry
`client: "claude-cloud"` and a `claude-cloud-session` navigation target that
opens `https://claude.ai/code/<id>`.
