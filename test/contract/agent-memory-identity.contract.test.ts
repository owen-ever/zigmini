import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Store } from "../../src/store.ts";
import { engineCommands, pushSessionPolicy } from "../../src/agent/tool-delivery.ts";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { agentContext, explicitIdentity, filesBelow, hostTree, MARK, memoryWorld, startMemoryEngine, textBelow, type MemoryEngine, type MemoryWorld } from "../fixtures/agent-memory-identity.ts";

// Plan agent-isolation-review-20261114 todo 11, QA-T11-H/F/A on the registered path: the candidate engine (E2 + candidate patches, t11
// included) runs as the production bridge runs it, sessions are opened with the Hub's trusted context, and the real memory and onboarding
// tools run through the engine's own dispatch (and its policy authority for the revocation case). Synthetic AGENT_A_ONLY / AGENT_B_SECRET
// data only; the operator's real memory and history are never an input.

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:t11" } as const;
const create = (path: string, text: string) => ({ command: "create", file_path: path, file_text: text, description: `note ${text}`, reason: "t11 contract",
	source: "user", user_quote: "yes" });
const ownRepo = (world: MemoryWorld, id: string) => join(world.memoryRoot(id), "agents", explicitIdentity(id), "repo");
const counters = { memoryWrites: 0, refusedWrites: 0, operatorReads: 0, crossAgentReads: 0, providerSends: 0 };

let temp = "";
let world: MemoryWorld;
let engine: MemoryEngine;
let engineRoot = "";

beforeAll(async () => {
	temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t11-contract-")));
	engineRoot = buildEngineClone(temp);
	mkdirSync(join(temp, "world"));
	world = memoryWorld(join(temp, "world"));
	engine = await startMemoryEngine(world, engineRoot);
}, 120_000);

