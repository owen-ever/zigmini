# persona-sessions - Work Plan

## TL;DR (For humans)

**Who this is for and what changes for them:** 운영자가 웹에서 목적이 하나인 대화 상대(예: 면접관)를 직접 만들고, main 지그와 섞이지 않는 대화와 전용 지식 폴더를 가집니다. main 지그는 지금처럼 비서·작업 관리만 합니다.

**What you'll get:** 페르소나 정의·공통 기본값·복제·삭제(이름 재입력, 30일 보관)·되살리기, 페르소나 대화와 엔진 세션, 장기 메모 자동 주입, 날짜별 기록, 자기 대화 기록 검색, 웹 리서치, 웹 관리 화면, main의 읽기 전용 페르소나 목록 도구. 압축·컨텍스트 초과·세션 교체·재시작 상황의 상세 검증을 포함합니다.

**Why this approach:** 기존 대화 구조와 세션 교체·압축 경로를 그대로 재사용하고, 역할 차이는 브리지 확장 한 곳에 모읍니다. 파일 쓰기는 경로 검사가 있는 도구로만 허용하고 셸·코드 실행 도구는 뺍니다.

**What it will NOT do:** 앱 전용 화면, 페르소나 간 교류, main의 페르소나 호출, 고정 페르소나 미리 만들기, 엔진 수정, 로그인 필요한 페이지 리서치를 하지 않습니다.

**Effort:** XL
**Risk:** High - 새 세션 역할이 재시작 점검·압축 복구·세션 교체 경로를 모두 지나갑니다.
**Decisions to sanity-check:** 페르소나 세션에서 `bash`와 codemode `eval`을 모두 뺌; 역할 처리는 새 확장 파일 `persona-control.ts`에 둠; 재시작 점검은 페르소나 세션을 main과 같은 연속성 확인으로 허용함.

Your next move: 실행은 별도 작업에서 `/ulw-execute`(mass-ulw 사용)로 시작합니다. Full execution detail follows below.

---

> TL;DR (machine): XL, high risk; persona definition store + DB columns + REST + persona session role + bridge extension isolation + maintenance/continuity admission + compaction/context-overflow contract suite + web UI + history search + GC + docs.

## Scope

Source of truth: `docs/persona-sessions-design.md` on branch `docs/persona-sessions` (commit `aa98a67d`, base `dev` `8c1eeab1`). Section numbers below (e.g. "D2.2") refer to that document. Every decision in D9.1 is binding.

### Affected user and ideal state
**Affected user:** (a) The operator (Korean, single user, one Mac) who today talks only to main 지그 and wants role-specific long-lived conversations with their own knowledge; after: creates personas in the web UI and talks to each in its own conversation. (b) main 지그 (agent) which gets a read-only list tool and must keep its behavior unchanged. (c) Gateway maintenance/update code, which must keep accepting restarts with persona sessions open. (d) Future developers adding definition fields.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | The user creates, edits, clones, deletes (name retype) and restores personas from the web; each persona has exactly one conversation | D2, D3, D3.1, D5 |
| IS-2 | A persona session runs with its own instructions, model, thinking, skills allowlist, rules toggles, and MEMORY.md snapshot; definition edits apply from the next session only | D2.5, D3, D4.3 |
| IS-3 | A persona can only read/write inside its `knowledge/`, never write `source/`, has no shell or code-execution tool, and cannot exceed the MEMORY.md cap | D4.2, D4.3 |
| IS-4 | Compaction, manual `/compact`, context overflow, compaction failure, forced rotation and restart recovery behave for persona conversations exactly as they do for main, and the fresh session after any rotation carries the latest definition and MEMORY.md | User approval comment 2026-10-30; D3 |
| IS-5 | Gateway restart/update readiness accepts open persona sessions; main and work behavior and their contract tests are unchanged | D0.1, src/maintenance.ts:181-192 |
| IS-6 | main can list personas (name, description, link) read-only; deleted personas never appear; knowledge is never returned | D0.1, D9.1-6 |
| IS-7 | The persona can search only its own conversation history | D4.6 |
| IS-8 | `.trash` entries older than 30 days are removed by gateway GC; hidden conversation rows stay in the DB | D3.1 |
| IS-9 | Adding a definition field = one registry row + apply code + one test; unknown fields survive load/save | D2.3 |
| IS-10 | Web research tools (`web_search`, `webfetch`) open only when `tools.web: true`; results go into `knowledge/notes/` with source URLs | D6 |
| IS-11 | The Android app keeps working unchanged with persona conversations present on the server: it parses snapshots containing `personaId`/hidden rows, stays on the main conversation, and never shows persona events in the main chat. Opening persona conversations in the app is NOT in scope (confirmed requirement "웹 우선, 앱은 추후"; app shows only `main` today: `AppModel.kt:779`, `Chat.kt` filters other conversations) | User requirement; D5 corrected |

