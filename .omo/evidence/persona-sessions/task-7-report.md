# Task 7: Persona maintenance admission

## Completed continuation

The continuation passed every task 7 acceptance check. This section supersedes the interrupted statuses preserved below.

```json
{
  "task": 7,
  "status": "verified",
  "changed_files": [
    "src/maintenance.ts",
    "host/omo-bridge/continuity-control.ts",
    "test/unit/persona-maintenance.guards.ts",
    "test/unit/persona-maintenance.test.ts",
    "test/contract/persona-maintenance.contract.test.ts",
    "test/mutation/persona-maintenance.test.ts",
    ".omo/evidence/persona-sessions/task-7.json",
    ".omo/evidence/persona-sessions/task-7-mutation.json",
    ".omo/evidence/persona-sessions/task-7-report.md"
  ],
  "tests": [
    { "command": "bun test test/unit/maintenance.test.ts", "result": "Exit 0; 14 passed, 0 failed." },
    { "command": "bun test test/unit/continuity.test.ts", "result": "Exit 0; 14 passed, 0 failed." },
    { "command": "bun test test/unit/persona-maintenance.test.ts", "result": "Exit 0; 10 passed, 0 failed." },
    { "command": "bunx tsc --noEmit", "result": "Exit 0." },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/continuity-ownership.contract.test.ts test/contract/session-continuity.contract.test.ts test/contract/maintenance-native.contract.test.ts test/contract/maintenance-guard.contract.test.ts test/contract/persona-maintenance.contract.test.ts",
      "result": "Exit 0; 5 passed, 0 failed, 57 assertions; 18.37 seconds."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-maintenance",
      "result": "Exit 0; seed 1902928462; 18 candidates, 18 killed, 0 survived, 0 excluded."
    },
    {
      "command": "bun test test/unit/private-strings.test.ts -t 'every file git tracks'",
      "result": "Exit 1; two unchanged task 8 authorization findings, zero task 7 findings including all three evidence files."
    }
  ],
  "manual_qa": [".omo/evidence/persona-sessions/task-7.json"],
  "cleanup": [
    "All five contract fixtures completed teardown before exit 0.",
    "Persona contract confirmed gateway, bridge, native host and fake model stopped and both temporary roots absent.",
    "Mutation supervisor completed cleanup; files=1 passed=1 failed=0 timedOut=0 notRun=0.",
    "No production service, paid model or browser was used."
  ],
  "risks": [
    "LSP initialization is unavailable because TypeScript 7.0.2 provides no tsserver.js; required CLI typecheck passed.",
    "Tracked-file security scan confirmed two inherited task 8 authorization findings. These unrelated files were not changed; no dev integration was performed.",
    "Full project suite and integrated dev verification belong to task 16."
  ]
}
```

Mutation evidence: `task-7-mutation.json`. Seed: `1902928462`. Killed/survived: `18/0`. Watcher cases: `10/11` new behavior cases (90.9%).

Commit reference: the commit containing this completed continuation section, subject `fix(maintenance): admit persona sessions in restart readiness`. Resolve its SHA with `git log -1 --format=%H -- .omo/evidence/persona-sessions/task-7-report.md`; embedding a commit's own SHA in its tree is not possible. The final execution report supplies the resolved SHA.

Out-of-scope findings retained from the prior run: authorization-rule findings at `test/contract/persona-list-tool.contract.test.ts:42` and `test/unit/persona-list-tool.test.ts:59`. No new out-of-scope runtime defect was found.

## Historical interrupted attempt

Status: task 7 implementation and required verification passed. Existing out-of-scope security findings are listed below.

## DoneClaim