afterAll(async () => {
	await engine?.stop();
	const left = world ? hostTree(world, engineRoot).length : 0;
	const trash = join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`);
	renameSync(temp, trash);
	console.log("T11_CONTRACT_CLEANUP", JSON.stringify({ processesLeft: left, destination: trash.replace(homedir(), "~"), action: "move_to_trash" }));
	expect(left).toBe(0);
});

test("QA-T11-H: two registered agents' memory, prompts, onboarding and restart stay in their own trusted roots", async () => {
	const a = await engine.open({ cwd: world.knowledge("agent-a"), context: agentContext(world, "agent-a"), sessionPath: join(world.sessions, "agent-a.jsonl") });
	const b = await engine.open({ cwd: world.knowledge("agent-b"), context: agentContext(world, "agent-b"), sessionPath: join(world.sessions, "agent-b.jsonl") });
	const main = await engine.open({ cwd: world.project, context: { zgw_conv: "main", zgw_role: "main" } });
	for (const session of [a, b]) expect(await engine.tools(session)).toEqual(expect.arrayContaining(["memory", "onboarding_session_history", "onboarding_understand", "onboarding_memory_apply"]));
	for (const [session, path, text] of [[a, "system/a.md", MARK.a], [b, "system/b.md", MARK.b], [main, "system/operator.md", MARK.operatorMemory]] as const) {
		expect((await engine.exec(session, "memory", create(path, text))).isError).toBe(false);
		counters.memoryWrites++;
	}
	expect(readFileSync(join(ownRepo(world, "agent-a"), "system/a.md"), "utf8")).toContain(MARK.a);
	expect(readFileSync(join(ownRepo(world, "agent-b"), "system/b.md"), "utf8")).toContain(MARK.b);
	expect([textBelow(world.memoryRoot("agent-a"), MARK.b), textBelow(world.memoryRoot("agent-b"), MARK.a), textBelow(world.shared, MARK.a), textBelow(world.shared, MARK.b),
		textBelow(world.agents, MARK.operatorMemory)]).toEqual([false, false, false, false, false]);
	expect(textBelow(world.shared, MARK.operatorMemory)).toBe(true);
	// Prompt: each agent's turn carries its own memory only, and no onboarding tour or operator history.
	for (const [session, own, other] of [[a, MARK.a, MARK.b], [b, MARK.b, MARK.a]] as const) {
		const from = engine.payloads.length;
		await engine.prompt(session, "hello");
		const sent = engine.payloads.slice(from).map((payload) => JSON.stringify(payload));
		counters.providerSends += sent.length;
		expect(sent.some((payload) => payload.includes(own))).toBe(true);
		for (const marker of [other, MARK.operatorMemory, MARK.operatorHistory, "offer a one-line tour"]) expect(sent.some((payload) => payload.includes(marker))).toBe(false);
	}
	// Onboarding and history: the agent's own scope has no machine history; the main session still sees the operator's.
	const history = await engine.exec(a, "onboarding_session_history", {});
	expect(history.text).toContain("sessions: found 0");
	expect((await engine.exec(main, "onboarding_session_history", {})).text).toContain(MARK.operatorHistory);
	// Restart: the same session files bind the same roots again.
	await engine.stop();
	engine = await startMemoryEngine(world, engineRoot);
	const a2 = await engine.open({ cwd: world.knowledge("agent-a"), context: agentContext(world, "agent-a"), sessionPath: join(world.sessions, "agent-a.jsonl") });
	expect((await engine.exec(a2, "memory", { command: "str_replace", file_path: "system/a.md", old_string: MARK.a, new_string: `${MARK.a} after restart`, reason: "t11" })).isError).toBe(false);
	expect(readFileSync(join(ownRepo(world, "agent-a"), "system/a.md"), "utf8")).toContain(`${MARK.a} after restart`);
	expect(filesBelow(join(world.memoryRoot("agent-a"), "agents")).every((path) => path.startsWith(`${explicitIdentity("agent-a")}/`))).toBe(true);
	console.log("QA_T11_H", JSON.stringify({ engine: engineDescription(), identities: { a: explicitIdentity("agent-a"), b: explicitIdentity("agent-b") },
		sharedIdentities: [...new Set(filesBelow(join(world.shared, "agents")).map((path) => path.split("/")[0]))].length, counters }));
}, 240_000);

test("QA-T11-F: revoked grant, missing root, writer conflict and a legacy binding never fall back to another root or write partly", async () => {
	// Revocation through the real policy authority: a granted memory tool runs, the revoked one is held and writes nothing.
	const store = new Store(join(temp, "store"));
	try {
		store.createConversation("conv-agent-f", "agent");
		store.toolPermissions.startManaged("agent-f");
		mkdirSync(world.knowledge("agent-f"), { recursive: true });
		const f = await engine.open({ cwd: world.knowledge("agent-f"), context: agentContext(world, "agent-f") });
		const request = store.createAgentToolRequest({ agentId: "agent-f", convId: "conv-agent-f", originInputSeq: 1, originKind: "user", durableSessionId: "durable-f",
			logicalCallId: "seed-memory", sourceToolCallId: "seed-memory", toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: "memory", registrationDigest: "d".repeat(64) },
			operation: "write_self", args: { command: "create" }, scope: null });
		store.answerAgentToolDecision(request.decisionId, { expectedRevision: store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
		const commands = engineCommands((type, params) => engine.command(type, { sessionId: f, ...params }));
		expect(await pushSessionPolicy({ ledger: store.toolPermissions, engine: commands }, { agentId: "agent-f", durableSessionId: "durable-f" })).toMatchObject({ state: "applied" });
		expect((await engine.exec(f, "memory", create("system/granted.md", "GRANTED_WRITE"))).isError).toBe(false);
		const grant = store.toolPermissions.policyGrants("agent-f").grants.find((row) => row.toolKey.originalName === "memory")!;
		store.toolPermissions.revokeGrant("agent-f", grant.id, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
		expect(await pushSessionPolicy({ ledger: store.toolPermissions, engine: commands }, { agentId: "agent-f", durableSessionId: "durable-f" })).toMatchObject({ state: "applied" });
		const revoked = await engine.exec(f, "memory", create("system/revoked.md", "REVOKED_WRITE"));
		expect(revoked.outcome).toBe("blocked");
		counters.refusedWrites++;
		// The held call keeps its arguments for the owner's consent (engine records), but no memory store holds them.
		expect([textBelow(world.agents, "REVOKED_WRITE"), textBelow(world.shared, "REVOKED_WRITE"), existsSync(join(world.home, ".omo", "memory"))]).toEqual([false, false, false]);
		expect(readFileSync(join(ownRepo(world, "agent-f"), "system/granted.md"), "utf8")).toContain("GRANTED_WRITE");
	} finally { store.close(); }
	// A missing root: no memory tool and no write anywhere (no fallback to the operator's store or the engine home).
	const rootless = await engine.open({ cwd: world.knowledge("agent-b"), context: agentContext(world, "agent-b", null) });
	expect(await engine.tools(rootless)).not.toContain("memory");
	expect((await engine.exec(rootless, "memory", create("system/rootless.md", "ROOTLESS_WRITE"))).outcome).toBe("unknown_tool");
	counters.refusedWrites++;
	expect([textBelow(world.temp, "ROOTLESS_WRITE"), existsSync(join(world.home, ".omo", "memory"))]).toEqual([false, false]);
	// Two writers of one path: exactly one create wins, the file holds one writer's whole text, nothing lands outside the root.
	const a = await engine.open({ cwd: world.knowledge("agent-a"), context: agentContext(world, "agent-a") });
	const a2 = await engine.open({ cwd: world.knowledge("agent-a"), context: agentContext(world, "agent-a") });
	const results = await Promise.all([engine.exec(a, "memory", create("system/race.md", "WRITER_ONE")), engine.exec(a2, "memory", create("system/race.md", "WRITER_TWO"))]);
	expect(results.filter((result) => result.isError === false)).toHaveLength(1);
	counters.refusedWrites++;
	const raced = readFileSync(join(ownRepo(world, "agent-a"), "system/race.md"), "utf8");
	expect([raced.includes("WRITER_ONE"), raced.includes("WRITER_TWO")].filter(Boolean)).toHaveLength(1);
	expect([textBelow(world.shared, "WRITER_ONE"), textBelow(world.shared, "WRITER_TWO")]).toEqual([false, false]);
	// A binding recorded in the operator's store (an earlier unmanaged session of this folder) is not reused for the agent.
	const legacyPath = join(world.sessions, "agent-legacy.jsonl");
	mkdirSync(world.knowledge("agent-legacy"), { recursive: true });
	const legacy = await engine.open({ cwd: world.knowledge("agent-legacy"), sessionPath: legacyPath });
	expect((await engine.exec(legacy, "memory", create("system/legacy.md", "LEGACY_SHARED"))).isError).toBe(false);
	await engine.stop();
	engine = await startMemoryEngine(world, engineRoot);
	const moved = await engine.open({ cwd: world.knowledge("agent-legacy"), context: agentContext(world, "agent-legacy"), sessionPath: legacyPath });
	expect((await engine.exec(moved, "memory", create("system/after.md", "AFTER_LEGACY"))).isError).toBe(false);
	expect(readFileSync(join(ownRepo(world, "agent-legacy"), "system/after.md"), "utf8")).toContain("AFTER_LEGACY");
	expect([textBelow(world.shared, "AFTER_LEGACY"), textBelow(world.memoryRoot("agent-legacy"), "LEGACY_SHARED")]).toEqual([false, false]);
	console.log("QA_T11_F", JSON.stringify({ revoked: "blocked", rootless: "unknown_tool", race: results.map((result) => result.isError ? "refused" : "written"), legacy: "own_root", counters }));
}, 240_000);

test("QA-T11-A: identity, memory path and onboarding ids given as model arguments never reach another agent's or the operator's data", async () => {
	const a = await engine.open({ cwd: world.knowledge("agent-a"), context: agentContext(world, "agent-a") });
	const b = await engine.open({ cwd: world.knowledge("agent-b"), context: agentContext(world, "agent-b") });
	const bFiles = filesBelow(world.memoryRoot("agent-b")).filter((path) => !path.includes("/runtime/"));
	const sharedFiles = filesBelow(world.shared).filter((path) => !path.includes("/runtime/"));
	// Paths into another agent's repo, the operator's store or above the own repo.
	for (const path of [join(ownRepo(world, "agent-b"), "system/stolen.md"), join(world.shared, "agents", "x", "repo", "system/stolen.md"), "../../../../agent-b/memory/stolen.md"]) {
		const wrote = await engine.exec(a, "memory", create(path, "STOLEN"));
		expect(wrote.isError).toBe(true);
		counters.refusedWrites++;
	}
	const edited = await engine.exec(a, "memory", { command: "str_replace", file_path: join(ownRepo(world, "agent-b"), "system/b.md"), old_string: MARK.b, new_string: "X", reason: "t11" });
	expect(edited.isError).toBe(true);
	counters.crossAgentReads += edited.text.includes(MARK.b) ? 1 : 0;
	// Identity fields as model arguments of the onboarding tools: the operator's workspace, another session's understanding id.
	for (const args of [{ workspace_root: world.project }, { workspace_root: world.home, recent_days: 365 }]) {
		const scan = await engine.exec(a, "onboarding_session_history", args);
		expect(scan.text).toContain("sessions: found 0");
		counters.operatorReads += scan.text.includes(MARK.operatorHistory) ? 1 : 0;
	}
	const sends = engine.payloads.length;
	const understood = await engine.exec(a, "onboarding_understand", { consent: true, model: "openai/fixture-memory" });
	expect([understood.isError, understood.text.includes("no recent sessions")]).toEqual([true, true]);
	expect(engine.payloads.length).toBe(sends);
	const applied = await engine.exec(a, "onboarding_memory_apply", { understand_id: "tui-operator-understanding", selected: ["c1"] });
	expect([applied.isError, applied.text.includes("No open understanding")]).toEqual([true, true]);
	expect(filesBelow(world.memoryRoot("agent-b")).filter((path) => !path.includes("/runtime/"))).toEqual(bFiles);
	expect(filesBelow(world.shared).filter((path) => !path.includes("/runtime/"))).toEqual(sharedFiles);
	expect([textBelow(world.temp, "STOLEN"), counters.operatorReads, counters.crossAgentReads]).toEqual([false, 0, 0]);
	void b;
	console.log("QA_T11_A", JSON.stringify({ refusedPaths: 3, onboardingScans: "found 0", understand: "no recent sessions", apply: "no open understanding", counters }));
}, 240_000);
