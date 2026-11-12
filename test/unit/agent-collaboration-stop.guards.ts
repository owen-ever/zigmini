import { expect } from "bun:test";
import { join } from "node:path";
import type * as StoreModule from "../../src/store.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as ApprovalsModule from "../../src/approvals.ts";
import type * as FilesModule from "../../src/agent/files.ts";
import type * as CollaborationModule from "../../src/agent/collaboration.ts";
import { world, request, consume, settle, finish } from "../fixtures/agent-collaboration-store.ts";

// F2 review blockers of agent-collaboration-292: a dropped collaboration dispatch never rejects into a `void`, and a
// user stop of a peer run ends its request once. The modules are parameters so test/mutation/agent-collaboration-stop.test.ts
// can run the watcher cases against a mutated copy of src/.

export interface Modules {
	readonly storage: typeof StoreModule;
	readonly hub: typeof HubModule;
	readonly approvals: typeof ApprovalsModule;
	readonly files: typeof FilesModule;
	readonly collaboration: typeof CollaborationModule;
}
type World = ReturnType<typeof world>;

async function trash(path: string): Promise<void> {
	const child = Bun.spawn(["/usr/bin/trash", path], { stdout: "ignore", stderr: "pipe" });
	const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	expect(exit, stderr).toBe(0);
}

async function using(m: Modules, body: (w: World) => void | Promise<void>): Promise<void> {
	const w = world(m.storage);
	try { await body(w); } finally { w.close(); await trash(w.dir); }
}

/** main asked A and A's result committed: A's reply to main is queued, the only collaboration input of main. */
function queuedRootReply(w: World): { requestId: string; replyId: string } {
	const requestId = w.store.acceptAgentRequest(request("stop:root", "A"), w.main, w.gate).requestId;
	finish(w, consume(w, requestId));
	const reply = w.store.agentActivations(requestId).find(a => a.direction === "reply");
	if (!reply) throw new TypeError("fixture_reply_missing");
	expect(reply).toMatchObject({ targetConv: "main", state: "queued" });
	return { requestId, replyId: reply.id };
}

type Mode = "rpc_failure" | "stale_open";
/**
 * The real Hub with a real AgentCollaboration over the world's Store and a native client whose only scripted parts are
 * the open (stale: the engine disconnects while it is in flight) and get_state (rpc_failure: the RPC fails).
 */
async function dispatchWorld(m: Modules, w: World, mode: Mode) {
	const files = new m.files.AgentFileStore({ ZIGMINI_HOME: w.dir });
	const blocked: { conv: string; data: unknown }[] = [];
	const watchers = new Set<() => void>();
	let hub: InstanceType<typeof m.hub.Hub> | undefined;
	const native = {
		async command(type: string): Promise<unknown> {
			if (type === "open_session") {
				if (mode === "stale_open") await hub?.onOmoStatus("disconnected");
				return { sessionId: "rpc-main", state: { sessionId: "native-main", clientInputIdentity: true } };
			}
			if (type === "get_state" && mode === "rpc_failure") throw new Error("rpc_get_state_failed");
			return {};
		},
		send() {},
	};
	hub = new m.hub.Hub(w.store, new m.approvals.DialogGate(60000), { name: "fake", transcribe: async () => "" },
		{ cwd: w.dir, sessionDir: join(w.dir, "sessions"), permissionPreset: "full-access", sttLanguage: "en", agents: files }, (event) => {
			if (event.type === "agent.collaboration.blocked") blocked.push({ conv: event.conv, data: event.data });
			for (const watcher of [...watchers]) watcher();
		});
	new m.collaboration.AgentCollaboration({ hub, store: w.store, files }, "token");
	hub.attachOmo(native as never);
	await hub.onOmoStatus("ready");
	return { hub, blocked, watchers };
}

/**
 * Triggers a real `void` dispatch through the production wake path and waits (bounded) for the first of: an unhandled
 * rejection, a console line matching `line`, or the deadline. The listeners are installed before the trigger.
 */
