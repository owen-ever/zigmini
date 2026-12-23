import { deepStrictEqual, notDeepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as BridgeModule from "../../host/omo-bridge/task-control.ts";
import type * as RulesModule from "../../src/agent-rules.ts";
import type * as SubTaskModule from "../../src/sub-task-rules.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// The marked rule text a main or work session appends to the first prompt of a sub-task. The guards use a made-up text and
// read the real one from the rule file, so no test holds a copy of the rule.

export interface Modules {
	readonly sub: typeof SubTaskModule;
	readonly rules: typeof RulesModule;
	readonly bridge: typeof BridgeModule;
}

const FILE = "src/sub-task-rules.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "function record(", lines: 1 },
	{ file: FILE, anchor: "function starts(" },
	{ file: FILE, anchor: "function append(" },
	{ file: FILE, anchor: "function parsed(" },
	{ file: FILE, anchor: "function storedPrompts(" },
	{ file: FILE, anchor: "export function appendSubTaskRules(" },
	{ file: "src/agent-rules.ts", anchor: "function subTaskText(" },
	{ file: "host/omo-bridge/task-control.ts", anchor: "function taskStateDirs(" },
	{ file: "host/omo-bridge/task-control.ts", anchor: "appendSubTaskRules(event, rules.subTasks,", lines: 2 },
];

const TEXT = "FIXTURE RULE one.\nFIXTURE RULE two.";
const plus = (prompt: string) => `${prompt}\n\n${TEXT}`;

const NO_RUNS = (): SubTaskModule.RunStore => ({ dirs: [], sessionId: "s1" });
/** The input after the handler; the given object stays as it was. */
function after(m: Modules, toolName: string, input: unknown, text = TEXT, locate = NO_RUNS): unknown {
	const event = { toolName, input: structuredClone(input) };
	m.sub.appendSubTaskRules(event, text, locate);
	return event.input;
}
function unchanged(m: Modules, toolName: string, inputs: readonly unknown[]): void {
	for (const input of inputs) deepStrictEqual(after(m, toolName, input), input);
}

const graph = (first: string, second: string) => ({ key: "k", name: "Run", nodes: [
	{ id: "a", category: "quick", prompt: first, load_skills: ["x"] }, { id: "b", subagent_type: "explore", prompt: second, dependsOn: ["a"], description: "d" },
] });

function withRules(files: { readonly pkg?: string; readonly install?: string }, body: (dirs: { home: string; pkg: string }) => void): void {
	const root = mkdtempSync(join(tmpdir(), "zgw-sub-task-rules-"));
	try {
		const home = join(root, "home");
		const pkg = join(root, "gateway-rules.md");
		mkdirSync(home);
		if (files.pkg !== undefined) writeFileSync(pkg, files.pkg);
		if (files.install !== undefined) writeFileSync(join(home, "rules.md"), files.install);
		body({ home, pkg });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}
function subTasks(m: Modules, files: { readonly pkg?: string; readonly install?: string }): string {
	let text = "";
	withRules(files, ({ home, pkg }) => { text = m.rules.agentRules({ ZIGMINI_HOME: home }, pkg).subTasks; });
	return text;
}
const MARKED = "1. <!--id:aaaaaa--> <!--sub-tasks-->shared A<!--/sub-tasks--> only for the session\n2. <!--id:bbbbbb--> rule B\n";

function withDir(body: (dir: string) => void): void {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-sub-task-runs-")));
	try { body(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Writes a run as the engine stores it: the run file, and the key file named by session and key. */
function writeRun(dir: string, runId: string, run: unknown, sessionId = "s1"): void {
	for (const name of ["runs", "keys"]) mkdirSync(join(dir, "dag", name), { recursive: true });
	writeFileSync(join(dir, "dag", "runs", `${runId}.json`), typeof run === "string" ? run : JSON.stringify(run));
	const key = createHash("sha256").update(`${sessionId}\0k`).digest("hex");
	writeFileSync(join(dir, "dag", "keys", `${key}.json`), JSON.stringify({ schemaVersion: 1, parentSessionId: sessionId, runKey: "k", runId }));
}
const storedRun = (definition: unknown) => ({ schemaVersion: 1, runId: "dag_1", definition });
const start = (definition: unknown) => ({ action: "start", definition });
const amend = (definition: unknown, run_id = "dag_1") => ({ action: "amend", run_id, definition });

type Hook = (event: { toolName: string; input?: unknown }, ctx: { sessionManager: { getSessionId(): string } }) => unknown;
const SESSION = { sessionManager: { getSessionId: () => "s1" } };
/** The tool_call hooks one session registers, with a temp folder as the gateway home. */
function hooksOf(m: Modules, home: string, sessionKind: string, sessionContext: Record<string, string>, cwd = home): Hook[] {
	const hooks: Hook[] = [];
	const saved = process.env.ZIGMINI_HOME;
	process.env.ZIGMINI_HOME = home;
	try {
		m.bridge.default({
			cwd, sessionKind, sessionContext,
			rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
			on(name: string, handler: Hook) { if (name === "tool_call") hooks.push(handler); },
			registerTool() {}, appendEntry() {},
		} as unknown as Parameters<typeof BridgeModule.default>[0]);
	} finally {
		if (saved === undefined) delete process.env.ZIGMINI_HOME; else process.env.ZIGMINI_HOME = saved;
	}
	return hooks;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "task: the prompt gets the text after one blank line and nothing else changes", run: (m) => {
		const input = { category: "quick", prompt: "Do it.", description: "d", load_skills: ["x"], run_in_background: true };
		deepStrictEqual(after(m, "task", input), { ...input, prompt: plus("Do it.") });
	} },
	{ name: "task batch: every item gets the text once", run: (m) => {
		const input = { category: "quick", tasks: [{ prompt: "One.", name: "n1" }, { prompt: "Two.", description: "Two." }] };
		deepStrictEqual(after(m, "task", input), { category: "quick", tasks: [{ prompt: plus("One."), name: "n1" }, { prompt: plus("Two."), description: "Two." }] });
	} },
	{ name: "workflow start and amend: every node prompt gets the text", run: (m) => {
		for (const input of [{ action: "start" }, { action: "amend", run_id: "dag_1" }]) {
			deepStrictEqual(after(m, "workflow", { ...input, definition: graph("A.", "B.") }), { ...input, definition: graph(plus("A."), plus("B.")) });
		}
	} },
	{ name: "workflow: equal nodes stay equal between start and amend, so the engine keeps finished nodes", run: (m) => {
		const started = after(m, "workflow", { action: "start", definition: graph("A.", "B.") }) as { definition: { nodes: unknown[] } };
		const amended = after(m, "workflow", { action: "amend", run_id: "dag_1", definition: graph("A.", "B changed.") }) as { definition: { nodes: unknown[] } };
		deepStrictEqual(amended.definition.nodes[0], started.definition.nodes[0]);
		// A definition read back from a run already holds the text.
		deepStrictEqual(after(m, "workflow", { action: "amend", run_id: "dag_1", definition: started.definition }), { action: "amend", run_id: "dag_1", definition: started.definition });
	} },
	{ name: "workflow retry: a replacement prompt gets the text, a plain retry stays plain", run: (m) => {
		const retry = { action: "retry", run_id: "dag_1", node_id: "a" };
		deepStrictEqual(after(m, "workflow", { ...retry, prompt: "Again." }), { ...retry, prompt: plus("Again.") });
		unchanged(m, "workflow", [retry, { action: "retry", run_id: "dag_1" }]);
	} },
	{ name: "workpool create: the worker prompt gets the text", run: (m) => {
		const input = { op: "create", name: "pool", agent: { category: "quick", prompt: "Each item." }, mode: "fresh" };
		deepStrictEqual(after(m, "workpool", input), { ...input, agent: { category: "quick", prompt: plus("Each item.") } });
	} },
	{ name: "team_create: members in a list or alone get the text; a member without a prompt keeps the engine's default", run: (m) => {
		const bare = { name: "two", subagent_type: "explore" };
		deepStrictEqual(after(m, "team_create", { inline_spec: { name: "t", members: [{ name: "one", category: "quick", prompt: "Go." }, bare] } }),
			{ inline_spec: { name: "t", members: [{ name: "one", category: "quick", prompt: plus("Go.") }, bare] } });
		deepStrictEqual(after(m, "team_create", { inline_spec: { members: { name: "one", prompt: "Go." } } }), { inline_spec: { members: { name: "one", prompt: plus("Go.") } } });
	} },
	{ name: "team_create: a spec in a JSON string is covered; one without a prompt or that does not parse stays the same string", run: (m) => {
		deepStrictEqual(after(m, "team_create", { inline_spec: JSON.stringify({ members: [{ name: "one", prompt: "Go." }] }) }),
			{ inline_spec: { members: [{ name: "one", prompt: plus("Go.") }] } });
		unchanged(m, "team_create", [{ inline_spec: '{ "members": [ { "name": "one" } ] }' }, { inline_spec: "{ not json" }, { inline_spec: "null" }, { team_name: "saved" }]);
	} },
	{ name: "a prompt that ends with a line break still gets exactly one blank line", run: (m) => {
		const prompts = ["End.", "End.\n", "End.\n\n"].map((prompt) => (after(m, "task", { prompt }) as { prompt: string }).prompt);
		deepStrictEqual(prompts, [plus("End."), plus("End."), plus("End.")]);
	} },
	{ name: "a prompt that already holds the text stays as it is", run: (m) => {
		unchanged(m, "task", [{ prompt: plus("Do it.") }, { prompt: `${TEXT}\n\nDo it.` }, { tasks: [{ prompt: plus("One.") }] }]);
	} },
	{ name: "later messages to a running sub-task stay as they are", run: (m) => {
		unchanged(m, "task_send", [{ to: "st_1", message: "More.", prompt: "More." }]);
		unchanged(m, "workflow", ["send", "guide", "wait", "snapshot", "attach", "cancel", "cancel_node", "resume"]
			.map((action) => ({ action, run_id: "dag_1", node_id: "a", message: "More.", text: "More.", prompt: "More.", definition: graph("A.", "B.") })));
		unchanged(m, "workpool", ["push", "close", "inspect", "cancel", "yield"].map((op) => ({ op, pool_id: "wp_1", items: [{ key: "a", input: { prompt: "One." } }], agent: { prompt: "One." } })));
	} },
	{ name: "tools that start no sub-task stay as they are", run: (m) => {
		for (const name of ["read", "bash", "eval", "task_output", "team_delete", "zgw_work_start", "zgw_work_send", "memory"]) {
			unchanged(m, name, [{ prompt: "P.", tasks: [{ prompt: "P." }], definition: graph("A.", "B."), action: "start", op: "create", agent: { prompt: "P." } }]);
		}
	} },
	{ name: "malformed or padded input is left for the engine to judge", run: (m) => {
		const odd = [null, undefined, "text", 5, [], ["x"]];
		unchanged(m, "task", [...odd, {}, { prompt: "" }, { prompt: " \n" }, { prompt: 5 }, { tasks: "x" }, { tasks: [null, "x", {}, { prompt: "" }, { prompt: ["P."] }] }]);
		unchanged(m, "workflow", [...odd, {}, ...odd.map((definition) => ({ action: "start", definition })), ...odd.map((nodes) => ({ action: "amend", definition: { nodes } }))]);
		unchanged(m, "workpool", [...odd, {}, ...odd.map((agent) => ({ op: "create", agent }))]);
		unchanged(m, "team_create", [...odd, {}, ...odd.map((inline_spec) => ({ inline_spec })), ...odd.map((members) => ({ inline_spec: { members } }))]);
		// Padding next to a real batch: a filled top-level prompt would make the engine refuse the call.
		deepStrictEqual(after(m, "task", { prompt: "", tasks: [{ prompt: "One." }] }), { prompt: "", tasks: [{ prompt: plus("One.") }] });
	} },
	{ name: "without a rule text no prompt changes", run: (m) => {
		deepStrictEqual(after(m, "task", { prompt: "Do it." }, ""), { prompt: "Do it." });
	} },
	{ name: "the text is the marked section alone, without comments", run: (m) => {
		strictEqual(subTasks(m, { pkg: MARKED }), "shared A");
		strictEqual(subTasks(m, { pkg: "1. <!--sub-tasks--> first <!-- note -->part <!--/sub-tasks-->\n2. <!--sub-tasks--><!-- x --><!--/sub-tasks-->\n3. <!--sub-tasks-->second<!--/sub-tasks-->\n" }), "first part\n\nsecond");
	} },
	{ name: "a missing, empty, too large or unmarked rule file gives no text", run: (m) => {
		const install = "1. <!--sub-tasks-->mine<!--/sub-tasks-->\n";
		for (const pkg of [undefined, "", "1. rule A\n", "1. <!--sub-tasks-->never closed\n", `${MARKED}${"x".repeat(m.rules.AGENT_RULES_MAX_BYTES)}`]) strictEqual(subTasks(m, { pkg }), "");
		// Without package rules nothing is appended, even when the installation marks a rule.
		strictEqual(subTasks(m, { install }), "");
	} },
	{ name: "an installation that replaces the rule decides the text: its own section, or none", run: (m) => {
		strictEqual(subTasks(m, { pkg: MARKED, install: "1. <!--replaces:aaaaaa--> my rule\n" }), "");
		strictEqual(subTasks(m, { pkg: MARKED, install: "1. <!--replaces:aaaaaa--> <!--sub-tasks-->my part<!--/sub-tasks--> rest\n" }), "my part");
		strictEqual(subTasks(m, { pkg: MARKED, install: "1. <!--replaces:bbbbbb--> my rule\n" }), "shared A");
	} },
	{ name: "main and work sessions append the package's marked rule; other sessions have no hook", run: (m) => withRules({}, ({ home }) => {
		const { subTasks: text, text: all } = m.rules.agentRules({ ZIGMINI_HOME: home });
		ok(text.length > 0 && all.includes(text) && !text.includes("<!--"));
		for (const [kind, context] of [["interactive", { zgw_role: "main", zgw_conv: "main" }], ["worker", { zgw_role: "work", zgw_work: "w1", zgw_conv: "main" }]] as const) {
			const event = { toolName: "task", input: { category: "quick", prompt: "Do it." } };
			for (const hook of hooksOf(m, home, kind, context)) hook(event, SESSION);
			deepStrictEqual(event.input, { category: "quick", prompt: `Do it.\n\n${text}` });
		}
		for (const [kind, context] of [["interactive", {}], ["worker", { zgw_role: "speech" }], ["interactive", { zgw_role: "agent", zgw_agent: "a1", zgw_conv: "c1" }]] as const) {
			strictEqual(hooksOf(m, home, kind, context).length, 0);
		}
	}) },
	{ name: "a run stored without the text keeps its equal nodes; changed and new nodes get the text", run: (m) => withDir((dir) => {
		writeRun(dir, "dag_1", storedRun(graph("A.", "B.")));
		const locate = () => ({ dirs: [dir], sessionId: "s1" });
		deepStrictEqual(after(m, "workflow", start(graph("A.", "B.")), TEXT, locate), start(graph("A.", "B.")));
		deepStrictEqual(after(m, "workflow", amend(graph("A.", "B.")), TEXT, locate), amend(graph("A.", "B.")));
		deepStrictEqual(after(m, "workflow", amend(graph("A.", "New B.")), TEXT, locate), amend(graph("A.", plus("New B."))));
		const grown = (prompt: string) => ({ key: "k", nodes: [...graph("A.", "B.").nodes, { id: "c", prompt }] });
		deepStrictEqual(after(m, "workflow", amend(grown("A.")), TEXT, locate), amend(grown(plus("A."))));
		// A retry with a prompt starts a new sub-task, so it gets the text in an old run too.
		const retry = { action: "retry", run_id: "dag_1", node_id: "a", prompt: "A." };
		deepStrictEqual(after(m, "workflow", retry, TEXT, locate), { ...retry, prompt: plus("A.") });
	}) },
	{ name: "a run stored with the text gets the text again, so its nodes stay equal", run: (m) => withDir((dir) => {
		const withText = graph(plus("A."), plus("B."));
		writeRun(dir, "dag_1", storedRun(withText));
		const locate = () => ({ dirs: [dir], sessionId: "s1" });
		deepStrictEqual(after(m, "workflow", start(graph("A.", "B.")), TEXT, locate), start(withText));
		deepStrictEqual(after(m, "workflow", amend(graph("A.", "B.")), TEXT, locate), amend(withText));
	}) },
	{ name: "a start finds only the run of its own session and key; an amend only the run it names", run: (m) => withDir((dir) => {
		writeRun(dir, "dag_1", storedRun(graph("A.", "B.")));
		const both = graph(plus("A."), plus("B."));
		deepStrictEqual(after(m, "workflow", start(graph("A.", "B.")), TEXT, () => ({ dirs: [dir], sessionId: "s2" })), start(both));
		const locate = () => ({ dirs: [dir], sessionId: "s1" });
		deepStrictEqual(after(m, "workflow", start({ ...graph("A.", "B."), key: "other" }), TEXT, locate), start({ ...both, key: "other" }));
		deepStrictEqual(after(m, "workflow", amend(graph("A.", "B."), "dag_2"), TEXT, locate), amend(both, "dag_2"));
	}) },
	{ name: "the run is also found in the second folder", run: (m) => withDir((dir) => {
		writeRun(join(dir, "two"), "dag_1", storedRun(graph("A.", "B.")));
		const locate = () => ({ dirs: [join(dir, "one"), join(dir, "two")], sessionId: "s1" });
		for (const input of [start(graph("A.", "B.")), amend(graph("A.", "B."))]) deepStrictEqual(after(m, "workflow", input, TEXT, locate), input);
	}) },
	{ name: "a stored run that is missing, unreadable or shaped differently leaves the call as for a new run", run: (m) => {
		const both = graph(plus("A."), plus("B."));
		const nodes = graph("A.", "B.").nodes;
		for (const run of ["{ not json", "null", "[]", {}, { nodes }, { definition: null }, { definition: { nodes: { a: "A." } } }, { definition: { nodes: [null, "A.", { id: "a" }, { prompt: "A." }] } }]) {
			withDir((dir) => {
				writeRun(dir, "dag_1", run);
				const locate = () => ({ dirs: [dir], sessionId: "s1" });
				deepStrictEqual(after(m, "workflow", start(graph("A.", "B.")), TEXT, locate), start(both));
				deepStrictEqual(after(m, "workflow", amend(graph("A.", "B.")), TEXT, locate), amend(both));
			});
		}
		withDir((dir) => {
			// A folder in place of the run file, and a session whose facts cannot be read.
			mkdirSync(join(dir, "dag", "runs", "dag_1.json"), { recursive: true });
			deepStrictEqual(after(m, "workflow", amend(graph("A.", "B.")), TEXT, () => ({ dirs: [dir], sessionId: "s1" })), amend(both));
			deepStrictEqual(after(m, "workflow", amend(graph("A.", "B.")), TEXT, () => { throw new Error("stale session"); }), amend(both));
		});
	} },
	{ name: "a run id cannot lead out of the run folder", run: (m) => withDir((dir) => {
		writeRun(dir, "dag_1", storedRun(graph("A.", "B.")));
		writeFileSync(join(dir, "dag", "outside.json"), JSON.stringify(storedRun(graph("A.", "B."))));
		deepStrictEqual(after(m, "workflow", amend(graph("A.", "B."), "../outside"), TEXT, () => ({ dirs: [dir], sessionId: "s1" })), amend(graph(plus("A."), plus("B.")), "../outside"));
	}) },
	{ name: "the bridge looks for the run in the project's and in the agent folder's task folder", run: (m) => withDir((dir) => {
		const cwd = join(dir, "my project");
		const agentDir = join(dir, "agent");
		const name = `my_project-${createHash("sha256").update(cwd).digest("hex").slice(0, 12)}`;
		const saved = process.env.OMO_CODING_AGENT_DIR;
		process.env.OMO_CODING_AGENT_DIR = agentDir;
		try {
			for (const store of [join(cwd, ".omo", "senpi-task"), join(agentDir, "projects", name, "senpi-task")]) {
				mkdirSync(cwd, { recursive: true });
				const run = (sessionId: string) => {
					const event = { toolName: "workflow", input: start(graph("A.", "B.")) };
					const hooks = hooksOf(m, dir, "worker", { zgw_role: "work", zgw_work: "w1", zgw_conv: "main" }, cwd);
					for (const hook of hooks) hook(event, { sessionManager: { getSessionId: () => sessionId } });
					return event.input;
				};
				writeRun(store, "dag_1", storedRun(graph("A.", "B.")));
				deepStrictEqual(run("s1"), start(graph("A.", "B.")));
				notDeepStrictEqual(run("s2"), start(graph("A.", "B.")));
				rmSync(store, { recursive: true });
			}
		} finally {
			if (saved === undefined) delete process.env.OMO_CODING_AGENT_DIR; else process.env.OMO_CODING_AGENT_DIR = saved;
		}
	}) },
];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	sub: await import(join(src, "sub-task-rules.ts")),
	rules: await import(join(src, "agent-rules.ts")),
	bridge: await import(join(root, "host/omo-bridge/task-control.ts")),
});
