import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { INSTALL_RULES_FILE, PACKAGE_RULES_FILE } from "../../src/agent-rules.ts";
import { freePort, type Harness, startHarness, within } from "./harness.ts";

// The real engine and bridge with a scripted model: what a sub-task's own first request holds when a main or work session starts
// it, straight from the model or from an eval cell. The expected text is cut out of the rule file here, apart from src/agent-rules.ts.

setDefaultTimeout(180_000);

const [, RULE_ID = "", SECTION = ""] = /<!--id:([0-9a-f]{6})-->\s*<!--sub-tasks-->([\s\S]*?)<!--\/sub-tasks-->/.exec(readFileSync(PACKAGE_RULES_FILE, "utf8")) ?? [];
const RULE = SECTION.trim();
let h: Harness;

const startWorld = (task?: Record<string, unknown>) => startHarness({
	modelFixture: new URL("../fixtures/sub-task-rules-model.ts", import.meta.url).pathname,
	omoConfig: { categories: { quick: { model: "fake/fake-1" } }, agents: { explore: { model: "fake/fake-1" } }, memory: { enabled: false }, ...(task === undefined ? {} : { task }) },
	// No gateway answers here, so the session prompt uses its default names.
	inheritedEnv: { ...process.env, ZGW_PORT: String(freePort()) },
});
beforeAll(async () => {
	expect(RULE).not.toBe("");
	h = await startWorld();
}, 180_000);
afterAll(async () => h?.stop(), 180_000);

async function open(role: "main" | "work", name: string, on: Harness = h): Promise<string> {
	return (await on.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(on.sessionDir, `subrules-${name}.jsonl`), cwd: on.workDir, permissionPreset: "full-access", retain_on_disconnect: true, auto_title: false,
		...(role === "main" ? { kind: "interactive", context: { zgw_role: "main", zgw_conv: "main" } }
			: { kind: "worker", context: { zgw_role: "work", zgw_work: `subrules-${name}`, zgw_conv: "main" } }),
	})).sessionId;
}

/** The text that makes the scripted model of a session issue one tool call. */
const call = (id: string, name: string, args: unknown) => `SUBRULES_PARENT ${id} ${Buffer.from(JSON.stringify({ name, args })).toString("base64")}`;
async function issue(sessionId: string, id: string, name: string, args: unknown, on: Harness = h): Promise<void> {
	await on.omo.command("prompt", { sessionId, message: call(id, name, args) });
}
const cell = (code: string) => ({ language: "js", summary: "sub-task rule fixture", code, on_timeout: "error", timeout: 150 });

/** Every request the model got so far from that sub-task (its user messages), or every result of that parent call; waits for the first. */
async function seen(kind: "child" | "result", id: string, on: Harness = h): Promise<string[]> {
	const response = await fetch(`${on.fakeModelUrl}/__control/${kind}/${id}`, { signal: AbortSignal.timeout(150_000) });
	expect(response.status).toBe(200);
	return await response.json() as string[];
}
const copies = (text: string) => text.split(RULE).length - 1;

/** The first request of the sub-task whose prompt is "SUBRULES_CHILD <id>" holds the rule once, right after that prompt. */
async function expectRule(id: string): Promise<void> {
	const first = (await seen("child", id))[0]!;
	expect(first).toContain(`SUBRULES_CHILD ${id}\n\n${RULE}`);
	expect(copies(first)).toBe(1);
}

