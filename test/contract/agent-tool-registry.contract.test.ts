import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, watch, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { awaitExits } from "../../host/omo-bridge/agent-execution.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import { verifyPinnedEngine } from "../fixtures/contract-engine.ts";
import REGISTRY from "../unit/agent-isolation-t01.registry.json";

// Plan agent-isolation-review-20261114 todo 1: every tool the real engine (E2, OMO 5.1.79) registers maps to exactly one catalog route
// through registrationOf. An APFS clone of the engine (manifest hashes verified) runs in an isolated home with no auth, so no
// model is called. A -e extension dumps AgentSession.getAllTools() on session_start and on every MCP inventory change, with
// the dispatch identity the engine attaches to the authority call (agent-session.js _agentToolSource). context7 and grep_app
// are local stdio fixtures under the bundled server names (no network); _ast_grep is the bundled local server.

const REAL_HOME = homedir();
const WAIT_MS = 60_000;
const FIXTURE_SERVERS = { context7: ["query-docs", "resolve-library-id"], grep_app: ["searchGitHub"] };
const MCP_NAMES = REGISTRY.tools.filter((row) => "identity" in row).map((row) => row.name).sort();

/** AGENT_TOOL_ENGINE_SOURCE, else the engine of the contract run's omo (ZGW_OMO_BIN is <root>/node_modules/.bin/omo). */
function engineSource(): string {
	if (process.env.AGENT_TOOL_ENGINE_SOURCE) return process.env.AGENT_TOOL_ENGINE_SOURCE;
	if (process.env.ZGW_OMO_BIN) return resolve(dirname(process.env.ZGW_OMO_BIN), "../..");
	throw new Error("agent_tool_registry_engine_missing: set AGENT_TOOL_ENGINE_SOURCE or ZGW_OMO_BIN");
}

const MCP_SERVER = `
const tools = JSON.parse(process.argv[2]);
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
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
			capabilities: { tools: { listChanged: false } }, serverInfo: { name: "fixture", version: "1.0.0" } } });
		else if (message.method === "tools/list") send({ jsonrpc: "2.0", id: message.id, result: { tools: tools.map((name) => ({ name,
			description: "fixture " + name, inputSchema: { type: "object", properties: { q: { type: "string" } } }, annotations: { readOnlyHint: true } })) } });
		else if (message.method === "ping") send({ jsonrpc: "2.0", id: message.id, result: {} });
		else send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } });
	}
});
`;

// The engine imports extension files under its own module namespace, so the dump reaches the engine's dispatch identity
// registry with a native require of the engine's own module file.
// The dispatch identities come the way the gateway reads them (host/omo-bridge/agent-control.ts): the engine publishes its lookups.
const DUMP_EXTENSION = `
import { appendFileSync } from "node:fs";
const getDispatchIdentity = (parameters, input) => [...globalThis[Symbol.for("zgw.toolDispatchIdentity")] ?? []].map((lookup) => lookup(parameters, input)).find((found) => found !== undefined);
export default function (pi) {
	pi.registerTool({ name: "t01_probe", label: "probe", description: "probe", parameters: { type: "object", properties: {} }, async execute() { return { content: [] }; } });
	const dump = (why) => appendFileSync(process.env.T01_DUMP_FILE, JSON.stringify({ why, tools: pi.getAllTools().map((tool) => ({ keys: Object.keys(tool),
		name: tool.name, label: tool.label, exposure: tool.exposure, sourceInfo: tool.sourceInfo, parameters: tool.parameters, description: tool.description,
		operation: getDispatchIdentity(tool.parameters, {})?.operation ?? null })) }) + "\\n");
	pi.on("session_start", () => dump("session_start"));
	pi.events.on("senpi.rpc.mcp_inventory.changed", () => dump("mcp_inventory"));
}
`;

interface Dumped { keys: string[]; name: string; label: string; exposure: string; sourceInfo: Record<string, string>; parameters: unknown; description: string; operation: string | null }
interface Dump { why: string; tools: Dumped[] }

