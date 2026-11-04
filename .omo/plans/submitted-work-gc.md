# submitted-work-gc - Work Plan (bug 282 root fix)

## TL;DR (For humans)

**Who this is for and what changes for them:** 후락이형님과 main. 명령이 작업에 닿지 않았거나 작업 세션이 사라진 작업은 더 이상 '제출됨/실행 중'으로 영원히 남지 않습니다. 근거가 분명하면(세션이 닫힘, 또는 취소 명령이 닿지 못했지만 작업이 실행 중이 아님) 게이트웨이가 근거를 기록하고 '실패' 또는 '취소됨'으로 닫습니다. 근거가 모호하면 main이 형님에게 확인을 받습니다.

**What you'll get:** 근거만으로 판정하는 작업 정리기(GC, 시간 제한 없음), 감시자 표시와 저장 상태의 일치, 이미 남은 작업(a2a758aa 등)에도 같은 정리 적용, 고치기 전 실패/고친 뒤 통과 시험, 재시작 계약 시험, 뮤테이션 감시.

**Why this approach:** 형님 결정 - 시간 제한은 언젠가 다시 문제가 되므로 쓰지 않습니다. 정리기는 사건(재시작 뒤 재확인, 세션 종료·보관, 전송 실패, 명령 거부)이 생길 때만 근거를 다시 보고 판정합니다. 종료 상태는 새 상태를 만들지 않고 기존 failed + 이유로 저장합니다(DB 스키마·앱 변경 없음).

**What it will NOT do:** 타이머로 작업을 닫지 않습니다. 실행 중·자식 작업 있음·열린 질문 있음·OMO 미연결 작업은 닫지 않습니다. 명령을 자동으로 다시 보내지 않습니다.

**Effort:** Large
**Risk:** Medium - 살아 있는 작업을 잘못 닫으면 작업 결과가 버려짐; 안전 조건과 계약 시험으로 막음
**Decisions to sanity-check:** 자동으로 닫는 경우는 두 가지뿐입니다(취소 명령이 닿지 못한 작업, 세션이 닫힌 작업). 전송 실패·명령 미도착(a2a758aa 같은 경우)은 일시 오류와 구별할 수 없어 형님 확인으로 보냅니다. 확인 뒤 main의 취소 명령으로 닫힙니다.

Your next move: 계획 검토. 구현은 별도 작업(ulw-execute)으로 시작합니다.

---

> TL;DR (machine): Large, Medium risk. Event-driven evidence GC for unfinished works; decidable -> failed/cancelled + gc_* reason + evidence observation; ambiguous -> requiresUserAction watch alert to main; watcher/store aligned; no timers, no schema change.

## Background and evidence (investigation, 2026-11-04)

Base: origin/dev f879c958. All lines below are in that tree.

### Paths into `submitted` (CONFIRMED, code)
- E-IN-1 `Store.createWork` inserts `status='submitted'` (src/store.ts:1627-1629).
- E-IN-2 `Store.insertWorkCommand` sets `submitted` for every `instruct` command (src/store.ts:1649-1660). Other kinds keep the status.

### Paths out of `submitted` (CONFIRMED, code)
- E-OUT-1 Work report on the latest accepted command: progress->running, waiting, question->waiting_input, completed/failed/cancelled (src/store.ts:1744-1752, 1782).
- E-OUT-2 `observeWork(..., "running")`: `agent_start` event (src/work.ts onEvent), `streaming_state` in `readEvidence` (src/work.ts:639-640).
- E-OUT-3 `observeWork(..., "unknown")`: `runtime_not_running` only when latest delivery is sending/accepted/unknown (src/work.ts:641-645); `session_closed` (not handoff_parked) (src/work.ts onEvent session_closed branch); `omo_disconnected` only if latest is sending/accepted/unknown (src/work.ts:724-741); `ack_timeout`, `prompt_receipt_unknown`, `interrupt_unconfirmed` (src/work.ts:transmit).
- E-OUT-4 `closeStoppedCancel` -> cancelled/cancel_stopped (src/store.ts:1528-1550, called src/work-watch.ts:496).

