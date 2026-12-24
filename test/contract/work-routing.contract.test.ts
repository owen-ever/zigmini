import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { EventEmitter } from "node:events";
import { Store, type StoredEvent, type WorkItem } from "../../src/store.ts";
import { WorkRouter, type WorkRequest, type WorkRouterOptions } from "../../src/work.ts";
import { Hub } from "../../src/hub.ts";
import { DialogGate } from "../../src/approvals.ts";
import { type Harness, startHarness } from "./harness.ts";

setDefaultTimeout(60_000);

type OpenResult = { readonly sessionId: string; readonly attached?: boolean };
type PermissionAsked = { readonly id: string; readonly sessionID: string; readonly permission: string; readonly metadata: Readonly<Record<string, unknown>> };
type PermissionReplied = { readonly requestID: string; readonly sessionID: string; readonly reply: string };
type PermissionRequest = Awaited<ReturnType<typeof startPermission>>;
type PermissionRun = {
	readonly outgoing: Readonly<Record<string, unknown>>;
	readonly source: { readonly rpcRequestId: string; readonly nativeRequestId: string; readonly nativeSessionId: string; readonly routingSessionId: string; readonly toolCallId: string };
	readonly receipt: PermissionReplied;
};
type Snapshot = {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly activeTools: readonly string[];
	readonly asked: readonly PermissionAsked[];
	readonly replied: readonly PermissionReplied[];
	readonly inputs: readonly { inputId: string; text?: string; disposition?: string }[];
};

const PROBE_PATH = new URL("../fixtures/rpc-probe.ts", import.meta.url).pathname;
let h: Harness;
let serial = 0;

beforeAll(async () => {
	h = await startHarness({ extensions: [PROBE_PATH] });
	await h.omo.command("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
}, 120_000);
afterAll(async () => h?.stop(), 180_000);

function routingSignal(emitter: EventEmitter, predicate: () => boolean, label: string): Promise<void> {
	if (predicate()) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const listener = () => {
			if (!predicate()) return;
			clearTimeout(timer);
			emitter.off("change", listener);
			resolve();
		};
		const timer = setTimeout(() => {
			emitter.off("change", listener);
			reject(new Error(`routing signal timed out: ${label}`));
		}, 90_000);
		emitter.on("change", listener);
	});
}

test("reconnect readiness avoids fifty finished native sessions", async () => {
	// Given: retained native sessions and a fresh gateway router for each scan.
	const db = new Store(join(h.home, "reconnect-measure-db"));
	let router: WorkRouter | undefined;
	let opens = 0;
	const errors: unknown[] = [], answers = new EventEmitter();
	const rpc = {
		get currentStatus() { return h.omo.currentStatus; },
		send: (frame: Parameters<OmoClient["send"]>[0]) => h.omo.send(frame),
		command: async <T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
			if (type === "open_session") opens++;
			try { return await h.omo.command<T>(type, params); }
			finally { setImmediate(() => answers.emit("change")); }
		},
	};
	const options = { sessionDir: h.sessionDir, permissionPreset: "read-only", onPublished() {}, onError: (error: unknown) => errors.push(error) };
	try {
		db.createConversation("main", "main");
		for (let i = 0; i < 51; i++) {
			const { work, command } = db.createWork({ ownerConv: "main", title: "reconnect", goal: "measure",
				cwd: h.workDir, sessionPath: join(h.sessionDir, `reconnect-measure-${i}.jsonl`),
				requestKey: `measure-${i}`, sourceSessionPath: join(h.sessionDir, "measure-main.jsonl"), payload: { instructions: "fixture" } });
			db.setWorkCommandDelivery(command.id, "accepted");
			if (i < 50) db.recordWorkUpdate(work.id, { sourceKey: `finished-${i}`, commandSeq: command.seq,
				kind: "completed", summary: "finished", details: null });
		}
		router = new WorkRouter(db, rpc, options);
		for (const work of db.listWorks("main")) await router.reconcile(work.id);
		// Bug 768: the session of an ended work is held once the router is attached to it. One whose hold is not on record is opened again to hold it.
		await routingSignal(answers, () => db.listWorks("main").every((work) => work.status !== "completed" ||
			db["listWorkUpdates"](work.id).some((update) => update.sourceKey.startsWith("ended-hold:"))), "every finished session is held");
		router.stop();
		// When: compare the former all-work scan and the new ready scan on the same retained sessions.
		router = new WorkRouter(db, rpc, options);
		opens = 0;
		let started = performance.now();
		await rpc.command("list_sessions", { include_workers: true });
		for (const work of db.listWorks("main")) await router.reconcile(work.id);
		const before = { ms: performance.now() - started, opens };
		router.stop();
		router = new WorkRouter(db, rpc, options);
		opens = 0;
		started = performance.now();
		await router.onStatus("ready");
		const after = { ms: performance.now() - started, opens };
		// Then: only the unfinished session is reopened; timings are evidence, not a timing assertion.
		console.log(`WORK_RECONNECT_MEASUREMENT ${JSON.stringify({ finished: 50, unfinished: 1, baseline: "former sequential all-work scan", before, after })}`);
		expect(before.opens).toBe(51);
		expect(after.opens).toBe(1);
		expect(errors).toEqual([]);
	} finally {
		router?.stop();
		db.close();
	}
}, 120_000);

