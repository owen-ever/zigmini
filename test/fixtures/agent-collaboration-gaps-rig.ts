import { expect } from "bun:test";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { AgentToolBindings, AgentToolInternalApi, Hub } from "../../src/hub.ts";
import { access as agentToolAccess, permissionOutcome as agentToolPermissionOutcome } from "../../src/agent/tool-permissions.ts";
import { createAgentToolDeliverer, enginePolicy, type ProductionDelivery } from "../../src/agent/tool-delivery.ts";
import { Store } from "../../src/store.ts";
import { DecisionService } from "../../src/decisions.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { mergeAgentDefinition } from "../../src/agent/definition.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";
import { startHarness, type Harness } from "../contract/harness.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import type { MessageGuard } from "../../src/security-check.ts";
import type { NativeDocumentBuild } from "../../src/attachments/document-reader.ts";
import type { AttachmentService } from "../../src/attachments/service.ts";
import type { Envelope } from "../../src/protocol.ts";
import type { NativeReplyObserver } from "../../src/reply-notifications.ts";
import { removeOwnedTemp } from "./owned-temp.ts";

export const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
export type Observation = { readonly actor: string; readonly phase: string; readonly ordinal: number; readonly requestId: string | null; readonly toolResults: readonly string[]; readonly reply?: unknown };
type Step = { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> } | { readonly park: string } | { readonly text: string };
type Command = { readonly type: string; readonly params: Record<string, unknown> };
type Hooks = {
	/** Delays handing this engine frame (and every later one, in order) to the Hub until the returned promise settles. */
	readonly holdFrame?: (event: OmoEvent) => Promise<void> | undefined;
	readonly afterIngress?: (status: number) => void;
	/** Sees an unread copy of every collaboration HTTP request before the ingress handles it (a wire capture). */
	readonly onIngress?: (request: Request) => void;
	/** The gateway message security check given to the Hub, as main.ts wires it. */
	readonly guard?: Pick<MessageGuard, "check" | "hold" | "existing">;
	/** The 293 native document reader for files.read text/pages; built from the rig home. */
	readonly documentReader?: (home: string) => NativeDocumentBuild;
	/** Sees every frame the Hub broadcasts to the gateway's clients, in order. */
	readonly broadcast?: (frame: Envelope) => void;
	/** The native reply notification observer given to the Hub, as main.ts wires it; built over the rig Store. */
	readonly replies?: (store: Store) => NativeReplyObserver;
	/** The engine binary (e.g. a pinned clone with the agent-tool-authority patch); default the harness engine. */
	readonly omoBin?: string;
	/** 294 wiring as src/main.ts has it: session binds, /internal/agent-tools routes, the authority provider, owner answers and delivery. */
	readonly agentTools?: boolean;
	/** Todo 19: the engine's omo.json (agent and category models of native children) and agent-folder files (user-scope skills). */
	readonly omoConfig?: Readonly<Record<string, unknown>>;
	readonly agentFiles?: Readonly<Record<string, string>>;
	/** F1-B1: extra engine extensions (a fixture code-tool host) and MCP servers (bundled network servers shadowed by local ones). */
	readonly extensions?: readonly string[];
	/** F1-B1: the scripted models' input kinds (image input lets look_at reach the scripted model). */
	readonly modelInput?: readonly ("text" | "image")[];
	readonly mcpServers?: Readonly<Record<string, { readonly command: string; readonly args: readonly string[] }>>;
	/** Todo 19: extra bridge environment (a test TMPDIR and the tests' trash stand-in for restricted launch roots). */
	readonly env?: Readonly<Record<string, string>>;
	/** Todo 22: the 293 attachment service as main.ts wires it (Hub documents and the collaboration exporter), over the rig Store and home. */
	readonly documents?: (store: Store, home: string) => AttachmentService;
	/** Improvement 592: read at each build, so a rebuilt gateway after crash() can come up with the agent lock on (a release that locks). */
	readonly agentsLocked?: () => boolean;
};
const TOOL_OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;