### Stuck paths (no exit) (CONFIRMED, code)
- S1 Admission failure: `transmit` cannot open the session (`ensure` throws), leaves the command `pending` with `error`, and returns with "no retry timer" (src/work.ts:418-426). Nothing re-dispatches it except a new command or a restart `schedule`. Watcher judges `pending` as `running/command_sending` with `next: Infinity` (src/work-watch.ts:226) - forever "running".
- S2 Rejected command: delivery `rejected` -> watcher `unknown/command_rejected`, `next: Infinity` (src/work-watch.ts:234). Store stays submitted.
- S3 `session_parked` / `handoff_parked`: binding is dropped, store status unchanged (src/work.ts onEvent session_parked branch).
- S4 Accepted command, worker turn ended without a report: store -> `unknown/runtime_not_running`; watcher eventually shows `broken`, but the store never leaves `unknown`.
- S5 Restart: `storeState` maps submitted->running (src/work-watch.ts:160-161) for `omo_not_ready` / `runtime_unknown` (169, 187), so `assignSlots` re-adds the card (src/work-status.ts:158-159). Dismiss only nulls `workStatus.slots` (src/work-status.ts:238-249).
- S6 A `cancel` to an unreachable session hits S1 again: the only exit (`closeStoppedCancel`) needs `delivery === "accepted"`.

### a2a758aa (seq 17)
- CONFIRMED (session file ~/.zigmini-gateway/omo-agent/sessions/zgw-work-1facce96...jsonl): the last ZGW_WORK_COMMAND envelope in the work session is command_seq 13 (entry line 2855, 2026-10-29T11:40:01Z); its admission ended with outcome `error` (line 2871). No envelope for seq 14-17 exists in that session.
- CONFIRMED: goal-continuation parked at 2026-10-29T12:19Z (lines 3331-3342); session-lifecycle `waiting_human` since 15:41:46Z, then `held` since 2026-11-02T11:27Z; the session is resumed (held) on each gateway restart (last 2026-11-04T01:43Z).
- CONFIRMED (patch-notes 282): store status submitted, latest seq 17, updated 2026-10-29T12:40:43Z.
- GUESS: seq 17 (an `instruct`, because it reset status to submitted) is `pending` after an admission failure (S1) or was delivered to a parked/held session that never admitted it. The store row was not read (production DB rule); only the work session file and code were read.

## Decisions (후락이형님, 2026-11-04, inbox answers)
- D-1 Time limit: none. "gc같은 역할의 프로세스가 이걸 처리하는 방향으로 잡아라, 시간 제한 두는건 언젠가 또 문제가 된다."
- D-2 Terminal state: existing `failed` + reason (no new status, no schema change).
- D-3 Closing: "gc 역할이 판단 가능한건 근거 기록해두고 상태 처리하고, 판단 모호한건 사용자 컨펌".
- D-4 Existing leftovers: "내가 말한 gc 구현하여 적용" - the same GC runs on them; no separate migration script.

## Scope
### Affected user and ideal state
**Affected user:** the operator (web/app status board, inbox), main (work list, notifications, session rotation), the work watcher.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | A work with decidable evidence (D1 cancel unreachable, D2 session closed) is stored as cancelled/failed with a `gc_*` reason, a recorded evidence observation, and no unsettled command. | No card or "running" without a living cause. |
| IS-2 | A work with ambiguous evidence stays unfinished and main gets exactly one requiresUserAction alert per (work, latest seq, class). | Operator confirms; no wrong closure, no alert spam. |
| IS-3 | No closure happens without fresh evidence from the current OMO generation, or while streaming, children > 0, open decisions > 0, or a dispatch is in flight. | Never close a living work. |
| IS-4 | Watcher state equals store reality: an admission-failed pending command is not shown as running. | Board, list and rotation agree (bug 72 precedent). |
| IS-5 | After a restart, GC re-evaluates every unfinished work from evidence; closed works stay closed and dismissed cards do not return. | Root of bug 282. |
| IS-6 | No time-based rule decides closure. | D-1. |
| IS-7 | A new `instruct` on a GC-closed work reopens it as submitted (existing E-IN-2). | Closure is recoverable. |
| GAP-1 | S1/S2/S3/S6 have no exit. | IS-1, IS-2. |
| GAP-2 | Watcher shows S1 as running forever. | IS-4. |
| GAP-3 | Restart reconcile never closes anything. | IS-5. |
| GAP-4 | No user-visible label for GC reasons (web/app). | IS-1. |
| GAP-5 | Docs, CHANGELOG, patch note 282 do not describe this. | Project rules. |

