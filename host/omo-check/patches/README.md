# Gateway OMO patches

From OMO 5.1.188 on, the gateway changes the engine's TypeScript source; see [`../source/README.md`](../source/README.md). The patches and
manifests in this folder change the built files of the versions up to 5.1.79. They stay for a way back to 5.1.79 and as the history of each
change. The tests this file names for them checked those built files. The ones that have no subject in the new engine left the repository with
the move to 5.1.188; they are in the Git history. Their successors are in `test/engine-source/`.

## Adding a model (up to 5.1.79)

From 5.1.188 on, take the newest upstream engine that has the model. Its model list, prompts and sub task tables are used as they are
(operator decision, 2026-12-23).

Registering a model is not enough: sub tasks take their model from a built-in table, not from the parent (improvement 687).
The sections of improvements 681, 682 and 687 below are the examples.

1. Catalog: add the entry to pi-ai `providers/data/<provider>.json`, right after the older model of the family.
2. Prompt: add the model to the markers of its preset in senpi `prompt-preset/matchers.js`.
3. Forced tool choice: check the provider's rule and pi-ai `utils/prompt-cache-ttl.js`.
4. Fallback: check whether the older model has a chain in senpi `retry-fallback/settings.js`.
5. Category table: put the model directly before the older one in all four bundles, keep the older one as the next model, and move
   the category default when it names the older one. To leave a model out on purpose, name it with the reason in `LEFT_OUT` of
   `test/unit/engine-5179-category-models.guards.ts`; that guard fails for a registered model that is in neither place.
6. Start check: the engine refuses a sub task whose model is not in `$SENPI_BIN --list-models`, whatever the table says. The guard in
   `test/unit/engine-5179-child-engine.guards.ts` fails for a registered model that is not in that list.
7. Real check: run `omo doctor --models` before and after, then start one real sub task per changed category and read the model that
   answered in its transcript. `omo doctor --models` alone is not enough: it does not run the start check.

## OMO 5.1.79 revision 24: an update takes running work with it (bugs 704 and 448, work 704112bc)

