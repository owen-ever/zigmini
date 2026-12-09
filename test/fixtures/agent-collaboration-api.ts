import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Hub } from "../../src/hub.ts";
import type { Store } from "../../src/store.ts";
import { DialogGate } from "../../src/approvals.ts";
import type { AgentFileStore } from "../../src/agent/files.ts";
import type { OmoRpc } from "../../src/omo/generations.ts";
import type { CollaborationInvocation, CollaborationTool } from "../../host/omo-bridge/agent-collaboration.ts";
import { CollaborationControl, registerAgentCollaboration } from "../../host/omo-bridge/agent-collaboration.ts";
import { CollaborationSnapshots, type NativeFileSdk, type FilePolicy } from "../../host/omo-bridge/agent-collaboration-files.ts";
import { loadEngineSdk } from "../../src/engine/index.ts";
import type { AgentCollaboration, AttachmentExports } from "../../src/agent/collaboration.ts";
import type { MessageGuard } from "../../src/security-check.ts";
import type { NativeDocumentBuild } from "../../src/attachments/document-reader.ts";
import { removeOwnedTemp } from "./owned-temp.ts";

type Modules = { readonly AgentCollaboration: typeof AgentCollaboration; readonly Hub: typeof Hub;
	readonly Store: typeof Store; readonly AgentFileStore: typeof AgentFileStore };
