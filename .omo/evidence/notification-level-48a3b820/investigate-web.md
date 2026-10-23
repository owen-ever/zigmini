# Web settings and verification investigation

Date: 2026-10-21.
Repository: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
All file references below are relative to that repository.

## Scope and status

This is a source inspection, not an implementation or a test result. No tests,
gateway processes, browsers, production APIs, or notification sends were run.
Only this report was written. The pre-existing modification to
`docs/patch-notes-next.md` was left alone.

Required behavior, not an existing implementation:

- Exactly two gateway-persisted, shared modes: `inbox-only` (default) and
  `all-replies` (every completed individual agent reply, including inbox).
  These strings are proposed wire/storage names, not existing API values.
- No user-message notifications, streaming-fragment notifications, or duplicate
  notifications. Do not collapse multiple individual replies into one turn summary.
- Keep explicit `/api/notify` and schedules independent of the mode.
- Keep notifications vibration-only. Do not add sound or a third/off mode.

## Existing Web load/save and live synchronization

| Concern | Verified evidence | Implementation consequence |
| --- | --- | --- |
| Settings surface | `web/index.html:121-191` defines the settings dialog and section layout; the security setting occupies `180-184`. | Add a small labeled notification-mode section here. Use a two-option select or radio group, not an on/off toggle. |
| Dialog lifecycle | `web/app.js:3820-3832` opens settings, starts enrollment/download and loads access/GC. `3835-3844` closes it and restores focus. `3847-3871` handles Escape, Tab trapping, backdrop and buttons. | Reuse the dialog. Do not create a second modal or change unrelated lifecycle behavior. |
| Initial load/reconnect | `web/app.js:1641-1664` creates each WebSocket, rejects stale socket open callbacks, sends hello/presence, then reads voice and security settings. | Read the new setting on every successful connection, not only when the dialog opens. |
| Reliable stale-read pattern | `web/app.js:2469-2474` increments `voice.reads` before GET and applies only the latest read. `1330-1333` invalidates outstanding reads on `voice.updated`; `2484-2485` does so on successful PUT. | Copy this generation pattern for mode GET, PUT success and live updates, so an older GET cannot overwrite a newer selection. |
| Save/error behavior | `web/app.js:2477-2491` guards a pending PUT with `voice.busy`, parses the response, applies only success, reports failure and clears busy in `finally`. Security uses JSON PUT and the same busy/error structure at `2521-2533`. | Keep the last confirmed mode on failure; prevent overlapping local saves and show an error. |
| Existing live setting event | `web/app.js:1321-1323` handles `security-check.updated`; `1330-1333` handles `voice.updated`. `src/main.ts:640-644` publishes a security update after a successful API change. | Add one mode-update event and apply it in all open Web clients without reload. |
| Existing server validation | `src/security-check.ts:203-218` supports GET, rejects untrusted PUT with 403, rejects invalid values with 400, saves before publishing and returns the saved value. | Follow this boundary-validation/access pattern, but validate exactly the two mode strings. Do not reuse its boolean value contract. |
| Persistence choices | `src/security-check.ts:150-161` stores its setting in a file. Separately, `src/store.ts:504-507` already creates a generic settings table; `1038-1044` implements `getSetting` and upserting `setSetting`. | The generic settings table can hold a gateway-wide mode without a schema migration or browser-local preference. Prefer one key with an explicit default for missing/invalid values. |
| Event transport | `src/main.ts:859-865` publishes ordinary events to both servers. `src/client-topics.ts:6-12` routes all types except `thinking.delta` to the chat topic. `src/main.ts:827-833` subscribes normal sockets, but not notify-only sockets, to that topic. | A normal mode-update event can synchronize Web clients. Do not assume it reaches the phone's background notification socket. |
| Snapshot content | `web/app.js:1247-1257` handles the current state snapshot. `src/main.ts:404-420` sends the snapshot separately from notification-only hello handling. | Reconnect GET plus live update is the smallest existing pattern; adding a new snapshot field is not required for Web synchronization. |

Recommendation: use one gateway settings key, one small GET/PUT API handler and
one update event. Suggested endpoint `/api/settings/notifications` and event
`notifications.updated` are NEW proposals, not existing routes. Match existing
trusted-Web write policy; preserve authenticated app-read policy if a read is
exposed on the app port (`src/main.ts:594-615`, `627-644`). Do not store the
authoritative mode in localStorage.

## Notification boundaries that the Web control must not obscure

- Current inbox notification handling is question-specific, not proof that every
  inbox item already alerts. `src/question-notifications.ts:35-45` accepts only
  `method === "question"` with an action ID. `77-105` handles action request,
  resolution and snapshot synchronization. Preserve this path while assessing
  any broader inbox requirement in the implementation track.
- Existing question IDs are `question:<actionId>` (`35-45`).
  Device acknowledgements, per-connection sent sets and same-device connection
  suppression are implemented at `108-143`. Visible identified Web clients
  currently suppress delivery (`67-74`, `127-143`). Preserve this established
  behavior unless the parent task explicitly changes presence policy; mode
  selection alone is not a reason to rewrite it.
