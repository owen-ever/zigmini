// A display fixture for the web 확인함: serves web/ with an in-memory set of representative decisions
// (live question with option descriptions, needs_review question, expired permission, expired ordinary select,
// a submitted confirm and finished work) so the inbox can be rendered and driven without a gateway, OMO or any
// production data. The answer endpoint applies the real revision contract: a stale expectedRevision gets a 409
// with the latest decision, a repeated submissionId is answered once. 127.0.0.1 only; the port is printed as JSON.
import { existsSync } from "node:fs";
import { join, normalize } from "node:path";
import type { ServerWebSocket } from "bun";
import type { DecisionAnswerRequest, DecisionCountersInfo, DecisionInfo, DecisionsPageData } from "../../src/protocol.ts";

const root = new URL("../..", import.meta.url).pathname;
const web = join(root, "web");
let sequence = 0;

type SocketData = { readonly client: true };
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const NOW = Date.parse("2026-10-02T01:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

function decision(patch: Partial<DecisionInfo> & { readonly id: string }): Mutable<DecisionInfo> {
	return {
		revision: 1, ownerConv: "main", scope: "conv:main", workId: null,
		sourceSessionPath: "/sessions/zgw-main.jsonl", sourceRequestId: `src-${patch.id}`, sourceCommandSeq: null,
		legacyActionId: `card-${patch.id}`, method: "select", permission: false, required: true,
		payload: { title: "" }, bindingState: "live", deadlineAt: null, status: "pending",
		submissionId: null, submissionRevision: null, submissionMode: null, answer: null,
		commandId: null, answerRoute: null, supersededBy: null, reason: null,
		createdAt: at(10), updatedAt: at(10), work: null, allowedActions: ["answer"], ...patch,
	};
}

const SCOPE_QUESTION = {
	id: "scope", header: "범위", question: "어디까지 진행할까요?", multiSelect: false,
	options: [{ label: "MVP", description: "로그인과 세션 유지만 먼저 바꿉니다" }, { label: "전체", description: "설정 화면과 오류 처리까지 한 번에 바꿉니다" }],
};
const LANG_QUESTION = {
	id: "lang", question: "어느 언어까지 번역할까요?", multiSelect: true, required: false,
	options: [{ label: "영어" }, { label: "일본어", description: "용어집이 아직 없습니다" }],
};

const decisions = new Map<string, Mutable<DecisionInfo>>([
	decision({
		id: "q-live", method: "question", createdAt: at(3), updatedAt: at(3),
		scope: "work:w1", workId: "w1", work: { id: "w1", title: "로그인 화면 리팩터링", status: "waiting_input", statusReason: null },
		payload: { title: "범위 · 어느 언어까지 번역할까요?", detail: "", options: [], questions: [SCOPE_QUESTION, LANG_QUESTION] },
	}),
	decision({
		id: "q-stale", method: "question", createdAt: at(40), updatedAt: at(20), revision: 4,
		status: "needs_review", bindingState: "unknown", reason: "owner_disconnected", allowedActions: ["recheck"],
		payload: { title: "범위 · 어느 언어까지 번역할까요?", detail: "", options: [], questions: [SCOPE_QUESTION, LANG_QUESTION] },
	}),
	decision({
		id: "p-expired", permission: true, createdAt: at(55), updatedAt: at(25), revision: 5,
		bindingState: "expired", deadlineAt: NOW - 25 * 60_000, reason: "timeout", allowedActions: ["request_permission", "recheck"],
		scope: "work:w2", workId: "w2", work: { id: "w2", title: "릴리스 빌드", status: "waiting_input", statusReason: null },
		payload: { title: "권한 요청: bash", detail: "rm -rf build/ && ./gradlew assembleRelease", options: ["Allow once", "Allow always", "Deny", "Deny with feedback"] },
	}),
	decision({
		id: "s-resume", createdAt: at(70), updatedAt: at(30), revision: 2,
		bindingState: "expired", deadlineAt: NOW - 30 * 60_000, reason: "timeout", allowedActions: ["resume", "recheck"],
		payload: { title: "로그인 유지 방식을 어느 쪽으로 바꿀까요?", options: ["A안: 세션 유지", "B안: 토큰 갱신"] },
	}),
	decision({
		id: "c-submitted", method: "confirm", createdAt: at(80), updatedAt: at(1), revision: 3,
		status: "submitted", submissionId: "11111111-1111-4111-8111-111111111111", submissionRevision: 2, submissionMode: "answer",
		answer: { confirmed: true }, answerRoute: "live_response", allowedActions: [],
		payload: { title: "테스트 DB를 초기화할까요?", detail: "" },
	}),
	decision({
		id: "q-done", method: "question", createdAt: at(120), updatedAt: at(60), revision: 7,
		bindingState: "expired", deadlineAt: NOW - 60 * 60_000, allowedActions: [],
		scope: "work:w3", workId: "w3", work: { id: "w3", title: "문서 번역", status: "completed", statusReason: null },
		payload: { title: "어느 언어까지 번역할까요?", detail: "", options: [], questions: [LANG_QUESTION] },
	}),
].map((d) => [d.id, d] as const));

const submissions = new Map<string, { readonly status: number; readonly body: unknown }>();
const answers: Array<{ readonly id: string; readonly request: DecisionAnswerRequest }> = [];

function counters(): DecisionCountersInfo {
	const list = [...decisions.values()];
	const by = (status: string) => list.filter((d) => d.status === status).length;
	const unresolved = list.filter((d) => ["pending", "submitted", "needs_review"].includes(d.status));
	return { pending: by("pending"), submitted: by("submitted"), needsReview: by("needs_review"), unresolved: unresolved.length, required: unresolved.filter((d) => d.required).length };
}

function page(): DecisionsPageData {
	const list = [...decisions.values()].sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1));
	return { decisions: list, counters: counters(), nextCursor: null };
}

