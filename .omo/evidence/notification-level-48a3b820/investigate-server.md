# Server notification investigation

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Scope: repository inspection only. No tests, production requests, notifications,
source edits, commits, installation, or deployment were performed.
Line references below are relative to this worktree and describe the inspected
source, not an implemented notification-level feature.

## Required contract

Exactly two shared, gateway-persisted modes:

1. `inbox-only`: default when no setting exists. Notify about inbox items.
2. `all-replies`: retain inbox notifications and notify for every completed
   individual main/work agent reply, not only the last reply of a turn or a
   terminal work report.

The identifiers above are proposed wire values, not existing APIs.
Do not introduce an off mode, per-device mode, browser-local mode, or sound mode.
Exclude user messages, text/thinking deltas, tool output, and internal summary
workers. Keep explicit `/api/notify`, scheduled reminders, routines, their
acknowledgements, and vibration-only delivery unchanged.

## Existing dispatch and inbox

| Surface | Evidence | Consequence |
| --- | --- | --- |
| Main event fan-out | `src/main.ts:859-868` filters through `OmoCheckNotifications.allow`, calls `questionNotifications.onEnvelope`, then publishes chat topics. | This is the existing inbox push attachment point. Do not bypass the scheduled-check visibility filter. |
| Phone push transport | `src/main.ts:339-345,377-382,409-412,431-440,827-850` uses paired WebSockets with `/ws?role=notify`; notify sockets do not subscribe to chat topics. | This is not an external push-provider API. Publishing a chat `message.final` alone does not notify the background app. |
| Question selection | `src/question-notifications.ts:35-45,77-105` accepts only `action.request` with `method: "question"`, removes `action.resolved`, and reconciles approval snapshots. | Existing phone notifications are narrower than the complete confirmation inbox. Select/confirm permission items are currently ignored. |
| Presence | `src/main.ts:391-402,423-426` and `src/question-notifications.ts:127-144` suppress question delivery while an identified web page is visible. | Preserve this existing inbox rule unless the parent implementation contract changes it. Do not accidentally use web presence as the all-replies mode switch. |
| Inbox records | `src/protocol.ts:70-114` exposes decision ID, revision, main/work scope, question/permission method, status, counters, and pagination. `src/store.ts:372,616` defines the unresolved inbox states as pending, submitted, and needs_review. | Use durable decision identity for inbox notifications; not a new chat message or browser-generated ID. |
| Inbox API | `src/main.ts:706-709` delegates to `DecisionService`; `src/decisions.ts:607-647` implements `GET /api/decisions`, `GET /api/decisions/:id`, `POST /api/decisions/:id/answer`, and `POST /api/decisions/:id/dismiss`. | Do not change answer routing to implement notification levels. A detail GET can reconcile native evidence; it is not a pure database read. |
| Inbox mutation input | `src/decisions.ts:73-98` validates expected revision and answer submission identity. | Notification acknowledgements must not be mistaken for answers, dismissals, or revision changes. |
| Scheduled OMO exceptions | `src/omo-check-notifications.ts:24,45-84,97-99` persists held action cards in settings and releases eligible unresolved items with their original IDs. `src/main.ts:347,405-408,443-445` also filters snapshots/history. | Keep these filters. Do not infer that explicit notify or normal schedules have this daytime hold. |

Default inbox coverage needs an explicit implementation change if "inbox" means
the full confirmation inbox, as required here. The existing unit test deliberately
ignores a permission select (`test/unit/question-notifications.test.ts:127-145`).
That expectation must change with coverage for main and work permission items.
This is a feature gap relative to the requested contract, not a source change
made during this investigation.

## Completed reply paths: all required server attachment points

### Main native replies

`src/main.ts:210-214` routes a native frame to WorkRouter first. Only frames not
claimed by WorkRouter reach `Hub.onEvent`.
`src/hub.ts:1688-1696` requires the current owned main session.
`src/hub.ts:1709-1726` separates assistant starts, text deltas, and thinking deltas.
`src/hub.ts:1728-1765` handles each native `message_end`:

