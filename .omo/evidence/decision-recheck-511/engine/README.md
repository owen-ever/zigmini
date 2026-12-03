# Bug 511 engine evidence

Baseline: `18127114`, read-only installed OMO `5.1.79-zgw.9`, senpi `2026.11.18-3`.
Revision audit: 898 local branch/remote-tracking refs and 30 checked-out worktrees, including the
`agent-isolation-8a5b5044` worktrees. No revision 10 claim was found.

## Red runs

- `bun test test/unit/engine-5179-required-question.test.ts`, with `ZGW_QUESTION_GUARD_DIST` pointing at revision 9:
  exit 1, 2 pass, 2 fail. The deadline tracker recorded `["inactivity"]` while required questions were pending
  (expected `[]`). The drain selector returned `[]` instead of parking the question-only session.
  Optional/foreign questions and the hard max-runtime controls passed.
- `bun test test/contract/required-question-handoff.contract.test.ts`, with `ZGW_OMO_BIN` pointing at an isolated
  copy of revision 9: exit 1, 0 pass, 1 fail. The run reached native drain with the question and a busy control.
  Native emitted `host_superseded` but `required question parked on A did not complete within 20000ms`.

The commands used clean environments. The checker, contract, and mutation invocations used the corresponding
`bun run heavy` slot and a Perl alarm. Contract homes, socket paths, fake model and the engine candidate were isolated.
The gateway launcher selected unbundled `dist/cli.js` -> `cli-main.js` -> `main.js` -> `modes/rpc/multi-session-host.js`.

## Initial candidate run and correction

The isolated `./check-omo.sh 5.1.79` built `5.1.79-zgw.10`; candidate hashes verified for all 99 manifest files.
The focused unit run passed (exit 0, 4 pass, 0 fail), but the two-generation contract showed that
`binding.pendingPrompts()` still contains the whole running RPC prompt promise during the required wait.
It is not a queued-input signal. The revised predicate uses the admission and session-work snapshot
plus the agent's actual steer and follow-up queues, and retains the host's separate in-flight RPC check.

## Revised candidate

- `./check-omo.sh 5.1.79` built the revised `5.1.79-zgw.10` in a second isolated home; independent
  `verifyHashes` exited 0 and verified all 99 patched file hashes.
- `bun test test/unit/engine-5179-required-question.test.ts`: exit 0, 4 pass, 0 fail.
- `bun test test/unit/engine-5179-*.test.ts`: initially exit 1, 61 pass, 1 fail. The full replay in
  `engine-5179-failover.guards.ts` needed four missing stock sources. As in the revision 6 fixture
  extension (`b8c932d1`), `test/fixtures/engine-5179-pristine.json` now stores the complete original
  texts as JSON strings. All four came from the checker's isolated stock 5.1.79 installation and
  matched their manifest `originalSha256`: `ask-user/registry.js`, `turn-deadline.js`,
  `session-drain.js`, and `session-router-occupancy.js`. Rerun: exit 0, 89 pass, 0 fail, 11 files.
- `bun run typecheck`: exit 0.
- The full checker exited 1: checker-selected contracts 29 pass, 0 fail; checker-wide units
  5,869 pass, 26 fail. This is not a green full-checker result. These failures include environment,
  security, release, compaction package, close and gateway notification/reattachment tests.
  The compaction package guard separately pins the exact engine revision and manifest bindings.
  Updated that table for revision 10 without changing its assertions. Targeted rerun
  (`bun test test/unit/engine-compaction-original-package.test.ts`): exit 0, 8 pass, 0 fail.
  The checker-wide run was not repeated after this correction.
- `bun test test/contract/required-question-handoff.contract.test.ts`, with `ZGW_OMO_BIN` pointing at
  the revised candidate: exit 0, 1 pass, 0 fail. A reached native drain, parked the question while
  retaining the in-flight control session, and exited after the control was released. B reissued the
  same tool call, emitted one answered settlement, and had no pending questions after the answer turn.
- `bun test test/mutation/engine-5179-required-question.test.ts`: exit 0; fresh seed
  `546479408`, 5 of 5 sampled mutants killed, zero survivors. See
  `required-question-seed546479408.json`.
- Patch SHA-256: `6d92a15717c8ca03c25eafadef11795b64aa48d53ba04c569557826063794f2e`.
- Manifest SHA-256: `3be88f96dda4a94aaa4b3fca50b0cbe979eac3445773e903f078cbcb1aa852ec`.

The three final monitors exited. No processes referencing the owned test roots remained.
Both temporary roots were removed after resolving and validating their paths; their absence
and `git diff --check` (exit 0) were verified. No production engine was installed or activated.
