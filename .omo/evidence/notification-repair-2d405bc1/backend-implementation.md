# Notification backend repair receipts

- Date: 2026-10-23.
- Workspace: `~/Developer/zigmini-notification-repair-2d405bc1`.
- Baseline: `origin/dev` `55fd077a29e5084f84123f5c6cd498918d93a984`.
- Installed engine: immutable `5.1.35-zgw.8`; no engine edits.
- Backend source edits: `src/hub.ts`, `src/work.ts`, and the narrowly necessary
  `src/notification-history.ts`. `src/reply-notifications.ts` needs no change.
- No commits, merges, pushes, version changes, production writes/restarts,
  credential reads, live-model probes, or sibling-worktree edits.

## Mechanism and source contracts

Activation previously opened every stored main/work source and fetched one full
`get_entries` response. A single completed history exceeded the native 64 MiB
queue. Serializing full reads cannot fix an oversized individual response.

Activation now scans the owned native JSONL directly. It captures the file size,
reads at most that many bytes in 64 KiB chunks, validates the session header and
each entry identity, and passes only ID/type to the existing occurrence collector.
Memory scales with the largest JSONL record plus a chunk, not the complete
history. This is not a constant-memory JSON parser.

Malformed JSON, missing identities, invalid headers, incomplete tails,
unexpected EOF, replacement/truncation observations, invalid UTF-8, and other
I/O failures propagate. They are not caught and treated as successful baselines.
The existing serialized settings API still saves/publishes only after baseline
completion. Native setup-only sessions may have no file: only `ENOENT` means an
empty persisted history.

The absent-file rule comes from installed native source, not a production
experiment: `dist/core/session-manager.js:1025-1154` buffers setup entries, persists
the first conversation entry before committing it, and permits disposable
header-only files to be removed. Its JSONL, not resident blobs, is authoritative
(`:837` and `:1215`). The reader requires a native header, consistent with
`loadEntriesFromFile()` at `:525-567`.

Enabled recovery does not repeat activation baselines:

- Dormant main sources scan eligible persisted entries without `ensureSession`,
  native history RPC, ledger rebuild, prompt, or wake.
- Terminal works without pending/sending/unknown commands scan their persisted
  final tails without opening native sessions or advancing report/control cursors.
- `Store.observeWork()` already preserves terminal status on disconnect. The
  parent restored the original disconnect publication condition after the full
  suite exposed a regression in the initial patch; see the correction below.
- Required active main/work command, queue, permission, and report recovery keeps
  its existing reconciliation path. Terminal works with any unresolved command
  are still reconciled. This patch does not claim to paginate the separate native
  full-history RPC needed by active control recovery.

The existing collector retains revision checks, `(sessionPath, entryId)`
deduplication, same-text/different-ID occurrences, stop/toolUse/length eligibility,
failure exclusions, per-device ACKs, reconnect identity, and disable cancellation.
Neither timestamps nor message text determine occurrence identity.

## Fail before

Source receipt: `failure-before.md`, supplied by the parent and read first.
It exercised the real gateway, real bridge, installed native, an approved
synthetic device, and completed synthetic 68 MiB history.

```text
monitor: mon_S466MTHBSS94DMVV
exit: 1
0 pass / 1 fail / 1 assertion
duration: 3.06 seconds
HTTP: 500
native: socket event queue overflow: 0 queued + 71313609 incoming > 67108864
historical opens measured: 1
model requests measured: 0
```

The HTTP assertion failed before the original no-open/model assertions.
The historical-open and model values above were measurements, not passing
assertions. No new production experiment was performed.

## Commands and environment

Every executed typecheck/test below used this prefix from the owned workspace:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" \
  ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo"
```

`USER` and `LOGNAME` retained their actual inherited values. `env -i` excluded all
other inherited `ZGW_`/`ZIGMINI_` controls. Each server fixture explicitly selected
owned temporary homes, data/session paths, local synthetic provider, and gateway
ports. The engine executable above was fixed, not a moving `current` symlink.
No production transcript or private credential was read.

LSP diagnostics ran before CLI checks. LSP could not initialize because the
workspace TypeScript 7.0.2 package provides no `tsserver.js`. No dependency or
engine package was changed to bypass this. `bun run typecheck` (`tsc --noEmit`)
passed instead.

## Pass after: real native and server contracts

```sh
bun test test/contract/notification-activation-native.contract.test.ts \
  test/contract/notification-server.contract.test.ts
