English | [한국어](operator.ko.md)

# zigmini-gateway operation and development guide

This document is a guide for the operators and the development agents of this repository. It covers the production gateway installed with npm, deployment, the bridge, the branch and release rules, and the tests. The guide for users who install with npm is in the [setup guide](setup.md), and the project overview is in the [README](../README.md). Code paths in this document (`host/...`, `src/...` and so on) are relative to the repository root.


This is the gateway of zigmini (a personal AI assistant in the role of JARVIS). It sits between the clients and the execution core (the engine) and handles conversation routing, event records, approval relay and speech recognition. For the design, see `docs/design-v0.md`.

What it contains now:
- The gateway (Bun + TypeScript, launchd agent `com.zigmini.gateway`)
- A Discord-like web chat client for development (the gateway serves it itself)
- A host STT server (mlx-whisper, OpenAI-compatible `/v1/audio/transcriptions`)
- The engine bridge: it starts the engine in native RPC mode with its plugins loaded, and opens it as a token-authenticated WebSocket that the gateway can connect to (launchd agent `com.zigmini.bridge`)
- Independent work sessions: works and commands are first recorded in SQLite, then run and report separately from the main conversation
- The web and Android inbox: unanswered questions, expired requests and answers that need delivery confirmation, listed separately from the conversation history

There is no Discord bot yet.

## App notification level

Web settings and the Android settings screen that contains Manual edit one gateway-persisted value:
`inbox-only` (default) or `all-replies`. `GET/PUT /api/settings/notifications`
uses `{ "mode": "inbox-only" }` or `{ "mode": "all-replies" }`.
The trusted web port and approved app clients can change it. A successful write
publishes `notifications.updated`; clients refresh after reconnecting.
Each gateway keeps its own value across restarts. There is no separate phone preference.
In the app, choose it in **More > Language and notifications**.
A failed save keeps the last confirmed choice and shows Retry.

## Screen language

`GET/PUT /api/settings/language` reads and sets the gateway-wide screen language, `{ "language": "en" }` or `{ "language": "ko" }`. It is stored in the gateway home file `language` (`~/.zigmini/language`, the file the setup wizard writes); a missing or invalid file means English. A change publishes `ui-language.updated`. The gateway server also writes its fixed messages for people in this language (improvement 253): HTTP `message` fields, chat notices and errors, update progress and results, notification titles, `/version` and `/usage` replies and slash command descriptions. It reads the file each time it makes a message, so no restart is needed. Machine values (`error`/`code` fields, event types), text sent to the engine, log lines and terminal CLI output don't change. The profile defaults follow the language too ("Me"/"나", "Zig"/"지그"); a name the user set is kept.
Activation reads persisted native history locally instead of opening dormant
sessions and transferring their complete history over RPC. Existing replies
remain suppressed; eligible replies written while disconnected are recovered.

All replies includes each completed main/work agent message and preserves existing
confirmation notifications. Stream fragments and user messages do not alert.
Explicit `/api/notify`, schedules and vibration-only notification policy are unchanged.
Use the updated gateway and app together. Do not use production notifications to test this feature.

## Architecture

```
브라우저 (http://127.0.0.1:8700)
   │ WebSocket /ws, POST /api/voice
게이트웨이 ─────────────────────────────────┬─ omo 브리지  ws://127.0.0.1:18990 (토큰 인증) ── unix 소켓 ── omo --mode rpc (플러그인 포함)
                                              └─ STT 서버        http://127.0.0.1:8787/v1
```

(브라우저: browser, 게이트웨이: gateway, 브리지: bridge, 토큰 인증: token authentication, 소켓: socket, 플러그인 포함: with plugins, 서버: server.)

## One-time preparation