```json
{
  "task": 7,
  "status": "verified",
  "changed_files": [
    "src/maintenance.ts",
    "host/omo-bridge/continuity-control.ts",
    "test/unit/persona-maintenance.guards.ts",
    "test/unit/persona-maintenance.test.ts",
    "test/contract/persona-maintenance.contract.test.ts",
    "test/mutation/persona-maintenance.test.ts",
    ".omo/evidence/persona-sessions/task-7.json",
    ".omo/evidence/persona-sessions/task-7-report.md",
    ".omo/evidence/persona-sessions/task-7-mutation.json",
    ".omo/evidence/persona-sessions/task-7-files.txt"
  ],
  "tests": [
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/maintenance.test.ts test/unit/continuity.test.ts test/contract/continuity-ownership.contract.test.ts test/contract/session-continuity.contract.test.ts test/contract/maintenance-native.contract.test.ts test/contract/maintenance-guard.contract.test.ts",
      "result": "Before the change: exit 0; 32 passed, 0 failed."
    },
    {
      "command": "bun test test/unit/persona-maintenance.test.ts",
      "result": "Before the source fix: exit 1; 4 passed, 6 failed. After the fix: exit 0; 10 passed, 0 failed."
    },
    {
      "command": "bun test test/unit/maintenance.test.ts",
      "result": "After the fix: exit 0; 14 passed, 0 failed."
    },
    {
      "command": "bun test test/unit/continuity.test.ts",
      "result": "After the fix: exit 0; 14 passed, 0 failed."
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "After the fix: exit 0."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/continuity-ownership.contract.test.ts test/contract/session-continuity.contract.test.ts test/contract/maintenance-native.contract.test.ts test/contract/maintenance-guard.contract.test.ts test/contract/persona-maintenance.contract.test.ts",
      "result": "Exit 0; 5 passed, 0 failed. Includes the real native persona readiness and owner-path failure QA."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-maintenance",
      "result": "Exit 0; seed 368621071; 18 killed, 0 survived, 0 excluded. Unmutated control passed in 71 ms."
    },
    {
      "command": "bun test test/unit/private-strings.test.ts -t 'every file git tracks'",
      "result": "Exit 1: two authorization findings in unchanged task 8 tests. No task 7 file was reported."
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-7.json",
    ".omo/evidence/persona-sessions/task-7-mutation.json"
  ],
  "cleanup": [
    "The unchanged baseline and all five post-fix contract harnesses completed teardown with exit 0.",
    "All three post-fix unit commands exited 0; guard-owned temporary directories are removed in finally.",
    "Persona QA confirmed gateway, bridge, native host and fake-model termination and both temporary home removals.",
    "The mutation supervisor reaped each mutant and removed its temporary trees; the runner exited 0.",
    "Earlier queued commands ended before starting tests; the final execution monitor completed with exit 0.",
    "No production process, browser, shared slot owner, or other worktree was modified."
  ],
  "risks": [
    "The repository-wide security check fails on two unchanged task 8 files; those files are outside this task's write scope.",
    "LSP could not initialize because the installed TypeScript package provides no tsserver.js; bunx tsc --noEmit passed.",
    "The existing node_modules symlink is untracked and must not be staged."
  ]
}
```

## Implementation and decision

- CONFIRMED: `src/maintenance.ts:185-197` changes only the role predicate. Interactive persona sessions must still match the handle-to-path owner map, durable readiness identity, and quiet native state.
- CONFIRMED: `host/omo-bridge/continuity-control.ts:122-170` admits persona to the existing normal/forced readiness and wake handlers. No new fallback or bypass was added.
- CONFIRMED: the complete production diff is two changed lines. Existing main/work branch bodies and all six original test files are unchanged (`git diff --exit-code` recorded in `task-7.json`).
- Decision: reuse the current owner proof and readiness RPC rather than add a persona-only restart path.
- Assumption checked in source: `src/hub.ts:653-670` collects runtime owners for every conversation, not only main.
- New regression cases: 10 mutation guard cases and 1 native contract scenario. The watcher share is 10/11 (90.9%).

## Verification and handoff

CONFIRMED: 38 post-fix unit tests and 5 contract tests passed. The real HTTP maintenance boundary admitted one main and one persona session and issued two continuity-readiness RPCs. A mismatched persona owner path and an unknown role with matching ownership both returned `native_owner_unverified`. No production service was called.

CONFIRMED: earlier queue timeouts and external termination happened before test start. Their records remain in `task-7.json`. The final contract and mutation sequence completed with exit 0.

Commit reference: the task branch HEAD containing this report. Resolve its SHA with `git rev-parse HEAD`; the final response supplies the concrete SHA. No push or merge is part of this task.

Mutation seed: `368621071`. Killed: `18`. Survived: `0`. Excluded: `0`. Every generated candidate in the two admission regions was exercised.

Out-of-scope findings: the existing tracked-file security check reports the authorization rule in `test/contract/persona-list-tool.contract.test.ts:42` and `test/unit/persona-list-tool.test.ts:59`. Both files are inherited from the base and unchanged by task 7. No private value is included here. The missing language-server entry point is an environment limitation.
