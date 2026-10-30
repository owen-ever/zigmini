# Task 9: persona compaction verification

CONFIRMED: Scenarios (a)-(i) pass. The combined run passed 54 tests. The final TypeScript check and four guard cases passed. The mutation entry used seed `989258788`: 12 killed, 0 survived. Four of 13 new behavior cases are mutation guards (30.8%). Evidence: `task-9.json`, `task-9-mutation.json`.

CONFIRMED: Scenario (h) exposed a persona startup-warning defect. The extension emitted the warning before Hub owned the native session. The fix exposes the current startup-warning snapshot through `zgw.persona_warnings`. Hub reads it after binding a newly opened persona. Main sessions and reattachments do not request it. Sources: `host/omo-bridge/persona-control.ts:125-135`; `src/hub.ts:2919-2925`. Shared compaction behavior and existing main compaction test files were not changed.

The suite uses production Hub and Store, a real bridge/native host, authenticated local definition HTTP and local fake models. Scenario (f) reconstructs Hub and Store while native compaction remains live; it is not an operating-system service restart. The chosen fix preserves warnings until the gateway can publish them. It does not defer warnings until a later model turn.

```json
{
  "task": 9,
  "changed_files": [
    "src/hub.ts",
    "host/omo-bridge/persona-control.ts",
    "test/contract/persona-compaction.contract.test.ts",
    "test/contract/persona-compaction.harness.ts",
    "test/fixtures/compaction-runtime-model.ts",
    "test/fixtures/persona-control.ts",
    "test/fixtures/persona-session.ts",
    "test/unit/persona-compaction.guards.ts",
    "test/unit/persona-compaction.test.ts",
    "test/mutation/persona-compaction.test.ts",
    ".omo/evidence/persona-sessions/task-9.json",
    ".omo/evidence/persona-sessions/task-9-mutation.json",
    ".omo/evidence/persona-sessions/task-9-report.md"
  ],
  "tests": [
    {
      "command": "~/Developer/zigmini-gateway-wt/persona-sessions-59305b88/.omo/ulw-execute/cleanrun.sh test ~/Developer/zigmini-gateway-wt/persona-sessions-59305b88-t9 bun test test/contract/compaction-deadlock.contract.test.ts test/contract/session-reload.contract.test.ts",
      "result": "exit 0; baseline 3 pass, 0 fail"
    },
    {
      "command": "~/Developer/zigmini-gateway-wt/persona-sessions-59305b88/.omo/ulw-execute/cleanrun.sh test ~/Developer/zigmini-gateway-wt/persona-sessions-59305b88-t9 bun test test/unit/persona-session.test.ts test/unit/persona-control.test.ts test/contract/persona-session.contract.test.ts",
      "result": "exit 0; baseline 32 pass, 0 fail"
    },
    {
      "command": "~/Developer/zigmini-gateway-wt/persona-sessions-59305b88/.omo/ulw-execute/cleanrun.sh test ~/Developer/zigmini-gateway-wt/persona-sessions-59305b88-t9 bun test test/contract/persona-compaction.contract.test.ts test/contract/compaction-*.contract.test.ts test/contract/session-reload.contract.test.ts test/contract/persona-session.contract.test.ts test/unit/persona-compaction.test.ts test/unit/persona-session.test.ts test/unit/persona-control.test.ts",
      "result": "exit 0; 54 pass, 0 fail"
    },
    {
      "command": "~/Developer/zigmini-gateway-wt/persona-sessions-59305b88/.omo/ulw-execute/cleanrun.sh mutation ~/Developer/zigmini-gateway-wt/persona-sessions-59305b88-t9 bun run test:mutation persona-compaction",
      "result": "exit 0; seed 989258788; 12 killed, 0 survived"
    },
    {
      "command": "bunx tsc --noEmit && bun test test/unit/persona-compaction.test.ts",
      "result": "exit 0; compiler clean; four final guards pass"
    },
    {
      "command": "bun scripts/secret-scan.ts --pack <(GIT_MASTER=1 git diff --cached --name-only)",
      "result": "exit 0; 13 files; 0 findings, 0 skipped"
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-9.json",
    ".omo/evidence/persona-sessions/task-9-mutation.json"
  ],
  "cleanup": [
    "All monitored commands exited.",
    "Nine native persona rigs reported gateway state closed, HTTP stopped, native descendants drained and temporary roots removed.",
    "Mutation supervisor removed mutant trees; runner reported no timeout or omitted entry.",
    "Final inventory found zero task-worktree fixture processes."
  ],
  "risks": [
    "Restart coverage reconstructs Hub and Store on a live bridge; it does not restart launchd.",
    "LSP unavailable because TypeScript 7.0.2 has no tsserver.js; compiler check passed.",
    "Pre-existing node_modules symlink remains untracked and uncommitted."
  ],
  "mutation": {
    "seed": 989258788,
    "killed": 12,
    "survived": 0
  },
  "out_of_scope_bugs": []
}
```

Commit subject: `test(persona): compaction and context overflow contract suite`.
The task commit is the commit containing this report on `feat/persona-sessions-59305b88-t9`; its resolved SHA is returned with the final handoff.
No push, merge, version change or production action was performed. CHANGELOG remains owned by the orchestrator.
