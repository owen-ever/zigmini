# Task 3 report

DoneClaim:
```json
{
  "task": 3,
  "changed_files": [
    "src/store.ts",
    "src/hub.ts",
    "src/protocol.ts",
    "test/unit/store.test.ts",
    "test/unit/hub.test.ts",
    "test/unit/persona-store-columns.guards.ts",
    "test/mutation/persona-store-columns.test.ts",
    ".omo/evidence/persona-sessions/task-3.txt",
    ".omo/evidence/persona-sessions/task-3-mutation-initial.json",
    ".omo/evidence/persona-sessions/task-3-mutation.json",
    ".omo/evidence/persona-sessions/task-3-report.md"
  ],
  "tests": [
    {
      "command": "bun test test/unit/store*.test.ts test/unit/hub.test.ts",
      "result": "Baseline exit 0: 130 passed. Acceptance exit 0: 134 passed, 0 failed."
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "Exit 0 after locked development dependency installation. Initial attempt lacked Bun types."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-store-columns",
      "result": "Exit 0: seed 2002445098, 12 killed, 0 survived, 1 documented equivalent excluded. Initial seed 1207797670 exited 1 with that equivalent survivor."
    },
    {
      "command": "GIT_MASTER=1 git diff --check",
      "result": "Exit 0."
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-3.txt",
    ".omo/evidence/persona-sessions/task-3-mutation.json",
    ".omo/evidence/persona-sessions/task-3-mutation-initial.json"
  ],
  "cleanup": [
    "New guard database handles close and temporary roots are removed in finally blocks.",
    "Mutation supervisor cleans isolated child/source roots; command completed.",
    "Shared mutation lock absent: MUTATION_LOCK_CLEAN.",
    "No gateway, bridge, OMO engine, browser or paid model was started."
  ],
  "risks": [
    "Production database was not opened; migration QA used an isolated old-schema copy.",
    "Language-server diagnostics unavailable: pinned TypeScript 7.0.2 has no tsserver.js. Compiler check passed."
  ]
}
```

Commit: the task commit at `HEAD` on `feat/persona-sessions-59305b88-t3`.
Resolve its SHA with `git rev-parse HEAD`. The committed report uses this
reference to avoid embedding its own commit hash.

Implementation: idempotent column migration, nullable persona binding,
reversible hidden state, and hidden-row filtering in snapshot conversations
and activity. Existing internal list and id-lookup semantics remain intact.
Four new regression cases are mutation watchers (100%).

Mutation: seed `2002445098`; killed `12`; survived `0`; equivalent exclusions `1`.
Out-of-scope bugs found: none.
