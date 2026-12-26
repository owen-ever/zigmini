import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { proving } from "../engine-source/text-is-no-path.guards.ts";
import { type Harness, startHarness } from "./harness.ts";

// Bugs 813 and 836 on the built engine: long quoted text in a tool call is no path, and a path in a folder the OmO desktop moved is
// refused with its new location. The guards of the source patch are in test/engine-source/text-is-no-path.guards.ts.

setDefaultTimeout(120_000);

const MOVED = "worktrees/app/w1";
const HOME_ID = "0199f0d4-0000-7000-8000-000000000836";
let h: Harness;
let sessionId: string;
let now: string;

beforeAll(async () => {
	h = await startHarness({ modelFixture: new URL("../fixtures/sub-task-rules-model.ts", import.meta.url).pathname, omoConfig: { memory: { enabled: false } } });
	const home = join(realpathSync(dirname(h.home)), "home"), old = join(home, ".t3");
	now = join(home, ".omo/desktop");
	for (const folder of [join(old, "worktrees/app/side"), join(now, MOVED)]) mkdirSync(folder, { recursive: true, mode: 0o700 });
	writeFileSync(join(old, "omo-desktop-moved.json"), JSON.stringify({ kind: "omo-desktop-moved", schemaVersion: 1, movedTo: now, homeId: HOME_ID, moved: [MOVED] }), { mode: 0o600 });
	writeFileSync(join(now, "omo-desktop-home.json"), JSON.stringify({ kind: "omo-desktop-data-home", appId: "com.omo.desktop", schemaVersion: 1, homeId: HOME_ID }), { mode: 0o600 });
	symlinkSync(join(old, MOVED), join(h.workDir, "gone"));
	({ sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "text-is-no-path.jsonl"), cwd: h.workDir, permissionPreset: "full-access", retain_on_disconnect: true, auto_title: false,
		kind: "worker", context: { zgw_role: "work", zgw_work: "text-is-no-path", zgw_conv: "main" },
	}));
}, 180_000);
afterAll(async () => h?.stop(), 180_000);

async function call(id: string, name: string, args: unknown): Promise<string> {
	const earlier = new Set(h.events);
	const idle = h.waitForEvent(`${id} idle`, (event) => event.type === "agent_idle" && event.sessionId === sessionId && !earlier.has(event), 90_000);
	await h.omo.command("prompt", { sessionId, message: `SUBRULES_PARENT ${id} ${Buffer.from(JSON.stringify({ name, args })).toString("base64")}` });
	const response = await fetch(`${h.fakeModelUrl}/__control/result/${id}`, { signal: AbortSignal.timeout(90_000) });
	await idle;
	return (await response.json() as string[])[0]!;
}

/**
 * What bash answers to each command. They are JavaScript expressions, so that the call of the cell itself holds no long text. Long
 * runs in an answer become "<long>", because a cell's output cuts long lines.
 */
async function shell(id: string, commands: Readonly<Record<string, string>>): Promise<Record<string, string>> {
	const result = await call(id, "eval", { language: "js", summary: "quoted text", on_timeout: "error", timeout: 90, code: `for (const [name, command] of Object.entries({ ${Object.entries(commands).map(([name, command]) => `${JSON.stringify(name)}: ${command}`).join(", ")} }))
	print("ANSWER " + JSON.stringify([name, (await tool.bash({ command }).then((result) => result.text.trim(), (error) => String(error?.message ?? error))).replace(/(?:가|ab\\/){9,}/g, "<long>")]));` });
	return Object.fromEntries([...result.matchAll(/^ANSWER (\[.*\])$/gm)].map(([, answer]) => JSON.parse(answer!) as [string, string]));
}
const refusal = (answer: string): string => /the lookup failed with \w+\. Nothing was run\./.exec(answer)?.[0] ?? answer;

test("bash runs with quoted Korean text of any length before its first slash", async () => {
	const { first, last } = proving(realpathSync(h.workDir), "가");
	const lengths = [last, last + 1, 317, 400, 511, 2 * first - 1, 2 * first];
	const answers = await shell("korean", Object.fromEntries(lengths.map((length) => [`${length} letters`, `'printf %s "' + "가".repeat(${length}) + '/x" | wc -c'`])));
	expect(Object.fromEntries(Object.entries(answers).map(([name, answer]) => [name, refusal(answer)])))
		.toEqual(Object.fromEntries(lengths.map((length) => [`${length} letters`, String(3 * length + 2)])));
});

test("bash runs with 31, 35 and 63 quoted test files", async () => {
	const counts = [31, 35, 63];
	const answers = await shell("files", Object.fromEntries(counts.map((count) => [`${count} files`,
		`'FILES="' + Array.from({ length: ${count} }, (_, index) => "test/unit/heavy-slot-windows-" + index + ".test.ts").join(" ") + '"; echo $FILES | wc -w'`])));
	expect(Object.fromEntries(Object.entries(answers).map(([name, answer]) => [name, refusal(answer)]))).toEqual(Object.fromEntries(counts.map((count) => [`${count} files`, String(count)])));
});

test("a work report with quoted Korean text reaches its tool", async () => {
	const report = (summary: string) => ({ kind: "progress", command_seq: 1, summary, details: {} });
	// The engine stops a model that repeats one letter.
	const text = Array.from({ length: 400 }, (_, index) => String.fromCodePoint(0xac00 + index * 27)).join("");
	expect(refusal(await call("report", "zgw_work_report", report(`'${text}/x'`)))).toContain("report_command_not_received");
});

test("a path in the moved folder is refused with its new location, short and long", async () => {
	const rests = { short: `"a.txt"`, "400 letters": `"가".repeat(400)`, "400 letters and a file": `"가".repeat(400) + "/a.txt"`, "2000 names": `"ab/".repeat(2000) + "x"` };
	// The start is in hex, because the engine checks the code of the cell, too.
	const answers = await shell("moved", Object.fromEntries(Object.entries({ home: `~/.t3/${MOVED}`, link: "gone" }).flatMap(([from, start]) => Object.entries(rests).map(([name, rest]) =>
		[`${from}, ${name}`, `Buffer.from("${Buffer.from(`cat ${start}/`).toString("hex")}", "hex") + ${rest}`]))));
	expect(Object.keys(answers)).toHaveLength(8);
	for (const [name, answer] of Object.entries(answers)) expect(refusal(answer), name).toContain(`This folder moved to ${now}. Use ${join(now, MOVED)}/${name.endsWith("short") ? "a.txt." : "<long>"}`);
});