test("every tool the real engine E2 registers maps to exactly one catalog route through registrationOf", async () => {
	const source = engineSource();
	const temp = mkdtempSync(join(tmpdir(), "zgw-agent-tool-registry-"));
	let child: ReturnType<typeof Bun.spawn> | undefined;
	try {
		for (const dir of ["home", "agent", "sessions", "work", "ext"]) mkdirSync(join(temp, dir));
		const engine = join(temp, "engine");
		const copy = Bun.spawnSync(["cp", "-cR", source, engine]);
		expect(copy.exitCode).toBe(0);
		verifyPinnedEngine(engine);
		const real = realpathSync(engine);
		const ext = join(temp, "ext");
		writeFileSync(join(ext, "mcp-server.mjs"), MCP_SERVER);
		writeFileSync(join(ext, "dump.mjs"), DUMP_EXTENSION);
		writeFileSync(join(temp, "agent/mcp.json"), JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(FIXTURE_SERVERS).map(([name, tools]) =>
			[name, { command: process.execPath, args: [join(ext, "mcp-server.mjs"), JSON.stringify(tools)] }])) }));
		writeFileSync(join(temp, "agent/settings.json"), JSON.stringify({ snapshot: false }));
		const dumpFile = join(ext, "dump.jsonl");

		// Subscribe before the engine starts: resolve once a complete dump line holds every audited MCP registration.
		const records: Dump[] = [];
		const complete = Promise.withResolvers<void>();
		let read = 0;
		const watcher = watch(ext, () => {
			let text: string;
			try { text = readFileSync(dumpFile, "utf8"); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
			const end = text.lastIndexOf("\n");
			for (const line of text.slice(read, end + 1).split("\n").filter(Boolean)) records.push(JSON.parse(line));
			read = end + 1;
			const names = new Set(records.at(-1)?.tools.map((tool) => tool.name));
			if (records.some((record) => record.why === "session_start") && MCP_NAMES.every((name) => names.has(name))) complete.resolve();
		});
		child = Bun.spawn([process.execPath, join(engine, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--session-dir", join(temp, "sessions"), "-e", join(ext, "dump.mjs")], {
			cwd: join(temp, "work"), stdin: "pipe", stdout: "ignore", stderr: "pipe",
			env: { HOME: join(temp, "home"), PATH: process.env.PATH ?? "", TMPDIR: tmpdir(), LANG: "en_US.UTF-8", OMO_CODING_AGENT_DIR: join(temp, "agent"),
				SENPI_CODING_AGENT_DIR: join(temp, "agent"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1", T01_DUMP_FILE: dumpFile },
		});
		const stderr = new Response(child.stderr as ReadableStream).text();
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([complete.promise,
				child.exited.then(async (code) => { throw new Error(`engine_exited:${code}:${(await stderr).slice(-800)}`); }),
				new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout:registry_dump:${records.length}`)), WAIT_MS); })]);
		} finally {
			clearTimeout(timer);
			watcher.close();
			child.kill("SIGTERM");
			await child.exited;
		}

		// The host runs from a copy of the engine in its agent folder.
		const norm = (value: string) => value.replace(real, "<engine>").replace(/^.*\/agent\/runtime\/[^/]+\//, "<engine>/").replace(ext, "<extension>");
		const sourceOf = (tool: Dumped) => Object.fromEntries(Object.entries(tool.sourceInfo).map(([key, value]) => [key, norm(value)]));
		const final = records.at(-1)!.tools;
		const started = records.find((record) => record.why === "session_start")!.tools;
		// The ToolInfo shape: exactly the getAllTools keys (namespace and annotations only when a definition sets them), in order. The
		// display-only keys (renderCall, renderResult, evalOnly; no gateway reader) are accepted only where the registry lists them for that tool.
		const displayOf = (name: string): readonly string[] => REGISTRY.tools.find((row) => row.name === name)?.displayKeys ?? [];
		for (const tool of [...started, ...final]) expect(tool.keys.filter((key) => key !== "namespace" && key !== "annotations"))
			.toEqual(REGISTRY.keyOrder.filter((key) => REGISTRY.keys.includes(key) || (REGISTRY.displayKeys.includes(key) && displayOf(tool.name).includes(key))));
		// The fixture the unit guards use is this registry: same names, labels, exposure, sources and dispatch identities.
		const probe = final.find((tool) => tool.name === "t01_probe")!;
		const live = final.filter((tool) => tool !== probe).map((tool) => {
			const display = tool.keys.filter((key) => REGISTRY.displayKeys.includes(key));
			return { name: tool.name, label: tool.label, exposure: tool.exposure, sourceInfo: sourceOf(tool),
				...(tool.operation === null ? {} : { identity: { operation: tool.operation } }), ...(display.length === 0 ? {} : { displayKeys: display }) };
		});
		const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
		expect(live.sort(byName)).toEqual([...REGISTRY.tools].sort(byName) as unknown as typeof live);
		expect(sourceOf(probe)).toEqual(REGISTRY.cliExtension);
		for (const [server, tools] of Object.entries(FIXTURE_SERVERS))
			for (const tool of tools) expect(final.find((entry) => entry.name === `mcp_${server}_${tool}`)!.description).toBe(`fixture ${tool}`);

		const contract = catalog.toolContract();
		const routed: Record<string, string> = {};
		for (const tool of final.filter((entry) => entry !== probe)) {
			const info = { name: tool.name, parameters: tool.parameters, sourceInfo: tool.sourceInfo, ...(tool.operation === null ? {} : { identity: { operation: tool.operation } }) };
			const d = catalog.describeTool(catalog.registrationOf(info));
			const rows = contract.filter((row) => row.sourceKind === d.key.sourceKind && row.ownerId === d.key.ownerId && row.originalName === d.key.originalName);
			expect({ name: tool.name, opaque: d.opaque, rows: rows.length }).toEqual({ name: tool.name, opaque: false, rows: 1 });
			routed[tool.name] = `${d.key.sourceKind}/${d.key.ownerId}/${d.key.originalName}:${rows[0]!.route}`;
			if (tool.sourceInfo.path === catalog.MCP_EXTENSION_PATH && tool.operation !== null) {
				// Without the engine's dispatch identity the same registration is not resolved: opaque under the harness.
				const bare = catalog.describeTool(catalog.registrationOf({ name: tool.name, parameters: tool.parameters, sourceInfo: tool.sourceInfo }));
				expect([bare.key.sourceKind, bare.opaque]).toEqual(["builtin", true]);
			}
		}
		const mcpRoutes = MCP_NAMES.map((name) => routed[name]);
		expect(mcpRoutes).toEqual(["mcp/_ast_grep/rewrite:adapter", "mcp/_ast_grep/scan:adapter", "mcp/_ast_grep/search:adapter", "mcp/context7/query-docs:adapter",
			"mcp/context7/resolve-library-id:adapter", "mcp/grep_app/searchGitHub:adapter"]);
		// Operator decision 2026-11-21 (command_seq 64): the new thread_close and thread_archive route to their adapter (ready since todo 16,
		// owned threads only), js_kernel_guard is prohibited by role, and the audited tools 5.1.79 no longer registers stay "not provided".
		expect(["thread_close", "thread_archive", "js_kernel_guard"].map((name) => routed[name])).toEqual(["builtin/engine/thread_close:adapter",
			"builtin/engine/thread_archive:adapter", "builtin/engine/js_kernel_guard:role_only"]);
		expect(contract.filter((row) => row.name === "thread_close" || row.name === "thread_archive").map((row) => row.adapterReady)).toEqual([true, true]);
		expect(catalog.NOT_PROVIDED_TOOLS.filter((name) => final.some((tool) => tool.name === name))).toEqual([]);
		for (const name of catalog.NOT_PROVIDED_TOOLS)
			expect(contract.find((row) => row.name === name)).toMatchObject({ availability: "not_provided", route: "not_grantable", adapterReady: false });
		// A -e file registers as cli/temporary with its own path: the gateway's bridge folder is the gateway, any other folder an extension.
		const probeKey = catalog.registrationOf({ name: probe.name, parameters: probe.parameters, sourceInfo: probe.sourceInfo });
		expect([probeKey.sourceKind, probeKey.ownerId]).toEqual(["extension", "cli:dump.mjs"]);
		const bridged = catalog.registrationOf({ name: "zgw_tool_status", parameters: {}, sourceInfo: { ...probe.sourceInfo, path: join(catalog.GATEWAY_EXTENSION_DIR, "agent-control.ts") } });
		expect([bridged.sourceKind, catalog.describeTool(bridged).bootstrap]).toEqual(["gateway", true]);
		console.log("AGENT_TOOL_REGISTRY", JSON.stringify({ engine: source.replace(REAL_HOME, "~"), dumps: records.length,
			sessionStartTools: started.length, registered: live.length, mcp: MCP_NAMES.length, opaque: 0, routes: Object.fromEntries(Object.entries(Object.values(routed)
				.reduce<Record<string, number>>((count, entry) => ({ ...count, [entry.split(":").at(-1)!]: (count[entry.split(":").at(-1)!] ?? 0) + 1 }), {}))) }));
	} finally {
		if (child && child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await child.exited; }
		const owned = () => Bun.spawnSync(["ps", "-axo", "pid=,command="]).stdout.toString().split("\n").filter((line) => line.includes(temp));
		// What the engine started may end a moment after it, so its exit is awaited by the kernel's exit event (bounded). A process that stays is
		// in the second list.
		awaitExits(owned().map((line) => Number(line.trim().split(/\s+/)[0])), 10);
		const left = owned();
		removeOwnedTemp(temp);
		console.log("AGENT_TOOL_REGISTRY_CLEANUP", JSON.stringify({ processesLeft: left.length, action: "remove" }));
		expect(left).toEqual([]);
	}
}, 120_000);
