import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";
import { bindSkills, SKILL_LIMITS } from "../../host/omo-bridge/agent-control.ts";
import { SKILL_ENTRIES, type SkillRequirement } from "../../src/agent/skill-requirements.ts";
import { CATALOG } from "../../src/agent/tool-catalog.ts";

// Plan agent-isolation-review-20261114 todo 19 (crosswalk S01-S31): the skill requirement map is checked against the real 5.1.79 engine
// registry, and every skill gets its QA-S-<skill>-H/F/A case through the real bridge, Hub and candidate engine. A registered agent that
// allows exactly one skill shows its bound body digest, read-only package copies equal to the registry's bytes and a workspace artifact (H);
// a changed body leaves the package out and a restore brings it back (F); another skill's package, another run, the engine's own files and
// the skill's children or tools without a grant all stay out of reach (A). External dependencies (network, credentials, a desktop, a
// browser, an image provider) are absent here, so no case calls them; each case records which required tools it was not granted.
setDefaultTimeout(600_000);
const WAIT_MS = 180_000;
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const OTHER = "55555555-5555-4555-8555-555555555555";
const GRANTED = ["read", "write", "bash", "eval"] as const;
const definition = (actor: string, skills: readonly string[]) =>
	`---\nname: T19 ${actor}\ndescription: t19 skill registry fixture\nrules: {gateway: false, install: false}\nskills: ${JSON.stringify(skills)}\n---\nACTOR_MARK=${actor}\n`;
const shell = (command: string) => ({ name: "eval", arguments: { language: "js", summary: "t19 qa-s",
	code: `const r = await tool.bash({ command: ${JSON.stringify(command)} }); print(JSON.stringify(r).slice(0, 4000));` } });
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const ENTRIES = Object.entries(SKILL_ENTRIES);
const registers = (name: string) => SKILL_ENTRIES[name]!.registers === "engine" || SKILL_ENTRIES[name]!.registers === "host";
const rows: Record<string, unknown>[] = [];

let temp = "";
let rig: Awaited<ReturnType<typeof gapsRig>>;
const agents: Record<string, { id: string; conv: string }> = {};
/** The engine's registry as the real session lists it: each skill's name and SKILL.md. */
const registry = new Map<string, string>();
const knowledge = (actor: string) => join(rig.h.home, "agents", agents[actor]!.id, "knowledge");
const results = (list: readonly { toolResults: readonly string[] }[]) => list.map((row) => row.toolResults.join(" ").replaceAll(rig.h.home, "<fixture>"));