| Row | Statement | Reason |
| --- | --- | --- |
| GAP-1 | No persona definition model, registry, defaults merge, history | IS-1, IS-9 |
| GAP-2 | `conversations` has no `persona_id`/`hidden` columns (src/store.ts:477-484, ALTER pattern :566-568) | IS-1, IS-8, IS-11 |
| GAP-3 | No persona REST API or hub operations | IS-1 |
| GAP-4 | `Hub.openSession` always sends `zgw_role: "main"` (src/hub.ts:2738-2754) | IS-2 |
| GAP-5 | Bridge extensions ignore unknown roles (task-control.ts:146-148); no tool allowlist/path guard | IS-2, IS-3, IS-10 |
| GAP-6 | maintenance readiness rejects non-main interactive sessions as `native_owner_unverified` (src/maintenance.ts:185-192); continuity-control is main-only (continuity-control.ts:122-127) | IS-5 |
| GAP-7 | No verification that compaction/overflow/rotation/recovery paths (src/hub.ts:157-159, 218, 1262, 1400-1500, 1715-1776, 1921-1966, 2148-2160, 2460) hold for a non-main role | IS-4 |
| GAP-8 | main has no persona list tool | IS-6 |
| GAP-9 | No history search tool | IS-7 |
| GAP-10 | GC has no persona-trash kind (src/gc.ts:20) | IS-8 |
| GAP-11 | Web has no persona screens (web/index.html:21, web/app.js:2148-2153) | IS-1 |
| GAP-12 | No test proves the app tolerates persona/hidden conversations and filters persona events out of main | IS-11 |

### Must have
- Everything in D2-D6 and D9.1 items 1-8.
- Persona tool allowlist excludes `bash`, codemode `eval`, task/work tools, `zgw_work_*`, `zgw_precomment`; it includes `read`, `write`, `edit` (path-guarded), `ask_user_question`, `zgw_persona_history_search`, and `web_search`/`webfetch` only when `tools.web`. Skills limited to `skills` allowlist.
- Defense in depth: `pi.setActiveTools(allowlist)` (engine types.d.ts:2206) AND a `tool_call` handler (types.d.ts:2066) that blocks any non-allowlisted tool and any out-of-root path.
- All compaction/context scenarios in todo 9.

### Must NOT have (guardrails, anti-slop, scope boundaries)
- No change to main's instructions, tools, or session policy text in task-control.ts besides adding `zgw_persona_list` to main.
- No engine (OMO) patch, no change to `src/engine/compat.json`, no `~/.omo/agent/settings.json` change.
- No Android persona UI and no Android conversation list/switching (later work, user requirement "앱은 추후"), no persona-to-persona or main-to-persona calls, no pre-built personas, no export/import, no per-persona API keys, no `tools.bash` option, no login-required browsing.
- No opening the production DB (`~/.zigmini/data/gateway.sqlite`) from any process; tests use isolated homes only.
- No home absolute paths in committed files; write `~`.
- No dev merge, push to main, version bump, npm publish, or production update inside execution todos; one dev integration at the end with user permission.

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: tests-after per todo inside the same todo (implementation + test = one todo); framework `bun test` (unit `test/unit/*.test.ts` + `*.guards.ts`, contract `test/contract/*.contract.test.ts` with `test/contract/harness.ts`, mutation `test/mutation/*.test.ts` via `scripts/mutation-run.ts`), Android `./android/build.sh test`.
- Mutation rule: at least 20% of new test cases are mutation watchers (`*.guards.ts` cases referenced from a `test/mutation/persona-*.test.ts` entry). Each run uses a fresh random seed printed in the result; surviving mutants fail; equivalent mutants listed with reason. Run `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation` locally before the dev integration; store results under `.omo/evidence/persona-sessions/`. Not in CI.
- Security check: `bun run test:all` includes the repo-wide security check over all tracked files (src/security-check.ts, docs/security-check.md); zero findings required, including evidence files.
- Heavy commands only through `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|android|mutation> -- <command>`, bounded, background with completion monitoring.
- Browser QA order: Aside CLI (`aside exec`/`aside repl`) → BrowserSkill → owned headless Chrome with fresh temp profile; only own tabs; desktop and mobile widths; never Bun.WebView/WebKit.
- Evidence: `.omo/evidence/persona-sessions/task-<N>.<ext>`.
- Cleanup: every isolated gateway, bridge, OMO child and temp folder started by a test is removed on success and failure.

