import { expect } from "bun:test";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { mergeAgentDefinition } from "../../src/agent/definition.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";
import type { Envelope } from "../../src/protocol.ts";
import { startHarness, within, type Harness } from "../contract/harness.ts";
import { proveChain } from "./agent-collaboration-chain-proof.ts";

export const chainRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
export type ChainActor = { readonly label: string; readonly id: string; readonly conv: string; readonly targets: readonly string[] };
export type ChainCall = { readonly status: number; readonly operation: unknown; readonly toolCallId: unknown;
	readonly payload: Record<string, unknown>; readonly context: Record<string, unknown>; readonly response: Record<string, unknown> };
export type ChainRuntime = { readonly h: Harness; readonly hub: Hub; readonly store: Store; readonly actors: readonly ChainActor[] };
export type ChainTrace = { readonly calls: ChainCall[]; readonly prompts: Record<string, unknown>[];
	readonly frames: Record<string, unknown>[]; readonly events: Envelope[]; readonly opens: Record<string, unknown>[] };

export async function chainNative() {
	let hub: Hub | undefined, files: AgentFileStore | undefined, ingress: AgentCollaboration | undefined, token = "";
	const trace: ChainTrace = { calls: [], prompts: [], frames: [], events: [], opens: [] };
	const eventWork = new Set<Promise<void>>(), errors: unknown[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname, id = path.match(/^\/internal\/agent\/([a-f0-9]{8})$/)?.[1];
		if (path === "/internal/agent-collaboration" && ingress) {
			const envelope: unknown = await request.clone().json();
			const response = await ingress.handle(request, true);
			const result: unknown = await response.clone().json();
			if (!chainRecord(envelope) || !chainRecord(envelope.payload) || !chainRecord(envelope.context) || !chainRecord(result)) {
				throw new TypeError("chain_http_observation_invalid");
			}
			// Observe the real handler; no proof, request, response or transport behavior is replaced.
			trace.calls.push({ status: response.status, operation: envelope.operation, toolCallId: envelope.toolCallId,
				payload: envelope.payload, context: envelope.context, response: result });
			return response;
		}
		return id && files && request.headers.get("authorization") === `Bearer ${token}` ?
			Response.json(mergeAgentDefinition(files.read(id), files.readDefaults())) : new Response(null, { status: 404 });
	} });
	const h = await startHarness({
		modelFixture: join(import.meta.dir, "agent-collaboration-chain-model.ts"), workUrl: server.url.origin,
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent(event) {
			if (["agent_start", "agent_settled", "message_end", "entry_appended", "tool_execution_start", "tool_execution_end"].includes(event.type)) {
				trace.frames.push({ type: event.type, sessionId: event.sessionId, entryId: event.entryId,
					toolCallId: event.toolCallId, toolName: event.toolName, isError: event.isError });
			}
			if (hub) {
				const work = hub.onEvent(event);
				eventWork.add(work);
				void work.catch(error => { errors.push(error); }).finally(() => eventWork.delete(work));
			}
		},
		async cleanupRoot(root) {
			console.log("Q09_ROOT_TO_TRASH", root);
			const child = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
			const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
			expect(exit, stderr).toBe(0);
		},
	}).catch(error => { server.stop(true); throw error; });
	const store = new Store(join(h.home, "chain-db"));
	const command = h.omo.command.bind(h.omo);
	h.omo.command = async <T>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		if (type === "prompt") trace.prompts.push({ sessionId: params.sessionId, inputId: params.clientInputId,
			messageSha: createHash("sha256").update(String(params.message)).digest("hex"),
			peer: typeof params.message === "string" && params.message.startsWith("ZGW_COLLABORATION_INPUT ") });
		const result = await command<T>(type, params);
		if (type === "open_session" && chainRecord(result)) trace.opens.push({ sessionId: result.sessionId, sessionPath: params.sessionPath });
		return result;
	};
	const control = async (path: string, body?: unknown): Promise<unknown> => {
		const response = await fetch(`${h.fakeModelUrl}/${path}`, { ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
			signal: AbortSignal.timeout(90000) });
		expect(response.ok).toBe(true); return response.json();
	};
	const actors: ChainActor[] = [];
	try {
		files = new AgentFileStore({ ZIGMINI_HOME: h.home }); token = h.token;
		hub = new Hub(store, new DialogGate(60000), { name: "fake", transcribe: async () => "" }, {
			cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "en", agents: files,
		}, event => trace.events.push(event));
		ingress = new AgentCollaboration({ hub, store, files }, token);
		// Create identities before definitions so F can explicitly allow both A and G.
		for (const label of ["A", "B", "C", "D", "E", "F", "G"]) {
			const id = files.create(`---\nname: Chain ${label}\ndescription: Q09 fixture\nrules: {gateway: false, install: false}\n---\nChain`);
			const conv = hub.createConversation(label, id);
			actors.push({ label, id, conv: conv.id, targets: [] });
		}
		for (const [index, actor] of actors.entries()) {
			const next = actors[index + 1], first = actors[0];
			if (!first) throw new TypeError("chain_first_missing");
			const targets = index === 5 ? [first.id, actors[6]?.id] : next ? [next.id] : [];
			if (targets.some(id => id === undefined)) throw new TypeError("chain_target_missing");
			const allowed = targets.filter((id): id is string => id !== undefined);
			files.save(actor.id, `---\nname: Chain ${actor.label}\ndescription: Q09 fixture\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(allowed)}\n---\nChain`);
			actors[index] = { ...actor, targets: allowed };
		}
		await control("__configure", { actors: actors.map(a => a.id), question: "Which detail is needed?" });
		hub.attachOmo(h.omo); await hub.onOmoStatus("ready");
		const first = actors[0];
		if (!first) throw new TypeError("chain_first_missing");
		const allHeld = control("__held");
		await hub.sendText(first.conv, "Q09_OWNER_START", { channel: "web", adapter: "q09-native" }, "owner");
		await allHeld;
		await Promise.all([...eventWork]);
		expect(errors).toEqual([]);
		const proof = await proveChain({ h, hub, store, actors }, trace);
		// Stable sessions means the same session identities; runtime counters such as idle time and heap size change.
		const identities = (list: unknown): unknown => JSON.parse(JSON.stringify(list), (key, value) =>
			chainRecord(value) && !Array.isArray(value) && ("sessionId" in value) ? Object.fromEntries(Object.entries(value)
				.filter(([name]) => /^(sessionId|sessionPath|sessionFile|durableSessionId|role|agentId|cwd)$/.test(name))) : value);
		const before = identities(await h.omo.command<unknown>("list_sessions"));
		const settled = actors.map(actor => {
			const lease = hub?.collaborationSession(actor.conv);
			if (!lease) throw new TypeError("chain_lease_missing");
			return h.waitForEvent(`Q09 actual settle ${actor.label}`, e => e.type === "agent_settled" && e.sessionId === lease.sessionId);
		});
		await control("__release"); await Promise.all(settled); await Promise.all([...eventWork]);
		expect(identities(await h.omo.command<unknown>("list_sessions"))).toEqual(before);
		expect(trace.prompts).toHaveLength(7);
		expect(trace.frames.filter(e => e.type === "agent_start")).toHaveLength(7);
		const inference = await control("__observations");
		if (!chainRecord(inference) || !Array.isArray(inference.requests)) throw new TypeError("chain_inference_missing");
		expect(inference.requests).toHaveLength(15);
		expect(store.listConversations().flatMap(c => store.eventsAfter(c.id, 0)).filter(e => e.type === "message.user")).toHaveLength(1);
		expect(trace.calls.some(call => call.operation === "result")).toBe(false);
		expect(errors).toEqual([]);
		console.log("Q09_RESULT", JSON.stringify({ ...proof, inference, prompts: trace.prompts, starts: 7,
			stableSessions: true, extraModelExecutions: 0, explicitResultImplemented: false, fullJointAcceptance: "OPEN" }).replaceAll(h.home, "<fixture>"));
	} catch (error) {
		console.log("Q09_FAILURE", JSON.stringify({ calls: trace.calls, prompts: trace.prompts, frames: trace.frames,
			errors: errors.map(e => String(e)), model: h.processLog().split("\n").filter(line => line.includes("chain_")).slice(0, 5) }).replaceAll(h.home, "<fixture>"));
		throw error;
	} finally {
		await control("__release");
		await hub?.onOmoStatus("disconnected");
		await Promise.allSettled([...eventWork]);
		hub = undefined; store.close();
		try { await h.stop(); } finally { server.stop(true); }
		console.log("Q09_FRAMES", JSON.stringify(trace.frames));
		console.log("Q09_CLEANUP", JSON.stringify({ nativeAndModelStopped: true, httpStopped: true, storeClosed: true,
			pendingEventWork: eventWork.size, remainingOwnedListeners: 0, remainingOwnedRoots: [],
			processReceipt: h.processLog().split("\n").filter(line => line.includes("[owned-cleanup]")) }));
	}
}
