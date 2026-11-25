# 버그 387 재발 조사: 작업 8a5b5044의 "명령이 닿지 못함"(A3, invalid_decision) 알림

- 조사 작업: 65439884 (2026-11-22 KST). 코드는 고치지 않았습니다.
- 기준 코드: origin/dev `534f6dd2`. 운영 설치본 1.1.3-beta와 1.2.0-beta의 해당 코드도 같은 내용입니다(`answer_consumed` 분기와 건너뛰기 목록 확인).
- 기록 위치: `docs/patch-notes-next.md` 버그 387의 "재발(2026-11-22)" 절, 버그 419의 "함께 생기는 문제" 절. 새 번호 424는 쓰지 않았습니다(같은 원인).

## 결론

| 구분 | 내용 | 근거 |
| --- | --- | --- |
| 확인됨 | 알림의 `session: refused / invalid_decision`은 명령 전달 실패가 아닙니다. 복구 읽기(`readEvidence`)가 세션에 남은 거부된 보고 한 건을 다시 적용하다 실패한 기록입니다. | 운영 로그 스택, 격리 재현 |
| 확인됨 | 그 보고는 2026-11-21 20:04:49 작업이 카드 172654ed를 `answer_consumed: true`로 닫으려 한 보고입니다(버그 419). 실시간 경로에서도 400 `invalid_decision`으로 거부됐습니다. | 작업 세션 기록 7051·7054줄, 운영 로그 48284줄 |
| 확인됨 | 실패 기록(`refused`)은 게이트웨이 시작 때의 재확인(`src/work.ts:1064-1068`)이 남겼습니다. 08:44:06 새 게이트웨이 프로세스가 뜨고, 08:44:20 시작 재확인이 같은 오류로 실패했고, 08:44:24 명령 71에 A3가 났습니다. | 운영 로그 51509·51574줄, housekeeping 54줄 |
| 확인됨 | 명령 72·73은 재시작 없이 A3가 났습니다. `refused`는 바인딩이 유지되는 동안 지워지지 않고, 새 명령을 보낼 때마다 전송 뒤 판정(`reconcileAfterDispatch`)이 그 값을 읽기 때문입니다. | 코드 흐름, 격리 재현 |
| 확인됨 | 20:04부터 08:44 사이 명령(55~70)에는 A3가 없었습니다. 그 사이 실패는 `agent_settled` 경로(`src/work.ts:996-1000`)에서만 났고, 이 경로는 로그만 남기고 `refused`를 넣지 않습니다. | 운영 로그(79건 중 앞부분), housekeeping, 격리 재현 |
| 확인됨 | 작업 0ff61019에는 이런 거부 보고 항목이 없습니다. 운영 로그의 복구 읽기 거부 79건은 모두 작업 8a5b5044의 카드 172654ed입니다. 오래된 세션, 읽은 위치, 저장 형식 10→14 이전은 필요 조건이 아닙니다(재현은 새 DB, 읽은 위치 null). | 운영 로그 집계, 격리 재현 |
| 추정 | 재시작 뒤 24시간 정체 검사(`src/work.ts:1205-1208`)도 같은 `refused`를 넣을 수 있습니다. 이번 사건에서는 쓰이지 않았습니다. | 코드 흐름만 |
| 모름 | main이 받은 알림 문구를 운영자가 어떻게 판단했는지. | - |

## 순서 (KST)

| 시각 | 사건 | 근거 |
| --- | --- | --- |
| 11-21 15:32:06 | 게이트웨이 시작(1.1.3-beta) | gateway.log 48155줄 |
| 11-21 20:04:25 | 운영자 "현재 상황 확인", 재확인 명령 54 | 버그 419 |
| 11-21 20:04:49 | 작업 보고(kind question, `answer_consumed: true`) 기록, HTTP 400 `invalid_decision` | 세션 기록 7051·7054줄 |
| 11-21 20:04 ~ 11-22 09:06 | 복구 읽기 79번 모두 `store.ts:4076`에서 `invalid_decision`(스택 `readEvidence` → `report` → `recordWorkUpdate`) | gateway.log 48284~52380줄 |
| 11-21 20:32:40 | 운영자가 카드 삭제(명령 59), 카드 closed / user_cancelled / follow_up_command | 세션 기록 7165~7177줄, gateway.log 52384~52411줄 |
| 11-22 08:36:27 | 명령 71 수락 | main 확인 |
| 11-22 08:44:06 | 새 게이트웨이 프로세스(1.2.0-beta) 시작 | gateway.log 51509줄 |
| 11-22 08:44:20 | 시작 재확인이 `invalid_decision`으로 실패 → `refuse()` | gateway.log 51574줄 |
| 11-22 08:44:24.560 | 명령 71 A3 알림 | housekeeping.jsonl 54줄 |
| 11-22 09:05:49.137 / .447 | 명령 72 수락 / A3 알림 | main 확인, housekeeping.jsonl 55줄 |
| 11-22 09:06:49.919 / 09:06:50.066 | 명령 73 수락 / A3 알림 | main 확인, housekeeping.jsonl 56줄 |