- User and custom work-update messages follow consumption paths and return.
- Only assistant messages produce `message.final`.
- Each nonempty assistant text produces a final; the path is per message, not
  per `agent_settled` or `turn.completed`.
- Thinking has a separate `thinking.final`.
- The code currently emits text before checking aborted/error stop reasons.
  Therefore `message.final` alone is not proof of a successfully completed reply.
  The new notification selector must exclude aborted/error partials without
  changing their existing chat rendering.

The streaming mapping and aborted behavior have existing tests at
`test/unit/hub.test.ts:743-769`.
Tool-use assistant messages can be complete individual messages even when the
turn continues; recovery tests include them at `test/unit/hub.test.ts:1135-1148`.
Do not restrict notifications to `stopReason === "stop"`, which is the separate
turn-finished predicate (`src/hub.ts:2576-2579`).

### Main reply recovery

`src/hub.ts:1079-1085,2126-2144` recovers assistant answers from the native ledger.
`src/hub.ts:2341-2356` emits missed text as `message.final` with `recovered: true`.
`src/hub.ts:2572-2574` currently discards native identity and returns only texts.
Thus live-only handling misses replies completed during disconnection.

The source ledger already preserves entry ID, session association, role, text,
and stop reason (`src/hub.ts:2548-2567`).
Its append operation rejects stale reads and inserts repeated entries only once
(`src/store.ts:744-774`).
Use this native identity for reply notification recovery rather than a text hash.
Existing restart tests cover live reattachment and answers completed while down
(`test/unit/hub.test.ts:1110-1160`).

### Main-published work summaries

`src/work.ts:278-292` implements explicit work-update publication.
`src/store.ts:1456-1481` atomically appends one `message.final` with
`work_update_ids` and marks those updates with its event sequence.
Replay returns the original events; mixed published/unpublished requests conflict.
WorkRouter calls `onPublished` only for fresh publication.
`src/main.ts:259-263` passes that event through `hub.publishStored`.

This is a user-visible published reply/report path distinct from an ordinary
native worker message. Account for the committed publication once; do not count
each update ID as an additional reply. Do not count both the publication callback
and its subsequent chat envelope as two notifications.
Existing coverage: `test/unit/work.test.ts:763-773`.

### Work native replies, including intermediate messages

`src/work.ts:629-646` validates a current work binding and calls `onWorkEvent`.
`src/main.ts:277` currently forwards it only to `watcher.observe`.
WorkRouter claims the frame before main Hub routing (`src/main.ts:210-214`).
`src/work-watch.ts:340-351` observes assistant `message_end` for health state,
not notification text.

Consequently, subscribing only to main `message.final`, work status changes, or
terminal `completed` work reports cannot meet "every individual agent reply".
Add completed work-reply selection at the current-bound work-event/evidence path.
Use work ID plus durable session-entry identity, not command sequence alone:
one instruction can produce several assistant messages.

Recovery currently reads `get_entries` after the work cursor, falling back to a
whole-session read if needed (`src/work.ts:500-509,580-615`).
It applies custom `zgw.work_report` entries, not assistant text; it then advances
the cursor. Process eligible assistant entries before cursor advancement, and
deduplicate against live observation so recovered replies are neither lost nor
notified twice.

Reports are not substitutes for native replies. `src/work.ts:536-559` validates
report source identity, command identity and kind, then records work updates.
`src/work.ts:580-611` recovers the same reports; neither path proves every
assistant message was notified. Report HTTP/history replay already has coverage
at `test/unit/work.test.ts:583-600`.

### Excluded internal replies

`src/speech-summary.ts:52-67,109-126` owns separate summary-worker sessions and
uses their assistant messages internally. Selecting only current main sessions
and current WorkRouter bindings excludes these sessions. Do not attach an
unfiltered notification callback to every OMO `message_end`.

