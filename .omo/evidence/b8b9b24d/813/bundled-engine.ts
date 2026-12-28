/**
 * Bug 813 on the engine file as it is installed: the real engine and bridge of the contract harness with a scripted model.
 * A work session starts a sub task and a workflow with a long prompt that has two apostrophes, then names a folder that the
 * desktop app moved. ZGW_OMO_BIN names the engine; `fixed` or `before` says what is expected of it.
 *
 *   ZGW_OMO_BIN=<engine>/node_modules/.bin/omo bun .omo/evidence/b8b9b24d/813/bundled-engine.ts <checkout> <fixed|before>
 */
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const [checkout, expected] = process.argv.slice(2);
if (!checkout || (expected !== "fixed" && expected !== "before")) throw new Error("usage: bundled-engine.ts <checkout> <fixed|before>");
const root = resolve(checkout);
const { startHarness } = await import(join(root, "test/contract/harness.ts")) as typeof import("../../../../test/contract/harness.ts");

/** No sentence and no folder name comes twice: the engine stops a model that repeats itself. */
const WORDS = "red blue green amber violet copper silver walnut maple cedar birch willow river harbor meadow canyon glacier summit valley island".split(" ");
const word = (index: number) => WORDS[index % WORDS.length]!;
const PROSE = Array.from({ length: 80 }, (_, index) => `Read src/${word(index)}/${word(index * 7 + 3)}${index}.ts and note what ${word(index * 3 + 1)}-${index * 13} does there.`).join(" ");
const DEEP = Array.from({ length: 400 }, (_, index) => `${word(index * 11 + 5)}${index * 17}`).join("/");
const LONG = (id: string) => `SUBRULES_CHILD ${id} Don't stop. ${PROSE} It's all.`;
const MOVED = "worktrees/app/w1";
const FAILED = "Could not check whether";