Revision 24 (`5.1.79-zgw.24`) adds three patches after `omo-5.1.79-child-engine.patch`, and bugs 711 and 746 (both below) one more each; the manifest lists 54 patches and 206 files. Every
`originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all patches. The isolation candidate fixture lists the
five patches last, too, and `test/unit/engine-compaction-original-package.guards.ts` pins revision 24 and their bytes. The first
update that starts on revision 24 is the first one that works this way: the old engine is the one that gives its sessions up.

### `omo-5.1.79-update-background.patch` (bug 704)

- Why: a drain parked a session only after its whole turn. A long turn stayed on the old engine for 26 minutes in one update, and the old
  generation blocked the next update for that time. When the turn was over, the park cancelled the session's eval cells and commands. The
  notice of a cancelled cell then started a turn in the closing session: three to five model answers ran and none reached the session file.
- Step boundary: `requestStepHandoff()` (`core/agent-session.js`) ends the run in `finishTurn`, once an answer and the results of its tool
  calls are recorded. A foreground eval cell detaches, as it does for steering. The next engine continues from a durable
  `zgw:engine-handoff` notice. It says that the engine was updated, or what was cut: a step may take 10 minutes, a cell may go on for 2
  minutes after the turn. A call that still waited for its permission is named as not run, so the model can make it again.
- Closing: `beginClose()` runs before `session_shutdown`. From then on no automatic message starts a turn. It stays in custody, and the
  reopened session delivers it.
- One session first: the RPC command and capability `zgw_handoff_session` moves a single session, so the gateway can move main and check
  it before the drain (SIGUSR1) asks every other session. The drain no longer writes the `unattended` hold.
- Open: a turn that an open itself starts asks the model only after the host answered the open. Before, the turn's own calls back to the
  gateway were refused with `unknown_session` for as long as the turn ran.
- Session handles carry their host's instance (`rpc-<13 characters>-<n>`). Two engines ran side by side and both called their first session
  `rpc-1`, and the gateway mixed them up.
- `SENPI_STEP_HANDOFF_WAIT_MS` and `SENPI_STEP_HANDOFF_CELL_WAIT_MS` shorten the two limits in tests.

### `omo-5.1.79-run-resume-repeat.patch` (bug 448)

- Why (CONFIRMED by reproduction): the parent asks a paused child to resume and waits 30 seconds for the answer. The child released its
  hold at once but answered only when its next turn started, and a compaction came first. The parent gave up, and every retry was refused
  as `not_held`, so its record of the child stayed `paused` for good. The first failure of the incident on 2026-11-26 is not known.
- `core/run-holds.js` remembers the release it made. The same parent asking for the same pause gets the same answer again; a newer pause,
  another parent or a Stop since then does not. `resumeForRun` answers within 10 seconds, and a repeat joins the turn that is starting.
  `omo-task.js` takes a release without a turn id as a release.
- `core/agent-abort-provenance.js`: a Stop that came just after a run had ended also marked the next run as aborted by the user. A child
  that finished normally after its pause was then recorded as `interrupted`, and its answer never reached the parent. The mark now stays
  with the run it belongs to.

### `omo-5.1.79-command-keeper.patch` (bug 704)

- Why: a shell command cannot move between processes. When its engine ended, it was killed, and a test run of an hour started over.
- The gateway loads a client at `globalThis[Symbol.for("zgw.commandKeeper")]` (`src/keeper/client.ts`). `terminal/manager.js` starts shell
  commands of the kind `bash` there, in a process of their own that owns the pseudo-terminal. Environment, folder, size, umask, time limit
  and output are those of a command the engine starts itself. Without a client, or when the keeper cannot start, the command runs in the
  engine as before.
- Only a session that goes to another engine leaves its commands running (`session.handedOver`). Close, cancel, Stop, `kill_bash` and the
  end of the engine stop them as before. The terminal manifest keeps the socket and the token of the command, and the next engine attaches
  under the same `bash_N`, gets the output kept so far, and reports the exit as usual. A new engine counts its ids from 1 again, so it
  holds the ids of all background commands and takes the commands back before it starts the watches, which need two seconds to settle (bug
  747): a watch took the id, and the command replaced it later. The session opens after its commands are back; it does not wait for the
  watches. The commands are recorded after the watches, because a record is written at once. A command whose keeper gives no answer within
  10 seconds is told as gone only when its process is; otherwise the work learns that it may still run and must not be started again.
- `core/session-spawn-attestation.js`: the proof which session started a process names the keeper as the parent, so `session-of-pid`
  still answers.
- Not kept: a watch (it starts again by itself) and a command of a registered agent under `sandbox-exec`. The engine that prepared such a
  launch also releases it, so it is cut and the agent is told.

Guards: `test/unit/engine-5179-update-background.guards.ts`, `engine-5179-run-resume-repeat.guards.ts` and
`engine-5179-command-keeper.guards.ts` with their mutation suites. End to end: `test/contract/update-step-handoff`, `update-background`,
`update-command-keeper` and `handoff-paused-child`.

## OMO 5.1.79 revision 24, bug 711: a message to a running sub task arrives at its next step (bug 711, work 825a0080)

Revision 24 also adds `omo-5.1.79-task-send-lane.patch` after the three of bugs 704 and 448. The two changes ship in one revision and stay separate commits: without bug 711, leave out this patch and its files. The patch changes `omo-task.js` and senpi's `modes/rpc/client-input-handler.js` and `modes/rpc/rpc-client.js` (the last one is new
in the manifest). The isolation candidate fixture lists it last, too.

- Why: a session has two queues for messages that come while it works. The model reads `steer` after every step and `followUp` only when it
  has nothing left to do. `sendToTask` in `omo-task.js` used `followUp` when its caller named no queue, and the `send` of the workflow tool and of
  an `agent()` handle named none. A "stop" for a running sub task arrived after its last answer, up to 48 minutes late, while the workflow tool
  answered "steer". CONFIRMED by reproduction with a child of three steps: the message was part of request 5, the final answer was request 4.
  Stock 5.1.79 and 5.1.164 have the same code, so this patch has to move along with every engine update until upstream changes it.
- Rule now: every caller names the queue, and a call without one throws. The workflow tool and the handle name `steer`, as `task_send` and team
  messages already did. A workpool that wakes a resting worker names `followUp` on purpose: an item must not enter a job that still runs.
- A child that has just finished: between its last answer and the moment the parent records the end, the parent still sends as if the child
  ran. The host parks a plain `steer` to a session at rest until its next prompt, and a finished child gets none. `followUp` started a turn
  there, so changing only the queue would have lost messages in that gap, as `task_send` could until now. The parent now sends `steer` with
  `whenIdle: "start"`: the host starts a turn when the session is at rest and queues the message otherwise. A child inside the parent's
  process follows the same rule in `omo-task.js`. CONFIRMED by code flow; the gap is too short to hit on purpose, so the guards cover it.
- A child that compacts: with `whenIdle: "start"` the host took the path of a prompt, which answers only after a compaction. While the session
  compacts, `client-input-handler.js` now queues the message at once, as it does for a plain `steer`.
- A child whose connection was lost: the send that reconnects to a running child always used `followUp`. It uses the named queue now, so this
  also reaches `task_send` to a child whose parent session closed.
- Answer: the host says for every message whether it started a turn or waits in the queue. The task tools dropped that. They keep it now, and
  the workflow tool, the handle and `task_send` say "queued, its model has not read it yet" until the child has the message. Nothing answers
  "delivered" any more: a send returns before the model's next step. The workflow tool's details carry `delivery: "queued"` without a
  `queue_position` for this case, with one while the child has not started yet.
- Different for `task_send`: a message that is a command of an extension (`/name`) runs in the child, as it already did for the workflow tool.
  Before, the child refused it while it worked.
- Kept: a message that an older engine stored for a child keeps the queue it was stored with.
- Porting: every change is a `@@ replace @@` block that is found by its text. The names in `omo-task.js` are minified and change with each
  engine version. Look for `sendToTask({` (each call has to name `deliverAs`), `deliverAs??"followUp"`, `"steer"===o?await`, the reconnect
  branch with `"rpc_detached"===o.residency_state`, and the three answers (`Delivered the message`, `Delivered to`, `eval_handle_send_refused`).
  The names the guards call are in `EXPORTS` of `test/unit/engine-5179-task-send-lane.guards.ts`.

Guards: `test/unit/engine-5179-task-send-lane.guards.ts` runs the bundle's own functions and the host's side, and its mutation suite kills
seeded mutants of the added lines. End to end on a real engine: `test/contract/dag-send-steer.contract.test.ts` sends to running children of
both kinds of process, and to children that finished, compact, or run on after their parent session closed.

## OMO 5.1.79 revision 24, bug 746: one binding per session

`omo-5.1.79-one-binding.patch` is the last patch. It changes one file, `modes/rpc/session-router-open.js`. An open looked for the session's
binding, made one when there was none, and stored it only when it was ready, about a second later. An engine
reopens the sessions that its socket has park records of. An update left such records in its slot, so the engine that started there at a later
update opened a session by itself while the gateway opened the same one, and both made a binding: `session_start` ran twice in one process, and the first
binding stayed subscribed although nothing referred to it any more. The second start gave the admission barrier of `omo-task.js` a new
credential, the parent's Resume that was still running lost its permission, and the sub task stayed paused for good.

Now an open that finds a binding being made waits for it. When making it fails, the session is closed, and the open that waited fails with the
same error; the next open starts over. Revision 23 has the same fault. The bridge also drops the old records now (`src/engine/left-parks.ts`, bug
704), so an update no longer brings the two opens together. The guards run the engine's own `open`
(`test/unit/engine-5179-one-binding.guards.ts`).

## OMO 5.1.79 revision 23: sub tasks run on Claude Opus 5.6 and Sonnet 5.6 (improvement 687, work 9f98efb3)

Revision 23 is not deployed yet, and the patches that ship in one deployment share one revision, so three patches join it. They come last,
after the patches of bugs 677 and 678; the manifest now lists 49 patches and 190 files.
`omo-5.1.79-category-models.patch` changes four plugin bundles: `omo-ai/plugin/extensions/omo.js` and `omo-task.js`, which earlier
patches already change, and `omo-memory-palace.js` and `omo-ai/plugin/runtime/category-coverage/index.js`, which are new in the manifest.
`omo-5.1.79-table-model-missing.patch` follows it and changes `omo-task.js` again and six senpi files (below); three of them,
`core/agent-session-runtime.js`, `modes/rpc/session-registry-types.js` and `modes/rpc/method-classes-schema-fields.js`, are new in the
manifest. `omo-5.1.79-child-engine.patch` changes the launcher's `omo-ai/bin/lib/engine-environment.js`, also new in the manifest. Every
`originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all patches, re-derived from stock with the
repository's own `applyPatch`. The isolation candidate fixture lists the three patches last, too.

- Why: a sub task does not take its parent's model. The engine picks it from a built-in table that maps a category (or a reviewer or
  search agent) to models in order. The opus-5-6 and sonnet-5-6 patches registered the models and left the table alone, so every sub
  task stayed on 5.5.
- Table: before each Opus 5.5 entry comes the same entry with `claude-opus-5-6`, and before each Sonnet 5.5 entry the same entry with
  `claude-sonnet-5-6`. Providers and thinking level are those of the 5.5 entry, which stays as the next model. Haiku, Fable and the
  models of other vendors keep their places.
- Defaults: `unspecified-high` and `unspecified-low` also carry one default model each, and the resolver tries it before the table. An
  install with an Anthropic API key matches that default, so with the table alone it would stay on 5.5. Both defaults move to 5.6.
- What each file does with the table (CONFIRMED by code flow): `omo-task.js` picks the model of a sub task, `omo.js` decides which
  categories are available and picks the model of background memory work, `omo-memory-palace.js` picks the model that answers a question
  about a person, and `category-coverage/index.js` answers `omo doctor --models`. Memory work and those questions use the category `quick`
  by default (Haiku), so their model does not change unless the user configured another category.
- Files left stock: `omo-device-account.js`, `omo-device-service.js`, `omo-feedback.js`, `omo-init-deep-advisor.js`,
  `omo-side-panel.js`, `omo-telemetry-otlp.js` and `omo-wake.js` also hold `claude-opus-5-5` and the category names. CONFIRMED by a
  trace of every reference in the 5.1.79-zgw.22 files: they hold the category definitions but no table of models in order, and the
  objects built from the default models are never assigned or read. Only the category names are read, for the list of names the usage
  statistics may carry.
- Usage statistics: the model lists in these bundles and in `telemetry-schema.json` refuse nothing. `omo.js` (`g_`) and
  `omo-telemetry-otlp.js` (`g_`) send an unknown model name as `custom`, and the `cat_*` values of the `category_config` event go through
  the same functions. So the lists stay stock.
- Unchanged on purpose: the model a new main session starts with (model profile `daily-normal`, Opus 5.5) and the recommended models.
- A model the user wrote for a category in `omo.json` still comes first.

### Start check: the engine's child processes run the patched engine (`omo-5.1.79-child-engine.patch`)

- Why: before a sub task starts in its own process, `omo-task.js` runs `$SENPI_BIN --list-models` and refuses a model that is not in the
  output (`model_not_in_child_profile`), then takes the next model. The launcher set `SENPI_BIN` to the npm `senpi` shim, which starts
  `dist/bundle/cli.js`. The gateway's patches are in the unbundled files, so that list had no 5.6. CONFIRMED on the task tool with the
  table already patched: the record said `requested_model` Opus 5.6, one refusal, and `resolved_model` Opus 5.5.
- Rule now: `SENPI_BIN` is `dist/cli.js`, the file `package-paths.js` already starts as the engine (`omo-5.1.79-provider-port.patch`). A
  bare `senpi` found through PATH is still the npm shim.
- Who reads `SENPI_BIN` (CONFIRMED by code flow): normal sub tasks run on the task host, which starts the unbundled `dist/cli-main.js`,
  so for them only the start check changes. These ran the bundle without the gateway's patches until now and run the patched engine
  from here on: a sub task without a task host (`process_runner: "child-process"`, or a host that cannot start), memory reflection and
  dream and the check of their models (`omo.js`), the answer to a question about a person (`omo-memory-palace.js`), and the
  `host ensure` of a thread wake (`omo-wake.js`). New for them are the account, fallback and compaction patches, the tool
  permission checks of registered agents, and the 5.6 models. The git security guard and the memory store do not depend on the CLI.
- Not changed: `senpi` or `pi` typed by name in a session's terminal still starts the npm bundle, since the engine's `.bin` folder is
  first in PATH.
- Start time in an isolated home, `--list-models`: about 3.7 s through the bundle, 1.0 to 1.3 s through `dist/cli.js`.
- The same refusal is in revision 22 (2.7.0-beta) for a user who writes `anthropic/claude-opus-5-6` for a category in `omo.json`:
  CONFIRMED with the revision 22 patches, the sub task failed before any request ("The task child cannot serve this model"). Opus 5.6
  named in a task call for the `explore` agent worked there, since that agent runs inside the parent's process, without the start check.

### No such model: a model the table picked hands over to the next one (`omo-5.1.79-table-model-missing.patch`)

- Why: a model list can offer 5.6 while the provider answers "no such model" (HTTP 404 `not_found_error`; `model_not_found` from Claude
  Code on the subscription lane). An engine session never falls back on that answer: another model would answer a request the caller did
  not make (senpi#4282, `retry-fallback/model-config-error.js`). A normal sub task survives it, because the task tool starts a child that
  failed before its first tool call again on the next model. The task tool leaves out the workers of a workpool. With 5.6 first in the
  table, a workpool of an account without 5.6 would lose items that worked on 5.5 before. CONFIRMED on the real tools with a local fake
  provider: without this patch the worker asked 5.6 once and stopped, with it the worker asked 5.6, then 5.5 answered.
- Rule now: the engine's reason does not hold for a model nobody asked for, so a session whose model came from the engine's own category
  or agent table hands over to the next model in its chain. This also saves a normal sub task the second start. A session on a model the
  user wrote in `omo.json` or named in a task call still ends with the error, and so does every session that is not a sub task (main,
  works), since nothing names a table model there.
- What follows such an error for a model the user wrote is stock and stays: when a category model written in `omo.json` is itself in the
  category's table, the task tool goes on with the models after it; any other one, and a model named in a task call, has none after it,
  so that task fails. CONFIRMED on revision 22 and on this revision.
- How: `omo-task.js` marks the table's models in its resolvers (`table: true` on the task record's model entries), and the policy it
  gives the child names them (`open_session.retryFallback.tableModels`, also for `set_retry_fallback` and a child inside the parent's
  process). The host checks and keeps the list (`rpc-input-validation.js`, `method-classes-schema-fields.js`,
  `session-registry-types.js`, `agent-session-runtime.js`), `retry-fallback/settings.js` resolves it, and `agent-session.js`
  `_isHardErrorFallbackEligible` lets a named model through. The list is optional: a task record or an opener without it keeps the old rule.
- Unchanged: 403 `permission_error` already handed over. HTTP 400 `invalid_request_error` on the Anthropic API key lane still does not,
  since the engine reads it as a fault of the request, not of the model (senpi#3727).
- NOT CHECKED: which of these answers a real account without 5.6 gets.
- The `agent-session.js` change is a `@@ replace @@` block, so it does not depend on the line numbers of other patches of that file.

Guards: `test/unit/engine-5179-category-models.guards.ts` compares the tables of the four patched bundles with the stock ones and runs
the resolver behind `omo doctor --models`; its recurrence guard fails for any model a patch registers without a table entry.
`test/unit/engine-5179-table-model-missing.guards.ts` runs the patched resolvers, task record reader, host checks and session decision.
`test/unit/engine-5179-child-engine.guards.ts` compares `SENPI_BIN` with the engine's own CLI and runs its model list.
The three `test/mutation/` files of the same names kill seeded mutants of the added lines.
`test/contract/category-models.contract.test.ts` starts real sub tasks and a workpool worker on the engine host, checks the models each one
asked for, and reopens a task record without the mark. A local fake provider answers, also for the real Claude Code of the subscription
lane; any request to another host is refused and fails the test.
`test/unit/engine-compaction-original-package.guards.ts` pins the bytes of the three patches.
## OMO 5.1.79 revision 23, third patch: bought Claude extra usage lifts a usage-limit block, and a gateway message gets the account pool's recheck (bug 678, work 3ce20281)

Revision 23 (not yet deployed) also carries `omo-5.1.79-extra-usage-release.patch`, after `omo-5.1.79-cli-login-url.patch` (section
below); no two of the unreleased patches up to this one touch a file in common
(`omo-5.1.79-table-model-missing.patch` of improvement 687 comes later and also changes `core/agent-session.js`). It changes five files of `core/subscription-limits/` (`usage-endpoints.js`,
`usage-poller.js`, `usage-cache.js`, `limit-store.js`, `usage-capacity.js`; all five are new in the manifest, which now lists 184
files) and two marking statements of `core/agent-session.js`. Every `originalSha256` is the stock 5.1.79 file and every
`patchedSha256` the file after all 46 patches, re-derived from stock with the repository's own `applyPatch` (the agent-session.js
replay through revision 21 reproduces its revision 21 hash). The isolation candidate fixture lists the patch after
`omo-5.1.79-cli-login-url.patch`. Revision 22 shipped in 2.7.0-beta without it.

- Incident (2026-12-21 KST, the operator's other Mac): all three Claude accounts held usage-limit blocks for up to a day. The
  operator bought extra usage and sent a message; the engine answered "All Claude accounts ... are currently blocked" and "No
  request was sent: the account pool refused it locally". Evidence: `.omo/evidence/bug678-account-block-3ce20281/`.
- Cause A (CONFIRMED by code flow and an engine-module reproduction): a confirmed usage limit blocks the account until its
  reset (`anthropic-subscription/failover.js`). Only two things lift it earlier: a usage reading after the block in which every
  window is under 100% (`affinity.js` `isLimitLiftedEarly`, `usage-capacity.js`), and one recheck per person's turn while no
  reading came after the block (`limit-recheck.js`). The poller reads every 5 minutes but keeps only the windows; it drops the
  body's `extra_usage` (`usage-endpoints.js` `claudeWindowsFromUsage`), whose `is_enabled` is false while extra usage cannot
  cover sends (Claude Agent SDK `sdk.d.ts`). After the purchase the 5-hour window still read 100%, so neither path lifted the
  block. Upstream's own remedy is the terminal command `/claude-account unblock` (`account-management.js`), which the gateway's
  web and app cannot run.
- Cause B (CONFIRMED the same way): the pool's recheck opens only on a person's turn, and the engine marks a turn as a person's
  only for attribution `user` (`agent-session.js` `markInputTurnOrigin`, `turn-origin.js` `currentPersonTurn`). The gateway's
  connection never declares `interactive_user`; the bug 354 patch let its original input recheck four session holds, not this
  mark.
- Fix A: a usage reading keeps `extraUsage: { enabled }` when the body holds the boolean `extra_usage.is_enabled`, and the poller
  adds `since`, the time the account's extra usage took that state (kept while the state stays, through a failed poll, and in the
  shared cache for other processes). `usageShowsCapacity` also answers yes when extra usage is on and took that state after
  `since` (the block's or the session hold's time). A block stored while extra usage was already on stays, so an account that
  extra usage could not cover does not get a request every poll. A body without the boolean keeps the old behavior.
- Fix B: both marking statements (a prompt and a queued input) use the bug 354 helper `rechecksHeldAccount`, so the operator's
  gateway message and a work's start or instruction open a person's turn for the pool. An automated input (a watcher status
  request, a merge notice) has no original input and keeps the refusal; nothing repeats on its own.
- Known limit: the first reading with the flag (after the update, or after a reading without it) starts `since` at that reading.
  A block stored before it while extra usage was already on can get one request then; a refusal blocks again with a newer time
  that no later reading lifts.
- Tested with fake endpoint bodies, fake accounts and a fixed clock only, never with a real Claude account.

Guards: `test/unit/engine-5179-extra-usage-release.guards.ts` runs the patched subscription-limits modules (usage read, poller
with its cache file, limit store, isolate mirror, capacity rule) and the patched marking statements with the engine's own
`turn-origin.js`, `limit-recheck.js` and account pool. `test/mutation/engine-5179-extra-usage-release.test.ts` kills seeded
mutants of the added code lines. `test/unit/engine-compaction-original-package.guards.ts` pins revision 22 and the new patch's
bytes.

## OMO 5.1.79 revision 23, second patch: a Claude CLI sign-in reads the copy-code address on the line after "visit:" (bug 677, work cbb15527)

Revision 23 (`5.1.79-zgw.23`) also carries `omo-5.1.79-cli-login-url.patch`: the patches that ship in one deployment share one
revision. It comes after `omo-5.1.79-sonnet-5-6.patch`; the 44 patches before it are unchanged. Revision 22 shipped in 2.7.0-beta,
and the installer reuses an existing candidate folder of the same build id after only checking its hashes
(`src/engine/install.ts` `buildPatched`), so this patch could not join revision 22. The patch changes the reader
`MANUAL_URL_LINE` in `core/extensions/builtin/anthropic-subscription/claude-cli-auth.js` (one unified hunk); the manifest lists 179
files (that file is new). Every `originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all 45 patches,
re-derived from stock with the repository's own `applyPatch`. The isolation candidate fixture lists the patch after
`omo-5.1.79-sonnet-5-6.patch`.

The same reader also sits in `bundle/chunks/chunk-FRUDQUE5.js`, which stays stock, as the Opus 5.6 patch below leaves the bundles:
the gateway launcher always runs the unbundled `dist/cli.js` (`package-paths.js` in `omo-5.1.79-provider-port.patch`), so the
bundle chunk is never loaded, and that chunk also holds a ChatGPT catalog that `test/unit/engine-5179-terra.guards.ts` binds to the
stock bytes. The contract run below proves the unbundled file is the one that reads the CLI output: with the chunk stock, the
2.1.351 output reaches the address and the code question.

- Incident (2026-12-22 09:37 KST): "sign in again" of a Claude account from the app stayed at "starting" with no address and no
  code question; the Mac web's "Copy code login (headless)" did the same. Evidence: `.omo/evidence/bug-677-ea12a256/`.
- Cause (CONFIRMED by an isolated reproduction and by running the CLI directly, work ea12a256): the engine sends the copy-code
  address and the code question only after `MANUAL_URL_LINE` matches the CLI's output. The stock reader takes the address only on the
  `If the browser didn't open, visit:` line. Claude Code 2.1.351 prints it on the next line; the engine's bundled 2.1.321 prints it
  on the same line. The engine runs the `claude` on PATH when it is newer than the bundled one (`executable.js`), and this Mac's
  bridge PATH has 2.1.351 first. The gateway always picks copy code for the app, so the app had no way through.
- Fix: any whitespace, line breaks included, may stand between `visit:` and the address (`visit:\s*(https:\/\/\S+)\r?\n`). This is
  the reader of npm `@code-yeongyu/senpi` 2026.12.19-12 (used by omo-ai 5.1.164). The address must still end its line, and only
  Claude's own sign-in hosts are passed on (`isClaudeSignInUrl`, unchanged).

Guards: `test/unit/engine-5179-cli-login-url.guards.ts` runs the patched `claude-cli-auth.js` against a fake CLI
(`test/fixtures/fake-claude-cli.ts`) that prints the output of 2.1.321, of 2.1.351 and of 2.1.351 with CRLF line ends, and a full
copy-code sign-in that pastes a code.
`test/contract/accounts-relogin.contract.test.ts` runs the whole engine's RPC re-login with that fake CLI as
`CLAUDE_CODE_EXECUTABLE`, through copy code and browser, to the address and the code question. `test/mutation/engine-5179-cli-login-url.test.ts`
kills seeded mutants of the added reader line. `test/unit/engine-compaction-original-package.guards.ts` pins revision 23 and
the new patch's bytes.

## OMO 5.1.79 revision 23: Claude Sonnet 5.6 (improvement 682, work 25530134)

Revision 23 builds `5.1.79-zgw.23` from the same pins. Revision 22 shipped in 2.7.0-beta, so this patch takes a new revision: an
install that already has `5.1.79-zgw.22` reuses that folder after a hash check only (`src/engine/install.ts` `buildPatched`), and
new bytes under the old number would stop its next update with `engine_hash_mismatch`. The 43 revision 22 patches are unchanged
and come first; `omo-5.1.79-sonnet-5-6.patch` follows them (the bug 677 patch above comes after it). It changes three files that `omo-5.1.79-opus-5-6.patch` already
changes, so the manifest still lists 178 files without the bug 677 patch; only their three `patchedSha256` values move. Every
`originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after the 44 patches through this one, re-derived from stock with the repository's own
`applyPatch` (the same replay reproduces the other 175 revision 22 hashes). The isolation candidate fixture lists the patch
after `omo-5.1.79-opus-5-6.patch`.

- Why: the operator asked for Claude Sonnet 5.6 (`claude-sonnet-5-6`), which Anthropic released with Opus 5.6 on 2026-12-21.
  Revision 22 added only Opus 5.6, so the gateway's model list still does not offer Sonnet 5.6.
- Catalog: pi-ai `providers/data/anthropic.json` gets `chat:claude-sonnet-5-6`, the stock Sonnet 5.5 entry with id
  `claude-sonnet-5-6` and name `Claude Sonnet 5.6` (a `@@ replace @@` block after the Sonnet 5.5 entry, the last one in the
  file, so the model picker, which keeps the catalog order, lists it right after Sonnet 5.5). Anthropic's model page gives Sonnet 5.6 the values of that entry: 1M context, 128K output, adaptive
  thinking low to max, $2 input and $10 output per MTok, $2.50 cache write (5 minutes), $0.10 cache read, text and image
  input. The Claude subscription lane copies the Anthropic catalog, so the model is offered there too.
- Prompt: senpi `prompt-preset/matchers.js` adds `sonnet-5-6` and `sonnet-5.6` to the Sonnet 5.5 markers, so Sonnet 5.6 gets
  the `claude-sonnet-5-5` preset (`prompt-preset/contract.js` maps those markers to it). Before, no preset matched it and it
  got the default dynamic prompt, as Sonnet 5 does (CONFIRMED by the guard below on the revision 22 files).
- Forced tool choice: pi-ai `utils/prompt-cache-ttl.js` adds Sonnet 5.6 to the models that reject `tool_choice` `any` or
  `tool` (the Anthropic API key lane only). Anthropic's Sonnet 5.6 migration guide allows only `auto` or `none`.
- Unchanged: `retry-fallback/settings.js` has no chain for Sonnet 5.5, so Sonnet 5.6 gets none either. The default model, the
  recommended models and the disabled-thinking family list stay as they are (the catalog entry carries
  `supportsDisabledThinking: false` and `forceAdaptiveThinking: true`, and Anthropic says thinking cannot be turned off on
  Sonnet 5.6).
- Claude Code stays as it is. On 2026-12-22 a live request to `claude-sonnet-5-6` through the engine's bundled Claude Code
  2.1.321 and through Claude Code 2.1.351 (first on PATH) both returned the answer (`subtype: success`); both print only the
  client warning `[claude-code:unrecognized_model]`. Evidence: `.omo/evidence/sonnet-5.6-25530134/`.
- The bundles under `senpi/dist/bundle` stay unchanged, as in revision 22 (see the correction there).

Guards: `test/unit/engine-5179-sonnet-5-6.guards.ts` runs the engine's own catalog flattener, `resolvePresetName` and
`getAnthropicCompat` on the patched files; all four behavior guards and the manifest binding fail with the changes taken out.
`test/mutation/engine-5179-sonnet-5-6.test.ts` kills seeded mutants of the three added code lines.
`test/unit/engine-compaction-original-package.guards.ts` pins revision 23 and the new patch's bytes.

## OMO 5.1.79 revision 22: Claude Opus 5.6 (improvement 681, work 774903f7)

Revision 22 builds `5.1.79-zgw.22` from the same pins. The 42 revision 21 patches are unchanged and come first;
`omo-5.1.79-opus-5-6.patch` comes last. It changes four files that no earlier patch touches, so the manifest lists 178 files
(all four are new). Every `originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all 43 patches,
re-derived from stock with the repository's own `applyPatch` (the same replay reproduces all 174 revision 21 hashes). The
isolation candidate fixture lists the patch after `omo-5.1.79-fallback-restore.patch`.

- Why: Anthropic released Claude Opus 5.6 (`claude-opus-5-6`) on 2026-12-21. Engine 5.1.79 has no catalog entry for it, so the
  gateway's model list never offers it. The latest npm omo-ai (5.1.164) and senpi (2026.12.21-13) do not have it either
  (investigation 785fed38).
- Catalog: pi-ai `providers/data/anthropic.json` gets `chat:claude-opus-5-6`, the stock Opus 5.5 entry with id
  `claude-opus-5-6` and name `Claude Opus 5.6` (a `@@ replace @@` block, so the one-line JSON is not repeated). Anthropic's
  model page gives Opus 5.6 the limits and prices of 5.5: 1M context, 128K output, adaptive thinking low to max, $4 input and
  $20 output per MTok, $5 cache write (5 minutes), $0.20 cache read, text and image input. The Claude subscription lane copies
  the Anthropic catalog (`anthropic-subscription/index.js` `anthropicSubscriptionModels`), so the model is offered there too.
  GUESS: `compat.allowedFallbackModels` (a server-side fallback to `claude-opus-5`, used only on the Anthropic API key lane)
  is copied from 5.5 without a check.
- Prompt: senpi `prompt-preset/matchers.js` adds `opus-5-6` and `opus-5.6` to the Opus 5.5 markers, so Opus 5.6 gets the
  `claude-opus-5-5` preset. Before, the generic `opus-5` match gave it the Opus 5 preset (CONFIRMED by the guard below on the
  stock matcher). Anthropic's migration guide says Opus 5.5 prompts and settings carry over to 5.6.
- Fallback: senpi `retry-fallback/settings.js` gives `claude-opus-5-6` the Opus 5.5 chain (Claude Fable 5.2 at medium, then
  Kimi K3.1 Pro at max). Before, Opus 5.6 had no default chain.
- Forced tool choice: pi-ai `utils/prompt-cache-ttl.js` adds Opus 5.6 to the models that reject `tool_choice` `any` or `tool`
  (the Anthropic API key lane only; on the subscription lane Claude Code builds the request).
- Claude Code stays as it is. On 2026-12-22 a live request to `claude-opus-5-6` through the engine's bundled Claude Code
  2.1.321 and through Claude Code 2.1.351 (first on PATH) both returned the answer (`subtype: success`); both print only the
  client warning `[claude-code:unrecognized_model]`. So no Claude Code floor is recorded (`executable-model-support.js` takes a
  floor only from an observed 400) and the Claude Agent SDK pin stays 0.3.321. Evidence: `.omo/evidence/opus-5.6-774903f7/`.
- The bundles under `senpi/dist/bundle` stay unchanged: the gateway launcher always runs the unbundled `dist/cli.js`
  (`package-paths.js` in `omo-5.1.79-provider-port.patch`). CORRECTION (improvement 687): that was not true for `SENPI_BIN`, through
  which the start check of a sub task read the bundled catalog and refused the new model. `omo-5.1.79-child-engine.patch` fixes it.
- Also unchanged: the default model (`model-resolver.js`, Opus 5.5), the recommended models, the category models and the
  disabled-thinking family list of `anthropic-messages.js` (the catalog entry already carries `supportsDisabledThinking: false`).

Guards: `test/unit/engine-5179-opus-5-6.guards.ts` runs the engine's own catalog flattener, `resolvePresetName`,
`resolveRetryFallbackSettings` and `getAnthropicCompat` on the patched files; all five behavior guards fail on the stock files.
`test/mutation/engine-5179-opus-5-6.test.ts` kills seeded mutants of the four added code lines.
`test/unit/engine-compaction-original-package.guards.ts` pins revision 22 and the new patch's bytes.

## OMO 5.1.79 revision 21: a fallback keeps the session's thinking level, and a sign-in brings the original model back (bug 641, work e7b395a3)

Revision 21 builds `5.1.79-zgw.21` from the same pins. The 41 revision 20 patches are unchanged and come first;
`omo-5.1.79-fallback-restore.patch` comes last. It changes `core/agent-session.js` (`_getThinkingForModelSwitch`) and
`core/retry-fallback/credential-recovery.js` (`releaseOnCredentialChange`); the manifest lists 174 files (`credential-recovery.js`
is new). Every `originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all 42 patches, re-derived from
stock with the repository's own `applyPatch` (the agent-session.js replay through revision 20 reproduces its revision 20 hash). The
isolation candidate fixture lists the patch after `omo-5.1.79-detached-child-answer.patch`.

- Incident (2026-12-19 15:49 KST): both Claude accounts were blocked, so main and a work moved from Claude Opus 5.5 to Claude Fable
  5.2. Their thinking level dropped from high to medium, and after the operator signed in again they stayed on Fable 5.2 until the
  operator changed the model and the level by hand. Evidence: `.omo/evidence/e7b395a3/cause.md`.
- Cause of the level (CONFIRMED by code flow and the guards below run on the reverted patch): the shipped chain of Opus 5.5 names
  `claude-fable-5-2:medium` (`retry-fallback/settings.js:25`), the walk takes an entry's level before the session's
  (`controller.js` `selectThinking`), and `_getThinkingForModelSwitch` applied only that level for an ephemeral (fallback) switch,
  also in the gateway's session-scoped engine (the bug 369 thinking-scope patch covered only other switches). An ephemeral level
  writes no `thinking_level_change`, so the session file kept `high` while the live level was `medium`.
- Cause of the missing revert (CONFIRMED the same way): the fallback was `transient` (every account blocked), which sets no pin.
  A sign-in stamps a fresh `loginId` (pi-ai `models.js` `stampLogin`), and the controller compares it at each turn boundary, but
  `releaseOnCredentialChange` returned at once unless a billing pin held. So the original's open circuit (up to the 30-minute
  ceiling) and cooldown kept `maybeRestorePrimary` from reverting after the sign-in.
- Fix: in a session-scoped engine a fallback switch and its revert take the session's own level first (the engine's clamp picks
  the nearest supported level; the selection keeps the requested level for the way back); the entry's level applies only to a
  session without one, and terminal OMO keeps the stock rule. A new sign-in id releases the original's cooldown, unusable mark,
  circuit and billing pin for any episode; a refusal pin still holds, and an episode that recorded no sign-in id is not released.

Guards: `test/unit/engine-5179-fallback-restore.guards.ts` runs the engine's own `RetryFallbackController`, `SelectorCooldowns`
and circuit breaker with the patched `credential-recovery.js` and the patched level rule, through "accounts blocked, fallback,
sign-in again, next turn boundary" with fake models and a fake sign-in id. `test/mutation/engine-5179-fallback-restore.test.ts`
kills seeded mutants of the added lines. `test/unit/engine-compaction-original-package.guards.ts` pins revision 21 and the new
patch's bytes.

## OMO 5.1.79 revision 20: a category child's answer survives its parent's absence (bug 627, work 9d34a0f1)

Revision 20 builds `5.1.79-zgw.20` from the same pins. The 40 revision 19 patches are unchanged and come first;
`omo-5.1.79-detached-child-answer.patch` comes last. It changes one statement of `omo-ai/plugin/extensions/omo-task.js` (a
`@@ replace @@` block), so the manifest still lists 173 files and only that file's `patchedSha256` changes
(`894b1cf8...` to `fcd51dec...`). Every `originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all 41
patches, re-derived from stock with the repository's own `applyPatch` (the same replay reproduces revision 19 byte for byte). The
isolation candidate fixture lists the patch after `omo-5.1.79-rpc-login.patch`.

- Cause (CONFIRMED by a failing contract run on revision 19 and by running the bundle's own reader on a saved transcript): when a
  parent session closes, the engine detaches its process children and stops tracking their results. When the parent comes back (the
  same session reopened, or another session's all_scope `task_send`), the engine reattaches the child and reads the child's transcript
  tail backwards for its last answer (`RJ`, classifying each line with `MJ`). A custom line whose type is not in the skip set `TJ`
  stops that read before any message is found. senpi 2026.11.18-3 writes a `custom`/`session-lifecycle` line after every turn (its
  lifecycle kinds are `session-lifecycle`, `work-custody` and `child-lifecycle`), so a child that finished while its parent was away
  had that line last, the read found no answer, the reconcile completed it with an empty answer, and the result tracking turned that
  into `error` "child turn produced no assistant output". Another session's `task_send` was refused with "task ownership or status
  changed before delivery", because the reconcile inside the revive had already changed the record to `error`.
- Fix: the patch adds the three senpi lifecycle kinds to `TJ`. A transcript that ends with them is read past them to the answer; any
  other custom line still stops the read.
- Upstream: npm omo-ai 5.1.91 is the first version with these three kinds in the skip set (5.1.88 to 5.1.90 do not have them). The
  5.1.91 reader also differs in ways this patch does not take, because they serve 5.1.91 features: it reads a `session-lifecycle`
  line as its own kind `lifecycle` (before the skip set) to report the line's work-custody evidence (`workEvidence`), and its callers go
  through a wrapper that returns nothing for a missing or unparsable file and adds `finishedText`, `needsContinuation` and
  `endsAtIgnoredUserPrompt`. For finding the last answer both readers behave the same: neither stops at a lifecycle line.

Guards: `test/unit/engine-5179-detached-child-answer.guards.ts` evaluates the patched bundle's own reader (`TJ` through `CJ`) and
reads transcripts shaped like a child's: the answer followed by each lifecycle kind is found, and any other custom line after the
answer still stops the read. `test/mutation/engine-5179-detached-child-answer.test.ts` kills mutants that leave one lifecycle kind
out. End to end: `test/contract/detached-child-answer.contract.test.ts` lets a category child (process mode) finish while its parent
session is closed, then reopens the parent (the record ends `completed`, the completion notice and `task_output` carry the answer) or
sends to the child from another session with all_scope (the record ends `completed` and the reopened parent's `task_output` carries
the answer). `test/unit/engine-compaction-original-package.guards.ts` pins revision 20 and the new patch's bytes.

## OMO 5.1.79 revision 19: the RPC login signs a Claude CLI account in again and passes the device ID (bugs 617, 618, work d561970e)

Revision 19 builds `5.1.79-zgw.19` from the same pins. The 39 revision 18 patches are unchanged and come first;
`omo-5.1.79-rpc-login.patch` comes last. It changes `modes/rpc/connection-handler.js`, `core/auth-storage.js`,
`core/credential-accounts.js` and `modes/rpc/login-prompts.js`; the manifest lists 173 files (`login-prompts.js` is new). Every
`originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all 40 patches, re-derived from stock with the
repository's own `applyPatch` (the same replay reproduces revision 18 byte for byte). The patch follows the agent isolation
patches, so `test/fixtures/agent-isolation-candidate.manifest.json` lists it after them (its four files with the base hash as
`originalSha256`); the base fixture (revision 14) is unchanged, and `contract-engine.ts` still finds the shipped manifest to be the
base followed by the candidate.

- Bug 617 cause (CONFIRMED by code flow and a failing contract run on revision 18): `login_start` with `slotId` (the
  gateway's "Sign in again") always asked `selectedOAuthAccount` for the account's OAuth token. A Claude CLI account keeps its
  sign-in in its own Claude Code folder, not in its slot (`claude-cli-login-slots.js` `signedInSlot`), and the engine's storage
  turns every older Claude token slot into such an account (`anthropic-legacy-sign-out.js`). So `projectSlot` found no token and
  every Claude re-login ended at once with `OAuth account not found: <name>`.
- Bug 617 fix: `isClaudeCliAccount` (credential-accounts.js) names a stored Claude CLI slot. Its re-login skips the token
  lookup and runs the provider's own login through `ModelRuntime.login` with `reauthorizeSlot` (the same login the terminal's
  `/login` runs). That login asks the account name first; the gateway answers it with the account being signed in again
  (`src/accounts/service.ts` `dialog`, G23), then the sign-in method follows. Any other account keeps the token re-authorization, and a
  name with no stored account still ends `OAuth account not found`.
- Bug 618 cause (CONFIRMED the same way): Continue with ChatGPT (pi-ai `openai-chatgpt.js` `agentHostId`) needs the
  installation's device ID. Only the terminal's `/login` passed `getDeviceId`; the RPC new login called
  `AuthStorage.login(provider, callbacks)`, which dropped any options, and the RPC re-login passed none. So every gateway
  Continue with ChatGPT login ended with `Sign in with ChatGPT requires a device ID (UUID) for this installation`.
- Bug 618 fix: `AuthStorage.login` hands its options to the provider's login, and both RPC paths pass
  `getDeviceId: () => settingsManager.getOrCreateDeviceId()`, as the terminal does. Upstream senpi 2026.12.16-3 passes the same
  option on both paths.
- Cancel text (found with bug 618, CONFIRMED the same way): a re-login runs through `ModelRuntime.login`, which races the login
  with its abort signal and rejects with that signal's `AbortError` (`The operation was aborted.`). The gateway reads only
  `Login cancelled` as a cancel (`src/accounts/service.ts`), so a cancelled re-login showed "could not finish the sign-in".
  `loginEndError` (login-prompts.js) ends a login its client cancelled (`login_cancel`, or a newer `login_start` of the same
  provider) with `Login cancelled`, like a released dialog; any other failure keeps its own text.

Guards: `test/unit/engine-5179-rpc-login.guards.ts` runs the patched `login-prompts.js`, `credential-accounts.js` and
`auth-storage.js` of the built contract engine (the cancel text, the Claude CLI account test, the storage's options);
`test/mutation/engine-5179-rpc-login.test.ts` kills seeded mutants of those added lines. End to end:
`test/contract/accounts-relogin.contract.test.ts` drives `login_start` on the engine for a Claude CLI re-login (name prompt, then
method select), a new and a re-login Continue with ChatGPT (sign-in address with this installation's device ID) and a cancelled
legacy re-login (`Login cancelled`). `test/unit/engine-compaction-original-package.guards.ts` pins revision 19 and the new patch's
bytes.

## OMO 5.1.79 revision 18: a /loop crash remnant of a registered agent needs the schedule_wakeup grant (bug 580, work 4b3f7d63)

Revision 18 builds `5.1.79-zgw.18` from the same pins and the same 39 patches in the same order. Only
`omo-5.1.79-agent-isolation-t17.patch` changes. The manifest still lists 172 files; every `originalSha256` is the stock 5.1.79 file
and every `patchedSha256` the file after all 39 patches, re-derived from stock with the repository's own `applyPatch` (the same
replay reproduces revision 17 byte for byte). Only the patched hashes of `loop/index.js` and `loop/scheduler.js` differ from revision 17.

- Cause (CONFIRMED by code flow and a failing guard before the fix): `onDue` clears a dynamic loop's `pendingWakeup` when it sends
  the tick. A host that stops while that tick is in flight leaves a `running` or `queued` loop with no wake, and `restore()` sends it
  once more. `wakeupSourceOf` saw no wake and returned null, which `dispatchTick` judged as source `loop` (the owner's own loop, no
  grant). So a wake the agent set with `schedule_wakeup` ran once after a restart even when the owner had revoked that tool.
- Fix (operator decision on bug 580): `wakeupSourceOf(entry, true)` in `restore()` names a dynamic loop's recovery with no wake left
  `unknown`. `dispatchTick` judges `unknown` like `model`: source `loop_wakeup`, the same `agentWakeAdmission` grant check. Refused,
  the tick runs nothing and its `agent-wake-refused` entry carries `wakeupSource`. A fixed loop's remnant and a dynamic loop's first
  tick keep source `loop` (the owner's own schedule). Main, work and CLI sessions (no external authority) are unchanged.
- Fixtures: `test/fixtures/agent-isolation-candidate.manifest.json` and `test/unit/engine-compaction-original-package.guards.ts`
  take the derived values; the pre-t14 and baseline fixtures do not list the loop files, and
  `test/fixtures/engine-5179-memory-receipts-pristine.json` keeps its `omo.js` hash (the patch does not touch `omo.js`).

## OMO 5.1.79 revision 17: no native bash schema for a registered agent whose bash is eval-only (work 8a5b5044, P09)

Revision 17 builds `5.1.79-zgw.17` from the same pins and the same 39 patches in the same order. Only
`omo-5.1.79-agent-isolation-t09.patch` changes. The manifest still lists 172 files; every `originalSha256` is the stock 5.1.79 file
and every `patchedSha256` the file after all 39 patches, re-derived from stock with the repository's own `applyPatch` (the same
replay reproduces revision 16 byte for byte). Only the patched hash of `anthropic-bash/index.js` differs from revision 16.

- Cause (CONFIRMED by code flow and a real-engine run, final-wave P09): with the bash grant and `PI_ANTHROPIC_BASH=1`, the t09
  hook added the native `bash_20250124` schema and the native bash prompt section to a registered agent's Anthropic request. In a
  codemode session (an `eval` tool is registered) the engine routes bash through eval only (`runtime/active-tools.js`
  `armedEvalOnlyToolNames`), so it answers the model's native bash call with "Tool bash not found. Run bash inside an eval cell
  ..." (`agent-session.js` `_publishEvalOnlyToolHints`). Nothing ran, but the model was offered a tool it could not use.
- Fix (operator decision P09): the hook withholds the native schema and its section from a governed session while the engine's
  own eval-only condition holds (`eval-only-routing.js` `isEvalOnlyRouting`, the one `terminal` and `bash-timeout` already use).
  The agent's shell stays eval's `tools.bash`, which runs in the todo 7 restricted executor. Without the bash grant nothing
  changes (no schema, the client bash tool's calls are held). A governed session without codemode keeps the native schema under
  the grant, and its native call runs in the restricted executor. Main, work and CLI sessions (no external authority) are
  unchanged.
- Fixtures: both candidate fixtures and `test/unit/engine-compaction-original-package.guards.ts` take the derived values;
  `test/fixtures/engine-5179-memory-receipts-pristine.json` keeps its `omo.js` hash (the patch does not touch `omo.js`).

## OMO 5.1.79 revision 16: /loop ticks of a registered agent go through the todo 17 wake admission (work 8a5b5044, F1-r4)

Revision 16 builds `5.1.79-zgw.16` from the same pins and the same 39 patches in the same order. Only
`omo-5.1.79-agent-isolation-t17.patch` and `omo-5.1.79-agent-isolation-t08.patch` change. The manifest lists 172 files (two new:
`loop/index.js` and `loop/scheduler.js`); every `originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all
39 patches, re-derived from stock with the repository's own `applyPatch` (the same replay reproduces revision 15 byte for byte).
Only the patched hash of `permission-system/dispatch.js` and the two new entries differ from revision 15.

- Cause (CONFIRMED by code flow and a real-engine run, F1-r2 R2-B1): the t17 patch admitted only goal continuations and
  scheduled prompts through `agentWakeAdmission`. The loop extension's ticks (`fireDue`, the session-start recovery tick and a
  drained coalesced tick, all through `dispatchTick`) started a model turn with no admission. So a wake the agent set with
  `schedule_wakeup` still started a turn after the owner revoked that tool, and after a restart an overdue wake started a turn
  before the Hub bound the reopened session.
- Fix: `dispatchTick` asks the same `agentWakeAdmission` for every tick of a registered agent. The scheduler names who set the
  wake a tick answers (`wakeupSource`: `model` for `schedule_wakeup`, `keepalive`, or none). Source `loop_wakeup` (set with
  `schedule_wakeup`) needs that tool's current grant; source `loop` (any other tick of the owner's own `/loop`: fixed, first,
  keepalive, crash remnant) needs no grant. Both need no owner Stop since the owner last spoke, no pending deadline stop, and the
  Hub's bind (an applied policy). Behaviour matches scheduled prompts: before the bind the tick is held and tried again at the next
  authority change (no turn, no entry); a refused tick records `agent-wake-refused` and runs nothing, and its occurrence is used up
  (settled like a held tick: a fixed loop keeps its next occurrence, the agent's one-shot wake is gone). Main, work and CLI
  sessions (no external authority) are unchanged.
- t08: two comments named gateway functions removed in F2 (`agent-tool-adapters.ts argsDigest` and `covers`); comment text only.
- Fixtures: both candidate fixtures and `test/unit/engine-compaction-original-package.guards.ts` take the derived values;
  `test/fixtures/engine-5179-memory-receipts-pristine.json` keeps its `omo.js` hash (neither patch touches `omo.js`).

## OMO 5.1.79 revision 15: the agent isolation patches ship (bug 522, work 8a5b5044)

Revision 15 builds `5.1.79-zgw.15` from the same upstream and thread-schema pins. The 23 revision 14 patches are unchanged
and come first; the 16 `omo-5.1.79-agent-isolation-tNN.patch` patches of the agent isolation work follow in their
candidate order (t02, t03, t05, t07, t08, t09, t11, t10, t13, t12, t14, t15, t16, t17, t18, t19). The manifest lists 170
files; every `originalSha256` is the stock 5.1.79 file and every `patchedSha256` the file after all 39 patches. The work
branch first built these patches as revision 11 (`5.1.79-zgw.11`, never shipped); revisions 12 to 14 went to other work, so these bytes ship as revision 15.

- Cause (CONFIRMED, bug 522): the gateway of the agent isolation work requires the engine capability
  `agent_tool_authority_binding` before it opens a registered agent's session (`src/hub.ts`, `AGENT_AUTHORITY_CAPABILITY`), and
  the t02 patch that adds it was only in the test-only candidate manifest. With an engine without it every managed agent
  open answered `agent_authority_unsupported`, so collaboration requests to an agent stayed queued.
- Rebase onto revision 10: revision 10 added two patches that change `core/agent-session.js` after the agent isolation
  patches were written (`resume-release-barrier`, bug 459; `account-hold-recheck`, bug 354). Each agent isolation patch's
  `agent-session.js` section was three-way merged onto the revision 10 bytes (`git merge-file`, no conflict) and its hunks
  regenerated; only the hunk line numbers moved (10 patches, 34 header lines). No agent isolation hunk touches
  `beginResume` or the account-hold checks, so both dev fixes keep their behaviour.
- Rebase onto revision 14: the revision 12 (`session-held-reopen`, bug 562) and revisions 13 and 14 (`git-master-original`, bug 569 and its follow-up) patches come before the agent isolation patches. Every agent isolation patch applies unchanged on their bytes; t10, t11, t14, t15, t16, t18 and t19 also change `omo.js` or `omo-task.js`, whose bug 569 lines they do not touch, so only the patched hashes of those files moved. The candidate fixtures and `test/fixtures/engine-5179-memory-receipts-pristine.json` take the derived hashes.
- Compatibility pin: `src/engine/compat.json` requires `agent_tool_authority` and `agent_tool_authority_binding`. The
  installer's live probe of the new capability opens its own session marked managed at creation, checks that a policy
  without its binding is refused, installs a policy bound to that session (`phase: "installed"`) and activates exactly that
  install (`phase: "active"`, same digest). An engine without the binding fails it
  (`engine_capability_missing:agent_tool_authority_binding`).
- Test fixtures: `test/fixtures/agent-isolation-baseline.manifest.json` is the shipped revision 14 manifest (the manifest
  without the agent isolation patches) and `test/fixtures/agent-isolation-candidate.manifest.json` holds the agent isolation
  patches on it (`originalSha256` the revision 14 patched hash, `patchedSha256` the revision 15 hash). `test/fixtures/contract-engine.ts`
  refuses a shipped manifest that lists exactly those patches with other hashes (`contract_engine_isolation_base_mismatch`),
  and builds that base (`5.1.79-zgw.14`) next to the shipped engine in the same cache generation. The agent isolation guards
  and engine clones start from that base (`isolationBaseRoot`; set `AGENT_TOOL_ENGINE_SOURCE` to use another one), and the
  contracts that run the engine under test get revision 15. Both fixtures and the base went away with OMO 5.1.188, whose engine is
  one finished build of our own; `test/engine-source/` compares with the unmodified source instead.

Guards: `test/unit/agent-tool-packaging.guards.ts` (probe and pin) with `test/mutation/agent-tool-packaging.test.ts`; the
agent isolation `test/unit/agent-isolation-tNN.*` and `test/mutation/agent-isolation-tNN.test.ts` files on the base;
`test/unit/engine-compaction-original-package.guards.ts` pins revision 15 and every patch's bytes.

Checked (work 8a5b5044, wave-5 landing): `host/omo-check/check.ts`'s `buildPatched` (through the contract-engine cache) builds `5.1.79-zgw.15` and its base `5.1.79-zgw.14` from the stock tree with every hash verified; the installer smoke passes both pin capabilities on revision 15 and refuses the revision 14 base with `engine_capability_missing:agent_tool_authority_binding`. On that tree: 33 engine and manifest unit files (548 pass), `reopened-rotation`, `agent-isolation-chain` and `git-master-attribution` contracts and the agent collaboration live driver pass, and the mutation specs that load the changed guards and fixtures kill every sampled mutant.

## OMO 5.1.79 revision 14: the git-master skill without the GIT_MASTER=1 prefix block (bug 569, work 43e30c37)

Manifest revision 14 builds `5.1.79-zgw.14` from the same pins and the same 23 patches. Only
`omo-5.1.79-git-master-original.patch` changes, so only the patched hashes of `omo-ai/plugin/extensions/omo.js` and
`omo-ai/plugin/extensions/omo-task.js` change. Revision 13 never shipped. Revision 11 stays reserved for the agent
isolation work (8a5b5044); its later engine change now takes revision 15 or higher.

- Operator decision (2026-12-07): gateway sessions use the original git-master skill, so the prefix block goes too.
  Revision 13 still put a "GIT COMMAND PREFIX (MANDATORY)" block in front of the skill ("EVERY git command MUST be
  prefixed with `GIT_MASTER=1`") and prefixed the git commands of its examples.
- Cause (CONFIRMED by code flow and the runs below): the block and the prefixed examples come from `git_env_prefix`
  (default `"GIT_MASTER=1"`, schemas `Ua`/`bd`). `omo.js` `kM` and `omo-task.js` `Zle` build a rewrite from it with
  `vM`/`Wle`; with an empty prefix and no attribution block they build none, and the skill text stays as the file has it.
- Fix: `$M` and `Qle` also return `git_env_prefix: ""` whatever omo.json says, next to the revision 13 overrides. The
  overrides now cover every setting the rewrite reads, so a read of `git-master/SKILL.md` gets the file byte for byte, and
  a task child's `load_skills` gets the same body every other skill gets from the engine's skill loader (front matter
  removed by `I6`). Nothing in the engine or the gateway reads `GIT_MASTER`; a git hook on another install that looks
  for it no longer sees it from gateway sessions. The operator's `~/.omo/omo.jsonc` is untouched.

Guards: `test/unit/engine-5179-git-master-original.guards.ts` now expects the `SKILL.md` text unchanged on both paths
(default settings, omo.json asking for the trailer, the footer and a prefix, a custom prefix) and checks that its
stand-in settings still reach the engine's prefix code. Its mutation operators add "prefix kept" and "prefix back to
`GIT_MASTER=1`" and drop "settings dropped", which is equivalent now (the overrides set every setting the rewrite reads;
`$M` is used only by `EM`, `Qle` only as the default of `Xle`). `test/contract/git-master-attribution.contract.test.ts`
now compares bytes: the read result against the whole file, the child's `<skill name="git-master">` block against the
file's body. `test/unit/engine-compaction-original-package.guards.ts` pins revision 14 and the new patch's bytes, and
`test/fixtures/engine-5179-memory-receipts-pristine.json` pins the new patched hash of `omo.js`.

## OMO 5.1.79 revision 13: gateway sessions get the original git-master skill (bug 569, work b79e7679)

Manifest revision 13 builds `5.1.79-zgw.13` from the same pins. The 22 revision 12 patches are unchanged;
`omo-5.1.79-git-master-original.patch` comes last. It changes `omo-ai/plugin/extensions/omo.js` and
`omo-ai/plugin/extensions/omo-task.js` (both in the manifest already), so only their patched hashes change. Revision 11
stays reserved for the agent isolation work (8a5b5044); its later engine change takes revision 14 or higher.

- Cause (CONFIRMED by code flow and the runs below): OMO rewrites the git-master skill on two paths. A session that reads
  `git-master/SKILL.md` gets it through the `tool_result` hook of `omo.js` (`EM`, settings from `$M`); a task child with
  `load_skills: ["git-master"]` gets it through the skill loader of `omo-task.js` (`Xle`, settings from `Qle`). Both append
  a `<commit_attribution>` block, "Commit Attribution (MANDATORY)", that tells the model to add a
  `Co-authored-by: sisyphus-dev-ai` trailer to every commit, and a footer when `commit_footer` is set. The settings come
  from `git_master` in the user's `~/.omo/omo.jsonc`; `include_co_authored_by` defaults to true. The gateway's security
  check reports the trailer's e-mail, so a commit an agent made by the skill had to be rewritten.
- Why now: stock OMO up to 5.1.44 added no trailer (its block was a footer only, off by default, and said "Do NOT add a
  Co-authored-by trailer"). Upstream 5.1.45 brought the trailer back as the default, and the gateway got it with
  0.9.0-beta.2 (engine 5.1.48). No gateway patch removed it before.
- Fix: `$M` and `Qle` return the `git_master` settings with `commit_footer` and `include_co_authored_by` set to false,
  whatever omo.json says. The engine then builds no attribution block, and the rewrite keeps the original skill text plus
  the `GIT_MASTER=1` prefix block (`git_env_prefix` still applies, an empty prefix still leaves the skill unchanged). The
  text is the same as the engine's own opt-out output. The operator's `~/.omo/omo.jsonc` and other OMO installs are
  untouched; only the gateway's engine build changes.
- `GIT_MASTER=1`: the prefix block stays. Neither the engine nor the gateway (its Git security check and hooks) reads
  this variable; the skill says it lets custom git hooks see that git-master is active.

Guards: `test/unit/engine-5179-git-master-original.guards.ts` runs the patched git-master blocks of both files of the
built contract engine with the real `SKILL.md` and stand-ins only for the config loader and zod;
`test/mutation/engine-5179-git-master-original.test.ts` kills seeded mutants of the two added lines, including one that
restores the stock line. End to end: `test/contract/git-master-attribution.contract.test.ts` (a work session's read and
its process and in-process children's `load_skills`, with default settings and with omo.json asking for the trailer and
the footer). `test/unit/engine-compaction-original-package.guards.ts` pins revision 13 and the new patch's bytes, and
`test/fixtures/engine-5179-memory-receipts-pristine.json` pins the new patched hash of `omo.js`. The full replay of
`test/unit/engine-5179-failover.guards.ts` applies this patch without its `omo.js` section (the bundle is outside that
fixture) and so binds the new hash of `omo-task.js`.

## OMO 5.1.79 revision 12: a successor waits out a session_held park (bug 562, work d668c6ab)

Manifest revision 12 builds `5.1.79-zgw.12` from the same pins. The 21 revision 10 patches are unchanged;
`omo-5.1.79-session-held-reopen.patch` comes last. It changes `modes/rpc/host-handover-reopen.js` and
`modes/rpc/multi-session-host.js` (both in the manifest already), so only their patched hashes change. Revision 11 is
skipped on purpose: the agent isolation work (8a5b5044, todo 30 lane, not merged) names a different build
`5.1.79-zgw.11`, and two different trees must never share one build name.

- Cause (CONFIRMED by code flow and the runs below): a successor host reopens the parks its endpoint's earlier drain left
  (`reopenHandoverParkedSessions`). During an update the gateway's other runtime slot still holds main, so the open is
  refused with `session_held` (`session-held.js`: a live process outside this host's daemon family holds the file).
  `multi-session-host.js` turned every refusal except `session_path_in_use` into `open_failed: <code>` and dropped its
  errorData, and `reopenOne` only waited on `session_path_in_use`. So each `session_held` spent one of the 8 attempts
  (250 ms poll): after about 2 s the successor logged "gave up reopening parked session" and deleted the park, although
  the engine's own comment (M1) says a held path must not count.
- Fix: `parkedReopenRefusal` (host-handover-reopen.js) builds the error. `session_path_in_use` and `session_held` keep
  their code and errorData; any other refusal is `open_failed: <code>` as before. `reopenOne` treats both held codes as
  a wait on the holder (throttled log "waiting on the holder", no attempt spent). The wait is bounded by the watch
  budget (`HANDOVER_PARKED_REOPEN_BUDGET_MS`, 120 s). A park still held then stays in the record, as a held
  `session_path_in_use` park already did, and the gateway's own `open_session` of that path clears it. A genuine
  failure still drops the park after 8 attempts, and held refusals before it spend none.

Guards: `test/unit/engine-5179-session-held-reopen.guards.ts` runs the patched `host-handover-reopen.js` of the built
contract engine with a fake open (the refusal mapping, 12 held refusals then a reopen, 10 held refusals then a genuine
failure); `test/mutation/engine-5179-session-held-reopen.test.ts` kills seeded mutants of the added lines. End to end:
`test/contract/reopened-rotation.contract.test.ts` drains slot b only after the successor's 40th held poll.
`test/unit/engine-compaction-original-package.guards.ts` pins revision 12 and the new patch's bytes.

## OMO 5.1.79 revision 10: required-question safe points (bug 511)

Revision 10 builds `5.1.79-zgw.10` from the same upstream and thread-schema pins.
The 20 previous patches are unchanged; `omo-5.1.79-required-question-safe-point.patch` comes last.
The gateway launcher and native RPC workers use the unbundled senpi modules.

- The session's inactivity lease pauses on the first required wait and starts a full new window when the
  last wait settles. Optional questions do not change the lease. The absolute `turn_max_runtime_ms` cap
  (six hours by default) still applies. From the engine `0.0.2-beta` on, the wait doesn't count towards that
  cap either (bug 809, `../source/README.md`).
- During native handoff, a session can park while all live tool calls are pending required questions. Bash,
  compaction, session work, queued/admitted input, in-flight RPCs and busy workers still veto the park.
  The old host checks again before claiming teardown and records the original call interruption before abort.
  Reopen reissues it through the existing required-question recovery path.

Guards: `test/unit/engine-5179-required-question.test.ts` and
`test/mutation/engine-5179-required-question.test.ts`. End to end:
`test/contract/required-question-handoff.contract.test.ts`.

## OMO 5.1.79 revision 9: a task host keeps the Git security guard (bug 499, work 66020355)

Manifest revision 9 builds `5.1.79-zgw.9` from the same pins. The 19 revision 8 patches are unchanged;
`omo-5.1.79-git-guard-env.patch` comes last. It changes `modes/rpc/host-daemon-env.js` only (already in the manifest since
revision 5), so only that file's patched hash changes. Revision 8 is the reviewer policy patch (`af470ff6`); the agent
isolation work (8a5b5044) had not put its patches into the manifest, so its next engine change takes revision 10 or higher.

- Cause (CONFIRMED by code flow and the runs below): the bridge gives the engine the guard entries (one command-scope git
  config entry `GIT_CONFIG_KEY_<n>` = `core.hooksPath` with n = `ZGW_GIT_GUARD_BASE_COUNT`, and `ZGW_GIT_GUARD_*`;
  `src/security/git-guard.ts` `guardEnv`). The engine starts the task host of process children (`host-ensure-start.js`,
  then the supervisor's host child) with `daemonEnvironment`, which keeps only allowlisted names; `GIT_CONFIG_*` and
  `ZGW_*` are not on the list. So a process child's git used the repository's own hooks.
- Fix: `gitGuardEnvironment(processEnv)` returns the guard entry of a guarded process, renumbered to the first entry
  (`GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=core.hooksPath`, `ZGW_GIT_GUARD_BASE_COUNT=0`) with the guard's state, package,
  memory root and gateway web port values (the hook's scan finds the gateway's home from the state folder and asks that
  port for the baseline revision, because a task host has no `ZIGMINI_HOME` or `ZGW_PORT`). `daemonEnvironment` adds it after the allowlist and `daemonEnvKeys` lists its names. Every other
  `GIT_CONFIG_*` entry and every other name stays dropped, so no credential that a git config entry could carry reaches a
  daemon. A process whose guard entry is incomplete (no base, a base that is not a plain number below the count, another key
  at the base, no hooks or state folder) gives nothing. A launch spec cannot remove or replace the entry (those names are
  not allowlisted, so its overrides skip them). A successor generation keeps it, because the supervisor passes it on.
- Not fixed here: a task host session loads none of the gateway's extensions, so the first layer (the extension's checks
  before a command runs) is still missing there. That needs a change of `omo-task.js` (bug 507 in `docs/patch-notes-next.md`).

Guards: `test/unit/engine-5179-git-guard-env.guards.ts` runs the patched `host-daemon-env.js` of the built contract engine
with the gateway's own `guardEnv` and `withoutGuardEnv`; `test/mutation/engine-5179-git-guard-env.test.ts` kills seeded
mutants of the added lines. End to end: `test/contract/git-guard-subagent.contract.test.ts`.

## OMO 5.1.79 revision 7: a delegated original input rechecks a held provider account (bug 354, work 1e1c0eb0)

Manifest revision 7 builds `5.1.79-zgw.7` from the same pins. The 17 revision 6 patches are unchanged;
`omo-5.1.79-account-hold-recheck.patch` comes last. It changes `core/agent-session.js` only (a new helper next to
`attributionOf` and four conditions of the prompt preflight), so only that file's patched hash changes. Revision 4 and 5
names stay taken by the parked bug 448 and bug 344 branches; the agent isolation work had not claimed a number.

- Cause (CONFIRMED by code flow and the run below): after a turn fails on a usage limit, the session holds its provider
  (`core/retry-fallback/unusable.js` `account:<provider>`), and the prompt preflight refuses the next turn with the old
  limit text before any request. Upstream lets a person's turn (attribution `user`) recheck that hold: it re-reads the
  account usage (senpi#6536), drops a hold whose length was a guessed default (senpi#5568), hands a Claude hold to the
  account pool (senpi#6727), and is not bound by a weekly family hold (senpi#5596). An automated turn keeps the hold so a
  loop never hammers a spent account (senpi#3131). The gateway's connection never declares `interactive_user`
  (`src/omo/client.ts`), so every gateway input is the agent's (`core/input-origin.js`), and the operator's "continue"
  never reached those rechecks.
- Fix: `rechecksHeldAccount(options)` is true for a person's turn, as before, and for an input sent with `originalInput`.
  The gateway already sends that receipt only for a deliberate original: the operator's own main message (origin
  `human`) and a work's real start or instruction, decision answers included (origin `delegated`). Watcher status
  requests, merge notices, cancels and work-update notices carry none and keep the hold. Only the four account-hold
  checks read the helper; the input's attribution (input event, turn origin) stays the agent's. A hold whose reset the
  provider stated still stays until newer usage shows capacity, and model-scoped holds are untouched.
- Runs (`.omo/evidence/bug354-account-recovery-1e1c0eb0/`): the contract test `account-hold-recovery` drives a real work
  through the gateway's `WorkRouter`. A model fixture answers HTTP 429 "You have hit your usage limit." for the work's
  start, then recovers. On revision 6 the watcher's status request and the operator's continue were both refused with
  the old limit text and no request reached the provider. On revision 7 the status request is still refused (the hold
  stays for automated input) and the continue reaches the provider and the work answers.

Guards: `test/unit/engine-5179-account-hold-recheck.guards.ts` runs the patched preflight block of the built contract
engine with the engine's own `UnusableEntries`, `SelectorCooldowns` and input-origin helpers (guessed and stated holds,
usage that shows capacity, a weekly family hold, a model-scoped limit, a pool that owns account selection);
`test/mutation/engine-5179-account-hold-recheck.test.ts` kills seeded mutants of the added lines. End to end:
`test/contract/account-hold-recovery.contract.test.ts`.


## OMO 5.1.79 revision 6: a second Resume releases the holds of a newer Stop (bug 459, work 48ce1d3e)

Manifest revision 6 builds `5.1.79-zgw.6` from the same pins. The 16 revision 5 patches are unchanged;
`omo-5.1.79-resume-release-barrier.patch` comes last. It changes `core/engine-turn-hold.js` (a file no other patch touches,
so the manifest gains one entry) and one block of `core/agent-session.js` (`beginResume`), so that file's patched hash
changes. A later engine patch (for example the agent isolation work) uses revision 7 or higher.

- Cause (CONFIRMED by code flow and the run below): a Resume after a Stop releases the holds through
  `EngineTurnHold.releaseAll`, which raises `releaseBarrier` until that release's resume turn settles
  (`abandonRelease`, `rejectInput` or `finish`). The barrier lets one release run at a time: `EngineTurnRelease.resume`
  and `EngineTurnInput.begin` also do not start a second one. A newer Stop in that window adds new holds and announces a
  new pause seq, and its Resume called `releaseAll` while the barrier was still up. `releaseAll` returned early, nothing
  was released, and `_resumeAfterStop` still started a turn, so the answer was `resumed: true`. The child stayed paused
  and `task_send` answered `held` until a third Resume.
- Fix: the barrier now has a settle signal. `releaseAll` creates it, and `lowerBarrier` (the one place the three settle
  points lower the barrier) resolves it; `releaseSettled()` returns it. `beginResume` waits for it while a release is in
  flight and holds are held (holds added after that release), then goes on as before, so `releaseAll` releases the newer
  Stop's holds. The release in flight always settles: a newer Stop aborts its turn, and its settlement then rejects the
  input or finishes. A Resume during a release with no newer hold does not wait and joins that release, as before. The
  alternative, answering `resumed: false` so the caller sends Resume again, was not taken: an announced pause must be
  releasable by its Resume (the engine's senpi#6900 note), and a person's Resume should not fail for a timing window.

- Runs (`.omo/evidence/bug459-48ce1d3e/`): the contract test's bug order on revision 5 failed twice (the second Resume
  answered `resumed: true`, no release of `session_hold:3` and the run fence in 60 s, the child did not complete). On
  revision 6 all four modes passed; in the bug order the second Resume released both holds and `task_send` answered `revived`.

Guards: `test/unit/engine-5179-resume-release-barrier.guards.ts` runs the patched `engine-turn-hold.js` and the patched
`beginResume` method of the built contract engine; `test/mutation/engine-5179-resume-release-barrier.test.ts`
kills seeded mutants of the added lines. End to end: `test/contract/resume-release-barrier.contract.test.ts` (the bug
order, a second Resume after the first resume turn settled, a compaction only, and a plain Resume).

## OMO 5.1.79 revision 5: engine daemons keep the gateway's compile cache folder (bug 452, work 08439a9d)

Manifest revision 5 builds `5.1.79-zgw.5` from the same pins. The 15 revision 3 patches are unchanged;
`omo-5.1.79-compile-cache-env.patch` comes last and adds one file, `modes/rpc/host-daemon-env.js`, which no other patch
touches. Revision 4 is skipped on purpose: the parked bug 448 branch (`fix/bug448-paused-child-resume-05933237`, not merged)
already names a different build `5.1.79-zgw.4`, and two different trees must never share one build name.

- Cause (CONFIRMED by code flow and the runs below): since bug 451 the bridge starts the engine with
  `NODE_COMPILE_CACHE=<zigmini home>/cache/node-compile-cache`. The engine starts its daemons (the sub-host that runs tasks
  and managed agents, `host-lifecycle.js` and its `cli-main.js --mode rpc --multi-session`) with an environment built from
  an allowlist of names (`host-daemon-env.js` `ALLOWED_ENV_NAMES`, used by `daemonEnvironment` for the first host, a
  successor and the runner's child). `NODE_COMPILE_CACHE` was not on it, so the daemon's own `enableStartupCompileCache()`
  turned on the default folder `$TMPDIR/node-compile-cache` and handed that to everything below it. A launch spec cannot
  pass the name either: its `env` goes through the same allowlist.
- Fix: the allowlist has the exact name `NODE_COMPILE_CACHE` (a folder path, never a credential). Look-alike names stay
  dropped; on win32 it is matched without case, like every other allowed name there. This is what `compile-cache.js` was
  written for (it publishes the folder so that children share the cache).
- Runs (`.omo/evidence/bug452-08439a9d/`): one daemon started by the engine's own `host ensure` (the same spawn path) in
  an isolated HOME and TMPDIR with a given cache folder. Revision 3: no daemon process had the variable and 2,937 entries
  went to the test `$TMPDIR/node-compile-cache`. Revision 5: both daemon processes had it and that folder stayed empty.

Guards: `test/unit/engine-5179-compile-cache-env.guards.ts` runs the patched `host-daemon-env.js` of the built contract
engine; `test/mutation/engine-5179-compile-cache-env.test.ts` kills seeded mutants of the added line. End to end:
`test/contract/daemon-compile-cache.contract.test.ts` (fails on revision 3, passes on revision 5).

## OMO 5.1.79 revision 3: one init-deep run claim per repository (bug 430, work 754acd35)

Manifest revision 3 builds `5.1.79-zgw.3` from the same pins. Only `omo-5.1.79-init-deep-advisor.patch` changes (still one
replace block in `omo-ai/plugin/extensions/omo.js`), so only that file's patched hash changes.

- Cause (CONFIRMED by code flow and the end to end test below): the revision 2 run record only said that a run had
  started. Nothing marked a run as still in progress, so a read of the init-deep skill in another session (an explicit
  run after the advisor's Run now, or two explicit runs) went ahead and started a second run.
- Fix (operator decision c75567af): every read of `init-deep/SKILL.md` takes the repository's run claim, a lock file
  `init-deep-advisor-runs/<key>.lock` in the advisor state folder (same key as the proposal record: the Git common
  folder). It is created atomically (written to a temp file, then `link`ed) and holds the process id, a token, the
  session id, the working tree, the HEAD and the start time. While another live session holds it, the read waits
  (status line "Waiting for init-deep in this repository"), at most 30 minutes, checked every 2 seconds.
- Handover: when the working tree of the waiting read has AGENTS.md and an `.omo/init-deep.json` snapshot of its own
  HEAD written at or after the start of the run it waited for (or of its own session), the read is refused with
  "init-deep already finished ... read those AGENTS.md files". No second run starts for the same HEAD. A waiting read
  at another HEAD, or in another working tree of the same repository (where that result is not present), takes the
  claim after the holder and runs.
- Release: the holder releases at the end of a turn that left the result, at an aborted turn or a turn whose last
  answer is an error (not when the engine retries), and at session shutdown. A claim of a dead process, or of a closed
  session of the same engine process (its token is not live), or a broken claim file is taken over at once. A normal
  turn end without the result keeps the claim, because the init-deep DAG path ends the main turn while its child tasks
  still run; such a waiter stops at the time limit with "init-deep is still running" and starts nothing.
- The holding session itself may read the skill again during its run (parallel reads share the claim). The revision 2
  refusal of the advisor's Run now turn after an explicit run of the same HEAD stays.

Guards: the same files as revision 2 (`test/unit/engine-5179-init-deep-advisor.guards.ts`, its mutation suite with 35
named mutants). End to end: `test/contract/init-deep-run-claim.contract.test.ts` (explicit run then explicit run, and
the advisor's Run now run then an explicit run, in two works of one repository).

## OMO 5.1.79 revision 2: init-deep advisor in child sessions and run record (bugs 429, 430, work 06a6d328)

Manifest revision 2 builds `5.1.79-zgw.2` from the same pins (OMO `5.1.79`, senpi `2026.11.18-3`, thread schema 14).
The 14 revision 1 patches are unchanged; `omo-5.1.79-init-deep-advisor.patch` comes last. It has one replace block in
`omo-ai/plugin/extensions/omo.js` (a file only `memory-receipts` patched before), so only that file's patched hash
changes. The advisor runtime `omo-init-deep-advisor.js` stays stock.

- Bug 429 (CONFIRMED by code flow): the advisor's `session_start` handler proposed in every startup session with a UI,
  child sessions included; a child's card reaches the parent as `<name>: Init-deep`. The patch returns early when the
  engine's own role helper (`Jk`: `sessionContext.role` child, dag_child or member, `SENPI_TASK_MEMBER`,
  `OMO_SENPI_TASK_RPC_CHILD`) names a child, or when the session header has `spawnedBy` (an in-process child task).
  Remaining gap (ESTIMATED): an in-process child of an agent with its own approval mode gets neither marker.
- Bug 430 (CONFIRMED by code flow): the advisor decides at session start and cannot see the work's instruction, and its
  "Run now" sends its own follow-up message, so an explicit init-deep run and the proposal could both run. The patch
  records every read of an `init-deep/SKILL.md` in the advisor's own proposal record of the repository
  (`init-deep-advisor-proposals/<key>`): `lastProposedHead` becomes the current HEAD (the stock advisor then shows no
  card for that HEAD), plus `lastRunHead`, `lastRunAt` and `lastRunSource` (`explicit`, or `advisor` when the turn was
  started by the advisor's own message, seen through `before_agent_start` trigger `extension`). A read in the advisor's
  turn is refused when an explicit run of the same HEAD started at or after the proposal. An explicit read is never
  refused.

Guards: `test/unit/engine-5179-init-deep-advisor.guards.ts` runs the patched advisor block with the engine's own role
helpers and the stock advisor runtime of the built contract engine; `test/mutation/engine-5179-init-deep-advisor.test.ts`
runs every named mutant of the patch and a seeded sample of the generic ones. End to end:
`test/contract/init-deep-work.contract.test.ts`.

## OMO 5.1.79 revision 1: port to OMO 5.1.79 / senpi 2026.11.18-3 (work 383c012a)

The compatibility pin moves to OMO `5.1.79`, senpi `2026.11.18-3` and thread schema **14** (was 10). Manifest
`omo-5.1.79-gateway-port.manifest.json` revision 1 builds `5.1.79-zgw` from 14 patches over 91 files: twelve of the
thirteen 5.1.51 revision 8 patches ported in the same order, then two new patches. The 5.1.51 manifest and patches stay
for rollback; their self-contained guards (`engine-5151-*` with the committed 5.1.51 fixtures) still test them.

Port method: as for 5.1.51 revision 1. Each 5.1.51 stage was replayed and merged onto the same stage of 5.1.79 with
`git merge-file` (base = 5.1.51 stage k-1, other = 5.1.51 stage k, current = 5.1.79 stage k-1, where stage k-1 holds only
the earlier patches that share files with patch k). Of the 91 revision 8 targets, 23 are byte-identical in 5.1.79, 67
changed and one is gone (`bundle/chunks/chunk-ZAS4NBVK.js`). 108 conflict blocks in 57 file merges were resolved by meaning;
clean merges were also checked for identifiers that moved or changed upstream. The decision of every block (what upstream
changed, what the gateway patch does, the resolution and why) is in `.omo/evidence/engine-5.1.79/port/NN-<patch>.md`.
The upstream change review of every release in between (omo-ai 5.1.52-5.1.79, senpi 2026.10.27-2 - 2026.11.18-3) is
`.omo/evidence/engine-5.1.79/changelog-review.md`.

| Patch | Result |
|---|---|
| rpc-port | ported, 15 conflict blocks |
| compaction-port | ported, 23 blocks |
| provider-port | ported, 7 blocks; the answered tool-image hunk is absorbed (upstream always sends a history tool image as the toolImage note); `auth-lane.js` builder wrapper now awaits the async builder; `auth-storage.js` `adoptReadState` no longer writes through the data setter |
| runtime-compat | ported, 2 blocks |
| compaction-recovery | ported, 11 blocks |
| provider-failover | ported, 2 blocks; the `failover.js` `.original` hunk is absorbed (upstream `ClassifiedSdkError` keeps the provider error as `.original` and the pool state as `.poolState`) |
| compaction-long-context | ported, 1 block |
| chatgpt-terra | **removed (absorbed)**: 5.1.79 ships `chatgpt-subscription/gpt-6.1-terra` in the provider JSON and both bundled catalogs. Upstream's entry differs from the old patch: context window 500000 with a 272k pricing tier, `thinkingLevelMap.off: "none"`; the old patch had 922000, no tier, `off: null`. Guard: `engine-5179-terra` |
| memory-receipts | ported, 1 block (renamed minified identifiers) |
| agent-tool-authority | ported, 6 blocks |
| thinking-scope | ported, clean |
| compaction-original | ported, 34 blocks; `appendCustomMessageEntry` takes `originalInputs` in the new options argument |
| compaction-original-payload | ported, 4 blocks |
| settle-order | **new**, see below |
| restart-contract | **new**, see below |

`omo-5.1.79-settle-order.patch` (CONFIRMED by code flow and contract runs): senpi 2026.10.31-1 (omo#11419) sends the RPC
`agent_settled` before the extension `agent_settled` handlers. The gateway binds the next input on that RPC edge, and the
bridge extension retires the settled run's collaboration and task binding in its handler, so a late handler retired the
next input's binding (`binding_missing`; ten contract files failed). The patch emits the RPC event after the handlers again,
the 5.1.51 order. When a person's prompt yields the handlers, the event follows the yield point.

`omo-5.1.79-restart-contract.patch` (operator decision 2026-11-21, "지금 동작 유지"): senpi#6190 records every open retained
session in `handover-parked/` and makes any later host reopen them by itself, after a stop, a crash or a kill, before the
gateway attaches. That broke required questions across restarts (bugs 32 and 69), the applied agent definition after a restart
and the maintenance release. The patch keeps the 5.1.51 contract: an open session gets no resident record, a stop records a
park only while the host drains for a generation handoff, a resident record whose writer is gone is dropped instead of
reopened, a successor's reopen leaves clearing the park to the reopen loop, and `host-gc.js` keeps an endpoint folder
while its `handover-parked/` holds a record (5.1.79 registers bare `--listen` hosts, so gc deleted a dead slot's park
before the next host of that slot could reopen it; CONFIRMED by runs, reopened-rotation test 1). Handoff improvements stay (a mid-turn session
parks after its turn, senpi#6988; a host never reopens its own park, senpi#3485). A predecessor killed mid-drain loses the
sessions it had not parked yet, as on 5.1.51.

Engine behavior that changes for the gateway without a patch (from the review; operator notice): Claude subscription accounts
from the old senpi sign-in are signed out at the first 5.1.79 start and must sign in again through the Claude Code CLI
(`/login anthropic-subscription`); the shared thread store moves to schema 14, which the 5.1.51 engine and an OMO that
supports only 10 cannot read; a session opened without a model on the ChatGPT lane starts on `gpt-6.2-sol`; the Claude
fallback ladder is Opus 5.5, Fable 5.2, Kimi K3.1 Pro; a failed required summary is retried on the next send and never falls
back to another model. The full list is the "Operator notice" part of the review.

Guards: the 5.1.79 provenance and behavior guards are `test/unit/engine-5179-*.guards.ts` with fixtures
`test/fixtures/engine-5179-*.json` and mutation sentinels `test/mutation/engine-5179-*.test.ts`; the thinking-scope and
compaction-original families follow the pin from `src/engine/compat.json`. Contract runs before and after each fix:
`.omo/evidence/engine-5.1.79/contract-runs.md`.

## OMO 5.1.51 revision 8: code-owned protected originals (improvement 357, bugs 385 and 383)

Manifest revision 8 builds `5.1.51-zgw.8` from the same pins (OMO `5.1.51`, senpi `2026.10.27-1`, thread
schema 10). Thirteen patches bind 91 files: revision 7's eleven patches, then `omo-5.1.51-compaction-original.patch`
and `omo-5.1.51-compaction-original-payload.patch`, in this order. Revision 7 keeps its bytes (its patch files are
unchanged and replaying them from stock still gives its 77 entries). The two new patches change disjoint files. They
change 19 files revision 7 already listed and 14 stock files it did not list (no new-file diffs).

CONFIRMED (bug 385, engine code and a replay of the 12 recorded summary answers): the revision 7 summary prompt asked the
model for a `<task-intent>` block, and `speculative.js` rejected a summary whose block differed from the inherited
text ("Compaction changed protected task intent"). The model rewrote that block in its own words. So 11 of the
12 answers were rejected, compaction stopped, and the original request was only protected as model-written text.
Bug 383 is the other side of the same flow: a real summary failure left a session without any compaction and without
a log line.

`omo-5.1.51-compaction-original.patch` (work 1 and 3, R-4' and R-5'):

- The gateway sends a receipt with each accepted input (RPC `originalInput`: `{version: 1, inputId, origin, receiptId,
  textBlocks}`, `inputId` equal to `clientInputId`). The session writes it into the user message entry. It is never
  part of the message, so provider requests do not carry it. `get_state` reports `originalInputProtectionVersion: 1`.
  RPC `append_session_entry` cannot write receipts or protected records.
- Every checkpoint (`summary.v1`, `openai-remote.v1`, `deterministic-fallback.v1`, `resume-slice.v1`) stores
  `details.protectedOriginal` (the receipts in order, a revision and a SHA-256 digest). Its summary starts with the
  code-rendered `<protected-original>` region. The model never writes that region. The prompt no longer asks for
  `<task-intent>`, and R3 is the original OMO "IMMUTABLE ... append" sentence.
- A checkpoint is stored only when the region and record survive a JSON round trip and a re-read of the session file.
  A reopen never activates a damaged or rejected checkpoint.
- An eligible summary failure (timeout, truncated stream, overflow, empty or incomplete answer) applies the original
  OMO deterministic fallback with the same region. A refusal, quota, auth or protection failure keeps the context.
  The same failure on the same model is not requested again (memory only, 30 minutes). `compaction_end` carries
  `fallback`, and `compaction.log` has `fallback_applied` and `summary_skipped_repeat_failure`.
- Resume slices and held inputs released later keep the region and their receipts.

`omo-5.1.51-compaction-original-payload.patch` (work 4 and 5): just before a request is sent, after every extension
hook, the final provider input must hold the region exactly once and byte for byte (generic JSON, native OpenAI remote
compaction including replay and its overflow budget, and the Claude SDK blocks, one-shot and resident). Otherwise
nothing is sent.

Old sessions without receipts start with an empty record (operator decision, candidate B). A model-written
`<task-intent>` from older summaries stays only as ordinary summary text.

Guards (each applies the repository patch to the files the earlier manifest patches produced and runs the result from
the built contract test engine): `test/unit/engine-compaction-original.guards.ts`, `-summary`, `-fallback`, `-gaps`,
`-payload` and `-claude` `.guards.ts`. Package binding: `test/unit/engine-compaction-original-package.guards.ts` (the
manifest against the real stock bytes, the built candidate and the lab chain; a wrong order, hash or missing file is
refused before any candidate exists). Mutation sentinels: `test/mutation/engine-compaction-original*.test.ts`, one per
guards file. Real flow: `test/contract/compaction-original.contract.test.ts` (a gateway receipt over real RPC, a manual
compaction with the local scripted model, the next provider request holds the region once).

## OMO 5.1.51 revision 7: session-scoped thinking level (bug 369)

Manifest revision 7 builds `5.1.51-zgw.7` from the same pins (OMO `5.1.51`, senpi `2026.10.27-1`, thread
schema 10). Eleven patches bind 77 files: revision 6's ten patches and then
`omo-5.1.51-thinking-scope.patch`. Revision 6 keeps its bytes.

CONFIRMED (engine code): every OMO process on this Mac shares the per-model thinking memory in the agent folder's
`state.json` (`modelThinkingLevels`, `modelLastOnThinkingLevels`). A new session and a model switch read it, and
`setThinkingLevel`, RPC `set_thinking_level` (not `scope: "turn"`), `/efforts`, `/reasoning` and the extension API
write it. So a level change in any session (a terminal OMO, another gateway session) changed the level of later
gateway sessions, and a gateway model switch took the new model's remembered level.

The patch changes three files. Nothing is rewritten after the fact; the shared value is never read in the first place.

- `core/settings-manager.js`: `isThinkingSessionScoped()` is true when the process has
  `ZGW_THINKING_SCOPE=session`. Then the five memory accessors read nothing (`undefined`, `{}`) and write nothing.
  The `/reasoning` extension creates its own `SettingsManager`, so it is covered by the same gate.
  `defaultThinkingLevel` is still read (operator decision D1: a new conversation starts at the configured default).
- `core/agent-session.js`: the session keeps the level it asked for (`_scopedThinkingLevel`: the requested level of a
  clamped selection, else the applied level). A scoped model switch uses an explicit level, else that level, clamped
  to the new model; no other model's level, no session memory of the target model and no shared memory take part.
  An ephemeral fallback level does not change it.
- `core/sdk.js`: a scoped new session without an explicit level starts at the configured default before a model's
  own default.

The bridge starts the engine host with `ZGW_THINKING_SCOPE=session` (`src/thinking-scope.ts`). A terminal OMO has no
such variable, so its behavior is unchanged. The gateway passes a creation level only for a new session file: the
old session's level after a main rotation, and main's level at work creation for a new work session (stored with the
work).

Guards: `test/unit/engine-5151-thinking-scope.guards.ts` (applies the repository patch to the files the earlier
patches produced and imports the result from the built contract test engine). Mutation sentinels:
`test/mutation/engine-5151-thinking-scope.test.ts`. Real flow: `test/contract/thinking-scope.contract.test.ts`.

## OMO 5.1.51 revision 6: registered-agent tool authority (294 items 3 and 13)

Manifest revision 6 builds `5.1.51-zgw.6` from the same pins (OMO `5.1.51`, senpi
`2026.10.27-1`, thread schema 10). Ten patches bind 75 files: revision 5's nine patches
(ending with memory receipts, bug 300, below) and then `omo-5.1.51-agent-tool-authority.patch`.
Manifest SHA-256: `9599397d70814c79797d9763d53cbfdd536e001436b6157a16300bf5924e0e3a`.
Revision 5 was taken on `dev` first (`5.1.51-zgw.5`, bug 300), so this is the next unused
number; `5.1.51-zgw.4` and `5.1.51-zgw.5` keep their bytes. Revision 6 includes the
memory-receipts change, so installing `5.1.51-zgw.6` carries both fixes.

Dev merge: the memory-receipts patch and this patch change disjoint files
(`omo-ai/plugin/extensions/omo.js` against the six files below). The merged manifest
binds the union of the two file lists. Every original and patched hash was recomputed from
a stock `omo-ai@5.1.51` install with the gateway's applier (`installStock`, `applyPatch`)
and matched the listed values; `buildPatched` then built `5.1.51-zgw.6` with both hash sets
verified. Evidence: `.omo/evidence/agent-tool-permissions-294/implementation/devmerge-prep.md`.

`omo-5.1.51-agent-tool-authority.patch` changes six files. Three were already listed,
so only their patched hashes change: `core/agent-session.js`,
`core/extensions/types.d.ts` and `modes/rpc/connection-handler.js`. Three are new to
the manifest: `permission-system/dispatch.js`, `core/cursor-exec-bridge.js` and
codemode `src/tool/eval-tool.ts`.

Activation check (item 13): `src/engine/compat.json` lists
`"capabilities": ["agent_tool_authority"]`. Before `omo/current` moves, the installer's
smoke opens a session and sends `zgw.agent_tool_policy`
`{revision: 1, grants: [], missing: "deny"}`. It also checks that
`node_modules/quickjs-wasi` is present. The engine must answer exactly
`{revision: 1, grants: 0, missing: "deny"}`. Any other answer, a failed command or
missing QuickJS fails the install with `engine_capability_missing:agent_tool_authority`.
`current` keeps its old target, and engines that are already running are not
stopped. An unknown capability name fails with `engine_capability_unknown:<name>`.
The package check (`readEnginePackageFiles`, `findEnginePackViolations` in
`scripts/package-shape.ts`) requires this manifest, every patch it lists, the sandbox
profile `host/omo-bridge/agent-execution.sb` and the agent tool runtime files.
Guards: `test/unit/agent-tool-packaging.guards.ts`; mutation sentinel:
`test/mutation/agent-tool-packaging.test.ts`. Isolated install evidence:
`.omo/evidence/agent-tool-permissions-294/implementation/package.json`.

What the patch adds:

- One authority per session (`registerExternalPermissionAuthority`, keyed by the
  session manager in a process-wide registry). It has four operations:
  `describe`, `request`, `checkStart` and `settle`. `checkStart` is synchronous,
  and a thrown error or an unknown answer refuses the call. A retired authority
  keeps refusing.
- `AgentSession.preflightToolCall` asks the authority before any extension hook.
  Direct calls, nested `ctx.executeTool` calls, `executeTool` (codemode, extensions)
  and the Cursor bridge all pass through it. A native preset (`full-access`,
  `auto`), the internal-tool exemption and extension answers can't start a call
  the authority hasn't allowed. The Cursor bridge now refuses a call when it has
  no preflight hook.
- `authorizeToolDispatch` checks the inner MCP identity (`owner`, `operation`)
  before the native policy. Its last fence checks again, so a revocation
  before dispatch closes it.
- Raw RPC `bash` from a governed session must pass the same authority.
- A held call ends its native tool call with one result,
  `{"state":"permission_pending","requestId","operationId"}`. It's stored once as an
  `agent_tool_operation` session entry. The native tool call isn't kept open.
- Host-only RPC commands: `zgw.agent_tool_policy` applies a revisioned grant list
  and returns `{revision, grants, missing}`. `zgw.agent_tool_execute` runs a
  stored operation through `executeTool`, and it does so once: a stored result
  comes back with `executed: false`, and a start with no result reports
  `outcome_unknown`. `zgw.agent_tool_resume` accepts one managed continuation per
  operation, deduplicated by continuation id, as a follow-up prompt tagged
  `[agent_tool_permission]`. Results and continuations are session entries, so
  the guarantees hold across restarts. The capability is `agent_tool_authority`.
- Codemode `eval` in a governed session always runs JavaScript in the QuickJS
  isolate (`isolate: true` is set by the server). Other languages fail with
  `agent_eval_language_unavailable`. The isolate's `tools` proxy calls
  `executeTool`, so each nested call meets the authority.

Unchanged: sessions without a registered authority (CLI, main and work sessions)
keep the native permission path exactly as before. Native hard denies still apply
after the authority allows a call.

Contract test: `test/contract/agent-tool-engine.contract.test.ts` clones the
installed engine into a temp folder, applies this patch with the gateway's patch
applier, verifies every manifest patched hash and runs a real session against a
local scripted model (Q05, Q10, Q11, Q12). Evidence:
`.omo/evidence/agent-tool-permissions-294/implementation/engine-contract.json`.

Not done by this patch: the OS-confined executor for bash and powershell is item 6.
Until it lands, a governed session gets bash only through an explicit grant. The
MCP proxy path is checked at `authorizeToolDispatch`; the test calls it directly
rather than through a live MCP server.

## OMO 5.1.51 revision 5: memory estimate without agreement receipts (bug 300)

Manifest revision 5 builds `5.1.51-zgw.5` from the same pins. Nine patches bind 72 files.
The new `omo-5.1.51-memory-receipts.patch` changes only function `L1` in
`omo-ai/plugin/extensions/omo.js` (a file the earlier patches leave pristine).

That file is one 853 KB minified line. A line diff would copy the whole stock line
twice, and the stock line holds sample values that the repository security check
reports. So `src/engine/apply-patch.ts` gains a replace block (user decision,
2026-11-11): after the file headers, `@@ replace @@`, then `-<old text>` and
`+<new text>`. The old text must occur exactly once in the file, otherwise the build
fails (`patch_replace_match`). Blocks of one file section apply in order; a section
uses either replace blocks or line hunks. The manifest's whole-file original and
patched hashes still bind the result. Earlier patches keep their line hunks.

CONFIRMED: the prompt builds `<agreements>` from the items that `zF` parses; `zF`
sets `<!-- agreement-event: <64 hex> -->` receipt lines aside with `$F` after trimming.
`L1` counted the raw bytes of every `system/*.md` file, so receipts inflated both the
"system memory exceeds advisory" warning and the per-request memory-pressure note.
The patched `L1` drops, from `system/agreements.md` only, the lines that `$F`
accepts after trimming. Other files, the 30000-token default, the 80% pressure dream
ratio, receipt writing and the memory tool's receipt protection are byte-equal.

GUESS: an estimate cached under `system-token-estimate` for an unchanged memory
revision may show the old value until the memory changes.

Guards: `test/unit/engine-5151-memory-receipts.guards.ts`; fixture:
`test/fixtures/engine-5151-memory-receipts-pristine.json`, and the installer guard
"replace-blocks-change-exactly-one-occurrence-and-chain-in-order". Two of the six new
tests (33%) are seeded mutation sentinels: `test/mutation/engine-5151-memory-receipts.test.ts`
(mutates the patched estimate) and `test/mutation/engine-apply-replace.test.ts`
(mutates the replace-block branch of the applier).

## OMO 5.1.51 revision 4: GPT-6.1 Terra for ChatGPT subscriptions

Manifest revision 4 builds `5.1.51-zgw.4` from the same OMO `5.1.51`, senpi
`2026.10.27-1` and thread schema 10 pins. Eight patches bind 71 files.
Manifest SHA-256:
`317ce1e220ea1d89a95c9bfd948c858d29491658e04667a2676e839edfd4f8f9`.
Earlier installed builds keep their bytes. The manifest revision selects the
new build; `compat.json` keeps the upstream version and records the verification date.

`omo-5.1.51-chatgpt-terra.patch` adds only
`chatgpt-subscription/gpt-6.1-terra` (display name `GPT-6.1 Terra`).
It patches the provider JSON and both embedded catalogs in
`dist/bundle/chunks/chunk-ZAS4NBVK.js` and `session-worker.js`.
`models.generated.js` imports `providers/chatgpt-subscription.models.js`, which
flattens the provider JSON; neither file holds an additional catalog.
The `github-copilot.js` chunk has a different provider catalog and stays unchanged.
Defaults, model profiles and category assignments stay unchanged.

CONFIRMED: the subscription route, provider, base URL, thinking map (including
`off: null`), compatibility flags and image resize limits come from the pristine
Sol subscription entry. Terra's name, cost card (input 1, output 5, cache read
0.05, cache write 1.25), context window 922000 and output cap 128000 come from
its pristine OpenAI catalog entry. The full cost card is replaced, so Sol's
large-context pricing tier is not copied.

CONFIRMED (prior live probe, 2026-11-03): Terra passed plain output, streaming
(39 deltas), a tool call and low/high reasoning over `openai-codex-responses`.
Sol passed the same controls. Terra Fast failed every case as unsupported for a
ChatGPT account, so it is not added. No live model call is made by this change's
tests. Evidence and the original probe source are in
`.omo/evidence/terra-a1a2d1eb/`; `live-status.jsonl` records the supplied results,
not a new execution or a recovered raw transcript.

GUESS: Terra inherits Sol's compatibility flags, image resize limits and
untested reasoning levels (off, minimal, medium, xhigh and max). The probe did
not test image input, grammar/additional/search tools, mid-conversation system
messages or configuration updates. The catalog's 922000-token window,
128000-token output cap and cost card were not measured through a subscription.
They are metadata from the OpenAI catalog, not a claim about subscription billing.

Guards: `test/unit/engine-5151-terra.guards.ts`; fixture:
`test/fixtures/engine-5151-terra-pristine.json`. The small fixture independently
pins each pristine changed line and whole-file hash. Guards replay the patch
and compare every existing subscription entry plus the single new Terra entry.
The isolated installer verifies all whole-file original and patched hashes.
One of the five new tests (20%) is a seeded mutation sentinel in
`test/mutation/engine-5151-terra.test.ts`, using the existing mutation runner.
Each run changes model metadata in all three copies and records its seed,
mutants and survivors. Build and runtime checks use an isolated engine directory;
they never select a production engine.

## OMO 5.1.51 revision 3: a blocked summary model hands over to the next candidate

Manifest revision 3 builds `5.1.51-zgw.3` from the same pins and seven patches over 68 files. Manifest SHA-256:
`2da67036d8a2c2078f512bb83c38129c799b3321e71111530a424da3451947b0`.
The seventh patch now also changes `compaction/speculative.js`; only `core/agent-session.js` and
`compaction/speculative.js` change their patched hashes. `5.1.51-zgw` and `5.1.51-zgw.2` keep their bytes.

User decision (2026-10-31): Opus 5.5 is used only when Sonnet 5.5 cannot be used, and a recorded summary block counts
as "cannot be used".

- Selection (`_resolveCompactionModel`, `anthropic-subscription`, automatic): a fitting, usable candidate with a
  recorded summary block (`summaryUnavailable`: a quota or account block, kept up to 30 minutes) is skipped for the
  next candidate in the revision 2 order. Only when every fitting candidate is blocked does selection fail, with the
  first blocked candidate's cause ("Compaction summary provider unavailable").
- Request (`runExtensionCompaction`, the summary route of every extension compaction): a request that fails with a
  `quota` or `account_blocked` failure has already recorded its block, so the run asks the resolver again and tries
  the next model once. A model already tried, an explicit `compaction.model` (the resolver refuses it) or any other
  failure kind ends the run. When every candidate fails with a block, the first error is thrown.
- Unchanged: an explicit `compaction.model` never falls back; other providers (the Anthropic API provider, ChatGPT
  with its Luna order) keep failing on a blocked model. The core default summary path (`_runDefaultCompaction`, used
  only when no compaction extension answers `session_before_compact`) is not changed.

Guards: `test/unit/engine-5151-failover.guards.ts` ("a blocked newest Sonnet hands the summary to the main model" and
six more). Evidence: `.omo/evidence/compaction-sonnet55-ad0b0974/rev3-*`.

## OMO 5.1.51 revision 2: summary model order Sonnet 5.5, then Opus 5.5

Manifest revision 2 builds `5.1.51-zgw.2` from the same pins (OMO `5.1.51`,
senpi `2026.10.27-1`, thread schema 10) and the same seven patches over 68
files. Manifest SHA-256:
`5670ebfb6e4b308084fa3c25aff17829d7322f363d7cec1721811600ca4639bf`.
Only `omo-5.1.51-compaction-long-context.patch` and the patched hash of
`core/agent-session.js` change. The revision 1 candidate `5.1.51-zgw` keeps
its bytes and is not rebuilt.

User decision (2026-10-31, "sonnet 5.5 > opus 5.5 순서로"): automatic summary
model selection (`compaction.model` absent or `auto`) for
`anthropic-subscription` now tries, in order:

1. The newest Sonnet of the provider's catalog (highest `claude-sonnet-<major>-<minor>`
   version; today `claude-sonnet-5-5`, a native 1M model), for every input size.
2. The session model (today `claude-opus-5-5`).
3. The other Sonnets, newest first.
4. Any other available model of the provider.

Each candidate must be usable (in the catalog and the available snapshot, provider
not spent) and the input must fit the window it opens without usage credits: a model
in `LEGACY_LONG_CONTEXT_MODEL_IDS` counts only up to the standard 200k window, so a
legacy `[1m]` window is never chosen. No model id is hard-coded; the order comes from
the version in the id. An explicit `compaction.model` and other providers (the
Anthropic API provider and ChatGPT with its Luna order) keep the revision 1 behavior.
A summary block recorded for the chosen model (`summaryUnavailable`) still fails
that summary as before; it does not move to the next candidate.

Revision 1 kept every Sonnet within 200k and preferred the oldest Sonnet first, so a
small summary used Sonnet 4.5 and an input over 200k skipped Sonnet 5.5 and used
Opus. The guard "a native 1M light model also stays within the standard window"
expected Opus for that case; it is replaced by "a summary over the standard window
goes to the credit-free 1M newest Sonnet". Guards and mutation sentinels stay in
`test/unit/engine-5151-failover.guards.ts`; evidence is under
`.omo/evidence/compaction-sonnet55-ad0b0974/`.

## OMO 5.1.51 revision 1: port, provider failover and 1M summaries (bugs 234, 237)

The compatibility pin selects OMO `5.1.51`, senpi `2026.10.27-1` and thread
schema 10 (unchanged from 5.1.48). Manifest revision 1 builds `5.1.51-zgw`.
Manifest SHA-256:
`cc698c51f5139a433978c2b1239868667d30f948d33209b80283cfb2a07a972b`.
Seven patches bind 68 files: the five 5.1.48 patches ported to 5.1.51
(`rpc-port`, `compaction-port`, `provider-port`, `runtime-compat`,
`compaction-recovery`), `provider-failover` and `compaction-long-context`.

Port method: each 5.1.48 patch stage was replayed and merged onto the same
stage of 5.1.51 with `git merge-file` (base = 5.1.48 stage k-1, other =
5.1.48 stage k, current = 5.1.51 stage k-1). 49 of the 67 old targets are
byte-identical upstream. No gateway behavior is absorbed upstream. Four
conflicts were resolved by meaning:

- `compaction/index.js` core-route handler: upstream added a deterministic
  fallback for `summarization-provider-failure` inside the catch block that
  the gateway replaces with "Compaction failed; previous context retained".
  The gateway side is kept; the file equals `5.1.48-zgw.3`.
- `extensions/types.d.ts`: upstream `ephemeral` and gateway
  `nativePermission`/`required` dialog options are both kept.
- `anthropic-subscription/errors.js` imports: upstream `inheritAccountContext`
  and gateway `isClaudeSdkRefusal` are both kept.
- `agent-session.js` `_emit`: the upstream signature
  `_emit(event, captureSource = event)` is kept and the gateway
  `compaction_end` failure rewrite runs first, so the structured lane still
  captures the raw event.

`provider-failover` changes three files. `errors.js` classifies Claude Code's
"Usage credits required for 1M context" as `long_context_unavailable`;
`classifyForRequest` still turns it into an ordinary failure for native 1M
requests. `speculative-summary.js` sends a fresh request `sessionId` and the
caller's `affinitySessionId`, like `completeSummarization`, so a summary limit
binds only its session instead of the shared store. `failover.js` keeps the
classified failure as `.original` when account selection throws
`AllAccountsBlockedError`.

`compaction-long-context` changes automatic summary model selection in
`agent-session.js` (`_resolveCompactionModel`) for `anthropic-subscription`.
Light summary models (the Sonnet family) are used only when the input fits the
standard 200k window (`CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW`). A larger input goes
to the session model when its 1M window needs no usage credits, then to another
available model of the provider that has one. A model needs credits for 1M when
its id is in `LEGACY_LONG_CONTEXT_MODEL_IDS` (`context-window.js`: Claude Code
catalog rows with `supports_1m_beta` and without `native_1m`, which ask for
`[1m]`); every other model above 200k opens 1M natively. An explicit
`compaction.model` and other providers are unchanged.

Source provenance and behavior guards live in
`test/unit/engine-5151-failover.test.ts` (fixture
`test/fixtures/engine-5151-pristine.json`); mutation sentinels live in
`test/mutation/engine-5151-failover.test.ts`. Evidence is under
`.omo/evidence/engine-5151-3ca0f87f/`. The 5.1.48 manifest and patches stay
for rollback. Build with the existing installer; select the candidate for
tests with `ZGW_OMO_BIN`. Source preparation does not change an installed
engine.

## OMO 5.1.48 revision 3: compaction recovery

Immutable candidate `5.1.48-zgw.3` adds `omo-5.1.48-compaction-recovery.patch`
after the four revision-2 patches. The manifest binds the same 67 target files.
Manifest SHA-256: `07e4348410f0e089a958a17baf61b0d9b3f4bad19bf5bc99bc77734fa5f4d0d9`.
Quota-spent and locally blocked summary models remain parked until their retry
deadline. Explicit pending switches can append a deterministic resume checkpoint
without another summary request. The original branch remains recorded.
Failed compaction terminals carry the selected model, sanitized original provider
diagnostic (at most 512 characters), input-size source, known send evidence, and
known retry deadline. The bridge reads actual current and pending model state.
The compatibility pin and installed revision-2 candidate are unchanged. Build only
in an isolated directory with the existing installer; select the result explicitly
with `ZGW_OMO_BIN`. Recovery guards, fake-provider contracts, and seeded mutation
results are documented in the engine work handoff under
`.omo/evidence/compaction-recovery-a2a758aa/engine/`.

## OMO 5.1.48 revision 2: schema10 candidate

The compatibility pin selects OMO `5.1.48`, senpi `2026.10.25-2` and the
upstream thread schema 10. Revision 2 selected immutable `5.1.48-zgw.2`.
The earlier `5.1.48-zgw` candidate remains unchanged.
The manifest SHA-256 is
`4b52529f0598e9445d50678a09c5f36bbaa7071cfdb1b3d162f3317e070d6797`.
Four version-specific patches preserve all eleven gateway behaviors across
67 files. The preserved 5.1.44 manifest and patches are byte-identical.
The fourth patch passes the session working directory to auxiliary requests
and finishes a handoff socket before closing it. Fatal socket closure still
destroys the connection. Existing actual SDK and running-worker handoff
contracts exercise both corrections.

No complete gateway behavior is absorbed upstream. Thirty-nine of the old
62 pristine targets are byte-identical. The RPC router and type declarations
have moved: shutdown preservation now belongs to `session-router-close.js`;
live question capability and ownerless retained-reopen detach belong to
`session-router-open.js`; command, response, state and question declarations
belong to their extracted RPC modules. The port retains upstream lifecycle,
tool-barrier, resumed-question delivery, attachment-order and relocation logic.
No supported-schema constant or gateway-store migration is patched.

Direct source provenance and runtime regressions live in
`test/unit/engine-5148-provenance.test.ts`; mutation sentinels live in the
matching mutation test. Full eleven-behavior mapping, registry identity,
hashes and actual check results are recorded in the engine lane handoff,
`~/Developer/zigmini-hotfix-results-b7a3c601/engine.md`.
Build with the existing installer and select the candidate explicitly with
`ZGW_OMO_BIN`. This preparation does not select an installed production engine.

## OMO 5.1.44: preserved candidate

The unreleased compatibility pin selects OMO `5.1.44`, senpi `2026.10.21-3`
and thread schema 7. Manifest revision 1 selects `5.1.44-zgw`.
The manifest SHA-256 is
`e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`.
The `rpc-port`, `compaction-port` and `provider-port` patch files preserve the
eleven behaviors from `5.1.35-zgw.8` across 62 target files. The earlier patch
files remain available for their original versions.

This candidate label is already allocated to these exact bytes. Do not rebuild
different bytes under it. The readiness evidence is in
`.omo/evidence/engine-5144-readiness/`; the original preflight failures and
candidate remain in `~/Developer/zigmini-omo-check-5377caaa` and its sibling lab.
The installer verifies original and patched hashes before selecting a candidate.
The package includes this manifest and its patches through the existing `host/`
file rule. No installed engine, release version or Android versionCode changes
as a side effect of this source preparation.

Runtime checks must explicitly select the candidate executable with `ZGW_OMO_BIN`.
The source compaction harness additionally supports `ZGW_COMPACTION_SOURCE_ROOT`;
for an already-patched candidate, set `ZGW_COMPACTION_IDLE_BASELINE=1` so the old
idle patch is not applied twice. Record actual-dist synthetic checks separately
from baseline source fixtures. Full-history security clearance, exact-source CI
and the applicable release/update permissions remain required.

## OMO 5.1.35 revision 8: completed-turn statistics

Revision 8 builds the separate `5.1.35-zgw.8` candidate. It preserves all ten
revision 7 patches and their 61 file bindings, then appends the existing
`omo-5.1.35-turn-stats.patch` and its full-file `tps.js` binding.
The combined manifest binds eleven patches and 62 files.
The sparse compaction fixture remains revision 7; the shipping-manifest guard
checks the combined chain against the compaction receipt plus the TPS binding.

The package handoff is `.omo/evidence/turn-stats-183/candidate8/package.md`,
with machine-readable provenance in `candidate.json` beside it. As-built and
first-RPC prepared tree and launcher identities are recorded separately.
Previous candidates and production current remain unchanged. This package
handoff does not claim native statistics propagation or live-provider checks.

## OMO 5.1.35 revision 7: idle application event metadata

Revision 7 builds the separate `5.1.35-zgw.7` candidate. It appends
`omo-5.1.35-compaction-idle.patch` after the nine unchanged revision 6 patches.
The patch changes six already listed files; the complete manifest still binds
61 files. Full pristine-file replay supplies all intermediate and final hashes.
The packaging fixture now applies five real compaction patches in order.

Idle application carries `blocking: false` through generated application and
AgentSession start/end events. Blocking application remains the default.
Provider, summary, model, prompt, transport and acceptance policy do not change.
Revision 6 provider evidence remains revision 6 execution, not revision 7 proof.
The package handoff is
`.omo/evidence/gateway-provider-compaction/b1-command33/candidate7.json`.
It binds the as-built candidate separately from first-launch preparation.
Previous candidates, installed engines, service state and public pins stay intact.

## OMO 5.1.35 revision 6: verified compaction package

Revision 6 builds `5.1.35-zgw.6` from pristine `5.1.35`. The existing five
patches stay byte-identical. Four patches follow them, in order:
`compaction-model`, `compaction-refusal`, `compaction-preservation`,
`compaction-intent` (each named `omo-5.1.35-<name>.patch`).

The manifest records complete pristine and final package file hashes for all
61 touched files. Per-patch input/output hashes are independently reproducible
from the pristine package; sparse unit windows are not manifest hash sources.
The fixture installer applies the four real patches to existing .5 windows
and rejects original-hash, order and final-hash mismatches without copying a
whole package per test. `engine-compaction-package` supplies those guards and
bounded actual installer mutations.

Selection stays within the current provider unless explicitly configured.
Failed compaction retains working context. Durable intent reaches the stored
summary and next payload. The .5 request-rule stream kind, awaited Claude
payload hook, response-only exactly-once decoration and `snapshot: false`
remain intact. Upstream/provider/schema pins and gateway/Android versions do
not change. The installed engine and previous .5 candidate are not modified.

Task6 evidence is in
`.omo/evidence/gateway-provider-compaction/attempt-01/task-6-candidate.json`
and `task-6-mismatch.json`. Standalone launcher/hash verification is packaging
evidence, not task7 provider, gateway continuity or UI approval.

## OMO 5.1.35 revision 5: request-only common rules (improvement 181)

`omo-5.1.35-request-rules.patch` forwards the existing response-loop
`streamKind` to `before_provider_request`. Missing and auxiliary kinds remain
excluded by the gateway extension. It also runs the payload hook on the final
Claude subscription SDK options and awaits it on both authentication paths,
before authentication environment values are attached.

The patch does not change context transformation or compaction. The gateway
loads `assets/agent/gateway-request-rules.md` separately from its base rules and
decorates only response requests. Claude's retained session fingerprints the
resulting SDK options; the gateway sets `snapshot: false` on the decorated
system prompt. Request text is not added to the conversation.

The manifest builds candidate `5.1.35-zgw.5` from the same stock version, with
the previous four patches intact and original/final hashes checked. A future
gateway release must include this manifest and patch so installation selects
that candidate. This source change does not replace the installed engine.
Regression and mutation checks are in `engine-request-rules` and
`agent-request-rules`; real bridge request capture is in
`test/contract/agent-request-rules.contract.test.ts`.

## OMO 5.1.35 revision 4: phantom attachment after a handoff reopen (2026-10-20)

The manifest now has `"revision": 4`, so `buildPatched` builds `5.1.35-zgw.4`.
`omo-5.1.35-phantom-attach.patch` is applied last and changes one file,
`modes/rpc/session-command-router.js`, which revision 3 already changes.

Why: production, 2026-10-20 13:02:11Z. After an engine handoff, the successor host
reopens each handoff-parked session with `router.reopenParked(entry)`, which calls
`open(command, undefined, { reply: false })`: an open with no connection. The
registry counts one attachment for every open, and no connection owns this one, so
nothing ever released it. The gateway's own `open_session` for main made the count
2. The rotation's `close_session` released only the gateway's attachment, so the
entry stayed open, `list_sessions` still listed it, and `rotateSession` threw
`session_retirement_unconfirmed`. The gateway cannot send a second close: a
connection that owns no attachment gets `unknown_session`.

Fix: `reopenParked` passes `releaseUnowned: true`. After such an owner-less open
succeeds, `releaseUnownedReopen()` releases that attachment as a detach (the same
claim as a dropped client's `releaseOwnedSession`): the retained entry stays open
at zero attachments, keeps its runtime and its path, and the next close by the
real owner finalizes it. A draining host or a non-retained entry keeps the count.

Tests: `test/unit/engine-phantom-attach.test.ts` applies the patch to the
revision 3 router in `test/fixtures/engine/phantom-attach/` (with the stock
`session-teardown.js` for the real attachment counting) and checks the manifest
hashes; `test/mutation/engine-phantom-attach.test.ts` mutates the patch lines;
`test/contract/reopened-rotation.contract.test.ts` drains a real engine host,
lets the successor reopen main, and rotates main through the real Hub. It fails
with `session_retirement_unconfirmed` on `5.1.35-zgw.3`.

## OMO 5.1.35 revision 3: question capability (bug 151, work 5c9aa410, 2026-10-20)

The manifest now has `"revision": 3`, so `buildPatched` builds `5.1.35-zgw.3`.
Revision 2 was never published; it is not reused, because a revision names one
exact set of patched hashes and a `5.1.35-zgw.2` folder built for tests would
then fail the hash check instead of being rebuilt.
`omo-5.1.35-question-capability.patch` is applied after the other two and
changes three files that the gateway port already changes. A session binding
keeps the capabilities of the connection that opened it; a successor host that
reopens a handoff-parked session opens it with no connection, so its questions
were degraded to a select plus a required "Anything else? (optional)" input.
`session-command-router.js` adds `sessionAdvertises()`, which the binding asks
at question time: the session's attached live connections decide, and with none
attached any live connection that advertised the capability does (the question
frame is replayed on attach). `connection-handler.js` uses it when the binding's
own capabilities lack "question". `connection-question-bridge.js` sends the
optional comment input with `required: false`.
Tests: `test/unit/engine-question-capability.test.ts` applies the patch to
fixture copies in `test/fixtures/engine/question-capability/` and checks the
manifest hashes; `test/mutation/engine-question-capability.test.ts` mutates the
patch lines; `test/contract/reopened-question.contract.test.ts` runs two real
engine hosts on one socket.

## OMO 5.1.35 revision 2: image replay (bug 150, work 14395e30, 2026-10-20)

The manifest now has `"revision": 2`, so `buildPatched` builds `5.1.35-zgw.2`
beside the published `5.1.35-zgw`, and the update path sees an engine change.
`omo-5.1.35-image-replay.patch` changes one more file,
`anthropic-subscription/cold-seed-images.js`. Every gateway model call is a
cold-seed replay of the whole history. Stock senpi re-sent the user's earlier
uploads there, and Claude Code saved each one as a new `images/N.png` with an
`[Image: source: ...]` line, which the model read as a new attachment. The
patch treats an answered user upload like an answered tool image: a one-line
note replaces it. Uploads of the turn in progress are still sent.
Tests: `test/unit/engine-image-replay.test.ts` applies the patch to the
pristine copy in `test/fixtures/engine/` and checks the manifest hashes;
`test/mutation/engine-image-replay.test.ts` mutates the patch lines.

## OMO 5.1.35 gateway port (for 0.8.0-beta.2, work 256e74a3, 2026-10-19)

`src/engine/compat.json` pins OMO 5.1.35 / senpi 2026.10.16 (thread schema 7,
unchanged). `omo-5.1.35-gateway-port.manifest.json` applies one combined patch,
`omo-5.1.35-gateway-port.patch`, to the same 30 files as the 5.1.30 set. It
carries all 5.1.30 concerns: task7, shared-auth, question-permission,
required-question and the required-question resume patch (bugs 32 and 69). The
two 5.1.30 patches are merged into one because both touch
`session-command-router.js`.

- Method: three-way merge per file (`git merge-file`, base = stock 5.1.30,
  ours = 5.1.30-zgw, theirs = stock 5.1.35). 12 files are byte-identical
  upstream; 14 changed files merged cleanly; 4 files had conflicts. Every
  conflict was a neighbor change, not a change of the same behavior, and keeps
  both sides:
  - `core/credential-accounts.js`: upstream renamed `defaultRepository` to
    `credentialPoolRepository`; the shared-auth `await storage.list()` stays.
  - `core/agent-session.js`: upstream added `queuedId` bookkeeping
    (`_nextQueuedId`, `_queuedMessages`, `_deliveredQueuedIds`) and the joined
    start `_continueWithQueuedInput`. The gateway `queueEpoch`,
    `resumeQueuedInput()` and the `retainedInput` continuation stay; the
    `retainedInput` branch runs first.
  - `modes/rpc/connection-handler.js`: upstream `abort` now goes through the
    effect ledger (`runAbort`); the gateway `resume_queued_input` case is placed
    before it.
  - `modes/rpc/session-command-router.js`: import lines only.
- Upstream did not absorb any gateway patch: per file, the added and removed
  line counts of the 5.1.35 patch equal those of the 5.1.30 patches.
- Upstream changes in the areas the gateway uses (senpi 2026.10.12-10.16):
  supervised hosts return `host_stopping` instead of `host_draining` for opens
  during a drain; `open_session.expectedHostInstance` and host lease evidence;
  successor hosts reopen retained parked sessions after an idle handover;
  host-generation connections no longer keep a shard alive; `unload_session`;
  queued input gets `queuedId`, `dequeue_message` and `edit_queued_message`;
  `steer`/`follow_up` `whenIdle: "start"`; a queued input without
  `clientMessageId` is restored once after a host restart; sessions on a shared
  host read the host runtime's credential store; `full-access` never prompts for
  a configured `ask` rule; the effect ledger (`effectId`) for `abort`,
  `set_model`, `set_thinking_level`. Per-model thinking memory
  (`modelThinkingLevels` and related keys) moved from `settings.json` to
  `<agent dir>/state.json` (senpi 2026.10.13); gateway code does not read these
  keys, and `model-thinking.contract.test.ts` now reads `state.json`. No
  onboarding change.
- The 5.1.30 manifest and patches stay for rollback: an update that fails
  points `omo/current` back at the existing `5.1.30-zgw` folder.
- License: `plugin/LICENSE` is byte-identical to 5.1.30 and
  `src/engine/omo-ai-LICENSE.md` is unchanged, so `omo/LICENSE-ACCEPTED.json`
  stays valid and the update asks for no new license consent. The permission
  notice in `package.json` is the same as in 0.8.0-beta.1, so the update asks
  for no new permission consent.

## OMO 5.1.30 required-question resume patch (bugs 32 and 69, work 250f8b1a)

`omo-5.1.30-gateway-port.manifest.json` now applies a second patch,
`omo-5.1.30-required-question-resume.patch`, after the combined port. It
changes four files (31 manifest entries in total):

- `ask-user/resume.js`: a resume record now carries `settlesDurably: true`.
  Such a record no longer ends the question, so an unanswered required
  question is asked again after every restart, not only the first (bug 32).
  A record without the flag (written before this patch) still ends the
  question, because a cancellation of that question left no other record. A
  call that has an `ask-user:interrupted` record is resumed even though its
  abort result exists (bug 69).
- `ask-user/tool.js`: a resumed question records every outcome, a silent
  cancellation included, as `ask-user:settlement`. Answered, cancelled and
  timed-out questions are therefore never asked again.
- `modes/rpc/multi-session-host.js` and `modes/rpc/session-command-router.js`:
  the host's SIGTERM/SIGHUP handler marks the host as stopping. A session
  closed after that writes `ask-user:interrupted` for each live required
  question and detaches it before its binding drops the UI request and the
  session is aborted, so the shutdown neither settles nor hides it. A user or agent abort and an explicit `close_session` write no
  such record and keep today's behavior (bug 69). Only the in-process session
  registry, the default of the socket host the bridge starts, is patched.

Tests: `test/contract/required-question-restart.contract.test.ts` (SIGKILL
and SIGTERM restarts) and `test/contract/required-question-resume-guards.contract.test.ts`
(mutation guards; `bun run test:mutation` runs
`test/mutation/required-question-resume.test.ts` against `ZGW_OMO_BIN`).
These tests fail on an OMO built from the previous manifest, including the
production `5.1.30-zgw` until it is rebuilt. Until then run local
`bun run test:all` with `ZGW_OMO_BIN` set to a candidate built from this
manifest; CI builds that candidate itself.

### Deploy steps (not run in work 250f8b1a)

Superseded. The production gateway is an npm install; it gets a rebuilt engine
through an npm release and `zigmini update`. Follow
[별도 승인 후 교체와 복구](#별도-승인-후-교체와-복구).

## OMO 5.1.30 gateway port (prepared for 0.7.0-beta.12, 2026-10-12)

Work `db50d778` prepares OMO 5.1.30 / senpi 2026.10.11 on `dev`. Production
stays on `5.1.19-zgw` until the beta.12 release work has deploy permission.
The check-only verdict and port come from work `d9cb9f59`
(`.omo/evidence/omo-5130-d9cb9f59/`).

- `omo-5.1.30-gateway-port.manifest.json` lists 27 files with original and
  patched SHA-256. `buildPatched("5.1.30")` applies one combined patch,
  `omo-5.1.30-gateway-port.patch`. It carries the same four concerns as the
  5.1.19 set (task7, shared-auth, question-permission, required-question).
  They were ported together, and several files carry more than one concern, so
  the port is not split per concern. The 5.1.19 patches stay for rollback.
- Required questions: `waitForAnswer: true` still never times out and has no
  hard cap (`ask-user/pending.js`, `schema.js`, dialog timers). Upstream's new
  `required` flag does not replace it. `required-question.contract.test.ts`
  covers this behavior.
- Onboarding: 5.1.30 has no startup `omo-onboarding:bootstrap` turn. When
  onboarding is not complete, the first prompt of an interactive session with a
  UI gets an `omo-onboarding:context` message. The plugin claims
  `<agent dir>/omo-senpi/omo-native/onboarding-completed` with an exclusive
  create (`wx`). When the file exists, the claim fails and nothing is injected.
  Production `~/.omo/agent/omo-senpi/omo-native/onboarding-completed` exists
  (read-only check, 2026-10-12), so main and work sessions get no onboarding
  context. No fix is needed. The release step below only checks that the marker
  exists. The contract fixtures select the onboarding wait by version
  (`test/fixtures/onboarding.ts`).
- `compat.json`: dev keeps OMO 5.1.19 / senpi 2026.10.10, as in beta.9. dev CI
  installs the production version, so a dev bump would turn dev CI red until
  the switch. The release PR bumps it to 5.1.30 / 2026.10.11 and runs the
  candidate CI.

### beta.12 release steps (not run in work db50d778)

1. In the release commit on `dev`, set `test/contract/compat.json` to
   `{"omo": "5.1.30", "senpi": "2026.10.11"}`. Open the release PR and require
   CI `unit`, `contract` and `android` to pass on the 5.1.30 candidate.
2. Merge the PR on GitHub with a merge commit. In the main checkout, run
   `git pull --ff-only origin main` and deploy gateway changes with `./deploy.sh`.
3. On `main`, run `./check-omo.sh 5.1.30 --accept`. It builds `5.1.30-zgw`,
   tests it, points `omo/current` at it and rewrites `compat.json`. Check that
   the resulting diff only touches what that command wrote.
4. Onboarding check: confirm that
   `~/.omo/agent/omo-senpi/omo-native/onboarding-completed` exists. If it is
   missing, stop and ask the user before restarting. Do not create it without
   permission.
5. Run `host/omo-bridge/restart.sh`. Use `--force` only if the user permits
   interrupting running turns.
6. Check `~/.zigmini-gateway/omo/current/node_modules/.bin/omo --version`
   (`omo 5.1.30`, senpi `2026.10.11`) and `/api/health` `"omo":"ready"`.

Rollback: `ln -sfn 5.1.19-zgw ~/.zigmini-gateway/omo/current`, then
`host/omo-bridge/restart.sh` and the same version and health checks. The
fixture change passes on 5.1.19-zgw too. Revert `compat.json` to 5.1.19 in a
follow-up PR only if 5.1.19 is kept.

## beta.10 release boundary (2026-10-08)

Release work `f81f93f2` keeps OMO `5.1.19` / senpi `2026.10.10` and the
`5.1.19-zgw` name, but rebuilds it. `omo-5.1.19-gateway-port.manifest.json`
now applies four patches (task7, shared-auth, question-permission and
`omo-5.1.19-required-question.patch`) to 27 files; the required-question patch
touches five of them. The build copies the stock 5.1.19 package and applies the
patches. It isn't an upstream upgrade or a compile.

The live `~/.zigmini-gateway/omo/5.1.19-zgw` directory was built from the old
23-file manifest, so it can't be reused. Activation steps:

1. Stage the new build in an isolated path with `buildPatched("5.1.19")` and
   check every manifest hash.
2. Run the candidate `bun run test:all` with `ZGW_OMO_BIN` set to the staged build.
3. Keep the prior installation for rollback.
4. After the release PR CI passes and the merge is deployed, replace the
   installation and restart the bridge with the existing
   `host/omo-bridge/restart.sh`.

These steps are planned. Actual results belong to the beta.10 release report.
`com.zigmini.omo-check` stays disabled and unregistered. No account, model or
compaction setting changes are part of this release.

## beta.9 release boundary (2026-10-06)

Work `95306d41` releases the previously prepared `5.1.19-zgw` candidate.
The release commit sets `compat.json` to OMO `5.1.19` / senpi `2026.10.10`;
candidate `test:all` and patched-candidate PR CI are required before activation.
The historical check-only results below remain unchanged, including their
one failed version test. They are not evidence that activation already happened.
Live version, restart, CI and resume evidence belong to the beta.9 release report.

The verification-only scheduler code ships in beta.9, but
`com.zigmini.omo-check` remains disabled and unregistered. The dev-only boundary
below records work `14bc7a50`'s original authorization; work `95306d41` adds
gateway deployment, not plist replacement or reservation activation.
Item 28 is documentation only. No account, model or compaction setting changes
are part of this release.

## 임시 OMO 검증 전용 절차

2026-10-06 사용자 결정(work `02e31b40`). work `ee398023`의 방식을
앞으로 새벽 04:00 버전 검증이 필요할 때도 사용합니다. 목표는 최신 OMO의
**교체 가능 여부와 필요한 패치 검증**입니다. 검증 완료는 운영 교체 완료가
아닙니다. 실제 교체는 아래의 별도 승인 절차로 분리합니다.

### 예약 상태와 기존 자동 교체의 차이

#### 최신 버전 변경 때만 검증

2026-10-06 사용자 추가 지시(work `14bc7a50`, command 2·3):
**매일 04:00 KST에는 최신 출시 버전만 조회합니다. 이전 검증 대상과 같으면
검증과 알림 없이 종료합니다. 최신 버전이 변경된 경우에만 후보와 패치를
검증합니다. 운영 OMO는 자동 교체하지 않습니다.**

- 비교 기준은 운영 `omo/current`가 아니라 **마지막으로 검증을 시도한 최신
  버전**입니다. 성공 여부와 무관하게 시도 버전을 보존합니다.
- 최초 기준은 ee398023의 기존 검증 증거가 있는 `5.1.19`입니다.
  아래 "ee398023 기준 사례"의 후보·패치·검사 결과를 재사용합니다.
  첫 예약 조회가 `5.1.19`이면 다시 검증하지 않습니다.
- 같은 버전이면 후보 빌드, 패치 포팅, 테스트, 새 작업 생성과 사용자 알림을
  모두 생략합니다. 같은 버전의 실패 또는 컨펌 대기는 기존 작업에서 처리합니다.
  예약이 매일 새 작업이나 자동 재실행을 만들지 않습니다.
- 최신 버전 조회 실패는 버전 변경이 아닙니다. 이전 시도 버전을 유지하고
  후보 검증을 시작하지 않습니다.
- 새 버전은 조회 시 한 번 고정합니다. 중복 예약은 같은 검증을 동시에
  시작하지 않습니다. 아래 전체 검증 순서와 변경 경계를 적용합니다.
- 04:00 진행 상황은 기록과 작업 상태에만 남깁니다. 성공은 조용히 끝냅니다.
  사용자 컨펌이나 조치가 필요한 문제만 07:00 KST 이후 기존 보고 경로로
  알립니다. 일반 `/api/notify`의 시간 정책은 바꾸지 않습니다.

#### 안전한 예약 재개 조건

- 2026-10-06 work `788baa8c`에서 `com.zigmini.omo-check`를
  `disable` + `bootout`했습니다. work `14bc7a50` command 4의 최신 허가는
  **예약 전용 위임·무알림 계약의 구현·검사·dev 머지/push까지**입니다.
  main 반영·배포, plist 교체·enable·bootstrap과 예약 활성화는 하지 않습니다.
  예약은 disabled·미등록 상태로 유지하며, 코드는 운영 배포 대기입니다.
- 기존 [check.ts](../check.ts)의 `--nightly`는 검증 전용이 아닙니다.
  테스트를 통과하면 `applyVersion`이 유지보수 잠금을 얻고 `pin`으로
  `omo/current`와 `src/engine/compat.json`을 바꿉니다. 이어서
  `restartAndVerify`가 운영 native OMO를 재시작하고 확인합니다.
  실패 시 이전 버전 복구를 시도하며, 확인되지 않은 상태는 보류로 남깁니다.
- `--accept`도 같은 유지보수 경로에서 `current`와 `compat.json`을
  바꿉니다. 다만 native 재시작은 하지 않습니다. 옵션 없는 일반 실행만
  설치·후보 빌드·검증·결과 기록에서 끝납니다.
- 기존 `--install-nightly`는 `latest --nightly`를 04:00에 실행하는
  launchd 작업을 등록합니다. 임시 절차와 충돌하므로 기존 예약을 그대로
  재활성화하면 안 됩니다. work `14bc7a50`의 자동화 구현 허가는 운영 교체,
  브리지 재시작 또는 무관한 게이트웨이 제품 코드·테스트 변경 허가가 아닙니다.
  실제 영속 활성화에는 별도 main 반영과 게이트웨이 배포가 필요합니다.
  아래 운영 반영 단계를 별도로 허가받습니다.

#### 검증 전용 실행·상태·보고 경로

- 호스트 엔트리는 `bun host/omo-check/scheduler.ts`입니다. 인자를 받지 않으며
  후보 설치·테스트나 운영 변경 명령을 직접 실행하지 않습니다.
  기존 `check.ts latest --nightly`와는 별도 엔트리입니다.
- 엔트리는 기존 토큰으로 `GET /internal/omo-check`의 마지막 시도 버전을 읽고
  npm 최신을 한 번 조회합니다. 다를 때만 고정한 `{version, checkedAt}`을
  같은 경로에 POST합니다. 조회 실패나 잘못된 응답은 실패 종료하며,
  전달 응답이 불명확한 POST를 자동 재전송하지 않습니다.
- `src/omo-check.ts`가 trusted listener·Bearer 인증을 확인합니다. 요청자는
  버전과 조회 시각만 보낼 수 있습니다. 임의 명령·cwd·실행 옵션을 받지 않습니다.
  main 세션을 가장하지 않고 고정된 `main` 대화 소유의 기존 WorkItem을 만듭니다.
  호스트 저장소 경로는 `ZGW_OMO_CHECK_CWD`로 지정합니다. 미설정이면 시작을 거절합니다.
- 게이트웨이 자신의 Store 트랜잭션이 `omo-check.last-attempted-version`,
  `omo-check.work.<work ID>`와 일반 작업/명령을 함께 기록합니다.
  초기값은 ee398023의 `5.1.19`입니다. `omo-check:<버전>` requestKey로
  중복과 이미 시도한 버전으로의 되돌림도 재실행하지 않습니다.
  예약은 운영 DB를 별도 프로세스로 열지 않습니다.
- WorkRouter가 보존되는 native worker에 `ZGW_WORK_COMMAND`를 전달합니다.
  `src/omo-check-instructions.ts`의 고정 지시가 아래 전체 절차를 위임합니다.
  담당자는 그 작업의 OMO입니다. 패치별 판단·포팅, 비교 검사, 정리,
  증거 보존과 최종 보고까지 수행합니다. 모델의 판단 작업을 순정 후보 시험으로
  대체하지 않습니다. 후속 사용자 컨펌은 같은 작업의 확인함으로 받습니다.
- 보고의 `details`는 `verdict`(`가능`/`조건부 가능`/`불가`),
  `requiresUserAction`, 버전·소스 SHA·후보 경로·패치 근거·검사 결과·남은 조건·
  정리 내역·운영 미변경 근거를 포함합니다. 진행과 정상 성공은 기록만 보존합니다.
  실패·질문·조건부 결과와 불완전한 완료 보고는 07시 이후 기존 main 보고 경로로
  전달합니다. `waiting`은 `requiresUserAction:true`일 때 전달합니다.
- 이 작업에 속한 질문·권한 카드의 능동 전달도 07시까지 보류합니다.
  기존 확인함에는 durable 결정 상태를 보존합니다. 일반 작업 보고, 일반 질문과
  `/api/notify`는 이 정책을 적용하지 않습니다.
- 예약 worker의 native `notify`도 main 채팅으로 직접 전달하지 않습니다.
  일반 상태 알림은 작업 기록에만 남깁니다. native error는 명령 수신이나 작업
  완료 상태를 바꾸지 않는 runtime alert로 기록해 같은 07시 보고 경로로 보냅니다.

#### npm 구조에서의 역할 (npm 배포 계획 Todo 13)

- `check-omo.sh`와 `host/omo-check/check.ts`는 **개발자 명령**입니다. checkout에서만 쓰며 `bin`에 없고, 패키지에서 `test/`가 빠지므로 설치자는 실행할 수 없습니다. 설치자 쪽 확인은 `src/engine/`의 어댑터 `smoke`(Todo 8)입니다.
- 엔진 고정 버전은 zigmini 릴리스가 정합니다. `--accept`는 통과한 후보로 `src/engine/compat.json`을 씁니다. 그 값이 다음 릴리스에 담기고, 설치기 `src/engine/install.ts`가 설치 때 그 버전을 설치합니다. 이 맥의 `omo/current` 교체는 지금처럼 별도 승인 절차입니다.
- 후보 설치 폴더와 패키지 이름은 `src/engine/omo-ai.ts`(`omoAi.installDir`, `ENGINE_PACKAGE`)가, 홈과 로그 경로는 `src/runtime/paths.ts`가 정합니다. 시험은 `ZIGMINI_HOME`(또는 `ZGW_HOME`)을 임시 폴더로 바꿔 운영 홈과 분리합니다.
- 테스트 실행은 무거운 명령 슬롯 `omo-check`를 얻습니다(Todo 1, `host/heavy-slot.ts`).
- 테스트 묶음이 실패하면 체크 JSON(`omo/checks/*.json`)에 실패 시각의 `processes`(`ps -axo pid,ppid,rss,etime,command` 중 bun·omo 프로세스, 메모리 큰 순서 최대 50개, 비밀 값 인자는 가림)와 `slots`(슬롯 폴더, 우회 여부, 쥔 슬롯과 PID)를 남깁니다. 버그 58의 동시 부하 추정은 이 두 값으로 확인합니다.
- 예약 `com.zigmini.omo-check`는 disabled·미등록을 유지합니다.

구현 전 검사 계획과 조사 근거는
[`docs/omo-check-scheduler-plan.md`](../../../docs/omo-check-scheduler-plan.md)에 있습니다.
위 경로는 dev 코드의 동작이며 운영에는 아직 없습니다.

#### 별도 허가가 필요한 운영 반영

1. 검증된 변경을 기존 main PR/CI 절차로 반영합니다. 게이트웨이 API·보고 정책
   변경은 npm 릴리스와 `zigmini update`로 운영에 반영합니다. 릴리스 범위·번호는 별도 결정합니다.
2. main의 `host/omo-check/scheduler.ts`와 관련 모듈이 영속 경로에 있는지 확인합니다.
   `renderSchedulerPlist`로 검증 전용 plist를 준비합니다. worktree 경로는 쓰지 않습니다.
3. macOS 현지 시간대가 KST인지 확인합니다. calendar는 Hour 4 / Minute 0이고
   RunAtLoad·KeepAlive가 없습니다. 렌더 함수는 서비스나 파일을 바꾸지 않습니다.
4. 별도 활성화 허가 뒤에만 보존 plist를 교체하고 enable+bootstrap합니다.
   정확한 ProgramArguments와 enabled·등록 상태를 확인합니다.

이 작업에서는 위 단계를 실행하지 않습니다. 전체 beta.9 배포, 운영 OMO 교체와
브리지 재시작도 포함하지 않습니다.

### 검증 순서와 변경 경계

1. 시작 시 `npm view omo-ai@latest version`으로 최신 버전을 확인하고
   해당 검증의 대상으로 고정합니다. 조회 시각, 정확한 OMO/senpi 버전,
   운영 `omo/current` 대상과 실행 파일 경로, 기준 소스의 브랜치·커밋 SHA를
   기록합니다. 도중에 `latest`가 바뀌어도 대상을 바꾸지 않습니다.
2. 기존 `~/.zigmini/omo/checks/*.json`,
   `~/.zigmini/logs/omo-check.log`, `omo/blocked`의 실패를 읽습니다.
   게이트웨이 전용 패치별로 상류 반영 여부, 유지·수정·제거 필요성과 근거를
   기록합니다. 패치가 적용된다는 사실만으로 상류 미반영을 판단하지 않습니다.
3. 필요한 OMO 패치를 운영과 분리된 후보에 포팅합니다. 순정 설치와 운영
   디렉터리는 수정하지 않습니다. 버전별 패치와 매니페스트의 원본·결과 SHA-256을
   확인하고 기존 `buildPatched`로 시험 홈(`ZIGMINI_HOME`으로 지정한 임시 폴더)의
   `omo/<버전>-zgw`를 만듭니다. `omo/current`는 바꾸지 않습니다.
4. 게이트웨이 제품 코드 또는 게이트웨이 테스트 수정이 필요하면 **적용 전에**
   원인·영향·변경 파일과 범위를 보고하고 사용자 컨펌을 받습니다.
   후보용 OMO 패치·매니페스트 포팅과 게이트웨이 코드·테스트 수정은 별개입니다.
   `check.ts` 등 자동화 수정도 컨펌 대상이며, work `14bc7a50`에서는
   검증 전용 예약 자동화 범위만 명시적으로 허가받았습니다. `ee398023`에서 승인한
   `src/work.ts`와 session-reload 테스트 두 건은 미래 작업의 포괄 허가가 아닙니다.
5. 고정한 버전으로 `./check-omo.sh <버전>`을 실행합니다.
   `--accept`, `--nightly`, `--install-nightly`는 붙이지 않습니다.
   현재 `check.ts`는 `senpi-rpc`, `omo-plugin`, `provider-accounts`
   계약 테스트와 단위 테스트를 실행합니다. 타입 검사와 전체 계약 테스트는
   이 검사에 포함되지 않으므로 다음 비교 결과와 구분합니다.
6. **같은 소스 트리**에서 운영 버전과 후보를 각각
   `ZGW_OMO_BIN=<각 버전의 절대 실행 파일 경로> bun run test:all`로 비교합니다.
   소스 SHA, 실행 명령, 런타임, 패치·매니페스트 해시, 환경과 로그 경로를
   결과에 묶습니다. 컨펌한 코드 수정으로 입력이 바뀌면 영향을 받는 비교를
   새 소스 기준으로 수행합니다. 같은 입력으로 이미 얻은 증거는 재사용합니다.
7. 기존 [계약 테스트 harness](../../../test/contract/harness.ts)와
   [fake-model](../../../test/fixtures/fake-model.ts)을 사용합니다.
   테스트의 HOME·agent·session·DB·포트는 운영과 분리합니다.
   운영 계정·인증 설정 변경과 유료 모델 호출은 제외합니다.
   운영 배포, 브리지/OMO 재시작, launchd 활성화도 사전 검증에 포함하지 않습니다.
8. 테스트 소유 프로세스와 임시 환경만 정리합니다. 후보 설치, 원본 설치,
   로그, 체크 결과 JSON과 검증 산출물은 보존합니다.
   운영 프로세스나 다른 작업의 자원을 정리하지 않습니다.

### 판정과 최종 보고

실패를 예상했다는 이유로 통과로 바꾸거나 테스트를 약화하지 않습니다.
`compat.json`이 운영 버전을 가리켜 후보의 `versions` 테스트만 실패한 경우도
그 실행은 실패입니다. 사전 검증을 통과시키려고 `compat.json`을 바꾸지 않습니다.
후보 버전 반영은 별도 컨펌한 릴리스 변경으로 처리합니다.

| 판정 | 근거 |
| --- | --- |
| 교체 가능 | 정한 검증과 후보 버전 기준 로컬 `test:all`을 모두 통과했고 미검증 조건이 없음. 실제 교체는 별도 사용자 승인 필요 |
| 조건부 교체 가능 | 남은 조건과 실패 원인을 특정했으나 후보 기준 로컬 시험 또는 일부 검증이 남음. 조건을 통과하기 전 교체하지 않음 |
| 교체 불가 | 미해결 기능 회귀, 필요한 패치 누락 또는 원인이 확인되지 않은 실패로 호환성을 입증하지 못함 |

최종 보고에는 다음을 모두 적습니다.

- 판정, 운영 기준 버전과 후보 버전, 기준 소스 SHA와 후보 절대 경로.
- 패치별 상류 반영 여부, 유지·포팅·제거 상태와 코드·해시·시험 근거.
- `check.ts`와 두 버전의 `test:all` 결과(통과/실패 수·종료 코드),
  재사용한 증거, 남은 조건과 미검증 항목.
- 릴리스 변경에서 `compat.json`을 후보 버전으로 반영한 트리의 **후보 기준 로컬 `test:all`**을
  통과시켜야 하는지 여부. 운영 버전 기준 실행은 후보의 증거가 아닙니다.
  배포 절차에서 GitHub CI는 뺍니다(2026-11-20 운영자 결정).
- 별도 승인 후 교체·복구 절차, 예약 상태, 운영 미변경 여부와 정리한 테스트 자원.

### ee398023 기준 사례

2026-10-05의 후보는 `5.1.19-zgw`(senpi `2026.10.10`),
운영 기준은 `5.1.10-zgw`(senpi `2026.10.1-3`)입니다.
후보 경로는 `~/.zigmini-gateway/omo/5.1.19-zgw`입니다.
기능 커밋 `ccdd08d`, 비교 검사 커밋 `efef70a`, dev 머지
`763fcd5229e3097796f9d1c3b768640bd632b74b`를 구분합니다.
`efef70a`와 dev 머지는 같은 Git 트리
`d0e536c24907e9237f885eda3a5472f69d08b49b`입니다.

| 검사 | 단위 통과/실패 | 계약 통과/실패 | 실행 결과 |
| --- | --- | --- | --- |
| 후보 `check.ts 5.1.19` (앞선 검사) | 588/0 | 선택 계약 29/0 | 통과 |
| `efef70a` 운영 기준 `test:all` | 594/0 | 전체 계약 68/0 | 종료 코드 0 |
| 같은 트리 후보 `test:all` | 594/0 | 전체 계약 67/1 | 종료 코드 1 |

후보 실패는 `versions.contract.test.ts` 한 건입니다. `compat.json`은
OMO `5.1.10` / senpi `2026.10.1-3`인데 후보는 `5.1.19` /
`2026.10.10`이므로 불일치했습니다. 판정은 **조건부 교체 가능**입니다.
[dev CI 37324089788](https://github.com/redacted/zigmini-gateway/actions/runs/37324089788)는
성공했으나 `compat.json`의 `5.1.10-zgw` 기준입니다.
릴리스 PR에서 후보 버전 기준 CI를 통과시켜야 합니다.

근거 파일(호스트 로컬, 재실행하지 않고 보존):

- `~/.zigmini-gateway/omo/checks/2026-10-05T14-06-25-055Z-5.1.19-zgw.json`.
- `~/Developer/zigmini-gateway-wt/omo-5119-ee398023/.omo/evidence/omo-5119-ee398023/`의
  `run-final.sh`, `final-status.txt`, `final-test-all-default.log`,
  `final-test-all-5.1.19-zgw.log`.
- 패치별 근거는 아래 "OMO 5.1.19 gateway port" 절과
  [버전별 매니페스트](omo-5.1.19-gateway-port.manifest.json)에 있습니다.
  shared-auth와 question-permission은 유지했고 task7은 새 버전에 포팅했습니다.

### 별도 승인 후 교체와 복구

이 절은 사전 검증에서 실행하지 않습니다. 사용자 교체 승인과 남은 검증 조건의
충족을 먼저 확인합니다. 저장소의 [업데이트 절차](../../../docs/operator.ko.md#업데이트-절차)와
버전·릴리스 규칙을 따릅니다.

1. 릴리스 변경에서 후보의 `compat.json`, 패치 매니페스트와 필요한 게이트웨이 변경을 반영합니다.
   후보를 반영한 릴리스 트리에서 로컬 전체 시험을 통과시킨 뒤 승인된 PR을 GitHub에서
   merge commit으로 머지합니다. main 체크아웃은 `git pull --ff-only`로 갱신합니다.
2. 사용자 허가 뒤 npm에 발행합니다. [미해결 과제](../../../docs/open-issues.md)의
   Opus 재시작·압축 문제를 확인합니다.
3. 사용자 허가 뒤 설치된 게이트웨이를 웹 설정의 "업데이트" 또는 `zigmini update`로
   업데이트합니다. 업데이트가 새 버전의 엔진(패치 포함)을 `~/.zigmini/omo`에 설치하고
   `current`를 바꿉니다.
4. 실행 버전(`/api/health`, 채팅 `/version`)과 `"omo":"ready"`를 확인한 뒤
   운영 교체 완료로 보고합니다.
5. 업데이트의 상태 확인이 실패하면 업데이트가 이전 버전과 이전 엔진으로 되돌립니다.
   손으로 되돌릴 때는 `zigmini update <이전 버전>`을 실행하고 같은 버전·헬스 확인을 합니다.
   후속 후보에서는 이전 버전과의 호환성과 `compat.json` 복구 필요성을 따로 보고합니다.

예약 재개는 운영 교체 승인과도 별개입니다. 현재 재개 허가와 배치 조건은
위 "안전한 예약 재개 조건"을 따릅니다.

## Production build through beta.8 (historical baseline)

- The gateway runs `~/.zigmini-gateway/omo/current` -> `5.1.10-zgw`. Production
  startup does not set `ZGW_OMO_BIN`; the bridge resolves `omo/current`.
  `ZGW_OMO_BIN` is for tests only.
- `buildPatched` in `host/omo-check/check.ts` builds `5.1.10-zgw`:
  1. Copy the untouched stock install `~/.zigmini-gateway/omo/5.1.10` to
     `5.1.10-zgw.partial`.
  2. Check every original hash in `omo-5.1.10-gateway-port.manifest.json`.
  3. From `node_modules`, run `git apply --check`, then apply the patches
     listed in the manifest.
  4. Check every patched hash, then rename the copy to `5.1.10-zgw`.
  A failed build leaves no directory. The stock install is never modified.
- `check.ts` does this automatically for any version that has
  `omo-<version>-gateway-port.manifest.json`, then tests the `-zgw` build.
  A version without a manifest is tested as stock. Pinning requires
  `--accept` or `--nightly`; neither is part of the temporary check-only flow above.
- Build by hand from the repository root:
  `bun -e 'import { buildPatched } from "./host/omo-check/check.ts"; console.log(buildPatched("5.1.10"))'`
- The 2026-10-04 build is byte-identical to the earlier staged copy
  `zigmini-gateway-artifacts/omo-5.1.10-gateway-port` (`diff -r` is empty).

The sections below record why each patch exists.

## OMO 5.0.1 shared-auth correction (history; not in production)

`senpi-2026.9.27-shared-auth.patch` targets `@code-yeongyu/senpi`
2026.9.27 inside the gateway's OMO 5.0.1 **task7 staged runtime**. It is an
offline dependency patch, not a bridge extension, account alias, private auth
copy, or change to the user's credentials.

## Cause and correction

`AuthStorage.create()` reuses the process's shared file read state. On a matching
revision its constructor returns before populating its separate `data = {}`
snapshot. Native account commands use that empty synchronous snapshot, while
model authentication uses the populated asynchronous read state. Thus model
requests can work while `/gpt-account` reports no accounts.

The patch makes synchronous storage access use the same read state as async
credential resolution. Synchronous writes invalidate its file revision.
Account enumeration first refreshes metadata through `list()`, so external CLI
changes are visible without resolving API-key commands or exposing credentials.
The normal account implementation still validates IDs and atomically changes
only the requested pin.

## Exact tested artifact

The runtime used by the live native process was:

```text
~/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/
  .omo/runtime/omo-5.0.1-task7
```

Its `node_modules/omo-ai/bin/lib/package-paths.js` deliberately selects
`dist/cli.js`, **not** `dist/bundle/cli.js`. Relative RPC workers also load the
unbundled graph. The stock `~/.zigmini-gateway/omo/current` link pointed at
5.0.1 but was not the active executable override. Do not patch that unused copy
and claim activation.

SHA-256 under `node_modules/@code-yeongyu/senpi`:

| File | Original | Patched |
| --- | --- | --- |
| `dist/core/auth-storage.js` | `4c27638123474a1331e35ac8d1c2a068c11db20b6258f0898516c584bd8dfbb7` | `33fd2b866540625979033a685ff7512e21fb52aa940a5a1780d78ce40da94824` |
| `dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `bc42d034cd9b8290cae07b331881e647257a893adfd4750bb3f833714c9bb468` |

The patch's forward check passes against the original; its reverse check
passes against the tested candidate. No live package was modified.

## Integration and later activation

1. Merge the verified feature commit into current `dev`, then run
   `ZGW_OMO_BIN=<candidate>/node_modules/.bin/omo bun run test:all` there.
   Promote verified `dev` to `main` under the repository's normal policy.
2. Stage a new package-only copy of the **active task7 runtime**, preserving its
   existing gateway patches. Never overwrite the loaded runtime directory.
   Check the original hashes above. From the staged
   `node_modules/@code-yeongyu/senpi` directory, check and apply this patch:

   ```sh
   git apply --check /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   git apply /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   ```

   Check the patched hashes. Keep the tested unbundled launcher selection.
   A stock bundled package requires the equivalent upstream TypeScript fix
   and a rebuilt bundle; this two-file patch alone does not fix that bundle.
3. Run the complete contract suite with `ZGW_OMO_BIN` pointing explicitly at
   the staged executable. The runtime acceptance gate now includes
   `provider-accounts.contract.test.ts`, so an uncorrected candidate cannot
   silently pass the old account-blind acceptance check.
4. Activation is a separate, currently unauthorized operation owned by main
   orchestration. Use its guarded native maintenance procedure only after
   real quiescence. Restore the same conversation/session paths, Goal/history,
   Astra/high selection and peer sessions. Do not use `zigmini stop`, a blind kill,
   or restart voice services. Ship gateway code only through an npm release and
   `zigmini update` if a gateway replacement is needed.
5. A session-only extension reload cannot replace a cached core AuthStorage
   module. A guarded native replacement is required. Afterwards verify
   `/gpt-account` metadata without pinning anything merely to test it.

No push, merge, release, deployment, pin change, or native activation was
performed for this fix.

## Selection scope

`/gpt-account pin <id>` changes the provider's pin in shared global
`~/.omo/agent/auth.json`. It is **not session-local**. Other gateway sessions
and CLI processes using that file see the preference on subsequent account
resolution. The existing pool prefers an available pinned account over
session affinity; a blocked pin can still fall back according to pool policy.
An in-flight request is not interrupted by this metadata change.

Before any real production switch, explain that global impact and confirm the
desired existing ID. The isolated tests use synthetic credentials only; they
do not switch the user's account, log in, log out, reorder credentials, or
create/delete real accounts.


## OMO 5.1.10 gateway port (in production since 2026-10-04)

The patches were first staged on a `cp -a` copy of the stock
`~/.zigmini-gateway/omo/5.1.10` install. This is OMO 5.1.10 / senpi
2026.10.1-3. Production now runs the `5.1.10-zgw` build described above.

- `omo-5.1.10-task7.patch` ports all 15 task7 senpi/dependency files
  plus launcher selection. RPC state projection moved into
  `rpc-session-state.js`; continuation fencing lives in the new
  `_continueAgentAfterCurrentRun` admission helper. pi dependencies are
  hoisted in this prefix, not nested below senpi.
- `omo-5.1.10-shared-auth.patch` uses a shared synchronous getter/setter,
  invalidates revisions on writes, refreshes account enumeration with
  `list()`, and preserves loaded/busy-read bookkeeping.
- `omo-5.1.10-question-permission.patch` restores task7's preset-based
  question-tool authorization. Stock 5.1.10 bypasses permission checks for
  `ask_user`, `request_user_input`, and `ask_user_question`. The existing
  read-only question contracts wait for that authorization before answering
  the question. The fix removes only those exemptions, leaving all other
  new internal-tool policy intact. It does not grant permissions or weaken tests.

All patches apply **from the new prefix's node_modules root**, with standard
context and no fuzzy or zero-context flags. Check all original hashes against
`omo-5.1.10-gateway-port.manifest.json` before applying, then all patched hashes.
Never apply these patches inside a reference or loaded runtime.

`buildPatched` performs exactly these checks; do not apply the patches by hand.

The launcher always selects `dist/cli.js`. Unbundled RPC worker URLs remain
relative to `session-worker-client.js` and resolve to `session-worker.js`,
which imports the same patched graph. Bundles and source maps are deliberately
unchanged; debugging maps therefore do not describe the port's added lines.
Generated task7 Python caches and its convenience worker shell wrapper are not
package changes and are not copied.

`test/contract/compat.json` on `main` records OMO 5.1.10 / senpi 2026.10.1-3.

Production switched to this build with an ordinary bridge restart after `dev`
passed `bun run test:all` with it. The separate account-cutover path was removed
on 2026-10-04.

SHA-256 for every changed file (paths below are relative to node_modules):

| File | Original | Patched |
| --- | --- | --- |
| `@code-yeongyu/senpi/dist/core/agent-session.d.ts` | `f65188fdc14c304ef0740e4432547b512949b631c8bb94941e87a3e31faaf575` | `a683e054b452eaa4ef846f60814d17132ba97150f3cb11f51e3961086e01787a` |
| `@code-yeongyu/senpi/dist/core/agent-session.js` | `f558b54146a98c63b831023abca0bfa0f29f85b2fa09641cd5b6871152aa1d1b` | `e7c1459867832ac199f93a7881c3ff7c0f51de9fc7eadec64dc6f94db0fc59db` |
| `@code-yeongyu/senpi/dist/core/auth-storage.js` | `fc7de500c5cc5a0e25811c599ae969e5984aacb51549082e9309b3c8cce562b3` | `7d62b779dc67a86e925317cd5ff2aec56a62d977559e652373b32cc49b282b71` |
| `@code-yeongyu/senpi/dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `30e8dd21ed90902cf97f6d266ecca46834d36a28630f38b19fe3338268535f0d` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.d.ts` | `8fb12fba44abc0066360248855951833eca3684b0d340579db3409afe8a2c767` | `33b3c3f0257ffa9c1fb2158e533b59a3fab21e4dbfd10779e94f4f25d3589b10` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.js` | `0cb3728dc72f402fe22c3a5d6bfd2b0d04c6f19e5b34a4bbba5bfd30036df76d` | `481473e54efa40db7026b8f7e746da3bd83fd576c86567cab2c9c182c2f4c6d2` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/index.js` | `57ae490fddda45e2f7c08da571099833df098147908e7249f0a93469c6f4ee4d` | `130f2abaad5549c11d05759ee8e0c47d781736d89f4077bacc4f50ae9b2d153b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/internal-tools.js` | `55e3bf1812cb479ea837fec6cf64b7c259c286ac33a3f9157b5f1c0720786728` | `e896a42e849d4ae162ee701e80defbf57dbd5ee0e55166589bd81a0c4fbe532b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/prompt.js` | `11831dcdd2db49018d84796ae48d43e3d449aa975941778f44eded8ab54f824f` | `002810a6356d107fa8fec9ee8b3e593f312188ef5cc31fa95af7cf95d5693da9` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/service.js` | `15a0771182bd9fd80c3e20b00c8fd9795814d2556b5fbcf0a462823bfa4afd28` | `24571076a4a54266eb0a5905baf54f8f143b243ebfa75b7c1b1a2e854d905acf` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/types.d.ts` | `24c8767ff56e8134c8578a78e5363b850c44a02e90ac36080787aa343f43d4b5` | `3f0c0876cf8a3fe64e92ddf30f9aabd761573ee8bfc16a25a17fed55ce10c3ba` |
| `@code-yeongyu/senpi/dist/core/extensions/types.d.ts` | `1d7142683ed9636c2add09e57d7511aa287d478331f5c4b65686186e09d444d7` | `de1e102a2c089de1301c7774d94745af09d0e706f0b1e3672317a5aec843a1ad` |
| `@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js` | `39bc9c952b48ebe2903848acd62e117cde5da1d5ecb85f661211c31093c5ec2d` | `8baa2cf4139841e9dab09b2aa259c4c871d9da37df2ccbdd0cbe853efe8cc522` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-input-validation.js` | `1f40000b46a453957d56e3143c0b0c7274084c726795f4abc980287c8007c20f` | `6f273100ff7088593fd247b2e392ced3ee5d8dc52915942128fe0861e7edf3ed` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-session-state.js` | `270dfd11183a92adc6118c3cce1ccb0a774d37588d4b2b285b6003a9a4a2c360` | `93698fbc411792eee407bf3c4f071a9d850443afff311a74dd0f11c5a7932054` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-types.d.ts` | `efbbf500e99762ec80f9997918b8503e8eab744b68c76a054e933e73ac74f450` | `1786bc153211ca5992e8112b6da530d340a227a8073e0ed57e5b65c8c5654958` |
| `@earendil-works/pi-agent-core/dist/agent.d.ts` | `af6ade5767e8e4ee03e02f61a411e49908116308e43c2f9c88dc6951d2e83dae` | `2455a29e9012a1dc2b4a961cd903c2e3926539fc8a3727a15e6ce9d88c27b080` |
| `@earendil-works/pi-agent-core/dist/agent.js` | `f121bd1f4ed2ceadffa4c3b6ff8a3dca91e38f8e9a671eb2eddc96f7fc2291cd` | `e95efadcc2a0db8fb84a80c6318423b81a7487138044f017958e6f0a889a5a79` |
| `@earendil-works/pi-ai/dist/types.d.ts` | `9aadf90d4d891205c300497683b2421dc5c49def76b462017ece06056e5ef0ef` | `601ad2f2fa99857198a4fb7f9eb88166c3e59cefef26dbebb1df962487ef0391` |
| `omo-ai/bin/lib/package-paths.js` | `da57bd6016ab85a0f65f53cde53ca3b2e8606e2efc515bcb592d637c24401e67` | `5b04c53e97e45832793963762f2af6dfedff00fe28e46a8a87061d64cfd3afb9` |

## OMO 5.1.19 gateway port (0.7.0-beta.9)

Stock `~/.zigmini-gateway/omo/5.1.19` is OMO 5.1.19 / senpi 2026.10.10.
`buildPatched("5.1.19")` builds `5.1.19-zgw` from it with
`omo-5.1.19-gateway-port.manifest.json` (23 files in beta.9, 27 files from
beta.10 with `omo-5.1.19-required-question.patch`; original and patched
SHA-256 for each). The beta.9 switch activates this build only after release
verification and owner checkpoints; `5.1.10-zgw` is retained for rollback.

Why the nightly check blocked 5.1.17: no 5.1.17 manifest existed, so the check
tested the stock install. Stock 5.1.17 and stock 5.1.19 both fail the same four
contract tests: the three `provider-accounts` shared-auth tests and the
`ask_user_question` replay to a new connection.

- `omo-5.1.19-shared-auth.patch`: same content as the 5.1.10 patch; it applies
  unchanged. Still required: stock 5.1.19 fails the three shared-auth tests.
- `omo-5.1.19-question-permission.patch`: same content as the 5.1.10 patch.
  Still required: stock `internal-tools.js` still exempts `ask_user`,
  `request_user_input` and `ask_user_question` from permission checks.
- `omo-5.1.19-task7.patch`: the 5.1.10 patch fails on nine files. The port
  starts from the 5.1.12 port (`feat/omo-5112-rollout-09740f57`, `912c484`),
  which also maps `clientInputId` into upstream `clientMessageIdentity`.
  On 5.1.19 that port fails six hunks; they were moved by hand:
  - `connection-handler.js`: `select` and `input` keep upstream
    `dialogCall(opts)` (`toolCallId`) and add `nativePermission` / `required`.
  - `permission-system/prompt.js`: the dialog options keep the upstream
    tool-call identity and add `nativePermission`; the feedback input is
    `required: false`; a feedback denial returns its `choice`.
  - `permission-system/service.js`: reply and cascade replies carry
    `correlationId` and `source`; `permission-system/index.js` imports
    `randomUUID`.
  - `rpc-session-state.js` / `rpc-types.d.ts`: `clientInputIdentity`,
    `atomicQueuedResume` and `queueEpoch` next to upstream
    `pendingModelSwitch`.
  Still required: senpi 2026.10.10 has no `resume_queued_input`, `queueEpoch`,
  `atomicQueuedResume`, `clientInputIdentity` or `nativePermission`
  correlation, and the gateway uses all of them (`src/hub.ts`, `src/work.ts`,
  `src/decisions.ts`, `host/omo-bridge/bridge.ts`). Upstream
  `clientMessageId` and permission `toolCallId` are different contracts.

The launcher still selects `dist/cli.js`, as for 5.1.10.

Two gateway changes ship with this port; both also pass with 5.1.10-zgw:

- `src/work.ts`: senpi 2026.10.6 (#2567) publishes `agent_settled` with
  `reason: "session_closed"` before it seals a session closed or parked
  mid-turn. The work router no longer reconciles on that event; it read the
  closing session and got `get_entries: unknown_session`.
- `test/contract/session-reload.contract.test.ts`: senpi 2026.10.5 (#1960)
  adds `memory` heap sizes to `list_sessions` rows. The test compares the rows
  without that field.

The beta.9 release commit sets `test/contract/compat.json` to 5.1.19.
Before production switches, local tests must explicitly select the candidate
with `ZGW_OMO_BIN`; the `versions` contract test compares it with `compat.json`.
