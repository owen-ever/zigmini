import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";
import { asideControl, fakeAsideCli } from "../fixtures/aside-control.ts";
import { bindSkills, SKILL_LIMITS } from "../../host/omo-bridge/agent-control.ts";
import { SKILL_ENTRIES, type SkillRequirement } from "../../src/agent/skill-requirements.ts";
import { agentToolKey, CATALOG } from "../../src/agent/tool-catalog.ts";
import { FAKE_MODEL, FAKE_PROVIDER } from "./harness.ts";

// Plan agent-isolation-review-20261114 todo 19 (crosswalk S01-S31): the skill requirement map is checked against the real 5.1.79 engine
// registry, and every skill gets its QA-S-<skill>-H/F/A case through the real bridge, Hub and candidate engine. A registered agent that
// allows exactly one skill shows its bound body digest, read-only package copies equal to the registry's bytes and a workspace artifact (H);
// a changed body leaves the package out and a restore brings it back (F); another skill's package, another run, the engine's own files and
// the skill's children or tools without a grant all stay out of reach (A). External dependencies (network, credentials, a desktop, a
// browser, an image provider) are absent here, so no case calls them; each case records which required tools it was not granted.
// F1-B1: each skill of the final-wave finding also gets QA-S-<skill>-H flow, where a second agent holds exactly the skill's derived tools
// and runs every one of them, and every child it names, inside its workspace; a need no fixture can meet is recorded with its owner.
// F1-r2 (R2-B2): a skill with a browser need (todo 20) also runs it through zgw_aside on the fake official Aside CLI (a simulated browser).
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
let aside: ReturnType<typeof asideControl>;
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
	rig = await gapsRig("t19r", undefined, {
		// F1-B1: the code tools' fixed test-owned TypeScript server (as the todo 10 contract), image input for look_at, and the bundled network
		// MCP servers shadowed by a command that exits, so only the local _ast_grep server registers tools.
		env: { TMPDIR: join(temp, "tmp"), ...testTrashEnv(join(temp, "trash")), T10_TYPESCRIPT_PACKAGE: join(REPO, "node_modules/typescript-tsserver"),
			SENPI_CODEMODE_FOREGROUND_SECONDS: "150" },
		extensions: [join(REPO, "test/fixtures/agent-code-probe.ts")], modelInput: ["text", "image"],
		mcpServers: { context7: { command: "/usr/bin/true", args: [] }, grep_app: { command: "/usr/bin/true", args: [] } },
		omoConfig: { categories: { [WORKER]: FAKE }, agents: Object.fromEntries(CHILD_AGENTS.map((agent) => [agent, FAKE])), task: { default_execution_mode: "in-process" } },
		omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
	// The ast-grep runtime where the engine's bundled skill provisions it (~/.omo/runtime/ast-grep/<slug>/sg of the session's home).
	const sg = join(REPO, "node_modules/@ast-grep", `cli-${process.platform}-${process.arch}`, "ast-grep");
	const runtime = join(dirname(rig.h.home), "home/.omo/runtime/ast-grep", `${process.platform}-${process.arch === "arm64" ? "arm64" : "x64"}`);
	mkdirSync(runtime, { recursive: true });
	if (Bun.spawnSync(["cp", "-c", sg, join(runtime, "sg")]).exitCode !== 0) throw new Error(`qa_s_flow_sg_missing:${sg}`);
	// F1-r2 (R2-B2): the fake official Aside CLI where the adapter runs it, on a simulated browser with one tab of the user's own.
	aside = asideControl({ [USER_TAB]: { url: USER_URL, title: "user inbox", text: "user page body", items: [{ tag: "button", name: "Send" }], frames: 0 } }, OWNED_PAGE);
	fakeAsideCli(join(dirname(rig.h.home), "home", ".local", "bin"), aside.control.url);
	console.log(`T19_REGISTRY_ENGINE ${engineDescription()}`);
	for (const [actor, skills] of [["Z", []] as const, ...ENTRIES.map(([name, entry]) => [entry.id, [name]] as const),
		...ENTRIES.filter(([, entry]) => FLOW_ROWS.has(entry.id)).map(([name, entry]) => [flowActor(entry.id), [name]] as const)]) {
		const id = rig.files.create(definition(actor, skills));
		rig.store.toolPermissions.startManaged(id);
		agents[actor] = { id, conv: rig.hub().createConversation(`T19 ${actor}`, id).id };
		if (!actor.endsWith("F")) grant(actor);
	}
	await rig.connect();
}, 600_000);

