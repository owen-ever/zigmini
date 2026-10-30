# Task 5 DoneClaim

Persona sessions now open with their merged definition, knowledge cwd and persona context. Definition failures stop opening and persist a web error. Applied SHA and notification policy are session snapshots. Main session behavior is preserved.

```json
{
  "task": 5,
  "changed_files": [
    "src/hub.ts",
    "src/reply-notifications.ts",
    "src/transcript.ts",
    "test/fixtures/persona-session.ts",
    "test/unit/persona-session.guards.ts",
    "test/unit/persona-session.test.ts",
    "test/contract/persona-session.contract.test.ts",
    "test/mutation/persona-session.test.ts",
    ".omo/evidence/persona-sessions/task-5.json",
    ".omo/evidence/persona-sessions/task-5-mutation.json",
    ".omo/evidence/persona-sessions/task-5-report.md"
  ],
  "tests": [
    {
      "command": "bun test test/unit/hub.test.ts test/unit/notification-server.test.ts test/unit/transcript.test.ts test/unit/persona-api.test.ts",
      "result": "Baseline: exit 0; 150 passed, 0 failed."
    },
    {
      "command": "bun test test/unit/hub.test.ts test/unit/persona-session.test.ts",
      "result": "Exit 0; 137 passed, 0 failed."
    },
    {
      "command": "bun test test/unit/notification-server.test.ts test/unit/transcript.test.ts test/unit/persona-api.test.ts",
      "result": "Exit 0; 22 passed, 0 failed."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/persona-session.contract.test.ts test/contract/persona-api.contract.test.ts",
      "result": "Exit 0; 11 passed, 0 failed."
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "Exit 0 after correcting the new test callback return type."
    },
    {
      "command": "bun test test/unit/persona-session.test.ts",
      "result": "Final fixture run: exit 0; 9 passed, 0 failed."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-session",
      "result": "Exit 0; seed 410066793; 16 killed, 0 survived, 1 equivalent excluded."
    },
    {
      "command": "bun test test/unit/private-strings.test.ts -t 'every file git tracks'",
      "result": "Exit 0; 1 passed, 0 failed; zero security findings in tracked files including staged task-5 evidence."
    }
  ],
  "manual_qa": [".omo/evidence/persona-sessions/task-5.json"],
  "cleanup": [
    "All task-5 isolated gateway processes exited; fake RPC servers stopped; sockets closed; temporary homes removed.",
    "Mutation child supervisors cleaned their processes and temporary roots; the runner completed with no timeout or skipped file."
  ],
  "risks": [
    "TypeScript LSP has no tsserver.js; the required compiler check passed.",
    "Contracts use a wire-level fake engine, not a paid model. Real-native continuity coverage belongs to plan todo 9."
  ]
}
```

## Decisions and evidence

- CONFIRMED: `persona.applied` contains `sha`, `at`, and the applied `notify` policy. Live file reads on every notification were rejected because edits apply only to a new session (`src/hub.ts:2906`, `src/reply-notifications.ts:67`).
- CONFIRMED: reattaching an existing native session preserves its application SHA. Definition edits remain stale until a new session opens (`test/unit/persona-session.guards.ts:178`).
- CONFIRMED: the API already computes stale from the latest applied SHA. Task 5 supplies the real event rather than duplicating the API logic (`src/persona/api.ts:39`).
- CONFIRMED: all 9 new unit cases are mutation guards; this exceeds the 20% minimum. The seed, exact mutated code, killers and equivalent exclusion are in `task-5-mutation.json`.
- CONFIRMED: first-message and deleted-definition-on-restart QA ran through a real isolated gateway and web transport (`test/contract/persona-session.contract.test.ts:78`, `:123`).
- Out-of-scope bugs found: none.
- CHANGELOG.md remains owned by the orchestrator.

## Commit receipt

Commit SHA: `19643cca2914f31ab6f5c84daba3699c39f171d1`.

Branch: `feat/persona-sessions-59305b88-t5`.

Subject: `feat(hub): open persona sessions with their definition`.

Author: `owen-ever`. `git log -1 --format=%B` contains neither an attribution trailer nor an at-sign.

The commit contains the implementation, tests, QA evidence, mutation result and report. This post-commit SHA receipt is the only task-authored uncommitted change. The pre-existing untracked `node_modules` symlink was not staged. No push or merge was performed.
