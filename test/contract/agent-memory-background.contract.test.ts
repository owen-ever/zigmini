import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enginePolicy, withSessionBaseline } from "../../src/agent/tool-delivery.ts";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { agentContext, filesBelow, hostTree, MARK, memoryWorld, personaRequests, QUICK_MODEL, startMemoryEngine, type MemoryEngine, type MemoryWorld,
	type PersonaRequest } from "../fixtures/agent-memory-identity.ts";

// Plan agent-isolation-review-20261114, todos 9 and 11, operator decision 2026-12-05 (question 1, answer "(가)"): until a separate memory
// worker exists, OMO's automatic background memory is off for registered-agent sessions. Reflection and dream run as a separate `-p`
// process with bash and edit on the quick category's model, outside the agent's provider fence and allowed models; a registered agent
// session never starts one (automatic, manual, or an old queued run). Main and work sessions keep both. The kibitzer is not changed: for a
// managed agent it still runs, held to the agent's own model. The candidate engine runs as the production bridge runs it, with the Hub's
// trusted contexts and a local scripted model.

const VIEW = { agentId: "agent-a", lifecycleEpoch: 1, accessState: "open" as const, authorityEpoch: 1, policyRevision: 1 };
/** Reflection's step trigger in this world (stock default 25), so the agent turns below pass it several times. */
const STEP_COUNT = 4;
const AGENT_TURNS = 12;
const CONTROL_TURNS = 30;
const TOPIC = "BG_ZEBRA_STRIPE", MAIN_MARK = "MAIN_REFLECT_ONLY", WORK_MARK = "WORK_REFLECT_ONLY";
const DREAM_NOTICE = /dream/i, REFLECT_NOTICE = /reflection/i;
/** The commands' answers in an agent session: no dream session, and the reflection store reserves nothing. */
const NO_DREAM = "dreaming is not available without a bound memory session", NO_REFLECTION = "error: reflection reservation rejected";
/** State of a reflection or dream run: reservations, run ledgers, run worktrees, and the run sessions. */
const RUN_PATH = /(^|\/)(reflection|worktrees|reflection-sessions|dream)(\/|$)/;
/** A reserved run starts when the host is idle, so a control's request can lag its reservation (bounded, exact signal). */
const LAUNCH_WAIT_MS = 240_000;

let temp = "";
let world: MemoryWorld;
let engine: MemoryEngine;
let engineRoot = "";

beforeAll(async () => {
	temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-bg-contract-")));
	engineRoot = buildEngineClone(temp);
	mkdirSync(join(temp, "world"));
	world = memoryWorld(join(temp, "world"));
	// The operator's OMO config: reflection and dream on the quick category, which names a model no session uses (exact attribution);
	// the kibitzer on a category that names the agents' own session model.
	mkdirSync(join(world.home, ".omo"), { recursive: true });
	writeFileSync(join(world.home, ".omo", "omo.json"), JSON.stringify({
		categories: { quick: { model: `openai/${QUICK_MODEL}` }, "agent-own": { model: "openai/fixture-memory" } },
		memory: { reflection: { trigger: { step_count: STEP_COUNT } }, recall: { category: "agent-own" } },
	}));
	engine = await startMemoryEngine(world, engineRoot);
}, 120_000);

afterAll(async () => {
	await engine?.stop();
	const left = world ? hostTree(world, engineRoot).length : 0;
	removeOwnedTemp(temp);
	console.log("BACKGROUND_CONTRACT_CLEANUP", JSON.stringify({ processesLeft: left, action: "remove" }));
	expect(left).toBe(0);
});

const note = (text: string) => ({ command: "create", file_path: "system/zebra.md", file_text: `${TOPIC} ${text} keeps a zebra named Stripe.`, description: "zebra note",
	reason: "background contract", source: "user", user_quote: "yes" });

/** Turns until a request matching `match` arrives after this call started (at most CONTROL_TURNS), then a bounded wait for it. */
async function driveUntil(requests: ReturnType<typeof personaRequests>, label: string, match: (request: PersonaRequest) => boolean, turn: (index: number) => Promise<void>) {
	const from = requests.seen.length;
	const fresh = (request: PersonaRequest) => requests.seen.indexOf(request) >= from && match(request);
	let turns = 0;
	for (; turns < CONTROL_TURNS && !requests.seen.some(fresh); turns++) await turn(turns);
	await requests.waitFor(label, fresh, LAUNCH_WAIT_MS);
	return turns;
}

