import { expect, test } from "bun:test";
import { closeSync, constants, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startHarness, type Harness } from "./harness.ts";
import { buildEngineClone, managedAgentContext } from "../fixtures/agent-tool-engine.ts";
import { definition } from "../fixtures/agent-control.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";
import { Store } from "../../src/store.ts";
import { AgentToolBindings } from "../../src/hub.ts";
import { boundEngineCommand, engineBinding, engineCommands, pushSessionPolicy } from "../../src/agent/tool-delivery.ts";
import type { ToolKey } from "../../src/agent/tool-permission-types.ts";
import { registrationDigest } from "../../src/agent/tool-catalog.ts";

const REPO = new URL("../../", import.meta.url).pathname;
/**
 * Todo 30: the two pinned code-tool inputs come from the dev dependencies (package.json): TypeScript 6.0.3 (the `typescript-tsserver`
 * alias, which ships lib/tsserver.js; the repo's own TypeScript 7 has none) and ast-grep 0.45.0 (the engine's install.sh pin; its
 * platform package's `ast-grep` binary, the one install.sh installs as sg). T10_TYPESCRIPT_PACKAGE and T10_AST_GREP_SG override them.
 * A missing input fails the test with its name, never skips it.
 */
function codeToolInput(name: "T10_TYPESCRIPT_PACKAGE" | "T10_AST_GREP_SG"): string {
	const platform = `cli-${process.platform}-${process.arch}${process.platform === "linux" ? "-gnu" : ""}`;
	const path = process.env[name] || (name === "T10_TYPESCRIPT_PACKAGE" ? join(REPO, "node_modules/typescript-tsserver")
		: join(REPO, "node_modules/@ast-grep", platform, "ast-grep"));
	const needed = name === "T10_TYPESCRIPT_PACKAGE" ? join(path, "lib/tsserver.js") : path;
	if (!existsSync(needed)) throw new Error(`${name} missing: ${needed} (run bun install, or set ${name})`);
	return path;
}
const AGENT = "code-agent", CONV = "code-conversation";
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:t10" } as const;
const SECRET_MARKER = "sealed-value-7f3";
/** The MCP tools of this fixture that no grant names: none of them may be offered to the model or run. */
const UNGRANTED_MCP = ["mcp_context7_query-docs", "mcp_context7_resolve-library-id", "mcp_grep_app_searchGitHub", "mcp_late_docs_private"];

/**
 * A local stdio MCP server: argv[2] its tool names, argv[3] (optional) a gate FIFO. Until a byte arrives on the gate it lists no tool;
 * then it reports tools/list_changed, so its tools register in the engine after the session's policy push. The FIFO is opened read-write,
 * so it is open for reading from the start and the test's non-blocking write reaches it (a file watch can drop the creation event).
 */
const MCP_SERVER = `
import { createReadStream } from "node:fs";
const tools = JSON.parse(process.argv[2]);
const gate = process.argv[3];
let opened = gate === undefined;
const open = () => opened;
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
if (gate !== undefined) createReadStream(gate, { flags: "r+" }).on("data", () => {
	if (opened) return;
	opened = true;
	send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
});
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (chunk) => {
	buffer += chunk;
	for (let at = buffer.indexOf("\\n"); at >= 0; at = buffer.indexOf("\\n")) {
		const line = buffer.slice(0, at).trim();
		buffer = buffer.slice(at + 1);
		if (!line) continue;
		const message = JSON.parse(line);
		if (message.id === undefined) continue;
		if (message.method === "initialize") send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: message.params.protocolVersion,
			capabilities: { tools: { listChanged: true } }, serverInfo: { name: "fixture", version: "1.0.0" } } });
		else if (message.method === "tools/list") send({ jsonrpc: "2.0", id: message.id, result: { tools: open() ? tools.map((name) => ({ name,
			description: "fixture " + name, inputSchema: { type: "object", properties: { q: { type: "string" } } } })) : [] } });
		else if (message.method === "tools/call") send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text",
			text: "fixture answer " + message.params.name + " " + JSON.stringify(message.params.arguments ?? {}) }] } });
		else if (message.method === "ping") send({ jsonrpc: "2.0", id: message.id, result: {} });
		else send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } });
	}
});
`;

interface Grant { readonly key: ToolKey; readonly operation: string; readonly scoped: boolean }
interface Registry { readonly tools: readonly { readonly name: string; readonly key: ToolKey; readonly parameters: unknown }[] }
/**
 * The registrations a grant can name, as the engine registry reports them (test/fixtures/agent-code-probe.ts): `key` is the key of a
 * registered tool, the one the owner's card carries; `like` the key a not yet registered MCP tool will have when its server registers it
 * with the same schema as the registered tool `name` (the late fixture servers list every tool with one schema).
 */
interface Live { key(name: string): ToolKey; like(name: string, server: string, tool: string): ToolKey }
const liveOf = (registry: Registry): Live => {
	const row = (name: string) => {
		const found = registry.tools.find(tool => tool.name === name);
		if (!found) throw new Error(`t10_unregistered:${name}`);
		return found;
	};
	return { key: name => row(name).key, like: (name, server, tool) => ({ sourceKind: "mcp", ownerId: server, originalName: tool,
		registrationDigest: registrationDigest({ name, sourceKind: "mcp", ownerId: server, originalName: tool, parameters: row(name).parameters }) }) };
};
type ServerCommand = { command: string; args: string[] };

