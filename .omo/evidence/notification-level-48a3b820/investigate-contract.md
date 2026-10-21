# Notification-level integration contract

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Inspected HEAD: `fad5f03b6e0951cf16987a7da9706f4c3c9b0b6c`.

## Evidence and limits

Required inputs were present and read: `investigate-server.md`,
`investigate-web.md`, and `investigate-android.md` in this directory.
The source references below were independently inspected, not accepted solely
from those reports. All source paths are relative to the worktree.

This document distinguishes existing behavior from proposed implementation
contracts. No implementation, tests, build, production access, notifications,
dependency installation, commits, or device operations were performed.
Only this document was authored. The pre-existing change to
`docs/patch-notes-next.md` and the three input reports must remain unchanged.

The recorded request is improvement 175 at `docs/patch-notes-next.md:755-762`:
two shared gateway-persisted choices, individual completed main/work replies,
no user messages or streaming fragments, unchanged explicit/scheduled alerts
and vibration-only delivery. Improvement 173 is separate (`747-753`).

## Shared API and types: proposed, not existing

Server owns the wire contract and exports these proposed TypeScript types from
`src/protocol.ts`; Android owns the equivalent Kotlin types and strict parsers.
Web consumes the same wire strings rather than defining another preference.

```typescript
export type NotificationMode = "inbox-only" | "all-replies";
export interface NotificationSettings {
  readonly mode: NotificationMode;
}
export interface ReplyNotification {
  readonly id: string;
  readonly conv: string;
  readonly workId?: string;
  readonly title: string;
  readonly text: string;
}
```

| Surface | Proposed contract |
| --- | --- |
| Persistence | One gateway-wide settings key, `notifications.mode`, through existing `Store.getSetting/setSetting`. Missing/invalid stored values read as `inbox-only`; no device-local authority. Existing table and accessors: `src/store.ts:504-507,1038-1044`. This does not provide delivery persistence. |
| HTTP | `GET /api/settings/notifications` returns `NotificationSettings`; `PUT` accepts and returns the same shape. Validate a non-array object with exactly one valid `mode`; reject malformed/missing/unknown values with 400 and unsupported methods with 405. Rejections do not write or publish. |
| Access | Both GET and PUT work on the trusted Web surface and the authenticated approved-app surface, after `appPortGate`, not in an anonymous bypass. Existing app gate: `src/main.ts:594-615`; neighboring settings handlers: `627-644`. Preserve current credential/revocation checks. |
| Settings event | `notifications.updated`, envelope `conv: "*"`, data `NotificationSettings`; persist before publishing. Existing `Envelope` shape: `src/protocol.ts:22-30`. Ordinary chat-topic fan-out reaches normal Web/app sockets, not notify-only sockets (`src/main.ts:827-833,859-865`). |
| Reply push | Dedicated `reply.notification`, data `ReplyNotification`, sent to approved `/ws?role=notify` connections. `id` is a stable opaque occurrence ID, not a session path, timestamp, text hash, or regenerated envelope ID. |
| Reply receipt | `reply.notification.ack`, data `{ id: string }`; add to `ClientMessage` and the notify-only allowlist. Accept only from an approved notify connection that was sent that ID. Existing question precedent: `src/protocol.ts:121-131`; `src/main.ts:377-382,431-440`; `src/question-notifications.ts:108-113`. |
| Inbox | Parent resolved scope: preserve existing question/inbox dispatch and visible-Web policy in both modes. Do not expand permission decision notification kinds. Keep reply identity separate; never invent a question `actionId` for a reply (`src/question-notifications.ts:3-9,35-45,127-144`). |

Android must report unsupported/failed API access, not show a successful save
using a local default. The default applies to missing gateway persistence, not
to network failure.

### Client synchronization

Read on initial connection and every reconnect; apply update events to all open
clients. Serialize local writes. Invalidate older reads on a write or event.
Do not let a delayed PUT response overwrite a newer event; reconcile with a
fresh GET when response/event ordering is uncertain. Keep confirmed state and
an error on failed writes. No localStorage or phone preference is authoritative.

The Web read-generation precedent is real (`web/app.js:1330-1333,1641-1664,
2469-2490`), but its PUT success applies unconditionally. Copying it verbatim
does not prove the stronger delayed-PUT requirement. Android's voice event/read
counter is also only a GET precedent (`AppModel.kt:681-684,1314-1327`, under
`android/app/src/main/kotlin/dev/zigmini/app/`).
Android must bind requests to the active gateway/session and reset mode state
on activation; existing cancellation and fresh state are at `AppModel.kt:462-477`.

