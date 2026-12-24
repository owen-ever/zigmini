/**
 * Agent isolation todo 9 on the registered path: the provider-native variants a governed agent session's request can carry (server web
 * search, native image generation, Anthropic bash, native tool search) and the native image a reply carries. The engine is the shared
 * candidate clone launched with the production bridge extensions; grants come from the real Store (the owner's grants and revokes) and
 * reach the engine through the Hub's push (pushSessionPolicy over the bound engine command). Two local provider endpoints of
 * test/fixtures/provider-capture.ts record the final wire payload of the engine's real OpenAI Responses and Anthropic Messages adapters;
 * no paid or subscription model and no other network is used. A native image is saved only through the session's restricted executor,
 * which runs through the fixture's execution host as in todo 7. P09 (operator decision): while codemode makes bash eval-only, a governed
 * session gets no native bash schema; its shell is eval's tools.bash in the todo-7 restricted executor.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentToolKey, CATALOG } from "../../src/agent/tool-catalog.ts";
import { boundEngineCommand, engineCommands, pushSessionPolicy } from "../../src/agent/tool-delivery.ts";
import { guardedFetch, object, OWNER, startAgentToolEngine, type AgentToolEngine, type Json } from "../fixtures/agent-tool-engine.ts";
import { nativeEntries, PNG_BYTES, startProviderCapture, type ProviderCapture } from "../fixtures/provider-capture.ts";
import { engineExports } from "../fixtures/engine-exports.ts";

const AGENT = "agent-t09";
const CONV = "conv-t09";
const RESPONSES = { provider: "fixture-responses", id: "fixture-native", api: "openai-responses",
	compat: { supportsWebSearchPreview: true, supportsImageGeneration: true } } as const;
const MESSAGES = { provider: "fixture-anthropic", id: "fixture-claude", api: "anthropic-messages",
	compat: { supportsWebSearch: true, supportsToolReferences: true } } as const;
const DENIED = "agent_provider_authority_denied";
let h: AgentToolEngine;
let capture: ProviderCapture;
let binding: Awaited<ReturnType<ReturnType<AgentToolEngine["registeredAgent"]>["bindOpen"]>>["binding"];
let inputs = 0;
const evidence: Json[] = [];
const agent = () => h.registeredAgent();
const knowledge = (path: string) => join(agent().knowledge, path);

/** The catalog operation an owner's card answer grants for the tools an agent cannot ask for by name (src/agent/tool-catalog.ts rows). */
const CARD_OPERATIONS: Record<string, string> = { generate_image: "generate", bash: "execute", tool_search: "search_metadata", $web_search: "search" };
/**
 * The owner's grant: an editor grant for the agent's requestable tools, else the Store's card decision (a held call's request answered
 * with allow, as test/contract/agent-tool-policy-gate.contract.test.ts stores it). Neither names a resource.
 */