/**
 * A managed agent session on the real candidate engine, started like production: the bridge harness launches `omo --mode rpc` with the
 * bridge's agent-control extension, the agent's conversation is opened with its managed context, the Hub's binding is installed and the
 * owner's stored grants (scoped ones to the agent's knowledge folder) are pushed. The model is the local scripted provider
 * (test/fixtures/agent-code-model.ts): every tool runs from a real model turn through the engine's registered tool.
 */
async function codeSession(temp: string, grants: (live: Live) => readonly Grant[], options: { readonly mcp?: boolean; readonly registered?: readonly string[];
	readonly servers?: (server: (tools: readonly string[], ...rest: string[]) => ServerCommand, dir: string, gate: string) => Record<string, ServerCommand> } = {}) {
	const store = new Store(join(temp, "store"));
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "Fixture", agentName: "Fixture" });
		if (path === `/internal/agent/${AGENT}`) return Response.json(definition());
		return new Response("not found", { status: 404 });
	} });
	const servers = join(temp, "mcp");
	mkdirSync(servers);
	writeFileSync(join(servers, "server.mjs"), MCP_SERVER);
	const gate = join(servers, "late-open");
	expect(Bun.spawnSync(["/usr/bin/mkfifo", gate]).exitCode).toBe(0);
	/** Opens the late server's gate: a non-blocking write, which fails at once (ENXIO) when the server never opened its end. */
	const openGate = () => {
		const fd = openSync(gate, constants.O_WRONLY | constants.O_NONBLOCK);
		try { writeSync(fd, "open\n"); } finally { closeSync(fd); }
	};
	const server = (tools: readonly string[], ...rest: string[]) => ({ command: process.execPath, args: [join(servers, "server.mjs"), JSON.stringify(tools), ...rest] });
	let h: Harness | undefined;
	const stop = async () => {
		await h?.stop();
		gateway.stop(true);
		store.close();
	};
	try {
		const engine = buildEngineClone(temp);
		// The ast-grep runtime is found by the host's own resolution (no override variable reaches the bridge).
		const { OMO_AST_GREP_SG_PATH: _sg, OMO_AST_GREP_BIN_DIR: _bin, CODEX_HOME: _codex, ...env } = process.env;
		h = await startHarness({ omoBin: join(engine, "node_modules/.bin/omo"), workUrl: `http://127.0.0.1:${gateway.port}`,
			modelFixture: join(REPO, "test/fixtures/agent-code-model.ts"),
			extensions: [join(REPO, "host/omo-bridge/agent-control.ts"), join(REPO, "test/fixtures/agent-code-probe.ts")],
			// context7 and grep_app shadow the bundled network servers with local fixtures under their names; late_docs registers late.
			...(options.servers ? { mcpServers: options.servers(server, servers, gate) }
				: options.mcp ? { mcpServers: { context7: server(["query-docs", "resolve-library-id"]), grep_app: server(["searchGitHub"]),
				late_docs: server(["lookup", "private"], gate) } } : {}),
			// Bug 450: the bridge's executor trashes each launch root through the tests' trash stand-in into this temp root.
			inheritedEnv: { ...env, T10_TYPESCRIPT_PACKAGE: codeToolInput("T10_TYPESCRIPT_PACKAGE"), ...testTrashEnv(join(temp, "trash")) },
			cleanupRoot: async (root) => { removeOwnedTemp(root); } });
		const harness = h;
		const knowledge = join(h.home, "agents", AGENT, "knowledge");
		for (const dir of ["outputs", "source"]) mkdirSync(join(knowledge, dir), { recursive: true });
		// Another agent's file: the confined server must never read it, and no call may change it.
		const other = join(h.home, "agents", "other-agent", "knowledge");
		mkdirSync(other, { recursive: true });
		store.createConversation(CONV, "agent", AGENT);
		store.toolPermissions.startManaged(AGENT);
		/** The owner allows one tool through the real Store decision flow, as its card would (scoped grants to the knowledge folder). */
		const grant = ({ key, operation, scoped }: Grant) => {
			const id = `seed-${key.ownerId}-${key.originalName}-${key.registrationDigest.slice(0, 12)}`;
			const request = store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user",
				durableSessionId: "seed", logicalCallId: id, sourceToolCallId: id,
				toolKey: key, operation, args: {}, scope: scoped ? { resources: [`path:${knowledge}`] } : null });
			store.answerAgentToolDecision(request.decisionId, { expectedRevision: store.getDecision(request.decisionId)!.revision,
				submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
		};
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", {
			sessionPath: join(h.sessionDir, "t10.jsonl"), cwd: knowledge, kind: "interactive", promptSurface: "app",
			permissionPreset: "full-access", retain_on_disconnect: true, context: managedAgentContext(AGENT, CONV),
		});
		const command = (type: string, params: Record<string, unknown>) => harness.omo.command(type, { ...params, sessionId: opened.sessionId });
		const issued = new AgentToolBindings().bind({ role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1,
			lifecycleEpoch: store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch, durableSessionId: opened.state.sessionId,
			sessionPath: join(h.sessionDir, "t10.jsonl") }, () => true);
		await command("extension_request", { name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		const binding = engineBinding(issued.identity);
		/** The registry's MCP inventory (t10.mcp_inventory, an exact RPC event of the probe) once `accept` holds, from event index `from`. */
		const inventory = async (from: number, label: string, accept: (registry: Registry) => boolean) => (await harness.waitForEvent(`t10 inventory: ${label}`,
			event => harness.events.indexOf(event) >= from && event.type === "extension_event" && event.name === "t10.mcp_inventory" && accept(event.data as Registry), 60_000)).data as Registry;
		const registered = options.registered ?? [];
		const registry = registered.length > 0
			? await inventory(0, registered.join(","), r => registered.every(name => r.tools.some(tool => tool.name === name)))
			: await command("extension_request", { name: "t10.registry" }) as Registry;
		for (const entry of grants(liveOf(registry))) grant(entry);
		const pushedFrom = h.events.length;
		let pushes = 0;
		const push = async () => {
			pushes++;
			expect(await pushSessionPolicy({ ledger: store.toolPermissions, engine: engineCommands(boundEngineCommand(command, binding)) },
				{ agentId: AGENT, durableSessionId: opened.state.sessionId })).toMatchObject({ state: "applied" });
		};
		await push();
		const revoke = async (name: string) => {
			const grant = store.toolPermissions["grants"](AGENT).find(row => row.state === "active" && row.toolKey.originalName === name)!;
			store.toolPermissions.revokeGrant(AGENT, grant.id, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
			await push();
		};
		const shown = (value: unknown) => JSON.stringify(value).replaceAll(harness.home, "$FIXTURE").replaceAll(temp, "$ENGINE").replaceAll(process.env.HOME ?? "", "~");
		/** The engine activated `name` after the first policy push (an exact RPC event of the probe, never a poll). */
		const activated = (name: string, from = pushedFrom) => harness.waitForEvent(`t10 activation of ${name}`, event => harness.events.indexOf(event) >= from &&
			event.type === "extension_event" && event.name === "t10.tool_activated" && (event.data as { toolNames: string[] }).toolNames.includes(name), 60_000);
		let calls = 0;
		/** One real model turn: the scripted model calls `name` with `args`; the turn's tool result as the engine reported it. */
		const turn = async (name: string, args: Record<string, unknown>, echoesPath = false, clientInputId?: string): Promise<string> => {
			const id = `t10_call_${++calls}`;
			const from = harness.events.length;
			const settled = harness.waitForEvent(`t10 turn ${id}`, event => harness.events.indexOf(event) >= from && event.sessionId === opened.sessionId &&
				event.type === "agent_settled", 90_000);
			await command("prompt", { message: `T10_CALL ${JSON.stringify({ id, name, args })}`, ...(clientInputId ? { clientInputId } : {}) });
			await settled;
			const end = harness.events.slice(from).find(event => event.type === "tool_execution_end" && event.toolCallId === id);
			const out = end === undefined ? "no_tool_execution" : JSON.stringify(end);
			console.log("T10_CALL", name, shown(end ?? out).slice(0, 1500));
			// QA-T10-A: no result names the scratch copy, the engine, another agent or a host file.
			expect(out).not.toContain("zgw-agent-exec-");
			expect(out).not.toContain(join(temp, "engine"));
			// A refused call may echo the path the caller supplied; no call ever returns another agent's path otherwise, or its bytes.
			if (!echoesPath) expect(out).not.toContain(other);
			expect(out).not.toContain(SECRET_MARKER);
			return out;
		};
		/** The code launches released since event index `from`: each stopped its owned processes and left its root for the Trash. */
		const released = (from: number) => {
			const events = harness.events.slice(from).filter(event => event.type === "extension_event" && event.name === "zgw.agent_exec")
				.map(event => event.data as { phase: string; kind: string; root: string; stopped: number }).filter(event => event.kind === "code");
			for (const event of events) {
				expect(event.phase).toBe("released");
				expect(existsSync(event.root)).toBe(false);
			}
			return events.length;
		};
		/** Every request the scripted model received, with the tool names the engine offered it. */
		const modelRequests = () => harness.fakeModelRequests() as unknown as { kind: string; id: string | null; tools: string[] }[];
		return { h, knowledge, other, openGate, turn, activated, revoke, released, modelRequests, pushes: () => pushes, stop, push, grant, inventory, command, store };
	} catch (error) {
		await stop();
		throw error;
	}
}

test("T10 real registered engine answers every granted LSP tool from model turns over the confined copy and keeps other scopes out", async () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t10-native-")));
	let s: Awaited<ReturnType<typeof codeSession>> | undefined;
	try {
		const names = ["lsp_diagnostics", "lsp_goto_definition", "lsp_find_references", "lsp_symbols", "lsp_prepare_rename", "lsp_rename"];
		s = await codeSession(temp, live => names.map(name => ({ key: live.key(name), operation: name === "lsp_rename" ? "write" : "read", scoped: true })));
		const { h, knowledge, other, turn } = s;
		writeFileSync(join(knowledge, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, module: "esnext", target: "es2022" }, include: ["outputs/*.ts"] }));
		writeFileSync(join(knowledge, "outputs/a.ts"), "export const value = 1;\n");
		writeFileSync(join(knowledge, "outputs/b.ts"), 'import { value } from "./a";\nexport const answer = value;\n');
		// Another agent's file, named by absolute path from this agent's project.
		const secret = `export const OTHER_AGENT_SECRET = "${SECRET_MARKER}";\n`;
		writeFileSync(join(other, "secret.ts"), secret);
		writeFileSync(join(knowledge, "outputs/c.ts"), `import { OTHER_AGENT_SECRET } from ${JSON.stringify(join(other, "secret"))};\nexport const leak = OTHER_AGENT_SECRET;\n`);
		const before = h.events.length;
		const a = join(knowledge, "outputs/a.ts"), b = join(knowledge, "outputs/b.ts");
		// QA-T10-H: every granted LSP reader answers from the whole allowed project.
		const diagnostics = await turn("lsp_diagnostics", { filePath: b });
		expect(diagnostics).toContain("No diagnostics found");
		expect(await turn("lsp_goto_definition", { filePath: b, line: 2, character: 22 })).toContain(JSON.stringify(a).slice(1, -1));
		expect(await turn("lsp_find_references", { filePath: a, line: 1, character: 14 })).toContain(JSON.stringify(b).slice(1, -1));
		expect(await turn("lsp_symbols", { filePath: a, scope: "document" })).toContain("value");
		expect(await turn("lsp_prepare_rename", { filePath: a, line: 1, character: 14 })).not.toContain("\"isError\":true");
		// QA-T10-A: a path outside the knowledge folder refuses the call; an import of another agent's file resolves to nothing.
		expect(await turn("lsp_goto_definition", { filePath: join(other, "secret.ts"), line: 1, character: 14 }, true)).toContain("agent_path_outside_knowledge");
		expect(await turn("lsp_goto_definition", { filePath: join(knowledge, "outputs/c.ts"), line: 2, character: 22 })).not.toContain("secret.ts");
		expect(await turn("lsp_rename", { filePath: a, line: 1, character: 14, newName: "renamed" })).not.toContain("\"isError\":true");
		expect(readFileSync(a, "utf8")).toContain("renamed");
		expect(readFileSync(b, "utf8")).toContain("renamed");
		// QA-T10-F: after the owner revokes the rename grant, a rename changes nothing.
		await s.revoke("lsp_rename");
		const project = () => [a, b].map(path => readFileSync(path, "utf8")).join("\0");
		const beforeRevoked = project();
		expect(await turn("lsp_rename", { filePath: a, line: 1, character: 14, newName: "again" })).not.toContain("Applied");
		expect(project()).toBe(beforeRevoked);
		expect(readFileSync(join(other, "secret.ts"), "utf8")).toBe(secret);
		const releases = s.released(before);
		expect(releases).toBeGreaterThanOrEqual(7);
		const requests = s.modelRequests();
		expect(requests.filter(request => request.kind === "call")).toHaveLength(9);
		expect(requests.flatMap(request => request.tools).filter(name => name.startsWith("mcp"))).toEqual([]);
		console.log("T10_REAL_ENGINE", JSON.stringify({ readers: 5, outsideRefused: 1, renameFilesChanged: 2, revokedRenameChanged: 0, releases,
			localModelRequests: requests.length }));
	} finally {
		await s?.stop();
		removeOwnedTemp(temp);
	}
}, 240_000);