async function observeDispatch(trigger: () => void, line: RegExp) {
	const rejections: unknown[] = [], logged: string[] = [];
	const done = Promise.withResolvers<void>();
	const onRejection = (reason: unknown) => { rejections.push(reason); done.resolve(); };
	const original = { error: console.error, info: console.info };
	const capture = (level: "error" | "info") => (...args: unknown[]) => {
		const text = args.map(String).join(" ");
		logged.push(`${level}: ${text}`);
		if (line.test(text)) done.resolve();
		original[level](...args);
	};
	process.on("unhandledRejection", onRejection);
	console.error = capture("error"); console.info = capture("info");
	const timer = setTimeout(() => done.reject(new Error(`dispatch_outcome_timeout: ${JSON.stringify(logged)}`)), 10000);
	try {
		trigger();
		await done.promise;
	} finally {
		clearTimeout(timer);
		console.error = original.error; console.info = original.info;
		process.off("unhandledRejection", onRejection);
	}
	return { rejections: rejections.map(String), logged };
}

async function closeHub(hub: InstanceType<typeof HubModule.Hub>): Promise<void> {
	await hub.onOmoStatus("disconnected");
	// After the disconnect no new flight starts; this returns the still-running one, if any, so it ends before the Store closes.
	await hub.dispatchCollaboration("main");
}

