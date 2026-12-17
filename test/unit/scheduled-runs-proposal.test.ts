import { afterEach, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_TOOL_CLIENT_HEADER, AGENT_TOOL_NONCE_HEADER, AgentToolClients } from "../../src/agent/tool-permissions.ts";
import { DecisionService } from "../../src/decisions.ts";
import type { OmoStatus } from "../../src/omo/client.ts";
import { SCHEDULED_RUNS_PATH, ScheduledRunsApi } from "../../src/schedule/api.ts";
import { ScheduleProposals } from "../../src/schedule/proposals.ts";
import { ScheduledRunLoop } from "../../src/schedule/runs.ts";
import type { ContentResult } from "../../src/schedule/script-runner.ts";
import { SCHEDULE_PROPOSAL_WARNING, say, serverLanguage, setServerLanguage } from "../../src/server-text.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";

/**
 * Improvement 477 todo 8: main proposes a scheduled run, the operator approves it on a confirm card. Real Store, real
 * WorkRouter HTTP surface, real DecisionService HTTP surface and real owner check (AgentToolClients); only the engine
 * session list is a fake the test controls.
 */

const TZ = "Asia/Seoul";
const ORIGIN = "http://127.0.0.1:18766";
const HOST = "127.0.0.1:18766";
const TOKEN = "test-token";
const MAIN = "/sessions/main.jsonl";
const AGENT = "/sessions/agent.jsonl";
const WORK = "/sessions/work.jsonl";
const START = Date.parse("2026-12-17T08:00:00+09:00");

type Identity = { readonly sessionId: string; readonly sessionPath: string; readonly role: string; readonly conv?: string; readonly workId?: string };

/** The engine's session list and the bridge's zgw.work_identity answer; every other command answers an empty object. */
class FakeEngine {
	currentStatus: OmoStatus = "ready";
	readonly sessions = new Map<string, Identity>([
		["main-1", { sessionId: "main-1", sessionPath: MAIN, role: "main", conv: "main" }],
		["agent-1", { sessionId: "agent-1", sessionPath: AGENT, role: "main", conv: "agent-conv" }],
	]);
	async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		const answer = (): unknown => {
			if (type === "list_sessions") return { sessions: [...this.sessions.values()].map((s) => ({ ...s, status: "open" })) };
			if (type === "extension_request" && params.name === "zgw.work_identity") return this.sessions.get(String(params.sessionId));
			if (type === "open_session") return { sessionId: "work-1" };
			return {};
		};
		return answer() as T;
	}
	send(): void {}
}

const cleanups: (() => void)[] = [];
const originalLanguage = serverLanguage();
afterEach(() => {
	setSystemTime();
	setServerLanguage(() => originalLanguage);
	for (const cleanup of cleanups.splice(0)) cleanup();
});