## 코드 흐름 (origin/dev 534f6dd2)

1. `src/work.ts:876` `readEvidence`가 읽은 위치 뒤의 세션 항목을 읽고, `zgw.work_report` 항목마다 `report()`를 부릅니다(`:907-918`).
2. `report()` → `Store.recordWorkUpdate`. 아직 기록되지 않은 보고라 `replaceDecisionFromReport`를 부릅니다(`src/store.ts:3505-3509`).
3. `answer_consumed` 분기에서 `consumableDialog(old)`가 거짓입니다(`src/store.ts:404-406`, `:4075-4076`). 카드의 `answerRoute`가 `live_response`가 아니기 때문입니다(처음엔 null, 삭제 뒤 follow_up_command). `DecisionStoreError("invalid_decision")`.
4. `readEvidence`의 건너뛰기 목록(`src/work.ts:914`)은 `WorkStoreError` 세 코드뿐입니다. 오류가 그대로 올라가고 읽은 위치(`:921`)는 그 항목 앞에 머뭅니다. 다음 읽기도 같은 항목에서 실패합니다.
5. 시작 재확인(`:1064-1068`)은 이 오류를 `refuse()`(`:1106-1111`)로 `refused`에 넣습니다. `OmoCommandError`가 아니라 `retryable: false`입니다.
6. `refused`는 새 바인딩(`:748`)과 연결 세대 변경(`clearEvidence`, `:1097`) 때만 지워집니다.
7. 새 명령마다 `dispatch` → `transmit`(accepted) → `reconcileAfterDispatch`(`:1144-1155`) → `collect`(`:1134` `session: refused`) → `classify` → A3(`src/housekeeping/reconcile/work.ts:112`). 열린 결정이 없어야 하므로(`:69`) 카드가 삭제된 뒤부터 A3가 납니다.
8. `applyVerdict`는 `recordWatchAlert`로 kind `failed` 알림만 남깁니다(`src/store.ts:3331-3340`). 명령 전달 상태와 작업 상태는 바꾸지 않습니다.

## 격리 재현

- 방법: origin/dev `534f6dd2`의 실제 `Store`와 `WorkRouter`를 임시 폴더 DB와 가짜 OMO로 돌렸습니다. 가짜 OMO 틀은 `test/unit/reconcile-work.guards.ts`의 `rig`와 같은 모양입니다. 운영 게이트웨이, 운영 DB, 브리지, 엔진은 쓰지 않았습니다. 게이트웨이 전체를 격리 포트로 띄우지는 않았습니다. 이 순서에는 실제 작업 모델이 거부될 보고를 쓰는 단계가 필요해서, 같은 항목을 가짜 세션에 넣는 방식이 더 정확하기 때문입니다.
- 실행: 무거운 명령 슬롯(test), 깨끗한 환경(`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`), `REPO=<worktree> bun run heavy test -- bun test <file>`. 종료 코드 0, 2 pass. 실행 전후 `~/.zigmini` 아래에 새 파일 없음(로그·데이터·슬롯 폴더 제외 확인).
- 결과: 거부 보고 항목이 있으면, 재시작 전 명령은 알림 없음 → 재시작 뒤 마지막 명령에 A3 → 재시작 없는 새 명령 두 개에도 A3(모두 `refused / false / invalid_decision`, 전달은 accepted). 같은 순서에서 항목이 없으면 A3가 없습니다.
- 시험 코드는 저장소 시험으로 커밋하지 않았습니다. 아래에 문서로만 남깁니다.

