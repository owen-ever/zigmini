# Server notification component verification

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
HEAD: `fad5f03b6e0951cf16987a7da9706f4c3c9b0b6c`, with uncommitted implementation changes.

## Verdict: PASS (bounded server component check)

The requested focused command exited 0. All 12 tests passed. Source inspection
confirms that current main/work live `entry_appended` events and recovery feed
the same collector. Native source identity and the activation snapshot boundary
are implemented as described below. This verdict is not a final integration
gate, client verdict, or independent reproduction of the reported 267-test run.

## Executed command evidence

Executed from the worktree above:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- \
  bun test test/unit/notification-server.test.ts
```

Monitor: `mon_88W963NTMKH5HKSF`.
Bound: `timeout_ms: 180000`.
Monitor completion and the completed session log both reported exit code 0.

```text
$ bun host/heavy-slot.ts run test -- bun test test/unit/notification-server.test.ts
bun test v1.4.2 (744846f84)

 12 pass
 0 fail
 16 expect() calls
Ran 12 tests across 1 file. [59.00ms]
```

The 12 passing cases cover invalid/default mode suppression, historical
non-backfill, equal-text distinct identity and replay, successful native text
selection including tool use, stale revisions, durable disable cancellation,
sent-connection ACK authorization, simultaneous same-device sockets, missing
entry-ID refusal, store/collector restart persistence, strict API validation,
and serialized activation/disable ordering. Ten cases use Node assertions;
the runner's 16 `expect()` calls are not the total assertion count.

Fixtures create disposable stores and remove their directories in `finally`.
The focused command is complete; no test process remains pending in this
monitor. No full suite, mutation run, client check, or production operation was
started by this verification.

## Source inspection

Inputs read: `implement-server.md`, `investigate-contract.md`, the server diff
against HEAD, `src/reply-notifications.ts`, and the focused tests/guards.
The real-gateway contract source was read but not executed.

### Shared live/recovery collector

- `src/main.ts:150-162,261-263` constructs one `ReplyNotifications` instance
  and passes it to both Hub and WorkRouter. Work events are claimed before
  Hub at `src/main.ts:215-219`.
- `src/hub.ts:1708-1733` requires a mapped, current main owner before accepting
  `entry_appended`. It parses the durable entry and calls `replies.observe`.
  Identity-free or malformed entry evidence falls back to ledger reconciliation.
  Assistant `message_end` also reconciles instead of inventing native identity.
- `src/hub.ts:2273-2311` sends raw native entries to the same observer before
  incremental cursor advancement or full ledger rebuild. Generation, session,
  durable-ID and conversation-path checks reject stale reads. Raw entries retain
  `errorMessage`; the text-only ledger projection is not the selection input.
- `src/work.ts:592-633,647-674` requires the current bound work session.
  Live durable entries call the same observer with work attribution.
  `message_end` and `entry_appended` queue reconciliation after an existing read.
  Recovery observes raw entries before advancing the work cursor.
- No added collector hook listens to blanket `message.final` publication.
  Synthetic work publication is therefore not another collector input.

These wiring conclusions are source-backed. The command run here exercises
the collector/store/API, not the Hub/WorkRouter live event surfaces.

### Native-source identity and eligibility

- `src/store.ts:520-532,1059-1082` persists a unique
  `(session_path, entry_id)` source key and per-device receipts.
  `INSERT OR IGNORE` preserves the first opaque occurrence ID on recovery.
  Distinct entry IDs with equal text remain separate.
- `src/reply-notifications.ts:22-47,65-76` requires native entry identity and
  completed assistant text with `stop`, `toolUse`, or `length`. It excludes
  missing completion evidence, native errors, aborted replies, empty text,
  thinking-only content, user/tool messages, and custom entries.
  Source-owner checks remain the responsibility of Hub/WorkRouter.
- Installed native code was inspected read-only under
  `~/.zigmini/omo/5.1.35-zgw.4/node_modules/@code-yeongyu/senpi/dist/`.
  `core/agent-session.js:2184-2218` emits `message_end` before persistence,
  then appends the owned message and emits `entry_appended`.
  Its helper at `1382-1387` loads and emits the persisted entry.
  This supports using `entry_appended`, not the live message object, as the
  immediate durable-identity source.

### Activation boundary

- `src/main.ts:299-304` awaits both main and work baselines.
  `src/hub.ts:350-362` snapshots existing conversation sources.
  `src/work.ts:126-136` snapshots all works, including finished/lazy sources.
- `src/reply-notifications.ts:118-142` serializes writes and awaits the
  activation baseline before saving `all-replies` or publishing its event.
  A rejected baseline does not execute the enabling write.
- While disabled, observed source identities persist with null notification
  data. Re-reading those identities after activation cannot backfill them.
  Disabling cancels pending occurrences in the same transaction that saves
  the mode and increments its revision (`src/store.ts:1076-1082`).
  `observe` rejects a revision that no longer matches.
- The passing activation test checks an awaited baseline followed by a queued
  disable. Guards check replay, cancellation, stale revisions and restart.
  Exhaustive concurrent native append/snapshot timing is not proven by this
  focused run.

## Reported 267-test evidence and limits

`implement-server.md` explicitly reports a final 300,000 ms monitored command:
typecheck followed by ten named unit/contract files. It records exit 0,
`267 pass`, `0 fail`, `1,321 expect calls`, and `1.68 seconds`, including
main/work real-gateway contract timings. This verification confirms that the
report contains that claim and that the inspected contract source targets
main/work delivery and restart recovery.

That broader command was not repeated, as requested. No original monitor log
for that 267-test run was independently checked here. Its compiler result,
transport behavior and timings remain implementation-owner evidence, not
newly reproduced evidence. The 12-test run above is the independently observed
result from this verification.

Additional limits:

- Already-enabled downtime recovery is wired for main and reconciled works.
  `src/work.ts:754-760` skips finished works with no pending/unknown command at
  startup. The broader claim must not be interpreted as proof of startup
  scanning for every finished work source; the inspected work contract covers
  an active work, not that skipped-source case.
- Client receipt durability, notification posting/vibration, Web synchronization,
  Android behavior, full tests, mutation, security gates, and final integration
  remain with the recovery graph.
- No implementation LSP or compiler run was added here. The diagnostics
  attempt for this report returned `No LSP server configured for extension: .md`.
  This does not assert clean diagnostics for implementation files.
- Delivery remains at least once until a device receipt. This verification
  does not establish an atomic exactly-once client notification transaction.

## Inspected input fingerprints

SHA-256 values captured after the focused command completed:

```text
ca80161aabc21fd8b7596d2548e4fab386f142d609dff50db8a6cd7e70f4b0a0  src/protocol.ts
16aa943c48edcd0f5bbfd187e2eca619833560568ff954ac10c0a58b10023947  src/reply-notifications.ts
dd8a9bb8f2d573603e6e538eaf9d7ae8ee3f39c73192c8fb5944c58590cf4c59  src/store.ts
a54d2937a8a559c884fc2a80936912620a88dfee06ee5398ead5e6010773058c  src/hub.ts
b1bac4d4b6f597b9103a7813d2e7854180d863e412d642939e698508fadd95cf  src/work.ts
215b43d4bcfdbd46551b7575f56c2cf22764887b071b088f31ef427460d1ba8d  src/main.ts
ce6cae31f609b2bf6d8821f4aacc0e16a9187e033237631bfd9c22c7c8201736  test/unit/notification-server.test.ts
6324c7a77a73c146935e6b55a193b009cbd83c6cf9916a082f089369d810f7b5  test/unit/notification-server.guards.ts
```

Only `verify-server.md` was authored by this verification. Existing server,
client and documentation changes were not edited.