### State transition table (normative)
Review round 1 facts (CONFIRMED, code/tests): `open_session` creates a missing session file (src/work.ts:484 "first creation"), so a missing file is not proof of loss. `OmoCommandError` refusals such as `host_memory_pressure` (with `retry_after_ms`) and `session_closing` are retryable and must keep the work submitted (test/unit/work.test.ts:593-608, 1043-1089). Therefore no admission/rejection error alone is decidable; only explicit lifecycle evidence or an explicit cancel intent is.

Inputs per work (`GcEvidence`): store status; latest command {kind, delivery, error, seq, id}; `omoReady`; `evaluatedAfterDispatch` (true only when GC runs after this generation's dispatch for the work settled, see triggers); session: `readable` (get_state ok this generation; carries `stateReadAt`; "idle" below means `isStreaming === false` from a get_state with `stateReadAt` later than the latest command's `acceptedAt` (or `createdAt` if not accepted) - a state read before the latest acceptance never counts, so a just-accepted command is always `keep`) | `refused` (open_session/get_state failed this generation; carries `retryable` = error has `retry_after_ms` or code in {`host_memory_pressure`,`session_closing`}) | `unread`; `isStreaming`; latest command present in session queue or user entries (`matches`); binding event this generation `closed` (session_closed with reason not in {handoff_parked, generation_ended} and not synthesized by src/omo/generations.ts slot removal/drain, src/omo/generations.ts:181-187, 306, 358) | none; `parked`/handoff_parked is NOT evidence (docs/task-routing-design.md:238: parked is not failure, reopened on next command); active children; unresolved decisions; dispatch in flight (`flights.has`).

Guards G (all must hold, else verdict `keep`): G1 omoReady; G2 `evaluatedAfterDispatch`; G3 isStreaming !== true; G4 children == 0; G5 unresolved decisions == 0; G6 no flight; G7 status not terminal and not waiting_input; G8 session not `refused` with `retryable` (retryable refusal -> keep, existing retry paths own it).

| # | Condition (after guards) | Verdict | Stored |
| --- | --- | --- | --- |
| D1 | latest kind `cancel`, delivery not `accepted`, and (session `readable` and idle, or session `refused` non-retryable, or binding event `closed`) | close | cancelled / `gc_cancel_unreachable` |
| D2 | binding event `closed` (not handoff_parked), no report on latest seq, and latest is not an accepted `cancel` (that case: close cancelled / `gc_cancel_unreachable`) | close | failed / `gc_session_closed` |
| A1 | latest `pending` with an admission error recorded in this generation, or `unknown`, and command absent from session evidence | confirm | unchanged + alert `gc_confirm_undelivered` |
| A4 | latest `pending` without error, blocked behind an earlier `unknown` command (src/work.ts:417; test/unit/work.test.ts:671) that is absent from session evidence | confirm | unchanged + alert `gc_confirm_undelivered` |
| A2 | latest `accepted` and kind not `cancel` (accepted cancels belong to cancel_stopped), session idle, no report on latest seq | confirm | unchanged + alert `gc_confirm_no_report` |
| A3 | session `refused` non-retryable, or latest `rejected` | confirm | unchanged + alert `gc_confirm_unreachable` |
| K | otherwise | keep | unchanged |