function envelope(type: string, data: unknown, conv = "main"): string {
	return JSON.stringify({ v: 1, id: `qa-${sequence++}`, ts: new Date().toISOString(), conv, type, data });
}

function publish(server: Bun.Server<SocketData>, d: DecisionInfo): void {
	server.publish("clients", envelope("decision.updated", { decision: d, counters: counters() }, "*"));
}

function answer(id: string, request: DecisionAnswerRequest): { readonly status: number; readonly body: unknown } {
	const current = decisions.get(id);
	if (!current) return { status: 404, body: { error: "decision_not_found" } };
	const seen = submissions.get(request.submissionId);
	if (seen) return seen;
	if (request.expectedRevision !== current.revision) return { status: 409, body: { error: "decision_conflict", decision: current } };
	answers.push({ id, request });
	current.revision += 1;
	current.updatedAt = new Date().toISOString();
	if (request.mode === "answer" || request.mode === "resume") {
		current.status = "submitted";
		current.submissionId = request.submissionId;
		current.submissionRevision = request.expectedRevision;
		current.submissionMode = request.mode;
		current.answer = request.response;
		current.answerRoute = request.mode === "answer" ? "live_response" : "follow_up_command";
		current.allowedActions = [];
	} else {
		current.status = "submitted";
		current.reason = `${request.mode}_requested`;
		current.allowedActions = [];
	}
	const result = { status: 200, body: { ...current } };
	submissions.set(request.submissionId, result);
	return result;
}

const server = Bun.serve<SocketData>({
	hostname: "127.0.0.1",
	port: Number(process.env.INBOX_UI_PORT ?? 0),
	async fetch(request, server) {
		const url = new URL(request.url);
		if (url.pathname === "/api/device/status") return Response.json({ state: "trusted" });
		if (url.pathname === "/api/model") return Response.json({ current: null, thinkingLevel: null, options: [] });
		if (url.pathname === "/api/memo") return Response.json({ text: "", images: [] });
		if (url.pathname === "/api/commands") return Response.json([]);
		if (url.pathname === "/api/devices") return Response.json([]);
		if (url.pathname === "/api/decisions") return Response.json(page());
		const answered = /^\/api\/decisions\/([^/]+)\/answer$/.exec(url.pathname);
		if (answered && request.method === "POST") {
			const id = decodeURIComponent(answered[1] ?? "");
			const result = answer(id, (await request.json()) as DecisionAnswerRequest);
			const current = decisions.get(id);
			if (result.status === 200 && current) publish(server, current);
			return Response.json(result.body, { status: result.status });
		}
		// QA controls: what another device or the gateway would do meanwhile.
		const revised = /^\/__qa\/revise\/([^/]+)$/.exec(url.pathname);
		if (revised) {
			// The question changed elsewhere and the event has not reached this client: the next answer is stale.
			const current = decisions.get(decodeURIComponent(revised[1] ?? ""));
			if (!current) return new Response("not found", { status: 404 });
			current.revision += 1;
			current.updatedAt = new Date().toISOString();
			const payload = current.payload as Record<string, unknown>;
			current.payload = { ...payload, options: ["A안: 세션 유지", "B안: 토큰 갱신", "C안: 둘 다 지원"] };
			if (url.searchParams.get("broadcast") === "1") publish(server, current);
			return Response.json(current);
		}
		const delivered = /^\/__qa\/deliver\/([^/]+)$/.exec(url.pathname);
		if (delivered) {
			const current = decisions.get(decodeURIComponent(delivered[1] ?? ""));
			if (!current) return new Response("not found", { status: 404 });
			current.revision += 1;
			current.status = "delivered";
			current.updatedAt = new Date().toISOString();
			publish(server, current);
			return Response.json(current);
		}
		if (url.pathname === "/__qa/answers") return Response.json(answers);
		if (url.pathname === "/ws") {
			return server.upgrade(request, { data: { client: true } }) ? undefined : new Response("upgrade failed", { status: 500 });
		}
		const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
		const path = normalize(join(web, relative));
		if (!path.startsWith(normalize(web)) || !existsSync(path)) return new Response("not found", { status: 404 });
		return new Response(Bun.file(path));
	},
	websocket: {
		open(socket: ServerWebSocket<SocketData>) {
			socket.subscribe("clients");
		},
		message(socket, raw) {
			const message = JSON.parse(String(raw)) as { readonly type?: string; readonly conv?: string };
			if (message.type === "hello") {
				socket.send(envelope("state.snapshot", {
					conversations: [{ id: "main", title: "main", threadId: "/sessions/zgw-main.jsonl", createdAt: at(600) }],
					approvals: [], sessionTransitions: [], omo: "ready", stt: "fake",
				}, "*"));
			} else if (message.type === "history.get") {
				socket.send(envelope("history", { conv: message.conv ?? "main", events: [], hasMore: false, reset: true }, message.conv ?? "main"));
			}
		},
		close() {},
	},
});

console.log(JSON.stringify({ url: `http://127.0.0.1:${server.port}` }));
const stop = () => {
	server.stop(true);
	process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
