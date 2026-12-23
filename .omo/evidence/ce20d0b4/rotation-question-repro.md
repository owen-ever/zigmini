# 버그 739 재현 기록: main 세션 교체와 열린 질문 카드

- 작업 ce20d0b4, 2026-12-23 KST. 대상 코드는 dev `6e42a0aea`입니다.
- 진짜 `Store`, `Hub`, `DecisionService`를 쓰고 엔진만 가짜로 두었습니다. 임시 홈과 임시 DB에서 돌렸습니다. 운영 게이트웨이, 운영 DB, 운영자의 카드는 쓰지 않았습니다.
- 줄마다 `status | bindingState | reason | allowedActions` 순서입니다. `resume`은 답을 고르는 동작이고, `recheck`는 "현재 상황 확인"입니다.
- 실행: 아래 스크립트를 임시 폴더에 `repro.ts`로 두고, `WT`(저장소 경로), `SCRATCH`(임시 폴더), `ZIGMINI_HOME`과 `ZGW_HOME`(빈 임시 폴더)을 주고 `bun run repro.ts`를 부릅니다.

## 1. 지금 코드의 결과

```text
## 0 baseline: no rotation
asked       pending | closed | main_released | resume+recheck
resume      OK submitted | closed | command_pending |
to main     [["answer",{"answers":{"deploy":{"selected":["Ship"]}}}]]
## 1 rotation: size
asked       pending | closed | main_released | resume+recheck
memo line   - <id>: Deploy (pending)
moved       thread changed: true | card session unchanged: true
stored now  pending | closed | main_released | owner_unknown writes so far: 0
after chat  needs_review | closed | owner_unknown | recheck
first cause review (src/decisions.ts:712:14) <- refresh (src/decisions.ts:736:11) <- <anonymous> (src/hub.ts:2066:20) <- sendText (src/hub.ts:2089:9) <- repro.ts
resume      REFUSED decision_conflict
answer      REFUSED decision_conflict
chat card   false
## 1 rotation: compactions
asked       pending | closed | main_released | resume+recheck
memo line   - <id>: Deploy (pending)
moved       thread changed: true | card session unchanged: true
stored now  pending | closed | main_released | owner_unknown writes so far: 0
after chat  needs_review | closed | owner_unknown | recheck
first cause review (src/decisions.ts:712:14) <- refresh (src/decisions.ts:736:11) <- <anonymous> (src/hub.ts:2066:20) <- sendText (src/hub.ts:2089:9) <- repro.ts
resume      REFUSED decision_conflict
answer      REFUSED decision_conflict
chat card   false
## 1 rotation: age
asked       pending | closed | main_released | resume+recheck
memo line   - <id>: Deploy (pending)
moved       thread changed: true | card session unchanged: true
stored now  pending | closed | main_released | owner_unknown writes so far: 0
after chat  needs_review | closed | owner_unknown | recheck
first cause review (src/decisions.ts:712:14) <- refresh (src/decisions.ts:736:11) <- <anonymous> (src/hub.ts:2066:20) <- sendText (src/hub.ts:2089:9) <- repro.ts
resume      REFUSED decision_conflict
answer      REFUSED decision_conflict
chat card   false
## 1 rotation: manual
asked       pending | closed | main_released | resume+recheck
memo line   - <id>: Deploy (pending)
moved       thread changed: true | card session unchanged: true
stored now  pending | closed | main_released | owner_unknown writes so far: 0
after chat  needs_review | closed | owner_unknown | recheck
first cause review (src/decisions.ts:712:14) <- refresh (src/decisions.ts:736:11) <- <anonymous> (src/hub.ts:2066:20) <- sendText (src/hub.ts:2089:9) <- repro.ts
resume      REFUSED decision_conflict
answer      REFUSED decision_conflict
chat card   false
## 1 rotation: manual_force
asked       pending | closed | main_released | resume+recheck
memo line   - <id>: Deploy (pending)
moved       thread changed: true | card session unchanged: true
stored now  pending | closed | main_released | owner_unknown writes so far: 0
after chat  needs_review | closed | owner_unknown | recheck
first cause review (src/decisions.ts:712:14) <- refresh (src/decisions.ts:736:11) <- <anonymous> (src/hub.ts:2066:20) <- sendText (src/hub.ts:2089:9) <- repro.ts
resume      REFUSED decision_conflict
answer      REFUSED decision_conflict
chat card   false
## 1 rotation: compaction_failed
asked       pending | closed | main_released | resume+recheck
memo line   - <id>: Deploy (pending)
moved       thread changed: true | card session unchanged: true
stored now  pending | closed | main_released | owner_unknown writes so far: 0
after chat  needs_review | closed | owner_unknown | recheck
first cause review (src/decisions.ts:712:14) <- refresh (src/decisions.ts:736:11) <- <anonymous> (src/hub.ts:2066:20) <- sendText (src/hub.ts:2089:9) <- repro.ts
resume      REFUSED decision_conflict
answer      REFUSED decision_conflict
chat card   false
## 2 the real order of 2026-12-23: rotate, main asks again, recheck of the old card, report
old card    needs_review | closed | owner_unknown | recheck
new card    pending | closed | main_released | resume+recheck
recheck     OK submitted | closed | recheck_requested |
to main     {"keys":["decision_id","decision_operation","decision_revision","submission_id","method","question","instructions"],"operation":"recheck","response":null}
instruction Recheck the current question without resending an earlier answer. Report kind=question with details as a JSON object naming replaces_decision_id, submission_id and either replacement:{method,payload,required} or the replacement_decision_id of a newer question already asked. Do not complete work while required decisions are unresolved.
seq         new card sourceEventSeq < recheck mainInputSeq: true
link earlier new card  REFUSED invalid_decision
old card after refusal submitted | closed | recheck_requested |
send a replacement     OK replaced by another new card
open cards             2
## 3 same refusal without any rotation
old card    pending | closed | main_released | resume+recheck
recheck     OK submitted | closed | recheck_requested |
link card asked before the recheck REFUSED invalid_decision
link card asked after the recheck  OK
## 4 other cards over one size rotation
before main optional question   pending | live |  | answer
before main permission          pending | live |  | answer
before main select dialog       pending | live |  | answer
before work question            pending | live |  | answer
before work permission          pending | live |  | answer
after  main optional question   needs_review | expired | owner_unknown | recheck
after  main permission          needs_review | unknown | owner_unknown | recheck
after  main select dialog       needs_review | expired | owner_unknown | recheck
after  work question            pending | live |  | answer
after  work permission          pending | live |  | answer
## 5 after the recheck: no report, then delete
chat cards before 1
chat cards after  0 | needs_review | closed | owner_unknown | recheck
recheck           OK submitted | closed | recheck_requested |
no report, 1st    needs_review | closed | recheck_incomplete | recheck
no report, 2nd    needs_review | closed | owner_unknown | recheck
delete            closed | closed | user_cancelled |  | to main: cancel
```