Row order: D1, D2, A3, A1, A4, A2, K. Evidence freshness extras: `refused`/`admissionFailed` entries are deleted when `ensure` binds a session; after a `closed` event G3 ignores any `lastState` read before that event; G4 treats `children === null` (unknown, e.g. right after restart) as "not zero" -> keep for close rows, but allows confirm rows A1/A4 (alerts are harmless). Existing `cancel_stopped` (E-OUT-4) stays. a2a758aa-type leftovers land in A1, A3 or A4 (confirm; which one is GUESS until the store row is seen through the gateway); the operator's cancel then closes them by D1 even though the parked/held session never admits the cancel.

Closure settles commands: `closeByGc` sets every `pending`/`sending`/`unknown` command of the work to `rejected` with error `gc_<reason>` in the same transaction, so onStatus never re-reconciles/re-sends it (src/work.ts:758-761) and a later `instruct` is not refused with `prior_command_unknown` (src/work.ts:343, 356).

Confirm outcomes (through main, ask_user_question): `cancel` -> D1 or cancel_stopped closes; new `instruct` -> allowed by router (A1 `unknown` case: the confirm alert text tells main to send `cancel` first if `prior_command_unknown` is returned; the router guard is NOT changed).

Triggers (no timers): (T1) `dispatch` `finally`, after the flight is removed (src/work.ts:401-407) - covers restart re-dispatch, admission failure and receipt rejection, and sets `evaluatedAfterDispatch`; (T2) onStatus("ready") per work: after `reconcile` call `schedule` as today, and in its `catch` branch record session `refused` and call `schedule` too, so T1 still runs; (T3) `agent_settled` reconcile completion -> `schedule` (dispatch with no pending command returns immediately and runs T1); (T4) session_closed/session_parked handlers -> `schedule`. GC itself never sends a command. Fresh read for cancels: in T1, when the latest command is a `cancel` that is not `accepted`, GC first awaits `this.reconcile(workId)` (fresh get_state, and acceptance if the cancel appears in the queue/entries) and then classifies; a reconcile error records session `refused` with its retryable flag. Lifecycle freshness: a `closed` event counts only if it was observed after the latest command's `createdAt`, and the work's `lifecycle` entry is deleted whenever `ensure` binds a session for it (src/work.ts:489-495).

### Must have
- Pure classifier + guard function with the table above; one store method that closes atomically with an expected latest seq and settles unsettled commands.
- GC confirm alerts carry `details.source = "watcher"` and `details.gc = true` so `isWatchAlert` (src/work-watch.ts:138-140) excludes them from the work's own reports.
- Evidence observation per closure: `work_updates` kind observation, sourceKey `gc:<reason>:<commandId>`, details `{status, previousStatus, previousReason, evidence}`.
- Alert dedupe key `gc:<class>:<commandId>` via `recordWatchAlert` (returns null on duplicate).
- Watcher: S1 shown as `unknown` reason `command_admission_failed`; terminal `gc_*` shows a note label.
- ko/en labels for every gc reason in the existing server text dictionaries.

