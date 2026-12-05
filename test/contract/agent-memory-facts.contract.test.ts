import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enginePolicy, withSessionBaseline } from "../../src/agent/tool-delivery.ts";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { agentContext, factsPaths, factsRequests, hostTree, MARK, memoryWorld, startMemoryEngine, type MemoryEngine, type MemoryWorld } from "../fixtures/agent-memory-identity.ts";

// Plan agent-isolation-review-20261114, todos 9 and 11, operator decision 2026-12-04 ("기억 정리 세션": off for registered agents). OMO's
// memory facts run is a background session whose parent id is facts-<runId>, so it inherits no agent authority (no provider fence, no
// allowed-model check). A registered agent session therefore never starts it; main and work sessions keep it. The candidate engine (E2 +
// candidate patches) runs as the production bridge runs it, with the Hub's trusted contexts and a local scripted model.

const VIEW = { agentId: "agent-a", lifecycleEpoch: 1, accessState: "open" as const, authorityEpoch: 1, policyRevision: 1 };
/** Well over the 15 settled turns after which the stock engine sent the first facts request of a registered agent (gfix verifier probe B). */
const AGENT_TURNS = 30;
const MAIN_MARK = "MAIN_FACTS_ONLY", WORK_MARK = "WORK_FACTS_ONLY";

let temp = "";
let world: MemoryWorld;
let engine: MemoryEngine;
let engineRoot = "";

beforeAll(async () => {
	temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-facts-contract-")));
	engineRoot = buildEngineClone(temp);
	mkdirSync(join(temp, "world"));
	world = memoryWorld(join(temp, "world"));
	engine = await startMemoryEngine(world, engineRoot);
}, 120_000);

afterAll(async () => {
	await engine?.stop();
	const left = world ? hostTree(world, engineRoot).length : 0;
	removeOwnedTemp(temp);
	console.log("FACTS_CONTRACT_CLEANUP", JSON.stringify({ processesLeft: left, action: "remove" }));
	expect(left).toBe(0);
});

test("QA-FACTS: registered agent sessions (with and without a pushed policy) start no memory facts run; main and work sessions still do", async () => {
	const facts = factsRequests(engine);
	const managed = await engine.open({ cwd: world.knowledge("agent-a"), context: agentContext(world, "agent-a"), sessionPath: join(world.sessions, "agent-a.jsonl") });
	const policy = await engine.command("zgw.agent_tool_policy", { sessionId: managed, policy: { ...withSessionBaseline(enginePolicy(VIEW, [])), revision: 1 } });
	expect(Object.keys(policy).sort()).toEqual(["grants", "missing", "revision"]);
	const bare = await engine.open({ cwd: world.knowledge("agent-b"), context: agentContext(world, "agent-b"), sessionPath: join(world.sessions, "agent-b.jsonl") });
	for (let turn = 0; turn < AGENT_TURNS; turn++) {
		await engine.prompt(managed, `Please remember: ${MARK.a} likes the colour teal (note ${turn}).`);
		await engine.prompt(bare, `Please remember: ${MARK.b} likes the colour red (note ${turn}).`);
	}
	// Positive controls in the same engine, after every agent turn has settled: each waits for its own facts request (exact signal).
	const main = await engine.open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
	// The operator's memory repo exists before main's first facts run: a run that finds it without its seed commit fails (stock OMO: "your
	// current branch 'main' does not have any commits yet") and leaves that identity's facts queue pending, so work would get no request.
	expect((await engine.exec(main, "memory", { command: "create", file_path: "system/operator.md", file_text: "operator memory seed", description: "operator note",
		reason: "facts contract", source: "user", user_quote: "yes" })).isError).toBe(false);
	const mainTurns = await facts.driveUntil(MAIN_MARK, (turn) => engine.prompt(main, `Please remember: ${MAIN_MARK} likes the colour green (note ${turn}).`));
	const work = await engine.open({ cwd: world.project, context: { zgw_role: "work", zgw_work: "work-facts", zgw_conv: "main" } });
	const workTurns = await facts.driveUntil(WORK_MARK, (turn) => engine.prompt(work, `Please remember: ${WORK_MARK} likes the colour blue (note ${turn}).`));
	// One more turn of each agent after the controls: a facts run they started would have been launched by now.
	await engine.prompt(managed, `Please remember: ${MARK.a} once more.`);
	await engine.prompt(bare, `Please remember: ${MARK.b} once more.`);
	const result = {
		engine: engineDescription(), mainTurns, workTurns, factsRequests: facts.seen.length,
		agentFactsRequests: facts.seen.filter((text) => text.includes(MARK.a) || text.includes(MARK.b)).length,
		agentFactsPaths: [...factsPaths(world.memoryRoot("agent-a")), ...factsPaths(world.memoryRoot("agent-b"))],
		sharedFactsPaths: factsPaths(world.shared).length,
	};
	console.log("QA_FACTS", JSON.stringify(result));
	expect([result.agentFactsRequests, result.agentFactsPaths]).toEqual([0, []]);
	expect(result.sharedFactsPaths).toBeGreaterThan(0);
}, 600_000);