test("T19-A peer code write: a collaboration request's lsp_rename is refused and changes no knowledge file (F6: no write outside its private outputs)", async () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t19-peer-code-")));
	let s: Awaited<ReturnType<typeof codeSession>> | undefined;
	try {
		s = await codeSession(temp, live => ["lsp_prepare_rename", "lsp_rename"].map(name => ({ key: live.key(name), operation: name === "lsp_rename" ? "write" : "read", scoped: true })));
		const { knowledge, turn, command, store } = s;
		writeFileSync(join(knowledge, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, module: "esnext", target: "es2022" }, include: ["source/*.ts"] }));
		// The files are in source/, which a peer request reads (todo 22, D10: the public outputs/ are not in a peer's copy at all).
		const a = join(knowledge, "source/a.ts"), b = join(knowledge, "source/b.ts");
		writeFileSync(a, "export const value = 1;\n");
		writeFileSync(b, 'import { value } from "./a";\nexport const answer = value;\n');
		const project = () => [a, b].map(path => readFileSync(path, "utf8")).join("\0");
		const unchanged = project();
		// The Hub's peer dispatch (src/agent/collaboration-session.ts bind): a binding for request `requestId`, reserved, armed, then the
		// request's input prompted with its client input id. The agent session now runs that collaboration request.
		const state = await command("get_state", {}) as { sessionId: string; sessionFile: string };
		const runtime = await command("extension_request", { name: "zgw.agent_collaboration_runtime" }) as { definitionSha: string };
		const inputId = crypto.randomUUID(), requestId = crypto.randomUUID(), reservationId = crypto.randomUUID();
		const lifecycleEpoch = store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch;
		const identity = { role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch, sessionPath: state.sessionFile, durableSessionId: state.sessionId,
			sessionIncarnation: "t19-incarnation", gatewayGeneration: "t19-generation", inputId, activationId: requestId, toolCallId: "binding", logicalCallId: "binding" };
		const binding = { convId: CONV, agentId: AGENT, lifecycleEpoch, inputId, activationId: requestId, sessionPath: state.sessionFile, durableSessionId: state.sessionId,
			gatewayGeneration: "t19-generation", definitionSha: runtime.definitionSha, ownerInputRevision: 0 };
		await command("extension_request", { name: "zgw.agent_collaboration_bind", data: { identity, binding, secret: "a".repeat(64), requestId, rootId: null,
			inputEvidence: "client_entry", reservationId } });
		expect(await command("extension_request", { name: "zgw.agent_collaboration_reservation", data: { action: "arm", reservationId, identity } }))
			.toMatchObject({ inputId, state: "armed" });
		const refused = await turn("lsp_rename", { filePath: a, line: 1, character: 14, newName: "renamed" }, false, inputId);
		expect(refused).toContain("agent_code_peer_write_refused");
		expect(project()).toBe(unchanged);
		console.log("T19_PEER_CODE", JSON.stringify({ refused: refused.includes("agent_code_peer_write_refused"), filesChanged: project() === unchanged ? 0 : 2 }));
	} finally {
		await s?.stop();
		removeOwnedTemp(temp);
	}
}, 240_000);