export const GUARDS: readonly { readonly name: string; readonly run: (m: Modules) => Promise<void> }[] = [
	{ name: "F2-1 a dispatch whose get_state RPC fails logs it, reports dispatch_failed and keeps the input queued, with no unhandled rejection", run: m => using(m, async w => {
		// Given: main owes a queued reply and the native get_state RPC fails.
		const { requestId, replyId } = queuedRootReply(w);
		const { hub, blocked } = await dispatchWorld(m, w, "rpc_failure");
		try {
			// When: the production wake path drops the dispatch promise (`void`).
			const seen = await observeDispatch(() => hub.wakeCollaborationReplies(), /collaboration dispatch failed \(main\)/);
			// Then: nothing escaped; the failure is logged and reported once, and the reply is still queued for a retry.
			expect(seen.rejections).toEqual([]);
			expect(seen.logged).toContain("error: collaboration dispatch failed (main): rpc_get_state_failed");
			expect(blocked).toEqual([{ conv: "main", data: { code: "dispatch_failed" } }]);
			expect(w.store.getAgentActivation(replyId)).toMatchObject({ state: "queued", quiesced: false });
			expect(w.store.getAgentRequest(requestId)?.state).toBe("completed");
			expect(w.store.nextAgentInput("main")?.activation.id).toBe(replyId);
		} finally { await closeHub(hub); }
	}) },
	{ name: "F2-1 a dispatch whose session open goes stale (engine disconnected) ends quietly at info level with the input still queued", run: m => using(m, async w => {
		// Given: main owes a queued reply and the engine disconnects while main's session open is in flight.
		const { replyId } = queuedRootReply(w);
		const { hub, blocked } = await dispatchWorld(m, w, "stale_open");
		try {
			// When: the production wake path drops the dispatch promise (`void`) and ensureSession throws stale_open_session.
			const seen = await observeDispatch(() => hub.wakeCollaborationReplies(), /collaboration dispatch \(main\) not ready/);
			// Then: no unhandled rejection, one info line, no blocked report, and the reply waits for the next ready dispatch.
			expect(seen.rejections).toEqual([]);
			expect(seen.logged).toContain("info: collaboration dispatch (main) not ready: stale_open_session");
			expect(seen.logged.filter(line => line.startsWith("error: collaboration dispatch"))).toEqual([]);
			expect(blocked).toEqual([]);
			expect(w.store.getAgentActivation(replyId)).toMatchObject({ state: "queued", quiesced: false });
		} finally { await closeHub(hub); }
	}) },
	{ name: "F2-2 a user stop of a running peer execution records its owner cancel, ends it once and frees the conversation", run: m => using(m, async w => {
		// Given: A runs main's request (consumed, not settled).
		const requestId = w.store.acceptAgentRequest(request("stop:run", "A"), w.main, w.gate).requestId;
		const running = consume(w, requestId);
		const before = w.store.getAgentRequest(requestId)!;
		// When: the owner stops A's run, and the aborted run settles.
		const receipt = w.store.cancelStoppedAgentExecution("A", running.activationId!, "owner_stopped");
		expect(receipt).toEqual({ requestId, state: "cancel_requested", revision: before.revision + 1, children: [] });
		expect(w.store.cancelRequestedExecutions()).toEqual([{ conv: "A", activationId: running.activationId! }]);
		settle(w, running);
		expect(w.store.finalizeAgentActivation(running.activationId!, () => w.gate)).toEqual({ result: null, missing: false });
		// Then: one terminal state, one result-less final reply to main, and A takes its next input.
		expect(w.store.getAgentRequest(requestId)).toMatchObject({ state: "cancelled", cancelReason: "owner_stopped", resultId: null });
		const finals = w.store.eventsAfter("main", 0).filter(e => e.type === "agent.collaboration.final_reply");
		expect(finals.map(e => e.data)).toEqual([{ requestId, rootId: before.rootId, direction: "reply", trust: "delegated",
			state: "cancelled", reason: "owner_stopped", resultId: null, manifest: [] }]);
		expect(w.store.agentActivations(requestId).filter(a => a.direction === "reply").map(a => a.state)).toEqual(["queued"]);
		expect(w.store.agentCollaborationBusy("A")).toBe(false);
		const next = w.store.acceptAgentRequest(request("stop:next", "A"), w.main, w.gate).requestId;
		expect(w.store.getAgentActivation(consume(w, next).activationId!)?.state).toBe("consumed");
	}) },
	{ name: "F2-2 a stop records nothing for an owner turn, another conversation, a settled run or a request already cancelling", run: m => using(m, async w => {
		const requestId = w.store.acceptAgentRequest(request("stop:refuse", "A"), w.main, w.gate).requestId;
		const running = consume(w, requestId);
		const revision = w.store.getAgentRequest(requestId)!.revision;
		// Another conversation's stop never names A's activation.
		expect(w.store.cancelStoppedAgentExecution("B", running.activationId!, "owner_stopped")).toBeNull();
		// An owner turn rebinding A (no activation) is not a peer execution.
		w.store.recordAgentBinding({ ...running, activationId: null, inputId: "owner:A:later" });
		expect(w.store.cancelStoppedAgentExecution("A", running.activationId!, "owner_stopped")).toBeNull();
		w.store.recordAgentBinding(running);
		expect(w.store.getAgentRequest(requestId)?.revision).toBe(revision);
		// A request already cancelling keeps its one cancel.
		expect(w.store.cancelAgentRequestAsOwner({ requestId, expectedRevision: revision, reason: "owner_cancelled" }).state).toBe("cancel_requested");
		expect(w.store.cancelStoppedAgentExecution("A", running.activationId!, "owner_stopped")).toBeNull();
		expect(w.store.getAgentRequest(requestId)).toMatchObject({ state: "cancel_requested", cancelReason: "owner_cancelled", revision: revision + 1 });
		// A settled (quiesced) run has nothing left to stop; a final request is never rewritten.
		settle(w, running);
		expect(w.store.cancelStoppedAgentExecution("A", running.activationId!, "owner_stopped")).toBeNull();
		const done = w.store.acceptAgentRequest(request("stop:done", "A"), w.main, w.gate).requestId;
		const finished = consume(w, done);
		finish(w, finished);
		expect(w.store.getAgentRequest(done)?.state).toBe("completed");
		expect(w.store.cancelStoppedAgentExecution("A", finished.activationId!, "owner_stopped")).toBeNull();
	}) },
	{ name: "F2-2 only a reply to a root requester executes no request, so only its stopped run settles without a cancel", run: m => using(m, async w => {
		// Given: main asked A (root R1); A, running R1, asked B (child C), and B's result queued C's reply to A.
		const r1 = w.store.acceptAgentRequest(request("stop:r1", "A"), w.main, w.gate).requestId;
		const a = consume(w, r1);
		const c = w.store.acceptAgentRequest(request("stop:c", "B"), a, w.gate).requestId;
		const b = consume(w, c);
		finish(w, b);
		const childReply = w.store.agentActivations(c).find(x => x.direction === "reply")!;
		// Then: C's reply to A executes R1, and C's request activation executes C: neither is root-only.
		expect(w.store.agentReplyWithoutExecution(childReply.id)).toBe(false);
		expect(w.store.agentReplyWithoutExecution(b.activationId!)).toBe(false);
		// And: R1's own reply to main (a root requester) executes nothing.
		settle(w, a);
		const rootReply = queuedRootReply(w);
		expect(w.store.agentReplyWithoutExecution(rootReply.replyId)).toBe(true);
		expect(w.store.agentReplyWithoutExecution("missing")).toBe(false);
	}) },
];
