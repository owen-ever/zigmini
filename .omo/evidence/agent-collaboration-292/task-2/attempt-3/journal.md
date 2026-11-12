# T2 B1/B2 repair journal

- command_seq: 10; checkpoint: 2026-11-05T15:21:16.654Z; attempt: 3.
- Runtime observed: chatgpt-subscription / gpt-6-astra.
- Baseline HEAD: 2ee7792c3480abfc0bbfb033ee36734f94f212f1.
- Scope: existing uncommitted T2 Store and its direct guards only. No rebuild, commit, merge, push, documentation ownership, service, managed-call or peer product changes.
- Prior raw logs and attempt-2 receipts remain historical inputs, not current completion.

## Hypotheses and discriminators

1. B1: assertArtifactGrant omits cancelled. An exact existing read after API cancel_requested -> settlement -> cancelled will unexpectedly create a release claim. Test requires read_cancelled and unchanged claim/event counts.
2. B2: prepareAgentResult excludes a consumed child's reply activation while commitAgentResult accepts its exact parent. A real parent/child/result/reply-consume flow will fail with result_conflict before preparing any parent artifact.
3. Alternative: stale binding or incomplete settlement explains either probe. Record actual request/activation/binding state from Store calls, assert setup before the tested action, and reject unrelated errors by exact code. No state UPDATE injection.

## Planned verification and ownership

| Gate | Command / scope | Pass criterion |
| --- | --- | --- |
| Red | bun test test/unit/agent-collaboration-store.test.ts --test-name-pattern 'B1\|B2' | B1 actual missing read_cancelled; B2 actual result_conflict on valid preparation |
| Green | bun test test/unit/agent-collaboration-store.test.ts | All direct Store cases pass, including final parent result/manifest commit and invalid continuation rejection |
| Types | bun run typecheck | exit 0; LSP is unavailable because installed TypeScript 7.0.2 lacks tsserver.js |
| Mutation | bun run test:mutation agent-collaboration-store | Fresh seed, bounded source sample plus mandatory B1/B2 regressions, zero survivors, exact new guards kill relevant mutations; defensible distinct watcher count >=20% |

Each command uses clean env -i HOME/PATH/USER/LOGNAME/SHELL/TMPDIR/LANG, isolated caches and runtime homes inside the owned root, a shared heavy slot, and a tracked bounded completion monitor. Unit/type budget 300 seconds, mutation 600 seconds. No API/provider/browser/Android/full suite run is needed. Prior unchanged consumer tests retain their original evidence.

## Artifact ledger

- New durable test fixture: test/fixtures/agent-collaboration-store-repairs.ts; registered in existing guards.
- Store edits: only cancellation grant fence and exact parent continuation preparation.
- Mutation driver: focused mandatory source regressions; retain existing seeded source sample and cap mutations.
- New owned temporary root: /tmp/zgw-t2-a3.7W2i8u, inode 333595432. DB connections closed in existing fixture finally blocks. Exact root and open handles were inspected before Trash.
- New attempt-3 logs/receipts are durable evidence, not disposable artifacts.
- No production DB/data access or debug server is required.

## Results

CONFIRMED: red.log records 5 pass / 2 fail. B1 reached cancelled revision 4 with the original binding and zero releases, then failed with Missing expected exception. B2 reached parent running with a different child request ID, then failed with result_conflict at prepareAgentResult. These are executed failures, not the verifier's earlier proposals.

CONFIRMED: green.log records 41 pass / 0 fail. B1 preserves zero release claims after cancelled; B2 commits the parent manifest, provenance, result, recipient grant and reply. Unrelated parent, stale revision, old binding, changed current binding and restored epoch are rejected by exact error code. No SQL request/activation state injection was used.

CONFIRMED: typecheck.log is exit 0. mutation.log uses fresh seed 2215332850, 21 killed / 0 survivors / 0 exclusions, control 446 ms within the 20000 ms mutant bound. Seven mandatory regressions are killed by the relevant new guards. Eleven distinct proven guards out of 42 cases is 26.19%; registration alone is not counted. No seed retry or padding was used.

CONFIRMED: only two Store hunks changed from the preserved attempt-2 source (+4/-2 lines). The other five product blobs match attempt 2. Existing 242 legacy consumer tests are reused, not rerun. Bug295 was not merged and no managed-call implementation was added.

CONFIRMED: lsof found no open handles; exact writer/mutation PID query found no remaining processes. The first Finder POSIX-file call failed with -1728. The same inode was then addressed at /private/tmp/zgw-t2-a3.7W2i8u, converted to an alias outside Finder, and successfully moved to ~/.Trash. Both results are retained in cleanup.json; no post-success repeat occurred. All four run monitors delivered terminal exits.

The existing mutation runner's internal per-mutant removal behavior was reused unchanged; the owning root was moved to Trash. No production DB/data was opened. A production-home whole-tree before/after equality scan was not performed.
