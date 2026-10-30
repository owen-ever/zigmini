# Task 1 DoneClaim

## Independent-review fix

```json
{
  "task": "1. Persona definition model and field registry: repeated-save newline fix",
  "changed_files": [
    "src/persona/definition.ts",
    "test/unit/persona-definition.test.ts",
    "test/unit/persona-definition.guards.ts",
    "test/mutation/persona-definition.test.ts",
    ".omo/evidence/persona-sessions/task-1.txt",
    ".omo/evidence/persona-sessions/task-1-mutation-fix.json",
    ".omo/evidence/persona-sessions/task-1-report.md"
  ],
  "tests": [
    {
      "command": "bun test test/unit/persona-definition.test.ts",
      "result": "Original baseline: exit 0, 20 pass. New tests before fix: exit 1, 20 pass and 2 fail. Fixed source: exit 0, 22 pass and 0 fail."
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "Exit 0."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_FILE_S=180 ZGW_MUTATION_TOTAL_S=210 bun run heavy mutation -- bun run test:mutation persona-definition",
      "result": "Exit 0; seed 1453757522; 17 killed, 0 survived, 0 exclusions. The separator regression mutant was killed by the new watcher."
    },
    {
      "command": "GIT_MASTER=1 git diff --check",
      "result": "Exit 0."
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-1.txt",
    ".omo/evidence/persona-sessions/task-1-mutation-fix.json"
  ],
  "cleanup": [
    "Mutation runner exited 0; files=1 passed=1 failed=0 timedOut=0 notRun=0.",
    "Mutation fixture supervisors removed their temporary trees and reaped child processes.",
    "Post-run shell printed MUTATION_LOCK_RELEASED.",
    "No gateway, bridge, OMO model, browser or production service was started."
  ],
  "risks": [
    "LSP diagnostics unavailable: TypeScript 7.0.2 lacks tsserver.js and JSON Biome is not installed. The required TypeScript CLI check passed."
  ]
}
```

CONFIRMED: `src/persona/definition.ts:130` now concatenates retained entries without
an extra newline. Generated entries receive one trailing newline. The regression
changes only the name on every iteration and compares exact output after five saves.
Unknown YAML text, including quotes, comments and intentional interior blank lines,
remains verbatim. Manual name-only edits now stay at 57 bytes instead of growing
58 -> 59 -> 60 -> 61 -> 62 bytes. Forbidden `tools.bash` still reports its field.

New watcher coverage: 1 of 2 added unit cases (50%). Total watchers: 9 of 22 cases.
Mutation seed: **1453757522**. Killed: **17**. Survived: **0**.
Out-of-scope bugs found: none.

This fix is a new commit after `66cb284a`, on `feat/persona-sessions-59305b88-t1`.
Commit SHA: resolve with `git log -1 --format=%H -- .omo/evidence/persona-sessions/task-1-report.md`.
The final response records the resulting SHA; this file cannot embed its own
containing commit hash. No push or merge is part of this task.

## Original implementation report (historical)

```json
{
  "task": "1. Persona definition model and field registry",
  "changed_files": [
    "src/persona/fields.ts",
    "src/persona/definition.ts",
    "test/unit/persona-definition.test.ts",
    "test/unit/persona-definition.guards.ts",
    "test/mutation/persona-definition.test.ts",
    ".omo/evidence/persona-sessions/task-1.txt",
    ".omo/evidence/persona-sessions/task-1-mutation.json",
    ".omo/evidence/persona-sessions/task-1-report.md"
  ],
  "tests": [
    {
      "command": "bun test test/unit/agent-rules.test.ts",
      "result": "Baseline before implementation: exit 0; 13 pass, 0 fail."
    },
    {
      "command": "bun test test/unit/persona-definition.test.ts",
      "result": "Final source: exit 0; 20 pass, 0 fail; 8 mutation watcher cases (40%)."
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "Final source: exit 0."
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_FILE_S=180 ZGW_MUTATION_TOTAL_S=210 bun run heavy mutation -- bun run test:mutation persona-definition",
      "result": "Final source: exit 0; seed 155671546; 16 killed, 0 survived; 93 candidates; no exclusions."
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-1.txt",
    ".omo/evidence/persona-sessions/task-1-mutation.json"
  ],
  "cleanup": [
    "No gateway, bridge, OMO model, browser or production service was started.",
    "Mutation fixture finally blocks reaped child processes and removed temporary trees; the bounded runner exited 0.",
    "Post-run shell check printed MUTATION_LOCK_RELEASED."
  ],
  "risks": [
    "LSP diagnostics unavailable because the installed TypeScript 7.0.2 package does not provide tsserver.js; the required CLI typecheck passed.",
    "Only schema 1 exists today. The read-time migration hook copies the current schema without changing the original source; unsupported versions fail.",
    "No full suite, gateway contract test or UI capture was required for this pure-function task."
  ]
}
```

Implemented the registry, pure parse/serialize/validate API, package/defaults/persona merge, leaf origin map and canonical SHA-256. The API preserves unknown values and untouched YAML source. Unchanged top-level YAML entries also retain their text when another field changes. Registered objects merge by key; lists replace. Unknown dotted keys remain literal data and cannot overwrite registered nested settings.

Dependency decision: `package.json` has no YAML dependency. The project requires Bun >=1.4.0, so this implementation uses `YAML` from `bun`. No dependency was added. The locked development dependencies were installed locally to run the required typecheck.

Defaults without a specified model, thinking value or icon do not select one. Package defaults disable web tools and notifications, enable both rule sources, use an empty skills list and set memory to 8192 bytes. Common instructions precede persona instructions in the merged body. `defaultsBody` is also available separately.

Mutation seed: **155671546**. Killed: **16**. Survived: **0**. Exact mutations are in `task-1-mutation.json`. The earlier successful mutation run was replaced after the literal-key merge correction; see `task-1.txt`.

Out-of-scope bugs found: none.

Commit: this report is part of the single `feat(persona): definition model and field registry` commit on `feat/persona-sessions-59305b88-t1`. Resolve its exact SHA with `git log -1 --format=%H -- .omo/evidence/persona-sessions/task-1-report.md`; the final response also records that SHA. A report cannot embed its own containing commit hash.
