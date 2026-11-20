/**
 * 294 item 14: a real patched engine for agent tool race contracts.
 *
 * - A clone of the E1 engine (the installed revision-8 build, hashes verified first) with only the test-only candidate patches applied by
 *   the gateway's own applier (buildEngineClone).
 * - A real gateway Store in a temp folder that can be closed and reopened (a gateway crash and restart).
 * - The production deliverer (createAgentToolDeliverer) with controllable barriers around every ledger and engine step.
 * - A local scripted HTTP model: no paid or subscription model is called. The prompt names the tool call to make
 *   ("CALL <tool> <json>"); a managed continuation answers "FINAL:<result>".
 * Every wait is an exact event (RPC event, barrier arrival, file-system event) with a bounded timeout; no fixed sleep.
 */
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf, verifyHashes, type PatchManifest } from "../../src/engine/install.ts";
import { Store } from "../../src/store.ts";
import { boundEngineCommand, createAgentToolDeliverer, type DeliveryLedger, type EngineBinding, type ProductionDelivery } from "../../src/agent/tool-delivery.ts";
import type { ManagedPolicyAck } from "../../src/agent/tool-permissions.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const PATCHES = join(REPO, "host/omo-check/patches");
export const ENGINE_SOURCE = process.env.AGENT_TOOL_ENGINE_SOURCE ?? join(homedir(), ".zigmini/omo/5.1.51-zgw.8");
export const REAL_HOME = homedir();
const MODEL = { id: "fixture-tools", provider: "openai", api: "openai-responses", input: ["text"],
	contextWindow: 200000, maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
export const STEP_TIMEOUT = 30_000;
export const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;

/**
 * E1 (operator decision 2026-11-20): the dev manifest revision 8 that the installed 5.1.51-zgw.8 build already carries. Its
 * patched hashes are checked on the source before anything is cloned, and its patches are never applied again.
 */
export const BASELINE_MANIFEST = join(REPO, "test/fixtures/agent-isolation-baseline.manifest.json");
/** The test-only candidate patches of the agent isolation plan, applied on top of E1. The shipping manifest belongs to todo 30. */
export const CANDIDATE_MANIFEST = join(REPO, "test/fixtures/agent-isolation-candidate.manifest.json");

/** A fixture manifest through the gateway's own manifest reader (its path and hash validation); null when it lists no patch. */
function fixtureManifest(path: string, temp: string, label: string): PatchManifest | null {
	const raw = JSON.parse(readFileSync(path, "utf8")) as PatchManifest;
	if (raw.patches.length === 0 && raw.files.length === 0) return null;
	const dir = join(temp, `manifest-${label}`);
	mkdirSync(dir);
	writeFileSync(join(dir, "omo-5.1.51-gateway-port.manifest.json"), JSON.stringify(raw));
	return manifestOf("5.1.51", dir);
}

/** The engine a contract ran: E1 source, baseline revision and the candidate manifest digest (for evidence). */
export function engineDescription(source: string = ENGINE_SOURCE): string {
	const candidate = readFileSync(CANDIDATE_MANIFEST);
	const patches = (JSON.parse(candidate.toString("utf8")) as PatchManifest).patches;
	return `${source.replace(REAL_HOME, "~")} (E1 revision ${(JSON.parse(readFileSync(BASELINE_MANIFEST, "utf8")) as PatchManifest).revision} verified; ` +
		`candidate ${patches.join(", ") || "none"}; candidate manifest sha256 ${createHash("sha256").update(candidate).digest("hex")})`;
}

/**
 * The shared candidate engine of the agent tool contracts. Order: the E1 source's baseline patched hashes, then a clone (an APFS
 * clone on Darwin, a plain copy elsewhere) checked again, then the candidate's original hashes (the E1 file hashes), then only the
 * candidate patches, then the candidate's patched hashes. A candidate patch the base already carries is refused, never re-applied.
 * The installed engine is only read.
 */
export function buildEngineClone(temp: string, source: string = ENGINE_SOURCE, patchDir: string = PATCHES): string {
	const baseline = fixtureManifest(BASELINE_MANIFEST, temp, "baseline");
	if (!baseline) throw new Error("baseline_manifest_empty");
	verifyHashes(source, baseline, "patchedSha256");
	const candidate = fixtureManifest(CANDIDATE_MANIFEST, temp, "candidate");
	for (const patch of candidate?.patches ?? []) if (baseline.patches.includes(patch)) throw new Error(`candidate_patch_in_base:${patch}`);
	for (const file of candidate?.files ?? []) {
		const base = baseline.files.find((entry) => entry.path === file.path);
		if (base && base.patchedSha256 !== file.originalSha256) throw new Error(`candidate_base_mismatch:${file.path}`);
	}
	const root = join(temp, "engine");
	const copy = Bun.spawnSync(process.platform === "darwin" ? ["cp", "-cR", source, root] : ["cp", "-R", source, root]);
	if (copy.exitCode !== 0) throw new Error(`engine_clone_failed:${copy.stderr.toString()}`);
	verifyHashes(root, baseline, "patchedSha256");
	if (candidate) {
		verifyHashes(root, candidate, "originalSha256");
		const base = join(root, candidate.patchRoot);
		for (const patch of candidate.patches) {
			for (const [path, text] of applyPatch(readFileSync(join(patchDir, patch), "utf8"), (path) => readFileSync(join(base, path), "utf8"))) {
				if (!candidate.files.some((file) => file.path === `${candidate.patchRoot}/${path}`)) throw new Error(`patch_unlisted:${path}`);
				writeFileSync(join(base, path), text);
			}
		}
		verifyHashes(root, candidate, "patchedSha256");
	}
	return root;
}

export type Json = Record<string, unknown>;
export function object(value: unknown): Json {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("fixture_object_required");
	return value as Json;
}

/** Reject after the step timeout; clears its timer either way. */
export function bounded<T>(promise: Promise<T>, label: string, ms = STEP_TIMEOUT): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout:${label}`)), ms); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Thrown at a barrier told to crash: the delivering gateway process dies at exactly that point. */
export class FixtureCrash extends Error {
	constructor(readonly point: AnyBarrierPoint) { super(`fixture_crash:${point}`); }
}

/**
 * Points of one production delivery, in order. "before" points run before the step, "after" points after it committed.
 * policy_acked: the engine applied (a managed session: installed) the policy, before the ledger records the ACK.
 */
export const BARRIER_POINTS = [
	"policy_acked", "before_reserve", "before_start", "after_start", "before_execute", "after_execute",
	"before_result", "after_result", "before_resume", "after_resume",
] as const;
export type BarrierPoint = (typeof BARRIER_POINTS)[number];
/**
 * before_activate: a managed session's install ACK is recorded, before the Hub's activate reaches the engine (BC2). Kept out of
 * BARRIER_POINTS: an unmanaged session applies in one step and never activates.
 */
export type ManagedBarrierPoint = "before_activate";
type AnyBarrierPoint = BarrierPoint | ManagedBarrierPoint;

export interface ArmedBarrier {
	/** Resolves when the delivery arrives at the point (bounded). */
	readonly reached: Promise<void>;
	release(): void;
	crash(): void;
}
type Resolvers<T> = { promise: Promise<T>; resolve: (value: T) => void };
export class Barriers {
	private readonly armed = new Map<AnyBarrierPoint, { arrived: Resolvers<void>; gate: Resolvers<"release" | "crash"> }>();
	readonly passed: AnyBarrierPoint[] = [];
	arm(point: AnyBarrierPoint): ArmedBarrier {
		if (this.armed.has(point)) throw new Error(`barrier_already_armed:${point}`);
		const entry = { arrived: Promise.withResolvers<void>(), gate: Promise.withResolvers<"release" | "crash">() };
		this.armed.set(point, entry);
		return { reached: bounded(entry.arrived.promise, `barrier:${point}`), release: () => entry.gate.resolve("release"), crash: () => entry.gate.resolve("crash") };
	}
	async pass(point: AnyBarrierPoint): Promise<void> {
		this.passed.push(point);
		const entry = this.armed.get(point);
		if (!entry) return;
		this.armed.delete(point);
		entry.arrived.resolve();
		if ((await entry.gate.promise) === "crash") throw new FixtureCrash(point);
	}
	clear(): void {
		for (const entry of this.armed.values()) entry.gate.resolve("release");
		this.armed.clear();
		this.passed.length = 0;
	}
}

function scripted(body: Json, index: number): Response {
	const input = Array.isArray(body.input) ? body.input.map(object) : [];
	const last = input.at(-1) ?? {};
	const user: Json = [...input].reverse().find((entry: Json) => entry.role === "user") ?? {};
	const text = Array.isArray(user.content) ? user.content.map(object).map((part: Json) => String(part.text ?? "")).join("") : String(user.content ?? "");
	const message = (value: string): Json => ({ type: "message", id: `msg_${index}`, role: "assistant", status: "completed",
		content: [{ type: "output_text", text: value, annotations: [] }] });
	let item: Json;
	if (last.type === "function_call_output") item = message(`WAITING:${String(last.output ?? "")}`);
	else if (text.includes("[agent_tool_permission]")) item = message(`FINAL:${String(JSON.parse(text.slice(text.indexOf("{"))).result).trim()}`);
	else {
		const call = /CALL (\w+) (\{.*\})/s.exec(text);
		item = call ? { type: "function_call", id: `fc_${index}`, call_id: `call_${index}`, name: call[1], arguments: call[2], status: "completed" } : message("IDLE");
	}
	const frames = [
		{ type: "response.output_item.added", output_index: 0, item: item.type === "message" ? { ...item, content: [] } : { ...item, arguments: "" } },
		...(item.type === "function_call"
			? [{ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: item.arguments },
				{ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: item.arguments }]
			: []),
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: `resp_${index}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

/**
 * One engine + Store harness per test file (it owns process cwd, env and fetch until dispose). `sessionContext` is the trusted
 * open_session context the host passes at session creation (launch profile), e.g. the Hub's managed `zgw_tool_binding`.
 */
export async function startAgentToolEngine(prefix: string, options: { readonly sessionContext?: Readonly<Record<string, string>> } = {}) {
	const temp = mkdtempSync(join(tmpdir(), prefix));
	for (const dir of ["home", "agent", "sessions", "work", "store"]) mkdirSync(join(temp, dir));
	const work = join(temp, "work");
	const storeDir = join(temp, "store");
	const events = new EventEmitter();
	const savedEnv = { ...process.env };
	const savedCwd = process.cwd();
	const realFetch = globalThis.fetch;
	let store = new Store(storeDir);
	let current: { manager: any; runtime: any; handler: any } | undefined;
	let sequence = 0;
	let requests = 0;

	const engine = buildEngineClone(temp);
	const native = join(engine, "node_modules/@code-yeongyu/senpi/dist");

	const modelInputs: string[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const body = object(await request.json());
		const input = Array.isArray(body.input) ? body.input.map(object) : [];
		modelInputs.push(JSON.stringify(input.slice(-2).map((item) => ({ role: item.role, type: item.type, content: JSON.stringify(item.content ?? item.output ?? "").slice(0, 160) }))));
		return scripted(body, ++requests);
	} });
	writeFileSync(join(temp, "agent/settings.json"), JSON.stringify({ snapshot: false, defaultProvider: "openai", defaultModel: MODEL.id,
		disabledBuiltinExtensions: ["mcp"], compaction: { speculativeEnabled: false, idleCompactionEnabled: false }, retry: { enabled: false } }));
	process.chdir(work);
	Object.assign(process.env, { HOME: join(temp, "home"), OMO_CODING_AGENT_DIR: join(temp, "agent"),
		SENPI_CODING_AGENT_DIR: join(temp, "agent"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1" });
	globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (url.hostname !== "127.0.0.1" || Number(url.port) !== server.port) throw new Error("fixture_external_network_forbidden");
		return realFetch(input, init);
	}, { preconnect: realFetch.preconnect });

	/** Await the first matching RPC event. */
	function waitFor(predicate: (event: Json) => boolean, label: string) {
		const result = Promise.withResolvers<Json>();
		const timer = setTimeout(() => { events.off("rpc", onEvent); result.reject(new Error(`timeout:${label}`)); }, STEP_TIMEOUT);
		const onEvent = (event: Json) => {
			if (!predicate(event)) return;
			clearTimeout(timer);
			events.off("rpc", onEvent);
			result.resolve(event);
		};
		events.on("rpc", onEvent);
		return { promise: result.promise, cancel: () => { clearTimeout(timer); events.off("rpc", onEvent); } };
	}

	async function open(sessionPath?: string, sessionContext: Readonly<Record<string, string>> | null = options.sessionContext ?? null) {
		const { ModelRuntime } = await import(`${native}/core/model-runtime.js`);
		const { AuthStorage } = await import(`${native}/core/auth-storage.js`);
		const { SessionManager } = await import(`${native}/core/session-manager.js`);
		const { createAgentSessionRuntime } = await import(`${native}/core/agent-session-runtime.js`);
		const { createCliRuntimeFactory } = await import(`${native}/main.js`);
		const { parseArgs } = await import(`${native}/cli/args.js`);
		const { createRpcConnectionHandler } = await import(`${native}/modes/rpc/connection-handler.js`);
		const ai = join(engine, "node_modules/@earendil-works/pi-ai/dist");
		const catalog = await import(`${ai}/providers/all.js`);
		const adapter = await import(`${ai}/api/openai-responses.js`);
		const agentDir = join(temp, "agent");
		writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: {},
			disabledProviders: catalog.builtinProviders().map((provider: { id: string }) => provider.id).filter((id: string) => id !== "openai") }));
		const modelRuntime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({ openai: { type: "api_key", key: "fixture-local-only" } }),
			modelsPath: join(agentDir, "models.json"), agentDir, allowModelNetwork: false, refreshOnCreate: false, signal: AbortSignal.timeout(120_000) });
		const stream = (model: object, context: object, options: object) =>
			adapter.streamSimple(model, context, { ...options, apiKey: "fixture-local-only", maxRetries: 0, transport: "sse" });
		await modelRuntime.registerNativeProvider({ id: "openai", name: "Local scripted HTTP fixture",
			getModels: () => [{ ...MODEL, baseUrl: `http://127.0.0.1:${server.port}/v1` }],
			auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
		// full-access is the native preset that allows everything; the agent authority must still decide.
		const parsed = parseArgs(["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files",
			"--no-prompt-templates", "--no-themes", "--permission-preset=full-access", "--tools", "read,bash,edit,write"]);
		if (parsed.diagnostics.length) throw new Error("native_cli_arguments");
		const factory = createCliRuntimeFactory({ parsed, cwd: work, agentDir, appMode: "rpc" }, { modelRuntime });
		const manager = sessionPath ? SessionManager.open(sessionPath) : SessionManager.create(work, join(temp, "sessions"));
		const runtime = await createAgentSessionRuntime(factory, { cwd: work, agentDir, sessionManager: manager,
			launchProfile: { cwd: work, promptSurface: "app", autoTitle: false, retryFallback: { modelFallback: false, fallbackChains: {} },
				...(sessionContext ? { sessionKind: "interactive", sessionContext } : {}) } });
		const handler = createRpcConnectionHandler(runtime, { writeRaw(chunk: string) {
			for (const line of chunk.split("\n").filter(Boolean)) events.emit("rpc", object(JSON.parse(line)));
		}, waitForBackpressure: async () => {} });
		await handler.ready;
		return { manager, runtime, handler };
	}

	async function rpc(type: string, params: Json = {}): Promise<Json> {
		if (!current) throw new Error("native_runtime_missing");
		const id = `agent-tool-${++sequence}`;
		const response = waitFor((event) => event.type === "response" && event.id === id, type);
		try {
			await current.handler.handleInputLine(JSON.stringify({ id, type, ...params }));
			return await response.promise;
		} finally { response.cancel(); }
	}
	async function ok(type: string, params: Json = {}): Promise<Json> {
		const event = await rpc(type, params);
		if (event.success !== true) throw new Error(`native_rpc:${type}:${String(event.error)}`);
		return event.data === undefined ? {} : object(event.data);
	}
	async function turn(message: string, clientInputId: string): Promise<void> {
		const end = waitFor((event) => event.type === "agent_end", `prompt:${clientInputId}:agent_end`);
		try {
			await ok("prompt", { message, clientInputId });
			await end.promise;
			await Promise.all(current?.handler.pendingPrompts() ?? []);
		} finally { end.cancel(); }
	}
	/**
	 * Engine crash and restart: the session is reopened from its durable transcript; the in-memory policy is gone. The reopen
	 * passes the start's session context unless `sessionContext` says otherwise (null: a host that sends none). `fresh` opens a new
	 * session file instead of the current transcript.
	 */
	async function restartEngine(restart: { readonly sessionContext?: Readonly<Record<string, string>> | null; readonly fresh?: boolean } = {}): Promise<void> {
		const path = current?.manager.getSessionFile();
		if (typeof path !== "string") throw new Error("native_transcript_missing");
		await current?.handler.dispose();
		current = await open(restart.fresh === true ? undefined : path, restart.sessionContext === undefined ? options.sessionContext ?? null : restart.sessionContext);
		await ok("set_model", { provider: "openai", modelId: MODEL.id });
	}
	/** Gateway crash and restart: the Store connection is closed and the same database is opened again. */
	function restartGateway(): void {
		store.close();
		store = new Store(storeDir);
	}

	const entries = (customType: string) => (current?.manager.getEntries() ?? []).filter((entry: Json) => entry.type === "custom" && entry.customType === customType);
	const countFor = (customType: string, operationId: string) => entries(customType).filter((entry: Json) => object(entry.data).operationId === operationId).length;
	const messages = () => current?.manager.buildSessionContext().messages ?? [];
	const toolResults = () => messages().filter((entry: Json) => entry.role === "toolResult");
	const finals = () => messages().filter((entry: Json) => entry.role === "assistant")
		.map((entry: Json) => (Array.isArray(entry.content) ? entry.content : []).map(object).map((part) => String(part.text ?? "")).join(""))
		.filter((text: string) => text.startsWith("FINAL:"));

	/** Engine RPC calls the production deliverer made, by command type. */
	const engineCalls: Record<string, number> = {};
	const barriers = new Barriers();
	/** The engine command function the production deliverer receives (Hub.agentToolEngine), with barriers. */
	const command = async (type: string, params: Record<string, unknown>): Promise<unknown> => {
		engineCalls[type] = (engineCalls[type] ?? 0) + 1;
		if (type === "extension_request") return {}; // --no-extensions: agent-control is not loaded, so no schema exposure push
		if (type === "zgw.agent_tool_policy") {
			const applied = await ok(type, params);
			await barriers.pass("policy_acked");
			return applied;
		}
		if (type === "zgw.agent_tool_activate") {
			await barriers.pass("before_activate");
			return ok(type, params);
		}
		if (type === "zgw.agent_tool_execute") {
			await barriers.pass("before_execute");
			const executed = await ok(type, params);
			await barriers.pass("after_execute");
			return executed;
		}
		if (type === "zgw.agent_tool_resume") {
			await barriers.pass("before_resume");
			const end = waitFor((event) => event.type === "agent_end", "resume:agent_end");
			let out: unknown;
			try {
				const data = await ok(type, params);
				if (data.duplicate === true) out = { accepted: false, duplicate: true };
				else {
					await end.promise;
					await Promise.all(current?.handler.pendingPrompts() ?? []);
					out = { accepted: true, duplicate: false };
				}
			} finally { end.cancel(); }
			await barriers.pass("after_resume");
			return out;
		}
		return ok(type, params);
	};
	/** The production DeliveryLedger (the current Store's toolPermissions) with barriers around reserve/start/result (the deliverer awaits these). */
	const ledger = (): DeliveryLedger => {
		const tools = () => store.toolPermissions;
		return {
			deliveryTarget: (id: string) => tools().deliveryTarget(id),
			readyInvocations: (convId: string) => tools().readyInvocations(convId),
			invocation: (id: string) => tools().invocation(id),
			policyGrants: (agentId: string) => tools().policyGrants(agentId),
			ackPolicy: (sessionId: string, agentId: string, revision: number) => tools().ackPolicy(sessionId, agentId, revision),
			installPolicy: (sessionId: string, agentId: string, ack: ManagedPolicyAck) => tools().installPolicy(sessionId, agentId, ack),
			activatePolicy: (sessionId: string, agentId: string, ack: ManagedPolicyAck) => tools().activatePolicy(sessionId, agentId, ack),
			reserve: async (id: string, generation: number) => { await barriers.pass("before_reserve"); return tools().reserve(id, generation); },
			start: async (id: string, generation: number, ack: { durableSessionId: string }) => {
				await barriers.pass("before_start");
				const started = tools().start(id, generation, ack);
				await barriers.pass("after_start");
				return started;
			},
			result: async (id: string, generation: number, outcome: Parameters<DeliveryLedger["result"]>[2]) => {
				await barriers.pass("before_result");
				const stored = tools().result(id, generation, outcome);
				await barriers.pass("after_result");
				return stored;
			},
			continued: (continuationId: string) => tools().continued(continuationId),
			staleStarted: (convId: string) => tools().staleStarted(convId),
		} as unknown as DeliveryLedger;
	};
	let generation = 0;
	/**
	 * A gateway process's deliverer: a fresh executor generation each time (a restarted gateway is a new generation). With a
	 * `binding` the engine command is the Hub's bound one (Hub.agentToolEngine of a managed session).
	 */
	function deliverer(engineLive: () => boolean = () => true, binding?: EngineBinding) {
		const own = ++generation;
		const engineCommand = binding ? boundEngineCommand(command, binding) : command;
		// Production wiring (src/main.ts): an unprovable outcome becomes the owner's needs_review card.
		const made = createAgentToolDeliverer({ ledger: ledger(), engine: () => (engineLive() ? engineCommand : null), generation: own,
			review: (invocationId, reason) => { store.reviewAgentToolOutcome(invocationId, reason); } });
		return { generation: own, deliver: (invocationId: string): Promise<ProductionDelivery> => made.deliver(invocationId), deliverReady: made.deliverReady };
	}

	current = await open();
	await ok("set_model", { provider: "openai", modelId: MODEL.id });

	async function dispose(evidence: { file: string; body: Json } | null): Promise<void> {
		try { await current?.handler.dispose(); }
		finally {
			barriers.clear();
			server.stop(true);
			events.removeAllListeners();
			globalThis.fetch = realFetch;
			process.chdir(savedCwd);
			for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
			Object.assign(process.env, savedEnv);
			store.close();
			const dir = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
			if (dir && evidence) {
				mkdirSync(dir, { recursive: true });
				writeFileSync(join(dir, evidence.file), JSON.stringify({ ...evidence.body,
					engine: engineDescription(),
					model: "local scripted HTTP fixture (no paid or subscription model)" }, null, 2).replaceAll(REAL_HOME, "~") + "\n");
			}
			const trash = join(REAL_HOME, ".Trash", basename(temp) + "-" + crypto.randomUUID());
			renameSync(temp, trash);
			console.log("AGENT_TOOL_FIXTURE_CLEANUP", JSON.stringify({ source: basename(temp), destination: trash.replace(REAL_HOME, "~"), action: "move_to_trash" }));
		}
	}

	return {
		temp, work, engine, engineCalls, barriers, modelInputs,
		get store() { return store; },
		get manager() { return current!.manager; },
		get session() { return current!.runtime.session; },
		sessionId: () => String(current!.manager.getSessionId()),
		waitFor, rpc, ok, turn, restartEngine, restartGateway, entries, countFor, toolResults, finals, deliverer, dispose, command,
	};
}
export type AgentToolEngine = Awaited<ReturnType<typeof startAgentToolEngine>>;
