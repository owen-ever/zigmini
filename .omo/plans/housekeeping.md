# housekeeping - Work Plan

## TL;DR (For humans)

**Who this is for and what changes for them:** 후락이형님과 main. 게이트웨이가 남은 작업 상태와 쓰지 않는 자원(옛 엔진 폴더, 백업, 임시 폴더, worktree, 옛 Docker 이미지, 남은 프로세스)을 한 '정리' 기능으로 찾습니다. 작업 상태는 근거가 분명할 때만 스스로 닫고, 자원은 형님이 웹 '정리' 목록에서 고른 것만 휴지통으로 옮깁니다.

**What you'll get:** 대상을 플러그인처럼 더할 수 있는 정리 틀, 그 틀에 올린 작업 상태 정리(버그 282)와 자원 회수 9종(기존 6종 + worktree + Docker 이미지 + 시험 잔여 프로세스)과 크기만 보이는 Docker 빌드 캐시, 휴지통 이동으로 고친 삭제, 감사 기록, 웹 '정리' 화면, 시험.

**Why this approach:** 형님 결정 - 시간 제한 없이 근거로만 판정하고, 파일은 확인 뒤 휴지통으로만 옮깁니다. 같은 4단계(후보 → 판정 → 실행 → 기록)를 모든 대상에 쓰면 새 대상을 더해도 안전 조건이 빠지지 않습니다.

**What it will NOT do:** 주기 타이머로 돌지 않습니다. 살아 있는 작업·세션·프로세스, 병합 안 된 브랜치, 커밋 안 한 변경, 증거 폴더, 운영 DB는 건드리지 않습니다. 다른 프로젝트와 같이 쓰는 Docker 빌드 캐시는 크기만 보입니다.

**Effort:** XL
**Risk:** Medium - 살아 있는 작업이나 쓰는 폴더를 잘못 정리할 위험; 대상별 안전 조건, 실행 직전 재판정, 휴지통 이동, 계약 시험으로 막음
**Decisions to sanity-check:** 옛 RPC 데몬과 부모 없는 시험 프로세스만 확인 없이 SIGTERM으로 끝냅니다. Docker 이미지 삭제는 휴지통으로 되살릴 수 없어서 화면에 그 사실을 표시합니다.

Your next move: 계획 검토 결과 확인. 구현은 별도 작업(ulw-execute)으로 시작합니다.

---

> TL;DR (machine): XL, Medium risk. Plugin collector framework `src/housekeeping/` (find -> judge -> act -> record), role A reconcile (absorbs .omo/plans/submitted-work-gc.md, renamed), role B gc (6 existing kinds ported + worktree + docker-image + orphan-test-process), Trash-only removal, audit log, /api/housekeeping (+/api/gc alias), event triggers, no timers.

## Background and evidence (2026-11-04)

Base: origin/dev f879c958 merged with origin/plan/bug282-submitted-state 92b72800. Every line reference below is in that tree.