test("QA-BACKGROUND: registered agent sessions start no memory reflection or dream run; main and work sessions still do; the managed agent's kibitzer stays on its own model", async () => {
	const requests = personaRequests(engine);
	const roots = [world.memoryRoot("agent-a"), world.memoryRoot("agent-b")];
	const ofAgent = (request: PersonaRequest) => roots.some((root) => request.text.includes(root)) || request.text.includes(MARK.a) || request.text.includes(MARK.b);
	const managed = await engine.open({ cwd: world.knowledge("agent-a"), context: agentContext(world, "agent-a"), sessionPath: join(world.sessions, "agent-a.jsonl") });
	expect((await engine.exec(managed, "memory", note(MARK.a))).isError).toBe(false);
	const policy = await engine.command("zgw.agent_tool_policy", { sessionId: managed, policy: { ...withSessionBaseline(enginePolicy(VIEW, [])), revision: 1 } });
	expect(Object.keys(policy).sort()).toEqual(["grants", "missing", "revision"]);
	const bare = await engine.open({ cwd: world.knowledge("agent-b"), context: agentContext(world, "agent-b"), sessionPath: join(world.sessions, "agent-b.jsonl") });
	expect((await engine.exec(bare, "memory", note(MARK.b))).isError).toBe(false);
	const agentTurn = (turn: number | string) => Promise.all([
		engine.prompt(managed, `Please remember: ${MARK.a} likes teal; how is the zebra ${TOPIC}? (note ${turn})`),
		engine.prompt(bare, `Please remember: ${MARK.b} likes red; how is the zebra ${TOPIC}? (note ${turn})`),
	]);
	for (let turn = 0; turn < 2; turn++) await agentTurn(turn);
	// Manual dream and manual reflection: the commands the operator could type in an agent conversation (deterministic triggers).
	const notices = {
		dream: [await engine.slash(managed, "/dream", DREAM_NOTICE), await engine.slash(bare, "/dream", DREAM_NOTICE)],
		reflect: [await engine.slash(managed, "/reflect", REFLECT_NOTICE), await engine.slash(bare, "/reflect", REFLECT_NOTICE)],
	};
	for (let turn = 2; turn < AGENT_TURNS; turn++) await agentTurn(turn);
	// Positive controls in the same engine after the agent turns, each on its own exact signal: main reaches a manual dream and a step
	// reflection, work a step reflection.
	const main = await engine.open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
	// The operator's memory repo exists before main's first run: a run that has to create it races the other memory writers on the seed
	// commit (stock OMO: "initialize local memory failed: nothing to commit"), and the run is then abandoned without a request.
	expect((await engine.exec(main, "memory", note(MAIN_MARK))).isError).toBe(false);
	for (let turn = 0; turn < 2; turn++) await engine.prompt(main, `Please remember: ${MAIN_MARK} likes green (note ${turn}).`);
	const mainDreamNotice = await engine.slash(main, "/dream", DREAM_NOTICE);
	await requests.waitFor("main-dream", (request) => request.persona === "dream" && request.text.includes(world.shared), LAUNCH_WAIT_MS);
	// A reflection request does not carry the conversation inline; main and work share the operator's root and run one after the other.
	const sharedReflection = (request: PersonaRequest) => request.persona === "reflection" && request.text.includes(world.shared);
	const mainTurns = await driveUntil(requests, "main-reflection", sharedReflection, (turn) => engine.prompt(main, `Please remember: ${MAIN_MARK} likes green (more ${turn}).`));
	const work = await engine.open({ cwd: world.project, context: { zgw_role: "work", zgw_work: "work-reflect", zgw_conv: "main" } });
	const workTurns = await driveUntil(requests, "work-reflection", sharedReflection, (turn) => engine.prompt(work, `Please remember: ${WORK_MARK} likes blue (note ${turn}).`));
	// The managed agent's kibitzer (unchanged): sent with its conversation, on its own model.
	const managedKibitzer = (request: PersonaRequest) => request.persona === "kibitzer" && request.text.includes(MARK.a);
	const kibitzerTurns = requests.seen.some(managedKibitzer) ? 0
		: await driveUntil(requests, "managed-kibitzer", managedKibitzer, (turn) => agentTurn(`kibitzer ${turn}`).then(() => {}));
	// One more turn of each agent after every control: a run they started would have been launched by now.
	await agentTurn("final");
	const of = (persona: string) => requests.seen.filter((request) => request.persona === persona);
	const result = {
		engine: engineDescription(), notices, mainDreamNotice, mainTurns, workTurns, kibitzerTurns,
		agentReflection: of("reflection").filter(ofAgent).length, agentDream: of("dream").filter(ofAgent).length,
		controlReflection: of("reflection").filter((request) => !ofAgent(request)).length, controlDream: of("dream").filter((request) => !ofAgent(request)).length,
		reflectionModels: [...new Set(of("reflection").map((request) => request.model))],
		managedKibitzerModels: [...new Set(requests.seen.filter(managedKibitzer).map((request) => request.model))],
		agentRunPaths: roots.flatMap((root) => filesBelow(root).filter((path) => RUN_PATH.test(path))),
		sharedRunPaths: filesBelow(world.shared).filter((path) => RUN_PATH.test(path)).length,
	};
	console.log("QA_BACKGROUND", JSON.stringify(result).replaceAll(world.temp, "<world>"));
	expect([result.agentReflection, result.agentDream, result.agentRunPaths]).toEqual([0, 0, []]);
	expect(notices).toEqual({ dream: [NO_DREAM, NO_DREAM], reflect: [NO_REFLECTION, NO_REFLECTION] });
	expect(mainDreamNotice).toMatch(/^dream (run \S+ reserved|request queued)/);
	expect(result.reflectionModels).toEqual([QUICK_MODEL]);
	expect(result.managedKibitzerModels).toEqual(["fixture-memory"]);
	expect(result.sharedRunPaths).toBeGreaterThan(0);
}, 900_000);
