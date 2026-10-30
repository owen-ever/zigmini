# Task 14 - Android persona regression tests

```json
{
  "task": 14,
  "changed_files": [
    "android/core/src/test/kotlin/dev/zigmini/core/PersonaConversationTest.kt",
    "android/app/src/test/kotlin/dev/zigmini/app/PersonaConversationAppTest.kt",
    "android/app/src/test/kotlin/dev/zigmini/app/PersonaConversationGuardTest.kt",
    "android/app/src/test/kotlin/dev/zigmini/app/PersonaConversationMutationTest.kt",
    "test/unit/persona-android.guards.ts",
    "test/mutation/persona-android.test.ts",
    ".omo/evidence/persona-sessions/task-14.txt",
    ".omo/evidence/persona-sessions/task-14-report.md",
    ".omo/evidence/persona-sessions/task-14-android.txt",
    ".omo/evidence/persona-sessions/task-14-mutation.txt",
    ".omo/evidence/persona-sessions/task-14-bytecode.txt",
    ".omo/evidence/persona-sessions/task-14-failed-all-seed3036942922788512.txt",
    ".omo/evidence/persona-sessions/task-14-mutation-seed1860645368.json",
    ".omo/evidence/persona-sessions/task-14-files.txt"
  ],
  "tests": [
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test",
      "result": "exit 0; BUILD SUCCESSFUL; core tests, app unit tests and debug APK assembly"
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "exit 0; no compiler output"
    },
    {
      "command": "ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/persona-sessions env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-android",
      "result": "exit 0; one mutation entry passed; 12 killed, 0 survived"
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-14.txt"
  ],
  "cleanup": [
    "Completed foreground commands; no pending command or monitor",
    "Mutation supervisor and adapter removed their own temp roots",
    "Owned ASM scratch source and temporary logs removed after evidence preservation",
    "Shared mutation lock absent; no Android build container remained",
    "No gateway, bridge, OMO child or browser started",
    "Inherited untracked mutation logs and node_modules symlink preserved and excluded from the commit"
  ],
  "risks": [
    "Kotlin LSP unavailable and TypeScript LSP initialization failed; actual Gradle and TypeScript compiler checks passed",
    "QA is automated core and Robolectric AppModel regression testing, not a manual device UI run",
    "Native Kotlin watcher cases are invoked through the requested TypeScript guard adapter and mutation entry",
    "The pre-edit baseline was not isolated before resuming inherited edits; the final full acceptance command passed",
    "D5 app-scope wording is owned by todo 15 and remains unchanged here"
  ]
}
```

## Commit

Branch: `feat/persona-sessions-59305b88-t14`.
Subject: `test(android): persona conversation snapshot`.
The commit SHA is the enclosing commit, resolved without a self-referential hash:
`git log -1 --format=%H -- .omo/evidence/persona-sessions/task-14-report.md`.
The executor's final reply supplies the literal SHA after the commit exists.

## Evidence and scope

CONFIRMED: `task-14-android.txt` ends with `BUILD SUCCESSFUL`.
CONFIRMED: `task-14-mutation.txt` records seed **1860645368**, **12 killed / 0 survived**.
CONFIRMED: `task-14-mutation-seed1860645368.json` contains each selected mutation and its failure.
Twelve equivalent copy-default placeholder mutants are excluded with bytecode evidence in `task-14-bytecode.txt`.
The guard ratio is **4/9 Android cases (44.4%)**.

The app continues to display only main messages when a snapshot also lists a persona conversation.
Persona user, delta, final and notice frames do not enter main chat.
Malformed personaId values do not throw.
No production Android code changed. No push, merge, app installation or deployment occurred.

Out-of-scope product bugs found: **none**.