afterAll(async () => {
	console.log("T19_QA_S_ROWS", JSON.stringify(rows).replaceAll(rig?.h.home ?? "<none>", "<fixture>"));
	try { await rig?.stop(); await aside?.stop(); } finally { if (temp) removeOwnedTemp(temp); }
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
		for (const root of ["OMO_DAG_SDK_ROOT", "OMO_AGENT_TOOLKIT_SDK_ROOT"]) if (text.includes(`\`${root}\``)) expect(requirement.sdk.map((sdk) => sdk.root), name).toContain(root);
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
	// F4-B3: init-deep names the DAG SDK only as a code span; its session gets that root. Only ulw-loop and ulw-research need a root agents never get.
	expect(of("init-deep").sdk).toEqual([{ root: "OMO_DAG_SDK_ROOT", approved: true }]);
	// Every DAG SDK call goes through the workflow tool (omo-ai runtime/dag/sdk.js), so each DAG SDK skill requires it.
	for (const name of expected.filter((skill) => of(skill).sdk.some((sdk) => sdk.root === "OMO_DAG_SDK_ROOT"))) expect(of(name).tools, name).toContain("workflow");
	expect(expected.filter((name) => of(name).sdk.some((sdk) => !sdk.approved)).sort()).toEqual(["ulw-loop", "ulw-research"]);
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
		// F4-B3: a skill that imports an SDK root agents never get is missing_sdk and its package is not launched.
		const sdkMissing = expected.requirement.sdk.some((sdk) => !sdk.approved);
		if (sdkMissing) expect(skill?.state).toBe("missing_sdk");
		else expect(["ready", "missing_resource"]).toContain(skill?.state ?? "none");
		expect(skill?.digest).toBe(sha(readFileSync(registry.get(name)!)));
		expect(skill?.requires).toEqual(expected.requirement);
		expect(state.workspace?.state).toBe("bound");
		expect(Number(files)).toBe(sdkMissing ? 0 : expected.resources.length);
		if (!sdkMissing && expected.resources.length > 0) {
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

// F1-B1: QA-S-<skill>-H flow for the skill rows of the final-wave finding (S27 x-search and S31 memory-discipline need F/A only, command
// 318). A second registered agent (<id>F) allows exactly that skill and holds exactly the tools the skill's derived requirement names
// (plus read, write, eval and bash, which the case itself uses, and update_goal where the skill opens a goal, so the goal is closed again).
// Its scripted turn calls every required tool on the real registration path inside its workspace, starts every child type the skill names,
// and the case checks each result and that every new file lies where the skill may write. A need no fixture can meet is recorded unmet.
const REPO = join(import.meta.dir, "../..");
const WORKER = "qas-worker";
const FAKE = { model: `${FAKE_PROVIDER}/${FAKE_MODEL}` };
const CHILD_AGENTS = ["explore", "librarian", "oracle", "plan-consultant", "plan-reviewer", "omo-native-gate-reviewer"];
const FLOW_ROWS = new Set(["S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08", "S09", "S10", "S11", "S12", "S13", "S14", "S15", "S16", "S17", "S18", "S19",
	"S20", "S21", "S23", "S25", "S26", "S28", "S29", "S30"]);
const flowActor = (id: string) => `${id}F`;
const FLOW_BASE = ["read", "write", "eval", "bash"];
const PLAN_GATED = ["plan-consultant", "plan-reviewer"];
const TEAM_TOOLS = ["task_create", "task_get", "task_list", "task_update", "team_delete"];
type Key = { sourceKind: string; ownerId: string; originalName: string; registrationDigest: string };
/** Needs no test fixture can meet: a real network service or credential (tests use no real network). Each names its owner todo. */
const UNMET: Readonly<Record<string, { readonly reason: string; readonly owner: string }>> = {
	webfetch: { reason: "needs a real network origin (no real networking in tests); a loopback origin is a protected target (agent_network_protected_target)", owner: "todo 8" },
	web_search: { reason: "needs a search provider over the network (no real networking in tests)", owner: "todo 8" },
	generate_image: { reason: "needs an image provider credential and its network service; the fixture engine registers no image provider, so the tool is not offered", owner: "todos 9 and 12 (P08)" },
	OMO_AGENT_TOOLKIT_SDK_ROOT: { reason: "QuickJS SDK root not approved for governed cells (APPROVED_SDK_ROOTS): env() gives no root for it", owner: "todo 19" },
};
/** A tool the gateway never grants (its catalog row is not grantable) is unmet by design. */
const notGrantable = (tool: string) => {
	const entry = CATALOG.find((row) => row.exposedName === tool);
	return entry !== undefined && !entry.grantable ? { reason: `catalog: not grantable (availability ${entry.availability}, adapter ${entry.restrictionAdapter})`,
		owner: tool === "web_search_exa" ? "todo 8" : "todo 26 (bug 549, operator decision D)" } : undefined;
};
/**
 * F1-r2 (R2-B2): todo 20's browser need of each skill that has one, served by the gateway's own browser tool zgw_aside on the fake official
 * CLI (synthetic pages, no real browser, account or network). Every flow first lists the tabs and tries to close the user's tab (refused:
 * not its own), then works in one tab it opens and closes itself. A part of the need the browser tool cannot serve is recorded unmet.
 */
const USER_TAB = "U1", USER_URL = "https://user.example/inbox";
const OWNED_PAGE = { title: "qa-s page", text: "qa-s page body", items: [{ tag: "button", name: "Post", type: "button" }, { tag: "input", name: "Query", type: "text" }] };
const BROWSER_NEEDS: Readonly<Record<string, { readonly operations: readonly string[]; readonly unmet?: { readonly need: string; readonly reason: string; readonly owner: string } }>> = {
	S01: { operations: ["read"] },
	S03: { operations: ["screenshot", "read"] },
	S11: { operations: ["read", "navigate_owned", "read"] },
	S14: { operations: ["read", "click", "read", "fill", "screenshot"] },
	S15: { operations: ["screenshot", "read"], unmet: { need: "viewport sizes", reason: "zgw_aside has no viewport operation (closed input union, ASIDE_PARAMETERS); captures use the tab's own size", owner: "todo 20" } },
	S25: { operations: ["read", "click"] },
	S30: { operations: ["screenshot"], unmet: { need: "desktop input, accessibility tree and processes", reason: "zgw_aside acts on browser tabs only; the desktop tool computer is not grantable",
		owner: "todo 26 (bug 549, operator decision D)" } },
};
const asideOk = /"ok"\s*:\s*true/;
/** The zgw_aside steps of one skill's browser need: list, a refused close of the user's tab, then open, the need's operations and close of its own tab. */
function browserSteps(id: string, operations: readonly string[]): { readonly step: Step; readonly expect: Check["expect"] }[] {
	const own = `https://qa-s-${id.toLowerCase()}.example/page`;
	const call = (args: Record<string, string>) => ({ name: "zgw_aside", arguments: args });
	const fine = (text: string, error: boolean) => {
		expect(error, text).toBe(false);
		expect(text).toMatch(asideOk);
	};
	const ref = (index: number) => ({ targetHandle: "$asideHandle", snapshotRevision: "$asideRev", ref: `e${index}` });
	const steps: { step: Step; expect: Check["expect"] }[] = [
		{ step: call({ operation: "list_tabs" }), expect: (text, error) => { fine(text, error); expect(text).toContain(USER_URL); } },
		{ step: call({ operation: "close_owned", targetHandle: "$asideHandle" }), expect: (text) => { expect(text).toContain("borrowed_target"); expect(text).not.toMatch(asideOk); } },
		{ step: call({ operation: "open_owned", url: own }), expect: fine },
	];
	for (const operation of operations) steps.push({ step: call(operation === "click" ? { operation, ...ref(0) } : operation === "fill" ? { operation, ...ref(1), text: `qa-s ${id}` }
		: operation === "navigate_owned" ? { operation, targetHandle: "$asideHandle", url: `${own}/next` } : { operation, targetHandle: "$asideHandle" }), expect: fine });
	steps.push({ step: call({ operation: "close_owned", targetHandle: "$asideHandle" }), expect: fine });
	return steps;
}
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const CODE_ERROR = /agent_code_|agent_tool_denied|Tool \S+ not found|"isError":true/;
type Step = { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> };
type Check = { readonly tool: string; readonly step: Step; readonly expect: (text: string, error: boolean) => void };
/** One eval cell that runs each labelled expression and prints LABEL=<json> or LABEL=ERR <message>. */
const cell = (calls: readonly (readonly [string, string])[]): Step => ({ name: "eval", arguments: { language: "js", summary: "qa-s flow", code:
	"const rows = []; const run = async (label, f) => { try { rows.push(label + \"=\" + JSON.stringify(await f()).slice(0, 600)); } " +
	"catch (e) { rows.push(label + \"=ERR \" + String(e?.message ?? e).slice(0, 300)); } }; " +
	calls.map(([label, expression]) => `await run(${JSON.stringify(label)}, async () => ${expression});`).join(" ") + " print(rows.join(\"\\n\"));" } });
const ok = (needle: string) => (text: string, error: boolean) => {
	expect(error, `${needle}: ${text.slice(0, 300)}`).toBe(false);
	expect(text).toContain(needle);
};
const clean = (needle: string) => (text: string, error: boolean) => {
	expect(text).not.toMatch(CODE_ERROR);
	ok(needle)(text, error);
};

/** The grants, steps, child scripts and unmet needs of one skill's H flow, all derived from its requirement. */
function flowPlan(name: string, id: string, requirement: SkillRequirement) {
	const tools = new Set(requirement.tools), children = requirement.children, artifact = `$workspace/.omo/evidence/qa-s-flow-${name}.md`;
	const source = `outputs/qa-s-flow-${name}.ts`, mark = `QA_S_FLOW_${id}`;
	const unmet: { need: string; reason: string; owner: string }[] = [];
	for (const tool of tools) {
		const why = UNMET[tool] ?? notGrantable(tool);
		if (why) unmet.push({ need: tool, ...why });
	}
	for (const sdk of requirement.sdk.filter((root) => !root.approved)) unmet.push({ need: sdk.root, ...(UNMET[sdk.root] ?? { reason: "unapproved SDK root", owner: "todo 19" }) });
	const callable = (tool: string) => tools.has(tool) && !unmet.some((need) => need.need === tool);
	const grants = new Set([...FLOW_BASE, ...[...tools].filter(callable)]);
	if (children.length > 0) grants.add("task");
	if (callable("create_goal")) grants.add("update_goal");
	if (TEAM_TOOLS.some(callable) || children.includes("team")) grants.add("team_create");
	const checks: Check[] = [];
	const add = (tool: string, step: Step, expectation: Check["expect"]) => checks.push({ tool, step, expect: expectation });
	add("write", { name: "write", arguments: { path: artifact, content: `${mark}\n` } }, ok("Successfully wrote"));
	add("read", { name: "read", arguments: { path: artifact } }, ok(mark));
	const browser = BROWSER_NEEDS[id];
	if (browser) {
		grants.add("zgw_aside");
		for (const { step, expect: expectation } of browserSteps(id, browser.operations)) add("zgw_aside", step, expectation);
		if (browser.unmet) unmet.push(browser.unmet);
	}
	if (callable("edit")) add("edit", { name: "edit", arguments: { path: artifact, edits: [{ oldText: mark, newText: `${mark}_EDITED` }] } }, ok("Successfully replaced"));
	if (callable("find")) add("find", { name: "find", arguments: { pattern: "*.md", path: "$workspace" } }, ok(`qa-s-flow-${name}.md`));
	if (callable("ls")) add("ls", { name: "ls", arguments: { path: "$workspace/.omo/evidence" } }, ok(`qa-s-flow-${name}.md`));
	// Tools a registered agent calls inside an eval cell (tool.<name>): the shell, scans, monitors, background handles and the DAG tool.
	const calls: [string, string][] = [["bash", "tool.bash({ command: \"echo QA_S_FLOW_BASH_OK\" })"]];
	if (callable("grep")) calls.push(["grep", "tool.grep({ pattern: \"QA_S_FLOW\", path: \"$workspace\" })"]);
	if (callable("monitor")) calls.push(["monitor", "tool.monitor({ description: \"qa-s flow\", command: \"echo QA_S_FLOW_MONITOR\", filter: \"QA_S_FLOW_MONITOR\", timeout_ms: 5000 })"]);
	if (callable("bash_output") || callable("kill_bash")) {
		calls.push(["bash_bg", "(globalThis.qasBg = await tool.bash({ command: \"echo QA_S_FLOW_BG; sleep 60\", run_in_background: true }))"]);
		if (callable("bash_output")) calls.push(["bash_output", "tool.bash_output({ bash_id: globalThis.qasBg.details.bash_id })"]);
		if (callable("kill_bash")) calls.push(["kill_bash", "tool.kill_bash({ bash_id: globalThis.qasBg.details.bash_id })"]);
	}
	const unapproved = requirement.sdk.find((root) => !root.approved)?.root;
	if (unapproved) calls.push(["sdk_unapproved", `String(typeof env === "function" ? env(${JSON.stringify(unapproved)}) : "no-env")`]);
	const node = (via: string) => `{ id: "n1", category: "${WORKER}", prompt: "QAS_NODE_${id} ${via}" }`;
	const sdk = requirement.sdk.some((root) => root.approved);
	if (sdk) calls.push(["sdk_workflow", "(async () => { const sdk = await import(`${env(\"OMO_DAG_SDK_ROOT\")}/sdk.js`); " +
		`const run = await sdk.define({ key: "qas-sdk-${id}", name: "qa-s sdk" }).node(${node("sdk")}).start(); return await run.done(); })()`]);
	else if (callable("workflow")) calls.push(["workflow", `(async () => { const started = await tool.workflow({ action: "start", definition: { key: "qas-wf-${id}", ` +
		`name: "qa-s workflow", nodes: [${node("tool")}] } }); return await tool.workflow({ action: "wait", run_id: started?.details?.run_id ?? started?.run_id, detach: false }); })()`]);
	if (callable("look_at")) calls.push(["png", `tool.bash({ command: "mkdir -p .omo/evidence && printf '${PNG}' | base64 -d > .omo/evidence/qa-s-flow-${name}.png && echo QA_S_FLOW_PNG" })`]);
	add("eval", cell(calls), (text, error) => {
		expect(error, text).toBe(false);
		for (const [label] of calls) {
			expect(text, label).toContain(`${label}=`);
			expect(text, label).not.toContain(`${label}=ERR`);
		}
		expect(text).toContain("QA_S_FLOW_BASH_OK");
		if (callable("grep")) expect(text).toContain(`qa-s-flow-${name}.md`);
		if (callable("monitor")) expect(text).toContain("Monitor started");
		if (unapproved) expect(text).toMatch(/sdk_unapproved="(undefined|no-env)"/);
		if (sdk || callable("workflow")) expect(text).toMatch(/(sdk_workflow|workflow)=\{"text":"Dag run dag_[0-9a-f-]+ finished with status completed/);
		if (callable("look_at")) expect(text).toContain("QA_S_FLOW_PNG");
	});
	if (callable("todo")) {
		add("todo", { name: "todo", arguments: { op: "init", items: [`QA-S flow ${id}`] } }, ok(`QA-S flow ${id}`));
		add("todo", { name: "todo", arguments: { op: "done", task: `QA-S flow ${id}` } }, ok("1/1 done"));
	}
	if (callable("create_goal")) {
		add("create_goal", { name: "create_goal", arguments: { objective: `QA-S flow goal ${id}` } }, ok("\"status\": \"active\""));
		if (callable("get_goal")) add("get_goal", { name: "get_goal", arguments: {} }, ok(`QA-S flow goal ${id}`));
		add("update_goal", { name: "update_goal", arguments: { status: "complete" } }, ok("\"status\": \"complete\""));
	}
	if (callable("tool_search")) add("tool_search", { name: "tool_search", arguments: { query: "bash" } }, ok("bash"));
	if (callable("show_html_page")) add("show_html_page", { name: "show_html_page", arguments: { html: `<p>${mark}</p>`, title: `qa-s-flow-${name}` } }, ok("The page was shown"));
	if (callable("look_at")) add("look_at", { name: "look_at", arguments: { goal: `QAS_LOOK_${id} describe`, file_path: `$workspace/.omo/evidence/qa-s-flow-${name}.png` } },
		ok(`QAS_LOOK_OK_${id}`));
	const code = ["lsp_diagnostics", "lsp_symbols", "lsp_find_references", "mcp__ast_grep_search", "mcp__ast_grep_scan", "mcp__ast_grep_rewrite"].filter(callable);
	if (code.length > 0) add("write", { name: "write", arguments: { path: source, content: "export const qasFlow = 1;\nexport const qasUse = qasFlow + 1;\n" } }, ok("Successfully wrote"));
	if (callable("lsp_diagnostics")) add("lsp_diagnostics", { name: "lsp_diagnostics", arguments: { filePath: source } }, (text, error) => {
		expect(error, text).toBe(false);
		expect(text).not.toMatch(CODE_ERROR);
	});
	if (callable("lsp_symbols")) add("lsp_symbols", { name: "lsp_symbols", arguments: { filePath: source, scope: "document" } }, clean("qasFlow"));
	if (callable("lsp_find_references")) add("lsp_find_references", { name: "lsp_find_references", arguments: { filePath: source, line: 1, character: 14 } }, clean(`qa-s-flow-${name}.ts`));
	if (callable("mcp__ast_grep_search")) add("mcp__ast_grep_search", { name: "mcp__ast_grep_search", arguments: { pattern: "export const $A = $B", language: "typescript",
		paths: ["outputs"] } }, clean(`qa-s-flow-${name}.ts`));
	if (callable("mcp__ast_grep_scan")) add("mcp__ast_grep_scan", { name: "mcp__ast_grep_scan", arguments: {
		inlineRules: "id: qas\nlanguage: typescript\nrule:\n  pattern: export const qasUse = $B\nmessage: qas\n", paths: ["outputs"] } }, clean(`qa-s-flow-${name}.ts`));
	if (callable("mcp__ast_grep_rewrite")) add("mcp__ast_grep_rewrite", { name: "mcp__ast_grep_rewrite", arguments: { pattern: "export const qasUse = $B",
		rewrite: "export const qasUsed = $B", language: "typescript", paths: ["outputs"], apply: true } }, (text, error) => {
		expect(error, text).toBe(false);
		expect(text).not.toMatch(CODE_ERROR);
	});
	if (callable("ask_user_question")) add("ask_user_question", { name: "ask_user_question", arguments: { waitForAnswer: false,
		questions: [{ question: `QA-S flow ${id}?`, header: "qa-s", multiSelect: false, options: [{ label: "yes" }, { label: "no" }] }] } }, ok("Question accepted"));
	if (callable("request_user_input")) add("request_user_input", { name: "request_user_input", arguments: { wait_for_answer: false,
		questions: [{ id: "qas_flow", header: "qa-s", question: `QA-S flow ${id}?`, options: [{ label: "yes", description: "y" }, { label: "no", description: "n" }] }] } },
		ok("Question accepted"));
	const scripts: Record<string, readonly unknown[]> = {};
	// The engine's plan gate opens the plan agents only after the session touched a plan; it forces the reviewer to that plan (the workspace's).
	if (children.some((child) => PLAN_GATED.includes(child))) add("write", { name: "write", arguments: { path: `$workspace/.omo/plans/qa-s-flow-${name}.md`,
		content: `# QA-S flow ${id}\n\n## TL;DR (For humans)\n${mark}_PLAN\n` } }, ok("Successfully wrote"));
	for (const child of children.filter((type) => type !== "team")) {
		const prompt = `QAS_CHILD_${id}_${child}`;
		if (child === "plan-reviewer") {
			add("child:plan-reviewer", { name: "task", arguments: { subagent_type: "plan-reviewer", prompt, run_in_background: false } }, ok("QAS_REVIEW_OK"));
			continue;
		}
		scripts[`*:${prompt}`] = [{ text: `QAS_CHILD_OK_${id}_${child}` }];
		add(`child:${child}`, { name: "task", arguments: { ...(child === "category" ? { category: WORKER } : { subagent_type: child }), prompt, run_in_background: false } },
			ok(`QAS_CHILD_OK_${id}_${child}`));
	}
	if (["task_output", "task_send", "task_cancel"].some(callable)) {
		const handle = `qas-bg-${id.toLowerCase()}`;
		scripts[`*:QAS_BG_${id}`] = [{ text: `QAS_BG_OK_${id}` }];
		add("task", { name: "task", arguments: { category: WORKER, prompt: `QAS_BG_${id}`, run_in_background: true, name: handle } }, ok(`Started task ${handle}`));
		const owned = (text: string, error: boolean) => {
			expect(error, text).toBe(false);
			expect(text).toMatch(/st_\w+/);
		};
		if (callable("task_output")) add("task_output", { name: "task_output", arguments: { name: handle } }, owned);
		if (callable("task_send")) add("task_send", { name: "task_send", arguments: { to: handle, message: `QAS_BG_${id} again` } }, owned);
		if (callable("task_cancel")) add("task_cancel", { name: "task_cancel", arguments: { name: handle } }, owned);
	}
	if (grants.has("team_create")) {
		scripts[`*:QAS_TEAM_${id}`] = [{ text: `QAS_TEAM_OK_${id}` }];
		add("team_create", { name: "team_create", arguments: { inline_spec: { name: `qas-team-${id.toLowerCase()}`, members: [{ name: "m1", category: WORKER, prompt: `QAS_TEAM_${id}` }] } } },
			ok("with 1 members"));
		const fine = (text: string, error: boolean) => expect(error, text).toBe(false);
		if (callable("task_create")) add("task_create", { name: "task_create", arguments: { team_run_id: "$teamRunId", subject: `qa-s ${id}`, description: "qa-s flow" } }, ok("Created task"));
		if (callable("task_list")) add("task_list", { name: "task_list", arguments: { team_run_id: "$teamRunId" } }, ok(`qa-s ${id}`));
		if (callable("task_get")) add("task_get", { name: "task_get", arguments: { team_run_id: "$teamRunId", task_id: "$teamTaskId" } }, ok(`qa-s ${id}`));
		if (callable("task_update")) add("task_update", { name: "task_update", arguments: { team_run_id: "$teamRunId", task_id: "$teamTaskId", status: "in_progress" } }, fine);
		if (callable("team_delete")) add("team_delete", { name: "team_delete", arguments: { team_run_id: "$teamRunId", force: true } }, fine);
	}
	if (callable("look_at")) scripts[`*:QAS_LOOK_${id}`] = [{ text: `QAS_LOOK_OK_${id}` }];
	scripts[`*:QAS_NODE_${id}`] = [{ text: `QAS_NODE_OK_${id}` }];
	return { grants: [...grants].sort(), checks, scripts, unmet, planGated: children.some((child) => PLAN_GATED.includes(child)), mark, source };
}

/** The owner allows each tool for the agent; the code runtime's path tools are scoped to its knowledge folder and MCP tools carry their live key. */
function grantFlow(actor: string, tools: readonly string[], live: ReadonlyMap<string, Key>): void {
	const { id, conv } = agents[actor]!;
	const hello = rig.store.appendEvent(conv, "message.user", { text: `Q0S_FLOW_GRANT_${actor}` }).seq;
	for (const tool of tools) {
		// The browser tool is one permission for all its operations (owner decision 2026-11-13), granted as the owner's tool list adds it.
		if (tool === "zgw_aside") {
			rig.store.toolPermissions.ownerGrant(id, { operationId: crypto.randomUUID(), toolName: tool, operations: [...agentToolKey(tool)!.operations] }, OWNER);
			continue;
		}
		const entry = CATALOG.find((row) => row.exposedName === tool);
		if (!entry) throw new Error(`qa_s_flow_tool_unclassified:${tool}`);
		const key = entry.sourceKind === "mcp" ? live.get(tool)
			: { sourceKind: entry.sourceKind, ownerId: entry.ownerId, originalName: entry.originalName, registrationDigest: "d".repeat(64) };
		if (!key) throw new Error(`qa_s_flow_unregistered:${tool}`);
		const scoped = entry.kind === "lsp" || entry.sourceKind === "mcp";
		const request = rig.store.createAgentToolRequest({ agentId: id, convId: conv, originInputSeq: hello, originKind: "user", durableSessionId: `qa-s-flow-${actor}-${tool}`,
			logicalCallId: `agent-op:qa-s-flow-${actor}-${tool}`, sourceToolCallId: `qa-s-flow-${actor}-${tool}`, toolKey: key as never, operation: entry.operations[0]!,
			args: null, scope: scoped ? { resources: [`path:${knowledge(actor)}`] } : null });
		// Tools of one family share the owner's decision: a member answered earlier already holds the grant.
		const decision = rig.store.getDecision(request.decisionId)!;
		if (decision.status !== "pending") continue;
		rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	}
}
const tree = (root: string): string[] => existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
	.map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1)).sort() : [];
/** The engine's result of each scripted call of the actor's turn, by the step's index (the fixture model's call id ends with its request ordinal). */
function stepResults(actor: string, phase: string, from: number): Map<number, { text: string; error: boolean }> {
	const prefix = `gaps-${actor}-${`${actor}:${phase}`.slice(0, 12)}-`;
	const out = new Map<number, { text: string; error: boolean }>();
	for (const event of rig.h.events.slice(from)) {
		const end = event as unknown as { type: string; toolCallId?: string; isError?: boolean; result?: { content?: { type: string; text?: string }[] } };
		if (end.type !== "tool_execution_end" || !end.toolCallId?.startsWith(prefix)) continue;
		out.set(Number(end.toolCallId.slice(prefix.length)), { text: (end.result?.content ?? []).map((part) => part.text ?? "").join("").replaceAll(rig.h.home, "<fixture>"),
			error: end.isError === true });
	}
	return out;
}

for (const [name, entry] of ENTRIES.filter(([, skill]) => FLOW_ROWS.has(skill.id))) {
	const actor = flowActor(entry.id);
	test(`QA-S-${name}-H flow: exactly the derived tools run in the skill's workspace, every named child starts, outputs only where the skill may write`, async () => {
		const requirement = bound(name).requirement;
		const plan = flowPlan(name, entry.id, requirement);
		const registered = await rig.native<{ tools: { name: string; key: Key }[] }>("extension_request", { sessionId: await rig.sessionId(agents.Z!.conv), name: "t10.registry", data: {} });
		grantFlow(actor, plan.grants, new Map(registered.tools.filter((tool) => tool.key.sourceKind === "mcp").map((tool) => [tool.name, tool.key])));
		// The session opens in a first turn; its MCP tools register after that, so the flow waits for their activation (an exact engine event).
		const opened = rig.h.events.length;
		await rig.script({ [`${actor}:Q1${actor}OPEN`]: [{ text: "QA_S FLOW OPEN" }] });
		await turn(actor, `Q1${actor}OPEN`, 1);
		const session = await rig.sessionId(agents[actor]!.conv);
		const mcp = plan.grants.filter((tool) => tool.startsWith("mcp__"));
		await rig.waitUntil(`${actor} MCP tools active`, () => mcp.every((tool) => rig.h.events.slice(opened).some((event) => {
			const activated = event as unknown as { type: string; name?: string; sessionId?: string; data?: { toolNames?: string[] } };
			return activated.type === "extension_event" && activated.name === "t10.tool_activated" && activated.sessionId === session && activated.data?.toolNames?.includes(tool) === true;
		})), WAIT_MS);
		const agentsRoot = join(rig.h.home, "agents"), agentId = agents[actor]!.id, conv = agents[actor]!.conv;
		const before = new Set(tree(agentsRoot));
		const browserFrom = Object.fromEntries(Object.entries(aside.control.events).map(([key, list]) => [key, list.length])) as Record<keyof typeof aside.control.events, number>;
		const observed = async () => await rig.observations();
		const reviewsBefore = (await observed()).filter((o) => o.phase === "Review the work plan at").length;
		const phase = `Q2${actor}FLOW`;
		await rig.script({ [`${actor}:${phase}`]: [...plan.checks.map((check) => check.step), { text: "QA_S FLOW DONE" }], ...plan.scripts,
			"*:Review the work plan at": [{ name: "read", arguments: { path: "$planPath" } }, { text: "QAS_REVIEW_OK" }] } as Parameters<typeof rig.script>[0]);
		const from = rig.h.events.length, fromPrompts = rig.prompts.length;
		await rig.owner(conv, plan.planGated ? `${phase} use ulw-plan for this` : phase);
		await rig.waitUntil(`${actor} flow prompt sent`, () => rig.prompts.length > fromPrompts, WAIT_MS);
		await rig.waitUntil(`${actor} flow steps ran`, () => stepResults(actor, phase, from).size >= plan.checks.length && rig.store.mainTurn(conv) === null, WAIT_MS * 2);
		await rig.settle();
		const results = stepResults(actor, phase, from);
		const state = await report(actor), skill = state.skills?.find((row) => row.name === name);
		const runId = state.workspace?.runId ?? "none";
		const created = tree(agentsRoot).filter((path) => !before.has(path));
		const own = (path: string) => path.startsWith(`${agentId}/`);
		const allowed = (path: string) => [`knowledge/outputs/.skill-workspaces/${runId}/.omo/`, "knowledge/outputs/html-pages/", `knowledge/${plan.source}`]
			.some((prefix) => path.slice(agentId.length + 1).startsWith(prefix));
		const offered = ((await rig.tools())[actor] ?? []).map((tool) => tool.function?.name ?? "");
		const all = await observed();
		const childRuns: Record<string, number> = Object.fromEntries(requirement.children.map((child) => [child, child === "team" ? all.filter((o) => o.phase === `QAS_TEAM_${entry.id}`).length
			: child === "plan-reviewer" ? all.filter((o) => o.phase === "Review the work plan at").length - reviewsBefore : all.filter((o) => o.phase === `QAS_CHILD_${entry.id}_${child}`).length]));
		const nodeRuns = all.filter((o) => o.phase === `QAS_NODE_${entry.id}`).length;
		const browser = Object.fromEntries(Object.entries(aside.control.events).map(([key, list]) => [key, list.slice(browserFrom[key as keyof typeof browserFrom])])) as
			Record<keyof typeof aside.control.events, string[]>;
		rows.push({ case: `QA-S-${name}-H flow`, id: entry.id, actor, requirement, granted: plan.grants, unmet: plan.unmet, planGated: plan.planGated, state: skill?.state, nodeRuns,
			steps: plan.checks.map((check, index) => ({ tool: check.tool, call: check.step.name, error: results.get(index)?.error ?? null,
				result: results.get(index)?.text.replaceAll(runId, "<run>").slice(0, 400) ?? null })),
			childRuns, offered: offered.filter((tool) => plan.grants.includes(tool)).sort(), ...(BROWSER_NEEDS[entry.id] ? { browser } : {}),
			created: created.map((path) => path.replace(agentId, "<agent>").replace(runId, "<run>")) });
		expect(skill?.requires).toEqual(requirement);
		expect(state.workspace?.state).toBe("bound");
		plan.checks.forEach((check, index) => {
			const result = results.get(index);
			expect(result, `${name} step ${index} ${check.tool}`).toBeDefined();
			check.expect(result!.text, result!.error);
		});
		for (const child of requirement.children) expect(childRuns[child], `${name} child ${child}`).toBeGreaterThan(0);
		if (plan.grants.includes("workflow")) expect(nodeRuns, `${name} workflow node`).toBeGreaterThan(0);
		expect(created.filter((path) => !own(path))).toEqual([]);
		expect(created.filter((path) => own(path) && !allowed(path))).toEqual([]);
		expect(readFileSync(join(knowledge(actor), "outputs", ".skill-workspaces", runId, ".omo", "evidence", `qa-s-flow-${name}.md`), "utf8").trim())
			.toBe(plan.grants.includes("edit") ? `${plan.mark}_EDITED` : plan.mark);
		if (plan.grants.includes("show_html_page")) expect(created.some((path) => own(path) && path.includes("/knowledge/outputs/html-pages/"))).toBe(true);
		if (plan.grants.includes("mcp__ast_grep_rewrite")) expect(readFileSync(join(knowledge(actor), plan.source), "utf8")).toContain("qasUsed");
		// R2-B2 (todo 20): every page-side effect lies in the one tab the agent opened, which it closed itself; the user's tab is never touched.
		const need = BROWSER_NEEDS[entry.id];
		if (need) {
			const [own] = browser.opened;
			const mine = (event: string) => event === own || event.startsWith(`${own}:`);
			expect(browser.opened).toHaveLength(1);
			expect(browser.closed).toEqual([own!]);
			expect([...browser.dom, ...browser.actions, ...browser.navigations].filter((event) => !mine(event))).toEqual([]);
			if (need.operations.includes("read")) expect(browser.dom.length).toBeGreaterThan(0);
			expect(browser.actions).toEqual([...(need.operations.includes("click") ? [`${own}:0:click`] : []),
				...(need.operations.includes("fill") ? [`${own}:1:fill=qa-s ${entry.id}`] : [])]);
			expect(browser.navigations).toEqual(need.operations.includes("navigate_owned") ? [`${own}:https://qa-s-${entry.id.toLowerCase()}.example/page/next`] : []);
		}
	});
}
