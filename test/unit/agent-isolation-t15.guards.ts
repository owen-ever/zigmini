import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type * as ApplyPatch from "../../src/engine/apply-patch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { engineSource, fileSection } from "./agent-isolation-t13.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 15 (workflow nodes, workpool workers and team members of a governed session take
// its authority through the todo 14 transfer channel). They build the E2 omo-ai omo-task.js with this tree's sections of the candidate
// patches applied by the gateway's applier, in the manifest's order, and evaluate three of its pieces with stand-ins for the bundle's
// other parts: the workpool's worker resolve, the host-session open's transfer step and the refusal text the task tool shows. No guard
// starts a process or opens a socket.

const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t15.patch";
const TASK = "omo-ai/plugin/extensions/omo-task.js";
const LINEAGE = Symbol.for("senpi.agentLineage");

/** Engine regions killed by ENGINE_GUARDS: the three replaced pieces of omo-task.js (one bundle line each). */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+resolve:function(e,n){", lines: 1 },
	{ file: PATCH, anchor: "+zgwT=await(async t=>{", lines: 1 },
	{ file: PATCH, anchor: "+zgwRefusals={", lines: 1 },
	{ file: PATCH, anchor: "+function Fre(e,t,n){", lines: 1 },
];

class Us extends Error {
	constructor(readonly code: string, message: string) {
		super(message);
	}
}
class AE extends Error {
	constructor(readonly failure: { kind: string; message: string; cause?: unknown }) {
		super(failure.message);
	}
}
type Caller = { sessionId: string; rootSessionId: string; depth: number; cwd: string };
type Options = { planner: (spec: Record<string, unknown>) => unknown; config: Record<string, unknown>; executionModeGate?: { current: () => string | undefined } };
type Resolved = { start: Record<string, unknown>; plan: unknown };
type Lineage = { governed: (id: string) => boolean; transfer: (parent: string, task: string) => Promise<unknown> };
export interface Modules {
	readonly root: string;
	readonly engine: () => Promise<EngineT15>;
}
type SkillLineage = { governed: (id: string | undefined) => boolean; skillRefusal: (id: string, skills: unknown[]) => string | undefined };
type Skill = { name: string; content: string; location?: string };
type Materialized = { nodes: { nodeId: string; effectivePrompt: string }[]; diagnostics: { kind: string; skill: string }[] };
type MaterializerOptions = { cwd: string; store: { paths: { root: string } }; loadSkills?: (names: string[], cwd: string) => { resolved: string[]; skills: Skill[]; prepend: string };
	sessionId?: () => string | undefined; homeDir?: string; extraDirs?: string[] };
export interface EngineT15 {
	resolve(options: Options): (caller: Caller, spec: Record<string, unknown>) => Resolved;
	transfer(spec: Record<string, unknown>, lineage: Lineage | undefined): Promise<unknown>;
	refusal(failure: { message?: unknown; cause?: unknown }): string | undefined;
	/** The shared governed skill check (task prompts and workflow nodes) against a stand-in lineage registry. */
	skillCheck(lineage: SkillLineage | undefined): (sessionId: string | undefined, skills: unknown[]) => void;
	/** The workflow skill materializer (zre/Fre/Lre) with a stand-in lineage, fs and default loader; `writes` records the skills file writes. */
	materializer(lineage: SkillLineage | undefined, options: MaterializerOptions): { run: ((input: { runId: string; definition: { nodes: Record<string, unknown>[] }; at: string }) => Materialized)
		& { check: (node: Record<string, unknown> | undefined) => void };
		writes: string[]; dirs: unknown[][]; loaderOptions: unknown[] };
}

const between = (text: string, from: string, to: string, include = false) => {
	const start = text.indexOf(from);
	const end = text.indexOf(to, start + from.length);
	if (start < 0 || end < 0) throw new Error(`omo_task_piece_missing:${from}`);
	return text.slice(start, include ? end + to.length : end);
};
const arrowFunction = (text: string, from: string) => {
	const start = text.indexOf(from);
	if (start < 0) throw new Error(`omo_task_piece_missing:${from}`);
	let depth = 0;
	for (let i = start + from.length - 1; i < text.length; i++) {
		if (text[i] === "{") depth++;
		else if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1);
	}
	throw new Error(`omo_task_piece_unclosed:${from}`);
};

