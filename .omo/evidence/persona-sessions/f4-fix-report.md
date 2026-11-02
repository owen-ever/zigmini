# F4 fix - IS-9 registry-driven editor widgets and D5 app scope

Worktree `~/Developer/zigmini-gateway-wt/persona-sessions-59305b88-f4`, branch `feat/persona-sessions-59305b88-f4`, base `65fc8d7c`. Paths below are relative to the worktree; `task-*` and `f4-fix*` evidence paths are relative to `.omo/evidence/persona-sessions/`.

## What changed

### 1. IS-9 / todo 10 - the editor draws its widgets from the registry the API sends (F4 B2, F1 B2)

- `src/persona/fields.ts`: `registryMetadata(rows = PERSONA_FIELDS)` returns the registry rows in the wire shape (`name, type, default, required, merge, applies, widget, forbidden`). Forbidden rows are sent marked. The function is the injection seam the tests use.
- `src/persona/api.ts`: every detail answer (`GET/PUT /api/personas/:id`, `POST /api/personas`, clone, restore) carries `registry`; `GET` and `PUT /api/personas/defaults` carry `registry` too (`app.js` rebuilds the defaults editor from the PUT answer). List rows stay metadata-only.
- `web/personas.js`: the second hand-written `PERSONA_FIELDS` registry is gone. `FIELD_PRESENTATION` keeps only labels, help text, the thinking options and the `memory.maxBytes` range, keyed by field name. `editorFields(registry)` joins the gateway's rows with that presentation; a row without an entry is labelled by its name. `editorState` reads `detail.registry`; `editorRows`, `composeSource`, `topLevelKeys`, `packageDefaults` and the forbidden-field check in `validateEditor` work from the state's registry. Origin labels and the raw YAML for unknown keys are unchanged.
- `web/app.js`: the "+ 페르소나" screen fetches `GET /api/personas/defaults` for the registry; `renderEditorRow` passes the row to `widgetValue` (no `fieldByName`).
- `web/personas.d.ts`: `PersonaFieldMeta` (wire row), `FieldPresentation`, `PersonaDefaults`, `WidgetSpec`; `EditorState.registry`; `PersonaDetail.registry`.
- Tests: `test/unit/persona-web.test.ts` replaces the copy-equality test with "a new registry row renders as a widget without a web change" (injects `greeting`, `limits`, `limits.turns` and a forbidden `limits.raw` through `registryMetadata([...PERSONA_FIELDS, ...added])`, then checks rows, widget coercion, saved source, gateway parse, forbidden refusal, and that the same key stays raw YAML with the production registry). `test/unit/persona-api.guards.ts` adds `detail-and-defaults-carry-the-field-registry-the-editor-draws-from`. `test/unit/persona-web.guards.ts` adds the mutation watcher `editor-rows-follow-the-registry-the-gateway-sent-so-a-new-registry-row-renders-without-a-web-change` and the regions `editorFields` and `topLevelKeys`.

### 2. Todo 14 doc part - design D5 (`docs/persona-sessions-design.md:252`)

Replaced the "app shows persona conversations like normal ones" sentence with: web first; the app stays on the main conversation and ignores persona conversations (checked in stage 3); app persona support is later work.

## Verification

| Check | Command (from the worktree) | Result | Evidence |
| --- | --- | --- | --- |
| Unit | `bun test test/unit/persona-web.test.ts test/unit/persona-api.test.ts test/unit/persona-definition.test.ts` | 61 pass, 0 fail, exit 0 | this report (run 2026-10-30T18:45Z) |
| Types | `bunx tsc --noEmit` | exit 0 | this report |
| Mutation | `cleanrun.sh mutation <worktree> bun run test:mutation persona-web` | seed 1758895144, 24/24 killed, 0 survivors, 225 candidates, control 48 ms | `f4-fix-mutation.json`, `f4-fix-mutation.txt` |
| Browser QA | `cleanrun.sh test <worktree> bun test/fixtures/persona-web-qa.ts .omo/evidence/persona-sessions/f4-fix` (Aside CLI repl, browser order 1; isolated gateway with the fake model) | 4/4 steps pass at 1280 px and 390 px; rotation succeeded and the stale badge cleared | `f4-fix/report.json`, `f4-fix/qa-run.txt`, `f4-fix/*.png` (ignored by git; 17 captures) |
| Contract | `cleanrun.sh test <worktree> bun test test/contract/persona-api.contract.test.ts` | **3 pass, 4 fail - pre-existing, not caused by this change (see blocker)** | `f4-fix-contract.txt`, `f4-fix-contract-baseline.txt`, `f4-fix-contract-diag.txt` |

Screenshots `f4-fix/02-desktop-editor-new.png` and `f4-fix/15-mobile-editor.png` were opened and inspected: registry rows in registry order with their Korean labels, origin tags and clear buttons; forbidden rows absent; one-column layout at 390 px without overflow. No CSS changed.

New test cases: 1 unit test (persona-web), 1 API guard, 1 web mutation watcher guard = 3; 1 of 3 is a mutation watcher (33%, above the 20% rule).

## Blocker - persona-api contract suite fails on this tree before the fix (CONFIRMED)

- Symptom: 4 of 7 tests fail with `GET /api/commands?conv=<persona conv>` answering 503 (`f4-fix-contract.txt`). The untouched HEAD `65fc8d7c` (git archive into a temp dir, same clean heavy slot) fails identically: 3 pass, 4 fail (`f4-fix-contract-baseline.txt`).
- Cause: the 503 body is `undefined is not an object (evaluating 'warning of warnings')` (`f4-fix-contract-diag.txt`). `src/hub.ts:2922-2924` (commit `94e9e668`, todo 9) asks the native session `extension_request zgw.persona_warnings` and iterates `warnings`. The real extension always answers `{ warnings }` (`host/omo-bridge/persona-control.ts:127`) and the session fixture was updated for it (`test/fixtures/persona-session.ts:49`), but the persona-api contract fixture `test/contract/persona-api.harness.ts` answers every unlisted request with `data: {}`, so `warnings` is `undefined` and `hub.commands` throws.
- Not changed here: the harness belongs to the todo 4/9 lane. The one-line fix for that lane is a `case "extension_request": data = frame.name === "zgw.persona_warnings" ? { warnings: [] } : {}; break;` branch in `startPersonaRpc`, after which the four tests should run the scenarios they were written for. No gateway code change is needed for it.

## Commit

One commit on `feat/persona-sessions-59305b88-f4`: `fix(persona): editor fields from API registry metadata; design D5 app scope`. Staged by explicit path: the nine source/test/doc files above plus this report, `f4-fix-mutation.json`, `f4-fix-mutation.txt`, `f4-fix-contract*.txt`, `f4-fix/report.json` and `f4-fix/qa-run.txt`. `CHANGELOG.md` is untouched (orchestrator-owned). Not pushed, not merged.

## Cleanup

The isolated QA gateway and the mutation runner stopped themselves (`PERSONA_QA_STOPPED`, heavy lock released). The temp baseline copy of HEAD and its scratch diagnostic test were removed after the run; no other temp folders or processes remain from this task.