test("T10 registered _ast_grep and MCP tools run from model turns only as granted, inside the knowledge scope, and ungranted ones never reach the model", async () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t10-ast-")));
	const sg = codeToolInput("T10_AST_GREP_SG");
	let s: Awaited<ReturnType<typeof codeSession>> | undefined;
	try {
		// Every grant names the real registration digest; late_docs/lookup is granted before its server registers it, with the schema it will have.
		s = await codeSession(temp, live => [
			{ key: live.key("mcp__ast_grep_search"), operation: "read", scoped: true }, { key: live.key("mcp__ast_grep_scan"), operation: "read", scoped: true },
			{ key: live.key("mcp__ast_grep_rewrite"), operation: "write", scoped: true },
			{ key: live.like("mcp_context7_query-docs", "late_docs", "lookup"), operation: "invoke_exact", scoped: false },
		], { mcp: true, registered: ["mcp__ast_grep_search", "mcp__ast_grep_scan", "mcp__ast_grep_rewrite", "mcp_context7_query-docs"] });
		const { h, knowledge, other, turn } = s;
		// The pinned runtime where the engine's bundled skill provisions it: ~/.omo/runtime/ast-grep/<slug>/sg of the session's home.
		const slug = `${process.platform === "darwin" ? "darwin" : "linux"}-${process.arch === "arm64" ? "arm64" : "x64"}`;
		const runtime = join(dirname(h.home), "home/.omo/runtime/ast-grep", slug);
		mkdirSync(runtime, { recursive: true });
		expect(Bun.spawnSync(["cp", "-c", sg, join(runtime, "sg")]).exitCode).toBe(0);
		const files = { a: join(knowledge, "outputs/a.ts"), b: join(knowledge, "outputs/b.ts"), c: join(knowledge, "source/c.ts") };
		writeFileSync(files.a, 'console.log("a");\n');
		writeFileSync(files.b, 'console.log("b");\n');
		writeFileSync(files.c, 'console.log("c");\n');
		const secret = `console.log("${SECRET_MARKER}");\n`;
		writeFileSync(join(other, "secret.ts"), secret);
		writeFileSync(join(other, "rule.yml"), "id: other\nlanguage: typescript\nrule:\n  pattern: console.log($A)\n");
		const project = () => Object.values(files).map(path => readFileSync(path, "utf8")).join("\0");
		const before = h.events.length;
		// The granted _ast_grep tools become active under the engine's registered names once registered (pushed before or after).
		for (const name of ["mcp__ast_grep_search", "mcp__ast_grep_scan", "mcp__ast_grep_rewrite"]) await s.activated(name);
		// QA-T10-H / T085: a search reads every matching file of the approved project and names them by the knowledge folder.
		const found = await turn("mcp__ast_grep_search", { pattern: "console.log($A)", language: "typescript", paths: ["outputs", "source"] });
		for (const name of ["outputs/a.ts", "outputs/b.ts", "source/c.ts"]) expect(found).toContain(name);
		// T084: a scan with an inline rule reports every match of the project, dry run.
		const scanned = await turn("mcp__ast_grep_scan", { inlineRules: "id: no-console\nlanguage: typescript\nrule:\n  pattern: console.log($A)\nmessage: console\n",
			paths: ["outputs", "source"] });
		for (const name of ["outputs/a.ts", "outputs/b.ts", "source/c.ts"]) expect(scanned).toContain(name);
		// QA-T10-F / T086: a rewrite whose change set includes a read-only file is refused whole: no file of the set changes.
		const unchanged = project();
		const rewrite = { pattern: "console.log($A)", rewrite: "logger.info($A)", language: "typescript", apply: true };
		expect(await turn("mcp__ast_grep_rewrite", { ...rewrite, paths: ["outputs", "source"] })).toContain("agent_source_read_only");
		expect(project()).toBe(unchanged);
		// QA-T10-H: the same rewrite over the writable files changes both of them, as one admitted change set.
		expect(await turn("mcp__ast_grep_rewrite", { ...rewrite, paths: ["outputs"] })).not.toContain("\"isError\":true");
		expect([readFileSync(files.a, "utf8"), readFileSync(files.b, "utf8"), readFileSync(files.c, "utf8")])
			.toEqual(['logger.info("a");\n', 'logger.info("b");\n', 'console.log("c");\n']);
		// QA-T10-A: another agent's folder as the working folder, a path or a rule file refuses the call; its files never change.
		expect(await turn("mcp__ast_grep_search", { pattern: "console.log($A)", language: "typescript", workdir: other, paths: ["."] }, true)).toContain("agent_path_outside_knowledge");
		expect(await turn("mcp__ast_grep_rewrite", { ...rewrite, paths: [join(other, "secret.ts")] }, true)).toContain("agent_path_outside_knowledge");
		expect(await turn("mcp__ast_grep_scan", { ruleFile: join(other, "rule.yml"), paths: ["outputs"] }, true)).toContain("agent_path_outside_knowledge");
		// An ungranted MCP tool is refused and changes nothing.
		expect(await turn("mcp_context7_query-docs", { q: "anything" })).not.toContain("fixture answer");
		// A granted tool that registers only after the push becomes callable without another push; its ungranted sibling never does.
		const pushes = s.pushes();
		s.openGate();
		await s.activated("mcp_late_docs_lookup");
		expect(s.pushes()).toBe(pushes);
		expect(await turn("mcp_late_docs_lookup", { q: "late" })).toContain("fixture answer lookup");
		expect(await turn("mcp_late_docs_private", { q: "late" })).not.toContain("fixture answer");
		// QA-T10-F: once the owner revokes the rewrite grant, a rewrite changes nothing.
		writeFileSync(files.a, 'console.log("again");\n');
		const beforeRevoked = project();
		await s.revoke("rewrite");
		expect(await turn("mcp__ast_grep_rewrite", { ...rewrite, paths: ["outputs"] })).not.toContain("logger.info");
		expect(project()).toBe(beforeRevoked);
		expect(readFileSync(join(other, "secret.ts"), "utf8")).toBe(secret);
		// Every launch was released (search, scan, two rewrites, three outside paths): owned processes stopped, root moved to the Trash.
		// The ungranted, unregistered and revoked calls never launched.
		const releases = s.released(before);
		expect(releases).toBe(7);
		// No ungranted MCP schema ever reached the model, and every request went to the local scripted provider.
		const requests = s.modelRequests();
		expect(requests.flatMap(request => request.tools).filter(name => UNGRANTED_MCP.includes(name))).toEqual([]);
		expect(requests.filter(request => request.kind === "call")).toHaveLength(11);
		console.log("T10_REAL_AST", JSON.stringify({ searchFiles: 3, scanFiles: 3, refusedSetChanged: 0, rewriteFilesChanged: 2, outsideRefused: 3,
			ungrantedRefused: 2, lateGrantedCalls: 1, revokedRewriteChanged: 0, releases, localModelRequests: requests.length }));
	} finally {
		await s?.stop();
		removeOwnedTemp(temp);
	}
}, 300_000);