async function loadEngine(root: string, applier: typeof ApplyPatch): Promise<EngineT15> {
	const candidate = JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-candidate.manifest.json"), "utf8")) as
		{ patches: string[]; files: { path: string; originalSha256: string }[] };
	let text = readFileSync(join(engineSource(), "node_modules", TASK), "utf8");
	strictEqual(createHash("sha256").update(text).digest("hex"), candidate.files.find((file) => file.path === `node_modules/${TASK}`)?.originalSha256, `E2 ${TASK}`);
	for (const patch of candidate.patches) {
		const section = fileSection(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), TASK);
		if (section === undefined) continue;
		const next = applier.applyPatch(section, () => text).get(TASK);
		if (next === undefined) throw new Error(`patch_section_missing:${patch}:${TASK}`);
		text = next;
	}
	const helpers = between(text, "function JY(e){", "var VY=");
	const resolve = between(text, "resolve:function(e,n){let r={...n,parent_session_id:e.sessionId", ",request:function(o){").slice("resolve:".length);
	const step = between(text, "zgwT=await(async t=>{", `(globalThis[Symbol.for("senpi.agentLineage")]);`, true)
		.replace(`(globalThis[Symbol.for("senpi.agentLineage")]);`, "(lineage);");
	const refusals = `${between(text, "zgwRefusals={", "zgwChildRefusal=e=>{")}${arrowFunction(text, "zgwChildRefusal=e=>{")}`;
	const check = () => arrowFunction(text, "zgwSkillCheck=(e,t)=>{").slice("zgwSkillCheck=".length).replace(`globalThis[Symbol.for("senpi.agentLineage")]`, "lineage");
	return {
		resolve: (options) => new Function("t", "Us", `${helpers}return ${resolve};`)(options, Us),
		transfer: (spec, lineage) => new Function("e", "AE", "lineage", `return (async () => { let zgwT; ${step} return zgwT; })();`)({ spec }, AE, lineage),
		refusal: (failure) => new Function(`let zgwRefusals, zgwChildRefusal; ${refusals}; return zgwChildRefusal;`)()(failure),
		skillCheck: (lineage) => new Function("lineage", `return ${check()};`)(lineage),
		materializer: (lineage, options) => {
			const writes: string[] = [], dirs: unknown[][] = [], loaderOptions: unknown[] = [];
			const fs = { mkdirSync: (...args: unknown[]) => { dirs.push(args); }, writeFileSync: (path: string) => { writes.push(path); } };
			const prepend = (skills: Skill[], prompt: string) => `${skills.map((skill) => `<skill name="${skill.name}">\n${skill.content}\n</skill>\n\n`).join("")}${prompt}`;
			const defaultLoader = (loader: unknown) => (loaderOptions.push(loader), () => ({ resolved: [], skills: [], prepend: "" }));
			const zre = new Function("Nre", "w6", "O6", "qre", "Dre", "jre", "zgwSkillCheck", `${between(text, "function Lre(e,t,n){", "function Ure(e,t){")}return zre;`)(
				createHash, prepend, defaultLoader, join, fs, dirname, new Function("lineage", `return ${check()};`)(lineage));
			return { run: zre(options), writes, dirs, loaderOptions };
		},
	};
}

export async function load(_src: string, root: string): Promise<Modules> {
	let engine: Promise<EngineT15> | undefined;
	return { root, engine: () => engine ??= (async () => loadEngine(root, await import(join(root, "src/engine/apply-patch.ts"))))() };
}