const h = await startHarness({
	modelFixture: join(root, "test/fixtures/sub-task-rules-model.ts"),
	omoConfig: { categories: { quick: { model: "fake/fake-1" } }, memory: { enabled: false } },
});
const problems: string[] = [];
try {
	// As the desktop leaves it: the old folder of the worktree is gone, a file beside it names the new home.
	const home = join(realpathSync(dirname(h.home)), "home"), old = join(home, ".t3"), now = join(home, ".omo/desktop");
	for (const folder of [join(old, "worktrees/app/side"), join(now, MOVED)]) mkdirSync(folder, { recursive: true, mode: 0o700 });
	const homeId = "0199f0d4-0000-7000-8000-000000000813";
	writeFileSync(join(old, "omo-desktop-moved.json"), JSON.stringify({ kind: "omo-desktop-moved", schemaVersion: 1, movedTo: now, homeId, moved: [MOVED] }), { mode: 0o600 });
	writeFileSync(join(now, "omo-desktop-home.json"), JSON.stringify({ kind: "omo-desktop-data-home", appId: "com.omo.desktop", schemaVersion: 1, homeId }), { mode: 0o600 });

	const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "bug813.jsonl"), cwd: h.workDir, permissionPreset: "full-access", retain_on_disconnect: true, auto_title: false,
		kind: "worker", context: { zgw_role: "work", zgw_work: "bug813", zgw_conv: "main" },
	});
	const kept = async (key: string) => await (await fetch(`${h.fakeModelUrl}/__control/${key}`, { signal: AbortSignal.timeout(90_000) })).json() as string[];
	/** The text of the tool result of one call the session makes. */
	const call = async (id: string, name: string, args: unknown): Promise<string> => {
		const idle = h.waitForEvent(`${id} idle`, (event) => event.type === "agent_idle" && event.sessionId === sessionId, 90_000);
		await h.omo.command("prompt", { sessionId, message: `SUBRULES_PARENT ${id} ${Buffer.from(JSON.stringify({ name, args })).toString("base64")}` });
		const [result = ""] = await kept(`result/${id}`);
		await idle;
		return result;
	};
	const started = async (id: string) => (await (await fetch(`${h.fakeModelUrl}/__control/ids`)).json() as string[]).includes(`child/${id}`);
	const report = (name: string, ok: boolean, seen: string) => {
		console.log(`${ok ? "as expected" : "NOT AS EXPECTED"} | ${name} | ${seen.replaceAll(realpathSync(dirname(h.home)), "<temp>").replace(/\s+/g, " ").slice(0, 60)} ... ${seen.replace(/\s+/g, " ").slice(-130).replaceAll(realpathSync(dirname(h.home)), "<temp>")}`);
		if (!ok) problems.push(name);
	};
	const task = (prompt: string) => ({ category: "quick", run_in_background: false, prompt });
	/** The engine offers workflow, bash and write only inside an eval cell. */
	const inCell = (id: string, tool: string, args: unknown) => call(id, "eval", { language: "js", summary: "bug 813",
		code: `try { const r = await tool.${tool}(${JSON.stringify(args)}); print("RAN " + JSON.stringify(r).slice(0, 300)); } catch (error) { print("REFUSED " + String(error?.message ?? error)); }` });

	const longTexts: readonly (readonly [string, string, () => Promise<string>])[] = [
		["task with a long prompt and two apostrophes", "long-task", () => call("one", "task", task(LONG("long-task")))],
		["workflow whose node has such a prompt", "long-flow", () => inCell("two", "workflow", { action: "start", definition: { key: "bug813", name: "Bug 813", nodes: [{ id: "one", category: "quick", prompt: LONG("long-flow") }] } })],
	];
	for (const [name, child, run] of longTexts) {
		const result = await run();
		if (expected === "fixed" && !result.includes(FAILED)) await kept(`child/${child}`);
		const ran = await started(child);
		report(`${name}: the sub task ${ran ? "started" : "did not start"}`, ran === (expected === "fixed") && result.includes(FAILED) === (expected === "before"), result);
	}

	const target = join(old, MOVED, "a.txt"), location = join(now, MOVED);
	const inMoved: readonly (readonly [string, string, unknown])[] = [
		["bash that writes into the moved folder", "bash", { command: `mkdir -p ~/.t3/${MOVED} && echo x > ~/.t3/${MOVED}/a.txt` }],
		["write into the moved folder", "write", { path: target, content: "x" }],
		["task whose prompt names the moved folder", "task", task(`SUBRULES_CHILD moved-task Write '~/.t3/${MOVED}/a.txt' now.`)],
		["task whose prompt names a path in the moved folder that is too long", "task", task(`SUBRULES_CHILD moved-long Write '~/.t3/${MOVED}/${DEEP}/a.txt' now.`)],
	];
	for (const [index, [name, tool, args]] of inMoved.entries()) {
		const result = tool === "bash" ? await inCell(`moved-${index}`, tool, args) : await call(`moved-${index}`, tool, args);
		const refusedWithPlace = result.includes(`This folder moved to`) && result.includes(location);
		const tooLong = name.endsWith("too long");
		report(name, (refusedWithPlace || (expected === "before" && tooLong && result.includes(FAILED))) && !existsSync(target), result);
	}
	for (const child of ["moved-task", "moved-long"]) if (await started(child)) problems.push(`${child} started`);
} catch (error) {
	problems.push(error instanceof Error ? error.message : String(error));
	for (const request of h.fakeModelRequests().slice(-4)) console.log("REQUEST", JSON.stringify({ roles: request.roles, tools: request.tools.length, users: request.userMessages.map((text) => `${text.length}: ${text.slice(0, 160)}`) }));
	console.log("IDS", await (await fetch(`${h.fakeModelUrl}/__control/ids`)).text());
	for (const event of h.events.slice(-12)) console.log("EVENT", JSON.stringify(event).slice(0, 400));
	console.log(h.processLog().slice(-2500));
} finally {
	await h.stop();
}
console.log(problems.length === 0 ? `BUG813_BUNDLED ok (${expected})` : `BUG813_BUNDLED FAILED ${problems.join("; ")}`);
process.exit(problems.length === 0 ? 0 : 1);