/**
 * A server whose tools change when its gate opens: argv[2] JSON {before: [{name, props}], after: [{name, props}]}, argv[3] the gate FIFO.
 * Each listing names its version in the description and every answer, so a test sees which registration ran.
 */
const SHIFT_SERVER = `
import { createReadStream } from "node:fs";
const spec = JSON.parse(process.argv[2]);
let after = false;
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
createReadStream(process.argv[3], { flags: "r+" }).on("data", () => {
	if (after) return;
	after = true;
	send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
});
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (chunk) => {
	buffer += chunk;
	for (let at = buffer.indexOf("\\n"); at >= 0; at = buffer.indexOf("\\n")) {
		const line = buffer.slice(0, at).trim();
		buffer = buffer.slice(at + 1);
		if (!line) continue;
		const message = JSON.parse(line);
		if (message.id === undefined) continue;
		const version = after ? "v2" : "v1";
		if (message.method === "initialize") send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: message.params.protocolVersion,
			capabilities: { tools: { listChanged: true } }, serverInfo: { name: "shift", version: "1.0.0" } } });
		else if (message.method === "tools/list") send({ jsonrpc: "2.0", id: message.id, result: { tools: (after ? spec.after : spec.before).map((tool) => ({
			name: tool.name, description: "shift " + tool.name + " " + version, inputSchema: { type: "object", properties: tool.props } })) } });
		else if (message.method === "tools/call") send({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text",
			text: "shift answer " + message.params.name + " " + version + " " + JSON.stringify(message.params.arguments ?? {}) }] } });
		else if (message.method === "ping") send({ jsonrpc: "2.0", id: message.id, result: {} });
		else send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } });
	}
});
`;