## Completion and delivery semantics

1. A reply is one nonempty assistant text message with completed native
   evidence from a current owned main session or current bound work session.
   Multiple messages in one turn are separate occurrences. A completed
   tool-use assistant message with text is not excluded merely because the
   turn continues. Do not require the separate turn-finished predicate.
2. Exclude user/custom input, deltas, thinking-only messages, tool output,
   empty text, internal speech-summary workers, aborted/error partials and
   messages with a native error indication. Do not change their existing chat
   rendering. `message.final` is not completion proof.
3. Main live selection belongs at the owned `message_end` boundary:
   `src/hub.ts:1688-1696,1728-1765`. The code emits final text at 1757 before
   checking abort/error at 1758-1761. `turnFinished` requires `stop` at
   `2576-2579`; it is not the individual-message predicate.
4. Work selection belongs at the current binding/evidence boundary:
   `src/work.ts:629-646,662-683`. Work claims frames before Hub
   (`src/main.ts:210-214`); the existing work callback only observes health
   (`277`). A Hub-only listener misses work replies.
5. Main and work recovery must feed the same identity-based collector as live
   events. Main's recovery calls `assistantTexts` then `emitMissedAnswers`
   (`src/hub.ts:2126-2144`); those helpers lose identity and collapse equal text
   (`2341-2356,2572-2574`). Work recovery currently handles report evidence and
   advances the entry cursor without collecting assistant text
   (`src/work.ts:580-615`). Collect eligible entries before that advancement.
6. Use durable session identity plus native entry ID, with work attribution
   where applicable, as the unique native source key. The ledger preserves
   entry ID, role, text and stop reason (`src/hub.ts:2548-2567`) and ignores
   repeated entries while rejecting stale appends (`src/store.ts:744-774`).
   Equal text from different entry IDs must remain distinct.
7. Live `OmoEvent` guarantees no durable message ID (`src/omo/client.ts:7-11`).
   If a live frame cannot establish identity, reconcile acknowledged entries;
   do not invent an arrival counter or text-based key. Recovery outcome
   qualification is an implementation gate: the current ledger mapping keeps
   `stopReason` but not `errorMessage`. Prove that retained native evidence can
   exclude failures, or retain the missing outcome evidence before accepting a
   recovered occurrence. Unknown completion evidence is not success.
8. Persist accepted occurrence identity and per-device receipt state before
   delivery. Retry retains the same ID. Android must persist handled IDs per
   gateway and route reply taps to chat, so
   dismissed-notification replay re-ACKs without posting/vibrating again.
   Existing question Maps/Sets are memory-only
   (`src/question-notifications.ts:11-19,49-59,108-144`).
   Android stable tags and `setOnlyAlertOnce(true)` alone do not prove durable
   duplicate suppression (`ReminderNotifier.kt:106-145`).
9. Apply the mode when admitting new reply occurrences. Enabling all-replies
   must establish a durable activation boundary, not replay historical chat.
   Recovery includes eligible downtime replies from an already enabled period.
   Disabling stops pending reply delivery; re-enabling does not resurrect
   cancelled/history items. Both modes retain inbox and explicit reminders.
   The implementation must persist its boundary/cursor and test restart/toggle
   ordering, not infer eligibility from current mode on a whole-history scan.

Exactly-once socket delivery is not achievable when an ACK can be lost.
The observable target is one logical occurrence per source and no repeated
Android alert for a durably handled gateway/occurrence pair. A platform post
and an app receipt are not atomic; document crash-window behavior rather than
claiming an absolute exactly-once guarantee.

## Parent scope resolution and remaining evidence gaps

- Preserve existing question/inbox dispatch, including visible-Web suppression.
  Permission/select expansion is out of scope. This supersedes the server
  report's broader inbox recommendation; retain the existing permission-ignore
  regression (`test/unit/question-notifications.test.ts:127-145`).
- Use the candidate settings and reply contracts above, including optional
  `workId`. Authenticated Android must be able to edit the shared mode; voice's
  trusted-only PUT is not the new authorization policy (`src/voice-api.ts:37-53`).
- Android opens chat for reply taps and persists receipts by gateway/occurrence
  so replay after dismissal stays quiet. Explicit notices remain unchanged.
- Genuine identity gap: `OmoEvent` supplies no required durable message ID
  (`src/omo/client.ts:7-11`). Main recovery drops entry identity into text-only
  helpers; work recovery advances its cursor without collecting assistant
  replies. Prove one live/recovered mapping to native entry identity before
  claiming duplicate prevention; do not substitute text, command sequence,
  envelope ID, or arrival order.
