import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OmoClient } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter, type WorkRequest } from "../../src/work.ts";
import { type Harness, startHarness } from "./harness.ts";

// Bug 573: a work whose session history is larger than one engine answer (48 MiB) could not report: the report check read
// the whole session without pages and the real engine refused it, so zgw_work_report answered 503 work_unavailable. Each
// scenario below writes a synthetic history over that bound (public filler only), starts a real work on it with the fake
// model, and checks the report and the evidence read. READ lines are the bytes the router read per scenario.

setDefaultTimeout(240_000);

const MIB = 1024 * 1024;
let h: Harness;
let router: WorkRouter | undefined;
let db: Store;
let mainPath: string;
const changes = new EventEmitter();
const errors: unknown[] = [];
const responses: { workId: string; status: number; body: Record<string, unknown>; cursor: string | null }[] = [];
const reconcileFirst = new Set<string>();
const reads: { params: Record<string, unknown>; bytes: number }[] = [];
const arrivals: string[] = [];

const server = Bun.serve({
	hostname: "127.0.0.1", port: 0,
	async fetch(req) {
		if (!router || !h) return new Response("fixture starting", { status: 503 });
		// The bridge reads the agent name from the gateway when a main session opens (improvement 59).
		if (new URL(req.url).pathname === "/api/profile") return Response.json({ nickname: "redacted", agentName: "지그" });
		const request = await req.clone().json() as WorkRequest;
		arrivals.push(request.operation);
		const workId = typeof request.payload.work_id === "string" ? request.payload.work_id : null;
		// Scenario "report before cursor": evidence recovery reads past the report entry before the report call arrives.
		if (request.operation === "report" && workId && reconcileFirst.has(workId)) await router.reconcile(workId).catch((error) => errors.push(error));
		const cursor = request.operation === "report" && workId ? db.workEntryCursor(workId) : null;
		const response = await router.handleHttp(req, true, h.token);
		if (request.operation === "report" && workId) {
			responses.push({ workId, status: response.status, body: await response.clone().json() as Record<string, unknown>, cursor });
			changes.emit("change");
		}
		return response;
	},
});

function signal(label: string, done: () => boolean, timeoutMs = 120_000): Promise<void> {
	return new Promise((resolve, reject) => {
		const check = () => { if (done()) { clearTimeout(timer); changes.off("change", check); resolve(); } };
		const timer = setTimeout(() => { changes.off("change", check); reject(new Error(`timed out: ${label}`)); }, timeoutMs);
		changes.on("change", check);
		check();
	});
}

/** A session file of `mib` one-MiB public filler entries (ids history-0 …), written where the work will open it. */
function writeHistory(path: string, mib: number): string {
	const start = Date.parse("2026-01-01T00:00:00.000Z");
	const lines = [JSON.stringify({ type: "session", version: 3, id: crypto.randomUUID(), timestamp: new Date(start).toISOString(), cwd: h.workDir })];
	const filler = "x".repeat(MIB);
	for (let i = 0; i < mib; i++) {
		lines.push(JSON.stringify({ type: "custom", customType: "public-fixture", id: `history-${i}`, parentId: i === 0 ? null : `history-${i - 1}`,
			timestamp: new Date(start + (i + 1) * 1000).toISOString(), data: filler }));
	}
	writeFileSync(path, `${lines.join("\n")}\n`);
	return `history-${mib - 1}`;
}

beforeAll(async () => {
	h = await startHarness({ workUrl: `http://127.0.0.1:${server.port}`, onEvent: (event) => {
		router?.onEvent(event);
		// A test-owned Allow once for each native tool permission (the read-only session asks before zgw_work_report), as in
		// work-routing.contract.test.ts; no preset or global policy changes.
		if (event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("Allow once")) {
			h?.omo.send({ type: "extension_ui_response", sessionId: event.sessionId, id: event.id, value: "Allow once" });
		}
	} });
	db = new Store(join(h.home, "large-session-db"));
	db.createConversation("main", "main");
	mainPath = join(h.sessionDir, "large-session-main.jsonl");
	db.setThread("main", mainPath);
	const omo = h.omo;
	const proxy = new Proxy(omo, {
		get(target, prop) {
			if (prop === "command") return async <T>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
				const result = await target.command<T>(type, params);
				if (type === "get_entries") reads.push({ params: { ...params, sessionId: undefined }, bytes: Buffer.byteLength(JSON.stringify(result)) });
				return result;
			};
			const value: unknown = Reflect.get(target, prop, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	}) as OmoClient;
	router = new WorkRouter(db, proxy, { sessionDir: h.sessionDir, permissionPreset: "read-only", ackTimeoutMs: 30_000,
		onPublished() {}, onUpdate: () => changes.emit("change"), onError: (error) => { errors.push(error); changes.emit("change"); } });
	await router.onStatus("ready");
	await h.omo.command("open_session", { sessionPath: mainPath, cwd: h.workDir, kind: "interactive", permissionPreset: "read-only",
		retain_on_disconnect: true, context: { zgw_conv: "main" }, auto_title: false });
}, 120_000);
afterAll(async () => { router?.stop(); await server.stop(true); await h?.stop(); }, 180_000);

const control = (operation: string, gate: string, method: string) =>
	fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(120_000) });