1. **Sign in to a model account.** The gateway shares the authentication, model and extension settings in `~/.omo/agent` that the normal CLI uses. Sign in under "Model accounts" in the web settings on the Mac (or on the setup page at http://127.0.0.1:8700/setup). A global `omo` isn't needed. As an alternative, start the pinned engine with this agent folder (`env OMO_CODING_AGENT_DIR=<agent folder> SENPI_CODING_AGENT_DIR=<agent folder> bun ~/.zigmini/omo/current/node_modules/.bin/omo`) and type `/login`. When no model account is signed in, `zigmini doctor` warns (item `accounts`) and prints this command with the exact paths. An OMO you already signed in with on the same folder also counts.
   An installation moved with `zigmini migrate` keeps the conversation history in the old session folder, because the DB stores the absolute paths of the session files (`ZGW_OMO_SESSION_DIR` in `~/.zigmini/config.env`). The gateway sets the preset `ZGW_OMO_PERMISSION_PRESET` itself when it opens a session. In a production installation `zigmini setup` writes `full-access`, so no permission request card appears when the agent uses a tool. From engine 5.1 the preset really applies, so if you change it to `read-only`, a permission card appears for every tool other than reading.

   The model picked in the web or the app is stored separately in the gateway DB as the gateway's global default. A global change targets main and open sessions confirmed to inherit that default. New sessions use it unless their merged agent definition specifies a dedicated model. The saved choice stays after a reload, restart or session replacement and doesn't change global omo's default model. For this, the bridge loads `model-control.ts` only as a launch argument and uses the session-only model change API. It is not registered in the global extension settings.

   A model specified in the agent definition or inherited from the common defaults is dedicated, even when its provider and model ID match the global default. Global changes skip dedicated sessions, conversations with their own model choice and sessions whose model source is unknown. Reconnection and the first read after a gateway restart use the model setting recorded for that session, not the current definition or a match with the global model. A session with no usable record follows its definition: without a model it inherits the global default.

   In an agent conversation without a designated model, the web header changes only that conversation (`PUT /api/model?conv=<id>`, web port only). The gateway stores the choice for that conversation, sends it to that session alone and uses it for the conversation's next sessions; the global default, main and other conversations stay unchanged. A designated conversation refuses this change with `409 model_designated`. **Follow global model** in the same header sends `DELETE /api/model?conv=<id>` (web port only): the gateway removes that conversation's choice, moves an open session to the global model at once, and an unopened session gets the global model once when it reopens (also after a restart), then follows global changes. Deleting an agent conversation also removes its choice. The no-query `GET`/`PUT /api/model` and the `model.changed` event that the app uses are unchanged.

   Editing or clearing a model definition affects new sessions, not an existing session that stays open or reconnects. The current dedicated session remains protected from global changes until replacement. Removing an agent's own model setting can reveal a dedicated model from the common defaults; it doesn't necessarily restore global inheritance.

   On the web, choose **Model** from the provider-grouped list in the agent editor or **Shared defaults**. Selection and clearing each update the whole pair in one edit; saving records the selected provider automatically. Untouched partial definitions and saved values outside the list stay intact. The definition format and field-by-field merge are unchanged. The header shows **(designated model)** beside a locked picker, not a temporary per-agent model control. Save a definition change and use **New session** to apply it. See [Agents in the user manual](manual.md#211-agents) for clearing, inheritance and list failures. This adds no Android agent editor or designated-model header; the app remains on main.

   Why native RPC and not `omo app-server`: app-server mode starts without the engine plugins, so it cannot use the Anthropic subscription models, and it crashes when the plugins are attached (engine 5.0.0-0.beta.90).
2. **(Optional) Connect the bank system.** If you already connected it to the global omo, the gateway uses the same extension and MCP settings. To connect it newly, use `zigmini integrations install --tool omo --mcp-file ~/.omo/agent/mcp.json --settings-file ~/.omo/agent/settings.json ...`, and pass `ZIGMINI_HOME`, `ZIGMINI_SCOPE` and `ZIGMINI_CONNECTION` as environment variables when you start the bridge. The home path must be a real path, not a symbolic link.

## Run

Production installation and operation use the npm package. The installation procedure is ["Install" in the setup guide](setup.md#install).

```sh
zigmini start                      # register the gateway and the bridge with launchd and start them
zigmini status                     # launchd state, health, permission consent state
zigmini doctor                     # full check. --fix starts again only the launchd agents that have a problem, repairs a tangled install list and removes slots an interrupted update left
zigmini restart [gateway|bridge]   # restart
zigmini stop                       # stop the gateway and the bridge. Engine works in progress also end
```

The security check of user messages is on by default; turn it off or on with the "Message check before the engine" switch in the web or app settings. The "Output check" switch is described under ["Security check" in the setup guide](setup.md#security-check); the "Formal verification" group is hidden for now (bug 377). Held messages live only in gateway memory, so a restart drops them unsent. See ["Security check" in the setup guide](setup.md#security-check). You install the voice servers (STT, TTS) and turn them on and off with "음성 설치" (Install voice) and "음성 켜짐/꺼짐" (Voice on/off) in the web screen. The logs are `gateway.log`, `bridge.log` and `updater.log` in `~/.zigmini/logs`. Then open http://127.0.0.1:8700 in a browser.

During development, do not use the production home (`~/.zigmini`) and the production ports. Start with a temporary home (`ZIGMINI_HOME`) and other ports. The contract test harness (`test/contract/harness.ts`) is an example. Remove the production `ZGW_*` and `ZIGMINI_*` variables from the test shell (bug 97).

### Continuing work after the gateway restarts

The gateway opens engine sessions with `retain_on_disconnect`, so the engine continues its work when the gateway restarts. As soon as the restarted gateway connects to the engine, it opens again, with the same session path, each conversation that has a turn that is not finished in the records, and handles it like this.

- Still in progress: it attaches to that session again and continues to receive the following answers.
- Finished while the gateway was down: it fills in the answers it missed from the session records and completes the turn.
- Also cut on the engine side (the engine died, a bridge restart and so on): the chat says "Continuing the work a restart interrupted (1/2)." and main goes on. What it had written stays in its place. This happens at most 2 times without a finished answer. If the answer is cut again, the gateway closes the turn and asks you to check it and give the instruction again (bug 988).
  - A message the engine has taken is not sent again, and the gateway runs no tool again. If the engine left a mark on the session (`interrupted-run`), it goes on with `resume_session`; without a mark (a bridge restart) it gets the instruction to continue. Both tell the model to check first what is already done. The model can still call the same tool again.
  - The same holds when main is cut while it answers a work report or works on its goal (auto-continue). For a report without a mark, the gateway gives main that report again.
  - It does not go on in these cases. An answer you stopped, also while the connection was down, is closed as stopped. A new message written in the meantime takes the place of the continuation. A session that an update moved goes on by itself on the new engine. An answer that ended with a model error is closed with that error.
- An update moves main while it uses a tool (bug 1001): the old engine puts the running eval cell in the background and ends its run. The gateway keeps the turn open, and main shows as answering. The turn ends once the new engine has finished the work and main has read how that cell ended.
  - Stop ends the cell on the old engine, and the run on the new engine as soon as it starts. Commands that run in the background stay, as with any Stop.
  - A new message or a work report waits until main reads how the cell ended, or until main uses another tool on the new engine. The new engine tells main these ends one after the other, and a message in between would make it keep the rest back. The old engine waits at most 2 minutes for the cell. The message is stored, so it also outlives a restart of the gateway, and a notice says once why it waits.
  - A message that waits when you press Stop is kept. It goes to a turn of its own after the stopped one, like a message that was queued behind a normal answer.
  - If the new engine doesn't go on within 10 seconds, the gateway continues the answer as after a cut, with the notice above. If the session can't be opened three times, it tells you and closes the turn.

It finds the missed answers from the session entry id cursor (`conversations.omo_cursor`). The chat screen shows what it did in a gray notice line.

The recovery of work sessions is separate from the continuation of the main conversation above. The gateway keeps the requester connection IDs in the DB, and the bridge keeps the existing native requester connection and the unanswered UI requests when the front connection changes. After the ownership recovery is done, it delivers the UI requests again. If the native host itself is gone, it leaves the work and approval ownership as `unknown` or `needs_review`, and it does not run again an earlier approval or a work command that was already accepted.

When backpressure occurs on the front transmission, the bridge keeps one pending frame without a size limit separately, and limits only the additional backlog after it to 8 MiB. So it can deliver one response larger than 8 MiB in order, but if another large frame arrives before the first held large frame is drained, it does not drop the response or raise the limit; it disconnects with `gateway_frontend_backpressure`. Requesting several large responses at the same time can still hit this limit.

### Keeping busy sessions

The gateway replaces the session file of the main conversation with a new file and passes a handoff note in two cases: the age rotation (the session is older than 3 hours and the conversation has been quiet for 10 minutes) and a manual replacement ("새 세션" (New session)). Both wait only while a main turn runs and while main has an open dialog or question. The bridge also waits while a tool call has no result or async work is alive (a child task, a detached eval cell, a background terminal, a monitor). Unfinished works, unreported work results and inbox decisions, main's git security cards included, do not hold the replacement. They go to the new session (handoff note, `ZGW_WORK_STATE`, one work notice). `rotation` in `/api/health` shows what holds the replacement now.

A manual replacement also proceeds when the main turn holds only residue: a message the engine refused because compaction did not complete (the gateway closes that input and does not send it again), an input no engine run will consume, or a work notice whose send already ended. It still requires the engine to report no running turn, compaction, retry, queued input or question, and known ownership. The residue closes as `interrupted` and is never replayed. Automatic (age, size, compaction count) replacements still wait. Two automatic limits force a replacement: the session file reaches 20 MB, or 5 update compactions have run. `ZGW_SESSION_MAX_AGE_MS` and `ZGW_SESSION_IDLE_MS` override the age and the quiet time.

New session also works right after the gateway has connected to the engine (bug 342). While the gateway brings the open works back (about 4 to 7 seconds per connection on this Mac, estimated from the log), only maintenance waits. A work belongs to a conversation and not to a session, so the new session gets the reports that arrive meanwhile. A main session that is being opened is replaced once it is open. An answer that the gateway goes on with by itself (bug 988) is stopped by the new session, which doesn't go on with it. While main answers your own message or a work's report, the "New session is held" card shows as before.

#### Forced new session

There is no separate force button. In main, New session (web header; Android: the New session entry in the model menu) first asks the gateway what holds the change (`conversation.force.preview`, field `blockers`). When nothing holds it, it works as before. When something holds it, a "New session is held" card shows why it is held (one line per blocker), when the change happens, what moves, what stops and the wait limit. "Change anyway" sends the forced request; "Cancel" keeps the session. A held plain `conversation.rotate` is refused with the code `turn_running` (a turn holds it) or `rotation_held` (the engine-side checks hold it), and the clients then open the same card. `zigmini rotate-main --force` sends the same forced request. An agent conversation is refused (`force_agent_unsupported`); New session there works as before.

- Running turn: the request never stops it. The gateway schedules the change and switches right after the turn ends. An open approval dialog or a native question still holds it.
- Background work: detached eval cells, background terminals, tool calls without a result, subtasks inside the main session and other background owners end with the old session. The gateway waits up to 5 minutes for them (`ZGW_SESSION_TAKEOVER_WAIT_MS` changes it), then closes the old session. A detached eval cell has a default run budget of 300 seconds in the engine, so a default cell has ended by then. Terminals and in-process subtasks have no own end, so a longer wait only delays the change. While it waits, the web and the app show "Forced change: waiting for background work (until {time})".
- Never wait: monitors and subtasks in their own process (category tasks). An unfinished goal or todo list doesn't hold the change either.
- Starting subtasks: a category subtask that has not finished starting is the one exception. The engine hands a subtask over to the next session only when its start ended within 5 seconds of the close, so the gateway waits (same limit) until the start ends. This usually takes a few seconds. The wait notice names "subtasks that are still starting".
- Handoff memo: the gateway writes the unfinished goal, the unfinished todo items, the subtasks that keep running and the list of stopped items (including monitors) into the memo.
- Subtasks: after the switch the gateway sends a cross-session `task_send` (all_scope) to each category subtask that still runs. Its later results and completion notices then go to the new main session.
- New turn: the gateway then sends the memo to the new session once, as its own turn. The new main checks how far each item got before it continues. Nothing the old session did is sent again. When nothing was carried or stopped, no extra turn starts, and the memo goes with the next message.
- Restart: the schedule lives only in the running gateway. A gateway restart drops it.
- Status: `/api/health` shows it under `rotation.<conversation>.takeover` (`requestedAt`, `waitUntil`, `waiting`). The `session.force` event reports `scheduled`, `waiting`, `done` or `failed`. The chat also gets notices.
- Known limit (bug 627, engine): a category subtask that finishes in the short gap while no main session owns it loses its answer.
- Known limit (bug 629): a reconnected subtask is not in the new session's own task list. If main rotates again before it ends, that rotation doesn't wait for it, reconnect it or name it in the memo.

Context cleanup is left to the native automatic compaction of the engine. One failed or cancelled compaction keeps the session and does not send the existing input again. When two blocking compactions of the same session fail in a row (one count per request ID; a completed compaction resets the count; a cancelled one neither counts nor resets), the gateway opens a fresh session without waiting for the old one. The old session is detached first, so its late output does not reach the conversation, and it gets one abort and one close attempt. Its file stays on disk. The handoff note names that file and carries only the recent exchange; read only the end of the file when more context is needed. Works, decisions and messages not yet sent carry over; refused messages and past answers or approvals are not replayed. With an older runtime that does not report a ready state, it does not assume idle and keeps the existing session.

Both the main and the work `open_session` requests set the existing `promptSurface: "app"` field, so the engine builds each session's prompt for an app screen instead of a terminal. This is not a new setting and doesn't change model presets. It shapes replies for the web and Android chat views, but it doesn't guarantee that every model answer follows a requested format such as valid JSON. Compaction failure recovery, explicit retry, provider isolation and setting precedence stay as described below.

### Summary model and recovery

Development engine `5.1.51-zgw.4` adds `chatgpt-subscription/gpt-6.1-terra`
(**GPT-6.1 Terra**) to the engine catalog and both bundled runtime catalogs.
It keeps the summary behavior below and does not change defaults, profiles or
category assignments. It is installed by a future gateway update, not by a `dev` push.

Development engine `5.1.51-zgw.5` keeps everything in `5.1.51-zgw.4` and fixes the
system memory size estimate (bug 300). The estimate no longer counts the
`<!-- agreement-event: ... -->` receipt lines in `system/agreements.md`, because the
prompt never includes them. The 30000-token warning and the 80% memory-pressure
dream request keep their thresholds. It is installed by a future gateway update.

1.0.0-beta.1 selects OMO `5.1.51`, senpi `2026.10.27-1` and patched
engine `5.1.51-zgw` revision 3 (immutable build `5.1.51-zgw.3`; 0.9.0-beta.3
shipped `5.1.48-zgw.3`), which supports thread schema 10. The candidate preserves
the eleven gateway patch behaviors; its shipped manifest binds the exact files.
The earlier 0.9.0-beta.1 engine `5.1.44-zgw` supports only schema 7 and cannot
start against an existing schema 10 store.
The installer uses the engine name in the manifest, not only the upstream OMO number.
`zigmini setup` and `zigmini update` install and smoke-test that engine before
selecting it. Publishing the release doesn't change an installed gateway or engine:
a Mac keeps its current engine (for example `5.1.35-zgw.8` from 0.8.0-beta.7) until
you update it. Local fake-provider checks do not establish live-provider reliability.
Security checks cover submitted files and the approved retained refs, HEAD and
shared history under bug 205. Legacy PR 1-19-only history (14922 findings) remains
deferred, not cleared. For this release only, the owner's work command replaces the
required GitHub CI with local checks; that replacement is recorded as such and is
not a CI pass.

Before installation, a known newer store format is refused even with force or
schema confirmation. The installer also checks the built candidate before
changing the selected engine. A new bridge's startup refusal is matched to its
slot, engine and start time, rather than replaced with a generic 90-second
timeout. Isolated smoke results and target-store compatibility are reported
separately. Keep the shared agent directory; this hotfix does not require a new
folder or reset. Returning to an engine that supports only schema 7 does not
make a schema 10 store readable. RPC connectivity alone is not storage health.

Earlier, the `0.8.0-beta.7` package manifest selected combined engine `5.1.35-zgw.8` for writing rules, compaction and turn statistics, with OMO `5.1.35`, senpi `2026.10.16` and thread schema 7.

`compaction.model` is optional. An absent value or `"auto"` chooses a suitable model within the current session's provider, not the gateway's saved default provider. An explicit `provider/model` remains fixed, including existing settings. If it names a different provider, the summary request sends the conversation to that provider. Invalid or unavailable explicit models fail rather than silently changing provider or model. Global → trusted project → runtime override precedence is unchanged; `"auto"` can override an earlier fixed choice.

With a Claude subscription, `"auto"` tries the newest Sonnet first (today Sonnet 5.6), then the session's main model (for example Opus 5.6), then the older Sonnets newest first, then another model of the same provider. The summary input must fit the window each model opens without usage credits, so a summary never asks for Sonnet 4.6's credit-gated 1M window. A model whose usage limit or account block is recorded (for up to 30 minutes) is skipped, and a summary request that such a block stops is tried once on the next model. The summary fails only when every candidate is blocked. This order needs engine `5.1.51-zgw.3` or later.

Blocking summaries produce one start notice and one terminal notice/error per request ID through the existing web and Android chat paths. Structured failures distinguish invalid model, missing or expired login, quota, organization denial, unavailable model, refusal, timeout, incomplete or empty output, context budget, stale context and unknown provider failure. Old engine errors use a safe generic failure; the gateway never guesses a category from raw SDK text. `account_blocked` means the provider's local account pool refused to send the request; whether a usage limit or a login problem caused it is not determined. Each failed blocking compaction writes one line `compaction_failed {...}` to `gateway.log` with `failureKind`, `provider`, `model`, `error` (the provider's own error sentence, on one line and cut at 512 characters, with every value the repository security check finds - tokens, keys, credentials, home paths, e-mail addresses, internal addresses, device IDs - replaced by `[redacted]` before the cut), `inputTokens` with `inputTokensSource` (`estimate` or `provider`), `requestSent` (`true`, `false` or `unknown`) and `retryAt` when known. The cause wording stays. A provider/model that is not in the gateway's model list cache is written as `unknown`. The cache fills when a client reads the model list, so a failure right after a gateway restart can log `unknown` for a listed model. The engine's `errorMessage` and conversation text are not read. Speculative preparation does not produce chat noise. Applying a prepared summary while the session is idle keeps its nonblocking origin through the start and end events, so it stores and sends no user-wait notice. Manual and actual blocking summaries keep their start and terminal notices and the per-request duplicate protection.

With engine `5.1.51-zgw.8` (manifest revision 8, improvement 357), an empty, abnormal, timed-out, cut or over-budget summary is replaced by the original deterministic checkpoint, which keeps the protected original requests; `gateway.log` gets one `compaction_fallback {...}` line (same fields as `compaction_failed`, plus `route` and `skippedRequest`), and it does not count toward the two-failure session replacement. A repeat of the same failure cause skips the large summary request. Work sessions now write the same `compaction_failed` and `compaction_fallback` lines with `workId`, and the work observation keeps the cleaned error and model. On the work status board, one failed compaction is a warning in the card's note, because the engine keeps the previous context and the work goes on. A stopped work is broken only after two failed blocking compactions in a row with no report after the latest one, the same limit as main's fresh session. A failure before a prompt that makes the engine reject the command is broken at once, because nothing sends that command again. Any applied compaction ends the count. On a login, quota, permission or refusal failure, keep the same session and working context. Check `compaction.model` (use `"auto"` to remove a fixed choice), re-login to the summary provider, wait for quota recovery, or correct the account's organization/model permissions as indicated. Then explicitly retry or send the next instruction. Do not replay the previous input automatically. An extension that rejects a failed summary is a failure, not a user cancellation. The work watcher reports the same failure and clears it on a new run. No websocket version or database migration is needed. This behavior requires the accompanying compaction engine patch; gateway notices alone cannot make an older engine preserve context.

### Rotating the main session from the CLI

`zigmini rotate-main` sends the same request as "새 세션" (New session) in the web (`conversation.rotate` over the gateway WebSocket).

```bash
zigmini rotate-main [--restart] [--wait <seconds>] [--foreground]
zigmini rotate-main --force [--wait <seconds>] [--foreground]
```

- Permission: running it on the production gateway is an operational action. It needs the operator's permission every time, and the command doesn't replace that permission. An agent, the main session included, must ask first. `--restart` also stops every running engine work, the same as `zigmini stop`.
- Detached run: by default the command starts a runner in its own session and returns at once. It prints the runner pid and the log path. The runner keeps going when the engine or shell that called it ends. `--foreground` runs it in the terminal.
- Waiting: the command reads `/api/health`. It waits while the only blocker of main's rotation is `main_turn`, or while the engine isn't ready or is held for maintenance. The limit is `--wait` (default 900 s, 1 to 86400). If a turn starts and the gateway refuses the rotation, it waits again.
- Other blockers: any other blocker (for example `session_close_unknown`, a dialog or a question) goes to the log and the command ends.
- Check after rotation: on `session.rotated` it checks the session files. The previous file is main's thread before the rotation and exists on disk. The new file differs from it, sits in the same folder and has a `zgw-main-` name.
- `--restart`: it waits for main as above. Then it checks that no main session record is parked for the next engine (`<agent dir>/rpc-host-daemon/*/handover-parked/*.json`). If one exists, it stops before it touches the gateway. Next it runs `zigmini stop` and waits up to 60 s until every gateway, bridge and engine process of this install is gone. It checks the parked records again. If a main record is there now, it stops and doesn't start the gateway, and the operator runs `zigmini start` after checking. Otherwise it runs `zigmini start`, waits for ready health, waits for main and sends the rotation. If stop fails, processes stay or start fails, it starts the gateway again (one retry) and never sends the rotation. It doesn't use `zigmini restart`. Like `zigmini restart`, it needs the permission consent.
- Log: `<home>/logs/rotate-main.log` (default `~/.zigmini/logs/rotate-main.log`). Each step is one line: ISO time, `[runner pid]`, step and result.
- `--force`: it sends the forced request (the same as "Change anyway") once the gateway is ready. It doesn't wait for main's turn; the gateway schedules the change. Then it follows the progress in the log until `ROTATED`, `FAILED` or `TIMEOUT`. On `TIMEOUT` the schedule can still be in the gateway. `--force` with `--restart` is a usage error.
- Results: `ROTATED` (exit 0), `FAILED` (1), `BLOCKED` (3), `TIMEOUT` (4).

### Agent rule files

The bridge manages two types of packaged rules for main and work sessions. Installation rules remain separate (improvements 117 and 181).

| File | Content | When it changes |
| --- | --- | --- |
| `assets/agent/gateway-rules.md` in the package | Base common rules, including the detailed writing principles. The extension reads them at initialization and appends them after the role instructions. They remain part of the system-instruction base on later requests, not just the first request. | zigmini update; new extension instance |
| `assets/agent/gateway-request-rules.md` in the package | Request common rules, managed independently of the base rules. The ASD-STE100 instruction for all answers and explanations, and an instruction to add a supported `zigmini-diagram` diagram whenever a reply explains a flow, a structure, or a cause and its result, and to use a table when a reply compares or summarizes several items by the same criteria, and an instruction to check, when starting work in a project with git, whether other work (branches) is in progress in the same project, and to check and take in any overlap before going on. The extension captures this file at initialization and adds it once at the final provider-request boundary for each main/work response request. | zigmini update; new extension instance |
| `~/.zigmini/rules.md` (relative to `ZIGMINI_HOME`) | Rules only for this installation (form of address, language, accounts, paths and so on). Not in the package or the repository. When the two files conflict, this file wins. | The user edits it |

- `zigmini setup` creates an empty file with only an explanatory comment, and only when `rules.md` does not exist. It does not touch an existing file.
- When it applies: the extension reads the rule files when a session opens. Sessions that open after a new conversation, a session replacement, a bridge restart or an update use the changed content. Open sessions keep their captured content. There is no per-request file reload. To apply a local edit at once, run `zigmini restart bridge` while nothing is running.
- Fixed rule ids: an item of `rules.md` with `<!--replaces:<id>-->` replaces the whole common item with that id; other items are appended as new rules. `zigmini rules` lists the ids, `zigmini rules check` checks the mapping, and `zigmini doctor` warns about ids the common rules no longer have. The log line adds `replaced=<ids>` and `unknown_ids=<ids>` when they occur.
- Text for sub-tasks (improvement 745): sub-tasks don't get the common rules. Only the text between `<!--sub-tasks-->` and `<!--/sub-tasks-->` is added to the end of a sub-task's first prompt. Today that's the heavy-slot part of rule 22. It's added when a main or work session calls `task`, `workflow`, `workpool` or `team_create`, also from an eval cell, and never to later messages. If `rules.md` replaces that item, only the marked text of the replacing item is added. It isn't added for a team made from a saved name, a team member without a prompt, `plan-reviewer`, or a sub-task started by another sub-task.
- `<!-- -->` comments are not appended. A file with only comments, a missing file, a file larger than 32 KB and an unreadable file are skipped.
- Outdated sentences after an update: an update doesn't change `rules.md`, `~/.omo/agent/AGENTS.md` or main's memories. When a feature replaces something they may still ask for, add one entry to `src/update/cleanup-items.ts` in the same change. After main's first answer on the new version, the gateway searches these files for the entry's words. Only when it finds some does main get one hidden message, and main asks on a card before it changes a rule file. The gateway log (`~/.zigmini/logs/gateway.log`) gets one line per entry: `update cleanup: <id> <result>`. The result is `new_install`, `nothing_found`, `finished` or `interrupted`.
- The bridge log (`~/.zigmini/logs/bridge.log`) gets one line per session. Example: `agent rules: package=used(<경로>) install=missing` (`<경로>`: path). The rule content is not written to the log.

The package rule applies ASD-STE100 clear technical-writing principles to all user-facing text: main replies, work reports, precomments and inbox questions (improvement 181). Agents use the user's requested or configured language. They use short active sentences, one fact or action per sentence, explicit actors and objects with the subject never omitted, consistent names and explanations of necessary jargon and abbreviations. They put steps and prerequisites in execution order. Status reports distinguish completed work, unfinished work, blockers and next actions. They distinguish facts from assumptions and name who authorized, checked or changed what. This guidance does not claim formal ASD-STE100 certification or apply the English controlled vocabulary to other languages.

Common rule 2 also sets how agents write inbox question cards. The card is where the user makes the decision, so it gives the context, the reasons and the flow before and after, and the user can decide from the card alone. The card explains, in this order, what the feature does, why it worked before, what changed and why, why it is a problem now, and each choice with its result; before sending, the agent checks that the user can decide from the card alone.

Request rules are temporary instructions, not user messages or session-history entries. They apply to response-production requests, including tool continuations, steering and retries. Streamed output chunks do not trigger another insertion. Compaction and other auxiliary calls receive no request-rule addition. The existing base rules and installation rules keep their current loading and history behavior.

The diagram sentence points to the [chat authoring contract](manual.md#flow-and-structure-diagrams).
It applies only when a diagram helps explain a flow or structure. It does not require
a diagram in every answer. Complete supported blocks travel as ordinary message text;
web and Android render them locally without a remote service or an engine revision change.

The pinned engine forwards the response/auxiliary stream kind to the existing `before_provider_request` hook. GPT/OpenAI adapters receive the request rule in their instruction slot; Claude subscription receives it in the final SDK `systemPrompt` options, including full, preset and override modes. Claude uses `snapshot: false` for this request prompt so the SDK does not record the decoration as a prompt snapshot. The prefix and captured rule remain stable during a session; a retained SDK session reuses those options. This is guidance, not code-enforced compliance.

The rule becomes available to all installations only after a release containing it is installed and new sessions load it. A source change or dev merge does not update an installed gateway. Keep existing local writing guidance until that release is installed. Then the operator can remove only the redundant ASD-STE100 guidance from `rules.md`, while keeping the response-language preference and other installation rules. No automatic rewrite of local rules is required.

### Agent folders

Agents live in `~/.zigmini/agents/`. The gateway owns this folder; edit agents on the web, not by hand.

- `<id>/agent.md`: the definition. YAML front matter holds the settings, the body holds the role instruction. Unknown keys are kept and ignored. The file is at most 32,768 bytes.
- `<id>/history/`: the last 20 previous versions of `agent.md`.
- `<id>/knowledge/`: `MEMORY.md`, `source/` (uploaded files) and `notes/`. The agent's file tools can't leave this folder, and symlinks that point outside are refused.
- `defaults.md` and `.history/`: the shared defaults and their previous versions.
- `.trash/<id>-<time>/`: deleted agents. Restoring moves the folder back and shows the conversation again.
- `.file-trash/<id>/`: knowledge files deleted in the editor (**Deleted files ({count})**). **Restore** moves a file back.
- `.drafts/` and `.drafts-trash/`: drafts of agents being created, and archived drafts.

Cleanup (정리) in 설정 lists trash folders older than 30 days as `agent-trash` candidates, deleted knowledge files older than 30 days as `agent-file-trash` candidates and drafts unchanged for more than 30 days as `agent-drafts` candidates. Nothing is removed until you select and clean them. Deleted agents' conversations stay hidden in the DB.

### Agent tool permissions

Registered agents use tools only with a permission you gave in the inbox (improvement 294). Main, work sessions and ordinary CLI sessions keep their existing permission behavior. The user-facing flow is in the [user manual](manual.md#tool-permissions).

- **Which tools.** An agent can ask for seven tools (`AGENT_TOOLS` in `src/agent/tool-catalog.ts`): `zgw_aside`, `web_search`, `webfetch`, `read`, `write`, `edit` and `zgw_agent_history_search`. The owner can add those seven plus `thread_close` and `thread_archive` from the editor (`OWNER_GRANT_TOOLS`, `POST /api/agents/:id/tool-permissions/grant`); any other tool name gets `tool_not_found`. `thread_close` and `thread_archive` work only on a thread the agent created; its own session gets `agent_thread_self_refused`. The engine 5.1.188 has no `thread_bind`, `thread_unbind`, `thread_rebind` or `thread_bindings`; their catalog rows are never grantable. `computer`, `omo_browser_bridge` and `omo_desktop_toolkit` have no enforcing adapter and are in neither list.
- **Web targets.** A `webfetch` or `web_search` grant that names no site covers every public target. Local names, the gateway's own origins and loopback, private, shared, link-local and reserved addresses (also in IPv4-mapped or embedded forms) are refused as `protected_origin` whatever the grant says.
- **Where permissions live.** Grants are rows in the gateway's own database, tied to the agent ID, its current lifetime, the tool identity and the target. A grant covers every operation of its tool; at start the gateway widens any older per-operation grant of a catalogued tool to the whole tool, so nothing already given is lost. They aren't in `agent.md` or `defaults.md`, so editing those files can't create one. The engine's own "Allow always" file isn't read or written for registered agents.
- **How long they last.** A grant stays until you narrow or revoke it, the agent is deleted, or the tool's registration changes (it then waits as **Target needs confirmation**). A restart, a reconnect or a rename keeps it. Restoring a deleted agent or duplicating one starts with no grants.
- **Saved and applied.** Each change saves a new policy revision. The gateway pushes it to the agent's open sessions in two steps: the engine installs it, the gateway records that install ACK, and then the gateway activates the exact revision and content. Only the activate ACK counts as applied. `GET /api/agents/:id/tool-permissions` reports this as `application` (`applied`, `pending`, `no_session` or `unknown`), and the editor shows a grant as **Allowed** only when it is `applied`. The old one-step route `/internal/agent-tools/policy-ack` is gone. A ledger row an earlier gateway wrote is read as `unknown`, never as applied.
- **Runtime view.** `GET /api/agents/:id/runtime` reports the saved definition, the definition the open session applied and its applied skills, without opening a session. `skills.menu` lists the skills the agent's `/` menu shows: the skills of the applied report that are `ready` or `missing_resource`. A skill whose texts import an SDK root that agents are never given (only the DAG SDK is given) reports `missing_sdk`: it is left out of the menu, the prompt and the shell's skill packages, and the session sends the warning `skill_missing_sdk:<name>`. The editor's can/cannot box reads this field.
- **Editing and revoking.** Use **Tool permissions** in the agent editor: the switch or **Revoke access** revokes one grant, **Edit scope** narrows at once or asks again in the inbox to widen, and **Revoke all tool access** revokes everything, closes the pending cards and refuses every new agent request (`agent_access_blocked`) until the owner adds a tool from the editor search again. Revocation reaches open sessions without a new session. A running operation gets a stop request; the screen doesn't claim it stopped until the engine confirms.
- **No second confirmation inside a tool.** A tool grant is the approval for every operation of that tool, including Aside clicks and typing. There is no separate one-time action card any more; at start the gateway closes any such card still open as superseded (reason `tool_action_superseded`), and the agent's next call runs under its grant.
- **Existing agents.** Agents created before this release keep their old scope and get one inbox card each to confirm it. Confirming records grants; declining switches the agent to no access. The switch happens at the next idle point, never in the middle of a turn, and nothing changes without an answer. Until the card is answered, **Revoke all tool access** revokes the agent's newer grants and refuses its new requests, but the agent keeps its old tools by name (`LEGACY_SESSION_TOOLS`: `read`, `write`, `edit`, `zgw_agent_history_search`, and `web_search`/`webfetch` when its web setting is on); it gets no card for any other tool.
- **Aside.** Agents reach Aside only through the gateway's `zgw_aside` tool, which runs the official CLI (`~/.local/bin/aside repl`; on Windows `%LOCALAPPDATA%\Aside\CLI\current\aside.exe repl`) with fixed arguments. With the grant, the agent lists the open tabs itself (`list_tabs`) and picks one; protected tabs (gateway origins, loopback, `.local`/`.internal` hosts, sign-in and password pages, non-web pages) are never listed. Agents can't run raw `aside repl` code, `aside exec` or a shell to reach the browser. A missing CLI returns `aside_cli_unavailable`; the gateway doesn't install Aside.
- **Code and commands.** Code runs in the engine's QuickJS isolate, and shell commands run under a deny-by-default macOS sandbox profile with no network, no browser profiles, no gateway token and only the agent's work folder as home. Files are copied in and out through the same permission checks.
- **Second check before each call (improvement 474).** The engine checks each call against the permissions the gateway sends when the session opens. If that send failed, a managed agent's session would have no check at all, so a guard extension refuses every tool call of such a session right before it runs (reason `agent_authority_missing`, or `agent_authority_guard_failed` when the check itself fails). The bridge log (`~/.zigmini/logs/bridge.log`) gets one line per refused call: `agent authority guard: refused agent=<id> conv=<id> tool=<name> call=<id> reason=<reason>`; when the check itself fails, `detail="<error>"` follows. The gateway log (`~/.zigmini/logs/gateway.log`) then has the reason the send failed (`agent tool bind failed` or `agent tool policy push failed`). Calls the permissions allow, and main and work sessions, are not affected.
- **Where answers are accepted.** Tool requests, edits and revocations are accepted only from the web screen opened directly at the gateway address and from a registered Android device. Other clients get `tool_grant_response_required` or 403, and an older app shows "Review this access request on the web".
- **Models that run their own tools.** A registered agent can't use the Cursor CLI lane (`cursor-cli-oauth`) or the Cursor API lane (API `cursor-agent`, also under another provider id). Saving such a model, choosing it and starting a session with it are refused with `agent_model_lane_unsupported`; a model saved earlier is kept in `agent.md` but not used. The `devin-agent` lane isn't blocked: its tool calls come back to the gateway's checks. Main and work sessions are unchanged.
- **Background memory.** Until a separate-process memory worker exists, the engine's automatic background memory is off for registered-agent sessions: no fact extraction session, no reflection run and no dream run. This holds for every registered agent, with or without a tool policy. Sessions that are not registered agents (main, work and ordinary CLI sessions) keep them, and the kibitzer is unchanged. Agents keep `MEMORY.md` and the memory tool. `/reflect` and `/dream` in an agent session run nothing and answer with a short error.
- **Stop.** Stop in an agent conversation records an owner stop. The engine ends the running turn and everything the session owns, and cancels inputs queued before the Stop. The collaboration requests the agent was running, or that waited on its own cards, end with one final reply to each requester. While the stop stands, new peer requests and artifact reads for the agent wait as queued. The owner's next message lifts it (`resume_session` with mode `release`) before that message runs.
- **Engine requirement.** This needs the OMO 5.1.188 engine with zigmini's changes that the release installs. `src/engine/compat.json` requires the `agent_tool_authority` capability, and `zigmini setup` and `zigmini update` prove it on the candidate engine before switching `~/.zigmini/omo/current`. An engine without it fails with `engine_capability_missing` before activation, and the update keeps the previous engine.

### Update procedure

| Target | Files | How to apply | Effect on sessions |
| --- | --- | --- | --- |
| The whole npm installation (gateway, bridge, engine) | Global package `zigmini`, `~/.zigmini` | `zigmini update` or "업데이트" (Update) in the web settings | If the target version has `generationHandoff` in `package.json` `zigmini.updateStrategies`, it is a zero-downtime switch (improvement 77). It starts a new runtime generation in a free slot (a or b), restarts only the gateway, moves and checks the main conversation first, and then drains the previous generation. Running work moves at a step boundary and goes on in the new generation (bug 704; the previous generation lasts 15 minutes at most). Otherwise it restarts the bridge and the gateway together. |
| (Refusal) | — | An update request while an inbox question waits for the user (main and works) | Refused with `pending_questions` until the questions are answered or deleted. `--force` does not override it. |
| (Refusal) | — | An update request while the helper of the previous update still runs, or while the gateway cannot tell whether it runs (bug 835) | Refused with `in_progress`. The gateway asks the launchd job on a Mac and the supervisor on Windows. It refuses before it makes the DB copy and the update record, and it leaves the running helper alone. `--force` does not override it. |
| Restart only the bridge | None | `zigmini restart bridge` | The bridge and the engine start again. Turns in progress are cut. |

The state of the zero-downtime switch is in `~/.zigmini/run/runtime-slots.json` (for each slot: `starting`, `active` or `draining`, the ports, the copy of the runtime `~/.zigmini/generations/<버전>-<해시>` (version-hash), the engine folder) and in `runtime` of `/api/health`. The bridge of slot b uses the launchd label `com.zigmini.bridge-b` and the log `logs/bridge-b.log`. Only the update helper writes this file. Do not edit it by hand. Shell commands that a work leaves running in the background belong to a command keeper (`host/omo-bridge/command-keeper.ts`, sockets in `~/.zigmini/run/keepers/`), not to the engine, so they go on when the engine changes. A keeper ends by itself when it has no command and no engine left, and `zigmini stop` and the uninstall end it together with its commands. On Windows, `zigmini stop` first asks the keeper to end. It ends the keeper by force only when there is no answer, or when an older keeper doesn't know the request (bug 834). When a command is stopped on Windows, every program it started ends too, also one that left the console. What a command that ended by itself left running goes on (bug 833). Plan: section 0 of `.omo/plans/gateway-zero-downtime-upgrade.md`.

#### Rules for changing main (PR and CI)

Code goes up in three stages. `main` changes only by merging a dev→main PR on GitHub.

1. Unit branch → `dev`: do not wait for CI. A PR for the unit branch is not necessary.
   1. Merge the unit branches of the batch and the latest `dev` into one tree. A batch is the works that go into one full test run together. It is usually 2 or 3 works, and an urgent work goes in alone (operator decision, 2026-12-23).
   2. Run `bun run test:all`, the full test, in the resulting tree. Every work must pass the full test before it merges into `dev`. The full test runs once for each batch. If you changed Android, also run `./android/build.sh test`. This command runs the same Gradle tasks as the CI `android` job (`:core:test :app:testDebugUnitTest :app:assembleDebug`). There must be 0 failures.
      `test:all` runs the files listed in `test/timing-sensitive.json` apart from the rest (bug 270, `scripts/test-split.ts`). These tests have fixed time limits that fail when other work loads the Mac. First one `bun test` run covers every other file, then each listed file runs alone, one after another. Every file runs once; there is no retry, so a listed file that also fails alone fails `test:all`. When you find another test that fails on its time limit under load, add its file with the bug number and the reason. Do not raise a designed time limit or remove the test to make it pass. A heavy check test that only hits the bun default limit (5 s) gets the same explicit limit as the similar tests in its file (operator decision, 2026-11-04).
      `test:all` leaves out the contract tests listed in `test/parked.json` (operator decision, 2026-12-23). They test registered agents, a feature that is locked for users (improvement 592), and took more than 20 of the 83 minutes of a full run. Every run prints how many files it left out, on a `TEST_SPLIT parked` line. `bun run test:parked` runs exactly those files. Run it before the dev merge of a branch that changes the code of registered agents or an engine patch, or that opens the feature. A listed file that doesn't exist, or that is in `test/timing-sensitive.json` too, fails the run.
      `test:all` must leave the checkout as it found it (bug 405, `scripts/tree-check.ts`). It records `git status` and the content of every listed file before and after its steps. When a test changed a tracked file, made a new untracked file, or rewrote a file that was already changed, `test:all` fails and prints each path on a `TREE_CHECK changed` line. Ignored files don't count. Fix the test so it writes to its own temp folder. A test that keeps QA evidence writes it only when you name a folder with `ZGW_TEST_EVIDENCE_DIR`. Don't add the path to `.gitignore` to hide it.
      `test:all` includes the private data check (bug 163, `test/unit/private-strings.test.ts`). It fails when any file git tracks (`.omo/evidence` included), or any commit, tag, file or ref name reachable from the in-scope roots (HEAD, `dev`, `origin/dev` and tags), holds a home folder path (`/Users/<name>/…`, `/home/<name>/…`), the user name of this Mac or a value of the private string list. Write the home folder as `~` in committed files, evidence and logs (for example `~/.zigmini`). To check another git folder (for example a mirror before a push), run `ZGW_PRIVATE_SCAN_GIT_DIR=<folder> bun test test/unit/private-strings.test.ts`.
      The Git object check reads only the work branch and `dev`: its roots are the current HEAD, the local `dev`, `origin/dev` (each when it exists) and every tag. Other local branches, other remote-tracking branches, PR refs and all other refs belong to other work and are not read, so a finding there doesn't block this merge. An object shared with such a ref is still checked when an in-scope root reaches it. Detectors, hashes, the private list and allow entries don't change. The earlier historical failure record (14922 findings) stays as evidence; refs are not deleted or rewritten, and the GitHub support request is ON HOLD. In a minimal environment (`env -i`), keep the real `USER`/`LOGNAME` and the real private-list path, so the check keeps the operator-specific inputs and does not derive a placeholder user name. Before a dev merge, check every proposed file, evidence included. Details: [security check](security-check.md#git-객체-검사-범위). This check is separate from the runtime exact-value allow list (improvement 204), which the repository gate never reads.
      The check reads one security baseline (improvement 232). The gateway owns it and exports it to `~/.zigmini/secrets/security-baseline.json` (mode 600). Read order: `ZGW_SECURITY_BASELINE_FILE`, the exported file, `ZIGMINI_PRIVATE_STRINGS`, `~/.zigmini-release/private-strings`. With no source and no CI declaration (`ZGW_SECURITY_BASELINE=hash-only`), the check fails. A gate run must use the real source through this default lookup, not a synthetic file. The same check runs on any repository with `zigmini scan <repo>` (exit 0 clean, 1 findings, 2 input or run error, 3 baseline unusable). `zigmini scan` keeps a record of the Git objects it found clean in `~/.zigmini/cache/security-scan/clean-objects` and doesn't read them again while the scanner code, the baseline (terms, revision, allow list) and the hashes stay the same (improvement 472); its stderr line `SCAN_CACHE {...}` shows what it skipped and read. Objects with findings are never recorded, and deleting the record only makes the next scan read everything. The `test:all` check doesn't use the record. Details: [security check](security-check.md#보안-기준과-zigmini-scan).
      Moving the release list into the baseline: with the gateway running, run `zigmini security import-baseline --dry-run`, read the counts, then run it again without `--dry-run`. It writes only through the gateway HTTP API and never opens the DB. Until you import or add terms in the web settings, an updated gateway exports an empty baseline and `zigmini scan` exits 3 (`baseline_empty`). Keep the old list file; deleting it is a separate decision.
      If the change has mutation guard tests, also run `bun run test:mutation` with a new random seed in the same tree. There must be 0 surviving mutants, and the result files stay in `.omo/evidence/mutation/` (`ZGW_MUTATION_SEED` reproduces the same run).
      What `bun run test:mutation` runs (work 85c771dd, bug 599):
      - With no argument, it compares the tree with a base commit (default: the merge base of HEAD and `origin/dev`; `--base <commit>` sets another one). The changed files are the tracked files that differ from the base, uncommitted changes included, plus untracked files. It runs every mutation file that watches a changed line, and every one whose own file or directly imported test module changed (operator decision, 2026-12-23). When it can't read which lines a mutation file watches, any change in the target file counts. `test/fixtures/` is shared by most mutation files, so a change there counts only for the files that mutate it. It prints each selected file with its reasons (`MUTATION_SELECTED <file> <- lines src/x.ts:10-20`), each file it left out although its target changed (`MUTATION_NOT_SELECTED <file> <- no change in src/x.ts:40-55`) and the number of the others, and writes the selection to `.omo/evidence/mutation/<time>-mutation-select.json`, later with the outcome of each file. With nothing selected it ends with exit 0.
      - It reads the targets from the source, without running test code (`scripts/mutation-select.ts`): the `file` of region objects (`{ file, anchor }`, also in a guards module, a `.map` over names or a function that makes them), or else the repository files the test names. A file whose targets it cannot read is always selected and listed in `MUTATION_TARGETS_UNKNOWN`; files read only from named files are listed in `MUTATION_TARGETS_BY_PATH`.
      - Before it runs anything, it checks without mutants that the anchor line of every region of every mutation file is still in its file. A missing anchor or file is printed as `MUTATION_ANCHOR_MISSING` and stops the run with exit 1. A file this check cannot read is run by itself: it finds its targets with its own code and stops before any mutant (`MUTATION_ANCHORS_ASKED` gives the number of candidates per file). A file that finds no target or gives no answer is printed as `MUTATION_ANCHORS_UNREAD` with the reason and stops the run with exit 1 (bug 752). `--list` stops after the selection and the anchor check.
      - `--all` runs every file, as no argument did before. Names run only the files whose names contain them, as before.
      Time limits and verdicts of `bun run test:mutation` (bug 121):
      - The command is `scripts/mutation-run.ts`. Once it knows which files to run, it takes a `mutation` heavy slot (improvement 514): it runs itself once more through `host/heavy-slot.ts`, like `bun run heavy mutation -- …`. `--list`, a name that matches no file and an empty selection take no slot. Inside a `mutation` slot it runs at once. Inside a slot of another kind it stops with exit 2 (bug 608); run it without the outer slot. The slot run has the mutation time limit and leaves an end record, and the slot is freed on success, failure, timeout and interruption (SIGINT, SIGTERM, SIGHUP). The selection record is written once, with the outcome of each file.
      - A mutation run holds one `mutation` slot, not a lock of its own in `/tmp`. At most half of the heavy slots run mutation at once, so tests and builds still run beside it.
      - It starts a separate `bun test` process for each test file in `test/mutation`. The limit for one file is 300 seconds (`ZGW_MUTATION_FILE_S`), and the total limit is 3600 seconds (`ZGW_MUTATION_TOTAL_S`). A file that hits the limit is ended with SIGKILL on its whole process group, and the script prints `MUTATION_FILE_TIMEOUT file=<파일> limit=<초>s seed=<시드>` (file, seconds, seed). When the total limit passes, it prints the remaining files as `MUTATION_TOTAL_TIMEOUT` and ends the run as failed.
      - The guard tests of one mutant run in a child process (`test/fixtures/mutation-child.ts`). The limit for one mutant is 10 seconds by default; a suite changes it with `timeoutMs`, and `ZGW_MUTATION_MUTANT_MS` overrides it. If there is no verdict within the limit, the child process group is ended with SIGKILL, and the mutant counts as killed. The evidence JSON records it separately with `verdict: "timeout"` and `killedBy: "timeout: ..."`.
      - Every child (a test file, a mutant's guard child) runs under a small perl supervisor (bug 133). When the child ends, the supervisor ends the child's process group. When the parent dies (the supervisor's stdin pipe closes) or the supervisor gets SIGINT, SIGTERM or SIGHUP, it stops and ends the child's whole tree. Then it removes the child's temporary folders. A child's `TMPDIR` points to such a folder (`zgw-mutant-run-*` for a test file, `zgw-mutant-tmp-*` for a guard child), so a killed run leaves no process and no temporary folder.
      - Removal is limited (bug 137): the supervisor (`test/fixtures/mutation-supervisor.pl`) and `removeTemp` (`test/fixtures/mutation-safe.ts`) remove a path only when its real path is a folder named `zgw-mutant-*` under `/tmp` or `/var/folders`, and refuse any other path. After each mutant and each test file, `reapTree` in the same file also ends every process whose command line names that temporary folder (an orphan whose parent was killed). These two files are never mutated. The runner's own mutation suite (`test/mutation/mutation-runner.test.ts`) runs with a temporary HOME, BUN_INSTALL and PATH and starts bun only through a link in that temporary folder (`ZGW_MUTATION_BUN`).
      - The control run without a mutation sets the limit of that suite's mutants (improvement 514): ten times the control's time, at least the suite's limit and at most four times it. So load from other work on the Mac stretches the limit with the control. A control over 1/10 of four times the limit, or a failing control, fails the suite (`mutation_control_slow`, `mutation_control_killed`). This condition keeps a slow machine or slow guard tests from counting a timeout as killed by mistake. `ZGW_MUTATION_MUTANT_MS` is a fixed limit: the control must pass within 1/10 of it, and nothing adapts. A suite's own time budget (`overBudget`) stretches by the same factor.
      - One mutant also has a memory limit (bug 990): four times what the control used, at least 2 GiB and at most half of the computer's memory. The tool reads the child and everything below it every 0.2 seconds. A mutant over the limit is stopped at once and does **not** count as killed: its verdict is `memory`, `killedBy` stays empty, the suite fails, and the output has a line `MUTATION_MEMORY <file>:<line> ...`. To fix such a suite, put a bound on the repeats or on the length of the list in its guard tests, so that a guard test kills the mutant. Do not raise the limit, exclude the mutant or shrink the sample. A control over the limit fails the suite (`mutation_control_memory`). `ZGW_MUTATION_MUTANT_MB` is a fixed limit in MiB. If something else ends a child with SIGKILL, the suite fails with `mutation_undecided`. The memory is read on macOS only. Suites that start their mutants without `runMutant` or `runGuardsInChild` and the app's mutation tests, which run in a container with its own memory limit, do not have this limit.
      - A new suite exports `load(src, root)` and the guard test array from its guard module, and calls `runMutant(mutant, { module: <감시 모듈 경로> })` (guard module path). A suite that makes its own temporary tree uses `runGuardsInChild(SPEC, dir)`.
   3. Merge the unit branch into `dev` with `--no-ff`.
   4. Push `dev` to origin.
2. CI on a `dev` push: CI does not run on a `dev` push (user decision of 2026-10-13, "dev push CI 끄기" (turn off CI on dev push): so that usage above the GitHub Actions free 2,000 minutes per month is not billed). So the local checks of stage 1 are the only check of `dev`. CI runs only on the dev→main PR of stage 3 and on manual runs (`workflow_dispatch`). The PR CI result isn't a deployment condition (see stage 3). Manual runs also use free minutes, so use them only when really necessary.
3. `dev` → `main`: GitHub CI is not part of the deployment procedure (operator decision, 2026-11-20).
   1. Create a PR with `gh pr create --base main --head dev`. The PR contains all undeployed changes of `dev`. Write that list in the PR description. Only when `dev` has work that you will not ship this time, use a release branch → `main` PR from step 3 of "Version numbers for production deployments".
   2. Don't wait for or check the PR CI result. If CI fails, don't ask for a local replacement permission, and don't write a local-ci evidence file. The local full tests of stage 1 and the pre-publish install and update checks cover the deployment. Keep the CI files (`.github/workflows/ci.yml` and others) as they are.
   3. When there is permission for the production deployment, merge on GitHub with a merge commit (`gh pr merge <번호> --merge`, `<번호>`: number). Do not use squash or rebase.
   4. In the main checkout (the gateway repository checkout on the `main` branch), run `git pull --ff-only origin main`.

Do not merge `dev` into `main` locally or push `main`. The hotfix path is on hold (the user is reviewing the method). Until it is decided, do not push to `main` directly.

These rules are enforced by working rules and a local hook, not by GitHub settings. The repository is on the private free plan, so GitHub branch protection and rulesets are not available (the API returns 403 `Upgrade to GitHub Pro or make this repository public`).

- Local hook: `.githooks/pre-push` refuses a push to `main` on origin, and force pushes (updates that are not fast-forward) and deletions of `main` and `dev`. It allows tags, fast-forwards of `dev` and pushes of other branches.
- Installation: run `git config core.hooksPath .githooks` once per checkout. It applies to all worktrees of the same checkout. It is installed in the main checkout.
- Limits: it cannot stop direct changes on the GitHub web, other devices or clones without the hook, or `git push --no-verify`.

#### Production update

1. Merge the dev→main PR with the "Rules for changing main" above (user permission). Update the main checkout with `git pull --ff-only origin main`.
2. Publish to npm with step 6 of "Version numbers for production deployments" below (user permission).
3. Update the installed gateway (user permission). Push "업데이트" (Update) in the web settings or run `zigmini update`.
4. Check that `curl -s http://127.0.0.1:8700/api/health` shows `"omo":"ready"` and the new version.

Do not wait even if a session is working. The gateway connects again to the same engine session when it starts again. A maintenance lock, a check of a stopped window and a before/after comparison are not necessary.

If the update fails, the previous version comes back. When nothing running was restarted yet (the install, the consent, the engine install or the check of the new generation failed), the update only reinstalls the previous package; the running gateway and bridge stay as they are. A later failure also stops the services, restores the pre-update DB backup and starts them again. When the new gateway had already served conversations (for example when the check of main failed), the backup isn't put back and every record of that time stays. If the new version only added to the tables, the DB is used as it is. If it changed them, every row goes into the old tables (`src/update/keep-records.ts`). An update that was cut off (for example by a power loss) runs again at the next login of the Mac. If such a second run fails, or a run that starts 20 minutes or more after its request, the DB stays as it is, because the old backup would remove newer conversations. An update that has its result, updated or rolled back, never runs again on its own. The previous package comes back from the registry when it was installed from there, else from the package saved before the update. In every step that loads a package, Bun gives up a connection that brings nothing for 30 seconds, and it tries six times in all (bug 1038, `src/engine/idle-line.ts`). There's no limit for the whole download. Before it installs and after a rollback, the update checks Bun's global install list (`package.json` and `bun.lock` of the global folder) and repairs a tangled list by installing the same version again from the same registry. `zigmini doctor` shows the check as its install list line (`install.list` in `--json`), and `zigmini doctor --fix` runs the same repair. Offline, or for a development build installed from a `.tgz` file, the list is only checked: connect the Mac and run `zigmini doctor --fix`, or install the `.tgz` file again with `bun add -g <file>`. Version 2.1.0-beta and older do not have this repair: if the same update fails again with "The installed version is X (expected Y)", run `bun add -g zigmini@<current version>` first.

If the gateway starts again while the update moves main to the new engine, the update waits until the gateway is connected to both engines again, and then goes on with main (bug 1017). It waits 120 seconds at most. If the gateway isn't back by then, the previous version comes back and the result says why. When main itself doesn't work on the new version, the update goes back at once.

On Windows, the update also replaces the supervisor, the program that starts and watches the gateway and the bridge. This is its last step, when the new version already answers. Before it installs anything, the update helper loads every file of its later steps, so it never mixes the files of two versions (bug 970). If a file can't be loaded, the update stops there and changes nothing. If only the supervisor stays on the old version, the update still counts as successful. `result.supervisorError` in `~/.zigmini/update/state.json` then says why, and `zigmini doctor` shows both versions and what to do.

#### Version numbers for production deployments

Each production deployment (npm publication and update after the `main` merge, or a phone APK installation) gets a new number.

1. Pick `x.y.z` with semantic versioning and add a plain `-beta` with no number (for example `1.2.0-beta`, `1.1.1-beta`). Don't add or raise a number after beta (`-beta.N`) (operator decision, 2026-11-20).
   - If the CHANGELOG items of the shipped bundle have at least one new feature, raise MINOR (`x.Y.0-beta`).
   - If they have only bug fixes, raise PATCH (`x.y.Z-beta`).
   - A change that breaks the public contract is MAJOR. The operator decides MAJOR and records the impact and the migration steps.
   - The operator also decides when to move to a final version (no `-beta`).
   - If the current version is `x.y.z-beta.N`, don't use the same `x.y.z-beta`. In SemVer order `1.1.0-beta` is lower than `1.1.0-beta.6`, so it can't be an update. After `1.1.0-beta.6` comes `1.2.0-beta` or `1.1.1-beta`.
   - Android `versionName` uses the same number, and `versionCode` goes up by 1.
   - The deployment work picks MINOR or PATCH with these rules and writes the reason (a new feature item, or bug fixes only) in its report and in the PR description.
   - The number must not be in `git tag -l`, `git ls-remote --tags origin` or `gh release list`.
2. Create a release unit branch from `dev` and make the version commit. Change `version` in `package.json`, and `versionName` (the same number) and `versionCode` (+1) in `android/app/build.gradle.kts`. Move the deployed items of `## Unreleased` in `CHANGELOG.md` to a `## <버전> - <날짜>` section (version - date) and write the user-visible changes, compatibility, verification results and known problems. A dev→main PR contains all of `dev`, so in that case move all `## Unreleased` items.
3. Merge the release unit branch into `dev` with stage 1 of "Rules for changing main", push, then open the `dev` → `main` PR. If `dev` has work that you will not ship this time, open a release branch → `main` PR made from the commit to deploy, and write the reason in the PR description. Also merge the release commit into `dev`, and keep the undeployed items of `dev` in `## Unreleased`.
4. When there is permission for the production deployment, merge the PR on GitHub with a merge commit. Don't wait for or check the GitHub Actions CI result of the PR (stage 3 of "Rules for changing main"). Do not merge into `main` locally or push to it directly.
5. Put a `v<버전>` tag (v-version) on the merge commit of `main` and push it (`git push origin v<버전>`, no force push).
6. Build and publish the npm package. The user does this step on the release Mac.
   1. In a clean checkout of the tag commit, set the release signing variables (the 4 `ZIGMINI_ANDROID_*` variables) and run `bun scripts/release-pack.ts`. This script checks the working tree, the `v<버전>` tag, the permission notice, that every address of the engine's pin gives the engine (it stops with `engine_address_missing` when the pin has none, and with `engine_address_failed` when one doesn't work; see "Publishing an engine" below) and the Android `versionName`, scans for secret values, builds `assets/android/zigmini.apk` and `zigmini.apk.json` with `./android/build.sh release`, and builds `dist/release/zigmini-<버전>.tgz` with `npm pack`. It checks the tarball again (0 secret values, the file list, 60 MB or less, the APK sha256) and writes the result to `.omo/evidence/release/<버전>/pack.json`. If any check fails, it deletes the tarball and ends with exit code 1. It does not publish.
   2. Check the npm login with `npm whoami`. If you are not logged in, run `npm login`.
   3. Create the GitHub Pre-release `v<버전>` (not a draft) and attach `assets/android/zigmini.apk` under the name `zigmini.apk`. Do this before the npm publication. With Home Wi-Fi only, phones download the app from this release, and the gateway offers it only when it is the same file as the APK in its package.
   4. Run the command that the script printed: `bun scripts/release-publish.ts --publish --otp <코드>` (`<코드>`: code). Do not run `npm publish dist/release/zigmini-<버전>.tgz`: npm then writes the local tarball path (home folder and Mac user name) into the public registry metadata `_resolved` (bug 222).
      - The script checks that the tarball is the one in `pack.json` (sha256), extracts it to a temporary folder and publishes that folder. A folder publish sends the same bytes and no location fields.
      - Before the real publish, it publishes once to a local capture registry on `127.0.0.1` and checks the document that npm sends: no `_resolved`, `_from`, `_where` or `_location`, 0 home paths, Mac user names or private strings in any field, the `latest` tag, and the uploaded bytes equal to the checked tarball. If a check fails, it stops before the real publish with exit code 1.
      - Then it runs the install and update check on the same tarball (improvement 393, `scripts/fresh-install-check.ts --release-gate`). There is no option to skip it. It takes about 30 to 60 minutes, so an OTP code given with `--otp` may expire; run the command without `--otp` when the account does not ask for one. Both parts use a temporary home under `~/.zigmini/qa/zigmini-qa-32-<id>` (never `/tmp` or the OS temp folder; the cleanup moves it to the Trash), a temporary Bun, ports 18640-18645 and launchd labels `com.zigmini.qa-32.<id>.*`. They never touch the production files in `~/.zigmini` (only `~/.zigmini/qa`), port 8700 or the production launchd jobs, and they clean up their processes, labels and folders on success, failure and stop.
        - The temporary Bun only checks the install steps of the setup guide (`docs/setup.md`). The test services that launchd starts (gateway, bridge, updater, and their engines) use the service Bun: the same Bun file that the production updater runs. The check reads it from `~/Library/LaunchAgents/com.zigmini.updater.plist` (`ProgramArguments`, read only) and uses its real path, for example `/opt/homebrew/Cellar/bun/1.4.2/bin/bun`. Without that plist, the check stops (bug 396).
        - Why: macOS remembers the network volume (`/home`) permission for each program path. The temporary Bun had a new path in every run, so macOS asked again in every run, and a question with no answer stopped the check. The production Bun already has this permission, so the check shows no question.
        - Remaining risk: when the production Bun path changes (for example a Homebrew Bun upgrade), macOS asks once for the new path, for the production updater and for this check. Allow it once.
        - New install: it installs the tarball with `bun add -g`, runs `zigmini setup --non-interactive`, and waits until `/api/health` shows `omo: ready` and the gateway and `zigmini --version` show the new version.
        - Update: it installs the previous good version from npm the same way, then runs `zigmini update <버전>` with the tarball as the update source (the generation handoff). It passes only when the update ends with `ok=true`, `rolledBack=false`, the new version and `omo: ready`.
        - The previous good version is the newest published version, counting down from the npm `latest` tag, that is lower than the new version and is not in `scripts/release-broken-versions.json`. When a published version turns out to be broken, add it to that file with its bug number.
        - If a part fails, the script does not publish and ends with exit code 1. The results are in `.omo/evidence/release-gate/<버전>/` (one summary and one file per part, with the update and error log lines of a failed part), and `publish.json` lists them under `installGate`.
        - To run only this check on a tarball, run `bun scripts/fresh-install-check.ts --release-gate --candidate <tgz>`.
      - After the publish, it reads `zigmini@<버전>` from the registry every 15 seconds for up to about 20 minutes, and checks the same fields and the `dist.shasum`. It writes the results to `.omo/evidence/release/<버전>/publish.json`.
      - npm accepting the publish and the registry showing the version are two steps (bug 444). The registry showed 1.2.1-beta about 13.5 minutes after the publish. If the registry still doesn't show the version after the wait, the script ends with exit code 3 (`registry_pending`). The publish is done, but the after-publish check isn't. Do not publish again.
        - A few minutes later, run `bun scripts/release-publish.ts --verify-published`. It runs only the after-publish check: no npm call and no install check. It writes `verify.json` next to `publish.json` and keeps `publish.json` as it is.
        - It ends with exit code 0 (check passed), 1 (a check failed) or 3 (still not shown; run it again later).
        - Exit code 1 after "발행은 끝났습니다" (the publish is done) also means that the publish is done. Do not publish again there either.
      - To run only the checks (no publish), run `bun scripts/release-publish.ts` without arguments.
   5. Check that `npm view zigmini@<버전> version` prints the new version.
   6. Upload the start file for Windows to the GitHub release `setup`. The download link of the guide points to it, because a browser shows the file's address in the repository as text. Do this after step 5, and only once npm gives out the package file: `curl -sI https://registry.npmjs.org/zigmini/-/zigmini-<version>.tgz` must answer 200. The start file installs npm's `latest`, so an upload before step 5 installs the old version. npm also names a new version a few minutes before it gives out the file, and until then an installation fails. With 4.3.0-beta that gap was about 3 minutes.
      - Once, the first time: `gh release create setup installer/windows/zigmini-setup.cmd --target main --prerelease --title "zigmini setup" --notes "The file that installs zigmini on Windows. See docs/setup-windows.md."`
      - After that, only in a deployment that changed `installer/windows/zigmini-setup.cmd`: `gh release upload setup installer/windows/zigmini-setup.cmd --clobber`. The tag `setup` stays where it is.
      - Check: `curl -fsSL https://github.com/owen-ever/zigmini/releases/download/setup/zigmini-setup.cmd | cmp - installer/windows/zigmini-setup.cmd` must print nothing and end with exit code 0.
      - The line for the Mac reads the file on `main`, so there is nothing to upload for it.
7. Update the main checkout with `git pull --ff-only origin main`, and update the installed gateway to the new version (after the publication of step 6, user permission).
   - In "업데이트" (Update) in the web settings, push "지금 확인" (Check now), and when the new version appears, push "업데이트" (Update). In a terminal, run `zigmini update` (latest when the version is empty). Both ways back up the DB → install the new version → restart → check the state, and go back to the previous version if this fails. If the target version supports the zero-downtime switch (`generationHandoff`, see "Update procedure"), only the gateway restarts and the turns in progress continue; the connection is cut for a few seconds. Otherwise the gateway and the bridge restart and the turns in progress are cut. The update is refused while an inbox question waits for an answer (`pending_questions`; `--force` does not override it) and while the previous generation is still being drained. When the web connects again, it shows again "지금 버전" (Current version) and the result line in the settings.

   Check the version and the build commit in `/api/health` and in the chat command `/version`. Build the APK with `./android/build.sh apk` from the same commit and install it.
8. Don't check the CI result of the `main` push of the merge commit. It isn't a release completion condition.
9. For a release published to npm, check that the GitHub Pre-release `v<버전>` of step 6 is there with `zigmini.apk`. For a release before npm publication, create the Pre-release and attach `zigmini-debug.apk`.

Do not reuse or change numbers, tags or releases that are already assigned, including the old `-beta.N` ones. The npm dist-tag stays `latest`.

#### Release signing key

The APK in the npm package (`./android/build.sh release`) is signed with only one release key. Key rotation (lineage) is not used. The SHA-256 fingerprint of the certificate is below. It is the same value as in the ["App signing fingerprint"](setup.md#app-signing-fingerprint) section of the setup guide.

```text
F0:AB:B3:B2:DC:70:1A:45:19:85:69:7D:58:68:F5:FB:4F:AC:33:4F:D8:6A:68:DD:04:5C:53:B2:5C:94:77:8C
```

- Key file: `~/.zigmini-release/android-release.jks` on the release Mac (PKCS12, alias `zigmini-release`, RSA 4096, valid for 30 years). The folder permission is 700 and the file permission is 600. Do not copy it to the repository, evidence folders or logs.
- Password: 32 random characters, only in the generic password item `zigmini-android-release` (account `zigmini`) of the login keychain. The keystore password and the key password are the same.
- Backup: keep the key file and the password separately in offline storage outside the Mac (for example an encrypted USB storage device). If the key is lost, an APK signed with a new key does not install over the existing app. Every user must then delete the app and install it again.
- During a build, the password files exist only while it runs, in a temporary folder with permission 700, and are deleted at the end. Do not put the password in command arguments or on the screen.

```sh
tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT
(umask 077; security find-generic-password -s zigmini-android-release -w >"$tmp/store.pass")
cp "$tmp/store.pass" "$tmp/key.pass"
export ZIGMINI_ANDROID_KEYSTORE="$HOME/.zigmini-release/android-release.jks" ZIGMINI_ANDROID_KEY_ALIAS=zigmini-release
export ZIGMINI_ANDROID_STORE_PASSWORD_FILE="$tmp/store.pass" ZIGMINI_ANDROID_KEY_PASSWORD_FILE="$tmp/key.pass"
bun scripts/release-pack.ts   # 또는 ./android/build.sh release
```

If the keychain item does not exist, `security` ends with exit code 44 and the password file is empty. Then do not build. When the build is done, check that `apksigner verify --print-certs`, printed by `./android/build.sh release`, shows one certificate and that its SHA-256 is the same as the fingerprint above.

#### Restarting only the bridge

1. Run `zigmini restart bridge`. Turns in progress are cut. Run it while nothing is running.
2. Check that the health in `zigmini status` shows `"omo":"ready"`.

If main uses a Claude (`anthropic-subscription`) model and the context is large, the first request after the restart can go over the limit. Read `docs/open-issues.md` before the restart.

#### Engine version

- The reference document for the pre-validation is [임시 OMO 검증 전용 절차](../host/omo-check/patches/README.md#임시-omo-검증-전용-절차) (temporary OMO validation-only procedure). Like work `ee398023`, pin the latest npm version at the start, and report only whether the replacement is possible, from the patch and comparison tests of a candidate separated from production. The future 04:00 validation uses the same method. Keep validation complete and production replacement complete separate.
- For gateway code or test changes, report the cause, effect and scope, and get **user confirmation before applying them**. Porting engine patches and changing product code are separate.
- For the version change conditions, the permission to resume the schedule and the real activation state of `com.zigmini.omo-check`, see [the schedule section of the reference document](../host/omo-check/patches/README.md#예약-상태와-기존-자동-교체의-차이).
- The engine that the production gateway uses is decided only by `~/.zigmini/omo/current`. Do not put `ZGW_OMO_BIN` in the production start settings.
- **Where the engine comes from.** From OMO 5.1.188 on, zigmini changes the engine's source, builds the engine once and pins that one file by its SHA-256 and size (`host/omo-check/patches/omo-<version>-gateway-port.manifest.json`). The npm package `zigmini-engine` is the first address, and a GitHub release of this repository is the spare. `zigmini setup` and `zigmini update` try the addresses of the pin in order and use nothing in the file before the check passes. `ZIGMINI_ENGINE_ARTIFACT` names another address or a local file for a Mac that can't reach them; the check stays the same. How the changes are made and built is in `host/omo-check/source/README.md`.
- **How the engine's files are checked.** The installation, the update and `zigmini setup --engine-only` compare every file of the engine: zigmini's own packages with the engine file, and the packages from npm with the SHA-256 values in the manifest. Normally Bun's download cache is used. If a file from the cache is damaged, or the engine that's already there is, zigmini downloads everything again into a new, empty cache and removes that cache afterwards. The reason is Windows: there Bun makes the cache and the engine share the same files, so both get damaged together (bug 998). zigmini neither repairs nor deletes the user's cache. A damaged engine that was put aside (a folder in `~/.zigmini/omo` whose name ends in `-replaced`) and the folder of an installation that was killed go when the gateway starts next, or with the next installation.
- **The engine's own version.** An engine zigmini builds has a semantic version of its own: a bug fix or an improvement of a feature that already exists raises PATCH, a new feature raises MINOR, and no number follows `beta`. The first one to be published is `0.0.3-beta`; `0.0.1-beta` and `0.0.2-beta` are only in trial installations. Every change of an engine that reached dev raises the number, before a release too, because an update compares nothing but the number (bug 839). That version names the folder `omo/0.0.3-beta`, the file `zigmini-engine-0.0.3-beta.tar.gz`, the npm version and the release tag. The OMO version it is based on stays separate (`upstream` in the engine's `engine.json`), and `/version` and `zigmini doctor` show both. The notice about a newer OMO and the warning about the global OMO compare that OMO version. Engines are told apart by name only, never by which number is higher: `0.0.2-beta` is newer than `5.1.188-zgw`. Engines up to `5.1.188-zgw` keep their old names, so a rollback finds them.
- **Programs the engine downloads at their first use.** Two programs aren't in the engine. Like upstream's engine, ours downloads them when they're first needed. They come from our own repositories, whose files are upstream's, unchanged, under upstream's tag (bug 1002).

  | Program | What it does | First needed | Repository |
  | --- | --- | --- | --- |
  | `senpi-desktop-engine` | looks at the screen and moves the mouse and the keyboard | when someone uses computer use | [`owen-ever/zigmini-desktop-engine`](https://github.com/owen-ever/zigmini-desktop-engine) |
  | `comment-checker` | finds the comments an agent wrote | when an agent changes a file | [`owen-ever/zigmini-comment-checker`](https://github.com/owen-ever/zigmini-comment-checker) |

  The engine compares the SHA-256 before it starts either of them. A new engine version on the same OMO release uses the same files, so there's nothing to upload again.

  The engine also downloads `ast-grep` when an agent first searches code by its shape, unless the computer already has it (bug 1004). That one comes from its author's page on GitHub, as one fixed release with a pinned SHA-256. There's nothing to upload for it.
- **Before the first engine on a new OMO release,** upload the files of each program that has a new release. The tag of `senpi-desktop-engine` is that of OMO, so it always has one. Each upload needs the operator's permission.
  1. In `host/omo-check/source/inputs.json`, set `downloads.desktop` or `downloads.checker` to the address and the SHA-256 of the checksum file in upstream's new release. For the comment checker, also change its tag, commit and Rust version in `scripts/mirror-release.ts` and the pins in the patch `comment-checker-source`.
  2. Run `bun scripts/mirror-release.ts <desktop|checker> --prepare <new folder>`. It downloads the files, checks them and collects the license notices. It needs `cargo`, but compiles nothing. If something in the program has a license that the script doesn't know, or if `zigmini scan` finds something, it stops and commits nothing. Read what it names, and ask the operator.
  3. Run `bun scripts/mirror-release.ts <desktop|checker> --publish <that folder>`. It makes the release and downloads every file again. Don't open the addresses before that, because GitHub remembers the 404 for some minutes.

  The engine build gets every file with the engine's own code and stops while one is missing. It also stops when the engine mentions an address of OMO's author that nobody has read yet. Read the code around that address. If the engine downloads something there, make a mirror for it in `host/omo-check/source/mirrors.ts`. If not, add the address to the list there.

  At the end, the build tries the finished engine on a made-up new computer: an empty home, no Node.js, and no Python that the engine can use. It calls the standard tools once each and stops when one doesn't answer as it should (`host/omo-check/source/trial.ts`, bugs 1004 to 1007). `host/omo-check/source/README.md` says how to run the same trial on a real Windows PC.
- **Publishing an engine.** Do this once for each engine version, before the gateway release that pins it. Each publish needs the operator's permission.
  0. Pin the built file in the manifest: its `version`, SHA-256, size and addresses, and a `revision` that no engine of the same OMO version had before. Gateways up to 3.2.0-beta recognize a new engine only by that number (`REVISIONS` in `test/unit/engine-revision.test.ts` lists the ones in use). Put the new engine's `bun.lock` into `host/omo-check/source/bun.lock` too. Then run `bun scripts/engine-pack.ts --packages <engine file>`. It writes the SHA-256 of what each package from npm holds into the manifest. Without this step `test/unit/engine-pack.test.ts` fails.
  1. Run `bun scripts/engine-pack.ts <engine file>`. It checks the file against the pin and writes `dist/release/zigmini-engine-<version>.tgz`. The npm package holds the engine file unchanged, with the license texts.
  2. Run `bun scripts/release-publish.ts --engine --publish --otp <code>`. It checks what npm would publish, then publishes the package.
  3. Create the GitHub release `zigmini-engine-<version>` and attach the engine file itself. The script of step 1 prints the command.
  4. Run `bun scripts/engine-pack.ts --check-addresses`. It downloads the engine from each address on its own and compares it with the pin, and it downloads every file of our mirrors. `release-pack.ts` runs the same check and stops while an address doesn't work.
- The engine version is tied to the package (engine 5.1.51 in 1.0.0-beta.1; installed releases keep their own pin). `src/engine/compat.json` in the package decides the version, and `zigmini setup` and `zigmini update` install its engine in `~/.zigmini/omo/<engine name>` and change `current`. If this fails, the update goes back to the previous engine. So an engine replacement is done with a release that contains a new `compat.json` and its update.
- Engine capabilities: `compat.json` can list required capabilities (now `agent_tool_authority` for agent tool permissions). Setup and update check each one on the candidate before activation and refuse the candidate when a check fails.
- `check.ts` installs a new version in `omo/<버전>`. If that version has a manifest with patches, it builds `omo/<버전>-zgw` (`host/omo-check/patches/README.md`); if the manifest names an engine file, it installs that engine instead. Then it runs the contract tests and the unit tests.
- The normal run `./check-omo.sh <고정 버전>` (pinned version) only validates. The trial changes `ZIGMINI_HOME` to a temporary folder to separate it from the production home. `check-omo.sh` and `host/omo-check/check.ts` are developer commands for the checkout only (not in `bin`, and the package has no `test/`). Do not use `--accept` and `--nightly` to change the production installation. If a test set fails, the check JSON keeps `processes` (a summary of the bun and omo processes) and `slots` (the slot state).

### Engine memory log

The gateway writes down how much memory the engine uses, in `~/.zigmini/logs/engine-memory.jsonl` (bug 949). It adds a line as soon as an engine is ready and then every five minutes, and after an update it goes on with the new engine. While an update hands the sessions over, two engines run and each gets a line of its own.

In the same way it writes down how much the computer writes to its drives, in `~/.zigmini/logs/disk-writes.jsonl` (improvement 953). Every five minutes it adds a line with the time and the megabytes (`writtenMb`) that all drives took in since the line before. Use it to find out when something wrote a lot. A line has no names and no paths. After a start the first line comes after five minutes, and there is no line while the amount can't be read. The file takes about 16 KB a day and stays under 512 KB.

| Field | What it means |
| --- | --- |
| `at` | The time, in UTC |
| `engine`, `pid`, `upSeconds` | The engine's version, its process number and how long the process has been running, in seconds. `pid` and `footprintMb` are `null` while the engine's process isn't known. In lines that 4.0.1-beta wrote on Windows, both belong to the program that started the engine, not to the engine (bug 984) |
| `heapMb` | The JavaScript data of the engine's main thread, as the engine estimates it. The engine sends it along with its open sessions, so it's `null` while none is open |
| `footprintMb` | The memory the system counts for the process: the footprint on a Mac, the private memory ("Commit size" in Task Manager) on Windows. Both include memory that was compressed or moved to the disk |
| `sessions` | The sessions the engine has open |
| `works` | The works that are going on, in the whole gateway |

`null` means the gateway couldn't read the value. It doesn't wait for a busy engine: after five seconds it writes the line without `heapMb` and `sessions`, and the footprint is still there. The file holds sizes and counts only, no conversations, names or paths. A day takes about 40 KB. When the file passes 512 KB, the gateway keeps the newest 2,016 lines, which is seven days of one engine.

### Automatic start at login (launchd)

`zigmini start` (and `zigmini setup`) registers LaunchAgents of this macOS user. The gateway and the bridge start at login, and launchd starts them again if they crash or another program kills them. To stop them, use `zigmini stop`; `kill` alone doesn't.

| Label | What it does | Log |
| --- | --- | --- |
| `com.zigmini.gateway` | The gateway | `~/.zigmini/logs/gateway.log` |
| `com.zigmini.bridge` | The bridge and the engine (runtime slot a) | `~/.zigmini/logs/bridge.log` |
| `com.zigmini.bridge-b` | The other runtime slot b during a zero-downtime switch | `~/.zigmini/logs/bridge-b.log` |
| `com.zigmini.updater` | The update helper. It runs only once per update | `~/.zigmini/logs/updater.log` |
| `com.zigmini.watch` | The service watch. Once a minute it checks for a moment that macOS still has the gateway and the bridge registered | `~/.zigmini/logs/watch.log` |

launchd can't restart a service it no longer has registered, so the service watch does that part:

- When a registration is gone, or another install has taken its name, the watch registers the service again within about 70 seconds. You get one notification once the bridge is ready.
- It does nothing after `zigmini stop`, after `zigmini stop --uninstall`, or while an update is running.
- After three repairs it stops trying and tells you once. The count clears when the services have stayed registered for an hour.
- The gateway registers the watch when it starts, so an update is enough to get it. macOS may then tell you that a background item was added. That item is the watch.
- `zigmini start`, `stop`, `restart` and an update change nothing while another install holds the registration. The message shows which file it was registered from.

- Unregister: `zigmini stop --uninstall`.
- Check: `zigmini status`, or `launchctl print gui/$(id -u)/com.zigmini.gateway | grep -E 'state|last exit code'`.
- The service settings (`PATH`, ports, permission preset and so on) are in `~/.zigmini/config.env`. After you edit them, apply them with `zigmini restart`. A service whose settings changed is registered again; the others only start again.
  - The file wins over the variables of your terminal, and every `zigmini` command takes its ports from it, as the services do. Until you restart after an edit, `zigmini status` and `zigmini doctor` ask the new port and get no answer.
  - `PATH` is the value from the day of the setup. Each time zigmini starts (at sign-in, with `zigmini restart`, with an update) it adds the folders that your PATH has gained since then to the end of this value. So the agents also find a program that you installed later.
    - The new folders come last, so when two programs have the same name, the one that was in use stays in use. This file doesn't change. A `PATH` that you wrote yourself works the same way: your value stays in front as it is.
    - On a Mac, the new folders come from the PATH of a new terminal window. On Windows, they come from the PATH of the computer and of your account. Folders of `node_modules` and the personal OMO folder (`~/.omo`) are left out.
    - On a Mac, your shell (`$SHELL`) reads its settings files and answers with its PATH. If they fail, or don't finish within 10 seconds, zigmini starts without the new folders and writes one line to `~/.zigmini/logs/bridge.log`.
    - The folder of Aside (`~/.local/bin` on a Mac) is always on the list. You can install Aside later and use it without a restart of zigmini.
  - `zigmini restart gateway` leaves the bridge alone, so turns in progress go on. Use it when only the gateway needs the new value, for example `ZGW_PORT`.
  - `zigmini start` and `zigmini restart` refuse a line that isn't `KEY=VALUE`, and a port that isn't a number from 1 to 65535. They name the line or the port and change nothing. `zigmini setup` stops there too. `zigmini stop`, `zigmini status` and `zigmini doctor` go on without that line.
  - `zigmini restart` also applies a new bridge port, `ZGW_OMO_PORT`. The bridge and the gateway start again together, which cuts turns in progress. After `zigmini restart gateway` alone the bridge keeps its old port, and the command says so. If the file has a `ZGW_OMO_URL` line too, change the port in both lines. An update runs a second bridge for a while, so it takes turns between this port and the next number.
  - You can also update from the web settings before you restart. The update starts the gateway with the edited settings. If you changed `ZGW_PORT`, open the address with the new port afterwards. If the update fails, the gateway goes back to the old port.

## Web client

- Left list: conversations. `+` creates a new conversation, and each conversation gets one engine thread. A yellow dot marks a conversation that waits for approval.
- Center: messages. Answers stream in real time. Command runs and file changes appear as gray progress lines, and approval requests appear as cards (Approve / Always approve in this conversation / Reject). The reason you write when you reject goes to the engine.
- Microphone button: push it and speak, push it again, and it goes through STT and is sent as a message. A message sent by voice gets the "음성" (voice) mark and the trust level `owner-voice`.
- Right event panel: the raw messages exchanged with the gateway. The "이벤트" (Events) button hides it.
- Inbox: the badge count of undecided items and the list follow the server state. Items do not disappear when you close the window. Submitting an answer is not completion of the run, and it is kept separate from the real receipt confirmation. An expired permission request needs a new request and a new user approval; the earlier approval value is not reused. Of answers submitted at the same time, a revision check accepts only one.

### Mac file attachments

`@` on the web and on a registered Android app browses files on the gateway Mac, using the access of the macOS account that runs the gateway. It never reads files from the browser's computer or the phone. It adds no folder or device setup. The user manual's "Files on this Mac" section describes the user flow.

- **Limits:** `.html`, `.htm`, `.md`, `.markdown`, `.txt` and `.pdf`; 10 MiB per file; 300 PDF pages; 4 documents per message. Each web or phone client can hold 16 unsent records and 64 MiB. Past that, selection fails with `staging_quota_exceeded`, and nothing is deleted to make room.
- **Storage:** selecting a file seals an immutable copy under `<gateway home>/attachments/`. Source edits after selection have no effect, and the source file is never moved or changed.
- **Access:** Send grants read access to the receiving conversation only. Agents read through `zgw_attachment_read`, which takes no host path and returns bounded text or at most 2 page images per read. Agent knowledge, source and memory folders aren't touched.
- **PDF routes:** chosen from the active session's provider and model, with no model switch or paid fallback. Public `openai-responses` and `anthropic-messages` routes with PDF input get the PDF inline. `chatgpt-subscription` and `anthropic-subscription` routes get PDFKit page text plus page images. Text-only models get page text plus local Vision OCR of every page.
- **Revocation:** the owner presses **Revoke** on the file in the sent message and confirms; future reads and downloads are then denied. Bytes a model already read, its session context, downloaded copies and derivative output can't be erased. Registered-device revocation stops that client at once, and committed grants stay until they're revoked.
- **Cleanup:** explicit only. Once no live grant, active read, preparation or uncertain reference remains, cleanup moves the original and derived files to the macOS Trash and keeps a small record of the removal. There's no automatic time-based deletion.
- **`host_access_denied`:** macOS privacy protection (TCC) refused that file or folder, often Downloads, Documents or Desktop when the gateway runs from launchd. Other locations keep working. The remedy is to allow access in System Settings > Privacy & Security. The product never changes System Settings.
- **Mixed versions:** a client that talks to an older gateway disables the action and says it's unsupported. A document-only message is stored with `[Attached: name]` text, so older clients show that text.

The native helpers ship prebuilt in `assets/document-reader/` with `manifest.json`, which records their target, compiler, SDK and hashes. Install runs no compiler or install script. `document-reader --self-test` checks PDFKit and Vision OCR support on this Mac, including Korean and English recognition. `bun run test:documents:native` is the repository's native check, and it runs locally on macOS rather than in Ubuntu CI.

### Completed-turn statistics

The gateway's own engine extension (`host/omo-bridge/turn-stats.ts`, loaded by the
bridge with `-e`) sends structured `zgw.gateway_turn_started` and
`zgw.gateway_turn_stats` RPC extension events. It doesn't depend on the engine's
`tps` default extension, which the shared agent folder can point at another
install's copy (bug 457). The gateway ignores the older `zgw.turn_*` events that a
patched engine `tps` may still send, so one answer never gets two rows. The gateway accepts only a registered current session and matches the
native turn, durable session, final assistant timestamp and assistant position
within the turn. The position disambiguates same-millisecond responses. It saves one
`message.stats` event with the answer item ID and event sequence. History and
reconnect reuse this event; another conversation or gateway cannot supply the
answer's statistics. The ordinary TUI footer remains independent. Generic RPC
UI notifications are not enabled for statistics.

TPS is the sum of counted streamed output divided by the sum of measured
generation intervals. The existing engine policy uses first-to-last text,
thinking or tool-call deltas; hidden reasoning uses message-start timing.
Intervals shorter than 500 ms in total do not yield TPS. Model processing
duration sums assistant intervals and excludes tools. Cache hit percentage is
cache-read tokens divided by input plus cache-read plus cache-write tokens.
Missing usage is unknown, not zero. Failed or cancelled runs do not receive
successful statistics. A gateway-authored work publication is not a model
generation and has no inherited rate.

Clients render only the available values, separately from text, references,
copies and reply notifications. Existing answers without measurements remain
unchanged. Use the updated gateway, engine and Android app together; no manual
data migration or additional settings are required.

## Housekeeping

Housekeeping finds leftover work state and unused resources and shows them in one place: the "Cleanup" section of the web settings. It has two roles.

- **Reconcile** closes unfinished works that can no longer finish, but only on recorded evidence. Time alone never closes a work. A work closes as `failed` with the reason `reconcile_session_closed` (its session closed and no report came) or `reconcile_cancel_unreachable` (a cancel can't reach a work that no longer runs). A work that none of these rules decides gets one more check three hours after it stopped for no known reason. Main hears of the stop twice before that, after ten minutes and after an hour. A work with a reason to stand still is never closed for it: main told it to wait, another work took over the rest, or the work reported that it waits. A work whose state the gateway can't tell is checked after 24 hours. In this check, reconcile reads its session record (last report, last activity, session state, sub-tasks, todo list) from the newest entry back. When the newest 32 MiB of the record do not show these values, the work stays open and gets no command. It closes the work as `failed` with the reason `reconcile_stalled` when nothing runs in the session, no sub-task is left, and the todo list still has open tasks (or there is no list). A stalled work that it keeps gets one `keep` line in `logs/housekeeping.jsonl` with the reason. When the evidence is ambiguous, nothing closes. Main gets an alert (`reconcile_confirm_undelivered`, `reconcile_confirm_no_report`, `reconcile_confirm_unreachable` or `reconcile_confirm_stalled`) and asks the operator to cancel the work or send it a new instruction. The status board and the app show the reason as a note. A closed work reopens when main sends it a new instruction.
- **GC** lists files, folders, processes and Docker images that nothing uses any more.

### When it runs

Housekeeping scans run on events, never on a timer:

1. The gateway starts.
2. An update ends (the new or restored gateway announces the update result).
3. Someone opens "Cleanup" in the web settings.
4. `zigmini doctor` runs.
5. A work event happens: reconcile, and the turn of a finished work ends (`work-worktree`).

Each run finds candidates without changing anything and then judges each one. A scan builds each list once, and one look at the open files (`lsof`) answers for all temp folders, however many there are. GC never sends a chat notification; it only writes the audit file and the counts.

One exception, off by default: the automatic update-file clean (improvement 683). When the operator turns on "Clean leftover update files automatically" in Cleanup, the gateway checks at start and once a minute, and once per period (1, 7 or 30 days, or a custom 1 to 365 days) cleans the `update-file` candidates with the same rules and the same Trash move as an operator pick. Its audit lines show the actor `auto`. It does not start while an update runs; it runs at the first check after the update ends. The first run is one period after the switch was turned on, later runs one period after the last run. The switch, the period, the time it was turned on and the last run are kept in `<data>/auto-clean.json` (`ZGW_AUTO_CLEAN_FILE` in tests), so a restart keeps the period. The web reads and changes it through `GET` and `PUT /api/housekeeping/auto-clean` (web port only).

### What it looks at

| Collector | Role | What it lists | Who confirms | Undo |
| --- | --- | --- | --- | --- |
| `db-backup` | GC | DB backups beyond the newest 10 that are older than 30 days | Operator | Trash (checkout install: deleted, see below) |
| `omo-version` | GC | Engine folders other than the current and the previous one | Operator | Trash |
| `update-file` | GC | Update logs and request files older than 7 days; update packages in `<home>/update/`: every `target-*.tgz` and every `prev-*.tgz` but the newest, never the packages of an update that runs now (improvement 680) | Operator; automatic once per period when turned on (improvement 683) | Trash |
| `temp-dir` | GC | `zgw-*` and `zigmini-*` temp folders older than 7 days that no process uses. A folder with git work that exists nowhere else (an unmerged or uncommitted worktree, or a clone with changes or unpushed commits) is not listed | Operator | Trash, then `git worktree prune` |
| `agent-trash` | GC | Archived agent folders older than 30 days | Operator | Trash |
| `agent-file-trash` | GC | Agent knowledge files deleted more than 30 days ago (`agents/.file-trash/`) | Operator | Trash |
| `agent-drafts` | GC | Agent drafts and archived drafts unchanged for more than 30 days | Operator | Trash |
| `rpc-daemon` | GC | Old-version RPC host daemons (not `omo/current`, parent PID 1, no clients) | Automatic | SIGTERM only, nothing to restore |
| `orphan-test-process` | GC | Test processes with parent PID 1 whose `zgw-`/`zigmini-` temp path is gone | Automatic | SIGTERM only, nothing to restore |
| `worktree` | GC | Worktrees merged into `origin/dev`, with no changes, no process or unfinished work inside, no files under `.omo/evidence` or `secrets`, older than 7 days | Operator | Trash, then `git worktree prune`; the branch stays |
| `work-worktree` | GC | Worktrees of a branch a work announced with `zgw_merge`, once every work that announced it finished, its last commit is in `origin/<target>`, and the same no-change, no-evidence, no-process rules hold (improvement 470) | Automatic | `git worktree remove` (no `--force`), then `git worktree prune`; the branch and its commits stay |
| `docker-image` | GC | `zigmini-gateway` images whose tag isn't `dev` or `previous` and that no container uses | Operator | Cannot be undone |
| `docker-build-cache` | GC | The size of the shared Docker build cache | Nobody: shown only | Never touched |
| `reconcile-work` | Reconcile | Works closed by reconcile and works that need a decision | Operator, through main | A new instruction reopens the work |

A checkout install (the Docker gateway) lists DB backups only. The engine folder, update file, temp folder, archived agent folder, deleted agent file, agent draft, process, worktree and Docker collectors run on npm installs.

Three collectors act on their own: old RPC daemons and orphaned test processes (SIGTERM only), and the worktrees of finished works (`work-worktree`). Everything else waits for the operator to tick it in "Cleanup". Right before an item is moved, or a process gets a signal, the gateway checks that one item again. If a rule now keeps a picked item, `POST /api/housekeeping/clean` returns it in a separate `kept` list (`{id, why}`), and the web screen counts it as "kept by a rule". Only the old alias `POST /api/gc/clean` reports such an item as failed with `kept:<why>`.

Housekeeping never touches running or streaming works, open decisions, child tasks, processes that use a path, the current or previous engine, unmerged branches, uncommitted changes, `.omo/evidence`, `secrets` or the production DB. It never sends SIGKILL and never signals the current gateway, bridge or OMO process.

### Where removed files go

Files and folders go to the macOS Trash (`/usr/bin/trash`, or Finder when that command is missing). You can put them back from the Trash. Three cases are permanent:

- In a checkout container there's no Trash, so DB backups are deleted directly. The audit line says `method: "deleted"` and `why: "no_macos_trash"`.
- Docker images are removed with `docker image rm` (no `-f`). The screen marks them "Cannot be undone" before you pick them.
- After a worktree folder goes to the Trash, `git worktree prune` removes its entry under `.git/worktrees/`. Its local branch stays.
- The worktree of a finished work (`work-worktree`) is removed with `git worktree remove`, not moved to the Trash, so the disk space comes back. Nothing committed is lost: the branch and its commits stay, and `git worktree add <folder> <branch>` makes it again. Ignored files outside `.omo/evidence` and `secrets` (for example `node_modules`) go with it.

#### Worktrees of finished works (improvement 470)

A work session makes its own worktree and announces its branch with `zgw_merge`. The gateway keeps each announced work, repository and branch in the setting `merge.work_branches`. Only a linked worktree that has such a branch checked out is a candidate, so the main checkout and worktrees you made yourself are never touched.

The check runs when the turn of a completed, failed or cancelled work ends, at gateway start, when "Cleanup" opens and on `zigmini doctor`. A worktree stays when any rule below holds:

| Reason | Rule |
| --- | --- |
| `work_not_finished` | A work that announced the branch is still running, waiting, or its turn has not ended |
| `unfinished_work_inside` | An unfinished work runs inside the worktree |
| `locked` | The worktree is locked |
| `not_merged_into_target` | Its last commit is not in `origin/<target>` of every announce (the shared repository's local `dev` is not used) |
| `uncommitted_changes` | A tracked file changed |
| `untracked_files` | A new file git does not ignore |
| `evidence_or_secrets_present` | An ignored file under `.omo/evidence` or `secrets`, for example a screenshot |
| `in_use_by_process` | A process has its cwd, an open file or an argument inside it (`lsof`, `ps`) |

A failed git, `lsof` or `ps` command also keeps it (`git_failed`, `process_check_failed`). Worktrees are removed one at a time. Each removal adds an `act` line to the audit log. Each kept worktree adds a `keep` line when its reason changes, and "Cleanup" lists it with the reason. A kept worktree is checked again on the next run. Worktrees made before this change have no announce record; the `worktree` collector above still offers them.

### Audit log

Every action and every failure adds one JSON line to `<home>/logs/housekeeping.jsonl`, next to `gateway.log` (`~/.zigmini/logs/` on a default install). A line has `at`, `trigger`, `actor` (`auto`, `operator` or `reconcile`), `collector`, `id`, `target`, `verdict`, `evidence`, `method`, `ok` and, on failure, `error`. `GET /api/housekeeping/audit?limit=N` returns the last N lines (default 100, at most 1000). The file isn't rotated yet.

### Web screen, API and doctor

- **Web settings "Cleanup":** two groups with their counts, "Work state" and "Reclaim". Work state rows are read only. A row that needs a decision shows the note "Main will ask you to confirm", and a row the gateway closed shows "Closed from evidence". GC rows have checkboxes. "Select all" ticks only the rows you can pick. Information rows, such as the build cache size, are disabled. Docker image rows carry a "Cannot be undone" badge. "View log" shows the last 20 audit lines. "Clean the selected items" runs the cleanup. While the check runs, the section shows "Checking for cleanup candidates". Opening Settings again while it runs uses the same request. If no answer comes, it shows "Could not load cleanup candidates".
- **API (web port only):** `GET /api/housekeeping` returns both roles and runs a scan; `?trigger=doctor` runs the doctor scan, and any other value gets 400 `bad_trigger`. `POST /api/housekeeping/clean` takes `{ids?, collectors?}`; an empty selection gets 400 `selection_required` and an unknown name gets 400 `unknown_collector`. A reconcile id comes back failed with `confirm_through_main`.
- **Old API:** `GET /api/gc` and `POST /api/gc/clean` (`{ids, kinds}`) still work with their old shapes for one more released version. They cover the six old kinds only, and a call to `GET /api/gc` counts as opening "Cleanup". Move scripts to `/api/housekeeping` before then.
- **`zigmini doctor`:** always shows two cleanup-candidate lines, "정리 후보 (회수)" (GC) and "정리 후보 (상태 정리)" (reconcile). Doctor prints Korean, so its text is quoted here as it is. With a result, each line is information only and shows the count, such as `4개`. Without a result within 60 seconds, or without an answer, each line is a warning that says `확인하지 못함: <reason>`. The reason is one of these:
  - `60초 안에 검사가 끝나지 않음`
  - `게이트웨이가 답하지 않음`
  - `게이트웨이가 오류로 답함 (HTTP 500)`, with the real status
  - `게이트웨이의 답을 읽지 못함`

- **The last line of `zigmini doctor`:** names every warning: `이상은 없지만 경고가 있습니다: 디스크 여유, 모델 계정. 위의 설명을 확인하세요.` (nothing is broken, but these items have a warning). When something is broken, it names that first and the warnings after it: `이상: 브리지 포트. 경고: 디스크 여유`. `모두 정상입니다.` means that there is neither. A warning alone keeps the exit code 0 and `ok: true` in `--json`; scripts find it in `items`.
- **While the gateway connects to the engine:** right after a start or a lost connection, `zigmini doctor` waits up to 60 seconds and looks again, with and without `--fix` (bug 1018). It says so in one line, which goes to stderr with `--json`. `이상: 엔진 연결` and exit code 1 then mean that the gateway didn't connect in that time either, and only then does `--fix` restart the bridge, which ends running work. It doesn't wait when the bridge isn't running, its port is closed or the gateway doesn't answer.

## Phone connection over the network (ports and identity)

The gateway has two ports for phones. The app port (`ZGW_LAN_PORT`, 8701) uses http. The encrypted port (`ZGW_LAN_TLS_PORT`, by default the app port + 1, so 8702) uses https with a certificate that the computer makes itself. Both listen on `ZGW_LAN_HOST` (default `0.0.0.0`). While the app port is off (`ZGW_LAN_PORT` unset or 0), both stay closed.

| Access method | App port 8701 (http) | Encrypted port 8702 (https) | Address in the enrollment QR |
| --- | --- | --- | --- |
| Your own domain (https) | Open | Closed (*) | `https://<domain>` |
| Tailscale | Open | Closed (*) | `http://<tailscale name>:8701` |
| Home Wi-Fi only | Closed | Open | `https://<Wi-Fi address>:8702` and the fingerprint of the computer |
| Nothing chosen | Open on a Mac, because a reverse proxy that you set up by hand may use it. Closed on Windows | Open | The same as with Home Wi-Fi only |

(*) It stays open while a phone that was enrolled through it is still registered.

- The gateway opens and closes the ports when you change the access method. No restart is necessary.
- With Home Wi-Fi only, a phone that was enrolled on the app port can't connect. This includes every phone that was enrolled with your own domain or Tailscale before you changed the method, and phones that were enrolled before the encrypted port existed. Enroll such a phone again, or change the method back.
- When you change from Home Wi-Fi only to your own domain on a Mac, the gateway first checks that your proxy reaches the app port. During this check, 5 seconds at most, the port is open but answers only the check. Any other request gets an empty 503 answer. If the check fails, the port is closed again and the method stays as it was.
- A firewall between the phones and the computer must let the encrypted port through.
- A reverse proxy on another device keeps using the app port 8701 with http.
- The old Docker layout (`compose.yaml`) publishes the app port only.
- Each port accepts only the device credentials that it gave out.
- An access address that you wrote into `access.json` by hand, without a valid choice, works as before on the app port.

**Allowing a new phone.** A new phone on the encrypted port is allowed on the computer before it can connect. The computer and the phone show the same number. Answer on the web page opened on the computer itself, or in `zigmini pair`. A request lasts 10 minutes from the scan. Requests live in memory, so a gateway restart ends them. A phone that enrolls again keeps its old registration until it first uses the new one. Own domain and Tailscale enroll without this step. The old 4-digit request and its lock are gone.

**Busy port.** If the gateway cannot open the encrypted port, it keeps running and makes no QR code. **External access** in the web settings shows why. The gateway tries again every minute, and also when you open that section or make a QR code. Close the program that uses the port. You can set `ZGW_LAN_TLS_PORT` in `~/.zigmini/config.env` and run `zigmini restart`, but phones enrolled with the old port must then enroll again. With `ZGW_LAN_PORT=65535` there is no default, so you must set `ZGW_LAN_TLS_PORT`.

**Identity of the computer.** The file `~/.zigmini/secrets/app-tls.json` (mode 600) is how phones know this computer. The gateway makes it when it first needs it. Restarts and updates keep it. Back it up with your other secrets.

- If the file is lost, the gateway makes a new one. Then every phone on the encrypted port must enroll again.
- If the file is damaged or cannot be read, the gateway does not replace it. The encrypted port stays closed and the message names the file. Restore the file from a backup. If you delete it, every phone must enroll again.

**Rollback.** `access.json` keeps its format, so an older version still starts. An older version has no encrypted port. Phones enrolled on the encrypted port cannot connect to it, and they must enroll again on the older version. Phones enrolled before keep working.

## Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `ZGW_PORT` | 8700 | Gateway port |
| `ZGW_LAN_PORT` | unset (off). Choosing an access method uses 8701 | App port for phones (http) |
| `ZGW_LAN_TLS_PORT` | `ZGW_LAN_PORT` + 1 | Encrypted port for phones (https) |
| `ZGW_OMO_URL` | ws://127.0.0.1:18990 | Engine bridge address. When it is this Mac's own bridge (`ws://127.0.0.1:<ZGW_OMO_PORT>` or `localhost`) and `~/.zigmini/run/runtime-slots.json` exists, the gateway connects to every generation listed there (zero-downtime update). Another address (Docker, tests) means one generation only |
| `ZGW_OMO_AGENT_DIR` | ~/.omo/agent | The global omo settings and authentication folder that the bridge uses. Override it only in a separate test environment |
| `ZGW_OMO_SESSION_DIR` | ~/.zigmini/sessions | Path of the engine session files of each conversation |
| `ZGW_OMO_PERMISSION_PRESET` | read-only (in a production installation `zigmini setup` writes full-access) | The engine permission preset used when a session opens |
| `ZGW_OMO_TOKEN_FILE` | ~/.zigmini/secrets/omo-ws-token | Bridge token file |
| `ZGW_OMO_CWD` | $HOME | Host path where the engine works |
| `ZGW_TIMEZONE` | The Mac's system time zone (UTC if it can't be read) | Time zone for phone notice times, transcripts and scheduled runs, as an IANA name such as `Europe/Berlin` |
| `ZGW_STT_PROVIDER` | openai-compatible | STT provider adapter |
| `ZGW_STT_BASE_URL` | http://127.0.0.1:8787/v1 | STT server address |
| `ZGW_STT_LANGUAGE` | ko | Recognition language |
| `ZGW_APPROVAL_TIMEOUT_MS` | 600000 | Wait limit for live requests that name no deadline themselves. A request with its own deadline waits until that deadline. Expiry is not taken as a user rejection or approval |
| `ZGW_DATA_DIR` | ~/.zigmini/data | SQLite location |

The production values are in `~/.zigmini/config.env`, and the launchd agents read them when they start. A backup while running uses the gateway's own connection (SQLite `VACUUM INTO`). The update backs up the DB before it starts.

## Tests

```sh
bun install
bun run typecheck
bun test test/unit
```

senpi/omo contract tests (they start the real bridge and engine in a temporary folder with a fake model and no authentication, about 40 seconds):
```sh
bun run test:contract      # test/contract/*.contract.test.ts; listed timing-sensitive files run alone
bun run test:parked        # only the files of test/parked.json, which the other commands leave out
bun run test:all           # type check + unit + contract (both with the timing split)
```

When several workers run on the same computer, a Mac or a Windows PC, run heavy commands through the heavy slots (improvements 40 and 514; Windows since improvement 700). In this repository use `bun run heavy` (`host/heavy-slot.ts`). In any other project on an install, use `zigmini heavy <kind> -- <command>`. The kinds are `test`, `build`, `mutation`, `android` and `omo-check`. The gateway sets the total number of slots (see "Shared total" below). `test` may use every slot, `mutation` at most half of them (one at a total of 1), and `build`, `android` and `omo-check` one each. Heavy commands that the mutation run starts itself (for example an Android build in a guard) run inside its slot (bug 461). If the slots are full, the command waits and prints a wait line every 10 seconds: `Heavy slot wait: <kind>, position <N> (in use <used>/<total>, <reason>, expected start HH:MM)`, with `no estimate` when there's no expected time and `operator priority` when main put its work first. While the total is below the most this computer allows, `normal` gives way to `can grow back to 4` (improvement 993). If the computer lacks room for one more, it's `too little free memory to grow back to 4 yet` or `CPU too busy to grow back to 4 yet`. When more commands run than the total allows, the line adds `commands that already run go on to their end`. The cards on the web and in the app and `zigmini doctor` use the same words. A Korean install prints the same line in Korean.
```sh
bun run heavy test -- bun run test:all
bun run heavy mutation -- bun run test:mutation
bun run heavy test --clean-env -- bun run test:all
```
To run a command in the minimal environment of bug 97, put `--clean-env` after the kind. The slot first records the caller's session, then runs the command with only the variables that `cleanEnv` in `host/heavy-slot.ts` keeps, plus `ZGW_HEAVY_SLOT`. Tests don't get the variables of your session without it, either (bug 606): a variable that gives a test a value has to be in `TEST_INPUTS` (`test/fixtures/production-env.ts`). Do not put `env -i` in front of `bun run heavy`: it removes `PI_SESSION_FILE` before the slot reads it, so the command shows on no card (bug 558). Do not put `env -i` after `--` either: it removes `ZGW_HEAVY_SLOT`, so a nested heavy command waits for its own slot (bug 273).

`./android/build.sh` (apk, test, release, mutation, app-test, test-live) and the test runs of `./check-omo.sh` get a slot by themselves. The slot folder is `heavy-slots` under the runtime home (`src/runtime/paths.ts`: `ZIGMINI_HOME` → `ZGW_HOME` → `~/.zigmini`). A command that runs inside a slot gets `ZGW_HEAVY_SLOT=<종류>` (kind), and if it requests the same kind again, it does not take another slot (for example `bun run heavy omo-check -- ./check-omo.sh`). If a command inside a slot of another kind requests `mutation`, it doesn't wait: it ends at once with exit code 2 and prints the command to run instead (bug 608). Inside the outer slot the command would not count toward the mutation limit (half of the slots). For example, use `bun run heavy mutation -- ./android/build.sh mutation`, not `bun run heavy android -- ./android/build.sh mutation`. With `ZGW_HEAVY_SLOTS=off` or `CI=true`, it runs at once without a slot. The next request reclaims a slot held by a dead process. The slots do not send signals to processes.

Each slot also keeps `info.json`: the kind, the command (shortened, the home folder written as `~`), the start time, and the file name of the agent session that ran it (from `PI_SESSION_FILE`). When a sub-task (a session started by the task tool) ran it, `info.json` also keeps `root`, the id of the session at the top of that sub-task, from the first line of the sub-task's session file (bug 558). A waiting command keeps `.wait-<PID>.json` until it gets a slot or ends. The gateway reads the slot folder of its own runtime home every 2 seconds, read only, and shows a mark on the card of that session: a work slot, or under Zig for main (improvement 371). A command with `root` shows on the card of the work or main session whose session file has that id. A command without a matching session, for example one typed in a terminal, shows on no card. Slots taken by an older copy of `host/heavy-slot.ts` (PID only) still count but show on no card. Without a slot folder nothing new shows.

Every run in a slot has a time limit (improvement 638); with the switch off, `zigmini heavy` sets one only when you give `--limit`. The defaults are `test` 150 minutes, `mutation` 90, `android` 30 and `omo-check` 30: 1.5 times the longest normal run on 2026-12-18, at least 30 minutes, and for `mutation` at least the mutation runner's own 60-minute limit plus its engine build. `build` gets 60 minutes, because no build run has been measured yet. To give one command more time, put `--limit <minutes>` after the kind, for example `bun run heavy test --limit 200 --clean-env -- bun run test:all`. When a run passes its limit, the slot tool stops the command's whole process group (SIGTERM, then SIGKILL after 10 seconds), prints one line and exits with code 124. Windows has no process groups and no signal that asks a program to finish. There the slot tool and its command share a job object: a stop ends everything in it at once and nothing outside it, and Windows ends the command too when the slot tool itself is killed. An outer limit such as `perl -e 'alarm shift; exec @ARGV' 7000 ...` still works: the slot tool stops the command the same way and exits with code 142. SIGINT, SIGTERM and SIGHUP stop the command too. Each slot keeps `run.json` with the limit and the deadline. When a run that held a slot ends, the tool writes `.end-<start ms>-<PID>.json` in the slot folder (kind, command, session, start and end times, exit code, signal, whether it timed out, and the limit) and removes such records after 24 hours. A `./check-omo.sh` started on its own takes its slot without a limit or an end record; start it through `bun run heavy omo-check -- ./check-omo.sh` to get both.

The gateway work watcher reads these files. When a stopped work's session file has not changed for 10 minutes, a run of that work before its deadline, or its wait for a slot whose holders are before their deadlines, is normal. A run that ended with no session record for 10 minutes after it, a run or a blocking holder past its deadline, a progress report followed by an idle engine, or an engine that stays active with no heavy run for 150 minutes wakes main once, with the last record time, the slot state and the engine lifecycle in the alert. The design is in `docs/work-watcher-design.md` section 5.1.

A run in a slot also has a memory limit (improvement 991). It's stopped only when both of these are true:

- The command and its child processes use more than 75% of the computer's memory right now (18 GiB on a computer with 24).
- The computer is short of memory at that moment. The limits are the ones for memory and swap by which the gateway lowers the total (see "Shared total" below).

One of the two alone stops nothing. A stop works like the one of the time limit: it ends everything that command started and nothing else, so the commands beside it go on. The slot tool prints how much the command used and why it was stopped, and exits with code 122. The end record keeps the amount and the limit in `memory`. If the work doesn't go on, the alert to main says it too. A gateway from before improvement 991 skips an end record with `memory`.

To change the limit of one command, put `--memory-limit <GiB>` after the kind, for example `bun run heavy test --memory-limit 21 -- <command>`. With `--memory-limit off`, memory never stops it. With the switch off, `zigmini heavy` sets a limit only when you give this option. The memory of a virtual machine such as Docker isn't part of the command's memory, so a command that works there can't be stopped this way. A run that was stopped for its memory counts for the next start only until the command succeeds again. So the next run waits for a lot of free memory, and once it succeeds, the usual expectation is back.

Shared total (improvement 514): the gateway decides how many heavy commands may run at once. It takes each sample of the computer (every 15 seconds, see `GET /api/resources`) and writes the total, a reason, the most this computer allows (`ceiling`) and what keeps it from growing (`lacks`) to `heavy-slots/.capacity.json`. On Windows it asks the kernel (`src/runtime/windows-kernel.ts`), not PowerShell. Windows has no memory pressure level, so less than 2 GiB of available memory counts as pressure and less than 1 GiB as critical. Available is the smaller of the free memory and what Windows still promises to programs, and swap is the page file. Every slot tool from improvement 514 on reads that one file, whatever branch it runs from. The total stays between 1 and 8, and never above what the cores (3 per slot) and the free memory (4 GiB per slot) allow. It grows by one only after four good samples in a row (CPU under 60 % busy, no memory pressure, swap not growing), and only while a waiting command could start if the total were at its maximum. After a cut it grows back even while more commands run than the total allows; it doesn't wait for them to end (bug 989). With good samples it takes 3 minutes from 1 to 4. It shrinks by one at once when the CPU is over 90 % busy, memory runs low or comes under pressure, or swap grows. Under 28 GiB of free disk or with critically low memory it drops to 1. Under 15 GiB it drops to 0: no new command starts, and a command with no other heavy command running ends at once with exit code 5 (`HEAVY_DISK_BLOCKED`). A lower total only holds new commands. It never stops a running one. Without a fresh file (older than 60 seconds, or no gateway) a command uses 2. A file with newer rules than the slot tool ends the command with exit code 3 (`HEAVY_RULES_NEWER`); run it from the latest code. `zigmini doctor` shows the item `헤비슬롯` with the slots in use, the total and the reason, and warns when it uses the default 2.

The switch Heavy slot auto-sizing in the web settings turns this on or off. It's off on a new install, and on where the slot folder already exists. With the switch off, `zigmini heavy` runs the command at once, without a slot and without a default time limit (`--limit` and `--memory-limit` still work), and the gateway publishes no total. Commands that already wait when you turn it off keep waiting and start under the default total of 2. `bun run heavy` in this repository always takes a slot; with the switch off it uses the default 2.

To stop a command whose result you'll throw away, run `bun run heavy cancel [<pid>]` or `zigmini heavy cancel [<pid>]`. Without a pid it stops every heavy command of your own session, running or waiting, but none of other sessions of the same work. A command that ended before it read the cancel is reported as ended, with exit code 0. The command stops the way a SIGTERM stops it (exit code 143), prints `HEAVY_CANCELLED` and frees its slot. With a pid, a session can also stop a command of its sub-tasks, and a sub-task one of the other sub-tasks of the same work. A session of other work gets exit code 4. In a terminal outside any agent session, give the pid; there you can cancel any command. A command started by a slot tool from before improvement 514 doesn't react, and after 20 seconds cancel says so.

While a command runs inside a git worktree, the slot tool checks the tree every 30 seconds. When HEAD or a file outside `.omo/` changes, it marks the slot once (`input-changed.json`) and the card shows `input changed`. Nothing is stopped. You decide whether to cancel.

Order (improvement 596): waiting commands take free slots in request order. Commands that asked within the same second go by the creation time of their work. A sub-task counts as its root work, and a command outside any work comes after them. A command expected to take at most a quarter of the time of a command ahead of it goes first: 4 minutes before 60, but not 30 before 60. A long command is passed at most 4 times, and not at all once it has waited 60 minutes. The expected time comes from the median of the last runs of the same command (at least 2 of the last 5; for `mutation` one is enough). A `mutation` command without such a run gets the time in which 9 of 10 of the last 20 successful mutation runs ended. An expected time is never longer than the time limit of its kind (bug 908). Cards and the wait line show the position, the expected start and its basis. The order never raises the total or a kind's limit. While the total is below its maximum and the reason is `normal`, the expected start counts on the total growing back by one a minute (bug 992). If it doesn't grow by then, the time is worked out again. While the computer lacks the free memory or CPU to grow, the time is worked out with the total as it is.

Memory (improvement 741): the slot tool measures the memory and CPU of every run, child processes included, five times a second. It asks the kernel of macOS or Windows directly, so this costs little. On Windows the memory is the private memory of the processes (Commit size in the Task Manager). When the run ends, its line in `heavy-slots/.durations.jsonl` gets the most memory and the most CPU cores it used. The line holds a hash of the command, never its text or a path. A command that differs only in its worktree, its time limit or its temp folder counts as the same command. A temp script that a command runs is compared by a hash of its content, not by its name (bug 994). The same script in a new temp folder is the same command, and one changed letter makes it another. Temp files that a command only gets as arguments, such as a log or an output, aren't read. The temp folders are `/tmp` and `/var/folders` on a Mac, and `AppData\Local\Temp` and `Windows\Temp` on Windows. Another repository or another target file makes another command.

Before you run a command, look up its record with `bun run heavy check -- <command>` or `zigmini heavy check -- <command>`. The answer is `light`, `heavy` or `no record`, with the measured values and the time. The exit codes are 0, 1 and 3 in that order. `light` means at most 1 GiB of memory and 2 CPU cores, taken from the largest values of the last five successful runs of the past 7 days. A run that failed or was stopped never makes a command light. A command that does its work in Docker can't be measured, so it's always `heavy`. The limits are in `src/heavy-use.ts`.

A command starts beside others only when its memory fits. It needs 1.25 times the largest value above. From the free memory the tool takes away what the running commands may still use and 2 GiB that stay free. With no other heavy command running, a command starts whatever its size. While a running command uses more than it was counted with and more than 4 GiB, nothing new starts. A running command is stopped only when it passes the memory limit above (improvement 991).

The memory a command without a record needs to start comes from the records of that computer (improvement 969): the value that covers 90% of the commands of the same kind measured in the past 7 days. Each of them counts with 1.25 times its largest value, and with no less than 4 GiB if it worked in a virtual machine. With fewer than 20 measured commands it's 4 GiB. App commands (`android`) always need 4 GiB, whatever the records say. Their work runs in a virtual machine, so their own memory doesn't tell how much they use.

For its first 3 minutes, a command without a record keeps other commands without a record back. But if only one of them runs and its memory hasn't grown for 60 seconds, the next one starts without waiting for the 3 minutes (operator decision, 2026-12-31; from 2026-12-23 until then it was always 3 minutes). Only growth of more than 5% over the most it has used counts, so memory that goes up and down keeps nobody back. If it grows again within the 3 minutes, it keeps the next one back again; a command that started meanwhile goes on.

Only the second one starts early. The third starts once the first has run for 6 minutes and the second for 3, and each one after that takes 3 minutes more. That's the spacing they'd have if each had waited 3 minutes, and it keeps large commands that grow only after some minutes from piling up.

While it runs, a command without a record counts as 4 GiB for its first 3 minutes, even if its memory doesn't grow. Some commands do stand still for almost 2 minutes and then grow to 5 GiB. After 3 minutes it counts as 1.5 times the most it has used so far, and the tool reads that again before each start. A command with a record may start in those 3 minutes if it fits beside the 4 GiB and the 2 GiB that stay free.

A command that works in a virtual machine such as Docker counts as 4 GiB. The memory that the machine already uses is no longer part of the free memory. So the tool takes away only what the machine can still grow by, up to those 4 GiB (bug 910). On a Mac it knows from earlier runs which machine does the work of a command. When it doesn't know the machine or can't read its size, it takes away the full 4 GiB. On Windows it still always does.

A command that waits for memory lets others go first for 10 minutes. Then for 15 minutes it keeps back the commands behind it in the line, except for short ones that should end before the running commands. This repeats, and after 60 minutes it keeps them back until it starts. It never keeps back a command ahead of it. When there is room again, the first one in the line that fits starts first (bug 967). While its own kind has no free place it couldn't start anyway, so it keeps nothing back. That time still counts as waiting (bug 911). The wait line says why it waits (`a command without a record is being measured`, `needs 7.3 GiB of free memory`). With the switch off, `zigmini heavy` still measures and records each run; if there's no slot folder, it makes one with the switch off. On systems other than macOS and Windows nothing can be measured, so the answer is always `no record` and only the slot counts apply. Slot tools on branches from before improvement 741 ignore the memory rule until their branch merges the new dev.

To put a work first, tell main in the chat, for example "run the heavy commands of this work first". There's no button and no command for it. Main changes the order only when you asked for it in that turn. The change covers every heavy command of that work until the work ends or main clears it, and the cards show `operator priority`. It never stops a running command.

Limits that stay (bug 505): slot tools on branches from before improvement 514 ignore the shared total, the order and the operator's adjustment. They keep the old fixed total of 2 and can start beside new commands until their branch merges the new dev. Running `bun run test:all` and `bun run test:mutation` in the same worktree at the same time fails the tree check of `test:all`, because the mutation run writes its results into the tree. Set `ZGW_MUTATION_EVIDENCE_DIR` to a folder outside the worktree for the mutation run, or run the two one after the other.

| File | What it checks |
|---|---|
| `versions.contract.test.ts` | That the installed omo/senpi is the same as the version that last passed the contract tests (`compat.json`) |
| `senpi-rpc.contract.test.ts` | The RPC that the gateway uses: protocol/capabilities, `open_session` (reconnect attach, worker sessions), turn event shapes, `get_entries`, permission request cards, steer, abort |
| `omo-plugin.contract.test.ts` | The `omo --version` format, `--mode rpc --listen`, sharing of the global settings and separation of the gateway sessions, loading of the engine plugins and tools in RPC mode, notification events |

After you upgrade the engine or senpi, the `versions` test fails first. If all the rest of `bun run test:contract` passes, update the version in `src/engine/compat.json` in the same commit.

CI (`.github/workflows/ci.yml`) runs three jobs (`unit`, `contract`, `android`) at the same time on a dev→main PR, a `main` push and a manual run. The fourth job `mutation` runs only on a manual run. It does not run on a `dev` push (2026-10-13, step 2 of "Rules for changing main"). It uses no real model calls and no secret values.

| job | What it does |
|---|---|
| `unit` | `bun run typecheck`, the `npm pack --dry-run` file list check (`bun test test/unit/package-shape.test.ts`), `bun test test/unit` |
| `contract` | Installs the engine of `compat.json`, builds the same `<버전>-zgw` as production with `buildPatched` if there is a patch manifest, then runs `bun run test:contract` (fake model) with `ZGW_OMO_BIN` |
| `android` | `:core:test :app:testDebugUnitTest :app:assembleDebug` with the same JDK 17, SDK 36 and Gradle 8.14.5 as the Android build tool image. The local `./android/build.sh test` runs the same tasks (`test/unit/android-ci-parity.test.ts` checks that the two lists are the same) |
| `mutation` | `bun run test:mutation --all` (every mutation file) only on a manual run (`workflow_dispatch`) with the input `mutation` turned on. The seed `ZGW_MUTATION_SEED` is the first 8 hexadecimal characters of the commit SHA converted to decimal, so the same commit picks the same mutants. Limit 15 minutes. It is not a required job of the dev→main PR |

`android/build.sh test-live` (an integration test that starts the real engine and gateway), `test/runtime` and `test/e2e` are not in CI. Run them locally when necessary. `test/mutation` (mutation tests, `bun run test:mutation`) is not in `test:all` or in automatic CI. CI mutation is for manual runs only (to protect the free minutes). The rule of a local run before the dev merge (a new random seed) stays ([patch notes 44 and 47](patch-notes-next.md)). `test/unit/ci-workflow.test.ts` checks the triggers, the conditions and the time limit.

The runtime tests in `test/runtime` check the native receive contract of works and the inbox with the production engine build (`omo/current`). The commands and the results of 2026-10-04 are in `test/runtime/README.md`.

End-to-end check (approval and voice with a fake model):
```sh
bun test/fixtures/fake-model.ts                     # 가짜 OpenAI 호환 모델 (127.0.0.1:18994)
# omo 에이전트 폴더의 models.json/settings.json이 fake 제공자를 기본으로 쓰게 한 뒤 브리지(ZGW_OMO_AGENT_DIR로 지정)와 게이트웨이를 띄우고
ZGW_URL=http://127.0.0.1:8700 ZGW_VOICE_FILE=/path/to/voice.webm bun test/e2e/smoke.ts
```

(The first command starts a fake OpenAI-compatible model on 127.0.0.1:18994. Then make `models.json`/`settings.json` of the omo agent folder use the fake provider by default, start the bridge (set with `ZGW_OMO_AGENT_DIR`) and the gateway, and run the last command.)

## Merge turn and merge notices

When several works merge into the same target branch (usually `dev`) of one repository, the gateway sets the merge order (work 3680071a). The goal is to stop the waste of rerunning the full test (40 to 50 minutes) because another work merged first. Common rule 20 (id `9d27c4`) tells work sessions to follow these steps.

| Phase | Meaning | Order |
| --- | --- | --- |
| `merging` | Holds the merge turn | One work per repository and target |
| `ready` | Final test passed, only the merge is left | 1st |
| `final_test` | Final test running | 2nd (the work that entered the phase first goes first) |
| `preparing` | Still in development | 3rd (the work that claims first goes first) |

1. A work session calls `announce`, `claim`, `release`, `withdraw` and `status` with the `zgw_merge` tool. Repositories are told apart by their git common directory, so worktrees of one repository stand in one line.
2. `claim` is refused while another work holds the turn. A work that changes code is refused while a work in a higher phase is ahead of it. A documentation-only merge invalidates no other test, so it is granted at once. A work claims right before it merges, after its final test passed, so a `claim` made in `final_test` counts as `ready` (bug 611). A work may send `announce` (`ready`) and `claim` in one response, and the gateway may get them in either order; both orders give the same answer.
3. When a work enters `final_test` or `ready`, or first gets the turn, the gateway sends the other works of the line an "upcoming merge" notice (work name, branch, changed files, documentation only or not). After `release` (merged) it sends a "merged" notice with the commit.
4. A refused work waits for one signal: the "turn free" notice. Each time the line changes (`announce`, `claim`, `release`, `withdraw`, or the end of a work), the gateway sends it to each waiting work that a `claim` would now grant. A work gets it once, until a later `claim` of that work is refused again (bug 611). "Upcoming merge" and "merged" notices do not ask a work to claim.
5. A notice is an informational command that needs no report. After a notice, a completion report on an earlier command_seq still closes the work, and the work watcher does not wait for a report on the notice. Main can send its own instruction that needs no answer the same way: `zgw_work_send` with `no_report: true` (improvement 638, bug 639). The watcher and reconcile then judge the command before it; the instruction still counts as main's own command for the other rules. A notice also leaves the work's open inbox cards as they are: only an instruction from main or the operator marks a card "A new instruction was added after the question" and asks for a status check (bug 508).
6. When a work ends (completed, failed, cancelled), its entry leaves the line and its turn frees. Time alone never removes an entry.
7. Main sees the order and the waiting state in `merge_queue` of the `zgw_work_list` result. The queue lives in the gateway settings table (`merge.queue`), so it survives a gateway restart.

`zigmini merge-check --tested <tested commit> [--branch HEAD] [--target origin/dev] [--repo <dir>]` tells whether the tree to merge differs from the tested tree. It builds the tree to merge with `git merge-tree` and compares it with the tested tree. Use `--target origin/<target>`, for example `--target origin/dev`: works push to origin from their worktrees and nothing updates the shared repository's local `dev`, so it can be far behind. The command first runs `git fetch origin <target>` and compares with `origin/<target>`; a bare name such as `dev` is treated the same way when `origin/dev` exists, and a failed fetch is reported on stderr and the existing `origin/<target>` is used. The merge turn counts each branch's changed files and "documentation or version values only" against `origin/<target>` in the same way, with the same classification. The first line is `MERGE_CHECK_SUMMARY {...}`. Exit codes: 0 no new test run needed (same, or only documentation that no test reads and version values), 1 code changed, 2 argument or git error, 3 conflict (resolve it, then do the same as for 1), 4 documentation that a test reads changed (run only the printed commands), 5 only tests that the full test does not run changed, in `test/mutation/` or `test/engine-source/` (run only the printed commands, bug 774). Documentation means: top-level `*.md` files, every file under `docs/`, every file under `.omo/` (plans, notes, evidence), and `*.md` under `android/` and `host/`. Some tests read documentation (the command names in the README, the links between documents, the diagram format in `docs/`, the manuals). A repository lists these documentation tests in `test/doc-tests.json`: `tests` are the test files to run, and `untested` is the documentation that no test reads (a folder ends in `/`). The command reads this list from the tree to merge. When documentation outside `untested` changed, the verdict is `doc_tests`, the exit code is 4, and the command prints the `bun test <documentation tests>` command to run (seconds, bug 643). The unit test `test/unit/doc-tests.test.ts` checks that every code file whose text names a documentation path is a listed test or an exception with a reason. A repository without the file treats all documentation as read by no test, as before. A work that changed no code also checks its own change before the merge with `zigmini merge-check --tested origin/dev --target origin/dev`. Files under `src/`, `web/`, `assets/`, `test/` and `scripts/` are never documentation, even `.md` (the program or the tests read them). A documentation-only change still gets `zigmini scan` before a dev merge. Version values: a changed `package.json` (in any folder) counts like documentation when every changed line is its top-level `"version"` value and nothing else in the file differs. A changed `build.gradle` or `build.gradle.kts` counts like documentation when every changed line is a `versionCode` or `versionName` value. Any other changed line, or an added or deleted file, is code. The summary lists these files under `versions`, and the text lists them after "버전 값만 바뀐 파일:" (files with only version values changed). This way a release commit, which adds only version values and documentation, does not make works test the same code again.

## Finding the cause of a bug

Common rule 19 (id `5a3e7d` in `assets/agent/gateway-rules.md`) says: fix the cause, not only the symptom. Use this procedure when a problem repeats, comes back after a fix, or has only a guessed cause.

1. Follow the code flow from the start condition to the point where the failure is decided. Write each step as a file and line.
2. Compare the flow with a working baseline, such as the original version or the code before a patch. Find the exact point where the two flows differ.
3. If the gateway has no record of the failure, look in other records, such as the engine log or the system log. Find the real request, response or event.
4. Reproduce the failure with real data or the real input order. Show that the check fails before the fix and passes after the fix. If you cannot reproduce the failure, do not report it as fixed.
5. If an earlier fix touched the same problem, write down why it did not stop this case.
6. Report only proven facts as "confirmed". Mark everything else as a guess or as unknown.

Do not put personal values or quoted conversation text in the records of this procedure.

## Versions

The project uses semantic versioning (`MAJOR.MINOR.PATCH`), but keeps the unit of commits separate from the unit of release versions.

- Commit and push verified work often. Do not raise the version or add a tag automatically for each internal task or each document or test change.
- Raise MINOR when the CHANGELOG items of the shipped bundle have at least one new feature. Do not split the server, web and Android tasks of the same feature into different MINOR versions.
- Raise PATCH when the shipped bundle has only bug fixes.
- MAJOR is for changes that break the public contract. The operator decides MAJOR.
- Production deployment versions get a plain `-beta` with no number (for example `1.2.0-beta`). A number after beta (`-beta.N`) is no longer used (operator decision, 2026-11-20). The operator decides when to move to a final version (no `-beta`). Already published beta tags (`v0.7.0-beta`, `v0.7.0-beta.N`, `v0.8.0-beta.N`, `v1.1.0-beta.N` and others) and their releases are not rewritten.
- A release commit that changes the version includes the `package.json` change, gets a `v<버전>` tag and is pushed. Before the commit, check the existing versions and tags and the release scope. Don't check the CI result (stage 3 of "Rules for changing main").
- Each production deployment gets a new version by the rules above, and GitHub still gets a Pre-release. The procedure is "Version numbers for production deployments" in "Update procedure".

When you deploy a new Android APK, match `versionName` of that build to the release version and increase `versionCode`. Do not raise the app version only for unit tests or screen checks.

## Emergency recovery of an unconfirmed session close

The gateway automatically checks an unconfirmed session close again: at most three checks, five seconds apart,
with a ten-second limit per check. It also checks at startup. If the old session is absent, the gateway completes
the rotation. If the old session remains listed by its ID or path, the gateway cancels the rotation and resumes
that session. User messages stay queued until this check succeeds. Exhausted recovery produces a visible error;
`/api/health` reports `rotation.<conversation>.blockers` with `kind: "session_close_unknown"` and
`rotation.<conversation>.closeRecovery` with the retry state and attempt count.
Malformed unrelated entries in a valid session list do not block recovery: only a matching ID or path proves that
the target is still listed. A missing or invalid session list still fails closed.

The following database procedure is a **last resort**, not a routine rotation step. Run it from a separate operator
terminal: stopping the gateway and bridge also ends active engine works. Never open the live gateway database from
another process, including for a read-only query.

1. Stop the gateway and bridge with `zigmini stop`. Confirm both have stopped with `zigmini status`.
2. Back up the stopped database. Keep the backup until recovery is confirmed:
   ```sh
   db="$HOME/.zigmini/data/gateway.sqlite"
   backup="$HOME/.zigmini/data/backups/manual-close-unknown-$(date +%Y%m%dT%H%M%S).sqlite"
   mkdir -p "$(dirname "$backup")"
   sqlite3 "$db" ".backup '$backup'"
   sqlite3 "$backup" 'PRAGMA integrity_check;'
   ```
   Continue only if the backup check returns `ok`.
3. Inspect the affected conversation's latest uncertainty event while services remain stopped:
   ```sh
   sqlite3 "$db" "SELECT seq, conv, ts, data FROM events WHERE type = 'session.close.unknown' ORDER BY seq DESC LIMIT 10;"
   ```
   Confirm that the old native session has stopped before clearing its ownership guard. Record the exact event sequence.
4. Delete **only that event**. Replace `<confirmed-seq>` below with the sequence from step 3:
   ```sql
   DELETE FROM events WHERE seq = <confirmed-seq> AND type = 'session.close.unknown';
   ```
   Run this SQL with `sqlite3 "$db"`. Do not delete other history or all uncertainty events.
5. Start services with `zigmini start`. Check `zigmini status`, `/api/health`, and delivery of the queued messages.

Persistent terminal monitors no longer hold age, manual, or size rotation. Closing the old session stops its
monitors. The gateway does not transfer or re-arm them; keep long-lived monitoring in a separate OMO process.
A forced new session lists the stopped monitors in the handoff memo.

## Security notes

- The bridge opens only on `127.0.0.1`. Even so, other processes on this Mac can reach that port. The bridge token is the only access control, so keep the token file at 0600 and do not share it. The engine native RPC socket itself has no authentication on macOS, so let only the bridge use it.
- The gateway web port opens only on `127.0.0.1`. To use it from outside, open it with a method such as Tailscale Serve.
- **Mac-only actions.** Some requests are accepted only from the Mac itself: the request must come in on the trusted web listener with a loopback Host (`localhost`, `127.0.0.1` or `::1`), and when it carries browser headers (Origin, Referer or Sec-Fetch-Site) it must also pass the same owner check that tool permissions use. Local callers without browser headers (the CLI, `curl` on the Mac) stay allowed, so `zigmini update` keeps working. The Mac-only actions are: model account sign-in, keys and account changes, the update permission consent (`/api/update/consent`), the shared data format confirmation of an update (`confirmSchema`) and saving the external access choice (`POST /api/access`). A page opened through Tailscale Serve or your own domain (the remote front host) can't do any of them; in particular it can no longer answer the update consent. Answer it in the web page on the Mac, or run `zigmini consent` in the Mac terminal. For a new install without a browser, `zigmini setup --non-interactive` asks for the consent in the terminal.
- **Model account routes.** `/api/accounts` (Mac web, Mac-only: list, sign in, answer a sign-in prompt, cancel, the terminal sign-in command, key, remove, pin, order, test), `/api/app/accounts` (approved phone on the app port: view, sign in with copy code for Claude or the pasted address for ChatGPT, sign in again, cancel its own sign-in, pin and unpin, test an account, remove an account; a key only over Tailscale or your own domain, never with Home Wi-Fi only, also not on the encrypted port; no order and no removal of a key) and `GET /api/accounts/status` (every caller the host check admits, the remote front host included: state only). A device-code-only method is refused on every surface (`device_code_unsupported`) because the engine doesn't send its user code. One sign-in runs at a time (`login_in_progress`) and stops after 15 minutes. Answers are `no-store`; keys, codes and sign-in addresses never appear in the gateway log, published events or the database. Each account change writes one gateway log line without secrets. `/api/health` keeps `providers` and adds `accounts.ready`.
- **Usage and work detail routes.** `GET /api/usage` gives the subscription usage of the signed-in Claude and ChatGPT accounts, the same values as the chat command `/usage`. It gives an answer up to 10 minutes old again, because the providers refuse frequent looks; `/usage` always looks again. Accounts are numbered in the order of `auth.json`. The answer has slot names but no tokens, mail addresses or account ids. `GET /api/works/<id>` gives one work's start time, last activity, status reason and its 10 newest reports. Both only read, and work on the web port and for an approved phone on the app port.
- **Computer resources route.** `GET /api/resources` says what the computer uses (improvement 953): the CPU, the memory, the disk with zigmini's home, what all drives write per second, and the memory of this gateway's engines. The gateway measures the computer every 15 seconds, also with the heavy slots off, in one place (`src/host-resources.ts`); the heavy slots use the same samples. A value that can't be read is `null`, never 0 and never an older value, and so is everything once the last sample is more than a minute old. For the first 15 seconds after a start the CPU and the writes are `null`, because they need two samples. While an update hands the sessions over, two engines run and their memory is added up. On Linux nothing is measured. The route only reads, and works on the web port and for an approved phone on the app port. An older gateway answers 404.

  ```json
  {"at":"2026-12-31T01:00:15.000Z","cpu":{"share":0.25,"cores":10},"memory":{"usedBytes":17179869184,"totalBytes":25769803776},"disk":{"usedBytes":620000000000,"totalBytes":994662584320},"diskWrites":{"bytesPerSecond":2000},"engine":{"usedBytes":1288490188}}
  ```
- **Conversation routes of a work.** `GET /api/works/<id>/chat` gives the work's conversation from its end, and earlier parts with `before`. `POST /api/works/<id>/chat/messages` sends the user's text and pictures to that work. `POST /api/works/<id>/chat/stop` stops the answer being written (`answer`) or the whole work (`work`). Over the WebSocket a screen gets new rows and the to-do list only of the work it opened with `work.chat.open` and `work.todo.open`. A text that goes out passes the same message security check as the chat, and secrets and home paths are hidden in what comes back. The device checks are those of the chat too. The app has no screen for this yet.
- **Re-login notice.** When a provider needs a new sign-in (Claude `needs_sign_in`, a signed-out ChatGPT account or a rejected key), the web settings section "Model accounts" and the app's "Model accounts" button say so. A provider needs a new sign-in only when one of its accounts must sign in again and no other account of it can take a request; an account blocked beside a working one shows its block only on its own row, and `/api/health` `accounts.ready` stays true. The chat header shows no notice. The gateway checks again each time the engine becomes ready and after each account change.
- The gateway answers only under names this Mac already answers to: `localhost` and its other loopback addresses, this Mac's network addresses, its computer name, its Tailscale name, and the host of the address saved by `zigmini setup` (`access.json`). Any other name gets `forbidden_host`, even when it points to this Mac. There's one exception. When you choose a new domain on the web, the gateway asks itself one question through that domain before it saves it, and the ports for phones answer this question alone under a name they don't know yet. It carries a word made for that check. The word is worth nothing once it's answered or the check is over (5 seconds at most), so it does no harm in your proxy's log. Tailscale Serve works with no extra step. Another reverse proxy must reach the gateway under the `access.json` host, not under the computer name or one of this Mac's addresses. Agents can't open the gateway under the `access.json` host or the Tailscale name on any port, but under the computer name or an address they're only kept off the gateway's own ports.
- The gateway answers a web page only when the page is its own. A request or a web socket from a page of another site, or of another port on this computer, gets `forbidden_origin` on both ports, whatever the path. Another site can't show the gateway inside its own page either. Programs that aren't a browser (the app, the CLI, the agents' tools) work as before, and a link on another site still opens the gateway in a page of its own. A reverse proxy in front of the web page must pass on the address the browser used, in `Host` or in `X-Forwarded-Host`. Tailscale Serve works with no extra step.
- App connections use per-device pairing credentials, and revoking the permission also blocks the API and socket access of that device. The execution permission separately follows the engine session permission preset (production: full-access). A paired device has the same execution permission as the owner of the gateway.

### Scheduled run scripts

A scheduled run can hold a script. At the set time the gateway runs it with no person watching, as the Mac user the gateway runs as, with that user's file and network access. There's no sandbox: the operator chose not to isolate these scripts. Treat a schedule script like a cron job you wrote yourself, and keep it small.

Only the owner can create or change a schedule. The web settings check the same owner identity that tool permissions use; a local process that only reaches `127.0.0.1` is refused. Main can't save one on its own. It can only propose one, and the owner has to approve the "Make it a scheduled run?" confirm card, from the web or from an approved phone.

A schedule can also hold fixed text instead of a script. Text schedules run no process: the text itself becomes the work instruction.

A script starts with a short, fixed environment. It gets `HOME`, `PATH` (the gateway's value), `USER`, `LOGNAME`, `SHELL`, `LANG` and `TMPDIR`, which points at a private folder for that run. Every other gateway variable, including all `ZGW_*` and `ZIGMINI_*` settings, stays out. The gateway adds four of its own:

| Variable | Value |
| --- | --- |
| `ZGW_SCHEDULE_ID` | Id of the schedule |
| `ZGW_SCHEDULE_NAME` | Name of the schedule |
| `ZGW_SCHEDULE_DUE_AT` | Due time of this run |
| `ZGW_SCHEDULE_LAST_STARTED_AT` | Time of the last run that started a work, empty if none |

Standard input is closed, and the script runs in the schedule's work folder.

Limits:

| Item | Limit |
| --- | --- |
| Schedules | 50 |
| Script size | 16 KiB |
| Fixed text (no script) | 8000 characters |
| Script output | 16 KiB (more fails the run) |
| Standard error kept when the script exits with an error code | first 4 KiB |
| Script time | 5-600 s, default 60. On timeout the whole process group gets SIGTERM, then SIGKILL after 5 s |
| Work time | 10-1440 min, default 120, then one cooperative cancel |
| Scripts running at once | 4, shared by timer runs, run-now and test runs. Text schedules take no slot |
| Late window | 30 min. A run that is later than that is recorded as missed |

A run is skipped when the previous run of the same schedule hasn't finished, and when the output is empty or only spaces. A run cut off by a gateway stop isn't started again.

The gateway checks the script text for secrets when you save it and refuses to store one that holds a secret. At run time it checks the output the same way (and standard error too). If it finds one, the run fails, no work is made, and the notice and record list only the kinds and counts, never the values. Don't write secrets in the script. Read them when it runs, from a file only you can read or from the keychain:

```sh
token=$(security find-generic-password -s example-service -w)
curl -fsS -H "Authorization: Bearer $token" https://example.com/api/new-items
```

Each run writes the script into a fresh temp folder (mode 0700). The folder is removed after every run, whether it worked, failed or timed out.

Schedule times use the gateway time zone: `ZGW_TIMEZONE` when it's set, otherwise the Mac's system time zone, otherwise UTC (see [Configuration](#configuration-environment-variables)).

## Reporting problems and contributing

- Report bugs and suggest improvements in [GitHub Issues](https://github.com/owen-ever/zigmini/issues).
- For an installation problem, add what `zigmini doctor` prints. Remove tokens, home folder paths and other private values first.
- Report a security problem there too, with a short description. Issues are public, and this repository has no private reporting channel. Leave out exploit details, tokens and other secret values.
- For code changes, this guide describes the branches, the tests and the release steps.

## Documentation languages

- The user and public documents have an English default file and a Korean file in the same folder: `README.md` and `README.ko.md`, `docs/setup.md` and `docs/setup.ko.md`, `docs/operator.md` and `docs/operator.ko.md`, `docs/second-mac-check.md` and `docs/second-mac-check.ko.md`, `android/README.md` and `android/README.ko.md`. The first line of each file links to the other language.
- A commit that changes one of these documents changes the English file and the Korean file together in the same commit.
- `CHANGELOG.md`, the agent rules (`AGENTS.md`, `assets/agent/gateway-rules.md`), the internal records (`docs/patch-notes-next.md`, `docs/open-issues.md`, the design documents) and `host/omo-check/patches/README.md` have only one file.
- The npm package contains `README.md` (shown on the npm page) and `README.ko.md`. The other Korean files are not in the package, like their English files.