- `src/main.ts:343-345` sends `question.notification`; background sockets are
  explicitly `/ws?role=notify` (`339-340`, `616-618`). They do not subscribe to
  chat events (`827-833`). Merely enabling an option in Web cannot deliver
  replies to those sockets; gateway notification dispatch is also necessary.
- The candidate reply boundary is assistant `message_end`:
  `src/hub.ts:1728-1757` excludes user/custom messages and emits one
  `message.final` from assistant text. Stream fragments are separate,
  non-stored `message.delta` events (`1718-1724`). Use individual reply identity,
  not `turn.completed` or the text content, as the notification unit.
- Important qualification: `src/hub.ts:1757-1761` emits final text before
  checking aborted/error stop reasons. Thus `message.final` alone does NOT prove
  successful completion. The implementation must define/check eligibility at
  that boundary rather than notifying arbitrary partial failure text.
  Recovery also emits finals (`2341-2355`), so live/recovered publication must
  share deduplication identity. `src/protocol.ts:22-30` supplies envelope ID,
  conversation and optional stored sequence; text equality would wrongly merge
  two different replies with identical text.
- Keep explicit and scheduled reminders separate: `/api/notify` calls
  `reminders.notify` directly (`src/main.ts:583-586`); scheduled delivery uses
  `ReminderLoop` and device sockets (`349-357`), hello replay (`409-420`) and
  tick (`889-896`). Do not put the new mode gate around these paths or around
  the whole generic `publish` function.
- Android's existing channel helper requests vibration and clears sound
  (`android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt:75-79`).
  Existing tests assert silent, vibrating channels and platform-default
  vibration (`android/app/src/test/kotlin/dev/zigmini/app/ReminderNotifierTest.kt:45-71`).
  A future reply-notification transport must preserve that policy; a Web mode
  control must not add sound settings.

## Existing tests and reusable fixtures

| File | What is actually covered |
| --- | --- |
| `test/unit/voice-web.test.ts:29-53,89-105,130-145` | Browser helper parsing, uncached GET/fallback, JSON PUT shape, view model and source-level app wiring for connect/live/save. This is not browser execution. |
| `test/unit/enroll-web.test.ts:25-49` | Settings dialog markup and enrollment open/close/event wiring. Useful regression coverage for keeping the shared dialog intact. |
| `test/unit/security-check.guards.ts:144-160` and `test/unit/security-check.test.ts:13` | Setting GET/PUT, forbidden/invalid input, no publication on rejected changes and publication after success. Reusable API-test structure. |
| `test/contract/voice-app-read.contract.test.ts:15-55` | Real gateway, temporary root, device enrollment, authenticated app reads, refused app writes, and update event forwarded after trusted Web PUT. Wait is registered before PUT (`45-48`); cleanup is in `finally`. |
| `test/unit/question-notifications.test.ts:46-168` | Visible-Web suppression, duplicate publication, acknowledgements, reconnect, resolution, snapshot filtering and invalid acks. |
| `test/contract/question-notifications.contract.test.ts:41-155` | Real gateway presence/paired notify routing, reconnect/ack behavior, and marker-event barriers. Existing markers call the explicit-notify path; run only against the isolated fixture. |
| `test/unit/schedule.test.ts:166-209,255-276,301-306` | Scheduled once-only delivery, replay until ack, moved/deleted/old schedules, routine sends and immediate explicit notices. |

None of these cited tests establishes the new two-mode behavior. Add behavioral
coverage with the eventual implementation; do not claim existing tests cover it.
Do not add tests that pin visible prose.

### Isolated gateway harness

Prefer `test/contract/question-notifications.harness.ts` for settings/API/Web
checks that do not need a real native OMO process:

- `33-52`: ephemeral port allocation and bounded waits.
- `54-118`: local fake RPC server.
- `151-180`: starts the actual `src/main.ts`, serves this worktree's `web/`,
  assigns temporary HOME/data/transcript/media/session paths, loopback ports,
  fake RPC and absent schedule/Notion files.
- `185-208`: readiness comes from gateway output, not a fixed sleep.
- `212-255`: gateway shutdown and socket event waits/cleanup.

The child inherits `process.env` before applying overrides (`160-180`). Before
using it, clear unrelated gateway/runtime override variables that it does not
replace, especially settings-file overrides. Do not assume inheritance provides
complete isolation. Pass only fixture credentials and never production cookies.

The heavier `test/fixtures/inbox-server.ts:78-94` exposes real gateway URL,
restart, pairing, captured RPC commands and stop. It uses the native bridge
harness (`1-9`); `test/contract/harness.ts:136-183,275-304` builds isolated
fake-provider settings and starts the bridge. Its OMO selector uses an explicit
candidate, a legacy pinned location, or PATH (`410-417`). That native runtime is
an additional prerequisite, not needed for the lightweight settings contract.

### Existing browser capture harnesses

1. `.omo/evidence/manual-f8835f45/web-qa.ts:8-31` uses the lightweight
   question gateway harness and a fresh owned headless Chrome profile.
   `35-48` captures runtime exceptions and drives CDP.
   `58-78` captures 1280x900 desktop and 390x844 mobile screenshots, including
   settings. `109-120` closes browser/socket, stops gateway/RPC, removes temp
   directories and writes the result. This is the best small fixture reference.
