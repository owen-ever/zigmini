import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type * as Collaboration from "../../web/collaboration.js";
import { formatBytes } from "../../web/gc.js";
import agentStrings from "../../web/i18n/agents.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the agent collaboration web module (agent-collaboration-292 task 11, C-10). They take the
// module as a parameter so the mutation run can execute them against a mutated copy of web/collaboration.js; node:assert
// is used so a killed mutant does not fail the test. The expectations are the Korean texts (load sets ko).

export interface Modules { readonly collaboration: typeof Collaboration }

const ROOT = join(import.meta.dir, "../..");
const AGENTS = [{ id: "bbbbbbbb", name: "검토자" }, { id: "aaaaaaaa", name: "요약가" }];
const MAIN = { agents: AGENTS, agentId: null, mainName: "지그" };
const IN_A = { agents: AGENTS, agentId: "aaaaaaaa", mainName: "지그" };

const request = (overrides: Record<string, unknown> = {}, seq = 5) => ({ type: "message.collaboration", seq, ts: "2026-11-11T01:02:03.000Z", conv: "c1",
	data: { requestId: "req-1", rootId: "req-1", direction: "request", text: "문서를 요약해 주세요", files: ["art-in", 3], trust: "delegated", actor: { kind: "main", id: null }, outgoing: false, ...overrides } });
const reply = (overrides: Record<string, unknown> = {}, seq = 9) => ({ type: "message.collaboration", seq, ts: "2026-11-11T01:05:00.000Z", conv: "main",
	data: { requestId: "req-1", rootId: "req-1", resultId: "res-1", direction: "reply", trust: "delegated", text: "요약 결과입니다",
		manifest: [{ id: "art-1", originalName: "summary.md", bytes: 10, sha256: "a".repeat(64), mediaType: "text/markdown" }, { id: "art-2", originalName: "", bytes: "x" }, "bad", { originalName: "no-id" }], ...overrides } });
