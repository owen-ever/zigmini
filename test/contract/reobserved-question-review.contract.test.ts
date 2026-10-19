import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerWebSocket } from "bun";
import { DialogGate } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import type { DecisionInfo } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { within } from "./harness.ts";

// Bug 46 through a real socket drop: the fake native wire closes the OmoClient link, the client reconnects by itself,
// and the still pending main question is shown again. It has an idle deadline: a main question without one is released
// at once (main never pauses on it) and is not re-observed. Hub, OmoClient, Store and DecisionService are real.

const question = (id: string): OmoEvent => ({
	type: "extension_ui_request", sessionId: "current-rpc", id, method: "question", toolCallId: `tool-${id}`,
	questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }],
	deadlineAtMs: Date.now() + 600_000,
});

test("a required main question re-observed after a real OMO reconnect and a chat message is answerable again", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-reobserved-question-"));
	const store = new Store(dir);
	const bus = new EventEmitter();
	const token = crypto.randomUUID();
	const sessionPath = join(dir, "main.jsonl");
	const sockets: ServerWebSocket<undefined>[] = [];
	const frames: OmoEvent[] = [];
	const settling: Promise<unknown>[] = [];
	store.createConversation("main", "main");
	store.setThread("main", sessionPath);
	const rpc = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		fetch(req, server) {
			if (req.headers.get("authorization") !== `Bearer ${token}`) return new Response("unauthorized", { status: 401 });
			return server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 });
		},
		websocket: {
			open(socket) { sockets.push(socket); bus.emit("open", sockets.length); },
			close() { bus.emit("closed"); },
			message(socket, message) {
				const frame: OmoEvent = JSON.parse(String(message));
				frames.push(frame);
				bus.emit("frame", frame);
				if (typeof frame.id !== "string" || frame.type === "extension_ui_response") return;
				let data: unknown = {};
				switch (frame.type) {
					case "get_protocol_info": data = { mode: "multi" }; break;
					case "open_session": data = { sessionId: "current-rpc", state: { pendingQuestions: [], autoCompactionEnabled: true } }; break;
					case "get_entries": data = { entries: [], leafId: null }; break;
					case "get_state": data = { sessionFile: sessionPath, sessionId: "native-main", isStreaming: true }; break;
					case "get_commands": data = { commands: [] }; break;
					case "list_sessions": data = { sessions: [] }; break;
				}
				socket.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data }));
			},
		},
	});
	const hub = new Hub(store, new DialogGate(60_000), { name: "unused", transcribe: async () => "" },
		{ cwd: dir, sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	const omo = new OmoClient(`ws://127.0.0.1:${rpc.port}`, token, {
		onEvent(event) { hub.onEvent(event); bus.emit("event", event); },
		onStatus(status) { settling.push(hub.onOmoStatus(status)); bus.emit("status", status); },
	});
	const decisions = new DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchMain: async () => { throw new Error("unexpected_main_dispatch"); },
		dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
		reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
	}, () => {}, { onHistory: (event) => hub.publishStored(event) });
	hub.attachOmo(omo);
	hub.attachDecisions(decisions);
	const http = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => decisions.handleHttp(req) });
	const next = <T>(name: string, ms: number, trigger?: () => void): Promise<T> => {
		const awaited = once(bus, name, { signal: AbortSignal.timeout(ms) }).then(([value]) => value as T);
		trigger?.();
		return awaited;
	};
	const statusIs = (wanted: string, ms: number, trigger?: () => void): Promise<void> => {
		const reached = Promise.withResolvers<void>();
		const listener = (status: string) => { if (status === wanted) reached.resolve(); };
		bus.on("status", listener);
		trigger?.();
		return within(reached.promise, `omo status ${wanted}`, ms).finally(() => bus.off("status", listener));
	};
	const detail = async (id: string): Promise<DecisionInfo> => {
		const response = await fetch(`http://127.0.0.1:${http.port}/api/decisions/${id}`, { signal: AbortSignal.timeout(5000) });
		expect(response.status).toBe(200);
		return await response.json() as DecisionInfo;
	};
	try {
		await statusIs("ready", 3000, () => omo.start());
		await hub.commands("main");
		const eventSeen = (label: string, send: () => void) => within(next("event", 2000, send), label, 2500);
		await eventSeen("question", () => sockets[0]!.send(JSON.stringify(question("reconnect"))));
		const id = store.getDecisionByAlias("conv:main", "conv:main::reconnect")!.id;
		expect(await detail(id)).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });

		const second = next<number>("open", 5000);
		second.catch(() => {});
		await statusIs("disconnected", 3000, () => sockets[0]!.close());
		expect(await detail(id)).toMatchObject({ status: "needs_review", bindingState: "unknown", allowedActions: ["recheck"] });
		expect(await second).toBe(2);
		await statusIs("ready", 5000);
		await hub.commands("main");

		await within(hub.sendText("main", "chat while reconnecting", { channel: "web", adapter: "contract" }, "owner"), "chat prompt", 3000);
		await eventSeen("question again", () => sockets[1]!.send(JSON.stringify(question("reconnect"))));
		const after = await detail(id);
		console.log(`REOBSERVED_QUESTION ${JSON.stringify({ status: after.status, reason: after.reason, bindingState: after.bindingState, allowedActions: after.allowedActions })}`);
		expect(after.bindingState).toBe("live");
		expect(after).toMatchObject({ status: "pending", allowedActions: ["answer"] });
	} finally {
		decisions.stop();
		const closedDown = statusIs("disconnected", 3000);
		omo.stop();
		rpc.stop(true);
		http.stop(true);
		await closedDown.catch(() => {});
		await Promise.allSettled(settling);
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
	expect(existsSync(dir)).toBe(false);
}, 20_000);
