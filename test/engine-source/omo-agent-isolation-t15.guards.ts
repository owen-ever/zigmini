import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 15: team members and workpool workers of a session the gateway governs take that session's authority over the
// same channel as any other child (todo 14 refused them), and a workflow node uses only skills the session's applied manifest binds,
// checked when the run is created and again right before the node starts. The engine's lineage registry is a stand-in here. The
// guards run the patched modules; the workflow runtime, which loads the whole task component, is checked in its text.
const NAME = "agent-isolation-t15";
const TASK = "packages/senpi-task/src";
const COMPONENT = "packages/omo-senpi/src/components/task";
const OPEN = `${TASK}/runners/rpc-host/open-session.ts`;
const FAILURE = `${TASK}/manager/start-failure.ts`;
const SKILLS = `${TASK}/dag/skills.ts`;
const ADMISSION = `${COMPONENT}/dag-admission-task-manager.ts`;
const RUNTIME = `${COMPONENT}/dag-runtime.ts`;
/** Todo 14 adds the helpers the placed files import. */
const ANCESTRY = `${TASK}/runners/child-ancestry.ts`;

type Loose = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;
type Skill = { name: string; location?: string };
export interface Modules {
	readonly modules: Readonly<Record<string, Loose>>;
	readonly RunnerError: new (failure: { kind: string; message: string }) => Error;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const { RunnerError } = await import(join(source.tree, TASK, "runners/in-process/runner-error.ts")) as Pick<Modules, "RunnerError">;
	return { modules: await importPlaced(source, [ANCESTRY, OPEN, FAILURE, SKILLS, ADMISSION]), RunnerError, read: source.read, targets: source.targets };
}
function fn(m: Modules, path: string, name: string): Fn {
	const value = m.modules[path]?.[name];
	ok(typeof value === "function", `engine source export missing: ${name}`);
	return value as Fn;
}