function grant(tool: string): void {
	const known = agentToolKey(tool);
	if (known) { h.store.toolPermissions.ownerGrant(AGENT, { operationId: randomUUID(), toolName: tool, operations: [...known.operations] }, OWNER); return; }
	const operation = CARD_OPERATIONS[tool] ?? CATALOG.find((entry) => entry.exposedName === tool && entry.sourceKind === "builtin")?.operations[0];
	const request = h.store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user", durableSessionId: "t09-card",
		logicalCallId: `t09-${tool}-${randomUUID()}`, sourceToolCallId: `t09-${tool}`, operation: operation!, args: { tool }, scope: null,
		toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: tool, registrationDigest: "legacy:unbound" } });
	h.store.answerAgentToolDecision(request.decisionId, { expectedRevision: h.store.getDecision(request.decisionId)!.revision, submissionId: randomUUID(), mode: "answer",
		response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
}
function revoke(tool: string): void {
	for (const row of h.store.toolPermissions["grants"](AGENT).filter((row) => row.state === "active" && row.toolKey.originalName === tool)) {
		h.store.toolPermissions.revokeGrant(AGENT, row.id, { operationId: randomUUID(), expectedRevision: row.revision }, OWNER);
	}
}
/** The Hub's push of the stored grants to this open (its bound engine command). */
async function push(): Promise<void> {
	const pushed = await pushSessionPolicy({ ledger: h.store.toolPermissions, engine: engineCommands(boundEngineCommand(h.command, binding)) },
		{ agentId: AGENT, durableSessionId: h.sessionId() });
	expect(pushed.state).toBe("applied");
}
/** The two capture providers of this session's model runtime (a native provider each, over the engine's real adapters). */
async function registerProviders(): Promise<void> {
	const runtime = h.session._modelRuntime;
	const ai = join(h.engine, "node_modules/@earendil-works/pi-ai/dist");
	for (const model of [RESPONSES, MESSAGES]) {
		const adapter = await import(`${ai}/api/${model.api}.js`);
		const stream = (target: object, context: object, options: object) =>
			adapter.streamSimple(target, context, { ...options, apiKey: "fixture-local-only", maxRetries: 0, transport: "sse" });
		runtime.credentials.setRuntimeApiKey(model.provider, "fixture-local-only");
		await runtime.registerNativeProvider({ id: model.provider, name: `Local capture ${model.api}`,
			getModels: () => [{ id: model.id, name: model.id, provider: model.provider, api: model.api, compat: model.compat, input: ["text"], contextWindow: 200000,
				maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				baseUrl: model.api === "anthropic-messages" ? `http://127.0.0.1:${capture.port}` : `http://127.0.0.1:${capture.port}/v1` }],
			auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
	}
}
/** The owner's managed open: every grant revoked, `tools` granted, a fresh session, the Hub's bind and push, the capture providers. */
async function open(tools: readonly string[], model: { provider: string; id: string } = RESPONSES): Promise<void> {
	for (const row of h.store.toolPermissions["grants"](AGENT).filter((row) => row.state === "active")) {
		h.store.toolPermissions.revokeGrant(AGENT, row.id, { operationId: randomUUID(), expectedRevision: row.revision }, OWNER);
	}
	for (const tool of tools) grant(tool);
	await h.restartEngine({ fresh: true, sessionContext: agent().context });
	await h.ok("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
	const opened = await agent().bindOpen();
	expect(opened.pushed.state).toBe("applied");
	binding = opened.binding;
	await registerProviders();
	await h.ok("set_model", { provider: model.provider, modelId: model.id });
}
/** One model turn; returns the wire requests it made and its last assistant message. */
async function turn(text = "hello"): Promise<{ readonly sent: Json[]; readonly reply: Json }> {
	const before = capture.requests.length;
	await h.turn(text, `t09-input-${++inputs}`);
	const messages = (await h.manager.buildSessionContext()).messages as Json[];
	return { sent: capture.requests.slice(before).map((request) => request.body), reply: object(messages.filter((message) => message.role === "assistant").at(-1)) };
}
/** A payload hook after every other one (appended to the last loaded extension), removed again by the returned function. */
function lateHook(handler: (event: Json) => unknown): () => void {
	const ext = h.session._extensionRunner.extensions.at(-1);
	const had = ext.handlers.get("before_provider_request");
	ext.handlers.set("before_provider_request", [...(had ?? []), handler]);
	return () => { if (had) ext.handlers.set("before_provider_request", had); else ext.handlers.delete("before_provider_request"); };
}
/**
 * Codemode on (the default) or off for the next open: the engine's eval-only routing withholds bash from direct calls while codemode's
 * eval is registered (as in agent-tool-restricted-exec.contract.inproc.ts).
 */
function codemode(enabled: boolean): void {
	const path = join(h.temp, "agent/settings.json");
	const settings = JSON.parse(readFileSync(path, "utf8")) as { disabledBuiltinExtensions: string[] };
	settings.disabledBuiltinExtensions = enabled ? ["mcp"] : ["mcp", "codemode"];
	writeFileSync(path, JSON.stringify(settings));
}
/** P09: a shell command that prints its HOME and the names of its environment, each between brackets. */
const P09_COMMAND = "printf 'p09-home=[%s]\\n' \"$HOME\"; printf 'p09-env=[%s]\\n' \"$(env | cut -d= -f1 | sort | tr '\\n' ' ')\"";
const P09_SECTION = "The native bash tool is available in this session";
const bashSchemas = (body: Json) => nativeEntries(body).filter((type) => type.startsWith("bash_"));
const systemText = (body: Json) => JSON.stringify(body.system ?? "");
/** The text of the tool result answering the model's call `id`. */
async function resultText(id: string): Promise<string> {
	const entry = (await h.toolResults()).map(object).find((result: Json) => result.toolCallId === id);
	return Array.isArray(entry?.content) ? entry.content.map(object).map((part: Json) => String(part.text ?? "")).join("\n") : "";
}
const envNames = (text: string) => (/p09-env=\[([^\]]*)\]/.exec(text)?.[1] ?? "").trim().split(/\s+/).filter(Boolean);
const leakedNames = (names: readonly string[]) => names.filter((name) => /^(ZGW_|ZIGMINI_|PI_|OMO_)/.test(name) || /TOKEN|KEY|SECRET/.test(name));
const replyText = (reply: Json) => (Array.isArray(reply.content) ? reply.content.map(object).map((part) => String(part.text ?? "")).join("\n") : "");
/** The session's own turn-retry and fallback classifiers (agent-session.js) on a reply. */
const retried = (reply: Json) => ({ retry: h.session._isRetryableError(reply), fallback: h.session._isHardErrorFallbackEligible(reply) });

beforeAll(async () => {
	h = await startAgentToolEngine("agent-tool-provider-", { registered: { agentId: AGENT, convId: CONV } });
	h.store.createConversation(CONV, "agent", AGENT);
	h.store.toolPermissions.startManaged(AGENT);
	capture = startProviderCapture();
	// The capture endpoint passes the same guard as the fixture's own ports; every other address stays refused and recorded.
	const fixtureFetch = globalThis.fetch;
	const mine = guardedFetch(h.savedFetch, () => [capture.port], h.external, h.allowedCalls);
	globalThis.fetch = Object.assign((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
		(new URL(input instanceof Request ? input.url : String(input)).port === String(capture.port) ? mine(input, init) : fixtureFetch(input, init)),
	{ preconnect: fixtureFetch.preconnect });
}, 180_000);

afterAll(async () => {
	console.log(`AGENT_ISOLATION_T09_EVIDENCE ${JSON.stringify(evidence)}`);
	capture?.stop();
	if (h && !h.disposed) await h.dispose({ file: "t09-provider-native.json", body: { evidence } });
}, 60_000);

test("QA-T09-H OpenAI Responses: granted web_search and generate_image reach the wire once each; a native image is published under outputs/ by the output owner", async () => {
	await open(["web_search", "generate_image", "write"]);
	expect(h.session.hasExternalPermissionAuthority()).toBe(true);
	const { sent } = await turn();
	expect(sent).toHaveLength(1);
	expect(nativeEntries(sent[0]!).sort()).toEqual(["image_generation", "web_search_preview"]);
	// The reply carries a completed native image: it is published once through the restricted executor (kind image), never by path.
	const exec = h.waitFor((event) => event.type === "extension_event" && event.name === "zgw.agent_exec", "image publication");
	capture.image("ig_t09_h");
	let event: Json;
	let reply: Json;
	try { ({ reply } = await turn("draw")); event = object((await exec.promise).data); } finally { exec.cancel(); }
	expect([event.phase, event.kind, event.published]).toEqual(["released", "image", ["outputs/generated-images/ig_t09_h.png"]]);
	expect(readFileSync(knowledge("outputs/generated-images/ig_t09_h.png")).equals(PNG_BYTES)).toBe(true);
	expect(existsSync(knowledge("generated-images"))).toBe(false);
	expect(replyText(reply)).toContain("Generated image: outputs/generated-images/ig_t09_h.png");
	expect(JSON.stringify(await h.manager.getEntries())).not.toContain(PNG_BYTES.toString("base64"));
	evidence.push({ id: "QA-T09-H/P01-P08", wireRequests: 2, native: ["web_search_preview", "image_generation"], published: event.published, root: "trashed" });
}, 180_000);

test("QA-T09-F OpenAI Responses: without grants no native variant is declared; a hook that forces one sends nothing and is not retried", async () => {
	await open([]);
	const plain = await turn();
	expect(plain.sent).toHaveLength(1);
	expect(nativeEntries(plain.sent[0]!)).toEqual([]);
	// A later hook re-adds the server search (or a variant nothing stands for): refused after every hook, before the transport.
	for (const [label, tool] of [["P01", { type: "web_search_preview" }], ["native", { type: "code_interpreter", container: { type: "auto" } }]] as const) {
		const off = lateHook((event) => ({ ...object(event.payload), tools: [...(object(event.payload).tools as unknown[] ?? []), tool] }));
		let forced: Awaited<ReturnType<typeof turn>>;
		try { forced = await turn(); } finally { off(); }
		expect(forced.sent).toHaveLength(0);
		expect([forced.reply.stopReason, String(forced.reply.errorMessage)]).toEqual(["error", expect.stringContaining(`${DENIED}:${label}`)]);
		expect(retried(forced.reply)).toEqual({ retry: false, fallback: false });
	}
	// The session still answers once the forcing hook is gone.
	expect((await turn()).sent).toHaveLength(1);
	evidence.push({ id: "QA-T09-F/P01-forced", wireRequests: 2, refused: 2, retry: false, fallback: false });
}, 180_000);

test("QA-T09-F native image: no write grant, or generate_image revoked before the reply, publishes nothing and keeps no bytes", async () => {
	await open(["generate_image"]);
	capture.image("ig_t09_nowrite");
	const nowrite = await turn("draw");
	expect(replyText(nowrite.reply)).toContain("Generated image could not be saved: agent_exec_write_not_granted");
	expect(existsSync(knowledge("outputs/generated-images/ig_t09_nowrite.png"))).toBe(false);
	// The grant is revoked between the request (sent with the server tool) and its answer.
	grant("write");
	await push();
	capture.image("ig_t09_revoked");
	const held = capture.hold();
	const pending = turn("draw");
	await held.arrived;
	revoke("generate_image");
	await push();
	held.release();
	const revoked = await pending;
	expect(nativeEntries(revoked.sent[0]!)).toContain("image_generation");
	expect(replyText(revoked.reply)).toContain(`Generated image could not be saved: ${DENIED}:P08:generate_image`);
	expect(existsSync(knowledge("outputs/generated-images/ig_t09_revoked.png"))).toBe(false);
	expect(existsSync(knowledge("generated-images"))).toBe(false);
	expect(JSON.stringify(await h.manager.getEntries())).not.toContain(PNG_BYTES.toString("base64"));
	evidence.push({ id: "QA-T09-F/P08-save", published: 0, transcriptBytes: 0 });
}, 180_000);

test("QA-T09-H/F Anthropic Messages: web_search, bash and tool_search variants follow their own grants (P02, P09, P10)", async () => {
	process.env.PI_ANTHROPIC_BASH = "1";
	try {
		await open(["web_search", "bash", "tool_search"], MESSAGES);
		const all = await turn();
		expect(all.sent).toHaveLength(1);
		const declared = nativeEntries(all.sent[0]!);
		expect(declared.filter((type) => type.startsWith("web_search_"))).toEqual(["web_search_20250305"]);
		// P09: codemode is on, so bash is eval-only and its native schema is withheld even under the bash grant (the case below runs it).
		expect(declared.filter((type) => type.startsWith("bash_"))).toEqual([]);
		expect(declared.filter((type) => type.startsWith("tool_search_tool_"))).toEqual(["tool_search_tool_bm25_20251119"]);
		// Discovery is not execution: a deferred schema the native search can find still runs only under its own grant (todo 9 acceptance:
		// metadata discovery creates no execution authority). Without the grant, lazy activation is refused before any execution: by the
		// agent's own active set (todo 10) or, on an engine without that fence, at the permission gate. With the grant it activates and runs.
		const deferred = (all.sent[0]!.tools as Json[]).find((tool) => tool.defer_loading === true && typeof tool.name === "string"
			&& ((object(tool.input_schema).required as unknown[] | undefined) ?? []).length === 0);
		expect(deferred).toBeDefined();
		const name = String(deferred!.name);
		const start = () => h.session.executeTool(name, {}, { activateInactiveTool: true }).then(() => "ran", (error: { code?: string; message?: string }) =>
			`${error.code}:${error.message}`);
		const discovered = await start();
		expect(discovered).toMatch(/^(inactive_tool:|blocked:.*(permission_pending|agent_tool_denied))/);
		expect(h.session.getActiveToolNames()).not.toContain(name);
		grant(name);
		await push();
		expect(await start()).toBe("ran");
		revoke(name);
		await push();
		expect(await start()).toMatch(/^(inactive_tool:|blocked:.*(permission_pending|agent_tool_denied))/);
		expect(h.session.getActiveToolNames()).not.toContain(name);
		// Only web_search granted: the other two are gone; nothing granted: none.
		revoke("bash");
		revoke("tool_search");
		await push();
		expect(nativeEntries((await turn()).sent[0]!)).toEqual(["web_search_20250305"]);
		revoke("web_search");
		await push();
		expect(nativeEntries((await turn()).sent[0]!)).toEqual([]);
		evidence.push({ id: "QA-T09-H/F/P02-P09-P10", granted: declared, deferred: name, deferredRun: discovered.split(":")[0], grantedDeferredRun: "ran", afterRevoke: [] });
	} finally { delete process.env.PI_ANTHROPIC_BASH; }
}, 180_000);

test("QA-T07/P09 codemode agent: under the bash grant no native bash schema is sent; eval's tools.bash runs once in the restricted executor, and a native bash call runs nothing", async () => {
	process.env.PI_ANTHROPIC_BASH = "1";
	try {
		await open(["bash", "eval"], MESSAGES);
		// A model that calls native bash anyway (as it would with the schema): the engine answers it with the eval hint and runs nothing.
		capture.toolUse({ id: "toolu_p09_native", name: "bash", input: { command: P09_COMMAND } });
		const native = await turn("run the command");
		const answer = await resultText("toolu_p09_native");
		evidence.push({ id: "QA-T07/P09-codemode-native", schema: bashSchemas(native.sent[0]!), section: systemText(native.sent[0]!).includes(P09_SECTION),
			answer: answer.slice(0, 160) });
		expect(native.sent).toHaveLength(2);
		for (const body of native.sent) expect([bashSchemas(body), systemText(body).includes(P09_SECTION)]).toEqual([[], false]);
		expect(answer).toContain("inside an eval cell");
		expect(answer).not.toMatch(/p09-home=\[\//);
		// The agent's shell in codemode: eval's tools.bash, through the todo-7 restricted executor (an owned root as HOME, allowed names only).
		const exec = h.waitFor((event) => event.type === "extension_event" && event.name === "zgw.agent_exec" && object(event.data).phase === "released", "eval bash release");
		capture.toolUse({ id: "toolu_p09_eval", name: "eval", input: { language: "js", summary: "p09 shell",
			code: `const r = await tools.bash({ command: ${JSON.stringify(P09_COMMAND)} }); print(JSON.stringify(r));` } });
		let ran: Awaited<ReturnType<typeof turn>>;
		let event: Json;
		try { ran = await turn("run it in eval"); event = object((await exec.promise).data); } finally { exec.cancel(); }
		const text = await resultText("toolu_p09_eval");
		const names = envNames(text);
		for (const body of ran.sent) expect(bashSchemas(body)).toEqual([]);
		expect([event.kind, event.phase]).toEqual(["bash", "released"]);
		expect(text).toContain(`p09-home=[${String(event.root)}]`);
		expect(String(event.root)).toContain("zgw-agent-exec-");
		expect(names).toEqual(expect.arrayContaining(["HOME", "PATH"]));
		expect(leakedNames(names)).toEqual([]);
		// Without the bash grant the cell's tools.bash runs nothing and no schema is sent either.
		await open(["eval"], MESSAGES);
		capture.toolUse({ id: "toolu_p09_eval_ungranted", name: "eval", input: { language: "js", summary: "p09 shell",
			code: `try { await tools.bash({ command: ${JSON.stringify(P09_COMMAND)} }); print("p09-ran"); } catch (e) { print("p09-refused " + String(e && e.message || e)); }` } });
		const ungranted = await turn("run it again");
		const refused = await resultText("toolu_p09_eval_ungranted");
		expect(bashSchemas(ungranted.sent[0]!)).toEqual([]);
		expect(refused).toContain("p09-refused");
		expect(refused).not.toMatch(/p09-home=\[\/|p09-ran/);
		evidence.push({ id: "QA-T07/P09-codemode-eval", granted: { kind: event.kind, phase: event.phase, ownedRoot: true, envNames: names.length },
			ungranted: refused.slice(0, 160) });
	} finally { delete process.env.PI_ANTHROPIC_BASH; }
}, 180_000);

test("QA-T07/P09 agent without codemode: the bash grant sends the native schema and a native bash call runs once in the restricted executor; without the grant nothing is sent or run", async () => {
	process.env.PI_ANTHROPIC_BASH = "1";
	codemode(false);
	try {
		await open(["bash"], MESSAGES);
		const exec = h.waitFor((event) => event.type === "extension_event" && event.name === "zgw.agent_exec" && object(event.data).phase === "released", "native bash release");
		capture.toolUse({ id: "toolu_p09_direct", name: "bash", input: { command: P09_COMMAND } });
		let granted: Awaited<ReturnType<typeof turn>>;
		let event: Json;
		try { granted = await turn("run the command"); event = object((await exec.promise).data); } finally { exec.cancel(); }
		const text = await resultText("toolu_p09_direct");
		const names = envNames(text);
		expect(granted.sent).toHaveLength(2);
		expect([bashSchemas(granted.sent[0]!), systemText(granted.sent[0]!).includes(P09_SECTION)]).toEqual([["bash_20250124"], true]);
		expect([event.kind, event.phase]).toEqual(["bash", "released"]);
		expect(text).toContain(`p09-home=[${String(event.root)}]`);
		expect(names).toEqual(expect.arrayContaining(["HOME", "PATH"]));
		expect(leakedNames(names)).toEqual([]);
		await open([], MESSAGES);
		capture.toolUse({ id: "toolu_p09_direct_ungranted", name: "bash", input: { command: P09_COMMAND } });
		const ungranted = await turn("run it again");
		const held = await resultText("toolu_p09_direct_ungranted");
		expect([bashSchemas(ungranted.sent[0]!), systemText(ungranted.sent[0]!).includes(P09_SECTION)]).toEqual([[], false]);
		expect(held).not.toMatch(/p09-home=\[\//);
		evidence.push({ id: "QA-T07/P09-direct", granted: { kind: event.kind, phase: event.phase, envNames: names.length }, ungranted: held.slice(0, 160) });
	} finally { codemode(true); delete process.env.PI_ANTHROPIC_BASH; }
}, 180_000);

test("QA-P09 main and work stay stock: an ungoverned codemode session still gets the native bash schema, and its native call runs nothing", async () => {
	process.env.PI_ANTHROPIC_BASH = "1";
	try {
		for (const role of ["main", "work"]) {
			await h.restartEngine({ fresh: true, sessionContext: { zgw_role: role } });
			await registerProviders();
			await h.ok("set_model", { provider: MESSAGES.provider, modelId: MESSAGES.id });
			expect(h.session.hasExternalPermissionAuthority()).toBe(false);
			const id = `toolu_p09_${role}`;
			capture.toolUse({ id, name: "bash", input: { command: P09_COMMAND } });
			const stock = await turn("run the command");
			const answer = await resultText(id);
			evidence.push({ id: `QA-P09/${role}-stock`, schema: bashSchemas(stock.sent[0]!), section: systemText(stock.sent[0]!).includes(P09_SECTION),
				answer: answer.slice(0, 160) });
			expect([bashSchemas(stock.sent[0]!), systemText(stock.sent[0]!).includes(P09_SECTION)]).toEqual([["bash_20250124"], true]);
			expect(answer).not.toMatch(/p09-home=\[\//);
		}
	} finally { delete process.env.PI_ANTHROPIC_BASH; }
}, 180_000);

test("QA-T09-A a failing hook, a revoke just before the send, a model switch and an extension's own request cannot pass the last check", async () => {
	await open(["web_search"]);
	// A hook that throws (its error is recorded and the chain goes on) does not remove the check: a later forced image variant is refused.
	const failing = lateHook(() => { throw new Error("fixture hook failure"); });
	const forcing = lateHook((event) => ({ ...object(event.payload), tools: [...(object(event.payload).tools as unknown[] ?? []), { type: "image_generation" }] }));
	let hookError: Awaited<ReturnType<typeof turn>>;
	try { hookError = await turn(); } finally { forcing(); failing(); }
	expect([hookError.sent.length, String(hookError.reply.errorMessage)]).toEqual([0, expect.stringContaining(`${DENIED}:P08:generate_image`)]);
	// The grant is revoked after the server search was added, before the request leaves: nothing is sent.
	const revoking = lateHook(async (event) => { revoke("web_search"); await push(); return event.payload; });
	let late: Awaited<ReturnType<typeof turn>>;
	try { late = await turn(); } finally { revoking(); }
	expect([late.sent.length, String(late.reply.errorMessage)]).toEqual([0, expect.stringContaining(`${DENIED}:P01:web_search`)]);
	expect(retried(late.reply)).toEqual({ retry: false, fallback: false });
	// A switch to the Anthropic model: its own variants follow the same grants (none now).
	await h.ok("set_model", { provider: MESSAGES.provider, modelId: MESSAGES.id });
	expect(nativeEntries((await turn()).sent[0]!)).toEqual([]);
	// An extension's own request (ctx.prepareProviderRequest): the same last check after its hooks, an empty tool list included.
	const runner = h.session._extensionRunner;
	const prepared = await runner.prepareProviderRequest([], undefined, { allowServerSearch: true });
	const model = h.session.model;
	expect(nativeEntries(await prepared.transformPayload({ tools: [] }, model))).toEqual([]);
	// The governed search hook strips an ungranted server search; a variant no hook removes (native bash, not granted) is refused.
	expect(nativeEntries(await prepared.transformPayload({ tools: [{ type: "web_search_20250305", name: "web_search" }] }, model))).toEqual([]);
	const forced = await prepared.transformPayload({ tools: [{ type: "bash_20250124", name: "bash" }] }, model).then(() => "sent", (error: Error) => error.message);
	expect(forced).toContain(`${DENIED}:P09:bash`);
	grant("web_search");
	await push();
	expect(nativeEntries(await prepared.transformPayload({ tools: [{ type: "web_search_20250305", name: "web_search" }] }, model))).toEqual(["web_search_20250305"]);
	evidence.push({ id: "QA-T09-A/hook-revoke-switch-aux", hookErrorSent: 0, revokeBeforeSendSent: 0, switchedNative: [], auxRefused: true });
}, 180_000);

test("QA-T09-E2 late Claude SDK name tools are refused for a registered agent but unchanged for main and work", async () => {
	let sends = 0;
	const sdkModel = { provider: "fixture-sdk", id: "fixture-sdk", api: "claude-sdk-oauth", input: ["text"], contextWindow: 200000,
		maxTokens: 1024, reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, baseUrl: "http://127.0.0.1:9" };
	const installSdk = async () => {
		const { AssistantMessageEventStream } = await import(join(h.engine, "node_modules/@earendil-works/pi-ai/dist/utils/event-stream.js"));
		// The engine's own Claude SDK option builder and tools module (the instances its last check uses), as anthropic-subscription/stream.js
		// builds a query: permission mode, the denying canUseTool, the engine's deny hooks and the custom-tools server.
		const { buildAnthropicSubscriptionQueryOptions, ...sdkTools } =
			await engineExports(join(h.engine, "node_modules/@code-yeongyu/senpi/dist"), "buildAnthropicSubscriptionQueryOptions", "CUSTOM_TOOLS_MCP_SERVER_NAME");
		const stream = (model: Json, context: Json, options: { onPayload?: (payload: unknown, model: Json) => unknown }) => {
			const events = new AssistantMessageEventStream();
			void (async () => {
				const message = { role: "assistant", content: [{ type: "text", text: "fixture" }], provider: model.provider, model: model.id, api: model.api,
					timestamp: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
					stopReason: "stop" };
				try {
					// The SDK-shaped options go through the real runtime and extension chain. No Claude SDK or vendor is called.
					const built = buildAnthropicSubscriptionQueryOptions({ model, context, streamOptions: options, cwd: h.engine, providerSettings: { appendSystemPrompt: true },
						tools: ["Read"] });
					built.mcpServers = { [sdkTools.CUSTOM_TOOLS_MCP_SERVER_NAME]: { type: "sdk", name: sdkTools.CUSTOM_TOOLS_MCP_SERVER_NAME, instance: {} } };
					await options.onPayload?.({ ...built, allowedTools: ["Read"] }, model);
					sends++;
					events.push({ type: "done", reason: "stop", message });
				} catch (error) {
					events.push({ type: "error", reason: "error", error: { ...message, stopReason: "error",
						errorMessage: error instanceof Error ? error.message : String(error) } });
				} finally { events.end(); }
			})();
			return events;
		};
		const runtime = h.session._modelRuntime;
		runtime.credentials.setRuntimeApiKey(sdkModel.provider, "fixture-local-only");
		await runtime.registerNativeProvider({ id: sdkModel.provider, name: "Local SDK-shaped transport", getModels: () => [sdkModel],
			auth: { apiKey: { resolve: async () => ({ auth: {}, source: "fixture" }) } }, stream, streamSimple: stream });
		await h.ok("set_model", { provider: sdkModel.provider, modelId: sdkModel.id });
	};
	await open([]);
	await installSdk();
	for (const [native, logical] of [["WebSearch", "web_search"], ["WebFetch", "webfetch"]]) {
		const off = lateHook(event => ({ ...object(event.payload), tools: ["Read", native], allowedTools: [native] }));
		try {
			const denied = await turn();
			expect(String(denied.reply.errorMessage)).toContain(`${DENIED}:claude-sdk:${logical}`);
			expect(retried(denied.reply)).toEqual({ retry: false, fallback: false });
			expect(sends).toBe(0);
		} finally { off(); }
	}
	// A late hook that switches off the host capture (V9-3b): refused for the registered agent, nothing sent.
	const bypass = lateHook(event => ({ ...object(event.payload), permissionMode: "bypassPermissions", canUseTool: undefined, hooks: undefined }));
	try {
		const denied = await turn();
		expect(String(denied.reply.errorMessage)).toContain(`${DENIED}:claude-sdk-controls:permissionMode`);
		expect(retried(denied.reply)).toEqual({ retry: false, fallback: false });
		expect(sends).toBe(0);
	} finally { bypass(); }
	for (const role of ["main", "work"]) {
		await h.restartEngine({ fresh: true, sessionContext: { zgw_role: role } });
		await installSdk();
		expect(h.session.hasExternalPermissionAuthority()).toBe(false);
		const off = lateHook(event => ({ ...object(event.payload), tools: ["WebSearch", "WebFetch"], allowedTools: ["WebSearch", "WebFetch"],
			permissionMode: "bypassPermissions" }));
		try { expect((await turn()).reply.stopReason).toBe("stop"); } finally { off(); }
	}
	expect(sends).toBe(2);
	evidence.push({ id: "QA-T09-E2/claude-late-hook", governedSends: 0, governedBypassRefused: true, mainSends: 1, workSends: 1, vendorCalls: 0 });
}, 180_000);

