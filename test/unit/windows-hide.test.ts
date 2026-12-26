import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHILD_PROCESS_KINDS, findSpawnSites } from "../fixtures/spawn-sites.ts";

// Improvement 700: a program started without `windowsHide: true` opens a black console window on Windows.

const ROOT = join(import.meta.dir, "../..");
/** Sites that cannot run on Windows and cannot take the option. The test compares the whole list, so an entry that no longer applies fails too. */
const EXEMPT: Readonly<Record<string, string>> = {
	"src/runtime/process-tree.ts missing Bun.$": "Bun's shell takes no options, and this call runs only /bin/ps, which Windows does not have",
};
const problems = (text: string) => findSpawnSites("sample.ts", text).map((site) => site.problem);

test("every program that src and host start hides its console window on Windows", () => {
	const files = ["src", "host"].flatMap((folder) => readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" }).map((name) => `${folder}/${name.replaceAll("\\", "/")}`))
		.filter((name) => /\.[cm]?[jt]sx?$/.test(name) && !name.includes("/node_modules/")).sort();
	const sites = files.flatMap((file) => findSpawnSites(file, readFileSync(join(ROOT, file), "utf8")).map((site) => ({ file, ...site })));
	expect(sites.length).toBeGreaterThan(0);
	const found = sites.filter((site) => site.problem !== null);
	expect(found.filter((site) => !(`${site.file} ${site.problem} ${site.name}` in EXEMPT)).map((site) => `${site.file}:${site.line} ${site.problem} ${site.name}`)).toEqual([]);
	expect(found.map((site) => `${site.file} ${site.problem} ${site.name}`)).toEqual(Object.keys(EXEMPT));
});

for (const kind of ["spawn", "spawnSync"]) {
	test(`the finder catches Bun.${kind} without the option`, () => {
		expect(problems(`Bun.${kind}(["a"], { stdin: "ignore", windowsHide: true });`)).toEqual([null]);
		expect(problems(`Bun.${kind}(["a"], { stdin: "ignore" });`)).toEqual(["missing"]);
		expect(problems(`Bun.${kind}(["a"]);`)).toEqual(["missing"]);
		expect(problems(`Bun.${kind}(["a"], { windowsHide: false });`)).toEqual(["missing"]);
	});
}

for (const kind of CHILD_PROCESS_KINDS) {
	test(`the finder catches child_process ${kind} without the option`, () => {
		const load = `import { ${kind} } from "node:child_process";\n`;
		expect(problems(`${load}${kind}("a", { windowsHide: true });`)).toEqual([null]);
		expect(findSpawnSites("sample.ts", `${load}${kind}("a", {});`)).toEqual([{ line: 2, name: kind, problem: "missing" }]);
	});
}

test("the finder follows a starting function under another name", () => {
	for (const [load, call] of [
		['import { spawn as run } from "node:child_process";', "run"],
		['import * as cp from "node:child_process";', "cp.spawn"],
		['const { spawn } = require("node:child_process");', "spawn"],
		["const { spawnSync: run } = Bun;", "run"],
		["const run = deps.spawn ?? Bun.spawn;", "run"],
		["", "(deps.spawn ?? Bun.spawn)"],
		['import { execFile } from "node:child_process"; const run = promisify(execFile);', "run"],
		["const first = Bun.spawn; const run = first;", "run"],
	] as const) {
		expect(problems(`${load}\n${call}(a, { windowsHide: true });`)).toEqual([null]);
		expect(problems(`${load}\n${call}(a, {});`)).toEqual(["missing"]);
	}
	expect(problems("function f(run = Bun.spawn) { run(a, {}); }")).toEqual(["missing"]);
});

test("the finder resolves options that are built before the call", () => {
	const problem = (options: string, before = "") => problems(`${before}\nBun.spawn(a, ${options});`)[0];
	expect(problem("options", "const options = { windowsHide: true };")).toBeNull();
	expect(problem("options", "const options = { env };")).toBe("missing");
	expect(problem("options", "let options = { windowsHide: true };")).toBe("missing");
	expect(problem("options", "function f(options) {}")).toBe("missing");
	expect(problem("{ ...base, env }", "const base = { windowsHide: true };")).toBeNull();
	expect(problem("{ windowsHide: true, ...base }", "const base = { windowsHide: false };")).toBe("missing");
	expect(problem("{ windowsHide: true, ...(limit ? { timeout: 1 } : {}) }")).toBeNull();
	expect(problem("{ ...(windows ? { windowsHide: true } : { detached: true }) }")).toBe("missing");
});

test("the finder reports a use it cannot follow and Bun's shell, and nothing in text or types", () => {
	expect(problems("start(Bun.spawn);")).toEqual(["untracked"]);
	expect(problems("const deps = { run: Bun.spawnSync };")).toEqual(["untracked"]);
	expect(problems('import { spawn } from "node:child_process"; const deps = { spawn };')).toEqual(["untracked"]);
	expect(problems("await Bun.$`a`;")).toEqual(["missing"]);
	expect(problems('// Bun.spawn(["a"])\nconst text = "Bun.spawn([])"; type P = ReturnType<typeof Bun.spawn>; /x/.exec(text); db.exec("a");')).toEqual([]);
	expect(problems("function f(spawn) { spawn(a); }")).toEqual([]);
});