/** A governed session as the lineage registry (permission-system/dispatch.js) reports it, for the duration of `run`. */
async function governedRegistry<T>(ids: readonly string[], run: () => T | Promise<T>): Promise<T> {
	const registry = globalThis as Record<symbol, unknown>;
	const saved = registry[LINEAGE];
	registry[LINEAGE] = { governed: (id: string) => ids.includes(id) };
	try {
		return await run();
	} finally {
		registry[LINEAGE] = saved;
	}
}
const CALLER: Caller = { sessionId: "parent-1", rootSessionId: "parent-1", depth: 0, cwd: "/knowledge" };
const plan = (extra: Record<string, unknown> = {}) => ({ kind: "plan", plan: { model: "openai/fixture", allowedSubagents: [], ...extra } });
const options = (config: Record<string, unknown>, gate?: string): Options => ({ planner: () => plan(), config: { max_depth: 3, ...config },
	...(gate === undefined ? {} : { executionModeGate: { current: () => gate } }) });

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T15 engine: a governed parent's workpool worker resolves in process mode with the parent's lineage (it inherits over the channel)", run: async (m) => {
		const e = await m.engine();
		const resolved = await governedRegistry(["parent-1"], () => e.resolve(options({ default_execution_mode: "process" }))(CALLER, { category: "c", prompt: "x" }));
		deepStrictEqual(resolved.start, { category: "c", prompt: "x", parent_session_id: "parent-1", root_session_id: "parent-1", depth: 1, cwd: "/knowledge",
			execution_mode: "process" });
	} },
	{ name: "T15 engine: the worker's mode still follows the plan, the config and the auto gate", run: async (m) => {
		const e = await m.engine();
		strictEqual(e.resolve(options({ default_execution_mode: "auto" }, "process"))(CALLER, {}).start.execution_mode, "process");
		strictEqual(e.resolve(options({ default_execution_mode: "auto" }, "in-process"))(CALLER, {}).start.execution_mode, "in-process");
		strictEqual(e.resolve(options({ default_execution_mode: "auto" }))(CALLER, {}).start.execution_mode, "in-process");
		strictEqual(e.resolve({ ...options({ default_execution_mode: "process" }), planner: () => plan({ agentExecutionMode: "in-process" }) })(CALLER, {}).start.execution_mode, "in-process");
	} },
	{ name: "T15 engine: a planner error and a worker past the depth limit are refused before any start", run: async (m) => {
		const e = await m.engine();
		throws(() => e.resolve({ ...options({}), planner: () => ({ kind: "error", error: { message: "t15 no such category" } }) })(CALLER, {}),
			(error: unknown) => error instanceof Us && error.code === "policy_denied" && error.message === "t15 no such category");
		throws(() => e.resolve(options({}))({ ...CALLER, depth: 3 }, {}), (error: unknown) => error instanceof Us && error.code === "policy_denied" && /nesting limit/.test(error.message));
		strictEqual(e.resolve(options({}))({ ...CALLER, depth: 2 }, {}).start.depth, 3);
	} },
	{ name: "T15 engine: the host-session open transfers a governed parent's authority to every child, team members included, and to no other", run: async (m) => {
		const e = await m.engine();
		const calls: string[] = [];
		const lineage: Lineage = { governed: (id) => id === "parent-1", transfer: async (parentId, taskId) => (calls.push(`${parentId}/${taskId}`), { context: `${parentId}/${taskId}` }) };
		strictEqual(await e.transfer({ parent_session_id: "open-1", task_id: "st_1" }, lineage), undefined);
		strictEqual(await e.transfer({ parent_session_id: "parent-1", task_id: "st_2" }, undefined), undefined);
		deepStrictEqual(await e.transfer({ parent_session_id: "parent-1", task_id: "st_3", memberEnv: { SENPI_TASK_MEMBER: "run::alpha" } }, lineage), { context: "parent-1/st_3" });
		deepStrictEqual(await e.transfer({ parent_session_id: "parent-1", task_id: "st_4" }, lineage), { context: "parent-1/st_4" });
		deepStrictEqual(calls, ["parent-1/st_3", "parent-1/st_4"]);
	} },
	{ name: "T15 engine: a transfer that fails refuses the child with the named code and keeps the cause", run: async (m) => {
		const e = await m.engine();
		const cause = new Error("t15 channel down");
		const failing = (thrown: unknown): Lineage => ({ governed: () => true, transfer: async () => { throw thrown; } });
		await rejects(e.transfer({ parent_session_id: "parent-1", task_id: "st_5", memberEnv: {} }, failing(cause)), (error: unknown) => error instanceof AE
			&& error.failure.kind === "session_unavailable" && error.failure.message === "agent_child_authority_transfer_failed: t15 channel down" && error.failure.cause === cause);
		await rejects(e.transfer({ parent_session_id: "parent-1", task_id: "st_6" }, failing("t15 plain")), (error: unknown) => error instanceof AE
			&& error.failure.message === "agent_child_authority_transfer_failed: t15 plain");
	} },
	{ name: "T15 engine: the task tool names a known refusal code from the message or its cause; unknown codes and the retired member refusal stay generic", run: async (m) => {
		const e = await m.engine();
		strictEqual(e.refusal({ message: "open failed: agent_child_authority_unconfirmed: no hello" }),
			"The task host refused the child session (agent_child_authority_unconfirmed): the child process did not confirm that it holds the parent's authority.");
		ok(e.refusal({ message: "open failed", cause: new Error("agent_child_model_outside_parent:openai/x") })?.includes("(agent_child_model_outside_parent)"));
		strictEqual(e.refusal({ message: "agent_child_unknown_thing then agent_child_authority_transfer_failed" }), undefined);
		strictEqual(e.refusal({ message: "agent_child_process_refused: a team member" }), undefined);
		strictEqual(e.refusal({ message: "plain failure" }), undefined);
		strictEqual(e.refusal({ message: 7, cause: "agent_child_authority_transfer_failed" }), undefined);
	} },
	{ name: "T15 engine: the shared skill check refuses a governed session's unapplied skill with the registry's reason and leaves every other call alone", run: async (m) => {
		const e = await m.engine();
		const asked: string[] = [];
		const lineage: SkillLineage = { governed: (id) => id === "parent-1", skillRefusal: (id, skills) => (asked.push(id), (skills as Skill[]).some((skill) => skill.name === "bad") ? "skill_not_applied: bad" : undefined) };
		throws(() => e.skillCheck(lineage)("parent-1", [{ name: "bad" }]), /^Error: skill_not_applied: bad$/);
		e.skillCheck(lineage)("parent-1", [{ name: "good" }]);
		e.skillCheck(lineage)("open-1", [{ name: "bad" }]);
		e.skillCheck(undefined)("parent-1", [{ name: "bad" }]);
		deepStrictEqual(asked, ["parent-1", "parent-1"]);
	} },
	{ name: "T15 engine: a governed session's workflow node naming an unapplied skill is refused before its skills file is written; an applied one is prepended", run: async (m) => {
		const e = await m.engine();
		const loadSkills = (names: string[]) => ({ resolved: names, skills: names.map((name) => ({ name, content: `${name}-body`, location: `/skills/${name}/SKILL.md` })), prepend: "" });
		const lineage: SkillLineage = { governed: (id) => id === "parent-1", skillRefusal: (_id, skills) => (skills as Skill[]).some((skill) => skill.name === "bad") ? "skill_not_applied: bad" : undefined };
		const options = { cwd: "/k", store: { paths: { root: "/store" } }, loadSkills, sessionId: () => "parent-1" };
		const refused = e.materializer(lineage, options);
		throws(() => refused.run({ runId: "dag_1", definition: { nodes: [{ id: "a", prompt: "P", load_skills: ["good"] }, { id: "b", prompt: "Q", load_skills: ["bad"] }] }, at: "t" }),
			/skill_not_applied: bad/);
		deepStrictEqual(refused.writes, []);
		deepStrictEqual(refused.dirs, []);
		const allowed = e.materializer(lineage, options);
		const out = allowed.run({ runId: "dag_2", definition: { nodes: [{ id: "a", prompt: "P", load_skills: ["good"] }, { id: "c", prompt: "R" }] }, at: "t" });
		deepStrictEqual(out.nodes, [{ nodeId: "a", effectivePrompt: "<skill name=\"good\">\ngood-body\n</skill>\n\nP" }, { nodeId: "c", effectivePrompt: "R" }]);
		deepStrictEqual(allowed.writes, [join("/store", "skills", "dag_2.json")]);
		deepStrictEqual(allowed.dirs, [[join("/store", "skills"), { recursive: true }]]);
		const open = e.materializer(lineage, { ...options, sessionId: () => "open-1" });
		strictEqual(open.run({ runId: "dag_3", definition: { nodes: [{ id: "b", prompt: "Q", load_skills: ["bad"] }] }, at: "t" }).nodes[0]?.effectivePrompt, "<skill name=\"bad\">\nbad-body\n</skill>\n\nQ");
	} },
	{ name: "T15 engine: the materializer reports a skill the loader cannot find and passes its home and extra folders to the default loader", run: async (m) => {
		const e = await m.engine();
		const lineage: SkillLineage = { governed: () => false, skillRefusal: () => undefined };
		const missing = e.materializer(lineage, { cwd: "/k", store: { paths: { root: "/s" } }, loadSkills: () => ({ resolved: [], skills: [], prepend: "" }) });
		const out = missing.run({ runId: "dag_4", definition: { nodes: [{ id: "a", prompt: "P", load_skills: ["gone"] }] }, at: "t" });
		deepStrictEqual(out.diagnostics.map((entry) => [entry.kind, entry.skill]), [["missing_skill", "gone"]]);
		strictEqual(out.nodes[0]?.effectivePrompt, "P");
		deepStrictEqual(e.materializer(lineage, { cwd: "/k", store: { paths: { root: "/s" } }, homeDir: "/h", extraDirs: ["/x"] }).loaderOptions, [{ homeDir: "/h", extraDirs: ["/x"] }]);
		deepStrictEqual(e.materializer(lineage, { cwd: "/k", store: { paths: { root: "/s" } } }).loaderOptions, [{}]);
	} },
	{ name: "T15 engine: a node's launch re-checks its skills against the parent's current manifest: unapplied or missing refused, applied and ungoverned unchanged", run: async (m) => {
		const e = await m.engine();
		const loadSkills = (names: string[]) => ({ resolved: names.filter((name) => name !== "gone"), skills: names.filter((name) => name !== "gone").map((name) => ({ name, content: `${name}-body`, location: `/skills/${name}/SKILL.md` })), prepend: "" });
		const asked: string[][] = [];
		const lineage: SkillLineage = { governed: (id) => id === "parent-1", skillRefusal: (_id, skills) => {
			const names = (skills as Skill[]).map((skill) => skill.name);
			asked.push(names);
			const bad = (skills as Skill[]).find((skill) => skill.name !== "good" || skill.location === undefined);
			return bad === undefined ? undefined : `skill_not_applied: ${bad.name}`;
		} };
		const governed = e.materializer(lineage, { cwd: "/k", store: { paths: { root: "/s" } }, loadSkills, sessionId: () => "parent-1" }).run;
		throws(() => governed.check({ id: "a", prompt: "P", load_skills: ["bad"] }), /skill_not_applied: bad/);
		throws(() => governed.check({ id: "a", prompt: "P", load_skills: ["good", "gone"] }), /skill_not_applied: gone/);
		governed.check({ id: "a", prompt: "P", load_skills: ["good"] });
		governed.check({ id: "a", prompt: "P" });
		governed.check(undefined);
		deepStrictEqual(asked, [["bad"], ["good", "gone"], ["good"], []]);
		e.materializer(lineage, { cwd: "/k", store: { paths: { root: "/s" } }, loadSkills, sessionId: () => "open-1" }).run.check({ id: "a", prompt: "P", load_skills: ["bad"] });
		strictEqual(asked.length, 4);
	} },
];
