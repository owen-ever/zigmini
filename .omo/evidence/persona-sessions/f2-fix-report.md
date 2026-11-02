# F2 fix report

Status: all requested verification gates passed on
`feat/persona-sessions-59305b88-f2`. This report accompanies the single fix
commit. No push or merge was attempted.

## Implemented

- HIGH-1: `src/persona/files.ts:7` owns the trash name writer and ISO timestamp
  parser. `src/gc.ts:189` uses that parser. Only names without a timestamp use
  mtime. Invalid ISO timestamps are excluded from cleanup.
- MEDIUM-1: `src/persona/files.ts:91` omits broken definitions per entry.
  `src/persona/api.ts:55` shares visible, readable persona summaries between
  listing and defaults-update notifications. Orphan and hidden conversations do
  not make defaults saving fail.
- MEDIUM-2: `src/persona/api.ts:118` omits unreadable, invalid, and symlinked trash
  entries without discarding healthy entries.
- Startup warning recovery: `src/hub.ts:2922` treats the warning RPC as
  non-critical. A rejected request or missing/non-array warnings logs one
  diagnostic line and emits no warning notices. Session opening continues.
  `test/contract/persona-api.harness.ts:38` now supplies `{ warnings: [] }` for
  the normal `zgw.persona_warnings` request.

Regression tests use real file stores, API handlers, Store/Hub instances and the
isolated gateway's internal list endpoint. Three GC mutation watchers create a
persona, set its folder mtime to 40 days ago, call the real trash method, and
check deletion ages of zero, exactly 30 days, and 30 days plus one minute.
Existing GC name fixtures now use the file store's writer.
Four HTTP contract cases also open real gateway persona sessions while the
native wire fixture rejects the warning request or returns missing, non-array,
or null warning data.

## Verification

All commands ran from `~/Developer/zigmini-gateway-wt/persona-sessions-59305b88-f2`
and finished before this report was written.

- Baseline: `bun test test/unit/gc.test.ts test/unit/persona-files.test.ts
  test/unit/persona-api.test.ts test/unit/persona-list-tool.test.ts` passed:
  47 pass, 0 fail.
- New regressions exposed failures before the production fixes.
- Final same four-file unit command passed: 54 pass, 0 fail.
- `bunx tsc --noEmit` passed with no output.
- `git diff --check` passed.
- Final clean-run contract command for
  `test/contract/persona-api.contract.test.ts`,
  `test/contract/persona-list-tool.contract.test.ts`, and
  `test/contract/persona-compaction.contract.test.ts` passed:
  21 pass, 0 fail, 182 assertions. The internal list contract passed with broken
  persona folders. All four warning-failure cases passed.
- Contract cleanup reported gateway/Hub shutdown, closed Store connections,
  stopped HTTP fixtures, drained native processes, and removed temporary roots.
- Clean-run mutation command `bun run test:mutation gc.test` passed.
  GC seed: `1026697750`; 20 mutants killed; zero survivors. Timestamp parser
  mutations were killed by the real writer round-trip watchers.
  Full GC result: `.omo/evidence/persona-sessions/f2-fix-mutation.json`.
  The substring filter also selected the existing RPC-host GC mutation entry.
- Preserved raw evidence:
  `.omo/evidence/mutation/2026-10-30T183706.773Z-gc-seed1026697750.json` and
  `.omo/evidence/mutation/2026-10-30T183708.653Z-rpc-host-gc-seed482661165.json`.
  The latter killed 12 mutants with zero survivors. The later warning-fetch
  changes do not alter the GC mutation targets or their guard inputs, so the
  passing mutation evidence is reused.

LSP diagnostics could not initialize because TypeScript 7.0.2 has no
`tsserver.js`. The compiler check above passed. No dependency was installed.

## Resolved contract blocker

CONFIRMED: Before the authorized warning-fetch correction, four existing persona
API contracts received HTTP 503 instead of 200
from `GET /api/commands?conv=<persona-conversation>`:

- Lifecycle: `test/contract/persona-api.contract.test.ts:97`.
- Open native question: `test/contract/persona-api.contract.test.ts:155`.
- Native close refusal: `test/contract/persona-api.contract.test.ts:170`.
- Concurrent deletion admission: `test/contract/persona-api.contract.test.ts:185`.

CONFIRMED from the original source: the wire fixture did not implement
`extension_request`, and Hub iterated the missing `warnings` field.
The orchestrator authorized both the non-critical Hub behavior and the fixture
response correction. All four original scenarios now pass without weakened
assertions. No blocker remains.

## Inputs and scope

The requested `.omo/evidence/persona-sessions/F2.md` is absent in this worktree.
The three findings supplied in the task were used as the review inputs.
Broken entries are omitted, preserving the existing list response schemas.
`CHANGELOG.md` and the untracked `node_modules` symlink were not modified or
staged. No production service or paid/subscription model was invoked. Native
compaction contracts used the existing isolated test environment.