/** Starts a work on a large history, sets its cursor while the model is held, and returns its report answer. */
async function scenario(name: string, mib: number, cursor: (last: string) => string | null, reportAfterReconcile = false) {
	const requestKey = JSON.stringify([mainPath, `start-${name}`]);
	const sessionPath = join(h.sessionDir, `zgw-work-${createHash("sha256").update(requestKey).digest("hex")}.jsonl`);
	const last = writeHistory(sessionPath, mib);
	const gate = `large_${name.replaceAll("-", "_")}`;
	try {
		expect((await control("hold", gate, "POST")).status).toBe(200);
		const entered = control("entered", gate, "GET");
		const started = await fetch(`http://127.0.0.1:${server.port}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "start", sourceSessionPath: mainPath, requestKey,
				payload: { title: name, goal: "bug 573", cwd: h.workDir, instructions: `fixture:hold:${gate}` } }),
			signal: AbortSignal.timeout(120_000),
		});
		expect(started.status).toBe(200);
		const workId = ((await started.json()) as { work: { id: string } }).work.id;
		expect((await entered).status).toBe(200);
		const set = cursor(last);
		if (set !== null) db.setWorkEntryCursor(workId, set);
		if (reportAfterReconcile) reconcileFirst.add(workId);
		const readsBefore = reads.length;
		expect((await control("release", gate, "POST")).status).toBe(200);
		try {
			await signal(`${name} report answer`, () => responses.some((r) => r.workId === workId), 90_000);
		} catch (error) {
			const model = h.fakeModelRequests().slice(-3).map((r) => ({ roles: r.roles, tools: r.tools.length, user: r.userMessages.map((u) => u.slice(0, 160)) }));
			console.log(`DIAG ${JSON.stringify({ scenario: name, work: db.getWork(workId), commands: db["listWorkCommands"](workId).map((c) => [c.seq, c.delivery, c.error]),
				errors: errors.map(String).slice(-5), reads: reads.slice(readsBefore), model })}`);
			const events = h.events.filter((e) => e.type !== "message_update").slice(-40).map((e) => [e.type, (e as { toolName?: unknown }).toolName ?? null, String(e.sessionId ?? "").slice(0, 8)]);
			console.log(`DIAG_EVENTS ${JSON.stringify({ arrivals, events })}`);
			console.log(`DIAG_LOG ${h.processLog().split("\n").slice(-80).map((line) => line.slice(0, 300)).join("\n")}`);
			throw error;
		}
		const answer = responses.find((r) => r.workId === workId)!;
		const read = reads.slice(readsBefore);
		console.log(`READ ${JSON.stringify({ scenario: name, mib, cursorAtReport: answer.cursor, status: answer.status, error: answer.body.error ?? null,
			calls: read.length, bytes: read.reduce((sum, r) => sum + r.bytes, 0), params: read.map((r) => r.params) })}`);
		return { workId, answer, last };
	} finally {
		reconcileFirst.clear();
		const open = await h.omo.command<{ sessions: { sessionId: string; sessionPath: string; status: string }[] }>("list_sessions", { include_workers: true });
		for (const session of open.sessions) {
			if (session.sessionPath === sessionPath && session.status === "open") await h.omo.command("close_session", { sessionId: session.sessionId }).catch(() => undefined);
		}
		rmSync(sessionPath, { force: true });
	}
}

async function expectReported(result: Awaited<ReturnType<typeof scenario>>) {
	expect({ status: result.answer.status, error: result.answer.body.error ?? null }).toEqual({ status: 200, error: null });
	await signal("completed", () => db.getWork(result.workId)?.status === "completed", 30_000);
}

test("a report is accepted on a history over 48 MiB when the work has no cursor yet (about 80 MiB, as work 8a5b5044)", async () => {
	await expectReported(await scenario("no-cursor", 80, () => null));
});

test("a report is accepted when the entries after the cursor are larger than one answer", async () => {
	await expectReported(await scenario("old-cursor", 52, () => "history-0"));
});

test("a report is accepted when the engine no longer knows the cursor", async () => {
	await expectReported(await scenario("lost-cursor", 52, () => "zgw-missing-entry"));
});

test("a report is accepted when evidence recovery already read past it", async () => {
	await expectReported(await scenario("report-before-cursor", 52, (last) => last, true));
});

test("evidence recovery reads a history over 48 MiB without a refusal", () => {
	const refused = errors.filter((error) => String(error).includes("larger than one answer"));
	expect(refused.map(String)).toEqual([]);
});
