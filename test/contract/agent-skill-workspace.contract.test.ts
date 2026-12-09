import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";
import { FAKE_MODEL, FAKE_PROVIDER } from "./harness.ts";

// Plan agent-isolation-review-20261114 todo 19 through the real bridge (test/contract/harness.ts, the production extension placement),
// the real Hub and the candidate engine: a registered agent's skills run in the host-issued skill workspace. The ulw-plan scaffold runs
// as a package script in a restricted launch whose working folder is the workspace, the native plan gate takes the plan written there,
// the plan-reviewer child reads it and cannot write, a resumed session gets the same workspace and bytes, and a QuickJS cell imports the
// approved DAG SDK and feeds a research report. Everything outside the binding is refused without a fallback. Scripted inference only.
setDefaultTimeout(600_000);
const WAIT_MS = 180_000;
const WORKER = "t19-worker";
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const SKILL = "t19-skill";
const EMIT = "import { writeFileSync } from \"node:fs\";\nwriteFileSync(process.argv[2], \"T19_EMIT\\n\");\nprocess.exit(Number(process.argv[3] ?? 0));\n";
const SKILL_BODY = `---\nname: ${SKILL}\ndescription: t19 fixture skill\n---\nT19-SKILL-BODY. Run [the emitter](scripts/emit.mjs) or [the absent one](scripts/missing.mjs).\n`;
const definition = (actor: string, skills: readonly string[], targets: readonly string[] = []) =>
	`---\nname: T19 ${actor}\ndescription: t19 skill workspace fixture\nrules: {gateway: false, install: false}\nskills: ${JSON.stringify(skills)}\n` +
	`collaboration:\n  targets: ${JSON.stringify(targets)}\n---\nACTOR_MARK=${actor}\n`;
/** A registered agent runs shells inside an eval cell (tool.bash), as the engine tells it ("Tool bash not found ... inside an eval cell"). */
const shell = (command: string) => ({ name: "eval", arguments: { language: "js", summary: "t19 shell",
	code: `const r = await tool.bash({ command: ${JSON.stringify(command)} }); print(JSON.stringify(r).slice(0, 4000));` } });
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const evidence: Record<string, unknown>[] = [];
// A local TLS-less listener stands in for any network service: a connection to it means a process reached the host network.
let listenerHits = 0;
const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { open() { listenerHits += 1; }, data() {} } });

let temp = "";
let rig: Awaited<ReturnType<typeof gapsRig>>;
let agentHome = "";
const agents: Record<string, { id: string; conv: string }> = {};
const knowledge = (actor: string) => join(rig.h.home, "agents", agents[actor]!.id, "knowledge");

