# Task 10 report

```json
{
  "task": "10 web persona screens",
  "changed_files": [
    "web/personas.js",
    "web/personas.d.ts",
    "web/app.js",
    "web/index.html",
    "web/style.css",
    "src/hub.ts",
    "test/unit/persona-web.test.ts",
    "test/unit/persona-web.guards.ts",
    "test/mutation/persona-web.test.ts",
    "test/fixtures/persona-web-qa.ts",
    ".omo/evidence/persona-sessions/task-10/ (report.json, qa-run.txt, mutation-run.txt, mutation JSON, sweep/, attempt-1..3/)",
    ".omo/evidence/persona-sessions/task-10-report.md"
  ],
  "tests": [
    {
      "command": "bun test test/unit/persona-web.test.ts",
      "result": "30 pass, 0 fail (13 plain cases + 17 mutation-watcher cases from persona-web.guards.ts = 57% watchers)"
    },
    {
      "command": "bunx tsc --noEmit",
      "result": "exit 0"
    },
    {
      "command": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/persona-web-qa.ts .omo/evidence/persona-sessions/task-10",
      "result": "exit 0; 4 steps, 37 checks pass, 17 screenshots (Aside CLI repl, desktop 1280x900 and phone 390x844, isolated gateway + fake model); report.json pass=true"
    },
    {
      "command": "ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/persona-sessions/task-10 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-web",
      "result": "seed 247968435, killed 24/24, survived 0, 221 candidates (web/personas.js + src/hub.ts allowedPersonaCommands)"
    },
    {
      "command": "ZGW_MUTATION_COUNT=230 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/persona-sessions/task-10/sweep env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation persona-web",
      "result": "full sweep seed 482503176, killed 221/221 (the earlier sweep seed 1355768511 found 13 survivors; every one became a guard input, two redundant lines of personas.js were removed instead of being listed as equivalent)"
    },
    {
      "command": "bun test test/unit/private-strings.test.ts test/unit/secret-scan.test.ts test/unit/security-check.test.ts test/unit/private-git-scope.test.ts",
      "result": "71 pass, 2 fail; both failures are outside this todo's files (see out-of-scope findings)"
    }
  ],
  "manual_qa": [
    ".omo/evidence/persona-sessions/task-10/report.json",
    ".omo/evidence/persona-sessions/task-10/qa-run.txt",
    ".omo/evidence/persona-sessions/task-10/01-desktop-sidebar-empty.png .. 17-mobile-persona-conversation.png (on disk in the worktree; .omo/**/*.png is ignored by .gitignore by repo policy)",
    ".omo/evidence/persona-sessions/task-10/2026-10-30T154502.929Z-persona-web-seed247968435.json",
    ".omo/evidence/persona-sessions/task-10/mutation-run.txt",
    ".omo/evidence/persona-sessions/task-10/sweep/",
    ".omo/evidence/persona-sessions/task-10/attempt-1/, attempt-2/, attempt-3/ (failed earlier runs: QA reports and mutation JSONs with their survivors)"
  ],
  "cleanup": [
    "each QA run's isolated gateway, bridge, OMO child and temp home were stopped by test/fixtures/inbox-server.ts (PERSONA_QA_STOPPED printed on every run)",
    "every Aside tab the QA or the probes opened was closed by the step's finally block (tabs=0 after each probe)",
    "mutation temp dirs removed by test/fixtures/mutation.ts after each mutant",
    "no process of this task remains; leftover-process inventory after the previous attempt's cancellation: none referencing the worktree",
    "no heavy-slot runs of this task were left running"
  ],
  "risks": [
    "새 세션 from the stale badge is refused on this tree: the persona-role extension does not register zgw.continuity_readiness until plan todo 7 merges (continuity-control.ts returns early for role persona). The QA step records the refusal (rotated=false, refused=true) and continues to the badge-clear check only once a rotation succeeds; F3 covers the full flow after all merges",
    "the persona screens re-render only the changed editor row on a field change; a full-form re-render on change lost the field the user moved to (observed with Aside's fill)",
    "PNG evidence is not committed (repo policy .omo/**/*.png); report.json holds every check with its detail"
  ]
}
```

## What was built (plan todo 10, design D5)