- E-1 (CONFIRMED) `src/gc.ts` implements improvement 66 part 1: kinds `db-backup`, `omo-version`, `update-file`, `temp-dir`, `rpc-daemon`, `agent-trash` (src/gc.ts:23); read-only `findCandidates` (:207-221); `clean` re-finds candidates before acting (:239-257).
- E-2 (CONFIRMED, defect) `systemGcDeps.remove` is `rmSync(path, { recursive: true })` (src/gc.ts:342). Removal is permanent, not to the macOS Trash. This violates the installation rule "삭제는 휴지통". Not yet recorded in docs/patch-notes-next.md.
- E-3 (CONFIRMED) API: `GET /api/gc`, `POST /api/gc/clean` on the web port only (src/main.ts:667-673). Web: web/gc.js (75 lines), web/app.js:4294-4380, web/index.html:256 (`gc-list`), i18n keys `settings.gc.*`. Doctor: src/cli/doctor.ts:151-152, 289. Tests: test/unit/gc.test.ts, gc.guards.ts, gc-web.test.ts, gc-web.guards.ts, cli-doctor.test.ts, rpc-host-gc.test.ts.
- E-4 (CONFIRMED) A checkout install (this Mac's Docker gateway) lists only DB backups (src/gc.ts:205-212, `roots.kind === "npm"`).
- E-5 (CONFIRMED) Update handoff already runs `rpc-host-gc.ts stop` (src/update/handoff-system.ts:211-213).
- E-6 (CONFIRMED) `/usr/bin/trash` exists on this Mac (macOS built-in `trash` command).
- E-7 (CONFIRMED) Mutation framework: `bun run test:mutation` -> scripts/mutation-run.ts, which runs only `test/mutation/*.test.ts`. Each suite (e.g. test/mutation/gc.test.ts) mutates the regions named by `MUTATION_REGIONS` (text anchors) in its `test/unit/*.guards.ts`; `region()` in test/fixtures/mutation.ts throws `mutation_anchor_missing:<anchor>` when an anchor is gone. `EQUIVALENT` ids are `<file>#<operator>#<n>#<text>`.
- E-8 (CONFIRMED) Improvement 66 open decisions 1-7: docs/patch-notes-next.md section "### 66." ("사용자 결정 필요"). Decisions 3 and 7 are settled by bug 282 decisions D-1..D-4 (.omo/plans/submitted-work-gc.md "Decisions").
- E-9 (CONFIRMED) Bug 282 plan (.omo/plans/submitted-work-gc.md, this branch) is the normative design of role A. This plan absorbs it with the renames in "Names" below; all of its tables, guards, triggers and Must NOT rows stay binding.

## Decisions

Bug 282 (operator, 2026-11-04, unchanged): D-1 no time limit; D-2 terminal state = existing `failed`/`cancelled` + reason, no schema change; D-3 decidable -> record evidence and close, ambiguous -> operator confirm via main; D-4 existing leftovers handled by the same code.

New (operator, inbox 2026-11-04, all recommended options):
- N-1 Names: whole feature = 정리 / Housekeeping (code `housekeeping`, API `/api/housekeeping`); role A = 상태 정리 / reconcile; role B = 회수 / gc. `/api/gc` and `/api/gc/clean` stay as aliases for one released version. Web settings section title stays "정리".
- N-2 Mode: candidates are found automatically at events (gateway start, update end, web "정리" open, `zigmini doctor`); role B acts only on items the operator picks in the web list; exception: `rpc-daemon` and `orphan-test-process` act automatically (SIGTERM only) when their evidence rules hold. No periodic timer. No night notification.
- N-3 Retention: current values (KEEP_BACKUPS 10, BACKUP_KEEP_MS 30 d, UPDATE/TEMP 7 d, AGENT_TRASH 30 d, OMO current + previous). New: worktree 7 days.
- N-4 Scope: add worktrees (merged into dev, clean, unused, 7 days; folder to Trash + `git worktree prune`; local branch kept) and gateway Docker images (repository `zigmini-gateway`, tag not `dev`/`previous`, no container uses it). Shared Docker build cache: size shown, never acted on.

Defaults recorded (planner, reversible): improvement 66 decision 5 (schedule) = N-2 events; decision 1 per kind = N-2; checkout install (Docker gateway, no Trash) removes DB backups directly and records `method: "deleted", why: "no_macos_trash"` in the audit (installation rule 16 exception, reported).

### Names (normative mapping)
| Bug 282 plan | This plan |
| --- | --- |
| src/work-gc.ts | src/housekeeping/reconcile/work.ts |
| `Store.closeByGc` | `Store.closeByReconcile` |
| reasons `gc_session_closed`, `gc_cancel_unreachable` | `reconcile_session_closed`, `reconcile_cancel_unreachable` |
| alerts `gc_confirm_undelivered`, `gc_confirm_no_report`, `gc_confirm_unreachable` | `reconcile_confirm_undelivered`, `reconcile_confirm_no_report`, `reconcile_confirm_unreachable` |
| observation sourceKey `gc:<reason>:<commandId>`, alert details `gc: true` | `reconcile:<reason>:<commandId>`, `reconcile: true` |
| command error `gc_<reason>` | `reconcile_<reason>` |
| evidence folder .omo/evidence/submitted-work-gc/ | .omo/evidence/housekeeping/ |
`command_admission_failed` keeps its name (watcher reason, not a GC word).

## Scope
### Affected user and ideal state
**Affected user:** the operator (web settings "정리", status board, app notes, inbox), main (work list, alerts, session rotation), future developers adding a cleanup target, `zigmini doctor`.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | Every cleanup target is a collector with the same contract: `find` (read only), `judge` (evidence + safety rules -> keep/act/confirm), `act`, `record`; plus static properties role, trigger, confirmation, reversibility. Adding a target = one file + one registry line. | Extensibility (operator requirement 1). |
| IS-2 | Role A (reconcile) and role B (gc) are separate roles with their own triggers and executors, shown in one feature. | Requirement 2. |
| IS-3 | Every file/folder removal on the host goes to the macOS Trash. Permanent removal happens only in three recorded cases: DB backups in the checkout container (no Trash), operator-picked gateway Docker images (N-4, shown as irreversible before the pick), and the `.git/worktrees/<name>` admin entry removed by `git worktree prune` after the worktree folder itself went to the Trash (N-4). | Installation rule 16; E-2. |
| IS-4 | Nothing living is touched: running/streaming work, open decision, child task, process using a path, current/previous engine, unmerged branch, uncommitted change, `.omo/evidence`, `secrets`, production DB. Every act re-runs `find`+`judge` right before acting. | Requirement 3. |
| IS-5 | Every act and every failure writes one audit line (who/trigger, collector, target, verdict, evidence, method, result) readable through the API. | Requirement 3 (audit). |
| IS-6 | The operator sees candidate counts and items per role in web "정리"; reconcile closures and confirm needs reach main as alerts and appear as status-board/app notes. | Requirement 3 (alert/display). |
| IS-7 | No collector decides by a timer loop; triggers are events (start, update end, web open, doctor, work events). Age thresholds (N-3) are evidence for resources, never for works. | D-1, N-2. |
| IS-8 | Bug 282 ideal states IS-1..IS-7 (.omo/plans/submitted-work-gc.md) hold under the new names. | Absorbed plan. |
| IS-9 | Worktrees and gateway Docker images are offered per N-4; shared build cache is shown, never acted on. | N-4. |
| IS-10 | Old clients calling /api/gc keep working for one version. | N-1 compatibility. |
| GAP-1 | No shared collector contract; src/gc.ts hardcodes kinds. | IS-1 |
| GAP-2 | Work state is not cleaned at all (bug 282 GAP-1..5). | IS-2, IS-8 |
| GAP-3 | `rmSync` deletes permanently. | IS-3 |
| GAP-4 | No audit record of cleanups. | IS-5 |
| GAP-5 | No worktree, Docker image, or orphan test process collector. | IS-9 |
| GAP-6 | Candidates are found only on request; rpc-daemon auto stop runs only in restart/update scripts. | IS-6, IS-7 |
| GAP-7 | Docs, CHANGELOG, patch notes 66 and 282 do not describe this; E-2 defect not recorded. | Project rules |

### Collector contract (normative)
File `src/housekeeping/types.ts`:
```ts
export type Role = "reconcile" | "gc";
export type Trigger = "start" | "update_end" | "web_open" | "doctor" | "work_event";
export type Confirmation = "auto" | "operator" | "operator_via_main";
export type Reversibility = "trash" | "state_reopen" | "process_none" | "irreversible";
export interface Candidate { id: string; collector: string; target: string; reason: string; ageMs: number | null; bytes: number | null; details?: Record<string, unknown> }
export type Verdict = { kind: "keep"; why: string } | { kind: "act"; why: string; evidence: Record<string, unknown> } | { kind: "confirm"; why: string; evidence: Record<string, unknown> };
export interface ActResult { ok: boolean; method: "trash" | "deleted" | "sigterm" | "state" | "docker_rmi" | "git_prune"; error?: string; why?: string }
export interface Collector<D> {
  readonly name: string;            // e.g. "db-backup"; unique; also the old GcKind for the 6 ported kinds
  readonly role: Role;
  readonly triggers: readonly Trigger[];
  readonly confirmation: Confirmation;
  readonly reversibility: Reversibility;
  find(deps: D): Promise<Candidate[]>;          // read only
  judge(c: Candidate, deps: D): Promise<Verdict>;// safety rules; any unreadable input -> keep
  act(c: Candidate, deps: D): Promise<ActResult>;
}
```
Engine `src/housekeeping/engine.ts`: `report()` returns, for every collector, the result of its latest scan (any trigger); `scan(trigger)` runs `find`+`judge` for every registered collector whose `triggers` include the trigger; auto collectors with verdict `act` are acted on at once; `operator` collectors return candidates; `clean(selection, actor)` re-runs `find`+`judge` for the picked ids/collectors and acts only on verdict `act`; ids no longer found -> `missing`. Every `act` (ok or not) and every auto act appends one line to the audit log. A collector throwing in `find`/`judge` yields no candidates for that collector and one audit line `error`, never stops other collectors. Role A collectors (reconcile) are registered with `confirmation: "operator_via_main"` and their `find`/`judge`/`act` delegate to WorkRouter (todo 11); the engine never writes work rows itself. WorkRouter calls `scan("work_event")` restricted to `reconcile-work` after each reconcile verdict so the 상태 정리 list is current.

Audit log: JSON lines at `<home>/logs/housekeeping.jsonl` (`home` = runtime home, same folder as gateway.log), fields `{at, trigger, actor: "auto"|"operator"|"reconcile", collector, id, target, verdict, evidence, method, ok, error?}`. No rotation in this plan (file is small; recorded as follow-up). `GET /api/housekeeping/audit?limit=N` returns the last N (default 100, max 1000).

Trash executor `src/housekeeping/trash.ts`: test-only env `ZGW_TRASH_BIN` (never set in production, like `ZGW_OMO_BIN`) replaces the trash command with a test program that receives the absolute path as argv[1]. Otherwise `moveToTrash(path)` runs `/usr/bin/trash <absolute path>` (argument array, no shell); rejects relative paths and any path containing `..` segment; returns `{ok:false, error}` on non-zero exit. If `/usr/bin/trash` is missing, fallback `osascript -e 'tell application "Finder" to delete POSIX file "<path>"'` with the path passed as argv (`on run argv`). If both are missing (checkout container) -> `rmSync` with `method: "deleted", why: "no_macos_trash"`, only for collector `db-backup` (the only checkout collector, E-4).

### Collector table (normative)
| Collector | Role | Triggers | Confirmation | Reversibility | Find/judge rules |
| --- | --- | --- | --- | --- | --- |
| db-backup | gc | start, update_end, web_open, doctor | operator | trash | src/gc.ts:108-122 (`backupCandidates`) unchanged |
| omo-version | gc | same | operator | trash | src/gc.ts:124-145 unchanged |
| update-file | gc | same | operator | trash | src/gc.ts:147-160 unchanged |
| temp-dir | gc | same | operator | trash | src/gc.ts:162-178 unchanged |
| agent-trash | gc | same | operator | trash | src/gc.ts:189-205 (`agentTrashCandidates`) unchanged |
| rpc-daemon | gc | start, update_end, web_open, doctor | auto | process_none | src/gc.ts:180-187 (verdict "stop" of rpc-host-gc.ts); SIGTERM only |
| orphan-test-process | gc | same | auto | process_none | npm kind only. Process with ppid 1, owned by current user, whose command line contains a `$TMPDIR/zgw-` or `$TMPDIR/zigmini-` path that no longer exists (stat ENOENT), and is not the gateway/bridge/OMO pid of this home (pids from launchd labels com.zigmini.gateway/bridge, pid of `omo/current`). ps or stat failure -> keep. SIGTERM only, never SIGKILL. |
| worktree | gc | web_open, doctor | operator | trash | npm kind only. Repos = distinct `cwd` values of works in the store (in-process read) that are git repos. For each `git worktree list --porcelain` entry except the main worktree: branch merged into `dev` (`git merge-base --is-ancestor <branch> dev`; detached HEAD -> commit is ancestor of dev); `git -C <wt> status --porcelain --untracked-files=all` empty; no process cwd/args inside it (`lsof +D` false and ps args); no unfinished work whose cwd is inside it; folder mtime older than 7 days; `git -C <wt> status --porcelain --ignored --untracked-files=all -- .omo/evidence secrets` prints nothing (ignored evidence such as `*.log`/`*.png` exists only on disk; any output -> keep). Act: re-judge, `moveToTrash(wt)`, then `git -C <repo> worktree prune`. Never `git worktree remove`, never `git branch -d`. Any git failure -> keep. |
| docker-image | gc | web_open, doctor | operator | irreversible | npm kind only; `docker` CLI on PATH and `docker info` ok else no candidates. `docker images zigmini-gateway --format '{{json .}}'`; tag not `dev`, `previous`, `<none>`; `docker ps -a --filter ancestor=<id> -q` empty. Act: `docker image rm zigmini-gateway:<tag>` (no `-f`). UI shows "되돌릴 수 없음/Cannot be undone". |
| docker-build-cache | gc | web_open, doctor | operator | irreversible | Info only: `find` returns one candidate with `bytes` from `docker system df --format '{{json .}}'` BuildCache; `judge` always `keep` with why `shared_with_other_projects`; UI shows it disabled. |
| reconcile-work | reconcile | work_event, start, web_open | operator_via_main | state_reopen | Bug 282 table (classifier rows D1, D2, A3, A1, A4, A2, K) under new names. |

### Must have
- All of "Must have" in .omo/plans/submitted-work-gc.md under the new names.
- `src/gc.ts` keeps its exports used by tests and doctor until todo 5 moves callers; from todo 3 on it re-exports from `src/housekeeping/` (no duplicated logic).
- `/api/housekeeping` (GET report: `{kind, roles: {reconcile: {...}, gc: {total, bytes, counts, candidates}}}`), `POST /api/housekeeping/clean` (`{ids?, collectors?}`), `GET /api/housekeeping/audit`. `/api/gc` returns the old `GcReport` shape built from the gc role; `/api/gc/clean` accepts old `{ids, kinds}`.
- Web "정리": two groups (상태 정리 / 회수), select-all and tooltips kept (improvements 142, 143), disabled rows for `keep`-only info candidates, irreversible badge, audit link shows last 20 lines.
- Natural polite Korean and natural English strings in web i18n and server-text dictionaries for every new label.

### Must NOT have (guardrails)
- No setInterval/setTimeout scheduler, no age threshold for works (IS-7).
- No SIGKILL; no signal to the current-version gateway/bridge/OMO process.
- No `rm -rf`, `rmSync`, `git worktree remove`, `git branch -d/-D`, `docker builder prune`, `docker image rm -f` anywhere in housekeeping except the documented checkout `db-backup` fallback.
- No opening of the production DB from another process; reconcile and worktree cwd reads run inside the gateway process.
- No new WorkStatus, no DB schema change, no Android code change (app shows server notes; verify).
- No auto act for operator collectors; no new inbox decision type.
- No change to production gateway, engine, or work a2a758aa during implementation/tests.

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: TDD (bun test). Each todo first adds a test that fails on the base tree, then passes.
- Commands (clean env, project rules): `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`; mutation: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation` with a fresh random seed (local only, never CI).
- Mutation share: at least 20% of new test cases are mutation-guard cases in `test/unit/*.guards.ts` (seeded random code mutants of src/housekeeping/**, `Store.closeByReconcile`), recorded in `.omo/evidence/housekeeping/mutation.md` (seed, mutants, survivors, equivalent list with reasons).
- Tests never use ~/.zigmini; isolated temp ZIGMINI_HOME/ZGW_HOME and ZGW_PORT; fake `trash`, `docker`, `ps`, `lsof` via deps injection in unit tests (worktree tests use a real temp git repo); real `/usr/bin/trash` only on files inside the test temp root in one integration case. All spawned processes and temp folders are stopped / moved to Trash on success, failure and abort.
- Evidence: `.omo/evidence/housekeeping/task-<N>.md`; home paths as `~`; security check runs inside test:all.

## Execution strategy
### Parallel execution waves
- Wave 1: 1 (contract+engine+audit), 2 (trash executor), 8 (reconcile classifier), 9 (Store.closeByReconcile), 10 (watcher alignment).
- Wave 2: 3 (port 6 kinds), 4 (orphan-test-process), 6 (worktree), 7 (docker), 11 (reconcile wiring).
- Wave 3: 5 (API + triggers + doctor), 12 (reconcile labels).
- Wave 4: 13 (web UI), 14 (restart contract test).
- Wave 5: 15 (mutation guards), 16 (docs).
- Final: F1-F4.

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | - | 3, 4, 5, 6, 7, 11 | 2, 8, 9, 10 |
| 2 | - | 3, 6 | 1, 8, 9, 10 |
| 3 | 1, 2 | 5 | 4, 6, 7, 11 |
| 4 | 1 | 5 | 3, 6, 7, 11 |
| 5 | 3, 4, 6, 7, 11 | 13, 14 | 12 |
| 6 | 1, 2 | 5 | 3, 4, 7, 11 |
| 7 | 1 | 5 | 3, 4, 6, 11 |
| 8 | - | 11, 12, 15 | 1, 2, 9, 10 |
| 9 | - | 11, 15 | 1, 2, 8, 10 |
| 10 | - | 12 | 1, 2, 8, 9 |
| 11 | 1, 8, 9 | 5, 14 | 3, 4, 6, 7 |
| 12 | 8, 10 | 13, 14 | 5 |
| 13 | 5, 12 | 16 | 14 |
| 14 | 5, 11, 12 | 15, 16 | 13 |
| 15 | 1-14 | F* | 16 |
| 16 | 13, 14 | F* | 15 |

## Todos
> Implementation + Test = ONE todo. Never separate.
<!-- APPEND TASK BATCHES BELOW THIS LINE WITH edit/apply_patch - never rewrite the headers above. -->
- [ ] 1. Collector contract, engine and audit log
  Recommended task executor category: deep-low
  What to do / Must NOT do: Create src/housekeeping/types.ts (exact contract above), src/housekeeping/engine.ts (`createHousekeeping({collectors, audit, now})` with `scan(trigger)`, `clean(selection, actor)`, `report()`), src/housekeeping/audit.ts (append JSON line; `tail(limit)`), src/housekeeping/registry.ts (ordered list; empty in this todo except test doubles). Must NOT import WorkRouter or Store; no timers.
  Closes: GAP-1, GAP-4
  Parallelization: Wave 1 | Blocked by: - | Blocks: 3, 4, 5, 6, 7, 11
  References: this plan "Collector contract"; src/gc.ts:202-257 (find/clean pattern).
  Acceptance criteria: `bun test test/unit/housekeeping-engine.test.ts`: auto collector act runs on scan; operator collector never acts on scan; clean re-judges and skips a candidate whose verdict turned keep; missing id reported; throwing collector isolated + audit error line; every act writes exactly one audit line; trigger filter respected.
  QA scenarios: happy - fake auto collector acted once and audited; failure - judge flips to keep between scan and clean -> no act, audit shows none. Evidence .omo/evidence/housekeeping/task-1.md
  Commit: Y | feat(housekeeping): add collector contract, engine and audit log (improvement 66)

- [ ] 2. Trash executor replaces permanent deletion
  Recommended task executor category: deep-low
  What to do / Must NOT do: Create src/housekeeping/trash.ts per "Trash executor". Change `systemGcDeps.remove` (src/gc.ts:342) to call an injectable `trash` dependency (default `moveToTrash`); checkout fallback only for db-backup. Every existing and new unit/guard test that calls `systemGcDeps` (e.g. guard `real-files-outside-the-home-are-never-listed-or-removed`) injects a fake trash that moves into the test temp root, so no test except the single real case touches ~/.Trash. The real-Trash case is skipped (`test.skipIf`) when `/usr/bin/trash` is absent (CI ubuntu-latest has neither trash nor osascript). Must NOT pass paths through a shell.
  Closes: GAP-3
  Parallelization: Wave 1 | Blocked by: - | Blocks: 3, 6
  References: src/gc.ts:330-345; E-2; E-6.
  Acceptance criteria: test/unit/housekeeping-trash.test.ts: no trash and no osascript -> db-backup uses rmSync with method "deleted"/why "no_macos_trash", every other collector returns ok false; relative path and `..` rejected; non-zero exit -> ok false; a real temp file inside the test root is gone from its folder and reported ok by `moveToTrash`; the test then checks ~/.Trash for the moved name and moves it back out to the test root for cleanup, and if reading ~/.Trash fails with EPERM (no Full Disk Access) it records that in the evidence and asserts only "gone from source + ok result"; test asserting `systemGcDeps.remove` does not call rmSync fails on base (rmSync), passes after.
  QA scenarios: happy - temp file moved to Trash; failure - path with `..` returns error, file untouched. Evidence .omo/evidence/housekeeping/task-2.md
  Commit: Y | fix(gc): move cleaned files to the macOS Trash instead of deleting them

- [ ] 3. Port the six existing kinds to collectors
  Recommended task executor category: deep-low
  What to do / Must NOT do: Create src/housekeeping/collectors/{db-backup,omo-version,update-file,temp-dir,agent-trash,rpc-daemon}.ts reusing the rule functions from src/gc.ts (move them, src/gc.ts re-exports). `judge` re-runs the kind rule for the single candidate. rpc-daemon confirmation auto. Register in registry.ts. Keep `guarded()` root checks and PROTECTED_SEGMENTS. Update test/unit/gc.guards.ts `MUTATION_REGIONS` anchors and the `EQUIVALENT` id `src/gc.ts#statement-deletion#0#return null;` in test/mutation/gc.test.ts:12-14 to the new collector file paths (same reasons); guard test cases themselves unchanged. The old `report()`/`clean()` exports must never SIGTERM anything (guard `checkout-lists-backups-only-and-report-adds-up`); automatic SIGTERM lives only in `engine.scan`.
  Closes: GAP-1, GAP-6
  Parallelization: Wave 2 | Blocked by: 1, 2 | Blocks: 5
  References: src/gc.ts:23-257; test/unit/gc.test.ts, gc.guards.ts.
  Acceptance criteria: existing test/unit/gc.test.ts and gc.guards.ts test cases pass (only anchors/EQUIVALENT ids moved); `bun run test:mutation` suite test/mutation/gc.test.ts runs without `mutation_anchor_missing`; new test: rpc-daemon acted on `scan("start")` without selection; db-backup not acted on scan.
  QA scenarios: happy - same candidates as base for a fixture home; failure - unreadable current link -> omo-version lists nothing. Evidence .omo/evidence/housekeeping/task-3.md
  Commit: Y | refactor(housekeeping): run existing cleanup kinds as collectors

- [ ] 4. Orphan test process collector
  Recommended task executor category: deep-low
  What to do / Must NOT do: src/housekeeping/collectors/orphan-test-process.ts per collector table. Deps: `processes(): {pid, ppid, user, args}[] | null`, `exists(path)`, `protectedPids()`. SIGTERM only.
  Closes: GAP-5
  Parallelization: Wave 2 | Blocked by: 1 | Blocks: 5
  References: patch notes bug 65 (fake docker leftovers); src/gc.ts:184-190.
  Acceptance criteria: test/unit/housekeeping-orphan.test.ts: ppid 1 + missing zgw temp path -> act; ppid != 1 -> keep; path exists -> keep; protected pid -> keep; ps null -> no candidates.
  QA scenarios: happy - fake orphan gets SIGTERM; failure - process whose temp path still exists untouched. Evidence .omo/evidence/housekeeping/task-4.md
  Commit: Y | feat(housekeeping): stop orphaned test processes (bug 65 type)

- [ ] 5. API, event triggers and doctor
  Recommended task executor category: deep-low
  What to do / Must NOT do: In src/main.ts build one engine with the registry; routes /api/housekeeping, /api/housekeeping/clean, /api/housekeeping/audit; keep /api/gc and /api/gc/clean as adapters (old shapes; `counts` limited to the six old kinds). `scan("update_end")`: hook at the update completion record next to src/update/handoff-system.ts:211-213; if no in-process point exists, the post-update gateway start covers it (same collectors) - record which in evidence. Triggers: `scan("start")` once after the gateway is ready; `scan("update_end")` where update completion is recorded (grep the update finish point in src/update/); `scan("web_open")` on GET /api/housekeeping (`?trigger=doctor` runs `scan("doctor")`; any other value -> 400 `bad_trigger`); doctor calls GET /api/housekeeping?trigger=doctor and prints counts per role. Must NOT add timers; must NOT notify chat at night (no notify for gc role at all; only audit + web count).
  Closes: GAP-6, IS-10
  Parallelization: Wave 3 | Blocked by: 3, 4, 6, 7, 11 | Blocks: 13, 14
  References: src/main.ts:667-673; src/cli/doctor.ts:151-152, 289; src/update/handoff-system.ts:205-215.
  Acceptance criteria: test/unit/housekeeping-api.test.ts: old /api/gc response deep-equals base shape for a fixture; /api/gc/clean with kinds works; new endpoints validate body (400 `selection_required`); audit limit capped at 1000; cli-doctor.test.ts updated for per-role counts.
  QA scenarios: happy - GET /api/housekeeping on isolated gateway lists fixture backup; failure - POST clean with empty body -> 400. Evidence .omo/evidence/housekeeping/task-5.md
  Commit: Y | feat(housekeeping): expose /api/housekeeping with event triggers

- [ ] 6. Worktree collector
  Recommended task executor category: deep-low
  What to do / Must NOT do: src/housekeeping/collectors/worktree.ts per collector table. Repos come from a dep `workRepos(): string[]` wired in main.ts from the store in-process (distinct work cwd values). Act = moveToTrash + `git worktree prune`. Never remove branches.
  Closes: GAP-5
  Parallelization: Wave 2 | Blocked by: 1, 2 | Blocks: 5
  References: patch notes improvement 66 table row "worktree"; agreements (Trash + prune, keep branches).
  Acceptance criteria: test/unit/housekeeping-worktree.test.ts with a real temp git repo: merged clean old worktree -> act and after act folder in Trash and `git worktree list` no longer shows it, branch still exists; unmerged -> keep; untracked file -> keep; merged clean worktree with an ignored `.omo/evidence/x/shot.png` or `run.log` -> keep; process inside -> keep; unfinished work cwd inside -> keep; younger than 7 d -> keep; main worktree never listed.
  QA scenarios: happy - merged clean worktree trashed and pruned; failure - dirty worktree untouched. Evidence .omo/evidence/housekeeping/task-6.md
  Commit: Y | feat(housekeeping): offer merged clean worktrees for cleanup

- [ ] 7. Docker image and build cache collectors
  Recommended task executor category: deep-low
  What to do / Must NOT do: src/housekeeping/collectors/docker-image.ts and docker-build-cache.ts per table. `docker` via argument arrays; unavailable docker -> no candidates. Build cache judge always keep.
  Closes: GAP-5
  Parallelization: Wave 2 | Blocked by: 1 | Blocks: 5
  References: patch notes improvement 66 Docker rows.
  Acceptance criteria: test/unit/housekeeping-docker.test.ts with fake docker deps: `dev`, `previous`, in-use image -> keep; other tag -> act runs `image rm` without -f; build cache never acted even if selected.
  QA scenarios: happy - stale tag removed; failure - image used by stopped container kept. Evidence .omo/evidence/housekeeping/task-7.md
  Commit: Y | feat(housekeeping): offer old gateway Docker images, show shared build cache

- [ ] 8. Reconcile classifier (bug 282 todo 1, renamed)
  Recommended task executor category: deep-low
  What to do / Must NOT do: Execute .omo/plans/submitted-work-gc.md todo 1 exactly, with file src/housekeeping/reconcile/work.ts and the names in "Names". Row order D1, D2, A3, A1, A4, A2, K. No clock input.
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: - | Blocks: 11, 12, 15
  References: .omo/plans/submitted-work-gc.md "State transition table" and todo 1.
  Acceptance criteria: as bug 282 todo 1, test file test/unit/reconcile-work.test.ts (includes an A4 case).
  QA scenarios: as bug 282 todo 1. Evidence .omo/evidence/housekeeping/task-8.md
  Commit: Y | feat(work): add evidence-only reconcile classifier (bug 282)

- [ ] 9. Store.closeByReconcile (bug 282 todo 2, renamed)
  Recommended task executor category: deep-low
  What to do / Must NOT do: Execute .omo/plans/submitted-work-gc.md todo 2 exactly as `closeByReconcile` with `reconcile_*` names.
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: - | Blocks: 11, 15
  References: bug 282 todo 2; src/store.ts:1508-1550.
  Acceptance criteria: as bug 282 todo 2, test file test/unit/reconcile-store.test.ts.
  QA scenarios: as bug 282 todo 2. Evidence .omo/evidence/housekeeping/task-9.md
  Commit: Y | feat(store): add closeByReconcile for evidence-based work closure (bug 282)

- [ ] 10. Watcher alignment (bug 282 todo 3)
  Recommended task executor category: deep-low
  What to do / Must NOT do: Execute .omo/plans/submitted-work-gc.md todo 3 exactly; note label for `reconcile_*` reasons; alert detail flag `reconcile: true`.
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: - | Blocks: 12
  References: bug 282 todo 3; src/work-watch.ts:160-240.
  Acceptance criteria: as bug 282 todo 3.
  QA scenarios: as bug 282 todo 3. Evidence .omo/evidence/housekeeping/task-10.md
  Commit: Y | fix(watch): stop showing admission-failed commands as running (bug 282)

- [ ] 11. Reconcile wiring and collector registration (bug 282 todo 4)
  Recommended task executor category: deep-low
  What to do / Must NOT do: Execute .omo/plans/submitted-work-gc.md todo 4 exactly (WorkRouter `collect`/`reconcileWork`, triggers T1-T4, children option, all acceptance cases (a)-(i)). Additionally register collector `reconcile-work` (src/housekeeping/collectors/reconcile-work.ts) whose `find` lists unfinished works with a pending confirm alert or a closure in the last scan (read through WorkRouter), `act` is never called by the engine for operator selection (confirmation operator_via_main; POST clean with a reconcile id returns it in `failed` with error `confirm_through_main`); every reconcile closure and confirm alert also appends an audit line (actor `reconcile`).
  Closes: GAP-2, GAP-4
  Parallelization: Wave 2 | Blocked by: 1, 8, 9 | Blocks: 5, 14
  References: bug 282 todo 4; src/work.ts:401-470, 597-648, 715-778.
  Acceptance criteria: bug 282 todo 4 cases (a)-(i) under new names (case (i): after (e), a new instruct in the same generation reopens the session, is accepted, stays submitted and is NOT closed by D2); plus: reconcile closure writes one audit line; POST clean with reconcile id -> confirm_through_main.
  QA scenarios: as bug 282 todo 4. Evidence .omo/evidence/housekeeping/task-11.md
  Commit: Y | feat(work): run evidence reconcile on work events (bug 282)

- [ ] 12. Reconcile labels (bug 282 todo 5)
  Recommended task executor category: quick
  What to do / Must NOT do: Execute .omo/plans/submitted-work-gc.md todo 5 with `reconcile_*` keys.
  Closes: GAP-2
  Parallelization: Wave 3 | Blocked by: 8, 10 | Blocks: 13, 14
  References: bug 282 todo 5.
  Acceptance criteria: as bug 282 todo 5.
  QA scenarios: as bug 282 todo 5. Evidence .omo/evidence/housekeeping/task-12.md
  Commit: Y | feat(i18n): label reconcile work reasons (bug 282)

- [ ] 13. Web "정리" screen for both roles
  Recommended task executor category: visual-engineering
  What to do / Must NOT do: Update web/gc.js (+ gc.d.ts), web/app.js:4294-4380, web/index.html:256 area, web/i18n ko/en: call /api/housekeeping; two groups 상태 정리 / 회수 with counts; reconcile rows read-only with note "main이 확인을 요청합니다"; gc rows selectable; info-only rows disabled; irreversible badge for docker-image; select-all/tooltip behaviour of improvements 142/143 kept; "기록 보기" shows last 20 audit lines. Natural polite Korean / natural English. Browser QA order: Aside CLI (`aside exec`/`aside repl`, never `aside help`) -> BrowserSkill -> owned headless Chrome with --mute-audio; own background tabs only, closed after.
  Closes: GAP-6
  Parallelization: Wave 4 | Blocked by: 5, 12 | Blocks: 16
  References: web/gc.js; test/unit/gc-web.test.ts, gc-web.guards.ts.
  Acceptance criteria: gc-web tests updated + new cases (grouping, disabled info row, irreversible badge, select-all excludes disabled and reconcile rows); screenshots desktop and phone width, light/dark, against an isolated gateway with fixture candidates.
  QA scenarios: happy - select-all + clean moves fixture backups to Trash, list refreshes; failure - build cache row cannot be selected. Evidence .omo/evidence/housekeeping/task-13.md (+ png)
  Commit: Y | feat(web): show housekeeping roles in settings cleanup

- [ ] 14. Restart contract test (bug 282 todo 6 + housekeeping)
  Recommended task executor category: deep-low
  What to do / Must NOT do: Execute .omo/plans/submitted-work-gc.md todo 6 (scenarios A-C) in test/contract/housekeeping.contract.test.ts, plus scenario D: isolated npm-kind gateway (run the code from `<home>/generations/<id>/` so `installKind` in src/runtime/install-kind.ts returns npm) with an old fixture backup, an old rpc daemon made for the real rpc-host-gc.ts (detached ppid 1 script at `<home>/omo/<old>/.../host-lifecycle.js` while `omo/current` points to another folder) and a fixture orphan test process -> restart -> daemon and orphan received SIGTERM automatically, backup still present (operator collector), audit has the auto lines; then POST clean picks the backup -> it is in `<temp>/Trash` (gateway started with `ZGW_TRASH_BIN` pointing at a fake script that moves the path into `<temp>/Trash`), audit line ok with method `trash`. Scenario D runs only on macOS: `test.if(process.platform === "darwin")` (as test/contract/schema-update-handoff.contract.test.ts:115), because the ppid-1 orphan and ps-based rpc-daemon checks are macOS-specific; scenarios A-C run on every platform.
  Closes: GAP-2, GAP-6
  Parallelization: Wave 4 | Blocked by: 5, 11, 12 | Blocks: 15, 16
  References: test/contract/update-restart-continuity.contract.test.ts; bug 282 todo 6.
  Acceptance criteria: A fails on base at the alert step; D fails on base (no auto stop at start, no audit); all pass after.
  QA scenarios: happy A, D; failure C (must not close). Evidence .omo/evidence/housekeeping/task-14.md
  Commit: Y | test(contract): restart housekeeping of works and resources

- [ ] 15. Mutation guards
  Recommended task executor category: deep-low
  What to do / Must NOT do: Add guard files test/unit/housekeeping-engine.guards.ts, housekeeping-collectors.guards.ts, reconcile-work.guards.ts, reconcile-store.guards.ts AND one suite per guard file test/mutation/{housekeeping-engine,housekeeping-collectors,reconcile-work,reconcile-store}.test.ts using test/mutation/gc.test.ts as the template (scripts/mutation-run.ts only runs test/mutation/*.test.ts) targeting src/housekeeping/** and `Store.closeByReconcile`. At least 20% of all new test cases from todos 1-14 are guard cases. Equivalent mutants only with a concrete reason. Must NOT raise per-mutant limits.
  Closes: GAP-1, GAP-2 (proof)
  Parallelization: Wave 5 | Blocked by: 1-14 | Blocks: F*
  References: test/unit/gc.guards.ts and test/mutation/gc.test.ts as templates; E-7.
  Acceptance criteria: `bun run test:mutation` passes with zero survivors under a fresh random seed; seed/mutants/survivors in .omo/evidence/housekeeping/mutation.md; same seed reproduces.
  QA scenarios: happy - all killed; failure - deliberately weakened guard lets a mutant survive and the run fails (then restored). Evidence .omo/evidence/housekeeping/mutation.md
  Commit: Y | test(mutation): guard housekeeping and reconcile

- [ ] 16. Docs, CHANGELOG, patch notes
  Recommended task executor category: writing
  What to do / Must NOT do: docs/operator.md + docs/operator.ko.md same commit: section "Housekeeping / 정리" (roles, collectors table, confirmation, Trash, audit file, no timers, Docker irreversible); docs/task-routing-design.md:238 per bug 282 todo 8; README.md/README.ko.md if they mention /api/gc; CHANGELOG.md Unreleased entries; docs/patch-notes-next.md: improvement 66 decisions 1-7 recorded with the answers above and status, bug 282 status, and a new bug entry for E-2 (permanent rmSync deletion) with the next unused number checked against latest dev. Orchestrator owns CHANGELOG/patch-notes edits.
  Closes: GAP-7
  Parallelization: Wave 5 | Blocked by: 13, 14 | Blocks: F*
  References: docs/patch-notes-next.md "### 66." and "### 282."; docs/operator.md.
  Acceptance criteria: test:all (doc contract tests, security check) passes.
  QA scenarios: happy - both language files updated; failure - one-language edit rejected in review. Evidence .omo/evidence/housekeeping/task-16.md
  Commit: Y | docs: explain housekeeping (reconcile and gc)

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [ ] F1. Plan compliance audit
- [ ] F2. Code quality review
- [ ] F3. Real manual QA (isolated gateway: contract scenarios A-D through the real API and web "정리"; Aside CLI first, then BrowserSkill, then owned headless Chrome with --mute-audio)
- [ ] F4. Ideal-state fidelity

## Commit strategy
One commit per todo on `feat/housekeeping` from latest dev, author owen-ever <215776236+owen-ever@users.noreply.github.com>, no Co-authored-by. This plan supersedes .omo/plans/submitted-work-gc.md (keep the file as the normative role-A reference; do not execute it separately). Before dev merge: merge latest dev, `test:all` and `test:mutation` (fresh seed) in clean env, security check zero findings. dev merge only when the operator decides; no PR/npm/production update without separate permission.

## Success criteria
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1, 3 | engine tests; ported kinds same candidates | task-1.md, task-3.md |
| IS-2 | 1, 11 | reconcile clean -> confirm_through_main | task-11.md |
| IS-3 | 2, 6, 14 | Trash tests; contract D backup in Trash | task-2.md, task-14.md |
| IS-4 | 1, 4, 6, 7, 8 | keep cases per collector; re-judge before act | task-1.md, task-4.md, task-6.md, task-7.md, task-8.md |
| IS-5 | 1, 11, 14 | audit line per act; contract D audit | task-1.md, task-14.md |
| IS-6 | 5, 12, 13 | web grouping screenshots; reconcile alerts | task-5.md, task-13.md |
| IS-7 | 1, 5, 15 | no timers (guard + review); mutation | task-5.md, mutation.md |
| IS-8 | 8-12, 14 | bug 282 cases (a)-(i), contract A-C | task-11.md, task-14.md |
| IS-9 | 6, 7 | worktree/docker happy+failure | task-6.md, task-7.md |
| IS-10 | 5 | /api/gc deep-equal base shape | task-5.md |