## Execution strategy
Execute with the **mass-ulw** skill: one phase per wave below; independent todos in a wave run in parallel, each in its own worktree branched from `feat/persona-sessions` (itself from latest `dev`); todos touching the same file never run in the same wave unless listed as sequential. Each todo commits on its own branch and merges into `feat/persona-sessions` after its tests pass. One dev integration at the end only.

### Parallel execution waves
- Wave 1: 1, 3
- Wave 2: 2, 6
- Wave 3: 4, 13
- Wave 4: 5, 8
- Wave 5: 7, 10, 12, 14
- Wave 6: 9
- Wave 7: 15, then 16 (sequential)

File ownership (no two todos in one wave edit the same file): `src/hub.ts` = 3 (W1), 4 (W3), 5 (W4), 10 (W5, only /api/commands filter at :1980-1988), 9 (W6, fixes only). `src/main.ts` = 6 (W2, /internal/persona), 4 (W3, /api/personas), 8 (W4, /internal/persona-list), 12 (W5, /internal/persona-history). `host/omo-bridge/task-control.ts` = 8 only. `host/omo-bridge/persona-control.ts` = 6 (W2), 12 (W5). `src/store.ts` = 3 (W1), 12 (W5). `CHANGELOG.md`: todo branches do NOT edit it; the mass-ulw orchestrator, as the single integration owner, appends each todo's one-line Unreleased entry in the merge commit into `feat/persona-sessions`, merging todo branches one at a time.

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | - | 2, 4, 5, 6 | 3 |
| 2 | 1 | 4, 13 | 6 |
| 3 | - | 4, 5, 14 | 1 |
| 4 | 1, 2, 3 | 5, 8, 10 | 13 |
| 5 | 1, 3, 4, 6 | 7, 9, 10, 12 | 8 |
| 6 | 1 | 5, 7, 9, 12 | 2 |
| 7 | 5, 6 | 9 | 10, 12, 14 |
| 8 | 4 | 12, 16 | 5 |
| 9 | 5, 6, 7, 12 | 16 | - |
| 10 | 4, 5 | 16 | 7, 12, 14 |
| 12 | 5, 6, 8 | 9, 16 | 7, 10, 14 |
| 13 | 2 | 16 | 4 |
| 14 | 3 | 16 | 7, 10, 12 |
| 15 | 1-14 | 16 | - |
| 16 | 1-15 | F1-F4 | - |

(Todo 11 is intentionally absent: the `source/` upload belongs to todo 4. Numbering is kept stable.)