test("production task tools route ten durable starts through real authenticated HTTP and recover a lost report HTTP response", async () => {
	let runtime: Harness | undefined;
	let store: Store | undefined;
	let router: WorkRouter | undefined;
	const changes = new EventEmitter();
	const requests: { request: WorkRequest; status: number; result: unknown }[] = [];
	const published: StoredEvent[] = [];
	const errors: unknown[] = [];
	let dropReport = false;
	let droppedWorkId: string | undefined;
	const local = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req) {
			if (!runtime || !router) return new Response("fixture starting", { status: 503 });
			// The bridge reads the agent name from the gateway at each main turn (improvement 59).
			if (new URL(req.url).pathname === "/api/profile") return Response.json({ nickname: "redacted", agentName: "지그" });
			const request = await req.clone().json() as WorkRequest;
			let response: Response;
			if (request.operation === "report" && dropReport) {
				dropReport = false;
				droppedWorkId = String(request.payload.work_id);
				response = Response.json({ error: "fixture_report_http_loss" }, { status: 503 });
			} else {
				response = await router.handleHttp(req, true, runtime.token);
			}
			requests.push({ request, status: response.status, result: await response.clone().json() });
			changes.emit("change");
			return response;
		},
	});
	const lan = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch: (req) => router && runtime ? router.handleHttp(req, false, runtime.token) : new Response("fixture starting", { status: 503 }),
	});
	const base = `http://127.0.0.1:${local.port}`;
	const gate = `routing_${crypto.randomUUID().replaceAll("-", "")}`;
	let failure: { error: unknown } | undefined;
	try {
		runtime = await startHarness({
			extensions: [PROBE_PATH],
			workUrl: base,
			onEvent(event) {
				router?.onEvent(event);
				// Record an explicit test-owned Allow once for each native tool permission.
				// The real session remains read-only; no preset or global policy is changed.
				if (event.type === "extension_ui_request" && event.method === "select" &&
					Array.isArray(event.options) && event.options.includes("Allow once")) {
					runtime?.omo.send({ type: "extension_ui_response", sessionId: event.sessionId, id: event.id, value: "Allow once" });
				}
			},
		});
		const active = runtime;
		const db = new Store(join(active.home, "routing-db"));
		store = db;
		db.createConversation("main", "main");
		const mainPath = join(active.sessionDir, "routing-main.jsonl");
		db.setThread("main", mainPath);
		const routeOptions: WorkRouterOptions = {
			sessionDir: active.sessionDir, permissionPreset: "read-only",
			onPublished: (event) => published.push(event),
			onUpdate: () => changes.emit("change"),
			onError: (error) => { errors.push(error); changes.emit("change"); },
		};
		let route = new WorkRouter(db, active.omo, routeOptions);
		router = route;
		const mainSession = await active.omo.command<OpenResult>("open_session", {
			sessionPath: mainPath, cwd: active.workDir, kind: "interactive",
			permissionPreset: "read-only", retain_on_disconnect: true,
			context: { zgw_conv: "main" }, auto_title: false,
		});
		const mainTools = await active.omo.command<Snapshot>("extension_request", {
			sessionId: mainSession.sessionId, name: "zgw.contract.snapshot",
		});
		for (const operation of ["start", "send", "list", "get", "cancel", "publish"]) expect(mainTools.activeTools).toContain(`zgw_work_${operation}`);
		expect(mainTools.activeTools).toContain("zgw_work_report");

		const control = (operation: string, method: string) => fetch(`${active.fakeModelUrl}/__control/${operation}/${gate}`, {
			method, signal: AbortSignal.timeout(90_000),
		});
		expect((await control("hold", "POST")).status).toBe(200);
		const entered = control("entered", "GET");
		const tenAccepted = routingSignal(changes, () => requests.filter((r) => r.request.operation === "start" && r.status === 200).length === 10, "ten accepted starts");
		const admitted = Promise.all([tenAccepted, entered]);
		await active.omo.command("prompt", {
			sessionId: mainSession.sessionId, streamingBehavior: "steer",
			message: `ZGW_TEST_WORK_START ${JSON.stringify({ count: 10, cwd: active.workDir, gate })}`,
		});
		const [, entryResponse] = await admitted;
		expect(entryResponse.status).toBe(200);
		const works = db.listWorks("main");
		expect(works).toHaveLength(10);
		expect(new Set(works.map((work) => work.sessionPath)).size).toBe(10);
		expect(works.flatMap((work) => db["listWorkUpdates"](work.id)).filter((update) => update.kind !== "observation")).toHaveLength(0);
		const responses = requests.filter((r) => r.request.operation === "start" && r.status === 200);
		for (const response of responses) expect(response.result).toMatchObject({ command: { delivery: "pending" } });

		const nextMark = active.events.length;
		const ping = `ZGW_MAIN_PONG_${crypto.randomUUID()}`;
		const mainResponsive = active.waitForEvent("main responds while worker is held", (event) =>
			active.events.indexOf(event) >= nextMark && event.sessionId === mainSession.sessionId &&
			event.type === "message_end" && isRecord(event.message) && Array.isArray(event.message.content) &&
			event.message.content.some((part) => isRecord(part) && part.type === "text" && part.text === ping));
		await active.omo.command("prompt", { sessionId: mainSession.sessionId, message: `ZGW_TEST_MAIN_PING ${ping}`, streamingBehavior: "steer" });
		await mainResponsive;
		expect(works.flatMap((work) => db["listWorkUpdates"](work.id)).filter((update) => update.kind !== "observation")).toHaveLength(0);

		const post = async (request: WorkRequest, headers: Record<string, string> = {}, url = base) => fetch(`${url}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${active.token}`, "content-type": "application/json", ...headers },
			body: JSON.stringify(request), signal: AbortSignal.timeout(30_000),
		});
		const request = (operation: WorkRequest["operation"], payload: Record<string, unknown>, sourceSessionPath = mainPath): WorkRequest => ({
			operation, payload, sourceSessionPath, requestKey: JSON.stringify([sourceSessionPath, crypto.randomUUID()]),
		});
		const listing = request("list", { filter: "all" });
		expect((await post(listing, { authorization: "Bearer incorrect" })).status).toBe(401);
		expect((await post(listing, { origin: "https://invalid.example" })).status).toBe(403);
		expect((await post(listing, {}, `http://127.0.0.1:${lan.port}`)).status).toBe(404);
		const original = responses[0]!.request;
		expect((await post(original)).status).toBe(200);
		expect((await post({ ...original, payload: { ...original.payload, instructions: "different" } })).status).toBe(409);
		expect(db.listWorks("main")).toHaveLength(10);
		expect((await post(request("report", { work_id: works[0]!.id }))).status).toBe(403);

		// Arm the transport fault only after authorization probes. Workers cannot
		// report until the model gate below is released.
		dropReport = true;
		const recovered = routingSignal(changes, () => droppedWorkId !== undefined && db.getWork(droppedWorkId)?.status === "completed", "custom report recovered after HTTP loss");
		expect((await control("release", "POST")).status).toBe(200);
		await recovered;
		const completed = db.getWork(droppedWorkId as string) as WorkItem;
		expect(completed.status).toBe("completed");
		expect(completed.omoCursor).toBeString();
		const updates = db["listWorkUpdates"](completed.id).filter((update) => update.kind !== "observation");
		expect(updates).toHaveLength(1);
		expect(updates[0]?.details).toMatchObject({ fake_model: true });
		const reportAttempt = requests.find((r) => r.request.operation === "report" && r.status === 503);
		expect(reportAttempt?.request.sourceSessionPath).toBe(completed.sessionPath);
		expect(updates[0]?.sourceKey).toBe(reportAttempt?.request.requestKey);
		expect(db["listWorkCommands"](completed.id)[0]?.delivery).toBe("accepted");
		await route.reconcile(completed.id);
		expect(db["listWorkUpdates"](completed.id).filter((update) => update.kind !== "observation")).toHaveLength(1);

		const publishRequest = request("publish", { update_ids: [updates[0]!.id], text: "Published routing result" });
		expect((await post(publishRequest)).status).toBe(200);
		expect((await post(publishRequest)).status).toBe(200);
		expect(published).toHaveLength(1);
		expect(db.getWorkUpdate(updates[0]!.id)?.reportedEventSeq).toBe(published[0]?.seq);
		// Native permission evidence shares the durable event log but is not a publication.
		expect(db.recentEvents("main").filter((event) =>
			event.type !== "decision.native.asked" && event.type !== "decision.native.replied")).toEqual(published);

		const cancelled = routingSignal(changes, () => db.getWork(completed.id)?.status === "cancelled", "cooperative cleanup report");
		expect((await post(request("cancel", { work_id: completed.id, reason: "fixture cleanup", mode: "cooperative" }))).status).toBe(200);
		await cancelled;
		expect(db["listWorkCommands"](completed.id)).toHaveLength(2);
		expect(db["listWorkUpdates"](completed.id).at(-1)?.details).toMatchObject({ remaining: [] });

		const listed = await active.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_workers: true });
		const worker = listed.sessions.find((session) => session.sessionPath === completed.sessionPath);
		expect(worker).toBeDefined();
		// The pinned host releases the caller's worker attachment before lifecycle
		// fanout. Its close ACK is authoritative; do not await an event this caller
		// no longer receives. Restart the router to exercise actual cold recovery.
		await active.omo.command("close_session", { sessionId: worker!.sessionId });
		route.stop();
		route = new WorkRouter(db, active.omo, routeOptions);
		router = route;
		await route.onStatus("ready");
		const beforeUse = await active.omo.command<{ sessions: { sessionPath: string }[] }>("list_sessions", { include_workers: true });
		expect(beforeUse.sessions.some((session) => session.sessionPath === completed.sessionPath)).toBe(false);
		await route.reconcile(completed.id);
		expect(db.getWork(completed.id)?.sessionPath).toBe(completed.sessionPath);
		expect(db.getWork(completed.id)?.status).toBe("cancelled");
		expect(db["listWorkCommands"](completed.id)).toHaveLength(2);
		const reopened = await active.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_workers: true });
		const recoveredWorker = reopened.sessions.find((session) => session.sessionPath === completed.sessionPath);
		expect(recoveredWorker).toBeDefined();
		expect(recoveredWorker?.sessionId).not.toBe(worker!.sessionId);

		for (const kind of ["interactive", "worker"] as const) {
			const unrelated = await active.omo.command<OpenResult>("open_session", {
				sessionPath: join(active.sessionDir, `unrelated-${kind}.jsonl`), cwd: active.workDir,
				kind, context: kind === "worker" ? { zgw_role: "voice" } : {}, auto_title: false,
				permissionPreset: "read-only",
			});
			const tools = await active.omo.command<Snapshot>("extension_request", {
				sessionId: unrelated.sessionId, name: "zgw.contract.snapshot",
			});
			expect(tools.activeTools.filter((name) => name.startsWith("zgw_work_"))).toEqual([]);
		}
		expect(errors).toEqual([]);
		console.log(`WORK_HTTP_TRACE ${JSON.stringify({
			localUrl: base, authorization: "Bearer <redacted>", requests,
			works: db.listWorks("main"),
			commands: db.listWorks("main").flatMap((work) => db["listWorkCommands"](work.id)),
			updates: db.listWorks("main").flatMap((work) => db["listWorkUpdates"](work.id)),
			published,
		})}`);
	} catch (error) {
		failure = { error };
		console.error(`WORK_ROUTING_FAILURE_TRACE ${JSON.stringify({
			requests,
			works: store?.listWorks("main"),
			events: runtime?.events.slice(-30),
			processLog: runtime?.processLog(),
		})}`);
		throw error;
	} finally {
		const cleanupErrors: unknown[] = [];
		try {
			if (runtime) {
				const release = await fetch(`${runtime.fakeModelUrl}/__control/release/${gate}`, {
					method: "POST", signal: AbortSignal.timeout(10_000),
				});
				if (!release.ok && release.status !== 404) throw new Error(`fixture release failed: ${release.status}`);
			}
		} catch (error) {
			cleanupErrors.push(error);
		}
		for (const close of [
			() => router?.stop(),
			() => local.stop(true),
			() => lan.stop(true),
			() => store?.close(),
			() => runtime?.stop(),
		]) {
			try { await close(); } catch (error) { cleanupErrors.push(error); }
		}
		if (cleanupErrors.length > 0) throw new AggregateError([
			...(failure ? [failure.error] : []), ...cleanupErrors,
		], "work routing fixture cleanup failed");
	}
}, 240_000);