/** Real engine, bridge, Hub, DecisionService and HTTP ingress over one isolated Store; only inference is scripted. */
export async function gapsRig(label: string, intercept?: (command: Command, forward: () => Promise<unknown>) => Promise<unknown>, hooks: Hooks = {}) {
	let hub: Hub | undefined, service: DecisionService | undefined, ingress: AgentCollaboration | undefined, toolApi: AgentToolInternalApi | undefined;
	const toolDeliveries: Promise<ProductionDelivery>[] = [];
	const errors: unknown[] = [], work = new Set<Promise<void>>(), waiters = new Set<() => void>();
	const prompts: { readonly sessionId: unknown; readonly collaboration: boolean }[] = [];
	const poke = () => { for (const waiter of [...waiters]) waiter(); };
	let files: AgentFileStore | undefined, token = "", frames: Promise<unknown> | undefined;
	// Each connected Hub gets its own engine handle; a crash retires it, so the dead gateway's pending work never acts again.
	let epoch = 0;
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname, id = path.match(/^\/internal\/agent\/([a-f0-9]{8})$/)?.[1];
		try {
			if (path.startsWith("/internal/agent-collaboration") && ingress) {
				hooks.onIngress?.(request.clone());
				const response = await ingress.handle(request, true);
				hooks.afterIngress?.(response.status);
				return response;
			}
			if (path.startsWith("/api/decisions/") && service) return await service.handleHttp(request);
			if (toolApi && AgentToolInternalApi.route(path)) return await toolApi.handle(request, true);
			return id && files && request.headers.get("authorization") === `Bearer ${token}` ?
				Response.json(mergeAgentDefinition(files.read(id), files.readDefaults())) : new Response(null, { status: 404 });
		} finally { queueMicrotask(poke); }
	} });
	const h: Harness = await startHarness({
		modelFixture: join(import.meta.dir, "agent-collaboration-gaps-model.ts"), workUrl: server.url.origin, ...(hooks.omoBin ? { omoBin: hooks.omoBin } : {}),
		...(hooks.omoConfig ? { omoConfig: hooks.omoConfig } : {}), ...(hooks.agentFiles ? { agentFiles: hooks.agentFiles } : {}),
		...(hooks.extensions ? { extensions: hooks.extensions } : {}), ...(hooks.mcpServers ? { mcpServers: hooks.mcpServers } : {}),
		...(hooks.modelInput ? { modelInput: hooks.modelInput } : {}),
		...(hooks.env ? { inheritedEnv: { ...process.env, ...hooks.env } } : {}),
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent: event => route(event),
		async cleanupRoot(root) {
			removeOwnedTemp(root);
		},
	}).catch(error => { server.stop(true); throw error; });
	function route(event: OmoEvent): void {
			poke();
			if (!hub) return;
			const held = hooks.holdFrame?.(event);
			if (held || frames !== undefined) {
				const job = (frames ?? Promise.resolve()).then(() => held).then(() => hub ? hub.onEvent(event) : undefined);
				frames = job.catch(() => undefined);
				work.add(job);
				void job.catch(error => { errors.push(error); }).finally(() => { work.delete(job); poke(); });
				return;
			}
			const job = hub.onEvent(event);
			work.add(job);
			void job.catch(error => { errors.push(error); }).finally(() => { work.delete(job); poke(); });
	}
	// The gateway's engine connection; a crash replaces it with a new one, as a restarted gateway process opens.
	let client = h.omo;
	const wrap = (target: OmoClient) => {
		const raw = target.command.bind(target);
		target.command = async <T>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
			if (type === "prompt") prompts.push({ sessionId: params.sessionId,
				collaboration: typeof params.message === "string" && params.message.startsWith("ZGW_COLLABORATION_INPUT ") });
			const forward = () => raw<unknown>(type, params);
			return (intercept ? await intercept({ type, params }, forward) : await forward()) as T;
		};
		return raw;
	};
	let command = wrap(client);
	const store = new Store(join(h.home, `${label}-db`));
	files = new AgentFileStore({ ZIGMINI_HOME: h.home }); token = h.token;
	const agentFiles = files;
	const reader = hooks.documentReader?.(h.home);
	const replies = hooks.replies?.(store);
	const documents = hooks.documents?.(store, h.home);
	const build = () => {
		const bindings = hooks.agentTools ? new AgentToolBindings() : undefined;
		const local = new Hub(store, new DialogGate(60000), { name: "fake", transcribe: async () => "" }, {
			cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "en", agents: agentFiles,
			...(hooks.guard ? { guard: hooks.guard } : {}), ...(replies ? { replies } : {}), ...(bindings ? { agentTools: { bindings } } : {}), ...(documents ? { documents } : {}),
			...(hooks.agentsLocked?.() ? { agentsLocked: true } : {}),
		}, frame => { hooks.broadcast?.(frame); queueMicrotask(poke); });
		const decisions = new DecisionService(store, {
			liveBinding: decision => local.decisionLiveBinding(decision), sendLive: decision => local.sendDecisionLive(decision),
			dispatchMain: input => local.dispatchDecisionMain(input), dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
			dispatchCollaboration: conv => local.dispatchCollaboration(conv), reconcile: decision => local.reconcileDecisionMain(decision.ownerConv),
		}, () => {}, { onHistory: event => { local.publishStored(event); queueMicrotask(poke); } });
		ingress = new AgentCollaboration({ hub: local, store, files: agentFiles, ...(reader ? { documentReader: reader } : {}),
			...(reader || documents ? { owner: () => ({ ownerRef: "owner" }) } : {}), ...(documents ? { attachments: documents } : {}),
			...(bindings ? { authority: { mode: "authority" as const, provider: { mode: "authority" as const, access: agentToolAccess, permissionOutcome: agentToolPermissionOutcome,
				assertAccess: () => undefined } } } : {}) }, token);
		if (bindings) {
			toolApi = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: token, changed: () => decisions.refresh(), policy: enginePolicy });
			const deliverer = createAgentToolDeliverer({ ledger: store.toolPermissions, engine: conv => local.agentToolEngine(conv), generation: 1 + epoch });
			decisions.useToolPrincipal(() => TOOL_OWNER);
			decisions.useToolGranted(invocationId => { toolDeliveries.push(deliverer.deliver(invocationId)); });
		}
		local.attachDecisions(decisions);
		hub = local; service = decisions;
	};
	build();
	const settle = async () => { while (work.size) await Promise.allSettled([...work]); };
	const rig = {
		h, store, files: agentFiles, server, errors, prompts, toolDeliveries,
		hub: () => { if (!hub) throw new Error("hub_detached"); return hub; },
		service: () => { if (!service) throw new Error("decisions_detached"); return service; },
		ingress: () => { if (!ingress) throw new Error("ingress_detached"); return ingress; },
		define(actor: string, targets: readonly string[], revision = 1): string {
			return agentFiles.create(definition(actor, targets, revision));
		},
		redefine(id: string, actor: string, targets: readonly string[], revision: number): void { agentFiles.save(id, definition(actor, targets, revision)); },
		appliedSha: (id: string) => mergeAgentDefinition(agentFiles.read(id), agentFiles.readDefaults()).sha,
		async connect() {
			const local = rig.hub(), mine = epoch;
			local.attachOmo(new Proxy(client, { get(target, prop) {
				// A command of a crashed gateway never reaches the engine and never answers, like a killed process.
				if (prop === "command") return (type: string, params?: Record<string, unknown>) => mine === epoch ? target.command(type, params) : new Promise(() => {});
				const value: unknown = Reflect.get(target, prop, target);
				return typeof value === "function" ? value.bind(target) : value;
			} }));
			await local.onOmoStatus("ready");
		},
		/**
		 * The gateway process dies: no disconnect handling runs, its pending engine commands never answer, no later engine
		 * frame or HTTP call reaches it, and its engine connection closes. The engine, its sessions and the committed Store
		 * survive; the next gateway gets a new engine connection here and starts with rebuild() and connect().
		 */
		async crash() {
			epoch += 1;
			service?.stop();
			hub = undefined; service = undefined; ingress = undefined; toolApi = undefined; frames = undefined;
			work.clear();
			client.stop();
			const ready = Promise.withResolvers<void>();
			const next = new OmoClient(h.url, h.token, {
				onEvent: event => { h.events.push(event); route(event); },
				onStatus: (status, detail) => { if (status === "ready") ready.resolve(); else if (detail) ready.reject(new Error(`omo reconnect failed: ${detail}`)); },
			});
			next.start();
			await ready.promise;
			client = next; command = wrap(next);
		},
		async disconnect() {
			service?.stop();
			await hub?.onOmoStatus("disconnected");
			await settle();
			hub = undefined; service = undefined; ingress = undefined; toolApi = undefined;
		},
		rebuild: build,
		async script(steps: Record<string, readonly Step[]>) {
			expect((await fetch(`${h.fakeModelUrl}/__script`, { method: "POST", body: JSON.stringify(steps) })).ok).toBe(true);
		},
		async observations(): Promise<Observation[]> {
			const value: unknown = await (await fetch(`${h.fakeModelUrl}/__observations`)).json();
			return record(value) && Array.isArray(value.observations) ? value.observations as Observation[] : [];
		},
		/** F1-B1: the tools the engine offered in each actor's latest model request (key: actor label, or `*:<phase>` for a native child). */
		async tools(): Promise<Record<string, { type?: string; function?: { name?: string; parameters?: unknown } }[]>> {
			return await (await fetch(`${h.fakeModelUrl}/__tools`)).json() as Record<string, { type?: string; function?: { name?: string; parameters?: unknown } }[]>;
		},
		async parked(name: string) { expect((await fetch(`${h.fakeModelUrl}/__parked/${name}`, { signal: AbortSignal.timeout(60000) })).ok).toBe(true); },
		async unpark(name: string) { expect((await fetch(`${h.fakeModelUrl}/__unpark/${name}`, { method: "POST" })).ok).toBe(true); },
		owner: (conv: string, text: string) => rig.hub().sendText(conv, text, { channel: "web", adapter: `${label}-native` }, "owner"),
		async sessionId(conv: string): Promise<string> {
			const listed: { sessions: { sessionId: string; sessionPath: string }[] } = await command("list_sessions", { include_workers: true });
			const found = listed.sessions.find(session => session.sessionPath === store.getConversation(conv)?.threadId);
			if (!found) throw new Error(`session_missing:${conv}`);
			return found.sessionId;
		},
		native: <T>(type: string, params: Record<string, unknown> = {}) => command<T>(type, params),
		/** Resolves when `pred` holds; re-checked on every engine frame, Hub broadcast, HTTP call and settled Hub task. */
		waitUntil(name: string, pred: () => boolean, timeoutMs = 120000): Promise<void> {
			if (pred()) return Promise.resolve();
			return new Promise((resolve, reject) => {
				const done = (error?: unknown) => { clearTimeout(timer); waiters.delete(check); if (error === undefined) resolve(); else reject(error); };
				const check = () => { try { if (pred()) done(); } catch (error) { done(error); } };
				const timer = setTimeout(() => done(new Error(`timeout waiting for ${name}: ${rig.dump()}`)), timeoutMs);
				waiters.add(check);
			});
		},
		dump(): string {
			const convs = store.listConversations(false).map(conv => conv.id);
			return JSON.stringify({
				requests: convs.flatMap(conv => store.listAgentRequests(conv).requests.filter(r => r.requesterConv === conv)
					.map(r => ({ id: r.id.slice(0, 8), from: r.requesterAgent, to: r.targetAgent, state: r.state,
						activations: store.agentActivations(r.id).map(a => `${a.direction}:${a.state}:${a.quiesced}`) }))),
				blocked: convs.flatMap(conv => store.eventsAfter(conv, 0, -1).filter(e => e.type === "agent.collaboration.blocked" || e.type === "agent.collaboration.rejected").map(e => e.data)),
				errors: errors.map(String),
			}).replaceAll(h.home, "<fixture>");
		},
		settle,
		async stop() {
			const seen = await rig.observations().catch(() => []);
			console.log(`GAPS_OBSERVATIONS ${label} ${JSON.stringify(seen.map(row => ({ ...row, toolResults: row.toolResults.map(text => text.slice(0, 160)) }))).replaceAll(h.home, "<fixture>")}`);
			await fetch(`${h.fakeModelUrl}/__release-all`, { method: "POST", signal: AbortSignal.timeout(10000) }).catch(() => undefined);
			await rig.disconnect();
			// Stop the engine first: a late native frame must never reach a closed Store and skip the owned cleanup.
			try { if (client !== h.omo) client.stop(); await h.stop(); } finally { server.stop(true); store.close(); }
		},
	};
	return rig;
}

export function definition(actor: string, targets: readonly string[], revision: number): string {
	return `---\nname: Gap ${actor}\ndescription: Engine gap fixture\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(targets)}\n---\nACTOR_MARK=${actor}\nRevision ${revision}`;
}