## 2. 고칠 방향 1을 임시 사본에만 넣은 결과

임시 사본의 `decisionContextReason`에서, 엔진이 더 기다리지 않는 main 질문(허가 카드와 Git 보안검사 카드 제외)은 세션을 비교하지 않게 했습니다. 저장소 코드는 바꾸지 않았습니다.

```text
## 1 rotation: size
asked       pending | closed | main_released | resume+recheck
memo line   - <id>: Deploy (pending)
moved       thread changed: true | card session unchanged: true
stored now  pending | closed | main_released | owner_unknown writes so far: 0
after chat  pending | closed | main_released | resume+recheck
first cause none
resume      OK submitted | closed | command_pending |
answer      REFUSED decision_conflict
chat card   false
## 4 other cards over one size rotation
before main optional question   pending | live |  | answer
before main permission          pending | live |  | answer
before main select dialog       pending | live |  | answer
before work question            pending | live |  | answer
before work permission          pending | live |  | answer
after  main optional question   pending | expired | session_rotated | resume+recheck
after  main permission          needs_review | unknown | owner_unknown | recheck
after  main select dialog       pending | expired | session_rotated | resume+recheck
after  work question            pending | live |  | answer
after  work permission          pending | live |  | answer
## 6 patched copy: answer after rotation
card   pending | closed | main_released | resume+recheck
resume OK submitted | closed | command_pending |
to main [[true,"answer",{"answers":{"deploy":{"selected":["Ship"]}}}]]
prompt went to the new session: true
```

교체 이유 6가지 모두 "after chat"이 `pending | closed | main_released | resume+recheck`로 남았습니다.

## 3. 재현 스크립트