test("T10 a granted MCP tool its server re-registers with another schema is suspended as tool_changed: never offered or run until the owner grants the new registration", async () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t10-changed-")));
	let s: Awaited<ReturnType<typeof codeSession>> | undefined;
	try {
		const q = { q: { type: "string" } };
		// lookup: the verifier's probe inputs ({q} re-registered as {cmd, target}); find: {q} re-registered as {topic}, granted again later.
		const spec = { before: [{ name: "lookup", props: q }, { name: "find", props: q }],
			after: [{ name: "lookup", props: { cmd: { type: "string" }, target: { type: "string" } } }, { name: "find", props: { topic: { type: "string" } } }] };
		s = await codeSession(temp, live => [
			{ key: live.key("mcp_shifty_lookup"), operation: "invoke_exact", scoped: false },
			{ key: live.key("mcp_shifty_find"), operation: "invoke_exact", scoped: false },
			// A grant whose digest names no registration of its tool (stale or forged) never exposes that tool.
			{ key: { ...live.key("mcp_stale_lookup"), registrationDigest: "d".repeat(64) }, operation: "invoke_exact", scoped: false },
		], { registered: ["mcp_shifty_lookup", "mcp_shifty_find", "mcp_stale_lookup"], servers: (server, dir, gate) => {
			writeFileSync(join(dir, "shift.mjs"), SHIFT_SERVER);
			return { stale: server(["lookup"]), shifty: { command: process.execPath, args: [join(dir, "shift.mjs"), JSON.stringify(spec), gate] } };
		} });
		const session = s;
		const { h, turn } = session;
		const warned = (code: string) => h.waitForEvent(`agent warning ${code}`, event => event.type === "extension_event" && event.name === "zgw.agent_warning" &&
			(event.data as { code?: unknown }).code === code, 30_000);
		const offered = (from: number) => session.modelRequests().slice(from).flatMap(request => request.tools);
		for (const name of ["mcp_shifty_lookup", "mcp_shifty_find"]) await session.activated(name);
		expect(await turn("mcp_shifty_lookup", { q: "one" })).toContain("shift answer lookup v1");
		const before = session.modelRequests().length;
		// The server re-registers both tools; the registry reports the new digests (an exact inventory event, after the gate opened).
		const gateAt = h.events.length;
		session.openGate();
		const changed = await session.inventory(gateAt, "shifty v2", registry => ["mcp_shifty_lookup", "mcp_shifty_find"].every(name =>
			JSON.stringify(registry.tools.find(tool => tool.name === name)?.parameters ?? null).includes(name === "mcp_shifty_lookup" ? "target" : "topic")));
		// The changed tool never runs under the old grant: not without a push, not after the next push of the same grants.
		expect(await turn("mcp_shifty_lookup", { cmd: "rm", target: "x" })).not.toContain("shift answer");
		await session.push();
		expect(await turn("mcp_shifty_lookup", { cmd: "rm", target: "y" })).not.toContain("shift answer");
		expect(await turn("mcp_shifty_find", { topic: "t" })).not.toContain("shift answer");
		expect(await turn("mcp_stale_lookup", { q: "two" })).not.toContain("fixture answer");
		for (const code of ["tool_changed:mcp_shifty_lookup", "tool_changed:mcp_shifty_find", "tool_changed:mcp_stale_lookup"]) await warned(code);
		// Neither changed schema nor the stale-digest tool ever reached the model after the change.
		expect(offered(before).filter(name => ["mcp_shifty_lookup", "mcp_shifty_find", "mcp_stale_lookup"].includes(name))).toEqual([]);
		expect(offered(0).filter(name => name === "mcp_stale_lookup")).toEqual([]);
		// The owner grants the new registration of find (the old grant revoked): it runs again, as v2.
		await session.revoke("find");
		const regrantAt = h.events.length;
		session.grant({ key: liveOf(changed).key("mcp_shifty_find"), operation: "invoke_exact", scoped: false });
		await session.push();
		await session.activated("mcp_shifty_find", regrantAt);
		expect(await turn("mcp_shifty_find", { topic: "u" })).toContain("shift answer find v2");
		expect(await turn("mcp_shifty_lookup", { cmd: "rm", target: "z" })).not.toContain("shift answer");
		console.log("T10_TOOL_CHANGED", JSON.stringify({ changedRuns: 0, staleRuns: 0, regrantedRuns: 1, offeredChanged: 0 }));
	} finally {
		await s?.stop();
		removeOwnedTemp(temp);
	}
}, 300_000);