async function harness() {
	setSystemTime(new Date(START));
	setServerLanguage(() => "ko");
	const dir = mkdtempSync(join(tmpdir(), "zgw-sched-proposal-"));
	const cwd = mkdtempSync(join(tmpdir(), "zgw-sched-proposal-cwd-"));
	const store = new Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	store.createConversation("agent-conv", "Agent", "agent-1");
	store.setThread("agent-conv", AGENT);
	const engine = new FakeEngine();
	const clients = new AgentToolClients({ webOrigins: [ORIGIN], generation: "gen-test", currentDevice: () => null, deviceRevision: () => "r" });
	const published: unknown[] = [];
	const publish = (event: unknown) => { published.push(event); };
	const loop = new ScheduledRunLoop({
		store, timeZone: TZ, sessionDir: "/sessions", slot: "a", clock: () => Date.now(),
		runContent: async (): Promise<ContentResult> => ({ kind: "empty" }),
		admit: (operation) => operation(), dispatch: () => {}, notify: () => {}, publish,
	});
	const api = new ScheduledRunsApi({
		store, loop, runContent: async (): Promise<ContentResult> => ({ kind: "empty" }), timeZone: TZ, defaultCwd: cwd,
		clock: () => Date.now(), publish, owner: (req, trusted) => clients.principal(req, { trusted, device: null }),
	});
	const decisions = new DecisionService(store, {
		liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
	}, () => {});
	decisions.useToolPrincipal((req) => clients.principal(req, { trusted: true, device: null }));
	decisions.useScheduleChanged(() => publish({ type: "scheduled-runs.updated", conv: "*" }));
	const router = new WorkRouter(store, engine, {
		sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {}, onDecisionsChanged: () => decisions.refresh(),
		schedules: new ScheduleProposals({
			store, timeZone: TZ, defaultCwd: cwd, clock: () => Date.now(),
			listSchedules: async () => {
				const req = new Request(`${ORIGIN}${SCHEDULED_RUNS_PATH}`);
				return (await api.handle(req, new URL(req.url), true))!.json();
			},
		}),
	});
	await router.onStatus("ready");
	cleanups.push(() => {
		router.stop();
		decisions.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
		rmSync(cwd, { recursive: true, force: true });
	});
	const issued = clients.issue(new Request(`${ORIGIN}/api/agent-tool-client`, { method: "POST", headers: { host: HOST, origin: ORIGIN, [AGENT_TOOL_CLIENT_HEADER]: "1" } }), { trusted: true, device: null });
	const cookie = (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
	const nonce = ((await issued.json()) as { pageNonce: string }).pageNonce;
	const ownerHeaders = { host: HOST, origin: ORIGIN, [AGENT_TOOL_CLIENT_HEADER]: "1", cookie, [AGENT_TOOL_NONCE_HEADER]: nonce };
	let calls = 0;
	const work = async (operation: string, payload: Record<string, unknown>, source = MAIN) => {
		const body = { operation, payload, sourceSessionPath: source, requestKey: JSON.stringify([source, `call-${++calls}`]) };
		const response = await router.handleHttp(new Request("http://127.0.0.1/internal/work", {
			method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body),
		}), true, TOKEN);
		return { status: response.status, body: await response.json() as any };
	};
	const answer = async (id: string, confirmed: boolean, owner: boolean, submissionId: string = crypto.randomUUID(), revision = store.getDecision(id)!.revision) => {
		const response = await decisions.handleHttp(new Request(`${ORIGIN}/api/decisions/${id}/answer`, {
			method: "POST", headers: { "content-type": "application/json", ...(owner ? ownerHeaders : { host: HOST, origin: ORIGIN }) },
			body: JSON.stringify({ expectedRevision: revision, submissionId, mode: "answer", response: { confirmed } }),
		}));
		return { status: response.status, body: await response.json() as any };
	};
	const dismiss = async (id: string) => {
		const response = await decisions.handleHttp(new Request(`${ORIGIN}/api/decisions/${id}/dismiss`, {
			method: "POST", headers: { "content-type": "application/json", ...ownerHeaders },
			body: JSON.stringify({ expectedRevision: store.getDecision(id)!.revision }),
		}));
		return { status: response.status, body: await response.json() as any };
	};
	const web = async (method: string, path: string, body?: unknown) => {
		const req = new Request(`${ORIGIN}${SCHEDULED_RUNS_PATH}${path}`, { method, headers: { ...ownerHeaders, "content-type": "application/json" },
			...(body === undefined ? {} : { body: JSON.stringify(body) }) });
		const response = await api.handle(req, new URL(req.url), true);
		return { status: response!.status, body: await response!.json() as any };
	};
	const fields = (extra: Record<string, unknown> = {}) => ({ name: "메일 확인", rule: { kind: "daily", time: "09:00" }, contentKind: "script",
		content: "printf '받은 메일을 확인하고 할 일 목록을 보고하세요\\n'\n", cwd, ...extra });
	return { store, engine, decisions, router, published, work, answer, dismiss, web, fields, cwd };
}

type Harness = Awaited<ReturnType<typeof harness>>;

async function proposeCreate(h: Harness, extra: Record<string, unknown> = {}) {
	const proposed = await h.work("schedule_propose", { action: "create", fields: h.fields(extra) });
	expect(proposed.status).toBe(200);
	return proposed.body.decision_id as string;
}