for (const mixed of [false, true]) {
	test(`native cold-main consumption retains publication provenance (mixed=${mixed})`, async () => {
		let runtime: Harness | undefined;
		let hub: Hub | undefined;
		let store: Store | undefined;
		let router: WorkRouter | undefined;
		let published: StoredEvent | undefined;
		let sourceAtPublication: unknown;
		let notification: Promise<void> | undefined;
		const events: { type: string; data: unknown }[] = [];
		const responses: { status: number; result: unknown }[] = [];
		const gate = `cold_${crypto.randomUUID().replaceAll("-", "")}`;
		const local = Bun.serve({
			hostname: "127.0.0.1", port: 0,
			async fetch(req) {
				if (!runtime || !router) return new Response("fixture starting", { status: 503 });
				// The bridge reads the agent name from the gateway at each main turn (improvement 59).
				if (new URL(req.url).pathname === "/api/profile") return Response.json({ nickname: "redacted", agentName: "지그" });
				const response = await router.handleHttp(req, true, runtime.token);
				responses.push({ status: response.status, result: await response.clone().json() });
				return response;
			},
		});
		try {
			runtime = await startHarness({
				workUrl: `http://127.0.0.1:${local.port}`,
				onEvent(event) {
					if (!router?.onEvent(event)) hub?.onEvent(event);
					// Explicit fixture-owned approval; the native session remains read-only.
					if (event.type === "extension_ui_request" && event.method === "select"
						&& Array.isArray(event.options) && event.options.includes("Allow once")) {
						runtime?.omo.send({ type: "extension_ui_response", sessionId: event.sessionId, id: event.id, value: "Allow once" });
					}
				},
			});
			const active = runtime;
			const db = new Store(join(active.home, "cold-main-db"));
			store = db;
			const mainHub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
				cwd: active.workDir, sessionDir: active.sessionDir, permissionPreset: "read-only", sttLanguage: "ko",
			}, (event) => events.push({ type: event.type, data: event.data }));
			hub = mainHub;
			mainHub.attachOmo(active.omo);
			router = new WorkRouter(db, active.omo, {
				sessionDir: active.sessionDir, permissionPreset: "read-only",
				onPublished(event) {
					sourceAtPublication = db.mainTurn("main")?.source;
					published = event;
					mainHub.publishStored(event);
				},
			});
			await mainHub.onOmoStatus("ready");
			const { work, command } = db.createWork({
				ownerConv: "main", title: "cold-main", goal: "verify", cwd: active.workDir,
				sessionPath: join(active.sessionDir, "fixture-work.jsonl"), requestKey: "cold-main-fixture",
				sourceSessionPath: join(active.sessionDir, "zgw-main.jsonl"), payload: { instructions: "fixture result" },
			});
			const update = db.recordWorkUpdate(work.id, {
				sourceKey: "cold-main-result", kind: "completed", commandSeq: command.seq,
				summary: `ZGW_TEST_REPORT ${gate}`, details: { fixture: true },
			});
			const control = (operation: string, method: string) => fetch(`${active.fakeModelUrl}/__control/${operation}/${gate}`, {
				method, signal: AbortSignal.timeout(30_000),
			});
			expect((await control("hold", "POST")).status).toBe(200);
			const modelEntered = control("entered", "GET");
			const consumed = active.waitForEvent("native report custom-message consumption", (event) => {
				const message = event.message;
				return event.type === "message_end" && isRecord(message)
					&& message.customType === "zgw.work_update" && isRecord(message.details)
					&& Array.isArray(message.details.update_ids) && message.details.update_ids.includes(update.id);
			});
			const toolReturned = active.waitForEvent("native publish tool result", (event) =>
				event.type === "tool_execution_end" && event.toolName === "zgw_work_publish");
			const idle = active.waitForEvent("native report idle after publication", (event) =>
				event.type === "agent_idle" && published !== undefined);
			notification = mainHub.notifyWorkUpdates("main");
			const consumedEvent = await consumed;
			expect((await modelEntered).status).toBe(200);
			expect(db.mainTurn("main")?.source.origin).toBe("work_update");
			if (mixed) await mainHub.sendText("main", "mixed-user", { channel: "web", adapter: "native-contract" }, "owner");
			expect((await control("release", "POST")).status).toBe(200);
			const tool = await toolReturned;
			await idle;
			await notification;
			expect(tool.isError).not.toBe(true);
			expect(published).toBeDefined();
			expect(sourceAtPublication).toMatchObject({ origin: mixed ? "user" : "work_update" });
			expect(responses).toHaveLength(1);
			expect(responses[0]).toMatchObject({ status: 200, result: { terminate: !mixed } });
			const completion = db.recentEvents("main").filter((event) => event.type === "turn.completed").at(-1);
			expect(completion?.data).toEqual({
				status: "completed", ...(!mixed ? { report_event_seq: published!.seq } : {}),
			});
			expect(db.getWorkUpdate(update.id)?.reportedEventSeq).toBe(published!.seq);
			expect(db.recentEvents("main").filter((event) => event.type === "message.final"
				&& Array.isArray((event.data as { work_update_ids?: unknown }).work_update_ids))).toHaveLength(1);
			for (const event of events.filter((event) => event.type === "turn.started")) {
				expect((event.data as { input_ref?: { message_seq?: number } }).input_ref?.message_seq).not.toBe(0);
			}
			const history = await active.omo.command<{ entries: { type: string; customType?: string; details?: { update_ids?: string[] } }[] }>(
				"get_entries", { sessionId: consumedEvent.sessionId },
			);
			expect(history.entries.some((entry) => entry.type === "custom_message"
				&& entry.customType === "zgw.work_update" && entry.details?.update_ids?.includes(update.id))).toBe(true);
			console.log(`COLD_MAIN_PUBLISH_TRACE ${JSON.stringify({ mixed, consumedEvent, sourceAtPublication, published, completion, responses, tool, events })}`);
		} finally {
			const errors: unknown[] = [];
			if (runtime) {
				try {
					const response = await fetch(`${runtime.fakeModelUrl}/__control/release/${gate}`, {
						method: "POST", signal: AbortSignal.timeout(10_000),
					});
					if (!response.ok && response.status !== 404) throw new Error(`gate_release:${response.status}`);
				} catch (error) { errors.push(error); }
			}
			for (const close of [
				() => router?.stop(),
				() => hub?.onOmoStatus("disconnected"),
				() => notification,
				() => runtime?.stop(),
				() => local.stop(true),
				() => store?.close(),
			]) {
				try { await close(); } catch (error) { errors.push(error); }
			}
			if (errors.length) throw new AggregateError(errors, "cold-main fixture cleanup failed");
		}
	}, 120_000);
}