/** Wire-level unit fixture. Native SDK acceptance is separately exercised by api-native.ts. */
export async function apiWorld(modules: Modules, role: "main" | "agent" = "main", admission: "started" | "queued" | "handled" = "started",
	options: { readonly owner?: (req: Request, trusted: boolean) => { readonly ownerRef: string } | Response;
		readonly guard?: Pick<MessageGuard, "check" | "hold" | "existing">; readonly documentReader?: NativeDocumentBuild | null;
		/** Todo 22: the 293 attachment exporter, built on this world's Store and folder, and work before the fixture's owner input. */
		readonly attachments?: (store: Store, root: string) => AttachmentExports;
		readonly prepare?: (conv: string, targetConv: string) => Promise<void>;
		/** Other temp folders of the test that close() removes with the world (bug 469). */
		readonly temps?: readonly string[] } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "api-world-"))), store = new modules.Store(join(root, "data"));
	const files = new modules.AgentFileStore({ ZIGMINI_HOME: root });
	const definition = (targets: readonly string[] = []) =>
		`---\nname: Fixture\ndescription: API boundary\ncollaboration: {targets: ${JSON.stringify(targets)}}\n---\nFixture`;
	const target = files.create(definition()), actor = role === "agent" ? files.create(definition([target])) : null;
	const hub = new modules.Hub(store, new DialogGate(1000), { name: "fixture", transcribe: async () => "" }, {
		cwd: root, sessionDir: root, permissionPreset: "full-access", sttLanguage: "en", agents: files, ...(options.guard ? { guard: options.guard } : {}),
	}, event => events.push(event));
	const events: unknown[] = [];
	const targetConv = hub.createConversation("Target", target).id;
	const conv = actor === null ? "main" : hub.createConversation("Source", actor).id;
	const tools = new Map<string, CollaborationTool>(), handlers = new Map<string, (data: unknown) => unknown>();
	const path = join(root, `zgw-${conv}.jsonl`), durable = randomUUID(), sessionId = "unit-native-handle";
	const entries: Record<string, unknown>[] = [];
	const manager = { getSessionId: () => durable, getSessionFile: () => path, getEntries: () => entries, getLeafId: () => entries.at(-1)?.id ?? null };
	const ctx = { sessionManager: manager };
	let current = true, rpcBarrier: (() => Promise<void>) | undefined;
	let bindTicket: unknown;
	let reportedEntry: string | undefined;
	const calls: CollaborationInvocation[] = [], responses: Response[] = [];
	let ingress: AgentCollaboration;
	let intercept: ((request: Request) => Request) | undefined;
	// A test may answer chosen native commands itself (for example a rotation's readiness and close); undefined falls through.
	let native: ((type: string, params: Record<string, unknown>) => unknown) | undefined;
	const control = registerAgentCollaboration({
		sessionKind: "interactive", sessionContext: { zgw_role: role, zgw_conv: conv, ...(actor ? { zgw_agent: actor } : {}) },
		rpc: { handle: (name, handler) => { handlers.set(name, handler); } },
		registerTool: tool => { tools.set(tool.name, tool); },
	}, async call => {
		calls.push(call);
		const request = new Request(`http://localhost${call.route}`, { method: call.method, ...(call.method === "GET" ? {} : { body: Buffer.from(call.body) }),
			headers: { authorization: ["Bearer", "unit-token"].join(" "), "content-type": call.contentType ?? "application/json", "x-zgw-managed-proof": JSON.stringify(call.proof) } });
		const response = await ingress.handle(intercept ? intercept(request) : request, true);
		responses.push(response.clone());
		if (call.method === "GET" && response.ok) {
			const bytes = Buffer.from(await response.arrayBuffer());
			return { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
		}
		return response.json();
	});
	if (!(control instanceof CollaborationControl)) throw new TypeError("registration_missing");
	const rpc: OmoRpc = {
		currentStatus: "ready", protocolInfo: {}, start() {}, stop() {}, send() {}, async resumeUi() { return {}; },
		async command<T>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			let result: unknown = native?.(type, params);
			if (result !== undefined) return JSON.parse(JSON.stringify(result));
			switch (type) {
				case "open_session":
					if (params.sessionPath !== path) {
						// This wire fixture models an independently busy target; real owner barriers live in api-native.
						result = { sessionId: `busy-${targetConv}`, state: { sessionId: `durable-${targetConv}`, clientInputIdentity: true, isStreaming: true, pendingQuestions: [] } };
						break;
					}
					control.start(ctx); control.applied({ definitionSha: "a".repeat(64), fingerprint: "b".repeat(64) });
					result = { sessionId, state: { sessionId: durable, clientInputIdentity: true, isStreaming: false, pendingQuestions: [] } }; break;
				case "list_sessions": result = { sessions: current ? [{ sessionId, sessionPath: path, status: "open" }] : [] }; break;
				case "get_state": result = { sessionId: durable, sessionFile: path, isStreaming: true }; break;
				case "get_entries":
					if (rpcBarrier) await rpcBarrier();
					result = { entries, leafId: entries.at(-1)?.id ?? null }; break;
				case "extension_request":
					if (params.name === "zgw.agent_warnings") result = { warnings: [], appliedSha: "a".repeat(64) };
					else {
						const handler = handlers.get(String(params.name));
						if (!handler) throw new TypeError("native_handler_missing");
						if (params.name === "zgw.agent_collaboration_bind") bindTicket = params.data;
						result = await handler(params.data);
						if (params.name === "zgw.agent_collaboration_identity" && reportedEntry !== undefined &&
							typeof result === "object" && result !== null) result = { ...result, inputEntryId: reportedEntry };
					}
					break;
				case "prompt": {
					const message = { role: "user", clientInputId: params.clientInputId, content: [{ type: "text", text: params.message }] };
					control.input({ inputId: `${durable}:${entries.length}` });
					if (admission !== "started") { result = { disposition: admission }; break; }
					entries.push({ id: randomUUID(), parentId: entries.at(-1)?.id ?? null, type: "message", message });
					await hub.onEvent({ type: "message_end", sessionId, message });
					result = { disposition: "started" }; break;
				}
				default: result = {};
			}
			// OmoRpc is a generic transport; structuredClone preserves its wire behavior without a type cast.
			return JSON.parse(JSON.stringify(result));
		},
	};
	ingress = new modules.AgentCollaboration({ hub, store, files, ...(options.owner ? { owner: options.owner } : {}),
		...(options.attachments ? { attachments: options.attachments(store, root) } : {}),
		...(options.documentReader === undefined ? {} : { documentReader: options.documentReader }) }, "unit-token");
	hub.attachOmo(rpc); await hub.onOmoStatus("ready");
	await options.prepare?.(conv, targetConv);
	await hub.sendText(conv, "fixture input", { channel: "web", adapter: "unit" }, "owner");
	const execute = async (operation: string, args: Record<string, unknown>, id: string = randomUUID()) => {
		const name = `zgw_agent_${operation}`, tool = tools.get(name);
		if (!tool) throw new TypeError("tool_missing");
		if (!entries.some(e => e.id === `entry-${id}`)) entries.push({ id: `entry-${id}`, parentId: entries.at(-1)?.id ?? null,
			type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } });
		await tool.execute(id, args, undefined, undefined, ctx);
		const response = responses.at(-1);
		if (!response) throw new TypeError("response_missing");
		return response;
	};
	return {
		root, store, files, hub, ingress, control, conv, actor, target, targetConv, calls, responses, events, execute, definition,
		intercept(fn: (request: Request) => Request) { intercept = fn; },
		native(fn: (type: string, params: Record<string, unknown>) => unknown) { native = fn; },
		sessionPath: path, sessionId, durable,
		barrier(fn: () => Promise<void>) { rpcBarrier = fn; },
		async installFiles(policy?: FilePolicy) {
			const sdk = await loadEngineSdk<NativeFileSdk>();
			const boundary = new CollaborationSnapshots({ root: files.root, control, queue: sdk.withFileMutationQueue,
				assertKnowledgeLock() { throw new TypeError("peer_lock_not_bound"); } });
			boundary.install({ sessionKind: "interactive", sessionContext: {}, rpc: { handle() {} },
				registerTool: tool => { tools.set(tool.name, tool); } }, { sdk, cwd: root, ...(policy ? { policy } : {}) });
		},
		retireNative() { current = false; },
		/** The native assistant's final stop entry, which the Hub's settle requires after the consumed input. */
		finishTurn() {
			entries.push({ id: randomUUID(), parentId: entries.at(-1)?.id ?? null, type: "message",
				message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "done" }] } });
		},
		reportEntry(entry: string) { reportedEntry = entry; },
		interleaveInput() {
			entries.push({ id: randomUUID(), parentId: entries.at(-1)?.id ?? null, type: "message",
				message: { role: "user", clientInputId: randomUUID(), content: [] } });
		},
		repeatNativeCall(id: string) {
			entries.push({ id: randomUUID(), parentId: entries.at(-1)?.id ?? null, type: "message",
				message: { role: "assistant", content: [{ type: "toolCall", id, name: "zgw_agent_request" }] } });
		},
		rebind() { return control.bind(bindTicket); },
		async foreignRequest() {
			const sender = files.create(definition([target]));
			const foreignConv = store.createConversation(randomUUID(), "Foreign", sender);
			const binding = store.agentBinding(conv);
			if (!binding) throw new TypeError("binding_missing");
			const foreign = { ...binding, convId: foreignConv.id, agentId: sender, lifecycleEpoch: store.ensureAgentLifecycle(sender),
				sessionPath: join(root, "foreign.jsonl"), durableSessionId: randomUUID(), inputId: randomUUID() };
			store.setThread(foreign.convId, foreign.sessionPath); store.recordAgentBinding(foreign);
			return store.acceptAgentRequest({ toolCallId: randomUUID(), targetAgentId: target, kind: "question", text: "foreign fixture", files: [] },
				foreign, { mode: "standalone", assertAccess(_tx, source, destination) {
					if (source.convId !== foreign.convId || destination.agentId !== target) throw new TypeError("foreign_fixture_scope");
					return undefined;
				} });
		},
		request: (id?: string) => execute("request", { agentId: target, kind: "question", text: "literal /compact" }, id),
		// Bug 469: the world removes its own folder.
		async close() { await hub.onOmoStatus("disconnected"); store.close(); console.log("API_UNIT_CLOSED", root); for (const dir of [root, ...options.temps ?? []]) removeOwnedTemp(dir); },
	};
}