```

```text
monitor: mon_8Q078G5FFZ9FFJVB
exit: 0
3 pass / 0 fail
Ran 3 tests across 2 files. [2.81s]
{"scenario":"completed-large-history-activation","status":200,"overflow":null,"openedHistorical":0,"fakeProviderRequests":0}
{"scenario":"completed-history-restart-reconnect-ack","oldNotifications":0,"downtimeNotifications":1,"acknowledgedReplay":0,"openedHistorical":0,"modelRequests":0}
```

The native regression now additionally contains one historical assistant reply.
Its new downtime reply has the same text and a different entry ID. The real
gateway preserves all-replies across two restarts, suppresses the historical
reply, collects the completed-work tail once, replays its original notification
ID after an unacknowledged socket reconnect, and suppresses it after ACK and
another gateway restart. Recorded RPCs assert no historical worker open, prompt,
custom-message wake, or queued-input resume. The synthetic provider receives zero
requests. No native queue overflow appears.

The existing server contracts also passed authentication, shared web settings,
default inbox-only, live main/work replies, duplicate prevention, wrong-connection
ACK rejection, durable lost-ACK retry, enabled downtime recovery, and reenable
without backfill. Their fake native now persists the same synthetic JSONL entries
that its RPC returns; assertions were retained.

`test/fixtures/inbox-server.ts` gained only an optional notify-only device socket
selector, required to exercise the existing authenticated notification transport.

## Focused unit and typecheck receipts

Final command sequence, each command using the clean heavy prefix:

```sh
bun run typecheck
bun test test/unit/notification-history.test.ts \
  test/unit/notification-server.test.ts test/unit/hub.test.ts \
  test/unit/work.test.ts test/unit/work-reconnect.test.ts \
  test/unit/work-store.test.ts test/unit/work-watch.test.ts \
  test/unit/work-question-handoff.test.ts \
  test/unit/question-notifications.test.ts \
  test/unit/omo-check-notifications.test.ts
```

```text
monitor: mon_XMF3KM22XSVAYWX5
typecheck: exit 0
focused tests: exit 0
321 pass / 0 fail / 1364 expect() calls
Ran 321 tests across 10 files. [1417.00ms]
RECONNECT_SAMPLE finished=50 ms=0.89 opens=1
```

In particular, the existing guard for a terminal work with any older
pending/sending/unknown command passed. Active control history was not silently
discarded. The existing 50-finished/one-running reconnect guard reopened only the
running source and sent no accepted-command replay.

An earlier local focused run (`mon_7KQPMB71JQ5C4NWE`) had typecheck exit 0 and
226 pass / 1 fail across four files in 1116 ms. The new multibyte reader guard
incorrectly expected an object without the existing parser's optional
`errorMessage: undefined` field. Its expectation now checks the complete intended
message projection, including that field; no production fix or weaker content
assertion was used to turn it green. The final combined run above passed.

## New cases and mutation handoff

There are **10 new ordinary cases**, all in
`test/unit/notification-history.guards.ts`, executed by
`test/unit/notification-history.test.ts`:

1. ID-only baseline, no old backfill, distinct same-text occurrence.
2. Fixed byte snapshot, multibyte chunk boundaries, concurrent append.
3. Rejection of malformed header/record/identity and incomplete history.
4. Truncation during a scan.
5. Missing unflushed native file versus other I/O errors.
6. Failed activation leaves mode, revision, and publication unchanged.
7. Main activation without any native command.
8. Dormant main reconnect without ledger advancement or duplicate delivery.
9. Finished-work activation includes historical IDs without native open.
10. Finished-work reconnect preserves terminal state and control cursor.

All **10/10 new ordinary cases (100%, minimum required 20%)** are executable
mutation guards. The existing notification mutation harness imports their loader,
runs their unmutated control, and routes source mutants to these guards.
The added baseline-projection operator negates the actual reader's ternary
condition. No production condition was added merely to make it mutable.

Static region enumeration succeeded: **10 regions, 17 candidate code mutations**
in the actual changed `notification-history.ts`, `hub.ts`, and `work.ts`.
The existing notification regions remain included. Mutation execution, fresh
random seed, killed/surviving counts, and final seed evidence belong to the parent;
**no mutation run was executed here**.

The parent's existing native regression was extended, not counted as a new
ordinary case. Existing unit/contract notification assertions remain meaningful.

## Cleanup and remaining gates

Both real server fixtures completed their `finally` teardown without cleanup
errors. The native regression uses `cleanupInbox`, which attempts every owned
socket and gateway/bridge/native-child/temporary-directory cleanup even if an
earlier phase fails. Unit guards close stores, stop routers, disconnect Hub, and
remove their owned temporary roots in `finally`. All test/typecheck monitors
completed. The unused read-only Git pager was terminated.

The final receipts cover **324 passing focused cases** (321 unit, 3 contract).
No full `test:all`, security gate, fresh-seed mutation execution, APK/emulator
verification, independent final review, or integration was performed here.
Those gates remain explicitly parent-owned. Production repair/deployment is not
claimed.

## Parent full-suite correction

- First full `bun run test:all`: typecheck passed; unit tests reported 2,442
  passed and 1 failed across 155 files (200.85 seconds). Contracts did not run
  because the unit command failed.
- Failing existing guard: `decision-reconcile.guards.ts`, "one disconnect
  refreshes decisions once and announces each affected work once with its
  unknown status". The initial patch omitted the expected completed-work
  update `E:completed/done`.
- `src/store.ts:1230` already prevents terminal status changes. Removing the
  completed-work publication was unnecessary. The parent restored the original
  disconnect condition in `src/work.ts`; the test assertion was not changed.
- The mutation region for that removed change was removed with it. The
  persisted-history activation and terminal recovery fixes remain.
- Monitor: `mon_V18KBWBM6C6EXW3X`, exit 1. This failure is preserved; focused
  correction and final full checks remain pending at this receipt update.