test("a native main precomment reaches chat from the tool argument alone, before the unchanged final answer", async () => {
	let runtime: Harness | undefined;
	let hub: Hub | undefined;
	let store: Store | undefined;
	let router: WorkRouter | undefined;
	const broadcast: { type: string; data: unknown; seq?: number }[] = [];
	const completed = Promise.withResolvers<void>();
	const local = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch: (req) => router && runtime ? router.handleHttp(req, true, runtime.token) : new Response("fixture starting", { status: 503 }),
	});
	try {
		runtime = await startHarness({
			workUrl: `http://127.0.0.1:${local.port}`,
			onEvent(event) {
				if (!router?.onEvent(event)) hub?.onEvent(event);
				if (event.type === "extension_ui_request" && event.method === "select"
					&& Array.isArray(event.options) && event.options.includes("Allow once")) {
					runtime?.omo.send({ type: "extension_ui_response", sessionId: event.sessionId, id: event.id, value: "Allow once" });
				}
			},
		});
		const active = runtime;
		const db = new Store(join(active.home, "precomment-db"));
		store = db;
		const mainHub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
			cwd: active.workDir, sessionDir: active.sessionDir, permissionPreset: "read-only", sttLanguage: "ko",
		}, (event) => {
			broadcast.push({ type: event.type, data: event.data, seq: event.seq });
			if (event.type === "turn.completed" && event.conv === "main") completed.resolve();
		});
		hub = mainHub;
		mainHub.attachOmo(active.omo);
		router = new WorkRouter(db, active.omo, {
			sessionDir: active.sessionDir, permissionPreset: "read-only",
			onPublished: (event) => mainHub.publishStored(event),
		});
		await mainHub.onOmoStatus("ready");
		const line = "로그를 읽고 원인을 찾는 중입니다";
		const toolEnded = active.waitForEvent("native precomment tool result", (event) =>
			event.type === "tool_execution_end" && event.toolName === "zgw_precomment");
		await mainHub.sendText("main", `ZGW_TEST_PRECOMMENT ${line}`, { channel: "web", adapter: "native-contract" }, "owner");
		const tool = await toolEnded;
		await completed.promise;
		expect(tool.isError).not.toBe(true);
		// The fixture model also answers its default greeting to auxiliary requests; that reply is not part of this turn's contract.
		const chat = broadcast.filter((event) => event.type.startsWith("message.") && event.type !== "message.delta" && event.type !== "message.stats" &&
			(event.data as { text?: unknown }).text !== "Hello from the fake model. Done.");
		expect(chat.map((event) => event.type)).toEqual(["message.user", "message.precomment", "message.final"]);
		const precomment = chat[1]!;
		expect(precomment.data).toEqual({ text: line });
		// No assistant text carried the line: it exists only as the tool argument the gateway recorded.
		expect(broadcast.filter((event) => event.type === "message.delta").map((event) => (event.data as { delta: string }).delta).join("")).not.toContain(line);
		expect((chat[2]!.data as { text: string }).text).toBe(`ZGW_PRECOMMENT_FINAL ${JSON.stringify({ recorded: true, message_id: precomment.seq })}`);
		const statistics = broadcast.filter((event) => event.type === "message.stats");
		expect(statistics).toHaveLength(1);
		expect(statistics[0]?.data).toMatchObject({
			messageSeq: chat[2]!.seq,
			itemId: (chat[2]!.data as { itemId: string }).itemId,
		});
		expect(db.recentEvents("main").filter((event) => event.type === "message.precomment").map((event) => event.seq)).toEqual([precomment.seq!]);
	} finally {
		const errors: unknown[] = [];
		for (const close of [
			() => router?.stop(),
			() => hub?.onOmoStatus("disconnected"),
			() => runtime?.stop(),
			() => local.stop(true),
			() => store?.close(),
		]) {
			try { await close(); } catch (error) { errors.push(error); }
		}
		if (errors.length) throw new AggregateError(errors, "precomment fixture cleanup failed");
	}
}, 120_000);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
function permissionAsked(event: OmoEvent): PermissionAsked | undefined {
	if (event.type !== "extension_event" || event.name !== "zgw.contract.permission_asked" || !isRecord(event.data)) return undefined;
	const data = event.data;
	if (typeof data.id !== "string" || typeof data.sessionID !== "string" || typeof data.permission !== "string" || !isRecord(data.metadata)) return undefined;
	return { id: data.id, sessionID: data.sessionID, permission: data.permission, metadata: data.metadata };
}
function permissionReplied(event: OmoEvent): PermissionReplied | undefined {
	if (event.type !== "extension_event" || event.name !== "zgw.contract.permission_replied" || !isRecord(event.data)) return undefined;
	const data = event.data;
	if (typeof data.requestID !== "string" || typeof data.sessionID !== "string" || typeof data.reply !== "string") return undefined;
	return { requestID: data.requestID, sessionID: data.sessionID, reply: data.reply };
}
function after(mark: number, sessionId: string, predicate: (event: OmoEvent) => boolean) {
	return (event: OmoEvent) => event.sessionId === sessionId && h.events.indexOf(event) >= mark && predicate(event);
}
async function openSession(name: string, kind: "worker" | "interactive" = "worker") {
	const unique = `${name}-${++serial}`;
	const cwd = join(h.workDir, unique);
	const sessionPath = join(h.sessionDir, `${unique}.jsonl`);
	mkdirSync(cwd, { recursive: true });
	const opened = await h.omo.command<OpenResult>("open_session", {
		sessionPath,
		cwd,
		permissionPreset: "read-only",
		retain_on_disconnect: true,
		kind,
		auto_title: false,
		context: kind === "worker" ? { zgw_role: "work", zgw_work: name } : { zgw_role: "main" },
	});
	return { ...opened, cwd, sessionPath };
}
async function snapshot(sessionId: string): Promise<Snapshot> {
	return h.omo.command<Snapshot>("extension_request", { sessionId, name: "zgw.contract.snapshot" });
}
async function startPermission(name: string) {
	const worker = await openSession(name);
	const mark = h.events.length;
	const uiPending = h.waitForEvent(`${name} permission UI`, after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select"));
	const askedPending = h.waitForEvent(`${name} native permission request`, after(mark, worker.sessionId, (event) => permissionAsked(event) !== undefined));
	await h.omo.command("prompt", { sessionId: worker.sessionId, message: "please write a note" });
	const [ui, askedEvent] = await Promise.all([uiPending, askedPending]);
	const asked = permissionAsked(askedEvent);
	expect(asked).toBeDefined();
	expect(asked?.permission).toBe("edit");
	expect(asked?.metadata.toolName).toBe("write");
	const start = h.events.find(after(mark, worker.sessionId, (event) => event.type === "tool_execution_start"));
	expect(start?.toolName).toBe("write");
	expect(typeof start?.toolCallId).toBe("string");
	return { ...worker, mark, ui, asked: asked as PermissionAsked, toolCallId: String(start?.toolCallId) };
}
async function settlePermission(request: PermissionRequest, response: Readonly<Record<string, unknown>>): Promise<PermissionRun> {
	const outgoing = { type: "extension_ui_response", id: request.ui.id, sessionId: request.sessionId, ...response };
	const receiptPending = h.waitForEvent(`${request.sessionId} native permission receipt`, after(request.mark, request.sessionId, (event) => {
		const receipt = permissionReplied(event);
		return receipt?.requestID === request.asked.id && receipt.sessionID === request.asked.sessionID;
	}));
	const idlePending = h.waitForEvent(`${request.sessionId} idle`, after(request.mark, request.sessionId, (event) => event.type === "agent_idle"));
	h.omo.send(outgoing);
	const receipt = permissionReplied(await receiptPending);
	await idlePending;
	expect(receipt).toBeDefined();
	const settled = await snapshot(request.sessionId);
	expect(settled.asked).toHaveLength(1);
	expect(settled.replied).toHaveLength(1);
	return {
		outgoing,
		source: {
			rpcRequestId: String(request.ui.id),
			nativeRequestId: request.asked.id,
			nativeSessionId: request.asked.sessionID,
			routingSessionId: request.sessionId,
			toolCallId: request.toolCallId,
		},
		receipt: receipt ?? { requestID: "", sessionID: "", reply: "" },
	};
}
function isDeliveredPermission(run: PermissionRun): boolean {
	const outgoingCorrelated = run.outgoing.type === "extension_ui_response" && run.outgoing.id === run.source.rpcRequestId && run.outgoing.sessionId === run.source.routingSessionId;
	const nativeCorrelated = run.receipt.requestID === run.source.nativeRequestId && run.receipt.sessionID === run.source.nativeSessionId;
	if (!outgoingCorrelated || !nativeCorrelated) return false;
	if (run.outgoing.value === "Allow once") return run.receipt.reply === "once";
	if (run.outgoing.value === "Allow always") return run.receipt.reply === "always";
	if (run.outgoing.value === "Deny") return run.receipt.reply === "reject";
	return false;
}
function queued(value: unknown): unknown[] {
	return Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.messages) ? value.messages : [];
}