2. `.omo/evidence/security-check-779e5b0e/web-qa.ts:1-20` documents the existing
   invocation:
   `bun .omo/evidence/security-check-779e5b0e/web-qa.ts <out dir>`.
   It uses `startInboxServer`, CDP capture (`59-73`), real settings clicks
   (`124-130`), restart and API persistence checks (`138-148`), and cleanup/result
   output (`168-174`). It is an older security-specific scenario, not a ready
   notification-mode test.
3. `test/fixtures/enroll-web-server.ts:4-7,24-26,49-60,66-82` documents
   `ENROLL_WEB_PORT=18304 bun test/fixtures/enroll-web-server.ts`.
   It is a static-Web/fake-API fixture with WebSocket snapshot/device updates.
   It does not implement security-setting or new notification-setting persistence,
   so it cannot prove this task's shared load/save/restart behavior unchanged.

Capture prerequisites and limitations:

- The two historical capture scripts require a particular cached Chrome
  executable (`manual.../web-qa.ts:12`, `security-check.../web-qa.ts:12`).
  Availability was not checked. They use sleep/poll loops
  (`manual...:27-28,50-52`, `security-check...:38-48,69-71,95`).
  Reuse capture/fixture structure, not those timing assumptions.
- Apply the repository's current browser order: Aside CLI/REPL first, attached
  browser fallback only if needed, owned headless browser only when Aside is
  unavailable (global browser policy supplied in this task's instructions).
  Do not run historical Chrome launch code blindly.
- For the new check, subscribe to response/WebSocket/DOM state changes before
  triggering actions, with bounded failure timeouts. Use two owned background
  pages against the SAME isolated gateway. Never use production tabs, profile,
  credentials or gateway endpoints.

## Minimal implementation and verification plan

Proposed changes only; this investigation did not perform them:

1. Add the gateway-wide two-value setting and validated GET/PUT handler using
   `Store.getSetting/setSetting`; wire one update event through `src/main.ts`.
   Add only the required notification-policy integration, not schedule changes.
2. Add the settings section in `web/index.html` and a small controller in
   `web/app.js` (or a neighboring pure module if behavioral tests need it).
   Reuse reconnect reads, read-generation protection, confirmed-save state and
   existing event dispatch. Add no browser-local authoritative mode.
3. Extend existing test families for mode/default/persistence/validation,
   two-client sync and once-only completed-reply delivery. Verify user/delta
   exclusion, repeated equal-text distinct replies, replay and inbox overlap.
   Keep explicit-notify/schedules and silent vibration assertions unchanged.

Run later from the repository root. No commands below were executed here.

| Stage / owner | Existing command or surface | Prerequisites | Pass evidence |
| --- | --- | --- | --- |
| Focused regression / implementer | `bun test test/unit/voice-web.test.ts test/unit/enroll-web.test.ts test/unit/security-check.test.ts test/unit/question-notifications.test.ts test/unit/schedule.test.ts` | Bun, installed lockfile dependencies (`bun.lock`, `package.json:65-70`); disposable fixture storage only. Add the actual new test files to this focused command after they exist. | Passing output; exact command and exit code 0. Covers existing adjacent behavior, not new behavior by itself. |
| Real settings/transport reference / implementer | `bun test test/contract/voice-app-read.contract.test.ts test/contract/question-notifications.contract.test.ts` | Loopback binding, free ports, Bun; temporary roots and fake RPC from the cited harness; sanitized inherited overrides. | Passing API/event/ack/presence assertions and complete fixture cleanup. Extend with new mode-specific contract coverage. |
| Final integration / implementer | `bun run test:all` | Installed project dependencies and native OMO/bridge prerequisites needed by the full contract suite. | Exit 0 for typecheck, unit and contract tests. Definition: `package.json:57-62`. Do not rerun the entire suite solely to collect duplicate evidence. |
| Real Web behavior / implementer | Two owned pages connected to the isolated real gateway; existing manual capture structure above. | Aside access or documented fallback, temporary fixture home, fake RPC, no production access. | Initial default; both values save; second page changes live; reload/reconnect/restart retain value; stale GET cannot undo a newer update; failed save preserves confirmed state; no overlap/focus regression at desktop/mobile. Capture both modes and error state, plus runtime-error results. |

`tsconfig.json:16` includes `src`, `test` and `host`, not `web` or `.omo`.
Therefore a green `test:all` is not direct typechecking of browser JavaScript
or historical capture scripts. Real UI exercise remains necessary for a future
Web implementation.

Additional conditional gate, not work performed here: `bun run test:mutation`
is the existing separate mutation command (`package.json:62`). Use the project's
local mutation policy when new tests are authored and before dev integration.
This report neither authorizes integration nor requests any commit or deployment.

Cleanup requirement: await socket/browser/process termination, stop fake RPC,
remove temporary profiles/homes, and keep only redacted screenshots/results in
the task evidence directory. The cited fixtures provide teardown examples.
Do not log credentials, personal values or home absolute paths.