- `web/personas.js` (+ `web/personas.d.ts`): pure state/render helpers. Field registry mirrored from `src/persona/fields.ts` (unit test keeps them equal row for row), a YAML-subset reader/emitter for persona.md frontmatter, `splitSource`/`editorState`/`editorRows` with origin labels (패키지 기본값 / 공통 / 페르소나 / 값 없음), raw YAML for unknown keys, instruction body, `composeSource` that keeps untouched entries byte for byte, `validateEditor`, request builders (create/save/clone/delete/restore/files/source upload), `deleteEnabled` (exact name retype), `applyPersonaUpdate`/`applyPersonaApplied` event reducers, `sidebarItems`/`headerView`, `trashRows`, `fileRows`, `errorLine`.
- `web/app.js`: sidebar group above 대화 (icon, name, running dot, 정의 바뀜 dot, pending dot), "+ 페르소나", the 페르소나 dialog (목록, editor, 공통 기본값, 보관함 with 되살리기, knowledge file list + source/ upload, 복제, delete box with name retype enabling the button), chat header persona name + stale badge (sends `conversation.rotate`) + 편집, `persona.updated`/`persona.applied` handling, per-conversation slash command list reset on switch.
- `web/index.html`, `web/style.css`: markup and styles on the existing tokens; phone layout (single-column rows, 44px targets, header wraps the persona block above the action buttons).
- `src/hub.ts`: `allowedPersonaCommands` filters `/api/commands?conv=` for persona conversations to the definition's `skills` allowlist (non-skill sources stay).

## Verification notes

- Browser order: Aside CLI `aside repl` (first in the order). Facts found by probe: one-shot repl sessions are independent and capped at 120 s (so each QA step holds at most one engine session); `locator.allTextContents()` is not implemented (fixture uses `page.evaluate` strings for reading and waiting); `setViewportSize` works for 1280x900 and 390x844.
- QA flow (report.json): create 면접관 → fake-model reply → reopen, edit (notify) → stale badge → 새 세션 (refused on this tree, see risks) → delete with wrong name (button disabled, 08-desktop-delete-wrong-name.png) then right name (enabled, 09) → list empty, sidebar empty, chat back to main → 보관함 lists it → 되살리기 → conversation back with its history; phone: list, editor without horizontal overflow, delete disabled on wrong name, header name visible and persona block above the action buttons.
- Visual review of the captures found and fixed three CSS defects before the final run: the delete box ignored `hidden` (`.inbox-dismiss` display rule), the delete input took the column flex-basis (huge box), and the header squeezed the persona name to zero width / overlapped the action buttons at 390px. Pixel guards for these are in the fixture.
- Mutation: `test/mutation/persona-web.test.ts` (fresh random seed per run, seed printed, survivors fail). Official run seed 247968435 killed 24/24. Earlier runs on the way: 718633565 (22/24), 1326659009 (21/24), 903536176 (21/24), full sweep 1355768511 (208/221); each survivor got a guard input; final full sweep 482503176 killed 221/221.

## Out-of-scope findings (not changed here)

1. Plan todo 7 dependency: `host/omo-bridge/continuity-control.ts` returns early for `zgw_role === "persona"`, so `rotateSession` gets `extension_request: Unknown extension RPC request: zgw.continuity_readiness` for a persona conversation and 새 세션 is refused. Expected until todo 7 merges; F3 should verify the full stale → 새 세션 → cleared flow afterwards.
2. `test/unit/private-strings.test.ts` "every file git tracks" fails with 2 `authorization` findings at `test/contract/persona-list-tool.contract.test.ts:42` and `test/unit/persona-list-tool.test.ts:59` (todo 8 files, on this branch's base). Needs the todo 8 owner or the integration step before the dev merge.
3. `private-git-scope.test.ts` "every commit, tag and file reachable from the refs" reports 20 findings (email 6, authorization 2, private-term 4, private-list 4, credential-assignment 4) across all refs of the shared repository; which refs carry them was not investigated here.
4. The knowledge file list shows the session lock file `.lock` (64B) under knowledge/; cosmetic, could be hidden in a later pass.

## Process note

The continuation dispatch for this todo collided with the previous attempt's session, which was still editing the same worktree; work was stopped and reported, the orchestrator cancelled that session (task st_01a18d36), and this session finished on a quiet tree. The earlier session's partial evidence is kept under `task-10/attempt-1` (this session's first QA run) and `task-10/attempt-2` (that session's run), logs rewritten with `~`.
