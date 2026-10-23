# Server notification implementation

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Baseline: `fad5f03b`.

## Result

Server implementation and focused verification are complete. No commits,
version changes, phone operations, production process changes, or production
database access were performed. Other owners' changes were left intact.

The final shared contract is implemented:

- `GET/PUT /api/settings/notifications` uses exactly
  `{mode:"inbox-only"|"all-replies"}`. Missing or invalid persistence defaults to
  `inbox-only`. Invalid bodies return 400; unsupported methods return 405.
- Both the trusted web listener and approved app listener can read and write.
  The app route remains behind its existing credential and origin checks.
  `notifications.updated` publishes the saved setting with `conv:"*"`, through
  ordinary chat topics rather than notify-only sockets.
- Approved notify-only sockets receive `reply.notification` with opaque stable
  occurrence IDs, conversation, title, text, and optional work ID.
  `reply.notification.ack` requires an approved notify socket that received
  the ID. Receipts persist per device.
- Native occurrences persist before delivery. Native session path plus native
  entry ID is the unique source key. Identical text in separate entries remains
  separate. Reconciliation and socket reconnects reuse the saved opaque ID.
- Disabled-mode observations and activation snapshots persist ineligible source
  identities. Each activation snapshots existing main and work histories before
  enabling. Disabling atomically saves the mode and cancels pending delivery;
  re-enabling cannot revive cancelled or historical occurrences.
- Persisted mode and source identities survive restart. An already-enabled
  gateway recovers new native main/work messages completed during downtime.
  Reads carry a settings revision, so an old read cannot cross mode changes.

## Native completion and identity evidence

The installed native source was inspected read-only under
`~/.zigmini/omo/5.1.35-zgw.4/node_modules/@code-yeongyu/senpi/dist/`.

`core/agent-session.js:2184-2220` emits `message_end` before appending the
message. Consequently its live message object is not assigned an invented ID.
The later `entry_appended` event carries a persisted entry:
`core/agent-session.js:1382-1387`.
The acknowledged `get_entries` response preserves entry IDs and returns entries
strictly after its supplied cursor:
`modes/rpc/connection-handler.js:1283-1296`.

Hub and WorkRouter now collect at their current native owner boundaries.
Identity-free `message_end` triggers acknowledged history reconciliation.
`entry_appended` can collect its durable entry immediately, before a following
session park makes further reads unavailable. A missing entry ID falls back to
acknowledged history, never an arrival counter or text hash.

Main recovery observes raw native entries before advancing the ledger cursor.
Work recovery observes entries before advancing its work cursor. Both retain
raw `errorMessage` for selection; the older text-only main ledger projection
does not become failure evidence. Completed nonempty assistant messages with
native stop reasons `stop`, `toolUse`, or `length` qualify. User/custom input,
tool results, thinking-only messages, missing completion evidence, empty text,
aborted messages, native errors, and foreign/internal sessions do not.

No collector observes blanket `message.final` publication. Synthetic published
work summaries are not additional native replies. Ordinary chat rendering,
including the existing rendering of failed partial text, remains unchanged.

## Changed files owned by this track

| File | Change |
| --- | --- |
| `src/protocol.ts` | Shared mode/settings/reply types and reply ACK client message |
| `src/reply-notifications.ts` | Native selection, persisted delivery, device ACK checks, strict serialized settings API |
| `src/store.ts` | Source occurrence ledger, per-device receipt table, atomic mode/cancellation writes |
| `src/hub.ts` | Current native main completion hooks, activation snapshots, raw recovery collection |
| `src/work.ts` | Current bound native work hooks, activation snapshots, recovery collection and stale-binding guard |
| `src/main.ts` | Approved API/notify transport wiring and settings events |
| `test/unit/notification-server.guards.ts` | Ten mutation guard cases and selected code mutation regions |
| `test/unit/notification-server.test.ts` | Guard execution and settings API regressions |
| `test/unit/hub.test.ts` | Five native main wiring regressions |
| `test/unit/work.test.ts` | Four native work wiring regressions |
| `test/contract/question-notifications.harness.ts` | Native entry/cursor and bound-work fake RPC; sanitized inherited gateway overrides |
| `test/contract/notification-server.contract.test.ts` | Two real-gateway main/work API, socket, ACK and restart contracts |
| `test/mutation/notification-server.test.ts` | Existing code-mutation framework with bounded seeded sampling |
| `.omo/evidence/notification-level-48a3b820/implement-server.md` | This implementation report |