test("main proposes a script schedule, the card shows it, and the owner's approval creates it once", async () => {
	const h = await harness();
	const id = await proposeCreate(h);
	expect(h.store.listScheduledRuns()).toHaveLength(0);
	const open = h.decisions.list().decisions;
	expect(open).toHaveLength(1);
	const card = open[0]!;
	expect(card.id).toBe(id);
	expect(card).toMatchObject({ method: "confirm", permission: false, required: false, allowedActions: ["answer"] });
	const payload = card.payload as Record<string, unknown>;
	expect(payload.purpose).toBe("scheduled_run_proposal");
	expect(payload.proposalDigest).toMatch(/^[0-9a-f]{64}$/);
	expect(payload.title).toBe("예약 작업으로 만들까요?");
	expect(String(payload.detail)).toContain("printf '받은 메일을 확인하고 할 일 목록을 보고하세요\\n'");
	expect(String(payload.detail)).toContain(TZ);
	expect(h.store.scheduledRunProposal(id)?.state).toBe("open");

	const approved = await h.answer(id, true, true);
	expect(approved.status).toBe(200);
	expect(approved.body).toMatchObject({ status: "closed", allowedActions: [] });
	const runs = h.store.listScheduledRuns();
	expect(runs).toHaveLength(1);
	expect(runs[0]).toMatchObject({ name: "메일 확인", createdBy: "main", contentKind: "script", cwd: h.cwd });
	expect(h.store.scheduledRunProposal(id)).toMatchObject({ state: "applied", scheduleId: runs[0]!.id });
	expect(h.published).toContainEqual({ type: "scheduled-runs.updated", conv: "*" });
});

test("the card opens with the warning, before the details and the content block, in Korean and English", async () => {
	const h = await harness();
	for (const [language, kind, content] of [["ko", "script", "printf 'x\\n'\n"], ["en", "text", "메일 확인"]] as const) {
		setServerLanguage(() => language);
		const id = await proposeCreate(h, { contentKind: kind, content });
		const detail = String((h.store.getDecision(id)!.payload as Record<string, unknown>).detail);
		const warning = say(SCHEDULE_PROPOSAL_WARNING[kind]);
		expect(detail.startsWith(`${warning}\n\n`)).toBe(true);
		expect(detail.indexOf(warning)).toBeLessThan(detail.indexOf(kind === "script" ? "```sh" : "```text"));
	}
});

test("a fresh proposal card waits for the owner's answer and is not marked as a question asked again", async () => {
	const h = await harness();
	const id = await proposeCreate(h);
	expect(h.decisions.get(id)).toMatchObject({ status: "pending", bindingState: "live", reason: null, allowedActions: ["answer"] });
});

test("schedule_list answers the settings list with open proposals", async () => {
	const h = await harness();
	const id = await proposeCreate(h);
	const listed = await h.work("schedule_list", {});
	expect(listed.status).toBe(200);
	expect(listed.body).toMatchObject({ timeZone: TZ, schedules: [] });
	expect(listed.body.proposals).toEqual([expect.objectContaining({ decisionId: id, state: "open", action: "create", name: "메일 확인" })]);
});

test("a work session cannot use the schedule tools", async () => {
	const h = await harness();
	const work = h.store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: "/work", sessionPath: WORK, thinkingLevel: null,
		requestKey: "k-work", sourceSessionPath: MAIN, payload: { instructions: "go" } }).work;
	h.engine.sessions.set("work-1", { sessionId: "work-1", sessionPath: WORK, role: "work", workId: work.id, conv: "main" });
	for (const operation of ["schedule_propose", "schedule_list"]) {
		const refused = await h.work(operation, { action: "create", fields: h.fields() }, WORK);
		expect(refused).toEqual({ status: 403, body: { error: "role_forbidden" } });
	}
	expect(h.decisions.list().decisions).toHaveLength(0);
});

test("a registered agent's main session in another conversation cannot use the schedule tools", async () => {
	const h = await harness();
	for (const operation of ["schedule_propose", "schedule_list"]) {
		const refused = await h.work(operation, { action: "create", fields: h.fields() }, AGENT);
		expect(refused).toEqual({ status: 403, body: { error: "role_forbidden" } });
	}
	expect(h.decisions.list().decisions).toHaveLength(0);
});

test("a rejected proposal creates nothing", async () => {
	const h = await harness();
	const id = await proposeCreate(h);
	const rejected = await h.answer(id, false, true);
	expect(rejected.status).toBe(200);
	expect(h.store.listScheduledRuns()).toHaveLength(0);
	expect(h.store.scheduledRunProposal(id)?.state).toBe("rejected");
	expect(h.store.getDecision(id)?.status).toBe("closed");
});