async function connect(): Promise<OmoClient> {
	const ready = Promise.withResolvers<void>();
	const omo = new OmoClient(h.url, h.token, {
		onEvent: () => {},
		onStatus: (status, detail) => status === "ready" ? ready.resolve() : detail ? ready.reject(new Error(detail)) : undefined,
	});
	omo.start();
	await ready.promise;
	return omo;
}

describe("work routing pinned permission contract", () => {
	test("correlates real outgoing intent and native receipts across simultaneous, stale, cancel, missing, and late responses", async () => {
		const a = await startPermission("simultaneous-a");
		const b = await startPermission("simultaneous-b");
		h.omo.send({ type: "extension_ui_response", id: a.ui.id, sessionId: b.sessionId, value: "Deny" });
		expect((await snapshot(a.sessionId)).replied).toHaveLength(0);
		expect((await snapshot(b.sessionId)).replied).toHaveLength(0);

		const always = await settlePermission(a, { value: "Allow always" });
		const deny = await settlePermission(b, { value: "Deny" });
		const cancelRequest = await startPermission("cancel-worker");
		const cancel = await settlePermission(cancelRequest, { cancelled: true });
		const missingRequest = await startPermission("missing-intent-worker");
		const missing = await settlePermission(missingRequest, {});

		expect(isDeliveredPermission(always)).toBe(true);
		expect(always.receipt.reply).toBe("always");
		expect(isDeliveredPermission(deny)).toBe(true);
		expect(isDeliveredPermission(cancel)).toBe(false);
		expect(isDeliveredPermission(missing)).toBe(false);
		expect(isDeliveredPermission({ ...deny, outgoing: { ...deny.outgoing, id: always.source.rpcRequestId } })).toBe(false);
		expect(isDeliveredPermission({ ...deny, outgoing: { ...deny.outgoing, sessionId: always.source.routingSessionId } })).toBe(false);
		expect(isDeliveredPermission({ ...always, receipt: deny.receipt })).toBe(false);
		expect(isDeliveredPermission({ ...always, receipt: { ...always.receipt, reply: "reject" } })).toBe(false);

		h.omo.send({ type: "extension_ui_response", id: cancel.source.rpcRequestId, sessionId: cancel.source.routingSessionId, value: "Allow once" });
		expect((await snapshot(cancel.source.routingSessionId)).replied).toHaveLength(1);
		expect(existsSync(join(a.cwd, "zgw-note.txt"))).toBe(true);
		expect(existsSync(join(b.cwd, "zgw-note.txt"))).toBe(false);
		console.log(`NATIVE_PERMISSION_TRACE ${JSON.stringify({ always, deny, cancel, missing })}`);
	});
});