No web, Android, documentation, package manifest, or version file was edited by
this track.

## Verification

LSP diagnostics were attempted before focused execution. The language server
cannot initialize because workspace TypeScript 7.0.2 provides no `tsserver.js`.
This is a tooling limitation, not a clean LSP result. No dependency installation
or LSP configuration change was made. The actual project compiler was used
instead and passed.

Final command, from the assigned worktree:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- sh -c \
  'bun run typecheck && bun test \
  test/unit/notification-server.test.ts \
  test/unit/hub.test.ts \
  test/unit/work.test.ts \
  test/unit/work-store.test.ts \
  test/unit/question-notifications.test.ts \
  test/unit/schedule.test.ts \
  test/contract/notification-server.contract.test.ts \
  test/contract/question-notifications.contract.test.ts \
  test/contract/voice-app-read.contract.test.ts \
  test/contract/app-stream-topics.contract.test.ts'
```

The command ran in a background monitor with a 300,000 ms bound.
Result: exit 0; `tsc --noEmit` passed; **267 pass, 0 fail, 1,321 expect calls,
10 files, 1.68 seconds**.

The new real-gateway main contract passed in 100.48 ms. The bound-work live and
restart-recovery contract passed in 94.09 ms. The unchanged pending-question
contract passed in 228.07 ms. Named existing suites also cover question presence,
permission-kind exclusion, explicit and scheduled reminders, voice write
restrictions, and stream-topic separation.

The first combined verification stopped at one new fixture typing error before
running tests. The linked fake-RPC entries needed an explicit
`Record<string, unknown>[]` annotation. That error was fixed. Later passing
runs covered the additional work transport and persistence-before-park cases;
the final result above covers the final source and test changes.

`git diff --check` passed. New dedicated tests/guards contain no skips, exclusive
tests, placeholder markers, sleeps, or polling delays. Async contract waits are
registered before the actions that produce the event; timeouts only bound
failure. Fixtures stop owned gateways, sockets and fake RPC servers and remove
temporary homes in `finally`.

Disk headroom was 63 GiB before and after the focused commands. Process RSS was
inspected without changing unrelated processes.

## Mutation guards

This track adds **23 regression cases**, including **10 mutation guard cases
(43.5%)**. The normal focused unit suite executes all ten guards.

The separate mutation suite uses `enumerateMutants`, `sampleMutants`,
`runControl`, and `runMutant` from the existing framework. It selects at most
16 code mutants with a fresh random seed, enforces a 90-second work budget and
a 120-second test timeout, prints each result, and writes seed/result evidence.
There are no declared equivalent-mutant exclusions. Parent owns the final
seeded mutation execution; this track does not claim that run has passed.

Parent command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- \
  bun run test:mutation notification-server
```

Use a background monitor and bounded timeout. The existing runner supplies the
fresh seed; `ZGW_MUTATION_SEED` can reproduce a recorded run. Evidence is written
under `.omo/evidence/mutation/`, or the existing evidence-directory override.

## Limits and remaining parent gates

Final full tests, final seeded mutation, security scanning, web/Android visual
QA, independent review, and Git integration remain with parent as assigned.
No full `test:all` or mutation run was started by this track.

Activation requires acknowledged native history for existing sources. If that
snapshot fails, the API does not save or publish an enabled mode; the caller
receives a failed request. Historical eligibility is a persisted native-source
snapshot, not a client clock or timestamp heuristic.

Server delivery is at least once until device ACK. The same saved occurrence ID
is used after ACK loss, reconnect, or restart. Device-side durable handled-ID
storage remains the Android owner's responsibility. Socket delivery and device
notification posting are not an atomic exactly-once transaction.