## Todos
> Implementation + Test = ONE todo. Never separate.
- [ ] 1. Persona definition model and field registry
  What to do: Create `src/persona/fields.ts` (registry rows: name, type, default, required, merge = replace|keys, applies = gateway|extension, widget, forbidden flag) with fields `schema, name, description, icon, model, thinking, skills, tools{web}, notify, rules{gateway,install}, memory{maxBytes}`; `tools.bash` and `tools.eval` registered as forbidden. Create `src/persona/definition.ts`: parse `---` YAML frontmatter + body (use the repo's existing YAML dependency; check package.json first), validate (name required; description required, ≤120 chars; file ≤32KB as `src/agent-rules.ts:11`; memory.maxBytes ≤32768, default 8192), preserve unknown keys verbatim on save, reject forbidden keys, `name`/`description` forbidden in defaults, merge order package defaults → `defaults.md` → `persona.md` (objects by key, lists replaced), per-field origin map for the UI, `schema` migration hook (read-time only), SHA-256 of the merged definition.
  Must NOT do: no file IO beyond pure parse/serialize functions; no DB.
  Closes: GAP-1 | Parallelization: Wave 1 | Blocked by: - | Blocks: 2, 4, 5, 6
  References: design D2.1-D2.3; `src/agent-rules.ts:11` (32KB cap); existing guards style `test/unit/agent-rules.test.ts`.
  Acceptance: `bun test test/unit/persona-definition.test.ts` passes: parse, unknown key round-trip, forbidden key rejection (bash, eval), 32KB boundary (32768 ok, 32769 rejected), description 120/121, merge order and origin map, list replace vs object merge, SHA stable across key order.
  QA: happy = round-trip a definition with an unknown key; failure = `tools: { bash: true }` rejected with field name in error. Evidence `.omo/evidence/persona-sessions/task-1.txt`.
  Mutation watchers: `test/unit/persona-definition.guards.ts` + `test/mutation/persona-definition.test.ts` targeting `src/persona/definition.ts`, `src/persona/fields.ts`.
  Commit: Y | feat(persona): definition model and field registry
  Recommended task executor category: deep-low

- [ ] 2. Persona file store: history, clone, trash, restore
  What to do: `src/persona/files.ts` with root `<home>/personas` resolved via `src/runtime/paths.ts` (add `personas` path there). Operations: create (new short id, folder `knowledge/{source,notes/daily}`, empty `MEMORY.md`), save (copy previous to `history/<UTC>.md`, keep newest 20; `defaults.md` history in `.history/`), clone (D2.6: copy definition with new id and name "<name> 사본", `knowledge/source/`, `knowledge/MEMORY.md`; not notes, history, sessions), trash (move to `.trash/<id>-<UTC>/`), restore (move back; refuse if id exists), list (skip `.trash`, `.history`), read with realpath check under root.
  Must NOT do: no DB writes; no deletion except history pruning.
  Closes: GAP-1 | Parallelization: Wave 2 | Blocked by: 1 | Blocks: 4, 13
  References: D2.4, D2.6, D3.1, D4.1; `src/runtime/paths.ts`.
  Acceptance: `bun test test/unit/persona-files.test.ts` in a temp home: history keeps exactly 20, clone copy set exact, trash/restore round-trip, symlink escape rejected.
  QA: happy = clone then list shows two; failure = restore over an existing id refused. Evidence task-2.txt.
  Mutation watchers: `persona-files.guards.ts`, `test/mutation/persona-files.test.ts`.
  Commit: Y | feat(persona): file store with history, clone and trash
  Recommended task executor category: deep-low

- [ ] 3. Conversation columns persona_id and hidden
  What to do: In `src/store.ts` add columns `persona_id TEXT` and `hidden INTEGER NOT NULL DEFAULT 0` with the ALTER-if-missing pattern at :566-568; extend `ConversationInfo`, `createConversation(id,title,personaId?)`, add `setConversationHidden`, make the listing used by the snapshot exclude hidden rows (hub.ts:862) while `getConversation` still returns them. Extend `src/protocol.ts` conversation shape with `personaId` (nullable).
  Must NOT do: no data deletion; no change to existing column semantics.
  Closes: GAP-2 | Parallelization: Wave 1 | Blocked by: - | Blocks: 4, 5, 14
  References: src/store.ts:477-484, :566-568, :1132; src/hub.ts:804-806, :862.
  Acceptance: `bun test test/unit/store*.test.ts test/unit/hub.test.ts` pass; new test opens an old-schema temp DB and migrates; hidden conversation absent from snapshot list.
  QA: happy = migration on a temp DB copy; failure = hidden conv not listed but recoverable by id. Evidence task-3.txt.
  Mutation watchers: `persona-store-columns.guards.ts`.
  Commit: Y | feat(store): persona_id and hidden conversation columns
  Recommended task executor category: deep-low

- [ ] 4. Persona REST API, hub operations, source upload
  What to do: `src/persona/api.ts` handling trusted-device routes under `/api/personas`: `GET` list (id, name, description, icon, convId, definitionSha, stale flag), `GET /:id`, `POST` create (creates definition + one conversation with personaId), `PUT /:id` save, `POST /:id/clone`, `POST /:id/delete` (body `{name}` must equal current name; refuse with 409 when `hasUnfinishedTurn(conv)` or an open question exists; close session; set hidden; trash folder), `GET /trash`, `POST /trash/:entry/restore`, `GET|PUT /defaults`, `GET /:id/files` (list knowledge tree), `POST /:id/source` (multipart upload into `knowledge/source/`, size cap reuse of media upload limits in `src/media.ts`, filename sanitised). Wire in `src/main.ts` beside existing trusted routes (~:589-640) and emit `conversation.created`/a new `persona.updated` event via hub.
  Must NOT do: no untrusted-device access; no knowledge content in list responses.
  Closes: GAP-3 | Parallelization: Wave 3 | Blocked by: 1, 2, 3 | Blocks: 8, 10
  References: src/main.ts:476-477, :554-640; src/hub.ts:804, :2457 (conversationScope), :2460; src/decisions.ts:624 (route style); D3.1.
  Acceptance: `bun test test/contract/persona-api.contract.test.ts` (isolated gateway via harness): full lifecycle; delete with wrong name → 400; delete during running turn → 409; restore brings back conversation in snapshot.
  QA: happy = create→clone→delete→restore; failure = upload path traversal `../x` rejected. Evidence task-4.json.
  Mutation watchers: `persona-api.guards.ts`.
  Commit: Y | feat(persona): REST API and lifecycle
  Recommended task executor category: deep-low

- [ ] 5. Persona session opening in the hub
  What to do: In `Hub.openSession` (src/hub.ts:2738-2754) branch on `conv.personaId`: `cwd` = `<personas>/<id>/knowledge`, `context: { zgw_conv, zgw_role: "persona", zgw_persona: id }`, model/thinking from merged definition (fallback to current behaviour when absent). Before opening, load + validate definition; on failure do not open, append an error event to the conversation and surface it to the web (also on `recoverConversation` :2460). Record `persona.applied` event `{sha, at}` (add to `src/transcript.ts` event kinds) at each new session. Gate reply notifications (`src/reply-notifications.ts`) to `notify: true` for persona conversations. Mark `stale` when current sha ≠ last applied sha.
  Must NOT do: no `zgw.set_model` mid-session; no change for main conversations.
  Closes: GAP-4 | Parallelization: Wave 3 | Blocked by: 1, 3, 6 | Blocks: 7, 9, 12
  References: src/hub.ts:1262, :2460, :2738-2808; src/work.ts:479-486 (model at open); src/transcript.ts:64; src/reply-notifications.ts.
  Acceptance: `bun test test/unit/hub.test.ts test/unit/persona-session.test.ts`; contract `test/contract/persona-session.contract.test.ts`: open with fake model, context fields observed by fake engine, broken definition → no open + error event, notify off by default.
  QA: happy = first message opens persona session with knowledge cwd; failure = deleted persona.md on restart → error event, no silent fallback. Evidence task-5.json.
  Mutation watchers: `persona-session.guards.ts`.
  Commit: Y | feat(hub): open persona sessions with their definition
  Recommended task executor category: deep-high

- [ ] 6. Bridge extension persona-control
  What to do: New `host/omo-bridge/persona-control.ts`, loaded by `host/omo-bridge/bridge.ts` with the other extensions. Active only when `zgw_role === "persona"` and `sessionKind === "interactive"` and `zgw_persona` set. On `session_start`: read merged definition via `GET /internal/persona/:id` (new trusted internal endpoint added in this todo in src/main.ts beside `/internal/work`, :585) and snapshot `MEMORY.md` (skip + warning event when over cap). `before_agent_start`: append body, defaults body, daily-vs-MEMORY rules (D4.4, overridable by defaults body), gateway/install rules per `rules` toggles using `src/agent-rules.ts`, and the MEMORY snapshot. `setActiveTools(allowlist)` per Must-have. `tool_call` handler: block non-allowlisted tools; for read/write/edit resolve realpath (nearest existing parent for new files) and require inside `knowledge/`; block writes under `knowledge/source/`; block MEMORY.md writes whose resulting size > maxBytes with the D4.3 message; acquire `knowledge/.lock` (session id + pid) at session_start, block writes when the lock belongs to another live session, release on shutdown. Restrict skills to allowlist. Also apply `applyRequestRules` like task-control.ts:152-153.
  Must NOT do: do not modify task-control.ts behaviour for main/work; no OS sandbox claims.
  Closes: GAP-5, IS-10 | Parallelization: Wave 2 | Blocked by: 1 | Blocks: 5, 7, 9, 12
  References: host/omo-bridge/task-control.ts:139-200; host/omo-bridge/bridge.ts:553; engine `dist/core/extensions/types.d.ts:2066` (tool_call), `:2206` (setActiveTools), `:2595` (blocked code); D4.2-D4.5, D1.7.
  Acceptance: `bun test test/unit/persona-control.test.ts` with a fake ExtensionApi: allowlist exact set (web on/off), bash/eval blocked, `../` and symlink escape blocked, source write blocked, MEMORY cap boundary, lock conflict, rules toggles.
  QA: happy = write `notes/daily/2026-10-30.md` allowed; failure = symlink `knowledge/x -> ~` then write blocked. Evidence task-6.txt.
  Mutation watchers: `persona-control.guards.ts` (path guard, cap compare, lock, allowlist).
  Commit: Y | feat(bridge): persona-control extension with tool isolation
  Recommended task executor category: deep-high

- [ ] 7. Maintenance and continuity admission for persona sessions
  What to do: In `src/maintenance.ts:185-192` accept `kind === "interactive"` sessions with `zgw_role === "persona"` under the same owner/sessionPath checks as main, and run the same `zgw.continuity_readiness` request. In `host/omo-bridge/continuity-control.ts:122-127` treat `role === "persona"` like main for readiness/wake handling. Leave main and work branches byte-identical.
  Closes: GAP-6 | Parallelization: Wave 5 | Blocked by: 5, 6 | Blocks: 9
  References: src/maintenance.ts:160-210; host/omo-bridge/continuity-control.ts:119-140; test/contract/continuity-ownership.contract.test.ts; test/contract/session-continuity.contract.test.ts.
  Acceptance: existing continuity/maintenance contract tests unchanged and passing; new case: restart readiness with one main + one persona session open → ready; unknown role → still `native_owner_unverified`.
  QA: happy = update handoff readiness passes with persona open; failure = persona with mismatched owner path rejected. Evidence task-7.json.
  Mutation watchers: `persona-maintenance.guards.ts`.
  Commit: Y | fix(maintenance): admit persona sessions in restart readiness
  Recommended task executor category: deep-high

- [ ] 8. main read-only tool zgw_persona_list
  What to do: In `host/omo-bridge/task-control.ts`, main only, register `zgw_persona_list` (no params) calling a new trusted internal endpoint returning `[{name, description, link}]` for non-hidden personas; link = web URL of the conversation. Add one sentence to nothing else in main's prompt.
  Closes: GAP-8 | Parallelization: Wave 4 | Blocked by: 4 | Blocks: 12, 16
  References: task-control.ts:174-200 (tool registration), :115 (gatewayBase fetch); D0.1.
  Acceptance: unit test on registration (main only, absent for work/persona); contract: tool output excludes trashed persona and contains no knowledge text.
  QA: happy = two personas listed; failure = trashed persona absent. Evidence task-8.json.
  Mutation watchers: `persona-list-tool.guards.ts`.
  Commit: Y | feat(bridge): main persona list tool
  Recommended task executor category: unspecified-low

- [ ] 9. Persona compaction and context-overflow verification suite
  What to do: Add `test/contract/persona-compaction.contract.test.ts` (isolated gateway + bridge + fake model from `test/fixtures/fake-model.ts`, reusing compaction fixtures `test/fixtures/compaction-*.ts`, `compaction-deadlock-model.ts`) covering, for a persona conversation: (a) engine auto compaction start/end notices (hub.ts:2148-2160) and the role instructions + MEMORY snapshot still present in the post-compaction system prompt; (b) manual `/compact` (src/compact.ts, hub.ts:1921-1966) including refusal while a turn runs; (c) context overflow `prompt is too long` (hub.ts:218) handled by same-session compaction, never gateway replay (hub.ts:1810); (d) consecutive compaction failure → `compaction_failed` retirement (hub.ts:1400-1500) and the fresh session opens with the latest definition sha and MEMORY.md, handoff text built (`buildHandoff`) and no auto-resend; (e) forced rotation `size` and `compactions` (hub.ts:1715-1776) with lowered thresholds via `options.rotation`; (f) restart during compaction → recovery reopens same thread (hub.ts:2460) with persona context; (g) `.lock` handover across rotation: old session releases, new acquires, no dual writer; (h) MEMORY.md over cap at fresh session → warning event, session opens; (i) main conversation compaction tests (`compaction-*.contract.test.ts`) still pass unchanged. Fix only defects in persona code paths found by these tests; any defect in shared compaction code is reported to the parent with exact inputs before change.
  Closes: GAP-7 | Parallelization: Wave 6 | Blocked by: 5, 6, 7, 12 | Blocks: 16
  References: listed hub.ts lines; test/contract/compaction-deadlock.contract.test.ts, compaction-policy.contract.test.ts, compaction-recovery.contract.test.ts, session-reload.contract.test.ts; test/runtime/compaction-gateway.test.ts.
  Acceptance: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/persona-compaction.contract.test.ts` passes (a)-(h); full compaction contract set passes.
  QA: happy = (d) fresh session sha equals edited definition; failure = (c) no replayed user message in events. Evidence task-9.json.
  Mutation watchers: `persona-compaction.guards.ts` on persona branch points in hub.ts and persona-control.ts.
  Commit: Y | test(persona): compaction and context overflow contract suite
  Recommended task executor category: deep-high

- [ ] 10. Web persona screens
  What to do: New `web/personas.js` + `web/personas.d.ts` (pure state/render helpers), wire in `web/app.js`, `web/index.html` (sidebar group above `conv-list` :21), `web/style.css`. Screens: sidebar group (icon, name, running dot), "+ 페르소나", editor (all registry widgets generated from `GET /api/personas/:id` field metadata with origin labels, raw YAML for unknown keys, instruction editor), defaults screen, clone, delete dialog with name retype enabling the button, 보관함 with restore, knowledge file list + source upload, conversation header with persona name, stale badge and "새 세션" (`conversation.rotate`, web/app.js:2151-2153). Slash menu hides non-allowlisted skills via `/api/commands?conv=` filtering on the server (src/hub.ts:1980-1988).
  Closes: GAP-11 | Parallelization: Wave 5 | Blocked by: 4, 5 | Blocks: 16
  References: web/app.js:361, :1303, :2019-2022, :2148-2153; web/slash.js; web/DESIGN.md.
  Acceptance: `bun test test/unit/persona-web.test.ts`; browser QA at 1280px and 390px: create example persona, chat with fake model, delete with wrong then right name, restore.
  QA: happy = full flow screenshots; failure = delete button disabled on mismatched name. Evidence task-10/*.png + report.json.
  Mutation watchers: `persona-web.guards.ts`.
  Commit: Y | feat(web): persona management screens
  Recommended task executor category: visual-engineering

- [ ] 12. Persona history search tool
  What to do: Persona-only tool `zgw_persona_history_search(query, limit≤50)` in persona-control.ts calling a trusted internal endpoint that searches `events` of that persona's `conv` only (store query with conv filter, LIKE with escaping).
  Closes: GAP-9, IS-10 | Parallelization: Wave 5 | Blocked by: 5, 6, 8 | Blocks: 9, 16
  References: src/store.ts:483 (events), D4.6.
  Research storage (IS-10, D6): persona-control appends, only when `tools.web: true`, the research rule "write research results to `knowledge/notes/companies/<company>.md` (other topics `knowledge/notes/research/<topic>.md`) and put each source URL on the line of the fact it supports".
  Acceptance: contract: two personas with distinct messages; search from A never returns B or main text; `%`/`_` escaped. Contract `test/contract/persona-research.contract.test.ts`: a local fixture HTTP server serves a job-posting page; the fake model (test/fixtures/fake-model.ts scripted tool calls) calls `webfetch` on that URL and then `write` to `notes/companies/acme.md`; assert the file exists under the persona's `knowledge/notes/companies/`, contains the fixture URL, and that the same script with `tools.web: false` gets `webfetch` blocked (tool not active) and no file. Also assert the research rule text is in the system prompt only when web is on.
  QA: happy = hit in own history; research file with source URL created; failure = other conv text absent; web off → webfetch blocked. Evidence task-12.json.
  Mutation watchers: `persona-history.guards.ts`.
  Commit: Y | feat(persona): own history search tool
  Recommended task executor category: unspecified-low

- [ ] 13. GC kind persona-trash
  What to do: Add `persona-trash` to `GC_KINDS` (src/gc.ts:20): entries in `<home>/personas/.trash` older than 30 days (name timestamp, fallback mtime); listed and cleaned through the existing pick-then-clean flow; update `web/gc.js` labels and doctor totals if they enumerate kinds.
  Closes: GAP-10 | Parallelization: Wave 3 | Blocked by: 2 | Blocks: 16
  References: src/gc.ts:1-60; web/gc.js:30; src/cli/doctor.ts:246.
  Acceptance: unit: 29d23h kept, 30d+1m candidate; checkout install lists none.
  QA: happy/failure as above. Evidence task-13.txt.
  Mutation watchers: `persona-gc.guards.ts`.
  Commit: Y | feat(gc): persona trash cleanup
  Recommended task executor category: quick

- [ ] 14. Android check for persona and hidden conversations
  What to do: Regression only, no new app feature. Add core unit tests in `android/core/src/test/kotlin/dev/zigmini/core/`: (a) snapshot JSON with conversations `main` + a persona conversation carrying `personaId` parses, and `ChatState` stays on `main`; (b) events whose `conv` is the persona conversation are not added to the main chat (`Chat.kt` filter); (c) unknown `personaId` values (null, number) do not throw. App test in `android/app/src/test/kotlin/dev/zigmini/app/` drives `AppModel` snapshot handling (`AppModel.kt:779`) with the same fixture and asserts the displayed messages are main only. Change app/core code only if a test fails, and only to keep main-only behavior. Also update design doc D5 line "앱은 페르소나 대화를 일반 대화처럼 보여 줍니다" to "앱은 1차에서 main 대화만 보여 주고 페르소나 대화는 열 수 없습니다(추후)" in todo 15.
  Closes: GAP-12 | Parallelization: Wave 5 | Blocked by: 3 | Blocks: 16
  References: android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt, Chat.kt.
  Acceptance: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test` passes.
  QA: happy = persona conv in snapshot, app still shows main messages only; failure = persona event never appears in main chat; malformed personaId tolerated. Evidence task-14.txt.
  Commit: Y | test(android): persona conversation snapshot
  Recommended task executor category: unspecified-low

- [ ] 15. Documentation and release notes
  What to do: Update `docs/manual.md` + `docs/manual.ko.md` (persona section, zigmini-diagram of main/persona/work), `docs/operator.md` + `.ko.md` (personas folder, trash, GC), `CHANGELOG.md` Unreleased, `docs/patch-notes-next.md` improvement 231 status, design doc status line.
  Closes: IS-1 docs | Parallelization: Wave 7 | Blocked by: 1-14 | Blocks: 16
  Acceptance: `bun test test/unit/manual*.test.ts` passes; security check clean.
  Commit: Y | docs(persona): manual, operator guide, changelog
  Recommended task executor category: writing

- [ ] 16. Integrated verification on feat/persona-sessions
  What to do: Merge latest `dev` into `feat/persona-sessions`; run sequentially, one heavy slot each: `bun run heavy test -- bun run test:all`, `bun run heavy android -- ./android/build.sh test`, `bun run heavy mutation -- bun run test:mutation` (fresh seed; ≥20% watcher ratio report), browser QA rerun of todo 10 flow. Record evidence; report to the parent for the user's dev-merge permission.
  Must NOT do: no dev merge without explicit permission; no version/publish.
  Closes: all | Parallelization: Wave 7 (after 15) | Blocked by: 1-15 | Blocks: F1-F4
  Acceptance: all three commands exit 0; zero surviving mutants; zero security findings.
  Commit: N
  Recommended task executor category: unspecified-high

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [ ] F1. Plan compliance audit
  Tool: one `omo-native-gate-reviewer` subagent, read-only, on `git diff dev...feat/persona-sessions`. Steps: for every todo 1-16 check each "What to do" item is present at the named file and each "Must NOT have" line is untouched (`git diff --stat dev...feat/persona-sessions -- src/engine/compat.json` empty; task-control.ts main prompt text at :169-170 unchanged except the zgw_persona_list registration). Pass: every item mapped to file:line, zero violations. Evidence `.omo/evidence/persona-sessions/F1.md`.
  Recommended task executor category: unspecified-high
- [ ] F2. Code quality review
  Tool: `omo-native-code-reviewer` on the same diff, plus `tsc --noEmit` and `lsp_diagnostics` on src/persona, host/omo-bridge, web/personas.js. Pass: zero type errors, zero blocker findings, no `test.skip`/`.only`, no TODO placeholders (`git grep -nE "test\.(skip|only)|TODO" dev...feat/persona-sessions` on changed files empty). Evidence F2.md.
  Recommended task executor category: unspecified-high
- [ ] F3. Real manual QA
  Tool: `omo-native-qa-executor` with an isolated gateway (temp home, fake model) and browser per the order in Verification strategy, desktop 1280px and mobile 390px. Steps: create persona "면접관" with description → send a message → confirm reply → edit definition → see stale badge → press 새 세션 → send a message (the new engine session opens on this request, not at rotation; src/hub.ts:1357, :1487) → confirm the new session's `persona.applied` sha equals the edited definition sha (GET /api/personas/:id) and the stale badge is gone → run `/compact` → upload `source/resume.md` → delete with wrong name (button disabled) then right name → 보관함 restore → conversation back. Pass: every step observed in screenshots + API JSON; temp gateway, bridge, browser, temp home removed afterwards (process list and folder check recorded). Evidence `F3/*.png`, F3.json.
  Recommended task executor category: unspecified-high
- [ ] F4. Ideal-state fidelity
  Tool: gate reviewer reads the Success criteria table and each linked evidence file. Steps: for IS-1..IS-11 open the evidence named in the table and confirm the proving scenario's assertion passed in that file (exit 0 / pass lines). Pass: 11/11 rows proven; any shortfall becomes a new `- [ ] N.` todo. Evidence F4.md.
  Recommended task executor category: unspecified-high

## Commit strategy
Each todo: one focused commit on its own branch (author owen-ever noreply), merged into `feat/persona-sessions` after its tests pass; `CHANGELOG.md` Unreleased line in the same commit. Single dev integration after todo 16 and user permission. No main push, no version bump.

## Success criteria
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1, 2, 3, 4, 10 | create→clone→delete→restore (4, 10) | task-4.json, task-10/ |
| IS-2 | 1, 5, 6 | first message opens persona session; stale badge | task-5.json |
| IS-3 | 6 | symlink escape / source write / bash blocked | task-6.txt |
| IS-4 | 5, 7, 9 | scenarios (a)-(i) | task-9.json |
| IS-5 | 7, 16 | restart readiness with persona open; main/work contracts green | task-7.json |
| IS-6 | 8 | trashed persona absent | task-8.json |
| IS-7 | 12 | other conv text absent | task-12.json |
| IS-8 | 13 | 30-day boundary | task-13.txt |
| IS-9 | 1 | unknown key round-trip | task-1.txt |
| IS-10 | 6, 12 | allowlist with web on/off; persona-research contract (file + URL) | task-6.txt, task-12.json |
| IS-11 | 14 | app stays main-only with persona conversations present | task-14.txt |

Out of plan (user step after deployment, design stage 5): the user builds examples 1-3 and reports missing fields.