for (const role of ["main", "work"] as const) {
	test(`${role}: a task call and a batch give each sub-task the rule once`, async () => {
		const single = await open(role, `${role}-single`);
		await issue(single, `${role}-single`, "task", { category: "quick", run_in_background: true, prompt: `SUBRULES_CHILD ${role}-one`, description: "Fixture sub-task" });
		await expectRule(`${role}-one`);
		const batch = await open(role, `${role}-batch`);
		await issue(batch, `${role}-batch`, "task", { category: "quick", run_in_background: true,
			tasks: [{ prompt: `SUBRULES_CHILD ${role}-item-a` }, { prompt: `SUBRULES_CHILD ${role}-item-b` }] });
		await expectRule(`${role}-item-a`);
		await expectRule(`${role}-item-b`);
	});

	test(`${role}: calls made from an eval cell give each sub-task the rule once`, async () => {
		const session = await open(role, `${role}-cell`);
		await issue(session, `${role}-cell`, "eval", cell([
			`await tool.task({ category: "quick", run_in_background: true, prompt: "SUBRULES_CHILD ${role}-cell-task" });`,
			`await agent("SUBRULES_CHILD ${role}-cell-agent", { agent: "explore", handle: true });`,
			`const pool = await tool.workpool({ op: "create", name: "subrules-${role}", agent: { category: "quick", prompt: "SUBRULES_CHILD ${role}-cell-pool" } });`,
			`await tool.workpool({ op: "push", pool_id: pool.details.pool_id, items: [{ key: "a", input: "one" }] });`,
			`print("SUBRULES_OUT");`,
		].join("\n")));
		expect((await seen("result", `${role}-cell`))[0]!).toContain("SUBRULES_OUT");
		for (const id of ["task", "agent", "pool"]) await expectRule(`${role}-cell-${id}`);
	});
}

test("workflow: the same definition reuses its run, and an amend starts only the new node", async () => {
	const session = await open("work", "flow");
	await issue(session, "flow", "eval", cell([
		`const definition = { key: "subrules", name: "Sub-task rules", nodes: [{ id: "one", category: "quick", prompt: "SUBRULES_CHILD flow-one" }] };`,
		`const first = await tool.workflow({ action: "start", definition });`,
		`const run_id = first.details.run_id;`,
		`const again = await tool.workflow({ action: "start", definition });`,
		`await tool.workflow({ action: "wait", run_id, detach: false });`,
		`const grown = { ...definition, nodes: [...definition.nodes, { id: "two", category: "quick", prompt: "SUBRULES_CHILD flow-two", dependsOn: ["one"] }] };`,
		`const amended = await tool.workflow({ action: "amend", run_id, definition: grown });`,
		`print("SUBRULES_OUT " + JSON.stringify({ reused: [first.details.reused, again.details.reused], same: again.details.run_id === run_id, amended: amended.details.kind }));`,
	].join("\n")));
	const out = /SUBRULES_OUT (\{.*\})/.exec((await seen("result", "flow"))[0]!)?.[1];
	expect(JSON.parse(out ?? "null")).toEqual({ reused: [false, true], same: true, amended: "amended" });
	await expectRule("flow-one");
	await expectRule("flow-two");
	// Node two waits for node one, so a second run of node one would already be counted here.
	expect(await seen("child", "flow-one")).toHaveLength(1);
});