## Deduplication and persistence findings

1. Current question deduplication is in memory only.
   `src/question-notifications.ts:11-19,49-59,108-120,131-144` tracks per-connection
   sent IDs and per-device acknowledgements in Maps/Sets. Parallel sockets for
   one device do not receive duplicate active deliveries. An unacknowledged item
   is offered again after reconnect; a resolved item is removed. A process
   restart loses these acknowledgement Sets.
2. Existing question ACK acceptance requires an approved notify socket and an
   actually sent ID (`src/main.ts:431-440`;
   `src/question-notifications.ts:108-113`). Keep that boundary for new reply ACKs.
3. Main chat persistence is not notification deduplication.
   `src/store.ts:479-486,974-978` allocates a fresh stored sequence per append.
   `src/hub.ts:2483-2501` publishes that sequence but generates a new envelope ID
   on publication. Use stored sequence for already-committed publication identity,
   not envelope ID or millisecond timestamp.
4. Main recovery's current text Set (`src/hub.ts:2342-2353`) can collapse two
   distinct same-text assistant messages. A notification collector must not copy
   this strategy. Use `(session identity, entry ID)` and retain occurrence
   identity through live/recovery reconciliation.
5. `OmoEvent` has no required durable message-entry ID
   (`src/omo/client.ts:7-11`). Do not assume `event.id` or `message.id` is stable
   from this TypeScript contract. If the live frame cannot prove identity, use
   an acknowledged native entries read and the existing ledger/evidence path.
   Do not invent an ordinal from text or rely on a process-local counter.
6. Mode persistence and delivery persistence are separate concerns. A settings
   row can persist the shared mode. A durable keyed notification record plus
   per-device ACK state is needed if replay/restart must not create new alerts.
   Transport retry must retain the same notification ID; it is not a new reply.
   Absolute exactly-once delivery across a socket disconnect and an unreceived
   ACK cannot be guaranteed by server sends alone.

## Minimal proposed server changes

No changes in this section have been implemented.

1. Add a small typed notification-setting module backed by the existing Store.
   `src/store.ts:504-507,1038-1043` already supplies a persistent string key/value
   table, `getSetting`, and upsert-based `setSetting`. No new settings table or
   config environment variable is needed. Read missing/invalid stored values as
   `inbox-only`; reject invalid incoming writes rather than silently coercing.
2. Add `GET` and `PUT /api/settings/notifications` with `{ mode }` and a
   `notifications.updated` event. These names are proposals, not existing routes.
   Place routing after app authentication beside existing settings handlers
   (`src/main.ts:594-615,627-644`). Permit GET and PUT to the trusted web port and
   approved app clients so both edit the same gateway value. Unlike the voice
   setting, this must not accidentally inherit trusted-only PUT:
   `src/voice-api.ts:37-53` is a structural example, not the desired write policy.
   Reject malformed JSON, missing/unknown modes, arrays, and unsupported methods.
   Persist before publishing the accepted value.
3. Keep inbox eligibility independent of the two modes: both include inbox.
   Extend selection to the full unresolved confirmation inbox, including
   permission/select/confirm and needs-review cases. Prefer DecisionInfo IDs for
   durable identity and revision-aware updates, not fabricated question answers.
   Retain current presence suppression and scheduled-check filtering.
4. Add one completed-reply collector shared by the current main live/recovery,
   work live/recovery, and explicit publication paths described above. Keep
   notification records separate from chat history; do not manufacture chat
   messages to surface worker replies. Persist a unique source key and delivery
   state before fan-out. Suppress only repeated source identities, never repeated
   content. Exclude aborted/error fragments and empty/thinking/tool-only messages.
