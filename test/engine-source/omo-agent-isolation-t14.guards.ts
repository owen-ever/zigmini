import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 14, task package part: a child of a session the gateway governs opens on its host with a one-time channel to
// that session's current authority and starts only once it took it; a runner without such a channel refuses the child; the skills a
// task prepends must be ones the parent's applied manifest binds. The engine side (the lineage registry) is the senpi part; here it is
// a stand-in under the same global symbol. The guards run the patched modules with a stand-in host client. No process is started.
const NAME = "agent-isolation-t14";
const TASK = "packages/senpi-task/src";
const ANCESTRY = `${TASK}/runners/child-ancestry.ts`;
const OPEN = `${TASK}/runners/rpc-host/open-session.ts`;
const PROCESS = `${TASK}/runners/rpc-process.ts`;
const FAILURE = `${TASK}/manager/start-failure.ts`;
const SPEC = `${TASK}/tools/task/execute-spec.ts`;
const TARGETS = [ANCESTRY, OPEN, PROCESS, FAILURE, SPEC];

type Loose = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;
interface Failure { readonly kind: string; readonly message: string; readonly cause?: unknown }
export interface Modules {
	readonly modules: Readonly<Record<string, Loose>>;
	/** The runners' failure class; no patch changes its file. */
	readonly RunnerError: new (failure: Failure) => Error;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const { RunnerError } = await import(join(source.tree, TASK, "runners/in-process/runner-error.ts")) as Pick<Modules, "RunnerError">;
	return { modules: await importPlaced(source, TARGETS), RunnerError, targets: source.targets };
}
function fn(m: Modules, path: string, name: string): Fn {
	const value = m.modules[path]?.[name];
	ok(typeof value === "function", `engine source export missing: ${name}`);
	return value as Fn;
}

const PARENT = "parent-1";
const LINEAGE = Symbol.for("senpi.agentLineage");
/** The engine's lineage registry, with PARENT governed; `log` lists what it was asked, `confirms` answers the channel. */
function registry(options: { confirms?: boolean; transfer?: () => Promise<never> } = {}) {
	const log: string[] = [];
	return {
		log,
		governed: (id: string) => id === PARENT,
		skillRefusal: (_id: string, skills: { name: string; location?: string }[]) => {
			log.push(`skills:${skills.map((skill) => `${skill.name}@${skill.location ?? "none"}`).join(",")}`);
			return skills.some((skill) => skill.name === "bad" || skill.location === undefined) ? "skill_not_applied: bad" : undefined;
		},
		transfer: options.transfer ?? (async (parent: string, task: string) => {
			log.push(`transfer:${parent}/${task}`);
			return { context: "one-time", confirmed: async () => { log.push("confirmed"); return options.confirms ?? true; }, close: () => { log.push("close"); } };
		}),
	};
}
/** Runs `run` with `lineage` as the process-wide registry and puts the one before back. */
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

/** A host client that records the open request and what follows; `log` is shared with the registry so the order shows. */
function host(log: string[], open: () => Promise<unknown> = async () => ({ sessionId: "s1", attached: false })) {
	const requests: Loose[] = [];
	return {
		requests,
		open: async (request: Loose) => { requests.push(request); log.push("open"); return await open(); },
		getState: async () => { log.push("state"); return { sessionId: "durable-1" }; },
		send: async () => { log.push("send"); },
		close: async () => { log.push("client-close"); },
	};
}
const spec = (extra: Loose = {}) => ({ task_id: "st_1", cwd: "/k", state_dir: "/no-such-state", prompt: "p", parent_session_id: PARENT, ...extra });
const openSession = (m: Modules, client: unknown, extra: Loose = {}) => fn(m, OPEN, "openTaskHostSession")({ client, spec: spec(extra), sessionPath: "/s.jsonl" }) as Promise<Loose>;
const contextOf = (request: Loose | undefined) => request?.context as Loose | undefined;
const failureOf = (error: unknown) => (error as { failure?: Failure }).failure;
const refusedWith = (code: string) => (error: unknown) => failureOf(error)?.kind === "session_unavailable" && failureOf(error)!.message.startsWith(`${code}:`);

function startSpec(m: Modules, sessionId: string, loaded: Loose) {
	const deps = { omoConfig: {}, agents: {}, loadSkills: () => loaded };
	return fn(m, SPEC, "buildStartSpec")({ prompt: "P", load_skills: ["x"] }, { category: "quick" }, sessionId, deps, "/k") as { prompt: string };
}