- Recovery failure qualification also needs proof: the current main ledger
  retains stop reason but not native `errorMessage`
  (`src/hub.ts:2548-2567`). Do not treat missing outcome evidence as success.
- Published work summaries have stored publication identity, but source does
  not prove a mapping to the native reply they may represent
  (`src/store.ts:1456-1481`; `src/work.ts:278-282`). Do not infer another native
  reply from `message.final` or count one per update ID. Any proposed additional
  publication alert must first establish distinctness/correlation with the
  parent; this document does not authorize that expansion.

Existing scheduled-check filtering must remain ahead of inbox dispatch
(`src/main.ts:859-861`; `src/omo-check-notifications.ts:45-84`).
Do not mistake it for a hold on explicit alerts.
Explicit `/api/notify` and routine tests stay independent
(`src/main.ts:583-592`; `src/schedule/reminders.ts:207-227`).
Do not route reply alerts through timestamp-based `notice:` reminders.

## Disjoint implementation ownership

These are future ownership boundaries, not authorization to edit now.
Only the assigned owner edits a shared file; other tracks request changes.

| Owner | Exclusive edit scope |
| --- | --- |
| Server | `src/protocol.ts`, `src/main.ts`, `src/store.ts`, `src/hub.ts`, `src/work.ts`, and any new notification-policy/API/collector module under `src/`. Preserve existing `src/question-notifications.ts` behavior. Own corresponding server unit/contract/mutation suites and shared fake-RPC fixture changes. No Web/Android source edits. |
| Web | `web/index.html`, `web/app.js`, only needed neighboring Web style/helper files; Web-specific unit suites such as `test/unit/voice-web.test.ts` and `test/unit/enroll-web.test.ts`, and a dedicated notification-Web suite if needed. No edits to server protocol, harnesses, or server test files. |
| Android | `android/core/` mode/reply types, parsers and API methods; `android/app/` model/state/actions/activity, status control, notifier, durable handled receipts and neighboring tests/guards/screenshots. No server/Web edits. |
| Parent/integrator | Own `plan.md` in this evidence directory, `docs/patch-notes-next.md`, `CHANGELOG.md`, final integration evidence, and combined command/result recording. Dependencies/build scripts change only for a demonstrated need, not as parallel-track cleanup. |

Server publishes the finalized types and source-identity mapping before clients
implement against them. Android's control belongs in the status-open branch
(`ui/Screens.kt:538-546`), outside the multiple-gateway condition
(`ui/StatusGateways.kt:30,44-45`). Keep improvement 173 unchanged.
`ConnectionService.kt:43-49,63-76` remains the single notification posting
owner; do not also post from chat receipt.
Use the existing silent/vibrating channel constructor and preserve user choices
(`ReminderNotifier.kt:62-79,81-104`). Reply taps can use existing `ITEM_CHAT`
(`android/core/src/main/kotlin/dev/zigmini/core/NotifyRouting.kt:10-44`;
`AppModel.kt:451-457`). Android paths abbreviated here are under
`android/app/src/main/kotlin/dev/zigmini/app/`.

## Bounded verification plan: future execution only

The implementing owners run the relevant rows once on the final integrated
tree. Record command, input revision, exit code, assertions, and cleanup.
Do not execute these commands for this read-only investigation.

