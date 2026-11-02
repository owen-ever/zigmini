Task 4 implements the trusted persona REST API and lifecycle. All required acceptance scenarios and TypeScript checks pass.

DoneClaim
```json
{
  "task": 4,
  "commit_sha": "24cc68e27530d2c51056a2828e40a06e8e3cfb9f",
  "changed_files": [
    "src/persona/api.ts",
    "src/hub.ts",
    "src/main.ts",
    "test/unit/persona-api.guards.ts",
    "test/unit/persona-api.test.ts",
    "test/mutation/persona-api.test.ts",
    "test/contract/persona-api.contract.test.ts",
    "test/contract/persona-api.harness.ts",
    ".omo/evidence/persona-sessions/task-4.json",
    ".omo/evidence/persona-sessions/task-4-mutation.json",
    ".omo/evidence/persona-sessions/task-4-mutation-attempt1.json",
    ".omo/evidence/persona-sessions/task-4-report.md"
  ],
  "tests": [
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/persona-definition.test.ts test/unit/persona-files.test.ts test/unit/store.test.ts test/unit/hub.test.ts test/contract/persona-control.contract.test.ts",
      "result": "169 pass, 0 fail; baseline before edits",
      "exit_code": 0
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/persona-api.test.ts test/contract/persona-api.contract.test.ts",
      "result": "14 pass, 0 fail on final source",
      "exit_code": 0
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "No diagnostics on final source",
      "exit_code": 0
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-api",
      "result": "16 killed, 0 survived",
      "seed": 2090079132,
      "exit_code": 0
    },
    {
      "command": "GIT_MASTER=1 bun test test/unit/private-strings.test.ts -t 'every file git tracks'",
      "result": "1 pass, 0 fail; zero security findings across tracked files, including staged evidence",
      "exit_code": 0
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-4.json"
  ],
  "cleanup": [
    "Every contract fixture closes owned WebSockets, awaits gateway exit, stops its fake RPC server, removes its isolated temp home and asserts removal.",
    "The mutation runner supervisor removes mutant copies and child temp roots; the runner exited 0.",
    "Direct REST manual QA cleanup receipts are all true.",
    "No real OMO child, model request, browser, production service, or production DB was started or accessed."
  ],
  "risks": [
    "Only this post-commit SHA receipt is uncommitted. Implementation, tests, QA evidence and the report body are in the commit.",
    "LSP unavailable: installed TypeScript 7.0.2 has no tsserver.js. Required bunx tsc --noEmit exits 0.",
    "Persona session model routing and persona.applied emission belong to task 5; stale calculation consumes those records."
  ],
  "out_of_scope_bugs": [],
  "mutation": {
    "seed": 2090079132,
    "killed": 16,
    "survived": 0,
    "watcher_cases": 7,
    "new_cases_including_mutation_runner": 15
  }
}
```

Review: The new API module owns the REST boundary. JSON shapes and definition contents are checked before persistence. Hub admission blocks input while deletion closes the native session. No new type assertions, suppressions, skipped tests or placeholders were added. Existing large hub/main modules were not refactored.

The first contract fixture attempt and first mutation failure are recorded in task-4.json and task-4-mutation-attempt1.json. The guards were corrected and the final source passed. No out-of-scope production bug was found.