5. Fan out through approved background notify connections with a dedicated reply
   payload/ACK, not through `ReminderLoop.notify`. Reusing timestamp-based
   `notice:` reminders would couple reply deduplication to explicit/schedule
   reminder semantics (`src/schedule/reminders.ts:213-227`). Use one inbox channel
   and one reply channel identity per logical item; do not send an extra inbox
   copy merely because all-replies is enabled.
6. Apply mode selection when accepting new reply-notification occurrences.
   Switching to all-replies must not flood historical chat; switching back must
   stop outstanding reply delivery without suppressing inbox or explicit
   reminders. Define the persisted eligibility/cursor boundary so restart and
   mode toggles do not backfill old replies.

Proposed touched server areas: a notification-setting/dispatch module,
`src/main.ts`, the narrow main reply/evidence sites in `src/hub.ts`, the narrow
work event/evidence sites in `src/work.ts`, and keyed notification storage in
`src/store.ts`. Reuse the existing ledger; do not refactor native routing,
turn-completion authority, decision answering, scheduling, or report validation.

### Phone compatibility and vibration constraint

The app currently parses only reminders and question notifications, posts them,
and ACKs only after successful posting
(`android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt:81-99`).
The question parser requires an action ID
(`android/core/src/main/kotlin/dev/zigmini/core/QuestionNotifications.kt:18-34`).
Therefore a new reply event needs a corresponding app parser/notifier path;
a server-only new envelope is not a complete user-visible feature. Do not
mislabel a reply as a question with a fake action ID.

Current gateway-scoped channels use `setSound(null, null)` and
`enableVibration(true)`; existing user channel choices are retained
(`android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt:62-79`).
Preserve those defaults for replies. Existing notifications use stable item tags
and `setOnlyAlertOnce(true)` (`ReminderNotifier.kt:106-145`), which is relevant
to transport retry without repeated vibration.

Explicit `POST /api/notify` stays trusted-only and calls `reminders.notify`
(`src/main.ts:583-586`). Routine tests stay at
`POST /api/routines/:id/test` (`src/main.ts:588-592`).
Scheduled firing, resend, and ACK logic stays in
`src/schedule/reminders.ts:166-227`, with existing fan-out and hello resend in
`src/main.ts:349-359,409-420`. Neither mode should gate these paths.

## Existing verification commands and prerequisites

All commands below are plans only. No command was run during this investigation.
Run from the worktree above. Use installed project dependencies and the committed
`bun.lock`. The declared runtime is Bun >=1.4.0 on Darwin arm64
(`package.json:45-53`); development tools are declared at `package.json:65-70`.
Do not launch a production gateway, bridge, voice service, or real phone test.