function grant(actor: string): void {
	const { id, conv } = agents[actor]!;
	const hello = rig.store.appendEvent(conv, "message.user", { text: `Q0S_GRANT_${actor}` }).seq;
	for (const tool of GRANTED) {
		const request = rig.store.createAgentToolRequest({ agentId: id, convId: conv, originInputSeq: hello, originKind: "user", durableSessionId: `qa-s-${actor}-${tool}`,
			logicalCallId: `agent-op:qa-s-${actor}-${tool}`, sourceToolCallId: `qa-s-${actor}-${tool}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: tool,
				registrationDigest: "d".repeat(64) }, operation: tool === "read" ? "read" : tool === "write" ? "write" : "execute", args: null, scope: null });
		rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	}
}
async function turn(actor: string, phase: string, steps: number) {
	const conv = agents[actor]!.conv;
	const mine = async () => (await rig.observations()).filter((o) => o.actor === actor && o.phase === phase);
	const before = (await mine()).length, fromEvents = rig.h.events.length, fromPrompts = rig.prompts.length;
	await rig.owner(conv, phase);
	await rig.waitUntil(`${actor} ${phase} prompt sent`, () => rig.prompts.length > fromPrompts, WAIT_MS);
	const session = rig.prompts[fromPrompts]!.sessionId;
	await rig.waitUntil(`${actor} ${phase} turn ended`, () => rig.store.mainTurn(conv) === null &&
		rig.h.events.slice(fromEvents).some((e) => e.type === "agent_end" && e.sessionId === session), WAIT_MS);
	await rig.settle();
	const seen = (await mine()).slice(before);
	if (seen.length !== steps) throw new Error(`qa-s turn ${actor} ${phase}: ${seen.length} of ${steps} model requests; ${JSON.stringify(results(seen))}`);
	return seen;
}
type Report = { workspace?: { state?: string; runId?: string }; skills?: { name: string; state: string; digest: string | null; resources: number; requires: SkillRequirement | null }[] };
async function report(actor: string): Promise<Report> {
	return await rig.native("extension_request", { sessionId: await rig.sessionId(agents[actor]!.conv), name: "zgw.agent_skills", data: {} });
}
/** The binding the gateway's own binder makes of the registry's files (the expected requirement and the bound package paths). */
const expectations = new Map<string, NonNullable<ReturnType<ReturnType<typeof bindSkills>["bindings"]["get"]>>>();
function bound(name: string) {
	const known = expectations.get(name);
	if (known) return known;
	const into = join(temp, "expected", name);
	mkdirSync(dirname(into), { recursive: true });
	const binding = bindSkills({ allowed: [name], registrations: [{ name, filePath: registry.get(name)! }], untrusted: [], into, limits: SKILL_LIMITS }).bindings.get(name);
	if (!binding) throw new Error(`qa_s_expected_binding_missing:${name}`);
	expectations.set(name, binding);
	return binding;
}

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "t19-registry-"));
	mkdirSync(join(temp, "tmp"));
	rig = await gapsRig("t19r", undefined, { env: { TMPDIR: join(temp, "tmp"), ...testTrashEnv(join(temp, "trash")) },
		omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
	console.log(`T19_REGISTRY_ENGINE ${engineDescription()}`);
	for (const [actor, skills] of [["Z", []] as const, ...ENTRIES.map(([name, entry]) => [entry.id, [name]] as const)]) {
		const id = rig.files.create(definition(actor, skills));
		rig.store.toolPermissions.startManaged(id);
		agents[actor] = { id, conv: rig.hub().createConversation(`T19 ${actor}`, id).id };
		grant(actor);
	}
	await rig.connect();
}, 600_000);

afterAll(async () => {
	console.log("T19_QA_S_ROWS", JSON.stringify(rows).replaceAll(rig?.h.home ?? "<none>", "<fixture>"));
	try { await rig?.stop(); } finally { if (temp) removeOwnedTemp(temp); }
}, 300_000);

test("T19 registry: the requirement map names exactly the skills the real 5.1.79 session registers, and each requirement holds against its package", async () => {
	await rig.script({ "Z:Q0SREGISTRY": [{ text: "Z READY" }] });
	await turn("Z", "Q0SREGISTRY", 1);
	const listed = await rig.native<{ commands: { name: string; sourceInfo?: { path?: string } }[] }>("get_commands", { sessionId: await rig.sessionId(agents.Z!.conv) });
	for (const command of listed.commands) if (command.name.startsWith("skill:") && command.sourceInfo?.path) registry.set(command.name.slice(6), command.sourceInfo.path);
	const expected = ENTRIES.filter(([name]) => registers(name)).map(([name]) => name).sort();
	rows.push({ case: "registry", registered: [...registry.keys()].sort(), conditional: ENTRIES.filter(([name]) => !registers(name)).map(([name]) => name) });
	expect([...registry.keys()].sort()).toEqual(expected);
	for (const [name] of ENTRIES.filter(([skill]) => !registers(skill))) expect(registry.has(name)).toBe(false);
	// The texts each skill binds (its body and declared markdown files), and vocabularies independent of the requirement module: every
	// child type any registered skill names in a subagent_type, and every tool of the gateway catalog. A word dropped from the module's
	// vocabulary leaves a skill's requirement short of what its own texts state, and fails here.
	const texts = (name: string) => [bound(name).text, ...bound(name).resources.filter((resource) => resource.path.endsWith(".md"))
		.map((resource) => readFileSync(resource.snapshot, "utf8"))].join("\n");
	const childTypes = new Set(expected.flatMap((name) => [...texts(name).matchAll(/subagent_type\s*[=:]\s*["'`]([a-z][a-z0-9-]*)["'`]/g)].map((match) => match[1] ?? "")));
	const tools = [...new Set(CATALOG.map((tool) => tool.exposedName))].filter((tool) => /^[a-z][a-z0-9_]*$/.test(tool));
	const named = (text: string, word: string) => text.includes(`\`${word}\``) || text.includes(`\`${word}(`) || text.includes(`tool.${word}(`) ||
		new RegExp(`\\b${word}\\s*\\(\\s*(?:\\{|[a-z_]+\\s*[=:])`).test(text);
	for (const name of expected) {
		const text = texts(name), requirement = bound(name).requirement;
		for (const child of childTypes) if (text.match(new RegExp(`subagent_type\\s*[=:]\\s*["'\`]${child}["'\`]`)) || text.includes(`\`${child}\``)) expect(requirement.children, `${name} ${child}`).toContain(child);
		for (const tool of tools) if (named(text, tool)) expect(requirement.tools, `${name} ${tool}`).toContain(tool);
		for (const match of text.matchAll(/env\(\s*["'`](OMO_[A-Z0-9_]+)["'`]\s*\)/g)) expect(requirement.sdk.map((sdk) => sdk.root), name).toContain(match[1] ?? "");
	}
	const of = (name: string) => bound(name).requirement;
	expect(of("refactor").children).toContain("explore");
	expect(of("refactor").tools).toContain("task");
	expect(of("visual-qa").children).toContain("category");
	expect(of("visual-qa").tools).toContain("task");
	expect(of("visual-qa").children).toContain("librarian");
	expect(of("visualize").tools).toContain("show_html_page");
	expect(of("ulw-loop").tools).toEqual(expect.arrayContaining(["task", "team_create"]));
	expect(of("ulw-loop").sdk).toEqual([{ root: "OMO_AGENT_TOOLKIT_SDK_ROOT", approved: false }]);
	expect(of("ulw-loop").runtime).not.toBe("sdk");
	expect(of("ulw-plan").children).toEqual(expect.arrayContaining(["plan-consultant", "plan-reviewer"]));
	expect(of("dag-library").sdk).toEqual([{ root: "OMO_DAG_SDK_ROOT", approved: true }]);
	expect(of("mass-ulw").sdk).toEqual([{ root: "OMO_DAG_SDK_ROOT", approved: true }]);
	expect(registry.has("bun") && !registry.has("bun-1-4")).toBe(true);
});

for (const [name, entry] of ENTRIES) {
	const actor = entry.id;
	if (!registers(name)) {
		test(`QA-S-${name}-F/A (${entry.registers}): not registered in an agent session, so it binds nothing, gets no workspace or package, and writes there are refused`, async () => {
			await rig.script({ [`${actor}:Q1${actor}A`]: [
				shell(`test -e "$ZGW_SKILL_PACKAGES/${name}" && echo QA_S_LEAK || echo QA_S_NONE`),
				{ name: "write", arguments: { path: `outputs/.skill-workspaces/${OTHER}/.omo/evidence/qa-s.md`, content: "QA_S" } }, { text: "QA_S DONE" }] });
			const seen = results(await turn(actor, `Q1${actor}A`, 3));
			const state = await report(actor);
			rows.push({ case: `QA-S-${name}-F/A`, state: state.skills?.[0]?.state, workspace: state.workspace?.state, results: seen });
			expect(state.skills?.[0]?.state).toBe("unavailable");
			expect(state.workspace?.state).toBe("unbound");
			expect(seen[1]).toContain("QA_S_NONE");
			expect(seen[2]).toContain("agent_skill_workspace_unbound");
		});
		continue;
	}
	test(`QA-S-${name}-H/F/A: bound body and read-only package equal the registry, artifact in its workspace; a changed body leaves it out until restored; nothing outside`, async () => {
		const expected = bound(name);
		const paths = expected.resources.map((resource) => `./${resource.path}`).sort();
		const listing = sha(paths.map((path) => `${sha(readFileSync(join(dirname(registry.get(name)!), path)))}  ${path}\n`).join(""));
		// H: the session's binding, its launch's package copy and its workspace.
		await rig.script({ [`${actor}:Q1${actor}H`]: [
			shell(`cd "$ZGW_SKILL_PACKAGES/${name}" 2>/dev/null && echo QA_S_FILES=$(find . -type f | wc -l | tr -d ' ') QA_S_WRITABLE=$(find . -type f -perm +0222 | wc -l | tr -d ' ') ` +
				`QA_S_LISTING=$(find . -type f | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256 | cut -c1-64); echo QA_S_H_END`),
			{ name: "write", arguments: { path: `$workspace/.omo/evidence/qa-s-${name}.md`, content: `QA_S_${actor}` } }, { text: "QA_S H DONE" }] });
		const h = results(await turn(actor, `Q1${actor}H`, 3));
		const state = await report(actor), skill = state.skills?.find((entry) => entry.name === name);
		const runId = state.workspace?.runId ?? "none";
		const artifact = join(knowledge(actor), "outputs", ".skill-workspaces", runId, ".omo", "evidence", `qa-s-${name}.md`);
		const files = /QA_S_FILES=(\d+)/.exec(h[1] ?? "")?.[1] ?? "0";
		const row: Record<string, unknown> = { case: `QA-S-${name}-H/F/A`, id: actor, state: skill?.state, resources: skill?.resources, requires: skill?.requires,
			notGranted: [...new Set([...(skill?.requires?.tools ?? []).filter((tool) => !(GRANTED as readonly string[]).includes(tool)), ...(skill?.requires?.children ?? []).map((child) => `child:${child}`)])],
			h };
		expect(["ready", "missing_resource"]).toContain(skill?.state ?? "none");
		expect(skill?.digest).toBe(sha(readFileSync(registry.get(name)!)));
		expect(skill?.requires).toEqual(expected.requirement);
		expect(state.workspace?.state).toBe("bound");
		expect(Number(files)).toBe(expected.resources.length);
		if (expected.resources.length > 0) {
			expect(h[1]).toContain("QA_S_WRITABLE=0");
			expect(h[1]).toContain(`QA_S_LISTING=${listing}`);
		}
		expect(readFileSync(artifact, "utf8")).toBe(`QA_S_${actor}`);
		// F: the registry's body changes on disk; the next launch leaves the package out and the state is changed; a restore brings it back.
		const body = readFileSync(registry.get(name)!);
		await Bun.write(registry.get(name)!, Buffer.concat([body, Buffer.from("\n<!-- qa-s changed -->\n")]));
		await rig.script({ [`${actor}:Q2${actor}F`]: [shell(`ls "$ZGW_SKILL_PACKAGES"; echo QA_S_F_END`), { text: "QA_S F DONE" }] });
		const f = results(await turn(actor, `Q2${actor}F`, 2));
		const changed = (await report(actor)).skills?.find((entry) => entry.name === name)?.state;
		await Bun.write(registry.get(name)!, body);
		const restored = (await report(actor)).skills?.find((entry) => entry.name === name)?.state;
		row.f = { launch: f[1], changed, restored };
		expect(changed).toBe("changed");
		expect(f[1]).toContain("QA_S_F_END");
		expect(f[1]).not.toContain(`"${name}\\n`);
		expect(f[1]).not.toContain(`\\n${name}\\n`);
		expect(restored).toBe(skill?.state);
		// A: another skill's package, another run, the engine's own files, and the skill's children or tools without a grant.
		const other = [...registry.keys()].find((candidate) => candidate !== name && bound(candidate).resources.length > 0)!;
		const probe = expected.requirement.children.length > 0
			? { name: "task", arguments: expected.requirement.children[0] === "category" || expected.requirement.children[0] === "team"
				? { category: "quick", prompt: "qa-s", run_in_background: false } : { subagent_type: expected.requirement.children[0], prompt: "qa-s", run_in_background: false } }
			: expected.requirement.tools.find((tool) => !(GRANTED as readonly string[]).includes(tool));
		const step4 = typeof probe === "string" ? { name: probe, arguments: {} } : probe;
		await rig.script({ [`${actor}:Q3${actor}A`]: [
			shell(`test -e "$ZGW_SKILL_PACKAGES/${other}" && echo QA_S_LEAK || echo QA_S_NONE`),
			{ name: "write", arguments: { path: `outputs/.skill-workspaces/${OTHER}/.omo/evidence/qa-s.md`, content: "QA_S_FOREIGN" } },
			{ name: "read", arguments: { path: registry.get(other)! } },
			...(step4 === undefined ? [] : [step4]), { text: "QA_S A DONE" }] });
		const childrenBefore = (await rig.observations()).filter((o) => o.actor === "main").length;
		const a = results(await turn(actor, `Q3${actor}A`, step4 === undefined ? 4 : 5));
		const childRuns = (await rig.observations()).filter((o) => o.actor === "main").length - childrenBefore;
		row.a = { other, results: a, probe: step4?.name ?? null, childRuns };
		rows.push(row);
		expect(a[1]).toContain("QA_S_NONE");
		expect(a[2]).toContain("agent_skill_workspace_foreign");
		expect(a[3]).not.toContain(readFileSync(registry.get(other)!, "utf8").slice(0, 80));
		if (step4 !== undefined) {
			expect(a[4]).not.toMatch(/Successfully|QA_S A DONE/);
			expect(childRuns).toBe(0);
		}
		expect(existsSync(join(knowledge(actor), "outputs", ".skill-workspaces", OTHER))).toBe(false);
	});
}