### Must NOT have (guardrails)
- No setTimeout/interval/age threshold in GC logic (IS-6).
- No automatic resend/replay of any command.
- No DB schema change, no new WorkStatus value, no Android code change unless the app cannot show the server note (verify, do not assume).
- No change to production DB, gateway, engine, or a2a758aa during implementation or tests.
- No new decision type in the inbox; confirmation goes through main.

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: TDD. bun test. Each todo first adds a test that fails on f879c958 behavior, then makes it pass.
- Commands (clean env per project rules): `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`; mutation: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation` with a fresh random seed.
- Mutation share: at least 20% of new test cases are mutation-guard tests (seeded random code mutants of src/work-gc.ts and `Store.closeByGc`), recorded in `.omo/evidence/submitted-work-gc/mutation.md` (seed, mutants, survivors, equivalent list with reasons). Not in CI.
- Evidence: `.omo/evidence/submitted-work-gc/task-<N>.md`; home paths as `~`; security check runs inside test:all.
- Tests never use ~/.zigmini; isolated temp ZIGMINI_HOME/ZGW_HOME and ZGW_PORT; all spawned gateway/bridge/OMO processes and temp dirs are stopped/moved to Trash on success, failure and abort.

## Execution strategy
### Parallel execution waves
- Wave 1: 1, 2, 3 (independent files).
- Wave 2: 4 (wiring, needs 1-2), 5 (labels/watcher, needs 1, 3).
- Wave 3: 6 (contract restart), 7 (mutation), 8 (docs).
- Final: F1-F4.

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | - | 4, 5, 7 | 2, 3 |
| 2 | - | 4, 7 | 1, 3 |
| 3 | - | 5 | 1, 2 |
| 4 | 1, 2 | 6 | 5 |
| 5 | 1, 3 | 6 | 4 |
| 6 | 4, 5 | F* | 7, 8 |
| 7 | 1, 2 | F* | 6, 8 |
| 8 | 4, 5 | F* | 6, 7 |

## Todos
> Implementation + Test = ONE todo. Never separate.
<!-- APPEND TASK BATCHES BELOW THIS LINE WITH edit/apply_patch - never rewrite the headers above. -->
- [ ] 1. Pure GC classifier with guards (src/work-gc.ts)
  Recommended task executor category: deep-low
  What to do / Must NOT do: Create `src/work-gc.ts` exporting `type GcEvidence`, `type GcVerdict = {kind:"keep"} | {kind:"close", status:"failed"|"cancelled", reason:GcReason, evidence:Record<string,unknown>} | {kind:"confirm", reason:GcConfirmReason, evidence:Record<string,unknown>}` and `classify(e: GcEvidence): GcVerdict` implementing guards G1-G8 then rows in the order D1, D2, A3, A1, A2, K exactly as the table. No clock input at all. Must NOT import store or OMO client.
  Closes: GAP-1
  Parallelization: Wave 1 | Blocked by: - | Blocks: 4, 5, 7
  References: this plan "State transition table"; src/work-watch.ts:160-240 (judge style); src/store.ts:173 (WorkStatus).
  Acceptance criteria: `bun test test/unit/work-gc.test.ts` - one case per table row, one per guard (each guard alone flips a close/confirm into keep), retryable refusal (`host_memory_pressure`, `session_closing`) returns keep, row-order case (cancel + closed -> D1). Fails before (module missing), passes after.
  QA scenarios: happy - cancel not accepted on idle readable session returns close cancelled/gc_cancel_unreachable; failure - same evidence with isStreaming true returns keep. Tool: bun test. Evidence .omo/evidence/submitted-work-gc/task-1.md
  Commit: Y | feat(work): add evidence-only GC classifier for unfinished works (bug 282)

- [ ] 2. Store.closeByGc atomic closure with evidence observation
  Recommended task executor category: deep-low
  What to do / Must NOT do: Add `closeByGc(workId, expectedSeq, status: "failed"|"cancelled", reason: string, evidence: Record<string,unknown>): WorkItem | null` in src/store.ts next to `closeStoppedCancel` (1528-1550), same transaction pattern: return null if work missing, terminal, waiting_input, latest command seq != expectedSeq, or unresolved decisions > 0; else set every `pending`/`sending`/`unknown` command of the work to delivery `rejected` with error `gc_<reason>` (direct UPDATE inside this transaction; do not route through setWorkCommandDelivery if its receipt rules forbid unknown->rejected), insert observation (sourceKey `gc:<reason>:<latestCommandId>`, kind observation, commandSeq expectedSeq, details {status, previousStatus, previousReason, evidence, settledCommandIds}) and update status/status_reason. Must NOT write a terminal `work_updates` kind (so a later terminal report on a newer seq still applies) and must NOT touch decisions.
  Closes: GAP-1
  Parallelization: Wave 1 | Blocked by: - | Blocks: 4, 7
  References: src/store.ts:1508-1550, 1649-1660 (instruct reopens), 1744-1752.
  Acceptance criteria: unit tests in test/unit (new file `work-gc-store.test.ts`, isolated temp DB like neighbouring store tests): closes with matching seq; null on stale seq; null with open decision; observation recorded once; unsettled commands become rejected/gc_*; no command left pending/sending/unknown.
  QA scenarios: happy - work with unknown cancel closes to cancelled/gc_cancel_unreachable with observation and settled command; failure - expectedSeq stale returns null, row unchanged. Evidence .omo/evidence/submitted-work-gc/task-2.md
  Commit: Y | feat(store): add closeByGc for evidence-based work closure (bug 282)

- [ ] 3. Watcher alignment for admission-failed and GC-closed works
  Recommended task executor category: deep-low
  What to do / Must NOT do: In src/work-watch.ts `judge`, ABOVE the `live.streaming === null` runtime_unknown return (line 187; `newLive` starts with streaming null, :89-90) and after the decision/no_command checks, return `{state:"unknown", reason:"command_admission_failed", note, since, next: Infinity}` when latest delivery is `pending` and `command.error` is non-null. In `storeState`/terminal branch, add a note for `work.statusReason` starting with `gc_` using new NOTE keys. Must NOT add timers or change existing reasons.
  Closes: GAP-2, GAP-4
  Parallelization: Wave 1 | Blocked by: - | Blocks: 5
  References: src/work-watch.ts:160-240, NOTE_* say() keys used there and their dictionary file (grep `NOTE_CANCEL_STOPPED`).
  Acceptance criteria: test in the existing work-watch unit test file: pending+error with `streaming: null` live (restart case) and with stopped live -> unknown/command_admission_failed (fails before: running); failed/gc_* shows note; a GC alert (`details.source="watcher"`, `gc:true`) is not treated as a work report (A2 work still reaches `stopped_without_report`/request_status).
  QA scenarios: happy - verdict unknown; failure - pending without error still running/command_sending. Evidence .omo/evidence/submitted-work-gc/task-3.md
  Commit: Y | fix(watch): stop showing admission-failed commands as running (bug 282)

- [ ] 4. Wire GC into WorkRouter event points
  Recommended task executor category: deep-low
  What to do / Must NOT do: In src/work.ts add private `collect(workId)` building GcEvidence from store + binding + last get_state + flights + `options.children` source used by watcher, and `gc(workId)`: classify; on close call `store.closeByGc` then `options.onUpdate?.(this.work(workId))` and `notify`; on confirm call `store.recordWatchAlert(workId, {sourceKey:`gc:${reason}:${commandId}`, commandSeq, summary, details:{...evidence, source:"watcher", gc:true, requiresUserAction:true}})` and `onUpdate` only when it returns non-null (as src/work.ts:682-684). Children count: add an optional `children?: (workId) => number` option to WorkRouter wired in src/main.ts from the same source the watcher's `live.children` uses (grep `children` in src/work-watch.ts and src/main.ts). Triggers exactly T1-T4 of the table section: `gc` runs only in `dispatch`'s `finally` after the flight is deleted; T2-T4 call `schedule`. Per-generation Maps (cleared when `generation` changes): `refused` (error + retryable flag, set in the admission catch src/work.ts:420-426 and in onStatus's reconcile catch), `admissionFailed`, `lifecycle` (closed/parked from onEvent), `lastState` (get_state result from readEvidence). Must NOT add timers, must NOT resend, must NOT change `prior_command_unknown` guard.
  Closes: GAP-1, GAP-3
  Parallelization: Wave 2 | Blocked by: 1, 2 | Blocks: 6
  References: src/work.ts:401-470 (transmit), 597-648 (readEvidence), onEvent session branches, 715-778 (onStatus).
  Acceptance criteria: unit tests with the existing fake OMO used by work router unit tests (test/unit/work.test.ts style): (a) existing tests :593-608 and :1043-1089 still pass unchanged (retryable refusals keep submitted); (b) restart with latest `unknown` command absent from an idle session -> one `gc_confirm_undelivered` alert, second restart no new alert; (c) restart with pending command that the restart dispatch delivers -> no alert; (d) through `router.request`: after (b), `cancel` -> work cancelled/gc_cancel_unreachable even if the fake session never admits it, then a new `instruct` -> accepted and work submitted (IS-7); (e) `session_closed` without report -> failed/gc_session_closed and no command left unsettled; another restart sends nothing; (f) idle session (FakeOmo streaming false) receives an instruct -> T1 after acceptance emits no alert (state read precedes acceptedAt); (g) `handoff_parked` / synthetic generation `session_closed` on an idle unfinished work -> no alert, no closure; (h) a later agent_settled reconcile (state read after acceptedAt, idle, no report) -> exactly one `gc_confirm_no_report`; (i) after (e), a new instruct in the same generation reopens the session, is accepted, stays submitted and is NOT closed by D2. Fake behaviour for (d): bound work, FakeOmo `promptError` set to a non-OmoCommandError (cancel delivery `unknown`), get_state streaming false -> T1 reconcile reads fresh idle state -> cancelled/gc_cancel_unreachable; variant with OmoCommandError non-retryable (`rejected`) gives the same result.
  QA scenarios: happy - (d) closes and main update fires once; failure - children active keeps and emits nothing. Evidence .omo/evidence/submitted-work-gc/task-4.md
  Commit: Y | feat(work): run evidence GC on reconcile and session events (bug 282)

- [ ] 5. User-visible labels (web/app, ko/en)
  Recommended task executor category: quick
  What to do / Must NOT do: Add ko/en strings for reasons gc_session_closed, gc_cancel_unreachable, command_admission_failed and alert summaries gc_confirm_undelivered, gc_confirm_no_report, gc_confirm_unreachable (each summary tells main to ask the operator and lists: cancel, or new instruct; send cancel first if prior_command_unknown is returned) to the server text dictionaries used by work-watch notes. Natural polite Korean and natural English. Check the web status board and Android render the server `note` without code change; if Android needs a change, record it as a finding instead of editing.
  Closes: GAP-4
  Parallelization: Wave 2 | Blocked by: 1, 3 | Blocks: 6
  References: dictionary file of NOTE_CANCEL_STOPPED; existing i18n tests (test/unit/server-text*.test.ts).
  Acceptance criteria: `tsc --noEmit` and test:all pass with new keys.
  QA scenarios: happy - key exists in ko and en; failure - a missing en key fails `tsc --noEmit` (Text = Record<Language,string>), part of test:all. Evidence .omo/evidence/submitted-work-gc/task-5.md
  Commit: Y | feat(i18n): label GC work reasons (bug 282)

- [ ] 6. Restart contract test: leftover submitted work is collected
  Recommended task executor category: deep-low
  What to do / Must NOT do: New `test/contract/submitted-work-gc.contract.test.ts` reusing the harness of test/contract/update-restart-continuity.contract.test.ts (isolated home, ZGW_PORT). Scenario A (bug 282 reproduction): seed the isolated DB before start with a work whose idle session exists and whose latest instruct is `unknown` and absent from the session -> restart -> work not closed (restart reconcile may move it to unknown/runtime_not_running), exactly one requiresUserAction GC alert; then `cancel` via the real work API (real OMO ACKs it, so it is accepted) with a short `ZGW_WATCH_SETTLE_MS` -> cancelled/cancel_stopped via the existing path; dismiss the card; restart twice -> status stays cancelled, card does not return, no command re-sent. Scenario B: same seed but latest command `pending` without error -> restart delivers it -> no GC alert. Scenario C: streaming work -> untouched across restart. Wait on exact events (work update frame), never fixed sleeps. Clean all processes/dirs in finally.
  Closes: GAP-3
  Parallelization: Wave 3 | Blocked by: 4, 5 | Blocks: F*
  References: test/contract/update-restart-continuity.contract.test.ts; src/work-status.ts:150-160, 238-249.
  Acceptance criteria: A fails on f879c958 at the alert step (no GC alert), passes after; B and C pass after. D1/D2 closure proof lives in todo 4 (d)/(e).
  QA scenarios: happy A; failure C (must not close). Evidence .omo/evidence/submitted-work-gc/task-6.md
  Commit: Y | test(contract): restart GC of leftover submitted works (bug 282)

- [ ] 7. Mutation guards for classifier and closeByGc
  Recommended task executor category: deep-low
  What to do / Must NOT do: Add `test/mutation/work-gc.test.ts` in the scripts/mutation-run.ts framework: each run picks a fresh random seed, generates a bounded number of code mutants (comparison flip, condition negation, statement removal, return change) in src/work-gc.ts and `closeByGc`, runs the guard tests, fails on any survivor. Mark >= 20% of all new test cases (todos 1-6) as mutation guards. Equivalent mutants only with a concrete reason. Must NOT raise per-mutant limits.
  Closes: GAP-1 (proof)
  Parallelization: Wave 3 | Blocked by: 1, 2 | Blocks: F*
  References: scripts/mutation-run.ts; an existing test/mutation/*.test.ts as template.
  Acceptance criteria: `bun run test:mutation` passes with zero survivors; seed/mutants/survivors written to .omo/evidence/submitted-work-gc/mutation.md; rerun with the same seed reproduces.
  QA scenarios: happy - all killed; failure - deliberately weakened guard test lets a mutant survive and the run fails. Evidence .omo/evidence/submitted-work-gc/mutation.md
  Commit: Y | test(mutation): guard work GC classifier (bug 282)

- [ ] 8. Docs, CHANGELOG, patch note 282
  Recommended task executor category: writing
  What to do / Must NOT do: Describe GC behaviour (closure reasons, confirmation via main, no time limit) in docs/operator.md and docs/operator.ko.md in the same commit; update docs/task-routing-design.md:238 (unexpected session_closed now closes as failed/gc_session_closed; parked unchanged); CHANGELOG.md Unreleased entry; docs/patch-notes-next.md bug 282 status "수정 완료·배포 대기" with commits. Orchestrator owns CHANGELOG/patch-notes edits (not sub-task worktrees).
  Closes: GAP-5
  Parallelization: Wave 3 | Blocked by: 4, 5 | Blocks: F*
  References: docs/operator.md work status section; docs/patch-notes-next.md:169-177.
  Acceptance criteria: test:all (manual/doc contract tests and security check) passes.
  QA scenarios: happy - both language files updated; failure - only one updated is rejected in review. Evidence .omo/evidence/submitted-work-gc/task-8.md
  Commit: Y | docs: explain evidence GC for unfinished works (bug 282)

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [ ] F1. Plan compliance audit
- [ ] F2. Code quality review
- [ ] F3. Real manual QA (isolated gateway: scenarios A-C via real API and status board; Aside CLI first, then BrowserSkill, then owned headless Chrome with --mute-audio)
- [ ] F4. Ideal-state fidelity

## Commit strategy
One commit per todo on a `fix/bug282-work-gc` branch from latest dev, author owen-ever <215776236+owen-ever@users.noreply.github.com>, no Co-authored-by. Before dev merge: merge latest dev, run test:all and test:mutation (fresh seed) in clean env. dev merge only when the operator decides the bundle; no PR/npm/production update without separate permission.

## Success criteria
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1, 2, 4 | task 4 (d), (e) | task-4.md |
| IS-2 | 1, 4 | task 4 (b), (c), (f), (g), (h); contract A alert step, B | task-4.md, task-6.md |
| IS-3 | 1, 2 | guard cases; contract C | task-1.md, task-6.md |
| IS-4 | 3 | task 3 happy | task-3.md |
| IS-5 | 4, 6 | contract A second restart | task-6.md |
| IS-6 | 1, 7 | classifier has no clock input; mutation | task-1.md, mutation.md |
| IS-7 | 2, 4 | task 4 (d) new instruct after GC cancel; task 4 (i) | task-4.md |