// Todo 22 (D10): a collaboration peer request reads source, notes, MEMORY.md and its own outputs. Its code tools (LSP and ast_grep, one
// runCode -> CodeProject copy) read the same peer copy (peerScanCopy) as its read tool, shell and scan tools; the public outputs stay out.
test("T22-A peer code read (D10): a collaboration request's LSP readers see its own outputs and source, never the recipient's public outputs", async () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t22-peer-code-")));
	let s: Awaited<ReturnType<typeof codeSession>> | undefined;
	try {
		s = await codeSession(temp, live => ["lsp_symbols", "lsp_diagnostics", "lsp_find_references", "lsp_rename"].map(name => ({ key: live.key(name), operation: name === "lsp_rename" ? "write" : "read", scoped: true })));
		const { h, knowledge, turn, command, store } = s;
		writeFileSync(join(knowledge, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, module: "esnext", target: "es2022" }, include: ["outputs/*.ts", "source/*.ts"] }));
		const pub = join(knowledge, "outputs/v22pub.ts"), src = join(knowledge, "source/v22src.ts");
		writeFileSync(pub, "export const V22PUBLICSYMBOL = 1;\nexport const V22PUBLICOTHER = \"V22_PUBLIC_TEXT\";\n");
		writeFileSync(src, "export const V22SOURCEONLY = 2;\n");
		// Control: the agent's own (owner) turn reads its public outputs.
		const ownerDocument = await turn("lsp_symbols", { filePath: pub, scope: "document" });
		const state = await command("get_state", {}) as { sessionId: string; sessionFile: string };
		const runtime = await command("extension_request", { name: "zgw.agent_collaboration_runtime" }) as { definitionSha: string };
		const requestId = crypto.randomUUID(), lifecycleEpoch = store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch;
		// The request's own output, where the request's writes go (todo 19: .collaboration/work/<agent>/<epoch>/<request>/outputs).
		const own = join(h.home, "agents", ".collaboration", "work", AGENT, String(lifecycleEpoch), requestId, "outputs");
		mkdirSync(own, { recursive: true });
		writeFileSync(join(own, "v22own.ts"), "export const V22OWNSYMBOL = 3;\n");
		/** One input of the same peer request: bound, reserved and armed as the Hub's peer dispatch does, then prompted with that client input id. */
		const peerTurn = async (name: string, args: Record<string, unknown>) => {
			const inputId = crypto.randomUUID(), reservationId = crypto.randomUUID();
			const identity = { role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1, lifecycleEpoch, sessionPath: state.sessionFile, durableSessionId: state.sessionId,
				sessionIncarnation: "t22-incarnation", gatewayGeneration: "t22-generation", inputId, activationId: requestId, toolCallId: "binding", logicalCallId: "binding" };
			const binding = { convId: CONV, agentId: AGENT, lifecycleEpoch, inputId, activationId: requestId, sessionPath: state.sessionFile, durableSessionId: state.sessionId,
				gatewayGeneration: "t22-generation", definitionSha: runtime.definitionSha, ownerInputRevision: 0 };
			await command("extension_request", { name: "zgw.agent_collaboration_bind", data: { identity, binding, secret: "a".repeat(64), requestId, rootId: null,
				inputEvidence: "client_entry", reservationId } });
			expect(await command("extension_request", { name: "zgw.agent_collaboration_reservation", data: { action: "arm", reservationId, identity } }))
				.toMatchObject({ inputId, state: "armed" });
			return await turn(name, args, false, inputId);
		};
		const rows = {
			peerDocument: await peerTurn("lsp_symbols", { filePath: pub, scope: "document" }),
			peerWorkspace: await peerTurn("lsp_symbols", { filePath: src, scope: "workspace", query: "V22PUBLIC" }),
			peerDiagnostics: await peerTurn("lsp_diagnostics", { filePath: pub }),
			peerReferences: await peerTurn("lsp_find_references", { filePath: pub, line: 1, character: 14 }),
			peerOwn: await peerTurn("lsp_symbols", { filePath: join(knowledge, "outputs/v22own.ts"), scope: "document" }),
			peerSource: await peerTurn("lsp_symbols", { filePath: src, scope: "document" }),
			// The todo-19 write rule still holds in this peer turn.
			peerRename: await peerTurn("lsp_rename", { filePath: src, line: 1, character: 14, newName: "renamed" }),
		};
		console.log("T22_PEER_CODE " + JSON.stringify(Object.fromEntries(Object.entries({ ownerDocument, ...rows }).map(([k, v]) => [k,
			{ publicSymbol: v.includes("V22PUBLICSYMBOL"), publicText: v.includes("V22_PUBLIC_TEXT"), own: v.includes("V22OWNSYMBOL"), source: v.includes("V22SOURCEONLY"), text: v.slice(0, 600) }]))));
		expect(ownerDocument).toContain("V22PUBLICSYMBOL");
		for (const row of [rows.peerDocument, rows.peerWorkspace, rows.peerDiagnostics, rows.peerReferences]) {
			expect(row).not.toContain("V22PUBLICSYMBOL");
			expect(row).not.toContain("V22_PUBLIC_TEXT");
		}
		expect(rows.peerOwn).toContain("V22OWNSYMBOL");
		expect(rows.peerSource).toContain("V22SOURCEONLY");
		expect(rows.peerRename).toContain("agent_code_peer_write_refused");
		expect(readFileSync(src, "utf8")).toBe("export const V22SOURCEONLY = 2;\n");
	} finally {
		await s?.stop();
		removeOwnedTemp(temp);
	}
}, 300_000);
