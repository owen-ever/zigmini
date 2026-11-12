import { expect } from "bun:test";
import { createHash, createSecretKey, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildManagedCallProof, type ManagedCallContext, type ManagedNativeContext } from "../../host/omo-bridge/managed-call.ts";
import { verifyManagedCall, type ManagedCallIdentity, type ManagedCallProof } from "../../src/agent/managed-call.ts";

type NativeSession = {
	bindExtensions(options: { mode: "rpc" }): Promise<void>;
	prompt(text: string, options: { source: "rpc" }): Promise<void>;
	dispose(): void;
	whenToolChildClosed(): Promise<void>;
};
type NativeApi = {
	on(event: "session_start", handler: (event: unknown, ctx: ManagedNativeContext) => void): void;
	on(event: "input", handler: (event: { inputId: string }, ctx: ManagedNativeContext) => void): void;
	registerTool(tool: {
		name: string; label: string; description: string; parameters: unknown;
		execute(id: string, params: unknown, signal: AbortSignal | undefined, update: unknown, ctx: ManagedNativeContext): Promise<unknown>;
	}): void;
};

/** Only the provider is scripted. Session, runner, input event and execute context are installed native code. */
export async function nativeManagedCall(dist: string, root: string) {
	const core = join(dist, "core");
	const { createAgentSession } = await import(join(core, "sdk.js"));
	const { DefaultResourceLoader } = await import(join(core, "resource-loader.js"));
	const { SessionManager } = await import(join(core, "session-manager.js"));
	const { SettingsManager } = await import(join(core, "settings-manager.js"));
	const { ModelRuntime } = await import(join(core, "model-runtime.js"));
	const { AuthStorage } = await import(join(core, "auth-storage.js"));
	const { createAssistantMessageEventStream } = await import(Bun.resolveSync("@earendil-works/pi-ai", core));
	const agentDir = join(root, "agent");
	mkdirSync(agentDir, { recursive: true });
	const secret = createSecretKey(randomBytes(32));
	const invocationId = randomUUID();
	const model = { id: "managed-offline", name: "Managed offline", provider: "managed-offline",
		api: "openai-completions", baseUrl: "http://127.0.0.1:1", reasoning: false, input: ["text"],
		contextWindow: 200000, maxTokens: 2048, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
	const settings = SettingsManager.inMemory({
		snapshot: false, permissionPreset: "full-access", disabledBuiltinExtensions: ["mcp"],
		compaction: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
	});
	const runtime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), settingsManager: settings,
		modelsPath: null, agentDir, allowModelNetwork: false, refreshOnCreate: false });
	let providerStarts = 0;
	const providerContexts: string[] = [];
	const stream = (_model: unknown, context: unknown) => {
		const events = createAssistantMessageEventStream();
		providerContexts.push(JSON.stringify(context));
		const first = providerStarts++ === 0;
		const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id,
			content: first ? [{ type: "toolCall", id: invocationId, name: "managed_call_fixture",
				arguments: { claimedRole: "main", claimedAgentId: "foreign" } }] : [{ type: "text", text: "DONE" }],
			stopReason: first ? "toolUse" : "stop", timestamp: Date.now(),
			usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		events.push({ type: "done", reason: message.stopReason, message });
		events.end(message);
		return events;
	};
	await runtime.registerNativeProvider({ id: model.provider, name: "Managed offline", getModels: () => [model],
		auth: { apiKey: { resolve: async () => ({ auth: {}, source: "isolated scripted provider" }) } }, stream, streamSimple: stream });
	const sessions: NativeSession[] = [];
	const seen = new Set<string>();
	const observations: { inputId?: string; executeId?: string; binding?: ManagedCallContext; proof?: ManagedCallProof;
		current?: ManagedCallIdentity; foreign?: ManagedNativeContext; metadata?: unknown } = {};
	const request = { method: "POST", route: "/internal/managed-fixture", operation: "fixture.read",
		body: new TextEncoder().encode('{"claimedRole":"main","claimedAgentId":"foreign"}'), nonce: "c".repeat(64) };
	const completed = Promise.withResolvers<void>();
	// Attach rejection observation before the native tool can fail.
	void completed.promise.catch(() => {});
	const foreignReady = Promise.withResolvers<void>();
	const open = async (foreign: boolean): Promise<NativeSession> => {
		const cwd = join(root, foreign ? "foreign" : "source");
		mkdirSync(cwd, { recursive: true });
		let bound: ManagedNativeContext["sessionManager"] | undefined;
		const factory = (pi: NativeApi) => {
			pi.on("session_start", (_event, ctx) => {
				bound = ctx.sessionManager;
				if (foreign) { observations.foreign = ctx; foreignReady.resolve(); }
			});
			pi.on("input", event => { if (!foreign) observations.inputId = event.inputId; });
			pi.registerTool({ name: "managed_call_fixture", label: "Managed fixture", description: "Exercise a managed call.",
				parameters: { type: "object", properties: { claimedRole: { type: "string" }, claimedAgentId: { type: "string" } },
					required: ["claimedRole", "claimedAgentId"], additionalProperties: false },
				async execute(id, params, _signal, _update, ctx) {
					try {
						if (!bound || !observations.inputId) throw new Error("native_context_not_bound");
						const sessionPath = ctx.sessionManager.getSessionFile();
						if (!sessionPath) throw new Error("native_session_path_missing");
						observations.executeId = id;
						const identity: ManagedCallIdentity = { role: "agent", agentId: "fixture-agent", convId: "fixture-conv",
							convEpoch: 2, lifecycleEpoch: 3, sessionPath, durableSessionId: ctx.sessionManager.getSessionId(),
							sessionIncarnation: randomUUID(), gatewayGeneration: "fixture-generation",
							inputId: observations.inputId, toolCallId: id, logicalCallId: randomUUID(), activationId: null };
						observations.current = identity;
						const binding: ManagedCallContext = { native: ctx, nativeInstance: bound, identity, secret,
							currentIdentity: () => observations.current ?? null };
						const proof = buildManagedCallProof(binding, request);
						const verified = verifyManagedCall({ ...request, proof }, () => ({
							identity, secret, claimNonce(nonce) { if (seen.has(nonce)) return false; seen.add(nonce); return true; },
						}));
						expect(params).toEqual({ claimedRole: "main", claimedAgentId: "foreign" });
						expect(verified).toMatchObject({ role: "agent", agentId: "fixture-agent", inputId: observations.inputId, toolCallId: id });
						observations.binding = binding;
						observations.proof = proof;
						completed.resolve();
						return { content: [{ type: "text", text: "verified" }], details: { verified: true } };
					} catch (error) { completed.reject(error); throw error; }
				},
			});
		};
		const metadata = { zgw_role: "agent", zgw_agent: "fixture-agent", zgw_conv: "fixture-conv" };
		observations.metadata = metadata;
		const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings,
			sessionKind: "interactive", sessionContext: metadata, noExtensions: true, noSkills: true,
			noContextFiles: true, noPromptTemplates: true, noThemes: true, extensionFactories: [factory] });
		await loader.reload();
		const created: { session: NativeSession; extensionsResult: { errors: unknown[] } } = await createAgentSession({
			cwd, agentDir, modelRuntime: runtime, model, settingsManager: settings, resourceLoader: loader,
			sessionManager: SessionManager.create(cwd, join(cwd, "sessions")), tools: ["managed_call_fixture"],
			autoTitleSessions: false, thinkingLevel: "off",
		});
		sessions.push(created.session);
		expect(created.extensionsResult.errors).toEqual([]);
		await created.session.bindExtensions({ mode: "rpc" });
		return created.session;
	};
	let networkAttempts = 0;
	const originalFetch = globalThis.fetch;
	globalThis.fetch = Object.assign(() => {
		networkAttempts++;
		return Promise.reject(new Error("native_fixture_network_forbidden"));
	}, { preconnect: originalFetch.preconnect });
	try {
		const source = await open(false);
		await source.prompt("Exercise the fixture tool once.", { source: "rpc" });
		await completed.promise;
		const binding = observations.binding;
		if (!binding) throw new Error("native_execute_missing");
		await open(true);
		await foreignReady.promise;
		const foreignContext = observations.foreign;
		if (!foreignContext) throw new Error("foreign_native_context_missing");
		expect(() => buildManagedCallProof({ ...binding, native: foreignContext }, request)).toThrow("native_context_mismatch");
		expect(observations.executeId).toBe(invocationId);
		expect(observations.inputId).toBe(binding.identity.inputId);
		expect(providerStarts).toBe(2);
		const exposed = JSON.stringify([providerContexts, observations.metadata]);
		expect(exposed.includes(secret.export().toString("hex"))).toBe(false);
		expect(exposed.includes(observations.proof?.mac ?? "missing-proof")).toBe(false);
		source.dispose();
		await source.whenToolChildClosed();
		let retiredError = "";
		let retiredErrorName = "";
		try { buildManagedCallProof(binding, request); }
		catch (error) {
			if (!(error instanceof Error)) throw error;
			retiredError = error.message;
			retiredErrorName = error.name;
		}
		expect(retiredErrorName).toBe("StaleExtensionContextError");
		expect(networkAttempts).toBe(0);
		return { sdk: "5.1.51-zgw.4", sdkSha256: createHash("sha256").update(readFileSync(join(core, "sdk.js"))).digest("hex"),
			runnerSha256: createHash("sha256").update(readFileSync(join(core, "extensions/runner.js"))).digest("hex"),
			durableSessionId: binding.identity.durableSessionId, inputId: observations.inputId, toolCallId: observations.executeId,
			sessionIncarnation: binding.identity.sessionIncarnation, logicalCallId: binding.identity.logicalCallId,
			identitySources: { session: "native sessionManager", input: "native input event",
				tool: "scripted provider -> native registered execute", incarnation: "trusted fixture bind",
				logical: "trusted fixture operation", epochs: "trusted fixture host" },
			providerStarts, networkAttempts, foreignRejected: true, retiredErrorName, retiredError,
			productionProvisioning: "not connected", modelSecretExposure: false };
	} finally {
		globalThis.fetch = originalFetch;
		for (const session of sessions) { session.dispose(); await session.whenToolChildClosed(); }
		console.log(`MANAGED_NATIVE_CLEANUP sessions=${sessions.length} disposed=true roots=outer-command-owned`);
	}
}