const status = (state: string, revision: number | null = 2, requestId = "req-1") => ({ type: "agent.collaboration.status", seq: 7, data: { requestId, state, ...(revision === null ? {} : { revision }) } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "terminal-states-are-the-five-final-ones-and-the-tone-never-shows-done-for-anything-else", run: ({ collaboration: m }) => {
		deepStrictEqual([...m.TERMINAL_STATES], ["completed", "failed", "interrupted", "cancelled", "version_conflict"]);
		strictEqual(m.REQUEST_STATES.length, 12);
		for (const state of m.TERMINAL_STATES) strictEqual(m.isTerminal(state), true, state);
		for (const state of ["queued", "running", "waiting_peer", "waiting_owner", "result_preparing", "cancel_requested", "unresolved_delivery", null, undefined, "bogus"]) strictEqual(m.isTerminal(state), false, String(state));
		strictEqual(m.stateTone("completed"), "ok");
		for (const state of ["failed", "interrupted", "cancelled"]) strictEqual(m.stateTone(state), "danger", state);
		for (const state of [null, "unresolved_delivery", "cancel_requested", "version_conflict", "waiting_owner"]) strictEqual(m.stateTone(state), "warn", String(state));
		for (const state of ["queued", "running", "waiting_peer", "result_preparing"]) strictEqual(m.stateTone(state), "busy", state);
		strictEqual(m.stateLabel("queued"), "대기 중");
		strictEqual(m.stateLabel("cancel_requested"), "취소 요청됨");
		strictEqual(m.stateLabel("completed"), "완료");
		strictEqual(m.stateLabel("bogus"), "상태 미확인");
		strictEqual(m.stateLabel(null), "상태 미확인");
		ok(m.emptyCards() instanceof Map);
		strictEqual(m.emptyCards().size, 0);
	} },
	{ name: "a-request-event-creates-one-card-at-its-seq-and-its-replay-changes-nothing", run: ({ collaboration: m }) => {
		const first = m.applyCollaborationEvent(m.emptyCards(), request());
		strictEqual(first.change, "created");
		strictEqual(first.requestId, "req-1");
		strictEqual(first.notice, null);
		const card = first.cards.get("req-1");
		ok(card);
		deepStrictEqual({ ...card }, { requestId: "req-1", rootId: "req-1", kind: null, text: "문서를 요약해 주세요", files: ["art-in"], actor: { kind: "main", id: null }, targetAgent: null, outgoing: false, seq: 5, ts: "2026-11-11T01:02:03.000Z",
			state: null, revision: null, resultId: null, result: null, replied: false, blocked: null, deliveryUnknown: false, listed: false });
		const again = m.applyCollaborationEvent(first.cards, request());
		strictEqual(again.change, null);
		strictEqual(again.requestId, null);
		strictEqual(again.cards, first.cards);
		const outgoing = m.applyCollaborationEvent(m.emptyCards(), request({ outgoing: true, actor: { kind: "agent", id: "aaaaaaaa" }, text: 7, files: "x", rootId: 4 })).cards.get("req-1");
		ok(outgoing);
		deepStrictEqual([outgoing.outgoing, outgoing.actor, outgoing.text, outgoing.files, outgoing.rootId], [true, { kind: "agent", id: "aaaaaaaa" }, "", [], null]);
		strictEqual(m.applyCollaborationEvent(m.emptyCards(), request({ actor: "main" })).cards.get("req-1")?.actor, null);
		strictEqual(m.applyCollaborationEvent(m.emptyCards(), request({ actor: { kind: "agent", id: 1 } })).cards.get("req-1")?.actor?.id, null);
		const unnumbered = m.applyCollaborationEvent(m.emptyCards(), { ...request(), seq: "5", ts: 3 } as never).cards.get("req-1");
		deepStrictEqual([unnumbered?.seq, unnumbered?.ts], [null, null]);
		for (const event of [{ type: "message.final", seq: 1, data: { text: "x" } }, request({ direction: "other" }), request({ requestId: 4 }), { type: "message.collaboration" }, null, undefined]) {
			const none = m.applyCollaborationEvent(first.cards, event as never);
			deepStrictEqual([none.cards, none.requestId, none.change, none.notice], [first.cards, null, null, null], JSON.stringify(event));
		}
	} },
	{ name: "status-events-move-the-card-forward-by-revision-only-and-a-stub-is-not-drawn", run: ({ collaboration: m }) => {
		const drawn = m.applyCollaborationEvent(m.emptyCards(), request()).cards;
		const moved = m.applyCollaborationEvent(drawn, status("running", 2));
		strictEqual(moved.change, "updated");
		deepStrictEqual([moved.cards.get("req-1")?.state, moved.cards.get("req-1")?.revision], ["running", 2]);
		strictEqual(m.applyCollaborationEvent(moved.cards, status("queued", 1)).change, null);
		strictEqual(m.applyCollaborationEvent(moved.cards, status("running", 2)).change, null);
		strictEqual(m.applyCollaborationEvent(moved.cards, status("waiting_owner", 2)).change, null);
		const higher = m.applyCollaborationEvent(moved.cards, status("running", 3));
		deepStrictEqual([higher.change, higher.cards.get("req-1")?.revision], ["updated", 3]);
		const unnumbered = m.applyCollaborationEvent(moved.cards, status("completed", null));
		deepStrictEqual([unnumbered.change, unnumbered.cards.get("req-1")?.state, unnumbered.cards.get("req-1")?.revision], ["updated", "completed", 2]);
		const stub = m.applyCollaborationEvent(m.emptyCards(), status("queued", 1, "req-9"));
		deepStrictEqual([stub.change, stub.requestId, stub.cards.get("req-9")?.seq, stub.cards.get("req-9")?.state], [null, "req-9", null, "queued"]);
		const late = m.applyCollaborationEvent(stub.cards, request({ requestId: "req-9" }, 12));
		deepStrictEqual([late.change, late.cards.get("req-9")?.seq, late.cards.get("req-9")?.state, late.cards.get("req-9")?.text], ["created", 12, "queued", "문서를 요약해 주세요"]);
		const bare = m.applyCollaborationEvent(m.emptyCards(), status("queued", null, "req-8"));
		const bareAgain = m.applyCollaborationEvent(bare.cards, status("queued", null, "req-8"));
		strictEqual(bareAgain.cards, bare.cards);
		strictEqual(bareAgain.requestId, null);
		const bareMoved = m.applyCollaborationEvent(bare.cards, status("running", null, "req-8"));
		deepStrictEqual([bareMoved.requestId, bareMoved.cards.get("req-8")?.state, bareMoved.cards.get("req-8")?.revision], ["req-8", "running", null]);
		for (const event of [status("running", 2, 4 as never), { type: "agent.collaboration.status", seq: 7, data: { requestId: "req-1", state: 3 } }]) {
			const none = m.applyCollaborationEvent(moved.cards, event as never);
			deepStrictEqual([none.cards, none.change, none.requestId], [moved.cards, null, null]);
		}
	} },
	{ name: "a-reply-attaches-the-result-once-on-the-asking-side-and-marks-the-answering-side-as-replied", run: ({ collaboration: m }) => {
		const asked = m.applyCollaborationEvent(m.emptyCards(), request({ outgoing: true })).cards;
		const answered = m.applyCollaborationEvent(asked, reply());
		strictEqual(answered.change, "updated");
		const card = answered.cards.get("req-1");
		ok(card);
		deepStrictEqual([card.outgoing, card.resultId, card.seq, card.result?.text, card.result?.resultId], [true, "res-1", 5, "요약 결과입니다", "res-1"]);
		deepStrictEqual(card.result?.files, [
			{ artifactId: "art-1", name: "summary.md", bytes: 10, sha256: "a".repeat(64), mediaType: "text/markdown" },
			{ artifactId: "art-2", name: "art-2", bytes: null, sha256: null, mediaType: null },
		]);
		strictEqual(m.applyCollaborationEvent(answered.cards, reply()).change, null);
		strictEqual(m.applyCollaborationEvent(answered.cards, reply({ resultId: "res-2", text: "다시" })).cards.get("req-1")?.result?.text, "다시");
		const stub = m.applyCollaborationEvent(m.emptyCards(), reply({ manifest: undefined, text: 4 }, 9));
		const stubCard = stub.cards.get("req-1");
		deepStrictEqual([stub.change, stubCard?.seq, stubCard?.outgoing, stubCard?.text, stubCard?.result?.text, stubCard?.result?.files, stubCard?.rootId], ["created", 9, true, null, "", [], "req-1"]);
		const filled = m.applyCollaborationEvent(stub.cards, request({ outgoing: true }, 5));
		deepStrictEqual([filled.change, filled.cards.get("req-1")?.seq, filled.cards.get("req-1")?.text, filled.cards.get("req-1")?.result?.text], ["updated", 9, "문서를 요약해 주세요", ""]);
		const received = m.applyCollaborationEvent(m.emptyCards(), request()).cards;
		const sent = m.applyCollaborationEvent(received, reply({ outgoing: true, text: undefined, manifest: undefined }));
		deepStrictEqual([sent.change, sent.cards.get("req-1")?.replied, sent.cards.get("req-1")?.result, sent.cards.get("req-1")?.outgoing, sent.cards.get("req-1")?.resultId], ["updated", true, null, false, "res-1"]);
		strictEqual(m.applyCollaborationEvent(sent.cards, reply({ outgoing: true })).change, null);
		const sentStub = m.applyCollaborationEvent(m.emptyCards(), reply({ outgoing: true }, 9)).cards.get("req-1");
		deepStrictEqual([sentStub?.outgoing, sentStub?.replied, sentStub?.seq], [false, true, 9]);
	} },
	{ name: "blocked-waiting-owner-and-delivery-unknown-mark-their-card-or-become-one-notice-line", run: ({ collaboration: m }) => {
		const drawn = m.applyCollaborationEvent(m.emptyCards(), request()).cards;
		const blocked = m.applyCollaborationEvent(drawn, { type: "agent.collaboration.blocked", seq: 8, data: { requestId: "req-1", code: "target_offline" } });
		deepStrictEqual([blocked.change, blocked.requestId, blocked.cards.get("req-1")?.blocked, blocked.notice], ["updated", "req-1", "target_offline", null]);
		strictEqual(m.applyCollaborationEvent(blocked.cards, { type: "agent.collaboration.blocked", seq: 8, data: { requestId: "req-1", code: "target_offline" } }).change, null);
		const stub = m.applyCollaborationEvent(m.emptyCards(), { type: "agent.collaboration.blocked", seq: 8, data: { requestId: "req-7", code: "x" } });
		deepStrictEqual([stub.change, stub.cards.get("req-7")?.blocked, stub.cards.get("req-7")?.seq], [null, "x", null]);
		const bare = m.applyCollaborationEvent(drawn, { type: "agent.collaboration.blocked", seq: 8, data: { code: "dispatch_unknown" } });
		deepStrictEqual([bare.cards, bare.requestId, bare.change, bare.notice], [drawn, null, null, "협업 입력을 넘기지 못했습니다(dispatch_unknown)."]);
		strictEqual(m.applyCollaborationEvent(drawn, { type: "agent.collaboration.blocked", seq: 8, data: {} }).notice, "협업 입력을 넘기지 못했습니다(unknown).");
		const waiting = m.applyCollaborationEvent(drawn, { type: "agent.collaboration.waiting_owner", seq: 8, data: { decisionId: "d1" } });
		deepStrictEqual([waiting.cards, waiting.requestId, waiting.change, waiting.notice], [drawn, null, null, "협업 요청이 확인함에서 내 답을 기다립니다."]);
		const unknown = m.applyCollaborationEvent(drawn, { type: "agent.collaboration.delivery_unknown", seq: 8, data: { activationId: "act", requestId: "req-1" } });
		deepStrictEqual([unknown.change, unknown.cards.get("req-1")?.deliveryUnknown, unknown.notice], ["updated", true, null]);
		strictEqual(m.applyCollaborationEvent(unknown.cards, { type: "agent.collaboration.delivery_unknown", seq: 8, data: { activationId: "act", requestId: "req-1" } }).change, null);
		const unknownStub = m.applyCollaborationEvent(m.emptyCards(), { type: "agent.collaboration.delivery_unknown", seq: 8, data: { activationId: "act", requestId: "req-3" } });
		deepStrictEqual([unknownStub.change, unknownStub.cards.get("req-3")?.deliveryUnknown], [null, true]);
		const unknownBare = m.applyCollaborationEvent(drawn, { type: "agent.collaboration.delivery_unknown", seq: 8, data: { activationId: "act", requestId: null } });
		deepStrictEqual([unknownBare.cards, unknownBare.change, unknownBare.notice], [drawn, null, "연결이 끊긴 뒤 협업 요청의 전달 여부를 확인하지 못했습니다."]);
	} },
	{ name: "the-owner-listing-fills-kind-state-and-revision-and-names-only-the-drawn-cards-that-changed", run: ({ collaboration: m }) => {
		const drawn = m.applyCollaborationEvent(m.emptyCards(), request()).cards;
		const listing = { requests: [
			{ requestId: "req-1", rootId: "req-1", parentId: null, kind: "question", state: "running", revision: 3, resultId: null, text: "다른 본문", files: ["ignored"] },
			{ requestId: "req-2", rootId: "req-1", parentId: "req-1", kind: "task", state: "queued", revision: 1, resultId: "r", text: "목록 본문", files: ["art-9", 2] },
			{ requestId: 5, kind: "task" }, "bad", { kind: "task", state: "queued" },
		], nextCursor: null };
		const merged = m.mergeRequestListing(drawn, listing);
		deepStrictEqual(merged.changed, ["req-1"]);
		strictEqual(merged.cards.size, 2);
		const one = merged.cards.get("req-1");
		deepStrictEqual([one?.kind, one?.state, one?.revision, one?.resultId, one?.text, one?.files, one?.listed, one?.seq], ["question", "running", 3, null, "문서를 요약해 주세요", ["art-in"], true, 5]);
		const two = merged.cards.get("req-2");
		deepStrictEqual([two?.kind, two?.state, two?.revision, two?.resultId, two?.text, two?.files, two?.rootId, two?.seq, two?.listed], ["task", "queued", 1, "r", "목록 본문", ["art-9"], "req-1", null, true]);
		deepStrictEqual(m.mergeRequestListing(merged.cards, listing).changed, []);
		const assignedOnly = m.mergeRequestListing(merged.cards, { requests: [{ requestId: "req-1", targetAgent: "agent-b" }] });
		deepStrictEqual(assignedOnly.changed, ["req-1"]);
		const assigned = assignedOnly.cards;
		const replyStub = m.mergeRequestListing(m.applyCollaborationEvent(m.emptyCards(), reply({}, 9)).cards, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 3 }] }).cards;
		deepStrictEqual([replyStub.get("req-1")?.text, replyStub.get("req-1")?.listed], [null, true]);
		deepStrictEqual(m.mergeRequestListing(replyStub, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 3, text: "목록 본문" }] }).changed, ["req-1"]);
		for (const targetAgent of ["", 7]) {
			const refreshed = m.mergeRequestListing(assigned, { requests: [{ requestId: "req-1", targetAgent }] });
			strictEqual(refreshed.cards.get("req-1")?.targetAgent, "agent-b");
			deepStrictEqual(refreshed.changed, []);
		}
		const stateOnly = m.mergeRequestListing(merged.cards, { requests: [{ requestId: "req-1", kind: "question", state: "completed", revision: 4, resultId: null }] });
		deepStrictEqual([stateOnly.changed, stateOnly.cards.get("req-1")?.state], [["req-1"], "completed"]);
		const kindOnly = m.mergeRequestListing(merged.cards, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 3, resultId: null }] });
		deepStrictEqual([kindOnly.changed, kindOnly.cards.get("req-1")?.kind], [["req-1"], "task"]);
		const revisionOnly = m.mergeRequestListing(merged.cards, { requests: [{ requestId: "req-1", kind: "question", state: "running", revision: 4, resultId: null }] });
		deepStrictEqual([revisionOnly.changed, revisionOnly.cards.get("req-1")?.revision], [["req-1"], 4]);
		const resultOnly = m.mergeRequestListing(merged.cards, { requests: [{ requestId: "req-1", kind: "question", state: "running", revision: 4, resultId: "res-9" }] });
		deepStrictEqual([resultOnly.changed, resultOnly.cards.get("req-1")?.resultId], [["req-1"], "res-9"]);
		const nothingNew = m.mergeRequestListing(drawn, { requests: [{ requestId: "req-1", kind: "bogus", state: 4, revision: "3", resultId: 7, text: 9, files: "x" }] });
		deepStrictEqual([nothingNew.changed, nothingNew.cards.get("req-1")?.listed, nothingNew.cards.get("req-1")?.kind, nothingNew.cards.get("req-1")?.state], [["req-1"], true, null, null]);
		deepStrictEqual(m.mergeRequestListing(nothingNew.cards, { requests: [{ requestId: "req-1", kind: "bogus" }] }).changed, []);
		const partial = m.mergeRequestListing(merged.cards, { requests: [{ requestId: "req-1", kind: "bogus", state: 4, revision: "3", resultId: 1, rootId: 2 }] }).cards.get("req-1");
		deepStrictEqual([partial?.kind, partial?.state, partial?.revision, partial?.resultId, partial?.rootId], ["question", "running", 3, null, "req-1"]);
		for (const empty of [null, undefined, {}, { requests: "x" }]) {
			const same = m.mergeRequestListing(drawn, empty);
			deepStrictEqual([same.changed, same.cards.size, same.cards.get("req-1")], [[], 1, drawn.get("req-1")]);
			notStrictEqual(same.cards, drawn);
		}
	} },
	{ name: "the-card-view-names-who-asked-whom-on-both-sides-and-shows-kind-state-text-files-and-notes", run: ({ collaboration: m }) => {
		const incoming = m.applyCollaborationEvent(m.emptyCards(), request()).cards.get("req-1")!;
		const inA = m.cardView(incoming, IN_A);
		deepStrictEqual([inA.outgoing, inA.from, inA.to, inA.title, inA.kind, inA.kindLabel, inA.state, inA.stateLabel, inA.tone, inA.uncertain, inA.text, inA.replied, inA.cancellable, inA.ts],
			[false, "지그", "요약가", "받은 협업 요청", null, null, null, "상태 미확인", "warn", true, "문서를 요약해 주세요", false, false, "2026-11-11T01:02:03.000Z"]);
		deepStrictEqual(inA.inputs, [{ artifactId: "art-in", name: "입력 파일 1", bytes: null, sha256: null }]);
		deepStrictEqual(inA.notes, [{ text: "게이트웨이가 이 요청의 상태를 아직 알려 주지 않았습니다. 다시 확인을 누르면 다시 읽습니다.", error: false }]);
		strictEqual(inA.result, null);
		const fromAgent = m.applyCollaborationEvent(m.emptyCards(), request({ actor: { kind: "agent", id: "bbbbbbbb" }, files: [] })).cards.get("req-1")!;
		deepStrictEqual([m.cardView(fromAgent, IN_A).from, m.cardView(fromAgent, IN_A).to, m.cardView(fromAgent, IN_A).inputs], ["검토자", "요약가", []]);
		const fromDeleted = m.applyCollaborationEvent(m.emptyCards(), request({ actor: { kind: "agent", id: "deadbeef" } })).cards.get("req-1")!;
		strictEqual(m.cardView(fromDeleted, IN_A).from, "삭제된 에이전트");
		strictEqual(m.cardView(fromDeleted, { ...IN_A, agentId: "deadbeef" }).to, "삭제된 에이전트");
		const noActor = m.applyCollaborationEvent(m.emptyCards(), request({ actor: undefined })).cards.get("req-1")!;
		strictEqual(m.cardView(noActor, MAIN).from, "다른 에이전트");
		const outgoing = m.applyCollaborationEvent(m.emptyCards(), request({ outgoing: true, actor: { kind: "agent", id: "aaaaaaaa" } })).cards.get("req-1")!;
		const outA = m.cardView(outgoing, IN_A);
		deepStrictEqual([outA.outgoing, outA.from, outA.to, outA.title], [true, "요약가", "다른 에이전트", "보낸 협업 요청"]);
		deepStrictEqual([m.cardView(outgoing, MAIN).from, m.cardView(outgoing, MAIN).to], ["지그", "다른 에이전트"]);
		const listed = m.mergeRequestListing(m.applyCollaborationEvent(m.emptyCards(), request({ outgoing: true })).cards, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 2 }] }).cards;
		const running = m.cardView(listed.get("req-1")!, MAIN);
		deepStrictEqual([running.kind, running.kindLabel, running.stateLabel, running.tone, running.uncertain, running.cancellable, running.notes], ["task", "작업", "진행 중", "busy", false, true, []]);
		const question = m.cardView({ ...listed.get("req-1")!, kind: "question", state: "waiting_owner" }, MAIN);
		deepStrictEqual([question.kindLabel, question.tone, question.cancellable, question.notes], ["질문", "warn", true, [{ text: "에이전트가 확인함에서 내 답을 기다립니다. 질문이나 허가 요청에 답하면 요청이 이어집니다.", error: false }]]);
		const answered = m.applyCollaborationEvent(listed, reply()).cards.get("req-1")!;
		const done = m.cardView({ ...answered, state: "completed" }, MAIN);
		deepStrictEqual([done.stateLabel, done.tone, done.cancellable, done.uncertain, done.result?.text], ["완료", "ok", false, false, "요약 결과입니다"]);
		deepStrictEqual(done.result?.files.map((file) => [file.artifactId, file.name, file.size, file.sha256]), [["art-1", "summary.md", formatBytes(10), "a".repeat(64)], ["art-2", "art-2", "", null]]);
		const replied = m.cardView({ ...incoming, replied: true, text: null }, IN_A);
		deepStrictEqual([replied.replied, replied.text], [true, ""]);
		for (const [state, note] of [["version_conflict", "요청이 기다리는 동안 에이전트의 정의가 바뀌어 실행하지 않았습니다. 아직 필요하면 다시 요청하세요."], ["unresolved_delivery", "에이전트가 이 요청을 받았는지 게이트웨이가 확인하지 못했습니다. 저절로 다시 보내지 않으니, 나중에 다시 확인하거나 취소하세요."]] as const) {
			const view = m.cardView({ ...incoming, state }, IN_A);
			deepStrictEqual([view.uncertain, view.tone, view.cancellable, view.notes], [true, "warn", state === "unresolved_delivery", [{ text: note, error: true }]], state);
		}
		const flagged = m.cardView({ ...incoming, state: "running", deliveryUnknown: true, blocked: "dispatch_unknown" }, IN_A);
		deepStrictEqual([flagged.uncertain, flagged.tone, flagged.notes], [true, "busy", [
			{ text: "이 요청을 전달하는 중에 연결이 끊겨 전달 여부를 확인하지 못했습니다.", error: true },
			{ text: "게이트웨이가 이 요청을 넘기지 못했습니다(dispatch_unknown).", error: true },
		]]);
		deepStrictEqual([m.cardView({ ...incoming, state: "cancel_requested" }, IN_A).cancellable, m.cardView({ ...incoming, state: "cancelled" }, IN_A).cancellable, m.cardView({ ...incoming, state: "failed" }, IN_A).tone], [true, false, "danger"]);
	} },
	{ name: "cancel-listing-and-download-requests-name-the-owner-routes-and-a-card-without-a-revision-cannot-cancel", run: ({ collaboration: m }) => {
		const card = m.applyCollaborationEvent(m.emptyCards(), request({ requestId: "req/1" })).cards.get("req/1")!;
		strictEqual(m.cancelRequest(card), null);
		strictEqual(m.cancelRequest(null), null);
		strictEqual(m.cancelRequest({ ...card, revision: "2" as never }), null);
		deepStrictEqual(m.cancelRequest({ ...card, revision: 2 }), { method: "POST", path: "/api/agent-collaboration/requests/req%2F1/cancel", headers: { "content-type": "application/json" }, body: "{\"expectedRevision\":2}" });
		deepStrictEqual(m.listingRequest("c 1"), { method: "GET", path: "/api/agent-collaboration/requests?conv=c%201" });
		strictEqual(m.artifactPath("a/b"), "/api/agent-collaboration/artifacts/a%2Fb");
		strictEqual(m.REQUESTS_PATH, "/api/agent-collaboration/requests");
		strictEqual(m.ARTIFACTS_PATH, "/api/agent-collaboration/artifacts");
	} },
	{ name: "a-cancel-answer-is-a-receipt-or-a-refusal-sentence-and-the-missing-owner-helper-is-never-a-success", run: ({ collaboration: m }) => {
		deepStrictEqual(m.cancelOutcome(200, { requestId: "req-1", state: "cancel_requested", revision: 4 }), { ok: true, state: "cancel_requested", revision: 4, line: "취소를 요청했습니다. 에이전트가 멈추면 상태가 확정됩니다." });
		deepStrictEqual(m.cancelOutcome(200, { state: "cancelled" }), { ok: true, state: "cancelled", revision: null, line: "요청을 취소했습니다." });
		deepStrictEqual(m.cancelOutcome(200, { state: "running", revision: "4" }), { ok: true, state: "running", revision: null, line: "게이트웨이 응답: 요청은 지금 진행 중 상태입니다." });
		deepStrictEqual(m.cancelOutcome(200, { state: 4 }), { ok: false, state: null, revision: null, line: "취소하지 못했습니다: HTTP 200" });
		deepStrictEqual(m.cancelOutcome(200, null), { ok: false, state: null, revision: null, line: "취소하지 못했습니다: HTTP 200" });
		deepStrictEqual(m.cancelOutcome(0, null), { ok: false, state: null, revision: null, line: "게이트웨이에 연결하지 못했습니다. 요청은 취소되지 않았습니다." });
		deepStrictEqual(m.cancelOutcome(503, { error: "owner_auth_unavailable" }), { ok: false, state: null, revision: null, line: "취소는 소유자 확인 도우미가 필요한데, 이 게이트웨이에 아직 연결되지 않았습니다. 요청은 취소되지 않았습니다." });
		deepStrictEqual(m.cancelOutcome(503, { error: "capability_unavailable" }).line, "취소하지 못했습니다: capability_unavailable");
		deepStrictEqual(m.cancelOutcome(404, { error: "owner_auth_unavailable" }).line, "게이트웨이에 더 이상 없는 요청입니다.");
		deepStrictEqual(m.cancelOutcome(401, { error: "owner_required" }).line, "게이트웨이가 이 브라우저를 소유자로 인정하지 않아 요청을 취소하지 못했습니다.");
		deepStrictEqual(m.cancelOutcome(404, { error: "request_not_found" }).line, "게이트웨이에 더 이상 없는 요청입니다.");
		deepStrictEqual(m.cancelOutcome(409, { error: "request_revision_conflict" }).line, "그사이 요청 상태가 바뀌어 취소하지 못했습니다. 다시 확인한 뒤 시도하세요.");
		deepStrictEqual(m.cancelOutcome(400, { error: "invalid_payload" }), { ok: false, state: null, revision: null, line: "취소하지 못했습니다: invalid_payload" });
		deepStrictEqual(m.cancelOutcome(500, { error: 3 }).line, "취소하지 못했습니다: HTTP 500");
		for (const status of [0, 401, 404, 409, 500, 503]) strictEqual(m.cancelOutcome(status, { error: "owner_auth_unavailable" }).ok, false, String(status));
		deepStrictEqual(m.cancelOutcome(200, { requestId: "req-2", state: "cancelled", revision: 9 }, "req-1"), { ok: false, state: null, revision: null, line: "취소하지 못했습니다: request_mismatch" });
		deepStrictEqual(m.cancelOutcome(200, { requestId: "req-1", state: "cancelled", revision: 9 }, "req-1"), { ok: true, state: "cancelled", revision: 9, line: "요청을 취소했습니다." });
		strictEqual(m.cancelOutcome(200, { state: "cancelled" }, "req-1").ok, true);
	} },
	{ name: "a-download-is-saved-only-when-the-digests-agree-and-every-refusal-names-its-reason", run: ({ collaboration: m }) => {
		const sha = "a".repeat(64), other = "b".repeat(64);
		deepStrictEqual(m.downloadOutcome("summary.md", 200, null, { expected: sha, header: sha, computed: sha }), { ok: true, line: "summary.md을(를) 저장했습니다. 검증값이 일치합니다." });
		deepStrictEqual(m.downloadOutcome("summary.md", 200, null, { expected: sha, header: sha, computed: null }).ok, true);
		deepStrictEqual(m.downloadOutcome("summary.md", 200, null, { expected: null, header: sha, computed: sha }).ok, true);
		deepStrictEqual(m.downloadOutcome("summary.md", 200, null, { expected: null, header: sha, computed: null }).ok, true);
		for (const digests of [{ expected: sha, header: other, computed: sha }, { expected: sha, header: sha, computed: other }, { expected: sha, header: null, computed: sha }, { expected: null, header: null, computed: sha }, { expected: null, header: sha, computed: other }]) {
			deepStrictEqual(m.downloadOutcome("summary.md", 200, null, digests), { ok: false, line: "summary.md의 검증값이 결과와 달라 저장하지 않았습니다." }, JSON.stringify(digests));
		}
		const none = { expected: sha, header: null, computed: null };
		deepStrictEqual(m.downloadOutcome("summary.md", 0, null, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: 게이트웨이에 연결하지 못했습니다" });
		deepStrictEqual(m.downloadOutcome("summary.md", 503, { error: "owner_auth_unavailable" }, none), { ok: false, line: "내려받기는 소유자 확인 도우미가 필요한데, 이 게이트웨이에 아직 연결되지 않았습니다." });
		// Every refusal is a failure (ok false) and names its reason.
		deepStrictEqual(m.downloadOutcome("summary.md", 503, { error: "capability_unavailable" }, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: capability_unavailable" });
		deepStrictEqual(m.downloadOutcome("summary.md", 401, { error: "owner_required" }, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: 이 브라우저가 소유자로 인정되지 않았습니다" });
		deepStrictEqual(m.downloadOutcome("summary.md", 403, { error: "owner_required" }, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: 이 브라우저가 소유자로 인정되지 않았습니다" });
		deepStrictEqual(m.downloadOutcome("summary.md", 404, { error: "artifact_not_found" }, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: 파일을 받을 수 없습니다" });
		deepStrictEqual(m.downloadOutcome("summary.md", 409, { error: "file_changed" }, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: 저장된 파일이 검증값과 맞지 않습니다" });
		deepStrictEqual(m.downloadOutcome("summary.md", 500, {}, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: HTTP 500" });
		deepStrictEqual(m.downloadOutcome("summary.md", 404, { error: "owner_auth_unavailable" }, none), { ok: false, line: "summary.md을(를) 내려받지 못했습니다: 파일을 받을 수 없습니다" });
		deepStrictEqual(m.listingOutcome(200, { requests: [] }), { ok: true, line: "상태를 다시 읽었습니다." });
		deepStrictEqual(m.listingOutcome(0, null), { ok: false, line: "상태를 읽지 못했습니다: 게이트웨이에 연결하지 못했습니다" });
		deepStrictEqual(m.listingOutcome(404, { error: "conversation_not_found" }), { ok: false, line: "상태를 읽지 못했습니다: conversation_not_found" });
		deepStrictEqual(m.listingOutcome(500, null), { ok: false, line: "상태를 읽지 못했습니다: HTTP 500" });
	} },
	{ name: "target-options-list-every-other-agent-by-name-never-the-agent-itself-and-keep-a-deleted-id-as-missing", run: ({ collaboration: m }) => {
		const agents = [{ id: "cccccccc", name: "나중" }, { id: "aaaaaaaa", name: "요약가" }, { id: "bbbbbbbb", name: "가장 먼저" }, { id: "dddddddd", name: "" }, { name: "no id" }, "bad", null];
		deepStrictEqual(m.targetOptions(agents, "aaaaaaaa", ["bbbbbbbb", " deadbeef ", "bbbbbbbb", "", 4]), { loaded: true, options: [
			{ id: "deadbeef", name: "deadbeef", checked: true, missing: true },
			{ id: "bbbbbbbb", name: "가장 먼저", checked: true, missing: false },
			{ id: "cccccccc", name: "나중", checked: false, missing: false },
			{ id: "dddddddd", name: "dddddddd", checked: false, missing: false },
		] });
		deepStrictEqual(m.targetOptions(agents, null, null).options.map((option) => option.id), ["bbbbbbbb", "cccccccc", "aaaaaaaa", "dddddddd"]);
		deepStrictEqual(m.targetOptions(null, "aaaaaaaa", ["bbbbbbbb"]), { loaded: false, options: [{ id: "bbbbbbbb", name: "bbbbbbbb", checked: true, missing: null }] });
		deepStrictEqual(m.targetOptions(undefined, null, "x"), { loaded: false, options: [] });
		deepStrictEqual(m.targetOptions([], "aaaaaaaa", []), { loaded: true, options: [] });
	} },
	{ name: "source-file-origin-tags-and-the-copy-delete-text-follow-the-gateway-origin", run: ({ collaboration: m }) => {
		deepStrictEqual(m.fileOriginLabel({ origin: "collaboration-copy" }), { origin: "collaboration-copy", text: "협업 사본", tip: "협업 요청으로 다른 에이전트에게서 받은 사본입니다. 원본은 보낸 쪽에 그대로 있습니다." });
		deepStrictEqual(m.fileOriginLabel({ origin: "user-upload" }), { origin: "user-upload", text: "직접 올림", tip: "여기서 직접 올린 파일입니다." });
		for (const row of [{ origin: null }, { origin: "other" }, {}, null, undefined]) strictEqual(m.fileOriginLabel(row as never), null, JSON.stringify(row));
		const confirm = (agentStrings.ko as Record<string, string>)["agents.file.delete.confirm"]!;
		ok(confirm.endsWith("있습니다."));
		strictEqual(m.fileDeleteText({ origin: "user-upload" }), confirm);
		strictEqual(m.fileDeleteText({ origin: "collaboration-copy" }), `${confirm} 이 파일은 협업 사본입니다. 지우면 이 에이전트의 사본만 사라지고, 보낸 쪽의 원본과 에이전트가 이미 읽은 내용은 그대로입니다.`);
		strictEqual(m.fileDeleteText(null), m.fileDeleteText({ origin: "user-upload" }));
	} },
	{ name: "the-gateway-collaboration-fallback-notice-is-recognized-only-when-it-names-a-request-and-direction", run: ({ collaboration: m }) => {
		const notice = (data: unknown, type = "notice") => ({ type, data });
		strictEqual(m.isCollaborationFallback(notice({ kind: "collaboration", requestId: "req-1", direction: "request", message: "m" })), true);
		strictEqual(m.isCollaborationFallback(notice({ kind: "collaboration", requestId: "req-1", direction: "reply", message: "m" })), true);
		for (const event of [notice({ kind: "version", requestId: "req-1", direction: "request" }), notice({ kind: "collaboration", direction: "request" }),
			notice({ kind: "collaboration", requestId: 4, direction: "reply" }), notice({ kind: "collaboration", requestId: "req-1", direction: "other" }),
			notice({ kind: "collaboration", requestId: "req-1", direction: "request" }, "message.collaboration"), notice(null), null, undefined])
			strictEqual(m.isCollaborationFallback(event), false, JSON.stringify(event));
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/collaboration.js", anchor: "export function isTerminal" },
	{ file: "web/collaboration.js", anchor: "export function emptyCards" },
	{ file: "web/collaboration.js", anchor: "function blank(" },
	{ file: "web/collaboration.js", anchor: "function manifestRows(" },
	{ file: "web/collaboration.js", anchor: "export function applyCollaborationEvent" },
	{ file: "web/collaboration.js", anchor: "export function isCollaborationFallback" },
	{ file: "web/collaboration.js", anchor: "export function mergeRequestListing" },
	{ file: "web/collaboration.js", anchor: "export function stateTone" },
	{ file: "web/collaboration.js", anchor: "export function stateLabel" },
	{ file: "web/collaboration.js", anchor: "function agentName(" },
	{ file: "web/collaboration.js", anchor: "export function cardView" },
	{ file: "web/collaboration.js", anchor: "export function cancelRequest" },
	{ file: "web/collaboration.js", anchor: "export function listingRequest" },
	{ file: "web/collaboration.js", anchor: "export function artifactPath" },
	{ file: "web/collaboration.js", anchor: "export function cancelOutcome" },
	{ file: "web/collaboration.js", anchor: "export function downloadOutcome" },
	{ file: "web/collaboration.js", anchor: "export function listingOutcome" },
	{ file: "web/collaboration.js", anchor: "export function targetOptions" },
	{ file: "web/collaboration.js", anchor: "export function fileOriginLabel" },
	{ file: "web/collaboration.js", anchor: "export function fileDeleteText" },
];

export const load = async (src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "collaboration.js")) ? join(root, "collaboration.js") : join(ROOT, "web/collaboration.js");
	const i18n = await import(join(web, "../i18n.js"));
	i18n.setLanguage("ko");
	return { collaboration: await import(web) as typeof Collaboration };
};
