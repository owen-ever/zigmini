/**
 * Agent isolation todo 6: one fixture start in its own process, for a refusal that opens an engine (an unsupported capability is
 * found only after the first open). The engine's extension importer and its prepared-module cache are process-wide, so a second
 * engine in a test process would write into the first fixture's folder after its teardown (test/fixtures/isolated-contract.ts has
 * the module-graph side of the same rule). argv[2] is `{ prefix, options }`; the last stdout line is the outcome as JSON.
 */
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fixtureRootPrefix, startAgentToolEngine, type AgentToolEngineOptions } from "./agent-tool-engine.ts";

const { prefix, options } = JSON.parse(process.argv[2] ?? "{}") as { prefix: string; options: AgentToolEngineOptions };
const env = JSON.stringify({ ...process.env }), cwd = process.cwd(), realFetch = globalThis.fetch;
const outcome = await startAgentToolEngine(prefix, options).then(async (started) => { await started.dispose(null); return "started"; },
	(error: unknown) => (error instanceof Error ? error.message : String(error)));
console.log(`AGENT_TOOL_REFUSAL ${JSON.stringify({ outcome, left: readdirSync(tmpdir()).filter((name) => name.startsWith(fixtureRootPrefix(prefix))).length,
	restored: JSON.stringify({ ...process.env }) === env && process.cwd() === cwd && globalThis.fetch === realFetch })}`);