```ts
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
const wt = process.env.WT!, base = process.env.SCRATCH!;
const S = await import(wt + "/src/store.ts"), H = await import(wt + "/src/hub.ts"), A = await import(wt + "/src/approvals.ts"), D = await import(wt + "/src/decisions.ts");
class FakeOmo {
	n = 0; sessionPath = ""; sent: any[] = []; commands: any[] = [];
	async command(type: string, params: any = {}): Promise<any> {
		this.commands.push({ type, params });
		if (type === "open_session") { this.sessionPath = String(params.sessionPath); return { sessionId: "rpc-" + ++this.n, state: { sessionId: "native-1", isStreaming: false, pendingQuestions: [] } }; }
		if (type === "extension_request" && String(params.name).startsWith("zgw.continuity_readiness")) return { version: 1, status: "ready", reason: null, sessionId: "native-1", sessionPath: this.sessionPath, waiting: [], carry: { goal: null, todos: [], children: [], cut: { cells: [], terminals: [], monitors: [], tools: [], inProcess: [], other: [] }, unknown: [] } };
		if (type === "get_state") return { sessionId: "native-1", sessionFile: this.sessionPath, isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
		if (type === "list_sessions") return { sessions: [] };
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "get_commands") return { commands: [] };
		return {};
	}
	send(m: any) { this.sent.push(m); }
}
const chan = { channel: "web", adapter: "test" } as const;
const answers = { deploy: { selected: ["Ship"] } };
const tick = () => new Promise<void>((r) => setImmediate(r));
function rig() {
	const dir = mkdtempSync(join(base, "run-")); const sessions = join(dir, "sessions"); mkdirSync(sessions);
	const store = new S.Store(dir); const omo = new FakeOmo(); const events: any[] = []; const trace: string[] = [];
	const hub = new H.Hub(store, new A.DialogGate(60_000), { name: "fake", transcribe: async () => "" }, { cwd: "/work", sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko", rotation: {} }, (e: any) => { events.push(e); });
	const decisions = new D.DecisionService(store, { liveBinding: (d: any) => hub.decisionLiveBinding(d), sendLive: (d: any) => hub.sendDecisionLive(d), dispatchMain: (i: any) => hub.dispatchDecisionMain(i), dispatchWork: async () => {}, reconcile: (d: any) => hub.reconcileDecisionMain(d.ownerConv) }, () => {}, { onHistory: (e: any) => hub.publishStored(e) });
	const original = store.transitionDecision.bind(store);
	store.transitionDecision = (id: string, rev: number, next: any) => {
		if (next.reason === "owner_unknown") trace.push(new Error().stack!.split("\n").slice(2, 7).map((l) => l.trim().replace(/^at /, "").replace(/\(?\/.*\/src\//, "(src/")).join(" <- "));
		return original(id, rev, next);
	};
	hub.attachDecisions(decisions); hub.attachOmo(omo as never); hub.onOmoStatus("ready");
	store.setThread("main", join(sessions, "zgw-main-old.jsonl"));
	const sid = () => "rpc-" + omo.n; let q = 0;
	const ask = (extra: any = {}) => { const id = "q" + ++q; hub.onEvent({ type: "extension_ui_request", sessionId: sid(), id, method: "question", toolCallId: "tool-" + id, waitForAnswer: true, questions: [{ id: "deploy", header: "Deploy", question: "Deploy now?", options: [{ label: "Ship" }, { label: "Hold" }] }], ...extra }); return store.allDecisions().find((d: any) => d.sourceRequestId === id); };
	const view = (id: string) => { const d = decisions.info(store.getDecision(id)); return [d.status, d.bindingState, d.reason, d.allowedActions.join("+")].join(" | "); };
	const attempt = (id: string, req: any) => { try { const d = decisions.answer(id, { expectedRevision: store.getDecision(id).revision, submissionId: crypto.randomUUID(), ...req }); return "OK " + view(id); } catch (e: any) { return "REFUSED " + (e.code ?? e.message); } };
	const inputs = () => store.eventsAfter("main", 0).filter((e: any) => e.type === "message.user").map((e: any) => String(e.data.text)).filter((t: string) => t.startsWith("ZGW_DECISION_COMMAND ")).map((t: string) => JSON.parse(t.slice(21)));
	const close = () => { decisions.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, hub, omo, decisions, events, trace, ask, view, attempt, inputs, close, sessions };
}
const quiet = console.error; console.error = (...a: any[]) => { if (process.env.VERBOSE) quiet(...a); };
const out = (...a: any[]) => console.log(...a);

out("## 0 baseline: no rotation"); { const t = rig(); await t.hub.commands("main"); const d = t.ask(); out("asked      ", t.view(d.id)); out("resume     ", t.attempt(d.id, { mode: "resume", response: { answers } })); await tick(); out("to main    ", JSON.stringify(t.inputs().map((p: any) => [p.decision_operation, p.response ?? null]))); t.close(); }

for (const reason of ["size", "compactions", "age", "manual", "manual_force", "compaction_failed"]) {
	out("## 1 rotation:", reason); const t = rig(); await t.hub.commands("main"); const d = t.ask(); const before = t.store.getDecision(d.id);
	out("asked      ", t.view(d.id));
	try { if (reason === "compaction_failed") (t.hub as any).openFreshSession("main"); else await t.hub.rotateSession("main", reason as never); } catch (e: any) { out("rotation failed", e.message); t.close(); continue; }
	const memo = String(t.store.getSessionMeta("main").handoff); out("memo line  ", memo.split("\n").find((l: string) => l.includes(d.id))?.replace(d.id, "<id>"));
	out("moved      ", "thread changed:", t.store.getConversation("main").threadId !== before.sourceSessionPath, "| card session unchanged:", t.store.getDecision(d.id).sourceSessionPath === before.sourceSessionPath);
	const raw = t.store.getDecision(d.id); out("stored now ", [raw.status, raw.bindingState, raw.reason].join(" | "), "| owner_unknown writes so far:", t.trace.length);
	if (!t.trace.length) { await t.hub.sendText("main", "hello", chan, "owner"); await tick(); }
	out("after chat ", t.view(d.id)); out("first cause", t.trace[0] ?? "none");
	out("resume     ", t.attempt(d.id, { mode: "resume", response: { answers } })); out("answer     ", t.attempt(d.id, { mode: "answer", response: { answers } }));
	out("chat card  ", (() => { try { return t.decisions.answerAction({ actionId: before.legacyActionId, answers }); } catch (e: any) { return "REFUSED " + (e.code ?? e.message); } })());
	t.close();
}

out("## 2 the real order of 2026-12-23: rotate, main asks again, recheck of the old card, report"); { const t = rig(); await t.hub.commands("main"); const old = t.ask(); await t.hub.rotateSession("main", "size" as never); await t.hub.sendText("main", "hello", chan, "owner"); await tick();
	const again = t.ask(); out("old card   ", t.view(old.id)); out("new card   ", t.view(again.id)); out("recheck    ", t.attempt(old.id, { mode: "recheck" })); await tick();
	const cmd = t.inputs().at(-1); out("to main    ", JSON.stringify({ keys: Object.keys(cmd), operation: cmd.decision_operation, response: cmd.response ?? null })); out("instruction", cmd.instructions);
	const op = t.store.latestDecisionOperation(old.id); out("seq        ", "new card sourceEventSeq < recheck mainInputSeq:", (again.payload as any).sourceEventSeq < op.data.mainInputSeq);
	const path = t.store.getConversation("main").threadId; const report = (details: any) => { try { const r = t.store.replaceDecisionFromReport({ scope: "conv:main", sourceSessionPath: path, reportId: crypto.randomUUID(), submissionId: op.data.request.submissionId, details: { replaces_decision_id: old.id, submission_id: op.data.request.submissionId, ...details } }); return "OK replaced by " + (r.id === again.id ? "the new card" : "another new card"); } catch (e: any) { return "REFUSED " + (e.code ?? e.message); } };
	out("link earlier new card ", report({ replacement_decision_id: again.id })); out("old card after refusal", t.view(old.id));
	out("send a replacement    ", report({ replacement: { method: "question", required: true, payload: { questions: [{ header: "Deploy", question: "Deploy now?", options: [{ label: "Ship" }, { label: "Hold" }] }] } } }));
	out("open cards            ", t.store.allDecisions().filter((d: any) => !["closed", "delivered"].includes(d.status)).length); t.close(); }

out("## 3 same refusal without any rotation"); { const t = rig(); await t.hub.commands("main"); const old = t.ask(); await t.hub.sendText("main", "hello", chan, "owner"); await tick(); const again = t.ask(); out("old card   ", t.view(old.id)); out("recheck    ", t.attempt(old.id, { mode: "recheck" })); const op = t.store.latestDecisionOperation(old.id);
	const later = t.ask(); const link = (id: string) => { try { t.store.replaceDecisionFromReport({ scope: "conv:main", sourceSessionPath: t.store.getConversation("main").threadId, reportId: crypto.randomUUID(), submissionId: op.data.request.submissionId, details: { replaces_decision_id: old.id, submission_id: op.data.request.submissionId, replacement_decision_id: id } }); return "OK"; } catch (e: any) { return "REFUSED " + (e.code ?? e.message); } };
	out("link card asked before the recheck", link(again.id)); out("link card asked after the recheck ", link(later.id)); t.close(); }

out("## 4 other cards over one size rotation"); { const t = rig(); await t.hub.commands("main"); const path = t.store.getConversation("main").threadId;
	const optional = t.ask({ waitForAnswer: false, deadlineAtMs: Date.now() + 600_000 });
	t.hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "perm", method: "select", title: "Permission required: bash\nrun it", nativePermission: null, required: true, options: ["Allow once", "Reject"] });
	const mk = (o: any) => t.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: path, method: "select", payload: { title: "Pick", options: ["A", "B"] }, bindingState: "live", ...o });
	const permission = mk({ sourceRequestId: "p1", method: "confirm", permission: true, payload: { title: "Allow?" } });
	const select = mk({ sourceRequestId: "s1" });
	const work = t.store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: "/work", sessionPath: "/sessions/w1.jsonl", requestKey: "k1", sourceSessionPath: path, payload: { instructions: "do" } }).work;
	const wq = mk({ scope: "work:" + work.id, workId: work.id, sourceSessionPath: work.sessionPath, sourceRequestId: "wq", sourceCommandSeq: 1, method: "question", payload: { questions: [{ id: "deploy", question: "Deploy now?", options: [{ label: "Ship" }] }] } });
	const wp = mk({ scope: "work:" + work.id, workId: work.id, sourceSessionPath: work.sessionPath, sourceRequestId: "wp", sourceCommandSeq: 1, method: "confirm", permission: true, payload: { title: "Allow?" } });
	const cards: [string, any][] = [["main optional question", optional], ["main permission", permission], ["main select dialog", select], ["work question", wq], ["work permission", wp]];
	for (const [n, d] of cards) out("before", n.padEnd(24), t.view(d.id));
	await t.hub.rotateSession("main", "size" as never); await t.hub.sendText("main", "hello", chan, "owner"); await tick();
	for (const [n, d] of cards) out("after ", n.padEnd(24), t.view(d.id)); t.close(); }

out("## 5 after the recheck: no report, then delete"); { const t = rig(); await t.hub.commands("main"); const old = t.ask(); out("chat cards before", (t.hub as any).releasedMainCards().length); await t.hub.rotateSession("main", "size" as never); t.decisions.refresh(); out("chat cards after ", (t.hub as any).releasedMainCards().length, "|", t.view(old.id));
	out("recheck          ", t.attempt(old.id, { mode: "recheck" })); (t.decisions as any).receiptMs = 0; t.decisions.refresh(); out("no report, 1st   ", t.view(old.id)); t.decisions.refresh(); out("no report, 2nd   ", t.view(old.id));
	try { t.store.dismissDecision(old.id, t.store.getDecision(old.id).revision); out("delete           ", t.view(old.id), "| to main:", t.inputs().at(-1).decision_operation); } catch (e: any) { out("delete REFUSED", e.code ?? e.message); } t.close(); }
if (process.env.PATCHED) { const t = rig(); await t.hub.commands("main"); const d = t.ask(); await t.hub.rotateSession("main", "size" as never); await t.hub.sendText("main", "hello", chan, "owner"); await tick(); out("## 6 patched copy: answer after rotation"); out("card  ", t.view(d.id)); out("resume", t.attempt(d.id, { mode: "resume", response: { answers } })); await tick(); out("to main", JSON.stringify(t.inputs().map((p: any) => [p.decision_id === d.id, p.decision_operation, p.response]))); out("prompt went to the new session:", t.omo.commands.filter((c: any) => c.type === "prompt" && String(c.params.message).includes("ZGW_DECISION_COMMAND")).every((c: any) => c.params.sessionId === "rpc-" + t.omo.n)); t.close(); }
process.exit(0);
```