describe("work routing extension and session capabilities", () => {
	test("separates role tools and preserves worker context plus custom entries across attach and cold reopen", async () => {
		const worker = await openSession("reopen-worker");
		const main = await openSession("role-main", "interactive");
		const workerSnapshot = await snapshot(worker.sessionId);
		const mainSnapshot = await snapshot(main.sessionId);
		expect(workerSnapshot).toMatchObject({ sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "reopen-worker" } });
		expect(workerSnapshot.activeTools).toContain("zgw_worker_probe");
		expect(workerSnapshot.activeTools).not.toContain("zgw_main_probe");
		expect(mainSnapshot.activeTools).toContain("zgw_main_probe");
		expect(mainSnapshot.activeTools).not.toContain("zgw_worker_probe");
		console.log(`ROLE_TOOL_TRACE ${JSON.stringify({ worker: workerSnapshot.activeTools.filter((name) => name.startsWith("zgw_")), main: mainSnapshot.activeTools.filter((name) => name.startsWith("zgw_")) })}`);

		await h.omo.command("extension_request", { sessionId: worker.sessionId, name: "zgw.contract.append_entry", data: { customType: "zgw.contract.marker", data: { marker: "persisted" } } });
		const attached = await h.omo.command<OpenResult>("open_session", { sessionPath: worker.sessionPath, cwd: worker.cwd });
		expect(attached).toMatchObject({ attached: true, sessionId: worker.sessionId });
		await h.omo.command("close_session", { sessionId: worker.sessionId });
		const reopened = await h.omo.command<OpenResult>("open_session", { sessionPath: worker.sessionPath, cwd: worker.cwd, kind: "worker", context: { zgw_role: "work", zgw_work: "reopen-worker" }, auto_title: false });
		const history = await h.omo.command<{ entries: { type: string; customType?: string; data?: unknown }[] }>("get_entries", { sessionId: reopened.sessionId });
		expect(history.entries).toContainEqual(expect.objectContaining({ type: "custom", customType: "zgw.contract.marker", data: { marker: "persisted" } }));
	});

	test("worker question stays pending while main continues and only a complete owning response resolves it", async () => {
		const worker = await openSession("question-worker");
		const main = await openSession("main", "interactive");
		const mark = h.events.length;
		const permissionPending = h.waitForEvent("question tool permission", after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select"));
		const questionPending = h.waitForEvent("worker question", after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "question"));
		await h.omo.command("prompt", { sessionId: worker.sessionId, message: "please ask me something" });
		const permission = await permissionPending;
		h.omo.send({ type: "extension_ui_response", id: permission.id, sessionId: worker.sessionId, value: "Allow once" });
		const question = await questionPending;
		const questions = question.questions as { id: string }[];
		const mainMark = h.events.length;
		const mainIdle = h.waitForEvent("main idle", after(mainMark, main.sessionId, (event) => event.type === "agent_idle"));
		await h.omo.command("prompt", { sessionId: main.sessionId, message: "hello" });
		await mainIdle;
		const resolvedPending = h.waitForEvent("owned question resolution", after(mark, worker.sessionId, (event) => event.type === "question_resolved" && event.id === question.id));
		h.omo.send({ type: "extension_ui_response", id: question.id, sessionId: worker.sessionId, answers: { [questions[0]?.id ?? "db"]: { selected: ["SQLite"] } } });
		const resolved = await resolvedPending;
		expect(resolved).toMatchObject({ id: question.id, sessionId: worker.sessionId, outcome: "answered", unanswered: [] });
		await h.waitForEvent("worker idle", after(mark, worker.sessionId, (event) => event.type === "agent_idle"));
	});

	test("executes select and question timeouts through the real runtime context with exact resolution events", async () => {
		const worker = await openSession("timeout-worker");
		const selectMark = h.events.length;
		const selectUi = h.waitForEvent("timeout select opened", after(selectMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select"));
		const selectResolved = h.waitForEvent("timeout select result", after(selectMark, worker.sessionId, (event) => event.type === "extension_event" && event.name === "zgw.contract.dialog_result"));
		const selectCall = h.omo.command<{ kind: string; result?: unknown }>("extension_request", { sessionId: worker.sessionId, name: "zgw.contract.timeout_select" });
		expect((await selectUi).timeout).toBe(25);
		expect(await selectCall).toEqual({ kind: "timeout_select", result: undefined });
		expect((await selectResolved).data).toEqual({ kind: "timeout_select", result: undefined });

		const questionMark = h.events.length;
		const questionUi = h.waitForEvent("timeout question opened", after(questionMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "question"));
		const questionResolved = h.waitForEvent("timeout question resolved", after(questionMark, worker.sessionId, (event) => event.type === "question_resolved"));
		const questionCall = h.omo.command<{ kind: string; result: { status: string; unanswered: string[]; autoResolvedAfterMs?: number } }>("extension_request", { sessionId: worker.sessionId, name: "zgw.contract.timeout_question" });
		const opened = await questionUi;
		expect(opened.requestId).toBe("zgw-contract-timeout-question");
		const resolved = await questionResolved;
		expect(resolved).toMatchObject({ id: opened.id, sessionId: worker.sessionId, outcome: "timed_out", unanswered: ["q1"] });
		const result = await questionCall;
		expect(result.kind).toBe("timeout_question");
		expect(result.result).toMatchObject({ status: "timed_out", unanswered: ["q1"] });
		expect(typeof result.result.autoResolvedAfterMs).toBe("number");
		console.log(`TIMEOUT_TRACE ${JSON.stringify({ select: { id: (await selectUi).id, result: await selectCall }, question: { id: opened.id, resolution: resolved, result } })}`);
	});

	test("correlates ordinary dialogs to real owning tool execution results and toolCallIds", async () => {
		const traces: unknown[] = [];
		const cases = [
			{ kind: "select", response: { value: "beta" }, expected: "beta" },
			{ kind: "confirm", response: { confirmed: true }, expected: true },
			{ kind: "input", response: { value: "typed value" }, expected: "typed value" },
			{ kind: "editor", response: { value: "edited value" }, expected: "edited value" },
		] as const;
		for (const scenario of cases) {
			const worker = await openSession(`tool-dialog-${scenario.kind}`);
			const mark = h.events.length;
			const startPending = h.waitForEvent(`${scenario.kind} tool start`, after(mark, worker.sessionId, (event) => event.type === "tool_execution_start" && event.toolName === "zgw_dialog_probe"));
			const permissionPending = h.waitForEvent(`${scenario.kind} tool permission`, after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("Allow once")));
			const uiPending = h.waitForEvent(`${scenario.kind} tool dialog`, after(mark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === scenario.kind && !(Array.isArray(event.options) && event.options.includes("Allow once"))));
			const endPending = h.waitForEvent(`${scenario.kind} tool end`, after(mark, worker.sessionId, (event) => event.type === "tool_execution_end" && event.toolName === "zgw_dialog_probe"));
			const idlePending = h.waitForEvent(`${scenario.kind} tool idle`, after(mark, worker.sessionId, (event) => event.type === "agent_idle"));
			await h.omo.command("prompt", { sessionId: worker.sessionId, message: `ordinary tool dialog ${scenario.kind}` });
			const [toolStart, permission] = await Promise.all([startPending, permissionPending]);
			h.omo.send({ type: "extension_ui_response", id: permission.id, sessionId: worker.sessionId, value: "Allow once" });
			const ui = await uiPending;
			const outgoing = { type: "extension_ui_response", id: ui.id, sessionId: worker.sessionId, ...scenario.response };
			h.omo.send(outgoing);
			const toolEnd = await endPending;
			await idlePending;
			expect(toolEnd).toMatchObject({ toolName: "zgw_dialog_probe", toolCallId: toolStart.toolCallId, isError: false });
			const details = (toolEnd.result as { details?: Record<string, unknown> }).details;
			expect(details).toMatchObject({ kind: scenario.kind, result: scenario.expected, toolCallId: toolStart.toolCallId });
			traces.push({ kind: scenario.kind, outgoing, toolStart: { toolCallId: toolStart.toolCallId }, toolEnd: { toolCallId: toolEnd.toolCallId, details } });
		}

		const overlapA = await openSession("overlapping-tool-select-a");
		const overlapB = await openSession("overlapping-tool-select-b");
		const overlapMark = h.events.length;
		const toolRun = (worker: Awaited<ReturnType<typeof openSession>>, marker: "a" | "b") => ({
			start: h.waitForEvent(`overlap ${marker} tool start`, after(overlapMark, worker.sessionId, (event) => event.type === "tool_execution_start" && event.toolName === "zgw_dialog_probe")),
			permission: h.waitForEvent(`overlap ${marker} permission`, after(overlapMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("Allow once"))),
			dialog: h.waitForEvent(`overlap ${marker} dialog`, after(overlapMark, worker.sessionId, (event) => event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("alpha"))),
			end: h.waitForEvent(`overlap ${marker} tool end`, after(overlapMark, worker.sessionId, (event) => event.type === "tool_execution_end" && event.toolName === "zgw_dialog_probe")),
			idle: h.waitForEvent(`overlap ${marker} idle`, after(overlapMark, worker.sessionId, (event) => event.type === "agent_idle")),
		});
		const runA = toolRun(overlapA, "a");
		const runB = toolRun(overlapB, "b");
		await h.omo.command("prompt", { sessionId: overlapA.sessionId, message: "ordinary tool dialog select marker-a" });
		await h.omo.command("prompt", { sessionId: overlapB.sessionId, message: "ordinary tool dialog select marker-b" });
		const [startA, startB, permissionA, permissionB] = await Promise.all([runA.start, runB.start, runA.permission, runB.permission]);
		expect(startA.toolCallId).not.toBe(startB.toolCallId);
		h.omo.send({ type: "extension_ui_response", id: permissionA.id, sessionId: overlapA.sessionId, value: "Allow once" });
		h.omo.send({ type: "extension_ui_response", id: permissionB.id, sessionId: overlapB.sessionId, value: "Allow once" });
		const [dialogA, dialogB] = await Promise.all([runA.dialog, runB.dialog]);
		h.omo.send({ type: "extension_ui_response", id: dialogB.id, sessionId: overlapB.sessionId, value: "beta" });
		h.omo.send({ type: "extension_ui_response", id: dialogA.id, sessionId: overlapA.sessionId, value: "alpha" });
		const [endA, endB] = await Promise.all([runA.end, runB.end]);
		await Promise.all([runA.idle, runB.idle]);
		const detailsA = (endA.result as { details?: Record<string, unknown> }).details;
		const detailsB = (endB.result as { details?: Record<string, unknown> }).details;
		expect(endA.toolCallId).toBe(startA.toolCallId);
		expect(endB.toolCallId).toBe(startB.toolCallId);
		expect(detailsA).toMatchObject({ marker: "a", result: "alpha", toolCallId: startA.toolCallId });
		expect(detailsB).toMatchObject({ marker: "b", result: "beta", toolCallId: startB.toolCallId });
		traces.push({ kind: "overlapping-select", outgoing: [{ id: dialogB.id, sessionId: overlapB.sessionId, value: "beta" }, { id: dialogA.id, sessionId: overlapA.sessionId, value: "alpha" }], toolEnds: [{ sessionId: overlapA.sessionId, toolCallId: endA.toolCallId, details: detailsA }, { sessionId: overlapB.sessionId, toolCallId: endB.toolCallId, details: detailsB }] });
		console.log(`ORDINARY_TOOL_DIALOG_TRACE ${JSON.stringify(traces)}`);
	});

	test("starts idle steer and idle triggerTurn, then runs busy custom follow-up after its current turn", async () => {
		const idleSteer = await openSession("idle-steer-worker");
		let mark = h.events.length;
		let idlePending = h.waitForEvent("idle steer completion", after(mark, idleSteer.sessionId, (event) => event.type === "agent_idle"));
		const steerAck = await h.omo.command<{ disposition: string }>("prompt", { sessionId: idleSteer.sessionId, message: "idle steer contract", streamingBehavior: "steer" });
		expect(steerAck.disposition).toBe("started");
		await idlePending;
		expect(h.events.slice(mark).some((event) => event.sessionId === idleSteer.sessionId && event.type === "agent_start")).toBe(true);

		const idleTrigger = await openSession("idle-trigger-worker");
		mark = h.events.length;
		const idleStart = h.waitForEvent("idle custom start", after(mark, idleTrigger.sessionId, (event) => event.type === "agent_start"));
		idlePending = h.waitForEvent("idle custom completion", after(mark, idleTrigger.sessionId, (event) => event.type === "agent_idle"));
		await h.omo.command("send_custom_message", { sessionId: idleTrigger.sessionId, customType: "zgw.contract.trigger", content: "idle trigger", display: false, triggerTurn: true });
		await idleStart;
		await idlePending;

		const busy = await startPermission("busy-trigger-worker");
		const busyStart = h.waitForEvent("busy follow-up starts", after(busy.mark, busy.sessionId, (event) => event.type === "turn_start" && h.events.filter(after(busy.mark, busy.sessionId, (candidate) => candidate.type === "turn_start")).length >= 2));
		await h.omo.command("send_custom_message", { sessionId: busy.sessionId, customType: "zgw.contract.trigger", content: "busy follow-up trigger", display: false, triggerTurn: true, deliverAs: "followUp" });
		const receiptPending = h.waitForEvent("busy permission receipt", after(busy.mark, busy.sessionId, (event) => permissionReplied(event)?.requestID === busy.asked.id));
		const busyIdle = h.waitForEvent("busy follow-up idle", after(busy.mark, busy.sessionId, (event) => event.type === "agent_idle"));
		h.omo.send({ type: "extension_ui_response", id: busy.ui.id, sessionId: busy.sessionId, value: "Deny" });
		await receiptPending;
		await busyStart;
		await busyIdle;
		expect(h.events.filter(after(busy.mark, busy.sessionId, (event) => event.type === "turn_start")).length).toBeGreaterThanOrEqual(2);
		const deliveredHistory = await h.omo.command<{ entries: { type: string; customType?: string }[] }>("get_entries", { sessionId: busy.sessionId });
		expect(deliveredHistory.entries).toContainEqual(expect.objectContaining({ type: "custom_message", customType: "zgw.contract.trigger" }));
		console.log(`TRIGGER_TRACE ${JSON.stringify({ idleSteer: steerAck, idleTriggerSession: idleTrigger.sessionId, busySession: busy.sessionId, busyTurnStarts: h.events.filter(after(busy.mark, busy.sessionId, (event) => event.type === "turn_start")).length, customDelivered: true })}`);
	});

	test("observes and clears busy input queues, then aborts without writing", async () => {
		const worker = await startPermission("queue-worker");
		await h.omo.command("prompt", { sessionId: worker.sessionId, message: "steered instruction", streamingBehavior: "steer" });
		await h.omo.command("prompt", { sessionId: worker.sessionId, message: "follow-up instruction", streamingBehavior: "followUp" });
		expect(queued(await h.omo.command("get_steering_messages", { sessionId: worker.sessionId })).length).toBe(1);
		expect(queued(await h.omo.command("get_follow_up_messages", { sessionId: worker.sessionId })).length).toBe(1);
		await h.omo.command("clear_queue", { sessionId: worker.sessionId, abortWillFollow: true });
		expect(queued(await h.omo.command("get_steering_messages", { sessionId: worker.sessionId }))).toEqual([]);
		expect(queued(await h.omo.command("get_follow_up_messages", { sessionId: worker.sessionId }))).toEqual([]);
		const settled = h.waitForEvent("queue worker settled", after(worker.mark, worker.sessionId, (event) => event.type === "agent_settled"));
		await h.omo.command("abort", { sessionId: worker.sessionId });
		h.omo.send({ type: "extension_ui_response", id: worker.ui.id, sessionId: worker.sessionId, cancelled: true });
		await settled;
		expect(existsSync(join(worker.cwd, "zgw-note.txt"))).toBe(false);
	});

	test("retains and completes a prompt acknowledged at the disconnect boundary", async () => {
		const owner = await connect();
		const unique = `ack-disconnect-${++serial}`;
		const cwd = join(h.workDir, unique);
		const sessionPath = join(h.sessionDir, `${unique}.jsonl`);
		mkdirSync(cwd, { recursive: true });
		const opened = await owner.command<OpenResult>("open_session", { sessionPath, cwd, kind: "worker", auto_title: false, permissionPreset: "read-only", retain_on_disconnect: true, context: { zgw_role: "work", zgw_work: "ack-disconnect" } });
		const ack = await owner.command<{ disposition: string }>("prompt", { sessionId: opened.sessionId, message: "ack disconnect contract" });
		expect(ack.disposition).toBe("started");
		owner.stop();

		const mark = h.events.length;
		const attached = await h.omo.command<OpenResult & { state: { isStreaming: boolean } }>("open_session", { sessionPath, cwd });
		expect(attached).toMatchObject({ attached: true, sessionId: opened.sessionId });
		// h.events already collects before open_session. Scan that buffered range
		// when still running; an idle snapshot needs no abandoned timeout promise.
		if (attached.state.isStreaming) await h.waitForEvent("reattached acknowledged turn idle",
			after(mark, opened.sessionId, (event) => event.type === "agent_idle"));
		const history = await h.omo.command<{ entries: { type: string; message?: { role?: string; content?: { type: string; text?: string }[] } }[] }>("get_entries", { sessionId: attached.sessionId });
		const userText = history.entries.flatMap((entry) => entry.message?.role === "user" ? entry.message.content ?? [] : []).map((block) => block.text ?? "").join("");
		const assistantText = history.entries.flatMap((entry) => entry.message?.role === "assistant" ? entry.message.content ?? [] : []).map((block) => block.text ?? "").join("");
		expect(userText).toContain("ack disconnect contract");
		expect(assistantText).toContain("Hello from the fake model");
		console.log(`ACK_DISCONNECT_TRACE ${JSON.stringify({ sourceSessionId: opened.sessionId, attachedSessionId: attached.sessionId, ack, wasStreamingOnAttach: attached.state.isStreaming, userRetained: true, assistantCompleted: true })}`);
	});
});