/** What the patch changes: each of these fails on the source without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a governed parent's child opens with the one-time channel beside its own context and is asked nothing before it took the authority",
		async run(m) {
			const lineage = registry();
			const client = host(lineage.log);
			const opened = await withRegistry(lineage, () => openSession(m, client));
			strictEqual(contextOf(client.requests[0])?.zgw_child_authority, "one-time");
			deepStrictEqual([contextOf(client.requests[0])?.role, contextOf(client.requests[0])?.task_id], ["child", "st_1"]);
			deepStrictEqual(lineage.log, ["transfer:parent-1/st_1", "open", "confirmed", "state"]);
			strictEqual(opened.sessionId, "s1");
		},
	},
	{
		name: "a child that did not take the authority is closed and refused before any command",
		async run(m) {
			const lineage = registry({ confirms: false });
			await withRegistry(lineage, () => rejects(openSession(m, host(lineage.log)), refusedWith("agent_child_authority_unconfirmed")));
			deepStrictEqual(lineage.log, ["transfer:parent-1/st_1", "open", "confirmed", "close", "client-close"]);
		},
	},
	{
		name: "a transfer that fails opens nothing and keeps its cause; an open that fails closes the channel and keeps its own failure",
		async run(m) {
			const cause = new Error("channel down");
			const broken = registry({ transfer: async () => { throw cause; } });
			const client = host(broken.log);
			await withRegistry(broken, () => rejects(openSession(m, client), (error) =>
				failureOf(error)?.message === "agent_child_authority_transfer_failed: channel down" && failureOf(error)!.cause === cause));
			deepStrictEqual(client.requests, []);
			const lineage = registry();
			await withRegistry(lineage, () => rejects(openSession(m, host(lineage.log, async () => { throw new Error("host said no"); })), (error) => failureOf(error)?.message === "host said no"));
			deepStrictEqual(lineage.log, ["transfer:parent-1/st_1", "open", "close"]);
		},
	},
	{
		name: "the child-process runner, which has no channel, refuses a governed parent's child before it launches anything",
		async run(m) {
			const Runner = m.modules[PROCESS]!.RpcProcessRunner as new (options: Loose) => { start(spec: unknown): Promise<unknown> };
			const launched: string[] = [];
			const runner = new Runner({ modelAdmission: async () => { launched.push("admission"); throw new Error("reached admission"); }, buildSpawn: () => { launched.push("spawn"); throw new Error("reached spawn"); } });
			await withRegistry(registry(), async () => {
				await rejects(runner.start(spec()), refusedWith("agent_child_authority_transfer_unavailable"));
				deepStrictEqual(launched, []);
				await rejects(runner.start(spec({ parent_session_id: "open-1" })), /reached admission/);
			});
		},
	},
	{
		name: "a governed session's task starts only with skills its manifest binds; a loader that names a skill without its file is refused too",
		async run(m) {
			const skill = { name: "good", content: "body", location: "/skills/good/SKILL.md" };
			const lineage = registry();
			await withRegistry(lineage, () => {
				strictEqual(startSpec(m, PARENT, { prepend: "S\n", resolved: ["good"], missing: [], skills: [skill] }).prompt, "S\nP");
				throws(() => startSpec(m, PARENT, { prepend: "S\n", resolved: ["bad"], missing: [], skills: [{ ...skill, name: "bad" }] }), /skill_not_applied: bad/);
				throws(() => startSpec(m, PARENT, { prepend: "S\n", resolved: ["good"], missing: [] }), /skill_not_applied: bad/);
			});
			deepStrictEqual(lineage.log, ["skills:good@/skills/good/SKILL.md", "skills:bad@/skills/good/SKILL.md", "skills:good@none"]);
		},
	},
	{
		name: "the session that asked for the child reads which refusal it was, from the failure or its cause; an unknown code stays generic",
		run(m) {
			const described = (failure: Failure) => fn(m, FAILURE, "describeStartFailure")(new m.RunnerError(failure)) as { errorMessage: string; failureKind?: string };
			const known = described({ kind: "session_unavailable", message: "agent_child_authority_unconfirmed: no hello" });
			deepStrictEqual([known.errorMessage, known.failureKind], ["The task host refused the child session (agent_child_authority_unconfirmed): the child process did not confirm that it holds the parent's authority.", "session_unavailable"]);
			ok(described({ kind: "child-prompt-failed", message: "x", cause: new Error("senpi:no-turn-retry:agent_child_model_outside_parent:openai/x") }).errorMessage.includes("(agent_child_model_outside_parent)"));
			strictEqual(described({ kind: "session_unavailable", message: "agent_child_unknown_thing" }).errorMessage.includes("agent_child_"), false);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a child of any other session opens as upstream opens it, with or without a registry",
		async run(m) {
			for (const lineage of [registry(), undefined]) {
				const log: string[] = lineage?.log ?? [];
				const client = host(log);
				await withRegistry(lineage, () => openSession(m, client, { parent_session_id: "open-1" }));
				strictEqual("zgw_child_authority" in contextOf(client.requests[0])!, false);
				deepStrictEqual(log, ["open", "state"]);
			}
			const orphan = host([]);
			await withRegistry(registry(), () => openSession(m, orphan, { parent_session_id: undefined }));
			strictEqual(orphan.requests.length, 1);
		},
	},
	{
		name: "any other session prepends whatever skill its loader resolved, and an ordinary start failure keeps its text",
		async run(m) {
			await withRegistry(registry(), () => {
				strictEqual(startSpec(m, "open-1", { prepend: "S\n", resolved: ["bad"], missing: [], skills: [{ name: "bad", content: "body" }] }).prompt, "S\nP");
			});
			strictEqual((fn(m, FAILURE, "describeStartFailure")(new Error("x")) as { errorMessage: string }).errorMessage, "Task runner failed to start.");
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the task package's open, launch, start and failure paths only",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
		},
	},
];

const PATCH = patchFile("omo", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function isSessionLineage(" },
	{ file: PATCH, anchor: "+export function governingLineage(" },
	{ file: PATCH, anchor: "+export function refuseUnappliedSkills(" },
	{ file: PATCH, anchor: "+      ...(authority === undefined ?", lines: 1 },
	{ file: PATCH, anchor: "+  if (authority !== undefined && !(await authority.confirmed())) {", lines: 1 },
	{ file: PATCH, anchor: "+async function parentAuthority(", lines: 4 },
	{ file: PATCH, anchor: "+    if (specInput.parent_session_id !== undefined", lines: 1 },
	{ file: PATCH, anchor: "+function parentAuthorityRefusal(" },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [];