const PARENT = "parent-1";
const LINEAGE = Symbol.for("senpi.agentLineage");
/** The engine's lineage registry: PARENT is governed and its manifest binds the skills in `bound`; `asked` lists the names checked. */
function registry(bound: Set<string>) {
	const asked: string[][] = [];
	return {
		asked,
		governed: (id: string) => id === PARENT,
		skillRefusal: (_id: string, skills: Skill[]) => {
			asked.push(skills.map((skill) => skill.name));
			const refused = skills.find((skill) => !bound.has(skill.name) || skill.location === undefined);
			return refused === undefined ? undefined : `skill_not_applied: ${refused.name}`;
		},
		transfer: async (parent: string, task: string) => ({ context: `${parent}/${task}`, confirmed: async () => true, close: () => undefined }),
	};
}
async function withRegistry<T>(lineage: unknown, run: () => T | Promise<T>): Promise<T> {
	const before = Reflect.get(globalThis, LINEAGE);
	Reflect.set(globalThis, LINEAGE, lineage);
	try {
		return await run();
	} finally {
		if (before === undefined) Reflect.deleteProperty(globalThis, LINEAGE);
		else Reflect.set(globalThis, LINEAGE, before);
	}
}
async function inTemp<T>(run: (dir: string) => Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-t15-"));
	try { return await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** A skill loader that finds every skill but "gone". */
const loadSkills = (names: string[]) => {
	const found = names.filter((name) => name !== "gone");
	return { prepend: "", resolved: found, missing: names.filter((name) => name === "gone"), skills: found.map((name) => ({ name, content: `${name}-body`, location: `/skills/${name}/SKILL.md` })) };
};
const node = (id: string, ...skills: string[]) => ({ id, prompt: `prompt-${id}`, ...(skills.length === 0 ? {} : { load_skills: skills }) });
const RUN = "dag_1";
/** The options of one session's run whose stored nodes are `nodes`. */
const options = (root: string, sessionId: string | undefined, nodes: unknown[] = []) => ({
	cwd: "/k", loadSkills, sessionId: () => sessionId,
	store: { paths: { root }, readCheckpoint: (runId: string) => runId === RUN ? { definition: { nodes } } : null },
});
const manifest = (root: string) => join(root, "skills", `${RUN}.json`);
type Created = { nodes: { nodeId: string; effectivePrompt: string }[]; diagnostics: { kind: string; skill: string }[] };
const create = (m: Modules, root: string, sessionId: string | undefined, nodes: unknown[]) =>
	(fn(m, SKILLS, "createDagSkillMaterializer")(options(root, sessionId)) as Fn)({ runId: RUN, definition: { nodes }, at: "t" }) as Created;

/** The task manager a workflow scheduler admits through, over a manager that records each start. */
function admission(m: Modules, check: (runId: string, nodeId: string) => void, stopped: (runId: string) => boolean = () => false) {
	const starts: Loose[] = [];
	const manager = { startOwned: async (spec: Loose) => { starts.push(spec); return { kind: "started" }; }, label: () => "manager" };
	const admitted = fn(m, ADMISSION, "admissionTaskManager")(manager, stopped, check) as { startOwned(spec: Loose, owner: Loose): Promise<unknown>; label(): string };
	return { admitted, starts };
}
const owner = (runId: string, nodeId: string) => ({ kind: "dag", runId, nodeId, fingerprint: "f" });

/** What the patch changes: each of these fails on the source without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a team member and a workpool worker of a governed session open with its one-time channel, each under its own task",
		async run(m) {
			const contexts: unknown[] = [];
			const client = { open: async (request: { context: Loose }) => { contexts.push(request.context.zgw_child_authority); return { sessionId: "s", attached: false }; }, close: async () => undefined };
			const open = async (task: string, memberEnv: Loose) => {
				try {
					await fn(m, OPEN, "openTaskHostSession")({ client, sessionPath: "/s.jsonl", spec: { task_id: task, cwd: "/k", state_dir: "/no-such-state", prompt: "p", parent_session_id: PARENT, memberEnv } });
				} catch (error) {
					contexts.push(String(error));
				}
			};
			await withRegistry(registry(new Set()), async () => {
				await open("st_member", { SENPI_TASK_MEMBER: "run::alpha" });
				await open("st_worker", {});
			});
			deepStrictEqual(contexts, ["parent-1/st_member", "parent-1/st_worker"]);
		},
	},
	{
		name: "the refusal that kept team members out is no longer one a start failure names",
		run(m) {
			const described = fn(m, FAILURE, "describeStartFailure")(new m.RunnerError({ kind: "session_unavailable", message: "agent_child_process_refused: x" })) as { errorMessage: string };
			strictEqual(described.errorMessage.includes("agent_child_process_refused"), false);
		},
	},
	{
		name: "a governed session's run with an unapplied skill is refused at its creation, before its skill file is written",
		async run(m) {
			await inTemp((root) => withRegistry(registry(new Set(["good"])), () => {
				throws(() => create(m, root, PARENT, [node("a", "good"), node("b", "bad")]), /skill_not_applied: bad/);
				strictEqual(existsSync(manifest(root)), false);
				const made = create(m, root, PARENT, [node("a", "good"), node("c")]);
				deepStrictEqual(made.nodes.map((entry) => [entry.nodeId, entry.effectivePrompt.includes("good-body"), entry.effectivePrompt.endsWith(`prompt-${entry.nodeId}`)]),
					[["a", true, true], ["c", false, true]]);
				strictEqual(existsSync(manifest(root)), true);
			}));
		},
	},
	{
		name: "right before a node starts its skills are checked against the manifest applied now; a withdrawn, missing or unknown one refuses",
		async run(m) {
			await inTemp((root) => {
				const bound = new Set(["good"]);
				const lineage = registry(bound);
				return withRegistry(lineage, () => {
					const nodes = [node("a", "good"), node("b", "good", "gone"), node("c")];
					const check = fn(m, SKILLS, "createDagLaunchSkillCheck")(options(root, PARENT, nodes)) as Fn;
					check(RUN, "a");
					check(RUN, "c");
					throws(() => check(RUN, "b"), /skill_not_applied: gone/);
					bound.delete("good");
					throws(() => check(RUN, "a"), /skill_not_applied: good/);
					deepStrictEqual(lineage.asked, [["good"], [], ["good", "gone"], ["good"]]);
					throws(() => check(RUN, "z"), /agent_dag_node_unknown: z/);
					throws(() => check("dag_other", "a"), /agent_dag_node_unknown: a/);
					for (const sessionId of ["open-1", undefined]) (fn(m, SKILLS, "createDagLaunchSkillCheck")(options(root, sessionId, nodes)) as Fn)(RUN, "b");
					// Nothing is read for any other session: a run the store does not know passes too.
					for (const sessionId of ["open-1", undefined]) (fn(m, SKILLS, "createDagLaunchSkillCheck")(options(root, sessionId, nodes)) as Fn)("dag_other", "z");
					strictEqual(lineage.asked.length, 4);
				});
			});
		},
	},
	{
		name: "a node whose launch check throws is not started, and its start fails with that reason",
		async run(m) {
			const checked: string[] = [];
			const { admitted, starts } = admission(m, (runId, nodeId) => { checked.push(`${runId}/${nodeId}`); if (nodeId === "b") throw new Error("skill_not_applied: bad"); });
			await rejects(admitted.startOwned({ prompt: "b" }, owner(RUN, "b")), /skill_not_applied: bad/);
			await admitted.startOwned({ prompt: "a" }, owner(RUN, "a"));
			deepStrictEqual([starts, checked], [[{ prompt: "a", run_in_background: false }], ["dag_1/b", "dag_1/a"]]);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a run of any other session takes every skill its loader finds, stores them, and reports one it cannot find",
		async run(m) {
			await inTemp((root) => withRegistry(registry(new Set()), () => {
				const made = create(m, root, "open-1", [node("b", "bad", "gone")]);
				ok(made.nodes[0]!.effectivePrompt.includes("bad-body"));
				deepStrictEqual(made.diagnostics.map((entry) => [entry.kind, entry.skill]), [["missing_skill", "gone"]]);
				const stored = JSON.parse(readFileSync(manifest(root), "utf8")) as { nodes: { nodeId: string; missing: string[] }[] };
				deepStrictEqual(stored.nodes.map((entry) => [entry.nodeId, entry.missing]), [["b", ["gone"]]]);
			}));
		},
	},
	{
		name: "a run whose admission was stopped starts nothing more, and the manager's other calls go through",
		async run(m) {
			const { admitted, starts } = admission(m, () => undefined, (runId) => runId === "dag_stopped");
			void admitted.startOwned({ prompt: "never" }, owner("dag_stopped", "a"));
			await admitted.startOwned({ prompt: "a" }, owner(RUN, "a"));
			deepStrictEqual(starts, [{ prompt: "a", run_in_background: false }]);
			strictEqual(admitted.label(), "manager");
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the workflow runtime creates and starts every run's nodes with the check of its own live session",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [OPEN, FAILURE, SKILLS, ADMISSION, RUNTIME].sort());
			const runtime = read(RUNTIME);
			ok(runtime.includes("    sessionId: () => deps.engine.runtime.sessionId(),\n"));
			ok(runtime.includes("    createDagSkillMaterializer(skillOptions())(input)\n"));
			ok(runtime.includes("    (runId, nodeId) => createDagLaunchSkillCheck(skillOptions())(runId, nodeId),\n"));
		},
	},
];

const PATCH = patchFile("omo", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function createDagLaunchSkillCheck(", lines: 12 },
	{ file: PATCH, anchor: "+      refuseUnappliedSkills(options.sessionId?.(), materialized.skills)", lines: 1 },
	{ file: PATCH, anchor: "+          checkLaunch(owner.runId, owner.nodeId)", lines: 1 },
];
const line = (name: string, pattern: RegExp): MutationOperator => ({ name, pattern, replace: () => "+" });
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	line("creation-check-dropped", /^\+ +refuseUnappliedSkills\(options\.sessionId\?\.\(\), materialized\.skills\)$/g),
	line("launch-check-dropped", /^\+ +checkLaunch\(owner\.runId, owner\.nodeId\)$/g),
	line("launch-refusal-dropped", /^\+ +refuseUnappliedSkills\(sessionId, .*\)$/g),
	{ name: "missing-skills-ignored", pattern: /, \.\.\.missing\.map\(\(name\) => \(\{ name \}\)\)/g, replace: () => "" },
];