```ts
// Bug 424 reproduction (scratch, not committed). Run: REPO=<worktree> bun test <this file>
// Shape of work 8a5b5044: a zgw.work_report entry (kind question, answer_consumed:true) for an unanswered, expired
// recheck card stays in the work session. The store refuses it with invalid_decision on every read.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = process.env.REPO!;
const storeMod = await import(`${REPO}/src/store.ts`);
const workMod = await import(`${REPO}/src/work.ts`);

function rig(withBadEntry: boolean) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-bug424-"));
	const store = new storeMod.Store(dir);
	store.createConversation("main", "main");
	const mainPath = join(dir, "main.jsonl");
	store.setThread("main", mainPath);
	const { work, command: start } = store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: dir, sessionPath: join(dir, "work.jsonl"),
		requestKey: "start", sourceSessionPath: mainPath, payload: { instructions: "work" } });
	store.setWorkCommandDelivery(start.id, "accepted", { disposition: "started" });
	const entries: Record<string, unknown>[] = [];
	const errors: unknown[] = [];
	const prompts: string[] = [];
	const omo = {
		currentStatus: "ready",
		send() {},
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "list_sessions") return { sessions: [] };
			if (type === "open_session") return { sessionId: String(params.sessionPath), state: { pendingQuestions: [], sessionId: `durable:${String(params.sessionPath)}` } };
			if (type === "extension_request") return { tasks: [] };
			if (type === "get_entries") return { entries: [...entries] };
			if (type === "get_state") return { isStreaming: false };
			if (type === "prompt") { prompts.push(String(params.clientInputId ?? "")); return { disposition: "started" }; }
			return {};
		},
	};
	const router = new workMod.WorkRouter(store, omo, { sessionDir: dir, permissionPreset: "read-only", onPublished() {},
		onError: (e: unknown) => errors.push(e), children: () => 0 });
	// An unanswered git-guard style select card on the work, expired, put into review and rechecked (as 172654ed).
	let decision = store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: work.sessionPath,
		sourceRequestId: crypto.randomUUID(), sourceCommandSeq: 1, legacyActionId: null, method: "select", permission: false, required: true,
		payload: { title: "GIT_GUARD_BLOCKED commit", options: ["Proceed", "Stop"] }, bindingState: "expired", deadlineAt: null });
	decision = store.transitionDecision(decision.id, decision.revision, { status: "needs_review", reason: "context_changed" });
	const claim = store.claimDecision(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	const recheck = store.getWorkCommand(claim.operation!.data.commandId!)!;
	store.setWorkCommandDelivery(recheck.id, "accepted", { disposition: "started" });
	const bad = { id: "e-bad", type: "custom", customType: "zgw.work_report", data: {
		report_id: JSON.stringify([work.sessionPath, "toolu_bad"]), work_id: work.id, command_id: recheck.id, kind: "question",
		command_seq: recheck.seq, summary: "close the card",
		details: { replaces_decision_id: decision.id, submission_id: claim.operation!.data.request.submissionId, answer_consumed: true } } };
	const own = router as unknown as { reconciliations: Map<string, Promise<void>>; flights: Map<string, Promise<void>> };
	const drain = async () => {
		for (let i = 0; i < 4; i++) {
			await own.reconciliations.get(work.id)?.catch(() => undefined);
			await new Promise((r) => setImmediate(r));
			await own.flights.get(work.id)?.catch(() => undefined);
		}
	};
	const alerts = () => store.listWorkUpdates(work.id).filter((u: { details: Record<string, unknown> | null }) => u.details?.reconcile === true)
		.map((u: { commandSeq: number; details: Record<string, unknown> }) => ({ seq: u.commandSeq, row: u.details.row, session: u.details.session }));
	const instruct = async (text: string) => {
		const c = store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: mainPath, payload: { instructions: text } });
		await router.dispatch(work.id);
		await drain();
		return store.getWorkCommand(c.id)!;
	};
	const restart = async () => { await router.onStatus("disconnected"); await router.onStatus("ready"); await drain(); };
	const addBad = () => { if (withBadEntry) entries.push(bad); };
	const cleanup = () => { router.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, router, work, entries, errors, prompts, drain, alerts, instruct, restart, addBad, cleanup, decision };
}

const codes = (errors: unknown[]) => errors.map((e) => (e as { code?: string }).code ?? String(e));

for (const withBadEntry of [true, false]) {
	test(`bug 424 sequence (refused report entry in session: ${withBadEntry})`, async () => {
		const t = rig(withBadEntry);
		try {
			// First gateway start: the session has no refused report yet (as at 2026-11-21 15:32 KST).
			await t.router.onStatus("ready");
			await t.drain();
			expect(t.alerts()).toEqual([]);
			// The worker writes the refused answer_consumed report (2026-11-21 20:04 KST); the next settle re-reads it.
			t.addBad();
			const cursorBefore = t.store.workEntryCursor(t.work.id);
			t.router.onEvent({ sessionId: t.work.sessionPath, type: "agent_settled", reason: "stop" } as never);
			await t.drain();
			// The operator deletes the card from the inbox (command 59 shape): closed, user_cancelled, follow_up_command.
			const open = t.store.getDecision(t.decision.id);
			const reviewed = open.status === "needs_review" ? open
				: t.store.transitionDecision(open.id, open.revision, { status: "needs_review", reason: "context_changed" });
			t.store.dismissDecision(reviewed.id, reviewed.revision);
			await t.router.dispatch(t.work.id);
			await t.drain();
			expect([t.store.getDecision(t.decision.id).status, t.store.getDecision(t.decision.id).reason, t.store.unresolvedWorkDecisions(t.work.id)])
				.toEqual(["closed", "user_cancelled", 0]);
			// Commands with no restart in between (seq 55..70 shape): accepted, no alert.
			const a = await t.instruct("before restart");
			expect(a.delivery).toBe("accepted");
			expect(t.alerts()).toEqual([]);
			// Gateway restart (2026-11-22 08:44 KST): the startup read throws and sets the refusal.
			await t.restart();
			const afterRestart = t.alerts();
			// Commands with no restart (seq 72, 73 shape): accepted and started, yet an A3 "did not reach" alert at once.
			const b = await t.instruct("merge notice");
			const c = await t.instruct("resume");
			console.log(JSON.stringify({ withBadEntry, errors: codes(t.errors), cursorBefore, cursorAfter: t.store.workEntryCursor(t.work.id),
				afterRestart, final: t.alerts(), deliveries: [a.delivery, b.delivery, c.delivery],
				decision: t.store.getDecision(t.decision.id).status, prompts: t.prompts.length }));
			expect([b.delivery, c.delivery]).toEqual(["accepted", "accepted"]);
			if (withBadEntry) {
				expect(afterRestart.map((x: { row: string }) => x.row)).toEqual(["A3"]);
				expect(t.alerts().map((x: { seq: number; row: string; session: unknown }) => [x.seq, x.row, x.session]))
					.toEqual([[a.seq, "A3", { kind: "refused", retryable: false, error: "invalid_decision" }],
						[b.seq, "A3", { kind: "refused", retryable: false, error: "invalid_decision" }],
						[c.seq, "A3", { kind: "refused", retryable: false, error: "invalid_decision" }]]);
				expect(codes(t.errors).every((code) => code === "invalid_decision")).toBe(true);
				expect(t.errors.length).toBeGreaterThanOrEqual(2);
			} else {
				// The fake worker never reports, so the restart read may raise A2 (no report) for seq 4; never A3.
				expect(t.alerts().filter((x: { row: string }) => x.row === "A3")).toEqual([]);
				expect(t.alerts().filter((x: { seq: number }) => x.seq === b.seq || x.seq === c.seq)).toEqual([]);
				expect(t.errors).toEqual([]);
			}
		} finally {
			t.cleanup();
		}
	});
}
```