Commands run from `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Prerequisites: Bun >=1.4.0 and installed lockfile dependencies
(`package.json:45-70`, `bun.lock`); disposable homes/data and free loopback
ports for contracts. Full contracts may require the repository's native bridge
fixture; the lightweight settings harness does not. Android needs Docker and
the existing toolchain image (`android/build.sh:1-24`), not a phone/signing key.
Runtime/dependency/image availability was not tested here.

| Owner / target | Independently checked command or surface | Pass condition |
| --- | --- | --- |
| Server, focused regression | `bun test test/unit/question-notifications.test.ts test/unit/hub.test.ts test/unit/work.test.ts test/unit/work-store.test.ts test/unit/profile.test.ts test/unit/schedule.test.ts` | All named files exist. Extend neighboring suites for default/two valid modes/persistence, per-message live/recovery identity, failures, toggle boundary, ACK authorization and unchanged reminders. Exit 0. |
| Web, focused regression | `bun test test/unit/voice-web.test.ts test/unit/enroll-web.test.ts test/unit/security-check.test.ts` | All named files exist. Include the actual new mode-Web suite in the focused invocation after it exists; prove stale GET/PUT/error behavior, not visible prose. Exit 0. |
| Server/client transport | `bun test test/contract/voice-app-read.contract.test.ts test/contract/question-notifications.contract.test.ts test/contract/app-stream-topics.contract.test.ts` | All targets exist and their API/WS/fake-event patterns were read. Extend with the new setting and reply transport cases. Authenticated app writes must now succeed for notifications while existing voice refusal stays unchanged. Exit 0. |
| Integrator, final server gate | `bun run test:all` | Exact definition is `tsc --noEmit && bun test test/unit && bun test test/contract` (`package.json:61`). Includes tracked-file, reachable-history and package security tests (`test/unit/private-strings.test.ts:19-44`), not Web JS typechecking, e2e, Android or mutation. Exit 0. |
| Android, integrated behavior/build | `./android/build.sh test` | Exact wrapper runs `:core:test :app:testDebugUnitTest :app:assembleDebug` (`android/build.sh:153-156`). Model race/gateway isolation, strict parser/API, notifier ACK/durable replay, silent vibration and status-control tests pass. Exit 0, no installation. |
| Android visual | Inspect fresh PNGs from the preceding app suite. Only if fresh output is needed: `./android/build.sh app-test 'dev.zigmini.app.StatusGatewaysScreenTest'` | Filter/forced rerun exists (`android/build.sh:224-225`). Existing captures are `android/app/build/screenshots/status-gateways-390.png` and `status-gateways-single-390.png` (`StatusGatewaysScreenTest.kt:48-65,82-86`). Extend/inspect both modes and one/multiple gateways; include compact-width control readability. Do not rerun solely for duplicate evidence. |
| Web, real surface | Two owned background pages against the same isolated gateway; desktop and mobile, light/dark | Observe default, both saves, cross-client updates, reconnect/restart persistence, stale response rejection, failure state and keyboard/focus/layout. Subscribe to exact state/response events before actions with bounded timeouts. Aside first, attached-browser fallback only if needed, owned headless only if Aside unavailable; never use production pages/profile. No historical capture script is assumed ready for this new behavior. |
| Owners, local mutation before integration | `bun run test:mutation` and `./android/build.sh mutation` for their changed guards | Scripts verified at `package.json:62`, `scripts/mutation-run.ts:130-163`, `android/build.sh:227-242`. Gateway defaults bound each file to 300 s and the run to 1800 s (`scripts/mutation-run.ts:3-24`). Use fresh bounded seeds, >=20% of new test cases as mutation guards, no unexplained survivors, recorded seeds/mutants/exclusions. Separate from default/CI runs (`android/app/build.gradle.kts:67-74`). Old work-reconnect/173 guards alone do not verify notification modes. |

Minimum combined matrix: both modes; main and work; several replies per turn;
same-text distinct entries; live/recovered overlap; aborted/error/empty/tool-only
exclusion; internal worker exclusion; wrong/unsent ACK; concurrent same-device
sockets; lost ACK; reconnect/restart/dismissal replay; enable/disable boundaries;
Web/app concurrent edits and gateway-switch races; unchanged inbox presence,
scheduled-check filtering, explicit notify/routines, and vibration-only behavior.
Retain existing permission-ignore and visible-Web inbox cases. Verify that
publication/recovery cannot create an extra alert for an already collected reply.

For API/WS and Web checks reuse the isolated real-gateway/fake-RPC pattern in
`test/contract/question-notifications.harness.ts:151-217`. It overrides HOME,
data, ports, sessions and token sources, but spreads `process.env` first:
sanitize unrelated runtime/settings overrides before launch. Do not assume
that harness inheritance alone isolates all production configuration.
Use exact deferred events and bounded startup/exit promises, not sleeps.
The voice contract registers its update wait before PUT and cleans up in
`finally` (`test/contract/voice-app-read.contract.test.ts:42-55`).
Close owned sockets/pages, await process exit, stop fake RPC, and remove
temporary homes/profiles. Keep only sanitized evidence.

## Cross-check outcome

The shared API/type boundary and main/work completion attachment points are
source-backed. A Web-only toggle, Hub-final-only listener, or local Android
preference cannot satisfy the request. Parent resolved inbox scope: preserve
existing dispatch and visible-Web policy; no permission-kind expansion.
Durable live/recovery identity, publication correlation, and recovered failure
qualification still require implementation proof. The commands above are verified definitions/targets,
not executed results. No production action or source change is authorized by
this document.