| Verification | Existing command | Evidence / prerequisites | Pass criterion |
| --- | --- | --- | --- |
| Focused server regression | `bun test test/unit/question-notifications.test.ts test/unit/hub.test.ts test/unit/work.test.ts test/unit/work-store.test.ts test/unit/profile.test.ts test/unit/schedule.test.ts` | These files exist and exercise question selection/dedup, live/recovered main replies, report replay, settings reopen, and reminders. Profile persistence is tested at `test/unit/profile.test.ts:13-40`; reminder cases at `test/unit/schedule.test.ts:166-204,255-275,300-310`. | All selected cases pass. Add the new mode and collector guards to their established neighboring suites. |
| Real HTTP/WS regression | `bun test test/contract/question-notifications.contract.test.ts test/contract/app-stream-topics.contract.test.ts` | Existing isolated gateway/RPC harness: `test/contract/question-notifications.harness.ts:54-148,151-217`. Needs free loopback ports, Bun subprocesses, temp-directory access, and Python 3 for owned-process cleanup (`question-notifications.contract.test.ts:163-173`). Harness sets temporary HOME, runtime/data/session paths, and fake OMO/token; no production credentials are needed. | Paired notify routing/ACK/reconnect and chat-stream separation pass; new mode APIs and reply frames pass through the same real server surface. |
| Integrated server gate | `bun run test:all` | Exact script: `package.json:61`: TypeScript check, unit tests, contract tests. Includes tracked-file/history/package security checks (`test/unit/private-strings.test.ts:19-44`); those checks also need Git and npm pack support. | Exit 0, no skipped new behavior, no secrets/home paths in evidence. This does not include e2e or mutation tests. |
| Focused mutation precedent | `bun run test:mutation work-reconnect` | Existing runner filters filenames by substring (`scripts/mutation-run.ts:130-137`). Existing suite: `test/mutation/work-reconnect.test.ts:11-38`, 12 sampled mutants, fresh seed unless `ZGW_MUTATION_SEED` is supplied, bounded run, survivor failure, evidence output. | Control passes; zero surviving non-equivalent mutants. This existing suite alone does not prove the new mode/collector. |
| New notification mutation guards, after implementation | `bun run test:mutation` | Script is declared at `package.json:62`. Runner uses `test/mutation/*.test.ts`, a heavy lock, default 300 s/file and 1800 s/run (`scripts/mutation-run.ts:3-24,138-163`). Needs writable temp/evidence paths, Bun, Perl supervisor and process listing/signals (`test/fixtures/mutation-supervisor.pl:1-14`; `test/fixtures/mutation-safe.ts:22-38,53-56`). | New seeded guards kill mode inversion, user/delta acceptance, per-turn coalescing, dedup deletion, lost persistence, and explicit-reminder gating mutants. Capture seed, mutations, exclusions, survivors. |
| Android compatibility, only if app files change | `./android/build.sh test` | Existing Docker toolchain image/setup prerequisite at `android/build.sh:1-17`; command runs `:core:test :app:testDebugUnitTest :app:assembleDebug` at `android/build.sh:153-155`. | New reply parsing/ACK and vibration-only behavior pass existing app tests. No APK installation is needed for this investigation. |

The repository mutation framework copies source and changes code operators, then
runs guards against that copy (`test/fixtures/mutation.ts:7-20,63-75,118-135`).
Reuse this mechanism. Designate at least 20% of newly added test cases as mutation
guards per `AGENTS.md`'s inherited local rules; keep mutation execution separate
from CI/default tests. Do not replace code mutation with random message inputs.

Minimum new behavior matrix:

- Missing setting returns inbox-only; both accepted modes persist across Store
  reopen; web and approved app see the same value; unauthenticated and revoked
  app callers fail; invalid writes leave persistence and events unchanged.
- Inbox notifications work in both modes for main/work questions and permission
  items. Updates/resolution, visible-web suppression, scheduled-check filtering,
  and duplicate socket/reconnect behavior remain correct.
- All-replies sends each of several completed main and work messages in one turn,
  including same-text distinct entries and messages completed during downtime.
  Replay of the same entry or committed publication sends no new occurrence.
- User frames, custom input consumption, deltas, thinking, tool output, summary
  workers, aborted/error partials, and empty replies do not notify.
- Mode toggles do not replay old history or suppress inbox. Explicit notify,
  schedules and routines remain immediate/unchanged in both modes.
- ACKs from wrong connections or for unsent IDs fail. Successful posted retries
  retain stable IDs and do not create duplicate alerts.

Use exact event subscriptions and bounded completion waits before triggering
async behavior. Existing contract tests use observed reminder/history/error
barriers to assert absence without sleeps
(`test/contract/question-notifications.contract.test.ts:78-121`).
Reuse that pattern, not timer luck. Close owned sockets, stop the isolated gateway
and fake RPC, and remove owned temp directories in finally blocks
(`question-notifications.contract.test.ts:163-173`).

## Investigation result

The smallest sufficient server design has three distinct pieces: one shared
persistent mode, inbox dispatch in both modes, and an identity-based per-reply
collector spanning main/work live and recovered evidence. A toggle around the
existing question dispatcher or around main `message.final` alone is insufficient.
The report is the only authored artifact; implementation and all verification
execution remain pending by request.
