# Task 6 DoneClaim

```json
{
  "task": 6,
  "changed_files": [
    "host/omo-bridge/persona-control.ts",
    "host/omo-bridge/bridge.ts",
    "src/main.ts",
    "test/fixtures/persona-control.ts",
    "test/unit/persona-control.test.ts",
    "test/unit/persona-control.guards.ts",
    "test/mutation/persona-control.test.ts",
    "test/contract/persona-control.contract.test.ts",
    "test/contract/persona-control-native.contract.test.ts",
    ".omo/evidence/persona-sessions/task-6.txt",
    ".omo/evidence/persona-sessions/task-6-mutation.json",
    ".omo/evidence/persona-sessions/task-6-files.txt",
    ".omo/evidence/persona-sessions/task-6-report.md"
  ],
  "tests": [
    {
      "command": "bun test test/unit/agent-rules.test.ts test/unit/agent-request-rules.test.ts test/unit/work.test.ts test/unit/bridge-omo-pin.test.ts test/unit/persona-definition.test.ts",
      "result": "Baseline before edits: exit 0, 130 passed."
    },
    {
      "command": "bun test test/unit/persona-control.test.ts",
      "result": "Exit 0, 19 passed."
    },
    {
      "command": "bun test test/unit/persona-control.test.ts test/unit/agent-rules.test.ts test/unit/agent-request-rules.test.ts test/unit/work.test.ts test/unit/bridge-omo-pin.test.ts test/unit/persona-definition.test.ts",
      "result": "Exit 0, 149 passed."
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "Exit 0."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/persona-control.contract.test.ts",
      "result": "Exit 0, 1 passed."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/persona-control-native.contract.test.ts",
      "result": "Exit 0, 2 passed."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-control",
      "result": "Exit 0. Seed 792923903; 13 killed, 0 survived, 0 excluded."
    },
    {
      "command": "bun test test/unit/private-strings.test.ts -t 'every file git tracks'",
      "result": "Existing failure: 2 findings in unchanged .omo/plans/persona-sessions.md:5, categories private-term and private-list."
    },
    {
      "command": "bun scripts/secret-scan.ts --pack .omo/evidence/persona-sessions/task-6-files.txt",
      "result": "Exit 0; all 13 changed source, test and evidence files checked; 0 findings."
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-6.txt",
    ".omo/evidence/persona-sessions/task-6-mutation.json"
  ],
  "cleanup": [
    "Unit and native fixtures released their locks, stopped their HTTP servers, removed their temporary homes and restored environment variables.",
    "The endpoint contract stopped its isolated gateway and fake RPC server and removed its temporary home.",
    "The mutation supervisor cleaned mutant process trees and directories; the runner released its heavy lock.",
    "No browser, OMO host, paid model, production API or production database was used."
  ],
  "risks": [
    "Tool-level confinement, not an OS sandbox.",
    "Abrupt death inside the synchronous .lock.claim critical section can leave a claim directory. Writes fail closed.",
    "Native SDK editor semantics are checked in contract tests; unit CI uses an exact-replacement SDK fake because it installs no OMO.",
    "Existing LSP diagnostics cannot initialize because TypeScript 7.0.2 has no tsserver.js; tsc passed.",
    "The unchanged plan document has two existing security findings; integration must resolve them outside task 6."
  ]
}
```

## Delivery

Branch: `feat/persona-sessions-59305b88-t6`.
Commit message: `feat(bridge): persona-control extension with tool isolation`.
The commit containing this report is the task's single implementation commit.
Its immutable SHA is recorded after creation in the final handoff.
The post-commit SHA receipt is metadata only; it cannot be embedded in the commit whose hash it names.

Mutation seed: `792923903`; killed `13`; survived `0`.
Watcher ratio: `7 / 22` behavior cases, `31.8%`.

## Decisions and assumptions

- The extension uses the existing native filesystem policy in addition to the required tool-call guard.
- The native SDK's public editor computes the projected MEMORY result with memory-only I/O. A second fuzzy-edit algorithm was rejected.
- Approved skill bodies are preloaded. All model file reads still stay inside knowledge; skills do not create an outside-root read exception.
- `mergePersonaDefinition().body` includes the common body. The extension appends it only once, after the package daily-memory rule, so common defaults can override that rule.
- Task 2 runs in parallel. The authenticated endpoint therefore uses task 1's parser directly rather than depending on an unavailable file-store API.
- History-search registration remains task 12's responsibility. Task 6 includes its required tool name in the allowlist.
- Review found one extension responsibility, 223 nonblank/noncomment source lines, no type suppressions, no skipped tests, no placeholders and no main/work behavior change.

## Out-of-scope findings

- CONFIRMED: the existing TypeScript package cannot start the configured LSP server. The required compiler check passes.
- CONFIRMED: `.omo/plans/persona-sessions.md:5` has two existing security findings. `git diff HEAD -- .omo/plans/persona-sessions.md` is empty; its last commit is `b2de2632`. The task did not edit this file or relax the scanner.

## Commit receipt

Commit SHA: `b31e6af1e5bc6dfe4653d4a9bd5aea6efa6f45aa`.
The implementation, tests and complete pre-commit report are in that single commit.
Only this post-commit SHA receipt is an uncommitted metadata addition.