test("deleting the card from the inbox rejects the proposal, so nothing lists or applies it later", async () => {
	const h = await harness();
	const id = await proposeCreate(h);
	const dismissed = await h.dismiss(id);
	expect(dismissed.status).toBe(200);
	expect(h.store.getDecision(id)?.status).toBe("closed");
	expect(h.store.scheduledRunProposal(id)).toMatchObject({ state: "rejected", reason: "dismissed" });
	const listed = await h.work("schedule_list", {});
	expect(listed.body.proposals).toEqual([]);
	const late = await h.answer(id, true, true);
	expect(late.status).toBe(409);
	expect(late.body.error).toBe("decision_conflict");
	expect(h.store.listScheduledRuns()).toHaveLength(0);
	expect(h.store.scheduledRunProposal(id)).toMatchObject({ state: "rejected", reason: "dismissed" });
});

test("a second approval of the same card applies nothing more", async () => {
	const h = await harness();
	const id = await proposeCreate(h);
	const submission = crypto.randomUUID();
	expect((await h.answer(id, true, true, submission)).status).toBe(200);
	const replay = await h.answer(id, true, true, submission, 1);
	expect(replay.status).toBe(200);
	const again = await h.answer(id, true, true);
	expect(again.status).toBe(409);
	expect(again.body.error).toBe("decision_conflict");
	expect(h.store.listScheduledRuns()).toHaveLength(1);
});

test("an update proposal whose schedule was edited on the web before approval ends in conflict", async () => {
	const h = await harness();
	const created = await h.web("POST", "", h.fields({ contentKind: "text", content: "메일 확인" }));
	expect(created.status).toBe(201);
	const run = created.body.schedule;
	const proposed = await h.work("schedule_propose", { action: "update", scheduleId: run.id, expectedRevision: run.revision, fields: { rule: { kind: "daily", time: "10:00" } } });
	expect(proposed.status).toBe(200);
	const id = proposed.body.decision_id as string;
	expect((h.store.getDecision(id)!.payload as Record<string, unknown>).title).toBe("예약을 바꿀까요?");
	const edited = await h.web("PUT", `/${run.id}`, { ...h.fields({ contentKind: "text", content: "메일 확인" }), name: "웹에서 고침", expectedRevision: run.revision });
	expect(edited.status).toBe(200);
	const approved = await h.answer(id, true, true);
	expect(approved.status).toBe(200);
	expect(h.store.scheduledRunProposal(id)).toMatchObject({ state: "conflict", reason: "revision_conflict" });
	expect(h.store.getScheduledRun(run.id)).toMatchObject({ name: "웹에서 고침", rule: { kind: "daily", time: "09:00" }, revision: 2 });
	const listed = await h.work("schedule_list", {});
	expect(listed.body.proposals).toEqual([expect.objectContaining({ decisionId: id, state: "conflict", reason: "revision_conflict" })]);
});

test("a proposed script holding a secret is refused before any card", async () => {
	const h = await harness();
	const secret = ["gh", "p_", "Zq8RtX2mLk9VwB4nYc7HdJ3fGs6PaE1uKo5T"].join("");
	const refused = await h.work("schedule_propose", { action: "create", fields: h.fields({ content: `curl -H 'Authorization: token ${secret}' https://example.com\n` }) });
	expect(refused).toEqual({ status: 400, body: { error: "secret_in_script", findings: [{ kind: "token", count: 1 }] } });
	expect(h.decisions.list().decisions).toHaveLength(0);
});

test("an approval without the owner's identity leaves the card open and creates nothing", async () => {
	const h = await harness();
	const id = await proposeCreate(h);
	const refused = await h.answer(id, true, false);
	expect(refused.status).toBe(403);
	expect(refused.body.error).toBe("schedule_principal_required");
	expect(h.store.listScheduledRuns()).toHaveLength(0);
	expect(h.store.getDecision(id)).toMatchObject({ status: "pending", submissionId: null });
	expect(h.decisions.get(id).allowedActions).toEqual(["answer"]);
	expect(h.store.scheduledRunProposal(id)?.state).toBe("open");
});

test("a once schedule whose time passes before approval ends in conflict", async () => {
	const h = await harness();
	const id = await proposeCreate(h, { rule: { kind: "once", date: "2026-12-17", time: "09:00" } });
	setSystemTime(new Date(Date.parse("2026-12-17T09:00:01+09:00")));
	const approved = await h.answer(id, true, true);
	expect(approved.status).toBe(200);
	expect(h.store.listScheduledRuns()).toHaveLength(0);
	expect(h.store.scheduledRunProposal(id)).toMatchObject({ state: "conflict", reason: "once_in_past" });
});