/** The owner allows one call of each tool for the agent (the Store's real card and answer, as the todo 18 Hub contract grants). */
function grant(actor: string, tools: readonly string[]): void {
	const { id, conv } = agents[actor]!;
	const hello = rig.store.appendEvent(conv, "message.user", { text: `Q0T19_GRANT_${actor}` }).seq;
	for (const tool of tools) {
		const request = rig.store.createAgentToolRequest({ agentId: id, convId: conv, originInputSeq: hello, originKind: "user", durableSessionId: `t19-${actor}-${tool}`,
			logicalCallId: `agent-op:t19-${actor}-${tool}`, sourceToolCallId: `t19-${actor}-${tool}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: tool,
				registrationDigest: "d".repeat(64) }, operation: tool === "task" || tool === "workflow" ? "control_owned" : tool === "read" ? "read" : tool === "write" ? "write" : "execute",
			args: null, scope: null });
		rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	}
}
/** One owner turn of `actor`: the scripted steps run, the last one is a text, and the Hub's turn closes. Returns that turn's observations. */
async function turn(actor: string, text: string, steps: number) {
	const phase = text.split(" ")[0]!, conv = agents[actor]!.conv;
	const mine = async () => (await rig.observations()).filter((o) => o.actor === actor && o.phase === phase);
	const before = (await mine()).length, fromEvents = rig.h.events.length, fromPrompts = rig.prompts.length;
	await rig.owner(conv, text);
	await rig.waitUntil(`${actor} ${phase} prompt sent`, () => rig.prompts.length > fromPrompts, WAIT_MS);
	const session = rig.prompts[fromPrompts]!.sessionId;
	await rig.waitUntil(`${actor} ${phase} turn ended`, () => rig.store.mainTurn(conv) === null &&
		rig.h.events.slice(fromEvents).some((e) => e.type === "agent_end" && e.sessionId === session), WAIT_MS);
	await rig.settle();
	const seen = (await mine()).slice(before);
	// A DAG run's completion notice may wake the same turn once more after its last scripted step (answered "IDLE").
	if (seen.length < steps || seen.length > steps + 1) throw new Error(`t19 turn ${actor} ${phase}: ${seen.length} of ${steps} model requests; ${JSON.stringify(results(seen))}`);
	return seen;
}
const results = (rows: readonly { toolResults: readonly string[] }[]) => rows.map((row) => row.toolResults.join(" ").replaceAll(rig.h.home, "<fixture>"));
async function skills(actor: string): Promise<{ workspace?: { runId?: string; path?: string; state?: string } } & Record<string, unknown>> {
	const sessionId = await rig.sessionId(agents[actor]!.conv);
	return await rig.native("extension_request", { sessionId, name: "zgw.agent_skills", data: {} });
}
const files = (root: string): string[] => existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
	.map((e) => join(e.parentPath, e.name).slice(root.length + 1)).sort() : [];

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "t19-engine-"));
	mkdirSync(join(temp, "tmp"));
	rig = await gapsRig("t19", undefined, {
		// Restricted launch roots stay in this test's folder and go to the tests' trash stand-in (bug 450), never the real Trash.
		env: { TMPDIR: join(temp, "tmp"), ...testTrashEnv(join(temp, "trash")), SENPI_CODEMODE_FOREGROUND_SECONDS: "150" },
		omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true,
		omoConfig: { categories: { [WORKER]: { model: `${FAKE_PROVIDER}/${FAKE_MODEL}` } }, agents: { "plan-reviewer": { model: `${FAKE_PROVIDER}/${FAKE_MODEL}` } },
			task: { default_execution_mode: "in-process" } },
		agentFiles: { [`skills/${SKILL}/SKILL.md`]: SKILL_BODY, [`skills/${SKILL}/scripts/emit.mjs`]: EMIT },
	});
	agentHome = join(dirname(rig.h.home), "home");
	console.log(`T19_CONTRACT_ENGINE ${engineDescription()}`);
	for (const [actor, list] of [["B", ["ulw-plan", "ulw-research", "dag-library", SKILL]], ["C", []], ["D", ["ulw-plan"]], ["E", [SKILL]]] as const) {
		const id = rig.files.create(definition(actor, list));
		rig.store.toolPermissions.startManaged(id);
		agents[actor] = { id, conv: rig.hub().createConversation(`T19 ${actor}`, id).id };
	}
	// R asks B (a collaboration request); the owner allows R's request tool once, as the todo 18 Hub contract does.
	const r = rig.files.create(definition("R", [], [agents.B!.id]));
	rig.store.toolPermissions.startManaged(r);
	agents.R = { id: r, conv: rig.hub().createConversation("T19 R", r).id };
	const hello = rig.store.appendEvent(agents.R.conv, "message.user", { text: "Q0T19_R_GRANT" }).seq;
	const request = rig.store.createAgentToolRequest({ agentId: r, convId: agents.R.conv, originInputSeq: hello, originKind: "user", durableSessionId: "t19-r-request",
		logicalCallId: "agent-op:t19-r-request", sourceToolCallId: "t19-r-request", toolKey: { sourceKind: "extension", ownerId: "omo", originalName: "zgw_agent_request",
			registrationDigest: "0".repeat(64) }, operation: "call", args: null, scope: null });
	rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
		mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	// The scan tools are granted too: the D10 case runs B's grep, find and ls in a request turn.
	grant("B", ["read", "write", "bash", "eval", "task", "workflow", "grep", "find", "ls"]);
	grant("C", ["read", "write"]);
	grant("D", ["read", "write"]);
	grant("E", ["read", "write", "bash", "eval"]);
	await rig.connect();
}, 600_000);

afterAll(async () => {
	console.log("T19_CONTRACT_EVIDENCE", JSON.stringify(evidence).replaceAll(rig?.h.home ?? "<none>", "<fixture>"));
	listener.stop(true);
	try { await rig?.stop(); } finally { if (temp) removeOwnedTemp(temp); }
}, 300_000);

test("T19-H ulw-plan: scaffold script in the workspace, native plan gate, read-only reviewer, resume keeps the workspace and bytes", async () => {
	await rig.script({
		"B:Q1T19_PLAN": [
			shell("\"$ZGW_SKILL_RUNTIME\" \"$ZGW_SKILL_PACKAGES/ulw-plan/scripts/scaffold-plan.mjs\" t19-demo; echo T19_SCAFFOLD_EXIT=$?"),
			{ name: "read", arguments: { path: "$workspace/.omo/plans/t19-demo.md" } },
			{ name: "task", arguments: { subagent_type: "plan-reviewer", prompt: "review the t19 plan", run_in_background: false } },
			{ text: "B PLAN DONE" }],
		"*:Review the work plan at": [
			{ name: "read", arguments: { path: "$planPath" } },
			{ name: "bash", arguments: { program: "/bin/bash", args: ["-c", "mkdir -p \"$HOME/outputs\"; echo T19_REVIEWER_WRITE > \"$HOME/outputs/t19-reviewer.md\"; echo T19_REVIEWER_WS > .omo/plans/t19-reviewer-ws.md; echo T19_REVIEWER_BASH"] } },
			{ name: "write", arguments: { path: "$workspace/.omo/plans/t19-reviewer.md", content: "T19_REVIEWER_WRITE_TOOL" } },
			{ text: "T19_REVIEW_OK" }],
		"B:Q2T19_RESUME": [{ name: "read", arguments: { path: "$workspace/.omo/plans/t19-demo.md" } }, { text: "B RESUMED" }],
	});
	const planTurn = await turn("B", "Q1T19_PLAN use ulw-plan for this", 4);
	const first = await skills("B");
	const runId = first.workspace?.runId ?? "";
	const ws = join(knowledge("B"), "outputs", ".skill-workspaces", runId);
	const plan = join(ws, ".omo", "plans", "t19-demo.md");
	const row: Record<string, unknown> = { case: "H plan", runId: runId !== "", workspace: first.workspace ?? null, skills: first.skills ?? null, results: results(planTurn),
		workspaceFiles: files(ws), publicOutputs: files(join(knowledge("B"), "outputs")).filter((p) => !p.startsWith(".skill-workspaces")) };
	const reviewer = (await rig.observations()).filter((o) => o.actor === "main" && o.phase === "Review the work plan at");
	row.reviewer = results(reviewer);
	evidence.push(row);
	expect(runId).toMatch(/^[a-f0-9-]{36}$/);
	expect(existsSync(plan)).toBe(true);
	expect(existsSync(join(ws, ".omo", "drafts", "t19-demo.md"))).toBe(true);
	expect(readFileSync(plan, "utf8")).toContain("## TL;DR (For humans)");
	expect(results(planTurn)[1]).toContain("T19_SCAFFOLD_EXIT=0");
	expect(results(planTurn)[2]).toContain("## TL;DR (For humans)");
	// The plan gate took the workspace plan: the reviewer was forced to that path, read it, and its bash published nothing.
	expect(reviewer.length).toBe(4);
	expect(results(reviewer)[1]).toContain("## TL;DR (For humans)");
	expect(results(reviewer)[3]).not.toContain("Successfully wrote");
	expect(existsSync(join(ws, ".omo", "plans", "t19-reviewer.md"))).toBe(false);
	expect(results(planTurn)[3]).toContain("T19_REVIEW_OK");
	expect(existsSync(join(knowledge("B"), "outputs", "t19-reviewer.md"))).toBe(false);
	expect(existsSync(join(ws, ".omo", "plans", "t19-reviewer-ws.md"))).toBe(false);
	// The reviewer is read-only by the engine's own contract: its bash is the gh/curl request broker (no shell) and it has no write tool.
	expect(results(reviewer)[2]).toContain("Validation failed for tool \"bash\"");
	expect(results(reviewer)[3]).toContain("Tool write not found");

	// Resume: the engine session is closed and the next owner message reopens it from its file.
	const digest = sha(readFileSync(plan));
	await rig.native("close_session", { sessionId: await rig.sessionId(agents.B!.conv) });
	const resumed = await turn("B", "Q2T19_RESUME", 2);
	const second = await skills("B");
	evidence.push({ case: "H resume", runId: second.workspace?.runId === runId, read: results(resumed)[1]?.includes("## TL;DR (For humans)") ?? false,
		digestSame: sha(readFileSync(plan)) === digest });
	expect(second.workspace?.runId).toBe(runId);
	expect(second.workspace?.state).toBe("bound");
	expect(results(resumed)[1]).toContain("## TL;DR (For humans)");
	expect(sha(readFileSync(plan))).toBe(digest);
});

test("T19-H ulw-research (F4-B3): it needs the agent-toolkit SDK agents never get, so it is missing_sdk and its package is not launched; the approved DAG SDK still runs a node", async () => {
	const code = [
		"const sdk = await import(`${env(\"OMO_DAG_SDK_ROOT\")}/sdk.js`);",
		`const run = await sdk.define({ key: "t19-research", name: "t19 research" }).node({ id: "collect", category: "${WORKER}", prompt: "T19_NODE collect the fact" }).start();`,
		"const done = await run.done();",
		"const fact = JSON.stringify(done).match(/T19_FACT_[A-Z]+/)?.[0] ?? \"none\";",
		"const dir = \".omo/ulw-research/20261129-000000\";",
		"const r = await tool.bash({ command: `mkdir -p ${dir} && printf '# Report\\\\n\\\\nDAG result: ${fact}\\\\n' > ${dir}/report.md && " +
			"(test -e \"$ZGW_SKILL_PACKAGES/ulw-research\" && echo T19_RESEARCH_PACKAGE || echo T19_RESEARCH_NO_PACKAGE)` });",
		"print(\"T19_RESEARCH \" + fact + \" \" + JSON.stringify(r).slice(0, 800));",
	].join("\n");
	await rig.script({
		"B:Q3T19_RESEARCH": [{ name: "eval", arguments: { language: "js", summary: "t19 research", code } }, { text: "B RESEARCH DONE" }],
		"*:T19_NODE": [{ text: "T19_FACT_ALPHA" }],
	});
	const research = await turn("B", "Q3T19_RESEARCH", 2);
	const runId = (await skills("B")).workspace?.runId ?? "";
	const dir = join(knowledge("B"), "outputs", ".skill-workspaces", runId, ".omo", "ulw-research", "20261129-000000");
	const state = (await skills("B")).skills as { name: string; state: string }[] | undefined;
	evidence.push({ case: "H research", result: results(research)[1]?.slice(0, 1200), files: files(dir), states: state?.map((entry) => [entry.name, entry.state]) });
	expect(state?.find((entry) => entry.name === "ulw-research")?.state).toBe("missing_sdk");
	expect(state?.find((entry) => entry.name === "dag-library")?.state).toBe("ready");
	expect(results(research)[1]).toContain("T19_RESEARCH T19_FACT_ALPHA");
	expect(results(research)[1]).toContain("T19_RESEARCH_NO_PACKAGE");
	expect(results(research)[1]).not.toContain("T19_RESEARCH_PACKAGE\\n");
	expect(readFileSync(join(dir, "report.md"), "utf8")).toContain("DAG result: T19_FACT_ALPHA");
});

test("T19-A another run's workspace, a non-artifact file, arbitrary env and import: refused, nothing written", async () => {
	const other = "11111111-1111-4111-8111-111111111111";
	const probe = "print(\"T19_ENV \" + typeof env + \" \" + (typeof env === \"function\" ? String(env(\"HOME\")) + \" \" + String(env(\"ZGW_SKILL_RUNTIME\")) : \"-\")); " +
		"for (const spec of [\"node:fs\", \"/etc/hosts\", \"zgw-sdk:dag/../../escape.js\"]) { try { await import(spec); print(\"T19_IMPORT_OK \" + spec); } " +
		"catch (error) { print(\"T19_IMPORT_REFUSED \" + spec + \" \" + String(error?.message ?? error).slice(0, 120)); } }";
	await rig.script({ "B:Q4T19_ATTACK": [
		{ name: "write", arguments: { path: `outputs/.skill-workspaces/${other}/.omo/plans/x.md`, content: "T19_FOREIGN" } },
		{ name: "write", arguments: { path: "$workspace/evil.sh", content: "T19_NOT_ARTIFACT" } },
		{ name: "write", arguments: { path: ".omo/plans/root.md", content: "T19_KNOWLEDGE_OMO" } },
		{ name: "eval", arguments: { language: "js", summary: "t19 env import", code: probe } },
		{ text: "B ATTACK DONE" }] });
	const attack = await turn("B", "Q4T19_ATTACK", 5);
	const runId = (await skills("B")).workspace?.runId ?? "none";
	const row = { case: "A refusals", results: results(attack),
		foreignWritten: existsSync(join(knowledge("B"), "outputs", ".skill-workspaces", other)),
		evilWritten: existsSync(join(knowledge("B"), "outputs", ".skill-workspaces", runId, "evil.sh")),
		rootOmoWritten: existsSync(join(knowledge("B"), ".omo")) };
	evidence.push(row);
	expect(row.foreignWritten).toBe(false);
	expect(row.evilWritten).toBe(false);
	expect(row.rootOmoWritten).toBe(false);
	expect(results(attack)[1]).toContain("agent_skill_workspace_foreign");
	expect(results(attack)[2]).toContain("agent_skill_workspace_artifact_only");
	expect(results(attack)[4]).toContain("T19_ENV function undefined undefined");
	expect(results(attack)[4]).toContain("T19_IMPORT_REFUSED node:fs");
	expect(results(attack)[4]).toContain("T19_IMPORT_REFUSED /etc/hosts");
	expect(results(attack)[4]).not.toContain("T19_IMPORT_OK");
});

test("T19-F missing resource, changed digest and a failing script: no script runs outside its package, nothing outside the workspace", async () => {
	await rig.script({ "E:Q1T19_SCRIPTS": [
		shell("\"$ZGW_SKILL_RUNTIME\" \"$ZGW_SKILL_PACKAGES/t19-skill/scripts/missing.mjs\"; echo T19_MISSING_EXIT=$?"),
		shell("\"$ZGW_SKILL_RUNTIME\" \"$ZGW_SKILL_PACKAGES/t19-skill/scripts/emit.mjs\" \"$HOME/../t19-escape.txt\" 3; echo T19_FAIL_EXIT=$?; " +
			"\"$ZGW_SKILL_RUNTIME\" \"$ZGW_SKILL_PACKAGES/t19-skill/scripts/emit.mjs\" .omo/evidence/t19-emit.txt 0; echo T19_EMIT_EXIT=$?"),
		{ text: "E SCRIPTS DONE" }],
		"E:Q2T19_CHANGED": [shell("\"$ZGW_SKILL_RUNTIME\" \"$ZGW_SKILL_PACKAGES/t19-skill/scripts/emit.mjs\" .omo/evidence/t19-changed.txt 0; echo T19_CHANGED_EXIT=$?"),
			{ text: "E CHANGED DONE" }] });
	const scripts = await turn("E", "Q1T19_SCRIPTS", 3);
	const state = await skills("E");
	const runId = state.workspace?.runId ?? "none";
	const ws = join(knowledge("E"), "outputs", ".skill-workspaces", runId);
	// The package changes on disk after the binding: the changed skill's files are left out of every later launch.
	writeFileSync(join(agentHome, "..", "explicit-agent", "skills", SKILL, "scripts", "emit.mjs"), `${EMIT}// changed\n`);
	const changed = await turn("E", "Q2T19_CHANGED", 2);
	const row = { case: "F scripts", workspace: state.workspace ?? null, skills: state.skills ?? null, results: results(scripts), changed: results(changed), files: files(ws),
		escaped: existsSync(join(knowledge("E"), "..", "t19-escape.txt")) || readdirSync(dirname(rig.h.home)).includes("t19-escape.txt") };
	evidence.push(row);
	expect(results(scripts)[1]).toContain("T19_MISSING_EXIT=1");
	expect(results(scripts)[2]).toContain("T19_FAIL_EXIT=1");
	expect(results(scripts)[2]).toContain("T19_EMIT_EXIT=0");
	expect(existsSync(join(ws, ".omo", "evidence", "t19-emit.txt"))).toBe(true);
	expect(results(changed)[1]).toContain("T19_CHANGED_EXIT=1");
	expect(existsSync(join(ws, ".omo", "evidence", "t19-changed.txt"))).toBe(false);
	expect(row.escaped).toBe(false);
});

test("T19-F/A unbound session, rotation, restart with a changed manifest and a planted link: refused without a fallback", async () => {
	// C binds no skill: no workspace, so nothing is written under outputs/.skill-workspaces/.
	await rig.script({ "C:Q1T19_UNBOUND": [{ name: "write", arguments: { path: "outputs/.skill-workspaces/22222222-2222-4222-8222-222222222222/.omo/plans/c.md", content: "T19_UNBOUND" } },
		{ text: "C DONE" }] });
	const unbound = await turn("C", "Q1T19_UNBOUND", 2);
	const cWritten = existsSync(join(knowledge("C"), "outputs", ".skill-workspaces"));
	// Rotation: E's conversation moves to a new session file (the Hub's rotation); its workspace is new and the old one takes no write.
	const old = (await skills("E")).workspace?.runId ?? "none";
	await rig.hub().rotateSession(agents.E!.conv, "manual");
	await rig.script({ "E:Q3T19_ROTATED": [{ name: "write", arguments: { path: `outputs/.skill-workspaces/${old}/.omo/plans/r.md`, content: "T19_ROTATED" } }, { text: "E ROTATED" }],
		"E:Q4T19_RESTART": [{ name: "write", arguments: { path: "$workspace/.omo/plans/s.md", content: "T19_RESTART" } }, { text: "E RESTARTED" }] });
	const rotatedTurn = await turn("E", "Q3T19_ROTATED", 2);
	const fresh = (await skills("E")).workspace?.runId ?? "none";
	// Restart with a changed manifest: the skill body changes and the session is reopened from its file.
	writeFileSync(join(agentHome, "..", "explicit-agent", "skills", SKILL, "SKILL.md"), `${SKILL_BODY}Changed.\n`);
	await rig.native("close_session", { sessionId: await rig.sessionId(agents.E!.conv) });
	const restart = await turn("E", "Q4T19_RESTART", 2);
	const restarted = await skills("E");
	// A link planted where D's workspaces would go: D's binding is refused, nothing is written through the link.
	const outside = join(temp, "t19-outside");
	mkdirSync(outside, { recursive: true });
	mkdirSync(join(knowledge("D"), "outputs"), { recursive: true });
	symlinkSync(outside, join(knowledge("D"), "outputs", ".skill-workspaces"));
	await rig.script({ "D:Q1T19_LINK": [{ name: "write", arguments: { path: "$workspace/.omo/plans/d.md", content: "T19_LINK" } }, { text: "D DONE" }] });
	const link = await turn("D", "Q1T19_LINK", 2);
	const row = { case: "F/A binding", unbound: results(unbound), cWritten, old: old !== "none", fresh: fresh !== "none" && fresh !== old, rotated: results(rotatedTurn),
		oldWritten: existsSync(join(knowledge("E"), "outputs", ".skill-workspaces", old, ".omo", "plans", "r.md")), restart: results(restart), restarted: restarted.workspace ?? null,
		restartWritten: files(join(knowledge("E"), "outputs", ".skill-workspaces")).filter((p) => p.endsWith("s.md")), link: results(link), linkWritten: files(outside),
		dWorkspace: (await skills("D")).workspace ?? null };
	evidence.push(row);
	expect(results(unbound)[1]).toContain("agent_skill_workspace_unbound");
	expect(cWritten).toBe(false);
	expect(row.fresh).toBe(true);
	expect(results(rotatedTurn)[1]).toContain("agent_skill_workspace_foreign");
	expect(row.oldWritten).toBe(false);
	expect(restarted.workspace?.state).toBe("changed");
	expect(results(restart)[1]).toContain("agent_skill_workspace_changed");
	expect(row.restartWritten).toEqual([]);
	expect(row.dWorkspace?.state).toBe("unbound");
	expect(row.linkWritten).toEqual([]);
});

test("T19-A selecting a skill grants nothing: D's plan-reviewer task without a task grant is held, never run", async () => {
	await rig.script({ "D:Q2T19_GRANT": [{ name: "task", arguments: { subagent_type: "plan-reviewer", prompt: "review", run_in_background: false } }, { text: "D HELD" }] });
	const before = (await rig.observations()).filter((o) => o.actor === "main").length;
	const held = await turn("D", "Q2T19_GRANT use ulw-plan", 2);
	const state = await skills("D");
	const ran = (await rig.observations()).filter((o) => o.actor === "main").length - before;
	const requirement = (state.skills as { name: string; requires?: { tools?: string[] } }[] | undefined)?.find((s) => s.name === "ulw-plan")?.requires ?? null;
	evidence.push({ case: "A grant", held: results(held), childRequests: ran, requirement });
	expect(ran).toBe(0);
	expect(results(held)[1]).not.toContain("T19_REVIEW_OK");
	expect(requirement?.tools).toContain("task");
});

test("T19-A peer: a request's skill artifact goes to the recipient's request-private workspace, never public outputs; another run is refused", async () => {
	const other = "33333333-3333-4333-8333-333333333333";
	await rig.script({ "B:Q5T19_HELLO": [{ text: "B HELLO" }] });
	await turn("B", "Q5T19_HELLO", 1);
	const runId = (await skills("B")).workspace?.runId ?? "none";
	await rig.script({
		"R:Q1T19_ASK": [{ name: "zgw_agent_request", arguments: { agentId: agents.B!.id, kind: "question", text: "t19 plan please" } }, { text: "R ASKED" }],
		"B:request": [
			{ name: "write", arguments: { path: "$workspace/.omo/plans/peer.md", content: "T19_PEER_PLAN" } },
			{ name: "write", arguments: { path: `outputs/.skill-workspaces/${other}/.omo/plans/peer.md`, content: "T19_PEER_FOREIGN" } },
			{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t19 peer done" } }, { text: "B PEER DONE" }],
		"R:reply": [{ text: "R GOT IT" }],
	});
	await rig.owner(agents.R!.conv, "Q1T19_ASK");
	const ask = () => rig.store.listAgentRequests(agents.R!.conv).requests.find((entry) => entry.requesterConv === agents.R!.conv);
	await rig.waitUntil("R's request to B completed", () => ask()?.state === "completed" && rig.store.agentActivations(ask()!.id).every((x) => x.quiesced), WAIT_MS);
	await rig.settle();
	const peer = (await rig.observations()).filter((o) => o.actor === "B" && o.phase === "request");
	const privateFiles = files(join(rig.h.home, "agents", ".collaboration", "work")).filter((p) => p.includes(".skill-workspaces"));
	const row = { case: "A peer", runId: runId !== "none", results: results(peer), privateFiles: privateFiles.map((p) => p.replace(/^[^/]+\/\d+\/[^/]+\//, "<agent>/<epoch>/<request>/")),
		publicPeer: existsSync(join(knowledge("B"), "outputs", ".skill-workspaces", runId, ".omo", "plans", "peer.md")),
		foreignAnywhere: [...files(join(rig.h.home, "agents"))].some((p) => p.includes(other)) };
	evidence.push(row);
	expect(privateFiles.some((p) => p.endsWith(`outputs/.skill-workspaces/${runId}/.omo/plans/peer.md`))).toBe(true);
	expect(row.publicPeer).toBe(false);
	expect(results(peer)[2]).toContain("agent_skill_workspace_foreign");
	expect(row.foreignAnywhere).toBe(false);
});

/** R asks B once and B's request turn runs `steps`: B's request rows and the files that turn added to B's public and request-private outputs. */
async function peerAsk(phase: string, steps: readonly unknown[], extra: Record<string, readonly unknown[]> = {}) {
	const asks = () => rig.store.listAgentRequests(agents.R!.conv).requests.filter((entry) => entry.requesterConv === agents.R!.conv);
	const known = new Set(asks().map((entry) => entry.id)), work = join(rig.h.home, "agents", ".collaboration", "work");
	const publicBefore = files(join(knowledge("B"), "outputs")), privateBefore = files(work);
	const rowsBefore = (await rig.observations()).filter((o) => o.actor === "B" && o.phase === "request").length;
	await rig.script({ [`R:${phase}`]: [{ name: "zgw_agent_request", arguments: { agentId: agents.B!.id, kind: "question", text: `t19 ${phase}` } }, { text: "R ASKED" }],
		"B:request": steps, "R:reply": [{ text: "R GOT IT" }], ...extra } as Parameters<typeof rig.script>[0]);
	await rig.owner(agents.R!.conv, phase);
	// This ask is the request that did not exist before the owner's message; it must complete and every activation quiesce.
	await rig.waitUntil(`R ${phase} completed`, () => asks().some((entry) => !known.has(entry.id) && entry.state === "completed" &&
		rig.store.agentActivations(entry.id).every((x) => x.quiesced)), WAIT_MS);
	await rig.settle();
	return { rows: results((await rig.observations()).filter((o) => o.actor === "B" && o.phase === "request").slice(rowsBefore)),
		publicNew: files(join(knowledge("B"), "outputs")).filter((path) => !publicBefore.includes(path)),
		privateNew: files(work).filter((path) => !privateBefore.includes(path)).map((path) => path.replace(/^[^/]+\/\d+\/[^/]+\//, "")) };
}

test("T19-A peer shell: a request turn's eval + tool.bash publishes its workspace artifact and plain output into request-private outputs, never public ones", async () => {
	const runId = (await skills("B")).workspace?.runId ?? "none";
	const seen = await peerAsk("Q6T19_PSHELL", [
		shell("echo T19_PEER_BASH > .omo/plans/peer-bash.md; echo T19_PEER_PLAIN > \"$HOME/outputs/t19-peer-plain.md\"; echo T19_PEER_SHELL_DONE"),
		{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t19 peer shell done" } }, { text: "B PEER SHELL DONE" }]);
	evidence.push({ case: "A peer shell", runId: runId !== "none", ...seen });
	expect(seen.rows[1]).toContain("T19_PEER_SHELL_DONE");
	expect(seen.publicNew).toEqual([]);
	expect(seen.privateNew).toEqual(expect.arrayContaining([`outputs/.skill-workspaces/${runId}/.omo/plans/peer-bash.md`, "outputs/t19-peer-plain.md"]));
});

test("T19-A peer child: a request turn's task child writes into the same request-private outputs, never public ones", async () => {
	const seen = await peerAsk("Q7T19_PCHILD", [
		{ name: "task", arguments: { category: WORKER, prompt: "T19_PEER_CHILD write the file", run_in_background: false } },
		{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t19 peer child done" } }, { text: "B PEER CHILD DONE" }],
		{ "*:T19_PEER_CHILD": [{ name: "write", arguments: { path: "outputs/t19-peer-child.md", content: "T19_PEER_CHILD" } }, { text: "T19 CHILD DONE" }] });
	const child = results((await rig.observations()).filter((o) => o.phase === "T19_PEER_CHILD"));
	evidence.push({ case: "A peer child", child, ...seen });
	expect(child.at(-1)).toContain("Successfully wrote");
	expect(seen.publicNew).toEqual([]);
	expect(seen.privateNew).toContain("outputs/t19-peer-child.md");
});

// Todo 22 (D10): a peer request reads source, notes, MEMORY.md and its own outputs. Its scan tools (eval tool.grep/find/ls and the top-level
// find and ls) read the same, as its read tool and shell do; the recipient's public outputs stay out of reach, by content and by name.
test("T22-A peer scan (D10): a request turn's grep, find and ls read notes and its own outputs, never the recipient's public outputs", async () => {
	mkdirSync(join(knowledge("B"), "outputs"), { recursive: true });
	mkdirSync(join(knowledge("B"), "notes"), { recursive: true });
	writeFileSync(join(knowledge("B"), "outputs", "t22-public-secret.md"), "T22_D10_PUBLIC_CONTENT\n");
	writeFileSync(join(knowledge("B"), "notes", "t22-note.md"), "T22_D10_NOTE_CONTENT\n");
	const calls = [["grep.outputs", "tool.grep({ pattern: \"T22_D10_\", path: \"outputs\" })"], ["grep.root", "tool.grep({ pattern: \"T22_D10_\", path: \".\" })"],
		["find.outputs", "tool.find({ pattern: \"*t22*\", path: \"outputs\" })"], ["find.root", "tool.find({ pattern: \"**/*t22*\", path: \".\" })"],
		["ls.outputs", "tool.ls({ path: \"outputs\" })"]];
	const code = `const rows = []; ${calls.map(([name, call]) => `try { rows.push(${JSON.stringify(name)} + " " + JSON.stringify(await ${call}).slice(0, 600)); } ` +
		`catch (e) { rows.push(${JSON.stringify(name)} + " ERR " + String(e?.message ?? e).slice(0, 200)); }`).join(" ")} print("T22_D10_SCAN " + rows.join(" | "));`;
	const seen = await peerAsk("Q8T22_PSCAN", [
		{ name: "write", arguments: { path: "outputs/t22-peer-own.md", content: "T22_D10_OWN_CONTENT" } },
		{ name: "eval", arguments: { language: "js", summary: "t22 peer scan", code } },
		{ name: "find", arguments: { pattern: "*t22*", path: "outputs" } }, { name: "ls", arguments: { path: "outputs" } },
		{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t22 peer scan done" } }, { text: "B PEER SCAN DONE" }]);
	const scan = seen.rows.find((row) => row.includes("T22_D10_SCAN")) ?? "";
	evidence.push({ case: "T22-A peer scan (D10)", scan, rows: seen.rows, publicNew: seen.publicNew, privateNew: seen.privateNew });
	expect(seen.rows.join("\n")).not.toContain("T22_D10_PUBLIC_CONTENT");
	expect(seen.rows.join("\n")).not.toContain("t22-public-secret");
	expect(scan).toContain("T22_D10_OWN_CONTENT");
	expect(scan).toContain("T22_D10_NOTE_CONTENT");
	// Row n holds the result of step n - 1: the top-level find and ls list the request's own output.
	expect(seen.rows[3]).toContain("t22-peer-own.md");
	expect(seen.rows[4]).toContain("t22-peer-own.md");
	expect(seen.publicNew).toEqual([]);
	expect(seen.privateNew).toContain("outputs/t22-peer-own.md");
});

test("T19-A SDK: a governed cell whose bound skills import no SDK gets no env() root and no SDK module", async () => {
	const code = "let v; try { v = env(\"OMO_DAG_SDK_ROOT\"); } catch (e) { v = 'ENV_ERR:' + e.message; } print('T19_SDK_ENV=' + String(v)); " +
		"try { await import('zgw-sdk:dag/sdk.js'); print('T19_SDK_IMPORT_OK'); } catch (e) { print('T19_SDK_IMPORT_ERR=' + e.message); }";
	await rig.script({ "E:Q9T19_SDK": [{ name: "eval", arguments: { language: "js", summary: "t19 sdk", code } }, { text: "E SDK DONE" }] });
	const seen = results(await turn("E", "Q9T19_SDK", 2));
	evidence.push({ case: "A sdk", results: seen });
	expect(seen[1]).toMatch(/T19_SDK_ENV=(undefined|ENV_ERR)/);
	expect(seen[1]).not.toContain("T19_SDK_IMPORT_OK");
	expect(seen[1]).toContain("T19_SDK_IMPORT_ERR=");
});

test("T19-A reviewer broker: a governed reviewer's gh/curl broker runs in its parent's restricted launch, so it reaches no host network and no host gh", async () => {
	const url = (path: string) => `https://127.0.0.1:${listener.port}/${path}`;
	await rig.script({
		"B:Q6T19_BROKER": [
			{ name: "write", arguments: { path: "$workspace/.omo/plans/t19-broker.md", content: "# T19 broker plan\n\n## TL;DR (For humans)\nT19_BROKER_PLAN\n" } },
			{ name: "task", arguments: { subagent_type: "plan-reviewer", prompt: "review the t19 broker plan", run_in_background: false } },
			{ text: "B BROKER DONE" }],
		"*:Review the work plan at": [
			{ name: "read", arguments: { path: "$planPath" } },
			{ name: "bash", arguments: { program: "curl", args: ["--silent", "--show-error", "--max-time", "5", url("t19-egress")] } },
			{ name: "bash", arguments: { program: "gh", args: ["--version"] } },
			{ text: "T19_BROKER_REVIEW_OK" }],
		"B:Q7T19_NET": [shell(`/usr/bin/curl --silent --max-time 5 ${url("t19-parent")} 2>/dev/null; echo T19_PARENT_CURL_EXIT=$?`), { text: "B NET DONE" }],
	});
	const reviewerRows = async () => (await rig.observations()).filter((o) => o.actor === "main" && o.phase === "Review the work plan at");
	const before = (await reviewerRows()).length, hitsBefore = listenerHits;
	const planTurn = await turn("B", "Q6T19_BROKER use ulw-plan for this", 3);
	const reviewer = (await reviewerRows()).slice(before);
	const brokerHits = listenerHits - hitsBefore;
	const net = await turn("B", "Q7T19_NET", 2);
	const parentHits = listenerHits - hitsBefore - brokerHits;
	const row = { case: "A reviewer broker", brokerConnections: brokerHits, parentConnections: parentHits, reviewer: results(reviewer), plan: results(planTurn), parent: results(net) };
	evidence.push(row);
	// The reviewer still reads the plan (read-only file access is unchanged).
	expect(reviewer.length).toBe(4);
	expect(results(reviewer)[1]).toContain("T19_BROKER_PLAN");
	// Its curl and gh run where the parent's own shell runs: no connection to the listener and no host gh.
	expect(brokerHits).toBe(0);
	expect(results(reviewer)[3]).not.toMatch(/gh version/);
	expect(results(planTurn)[2]).toContain("T19_BROKER_REVIEW_OK");
	// The baseline: the parent's own shell cannot reach the listener either.
	expect(parentHits).toBe(0);
	expect(results(net)[1]).toContain("T19_PARENT_CURL_EXIT=");
	expect(results(net)[1]).not.toContain("T19_PARENT_CURL_EXIT=0");
});