실행 출력:

```text
$ bun host/heavy-slot.ts run test -- bun test "~/Documents/zigmini-output/tmp/bug424-65439884/repro-bug424.test.ts"
bun test v1.4.2 (744846f84)

../../Documents/zigmini-output/tmp/bug424-65439884/repro-bug424.test.ts:
{"withBadEntry":true,"errors":["invalid_decision","invalid_decision"],"cursorBefore":null,"cursorAfter":null,"afterRestart":[{"seq":4,"row":"A3","session":{"kind":"refused","retryable":false,"error":"invalid_decision"}}],"final":[{"seq":4,"row":"A3","session":{"kind":"refused","retryable":false,"error":"invalid_decision"}},{"seq":5,"row":"A3","session":{"kind":"refused","retryable":false,"error":"invalid_decision"}},{"seq":6,"row":"A3","session":{"kind":"refused","retryable":false,"error":"invalid_decision"}}],"deliveries":["accepted","accepted","accepted"],"decision":"closed","prompts":4}
(pass) bug 424 sequence (refused report entry in session: true) [20.95ms]
{"withBadEntry":false,"errors":[],"cursorBefore":null,"cursorAfter":null,"afterRestart":[],"final":[],"deliveries":["accepted","accepted","accepted"],"decision":"closed","prompts":4}
(pass) bug 424 sequence (refused report entry in session: false) [10.94ms]

 2 pass
 0 fail
 17 expect() calls
Ran 2 tests across 1 file. [50.00ms]
```
