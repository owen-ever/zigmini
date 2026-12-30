import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 504: main's zgw_work_retitle changes only a work's display title.

export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly status: typeof import("../../src/work-status.ts");
	readonly bridge: typeof import("../../host/omo-bridge/task-control.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work.ts", anchor: "export function workTitle(" },
	{ file: "src/work.ts", anchor: 'if (request.operation === "retitle") {' },
	{ file: "src/work.ts", anchor: '"precomment", "merge", "retitle", "schedule_list", "schedule_propose", "heavy_order"].includes(String(body.operation))', lines: 1 },
	{ file: "src/store.ts", anchor: "retitleWork(workId: string, title: string): WorkItem {" },
	{ file: "host/omo-bridge/task-control.ts", anchor: 'for (const operation of isMain ? ["start", "send", "list", "get", "cancel", "close", "hold", "check", "publish", "report", "retitle"]', lines: 1 },
];

const MAIN = "/sessions/main.jsonl";
const OTHER = "/sessions/other.jsonl";
const TOKEN = "retitle-guard-token";

type Identity = { role: string; conv?: string; workId?: string };
type Call = (payload: Record<string, unknown>, source?: string) => Promise<Record<string, unknown>>;

async function withRouter(m: Modules, run: (t: {
	store: InstanceType<Modules["store"]["Store"]>;
	router: InstanceType<Modules["work"]["WorkRouter"]>;
	call: Call;
	retitled: string[];
	updates: number;
	omoCalls: string[];
	identity: (source: string, value: Identity) => void;
	work: (conv: string, title: string) => string;
}) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-retitle-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	store.createConversation("other", "other");
	store.setThread("other", OTHER);
	const identities = new Map<string, Identity>([[MAIN, { role: "main", conv: "main" }], [OTHER, { role: "main", conv: "other" }]]);
	const omoCalls: string[] = [];
	const ids = new Map<string, string>();
	const omo = {
		currentStatus: "ready",
		async command(type: string, params: Record<string, unknown> = {}) {
			omoCalls.push(type);
			if (type === "list_sessions") return { sessions: [...identities.keys()].map((path) => ({ sessionId: `s:${path}`, sessionPath: path, status: "open" })) };
			if (type === "extension_request" && params.name === "zgw.work_identity") {
				const path = [...identities.keys()].find((p) => `s:${p}` === params.sessionId)!;
				return { ...identities.get(path), sessionPath: path };
			}
			return {};
		},
		send(frame: { type?: string }) { omoCalls.push(`send:${frame.type ?? ""}`); },
	};
	const retitled: string[] = [];
	const state = { updates: 0 };
	const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {},
		onUpdate() { state.updates++; }, onRetitled(work) { retitled.push(work.title); }, onError() {} });
	let key = 0;
	try {
		await router.onStatus("ready");
		omoCalls.length = 0;
		await run({
			store, router, retitled, omoCalls,
			get updates() { return state.updates; },
			call: async (payload, source = MAIN) =>
				await router.request({ operation: "retitle", payload, sourceSessionPath: source, requestKey: JSON.stringify([source, `k${++key}`]) }) as Record<string, unknown>,
			identity: (source, value) => { identities.set(source, value); },
			work: (conv, title) => {
				const { work, command } = store.createWork({ ownerConv: conv, title, goal: "goal", cwd: "/work", sessionPath: `/sessions/w-${ids.size}.jsonl`,
					requestKey: `start-${ids.size}`, sourceSessionPath: conv === "main" ? MAIN : OTHER, payload: { instructions: "i" } });
				store.setWorkCommandDelivery(command.id, "accepted");
				store.recordWorkUpdate(work.id, { sourceKey: `r-${ids.size}`, kind: "progress", commandSeq: command.seq, summary: "half", details: {} });
				ids.set(work.id, title);
				return work.id;
			},
		});
	} finally {
		router.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const refused = (code: string, status: number) => (error: unknown) =>
	(error as { code?: string }).code === code && (error as { status?: number }).status === status;

/** Everything a retitle must leave alone: the work row without its title, its commands, its reports and the stored events. */
function snapshot(store: InstanceType<Modules["store"]["Store"]>, workId: string) {
	const { title: _title, ...work } = store.getWork(workId)!;
	return { work, commands: store["listWorkCommands"](workId), updates: store["listWorkUpdates"](workId),
		events: store.recentEvents("main", 100), unreported: store.unreportedWorkUpdates("main") };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "retitle-changes-only-the-display-title-and-wakes-nothing", run: (m) => withRouter(m, async (t) => {
		const id = t.work("main", "핫픽스 2.1.1-beta");
		const before = snapshot(t.store, id);
		const result = await t.call({ work_id: id, title: "  배포 2.2.0-beta  " });
		deepStrictEqual(result, { work_id: id, title: "배포 2.2.0-beta", previous_title: "핫픽스 2.1.1-beta", changed: true });
		strictEqual(t.store.getWork(id)!.title, "배포 2.2.0-beta");
		deepStrictEqual(snapshot(t.store, id), before, "id, status, reason, goal, cwd, session, times, commands, reports and events stay");
		deepStrictEqual(t.retitled, ["배포 2.2.0-beta"], "one display refresh with the stored title");
		strictEqual(t.updates, 0, "no work update callback, so no main wake");
		deepStrictEqual(t.omoCalls.filter((c) => c !== "list_sessions" && c !== "extension_request"), [], "no command, send or session open");
	}) },
	{ name: "retitle-with-the-same-title-changes-and-refreshes-nothing", run: (m) => withRouter(m, async (t) => {
		const id = t.work("main", "같은 제목");
		const updatedAt = t.store.getWork(id)!.updatedAt;
		deepStrictEqual(await t.call({ work_id: id, title: " 같은 제목 " }), { work_id: id, title: "같은 제목", previous_title: "같은 제목", changed: false });
		deepStrictEqual([t.retitled, t.store.getWork(id)!.updatedAt], [[], updatedAt]);
	}) },
	{ name: "retitle-refuses-empty-blank-multiline-and-over-long-titles", run: (m) => withRouter(m, async (t) => {
		const id = t.work("main", "원래 제목");
		strictEqual(m.work.WORK_TITLE_MAX, 200);
		for (const title of ["", "   ", "첫 줄\n둘째 줄", "a\rb", "x".repeat(201), 42, null, undefined]) {
			await rejects(t.call({ work_id: id, title }), refused("invalid_title", 400), JSON.stringify(title));
		}
		strictEqual(t.store.getWork(id)!.title, "원래 제목");
		deepStrictEqual(t.retitled, []);
		const longest = "가".repeat(200);
		strictEqual((await t.call({ work_id: id, title: ` ${longest} ` })).title, longest, "200 characters after trimming are accepted");
		strictEqual(m.work.workTitle(" 한 줄 "), "한 줄");
	}) },
	{ name: "retitle-is-refused-for-another-conversations-work-a-work-or-agent-session-and-an-unknown-work", run: (m) => withRouter(m, async (t) => {
		const mine = t.work("main", "main의 작업");
		const theirs = t.work("other", "다른 대화의 작업");
		await rejects(t.call({ work_id: theirs, title: "가로채기" }), refused("work_owner_mismatch", 403));
		await rejects(t.call({ work_id: mine, title: "가로채기" }, OTHER), refused("work_owner_mismatch", 403));
		await rejects(t.call({ work_id: "missing", title: "없음" }), refused("work_not_found", 404));
		t.identity(MAIN, { role: "work", workId: mine });
		await rejects(t.call({ work_id: mine, title: "작업 세션" }), refused("source_role_forbidden", 403));
		t.identity(MAIN, { role: "agent", conv: "main" });
		await rejects(t.call({ work_id: mine, title: "등록 에이전트" }), refused("source_role_forbidden", 403));
		deepStrictEqual([t.store.getWork(mine)!.title, t.store.getWork(theirs)!.title, t.retitled], ["main의 작업", "다른 대화의 작업", []]);
	}) },
	{ name: "the-internal-work-route-accepts-retitle-and-the-status-feed-publishes-the-new-title", run: (m) => withRouter(m, async (t) => {
		const id = t.work("main", "옛 제목");
		const published: { rev: number; items: readonly { id: string; title: string }[]; slots: readonly ({ id: string; title: string } | null)[] }[] = [];
		const judge = { verdict: () => ({ state: "running" as const, since: 0 }), childModels: () => [] };
		const feed = new m.status.WorkStatusFeed(t.store, { activity: () => ({ rev: 0, state: "idle" }) as never }, judge as never, (data) => published.push(data));
		feed.refresh();
		const post = async (operation: string) => {
			const response = await t.router.handleHttp(new Request("http://127.0.0.1/internal/work", { method: "POST",
				headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
				body: JSON.stringify({ operation, requestKey: JSON.stringify([MAIN, operation]), sourceSessionPath: MAIN, payload: { work_id: id, title: "새 제목" } }) }), true, TOKEN);
			return [response.status, await response.json()];
		};
		deepStrictEqual(await post("rename"), [400, { error: "invalid_work_request" }], "an unknown operation is still refused");
		deepStrictEqual(await post("retitle"), [200, { work_id: id, title: "새 제목", previous_title: "옛 제목", changed: true }]);
		feed.refresh();
		strictEqual(published.length, 2, "one new revision after the retitle");
		const last = published.at(-1)!;
		deepStrictEqual([last.items.find((item) => item.id === id)?.title, last.slots.find((item) => item?.id === id)?.title], ["새 제목", "새 제목"]);
	}) },
	{ name: "only-a-main-session-gets-the-retitle-tool-and-it-posts-the-retitle-operation", run: async (m) => {
		type Api = Parameters<Modules["bridge"]["default"]>[0];
		type Tool = Parameters<Api["registerTool"]>[0];
		const register = (context: Record<string, string>, kind: string) => {
			const tools = new Map<string, Tool>();
			m.bridge.default({ sessionKind: kind, sessionContext: context, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
				on() {}, registerTool(tool: Tool) { tools.set(tool.name, tool); }, appendEntry() {} } as unknown as Api);
			return tools;
		};
		const main = register({ zgw_role: "main", zgw_conv: "main" }, "interactive");
		strictEqual(register({ zgw_role: "work", zgw_work: "w" }, "worker").has("zgw_work_retitle"), false, "a work session");
		strictEqual(register({ zgw_role: "agent", zgw_conv: "c", zgw_agent: "a" }, "interactive").has("zgw_work_retitle"), false, "a registered agent");
		strictEqual(register({ zgw_role: "main", zgw_conv: "main" }, "worker").has("zgw_work_retitle"), false, "a child task");
		const tool = main.get("zgw_work_retitle");
		ok(tool, "main has the tool");
		deepStrictEqual((tool.parameters as { required: string[] }).required, ["work_id", "title"]);
		const posted: unknown[] = [];
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
			posted.push(await req.json());
			return Response.json({ changed: true });
		} });
		const dir = mkdtempSync(join(tmpdir(), "zgw-work-retitle-tool-"));
		const saved = { url: process.env.ZGW_WORK_URL, token: process.env.ZGW_OMO_TOKEN_FILE };
		try {
			writeFileSync(join(dir, "token"), TOKEN);
			process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
			process.env.ZGW_OMO_TOKEN_FILE = join(dir, "token");
			const context = { sessionManager: { getSessionFile: () => MAIN, getEntries: () => [] } };
			await tool.execute("retitle-call", { work_id: "w1", title: "새 제목" }, undefined, undefined, context);
			deepStrictEqual(posted, [{ operation: "retitle", requestKey: JSON.stringify([MAIN, "retitle-call"]), sourceSessionPath: MAIN, payload: { work_id: "w1", title: "새 제목" } }]);
		} finally {
			server.stop(true);
			if (saved.url === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = saved.url;
			if (saved.token === undefined) delete process.env.ZGW_OMO_TOKEN_FILE; else process.env.ZGW_OMO_TOKEN_FILE = saved.token;
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const load = async (src: string, root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	status: await import(join(src, "work-status.ts")),
	bridge: await import(join(root, "host/omo-bridge/task-control.ts")),
});
