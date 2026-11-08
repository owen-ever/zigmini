import { expect } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { record, registerAgentCollaboration, type CollaborationTool } from "../../host/omo-bridge/agent-collaboration.ts";
import agentControl from "../../host/omo-bridge/agent-control.ts";
import taskControl from "../../host/omo-bridge/task-control.ts";
import { mergeAgentDefinition, parseAgentDefinition } from "../../src/agent/definition.ts";
import { NativeFileAcceptance, fileSteps, nativeSignal, type FileRound } from "./agent-collaboration-file-acceptance.ts";

type NativeSession = {
	bindExtensions(options: { mode: "rpc" }): Promise<void>;
	prompt(text: string, options: { source: "rpc" }): Promise<void>;
	dispose(): void;
	whenToolChildClosed(): Promise<void>;
};
type NativeApi = Parameters<typeof agentControl>[0] & Parameters<typeof taskControl>[0];

/** Only inference and T5/T6 provisioning/transport are scripted. Production file definitions produce every result byte. */
export async function nativeExtension(dist: string, root: string) {
	const core = join(dist, "core");
	const { createAgentSession } = await import(join(core, "sdk.js"));
	const { DefaultResourceLoader } = await import(join(core, "resource-loader.js"));
	const { SessionManager } = await import(join(core, "session-manager.js"));
	const { SettingsManager } = await import(join(core, "settings-manager.js"));
	const { ModelRuntime } = await import(join(core, "model-runtime.js"));
	const { AuthStorage } = await import(join(core, "auth-storage.js"));
	const { createAssistantMessageEventStream } = await import(Bun.resolveSync("@earendil-works/pi-ai", core));
	const sdk = await import(join(dist, "index.js"));
	const home = process.env.ZIGMINI_HOME;
	if (!home) throw new Error("native_home_missing");
	const definition = mergeAgentDefinition(parseAgentDefinition("---\nname: Native fixture\ndescription: Native collaboration fixture\nrules: {gateway: false, install: false}\n---\nFixture role"));
	const tokenPath = join(home, "secrets", "omo-ws-token"), agentDir = join(root, "agent");
	mkdirSync(join(home, "secrets"), { recursive: true }); mkdirSync(agentDir, { recursive: true });
	writeFileSync(tokenPath, "extension-native-fixture");
	const settings = SettingsManager.inMemory({ snapshot: false, permissionPreset: "full-access", disabledBuiltinExtensions: ["mcp"],
		compaction: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false } });
	const model = { id: "extension-offline", name: "Extension offline", provider: "extension-offline", api: "openai-completions",
		baseUrl: "http://127.0.0.1:1", reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 2048,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
	const runtime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), settingsManager: settings,
		modelsPath: null, agentDir, allowModelNetwork: false, refreshOnCreate: false });
	let starts = 0, phase = 0, checked = 0, toolPrefix = "", networkAttempts = 0;
	let role: "main" | "agent" = "main", round: FileRound = "peer", requestId = "";
	let steps = fileSteps({ role, round, requestId });
	const frames: unknown[] = [], httpFrames: unknown[] = [], providerFrames: string[] = [];
	const sessions: NativeSession[] = [];
	let fatal = Promise.withResolvers<never>();
	void fatal.promise.catch(() => {});
	const stream = (_model: unknown, context: unknown) => {
		try {
		providerFrames.push(JSON.stringify(context)); starts++;
		const index = phase++, events = createAssistantMessageEventStream();
		if (index > 0) {
			if (!record(context) || !Array.isArray(context.messages)) throw new Error("native_provider_context_missing");
			const previous = steps[index - 1];
			const result: unknown = context.messages.find((message: unknown) => record(message) &&
				message.role === "toolResult" && message.toolCallId === `${toolPrefix}-${index - 1}`);
			if (!previous || !record(result)) throw new Error("native_result_frame_missing");
			expect(result.isError === true, JSON.stringify(result)).toBe(previous.error);
			if (previous.code) expect(JSON.stringify(result.content)).toContain(previous.code);
			frames.push({ kind: "native_tool_result", role, round, name: previous.name, id: `${toolPrefix}-${index - 1}`,
				isError: result.isError === true, content: result.content, details: result.details });
			checked++;
		}
		const step = steps[index];
		const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id,
			content: step ? [{ type: "toolCall", id: `${toolPrefix}-${index}`, name: step.name, arguments: step.arguments }] : [{ type: "text", text: "DONE" }],
			stopReason: step ? "toolUse" : "stop", timestamp: Date.now(),
			usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		events.push({ type: "done", reason: message.stopReason, message }); events.end(message); return events;
		} catch (error) { fatal.reject(error); throw error; }
	};
	await runtime.registerNativeProvider({ id: model.provider, name: model.name, getModels: () => [model],
		auth: { apiKey: { resolve: async () => ({ auth: {}, source: "isolated scripted provider" }) } }, stream, streamSimple: stream });
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
		const path = new URL(request.url).pathname; httpFrames.push({ method: request.method, path });
		if (path === "/api/profile") return Response.json({ agentName: "Native fixture" });
		if (request.headers.get("authorization") !== "Bearer extension-native-fixture") return new Response(null, { status: 401 });
		if (path === "/internal/agent/aaaaaaaa") return Response.json(definition);
		return new Response(null, { status: 404 });
	} });
	process.env.ZGW_WORK_URL = server.url.origin; process.env.ZGW_OMO_TOKEN_FILE = tokenPath;
	const originalFetch = globalThis.fetch;
	globalThis.fetch = Object.assign((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (url.origin === server.url.origin) return originalFetch(input, init);
		networkAttempts++; return Promise.reject(new Error("fixture_network_forbidden"));
	}, { preconnect: originalFetch.preconnect });
	let acceptance: NativeFileAcceptance | undefined;
	try {
		for (const actor of ["main", "agent"] as const) {
			role = actor;
			const cwd = actor === "agent" ? join(home, "agents/aaaaaaaa/knowledge") : join(root, actor);
			mkdirSync(cwd, { recursive: true });
			if (actor === "agent") {
				for (const path of ["source", "notes/daily"]) mkdirSync(join(cwd, path), { recursive: true });
				writeFileSync(join(cwd, "MEMORY.md"), "NATIVE_MEMORY"); writeFileSync(join(cwd, "source/input.txt"), "OWNER_SOURCE");
			}
			const secret = "c".repeat(64);
			let observed: { id: string; path: string } | undefined, inputId = "", appliedSha = "";
			let settled = Promise.withResolvers<void>();
			const factory = (api: NativeApi) => {
				const tools = new Map<string, CollaborationTool>(), register = api.registerTool.bind(api);
				api.registerTool = tool => {
					tools.set(tool.name, tool);
					register({ ...tool, execute: (id, args, signal, update, ctx) => {
						if (!acceptance) throw new Error("native_observer_missing");
						return acceptance.execute(tool, { id, args, signal, update, ctx });
					} });
				};
				const control = registerAgentCollaboration(api, async call => {
					expect(call.proof.identity.inputId).toBe(inputId);
					expect(call.proof.identity.toolCallId.startsWith(toolPrefix)).toBe(true);
					expect(call.proof.identity.role).toBe(actor);
					expect(call.proof.identity.agentId).toBe(actor === "main" ? null : "aaaaaaaa");
					const logical: unknown = JSON.parse(call.proof.identity.logicalCallId);
					expect(Array.isArray(logical) && logical.length === 3).toBe(true);
					frames.push({ kind: "registered_execute", role: actor, round, toolCallId: call.proof.identity.toolCallId,
						inputId, logicalCallId: call.proof.identity.logicalCallId, body: new TextDecoder().decode(call.body), bodySha256: call.proof.bodySha256 });
					if (call.operation === "result") await acceptance?.result(call);
					return { requestId, state: call.operation === "result" ? "result_preparing" : "queued", revision: 1 };
				});
				if (!control) throw new Error("native_registration_missing");
				acceptance = new NativeFileAcceptance({ sdk, control, tools, home, cwd, frames });
				const observedSdk = { ...sdk, ...acceptance.sdk };
				switch (actor) {
					case "main": taskControl(api, async () => observedSdk); break;
					case "agent": agentControl(api, async () => observedSdk); break;
				}
				expect(registerAgentCollaboration(api)).toBe(control);
				api.on("session_start", (_event, ctx) => {
					const manager: unknown = ctx.sessionManager;
					if (!record(manager) || typeof manager.getSessionFile !== "function" || typeof manager.getSessionId !== "function") throw new Error("native_manager_missing");
					const id: unknown = manager.getSessionId(), path: unknown = manager.getSessionFile();
					if (typeof id !== "string" || typeof path !== "string") throw new Error("native_session_missing");
					observed = { id, path };
					const applied = control.runtimeInfo(); appliedSha = applied.definitionSha;
					expect(appliedSha).toMatch(/^[a-f0-9]{64}$/); expect(applied.fingerprint).toMatch(/^[a-f0-9]{64}$/);
					if (actor === "agent") expect(appliedSha).toBe(definition.sha);
					for (const name of ["read", "write", "edit"] as const) {
						const actual = tools.get(name), expected = sdk[{ read: "createReadToolDefinition", write: "createWriteToolDefinition", edit: "createEditToolDefinition" }[name]](cwd);
						expect(actual?.parameters).toEqual(expected.parameters);
						expect(actual && "prepareArguments" in actual ? actual.prepareArguments : undefined).toBe(expected.prepareArguments);
						for (const key of ["renderCall", "renderResult", "renderShell"]) expect(actual && Reflect.get(actual, key)).toBe(expected[key]);
					}
					frames.push({ kind: "actual_applied_snapshot", role: actor, ...applied, nativeDefinitionsInstalled: true });
				});
				api.on("input", event => {
					if (!observed || !event.inputId) throw new Error("native_input_missing");
					const sessionPath = observed.path;
					inputId = event.inputId;
					if (round === "user") return;
					const base = { convId: `conv-${actor}`, agentId: actor === "main" ? null : "aaaaaaaa", lifecycleEpoch: 1, inputId,
						activationId: randomUUID(), sessionPath: observed.path, durableSessionId: observed.id, gatewayGeneration: "generation" };
					const ticket = { identity: { ...base, role: actor, convEpoch: 1, sessionIncarnation: "incarnation", toolCallId: "binding", logicalCallId: "binding" },
						binding: { ...base, definitionSha: appliedSha, ownerInputRevision: 7, ...(round === "readonly" ? { readContinuationId: "read-only" } : {}) },
						requestId, rootId: requestId, secret, ...(round === "readonly" ? { read: { operation: "read", requestId, artifactId: "allowed-artifact" } } : {}) };
					expect(() => control.bind({ ...ticket, binding: { ...ticket.binding, definitionSha: "0".repeat(64) } })).toThrow("version_conflict");
					expect(() => control.bind({ ...ticket, identity: { ...ticket.identity, sessionPath: `${sessionPath}-foreign` } })).toThrow("native_context_mismatch");
					control.bind(ticket); expect(control.input(event)).toBe(true);
				});
				api.on("agent_settled", () => { frames.push({ kind: "agent_settled", role: actor, round }); settled.resolve(); });
			};
			const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, sessionKind: "interactive",
				sessionContext: { zgw_role: actor, zgw_agent: "aaaaaaaa", zgw_conv: `conv-${actor}` },
				noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true, extensionFactories: [factory] });
			await loader.reload();
			const created: { session: NativeSession; extensionsResult: { errors: unknown[] } } = await createAgentSession({
				cwd, agentDir, modelRuntime: runtime, model, settingsManager: settings, resourceLoader: loader,
				sessionManager: SessionManager.create(cwd, join(cwd, "sessions")), tools: ["zgw_agent_request", "zgw_agent_result", "zgw_work_start", "zgw_agent_history_search", "read", "write", "edit"],
				autoTitleSessions: false, thinkingLevel: "off" });
			sessions.push(created.session); expect(created.extensionsResult.errors).toEqual([]);
			await created.session.bindExtensions({ mode: "rpc" });
			const rounds: readonly FileRound[] = actor === "main" ? ["peer", "readonly", "user"] : ["peer", "cancel", "user", "readonly", "partial"];
			for (const scenario of rounds) {
				round = scenario; phase = 0; checked = 0; requestId = randomUUID(); toolPrefix = randomUUID(); settled = Promise.withResolvers<void>();
				fatal = Promise.withResolvers<never>(); void fatal.promise.catch(() => {});
				steps = fileSteps({ role: actor, round, requestId });
				if (!acceptance) throw new Error("native_acceptance_missing");
				acceptance.round = round; acceptance.requestId = requestId;
				await nativeSignal(Promise.race([created.session.prompt(`Exercise native ${round}.`, { source: "rpc" }), fatal.promise]), `${actor}-${round}-prompt`);
				await nativeSignal(Promise.race([settled.promise, fatal.promise]), `${actor}-${round}-settled`);
				expect(checked).toBe(steps.length);
				if (actor === "agent" && round === "user") {
					expect(readFileSync(join(cwd, "MEMORY.md"), "utf8")).toBe("USER_MEMORY");
					expect(readFileSync(join(cwd, "notes/user.md"), "utf8")).toBe("USER_NOTE");
					expect(readFileSync(join(cwd, "source/input.txt"), "utf8")).toBe("OWNER_SOURCE");
				}
			}
			acceptance?.close(); acceptance = undefined;
			expect(providerFrames.join("").includes(secret)).toBe(false);
		}
		expect(networkAttempts).toBe(0);
		expect(httpFrames.some(frame => record(frame) && (frame.path === "/internal/work" || frame.path === "/internal/agent-history"))).toBe(false);
		return { frames, httpFrames, providerStarts: starts, networkAttempts, productionProvisioning: "T5/T6 pending",
			domainAuthorization: "fixture transport only; no terminal commit claim",
			sdkSha256: createHash("sha256").update(readFileSync(join(core, "sdk.js"))).digest("hex"),
			runnerSha256: createHash("sha256").update(readFileSync(join(core, "extensions/runner.js"))).digest("hex") };
	} finally {
		acceptance?.close(); globalThis.fetch = originalFetch;
		for (const session of sessions) { session.dispose(); await session.whenToolChildClosed(); }
		server.stop(true);
		console.log(`EXTENSION_NATIVE_CLEANUP sessions=${sessions.length} disposed=true roots=outer-command-owned`);
	}
}