test("workflow: a run stored without the text is reused, and an amend does not run its finished node again", async () => {
	const nodeOne = `{ id: "one", category: "quick", prompt: "SUBRULES_CHILD old-one" }`;
	const definition = `const definition = { key: "subrules-old", name: "Sub-task rules", nodes: [${nodeOne}] };`;
	// The session starts under an installation rule that replaces the marked one, so its hook has no text and the engine itself
	// stores the run as it did before this feature. Opened again without that file, the same session has the text.
	const installRules = join(h.home, INSTALL_RULES_FILE);
	const before = existsSync(installRules) ? readFileSync(installRules, "utf8") : undefined;
	let runId = "";
	try {
		writeFileSync(installRules, `1. <!--replaces:${RULE_ID}--> Fixture rule without a part for sub-tasks.\n`);
		const session = await open("work", "old");
		const idle = h.waitForEvent("old run idle", (event) => event.type === "agent_idle" && event.sessionId === session, 150_000);
		await issue(session, "old-start", "eval", cell([
			definition,
			`const { run_id } = (await tool.workflow({ action: "start", definition })).details;`,
			`const { result } = (await tool.workflow({ action: "wait", run_id, detach: false })).details;`,
			`print("SUBRULES_OUT " + JSON.stringify({ run_id, status: result.status }));`,
		].join("\n")));
		const started = JSON.parse(/SUBRULES_OUT (\{.*\})/.exec((await seen("result", "old-start"))[0]!)?.[1] ?? "null") as { run_id: string; status: string } | null;
		expect(started?.status).toBe("completed");
		runId = started!.run_id;
		await within(idle, "old run idle", 150_000);
		await h.omo.command("close_session", { sessionId: session });
	} finally {
		if (before === undefined) rmSync(installRules, { force: true }); else writeFileSync(installRules, before);
	}
	const first = (await seen("child", "old-one"))[0]!;
	expect(first).toContain("SUBRULES_CHILD old-one");
	expect(copies(first)).toBe(0);

	const session = await open("work", "old");
	await issue(session, "old-amend", "eval", cell([
		definition,
		`const again = (await tool.workflow({ action: "start", definition })).details;`,
		`const grown = { ...definition, nodes: [...definition.nodes, { id: "two", category: "quick", prompt: "SUBRULES_CHILD old-two", dependsOn: ["one"] }] };`,
		`const amended = (await tool.workflow({ action: "amend", run_id: "${runId}", definition: grown })).details;`,
		`print("SUBRULES_OUT " + JSON.stringify({ start: again.error?.code ?? again.reused, run_id: again.run_id, amend: amended.error?.code ?? amended.kind }));`,
	].join("\n")));
	const out = /SUBRULES_OUT (\{.*\})/.exec((await seen("result", "old-amend"))[0]!)?.[1];
	expect(JSON.parse(out ?? "null")).toEqual({ start: true, run_id: runId, amend: "amended" });
	await expectRule("old-two");
	// Node two waits for node one, so a second run of node one would already be counted here.
	expect(await seen("child", "old-one")).toHaveLength(1);
});

for (const mode of ["process", "in-process"] as const) {
	test(`${mode}: a sub-task's own sub-task starts without the rule, and past the depth limit it is refused`, async () => {
		// The engine's default max_depth is 1, which refuses the first nested start; 2 lets one through and refuses the next.
		const world = await startWorld({ default_execution_mode: mode, max_depth: 2 });
		try {
			const task = (prompt: string) => ({ category: "quick", run_in_background: false, prompt });
			const inner = `SUBRULES_CHILD nest-inner ${call("nest-inner-call", "task", task("SUBRULES_CHILD nest-third"))}`;
			const outer = `SUBRULES_CHILD nest-outer ${call("nest-outer-call", "task", task(inner))}`;
			const session = await open("work", `nest-${mode}`, world);
			await issue(session, "nest", "task", task(outer), world);
			await seen("result", "nest", world);

			const outerFirst = (await seen("child", "nest-outer", world))[0]!;
			expect(outerFirst).toContain(`${outer}\n\n${RULE}`);
			expect(copies(outerFirst)).toBe(1);
			const innerFirst = (await seen("child", "nest-inner", world))[0]!;
			expect(innerFirst).toContain(inner);
			expect(copies(innerFirst)).toBe(0);

			expect((await seen("result", "nest-inner-call", world))[0]!).toContain("max_depth 2");
			const ids = await (await fetch(`${world.fakeModelUrl}/__control/ids`)).json() as string[];
			expect(ids).toContain("child/nest-inner");
			expect(ids).not.toContain("child/nest-third");
			expect(world.events.some((event) => JSON.stringify(event).includes(`"execution_mode":"${mode}"`))).toBe(true);
		} finally {
			await world.stop();
		}
	}, 300_000);
}

test("a later message to a sub-task does not carry the rule again", async () => {
	const session = await open("work", "later");
	const idle = h.waitForEvent("later parent idle", (event) => event.type === "agent_idle" && event.sessionId === session, 150_000);
	await issue(session, "later-start", "task", { category: "quick", run_in_background: false, name: "subrules-later", prompt: "SUBRULES_CHILD later-first" });
	await expectRule("later-first");
	await within(idle, "later parent idle", 150_000);
	await issue(session, "later-send", "task_send", { to: "subrules-later", message: "SUBRULES_LATER later-second" });
	const second = (await seen("child", "later-second"))[0]!;
	expect(second).toContain("SUBRULES_CHILD later-first");
	expect(copies(second)).toBe(1);
});
