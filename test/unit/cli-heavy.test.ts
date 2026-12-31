import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GUARDS, load, onlyHistoryOf } from "./cli-heavy.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const MAIN = join(ROOT, "src/cli/main.ts");
const homes: string[] = [];
afterEach(() => {
	for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

// The guards get their module through the same load as in a mutation run, so the two cannot drift apart.
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

test("load imports the command module of the src tree it is given", async () => {
	expect(modules.heavy).toBe(await import("../../src/cli/heavy.ts"));
	const tree = mkdtempSync(join(tmpdir(), "zgw-cli-heavy-load-"));
	homes.push(tree);
	mkdirSync(join(tree, "cli"));
	writeFileSync(join(tree, "cli", "heavy.ts"), "export const heavyCommand = \"from the given tree\";\n");
	expect((await load(tree, ROOT)).heavy.heavyCommand as unknown).toBe("from the given tree");
});

type Switch = "on" | "off";

/** A temp home whose slot folder exists only when the switch is on; the env of the CLI process has no bypass and no slot marker. */
function setup(mode: Switch): { home: string; slots: string; env: Record<string, string> } {
	const home = mkdtempSync(join(tmpdir(), "zgw-cli-heavy-proc-"));
	homes.push(home);
	const slots = join(home, "heavy-slots");
	if (mode === "on") {
		mkdirSync(slots);
		writeFileSync(join(slots, ".switch"), "on\n");
	}
	const env: Record<string, string> = { ZIGMINI_HOME: home, ZGW_HOME: home, LANG: "en_US.UTF-8" };
	for (const key of ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"]) {
		const value = process.env[key];
		if (value !== undefined) env[key] = value;
	}
	return { home, slots, env };
}

function zigmini(env: Record<string, string>, args: readonly string[]) {
	return Bun.spawn(["bun", MAIN, "heavy", ...args], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
}

async function run(mode: Switch, args: readonly string[]) {
	const { home, slots, env } = setup(mode);
	const proc = zigmini(env, args);
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	return { code, out, err, home, slots };
}

for (const mode of ["off", "on"] as const) {
	test(`switch ${mode}: the wrapped command's exit status 7 comes back, with no consent given in this home`, async () => {
		const result = await run(mode, ["test", "--", "sh", "-c", "exit 7"]);
		expect(result.code).toBe(7);
		expect(result.out).toBe("");
		expect(existsSync(join(result.home, "consent"))).toBe(false);
	});

	test(`switch ${mode}: zigmini heavy prioritize is an unknown kind, exit 2 with the usage`, async () => {
		const result = await run(mode, ["prioritize", "--", "true"]);
		expect(result.code).toBe(2);
		expect(result.out).toBe("");
		expect(result.err).toContain("prioritize");
		expect(result.err).toContain("test|");
	});

	test(`switch ${mode}: --clean-env hands the command the bug 97 environment plus the slot kind`, async () => {
		const result = await run(mode, ["test", "--clean-env", "--", "env"]);
		expect(result.code).toBe(0);
		const names = result.out.split("\n").filter((line) => line !== "").map((line) => line.slice(0, line.indexOf("=")));
		expect(names.sort()).toEqual(["HOME", "LANG", "LOGNAME", "PATH", "SHELL", "TMPDIR", "USER", "ZGW_HEAVY_SLOT"].filter((name) => names.includes(name)));
		expect(result.out).toContain("ZGW_HEAVY_SLOT=test\n");
		expect(result.out).not.toContain("ZIGMINI_HOME=");
	});

	test(`switch ${mode}: SIGTERM then SIGINT stop the command and the status is 143, as with the other mode`, async () => {
		const { home, slots, env } = setup(mode);
		// Two signals that are sent at once can arrive in either order. So the command says when the first one has stopped it, and it
		// stays until the second one was sent: it waits for a line in the pipe.
		const pipe = join(home, "end");
		const proc = zigmini(env, ["test", "--", "sh", "-c", 'mkfifo "$0"; trap \'echo stopping; read -r line < "$0"; exit 0\' TERM; echo $$; while :; do sleep 600; done', pipe]);
		const reader = proc.stdout.getReader();
		const said = async () => new TextDecoder().decode((await reader.read()).value).trim();
		const pid = Number(await said());
		expect(Number.isInteger(pid) && pid > 1).toBe(true);
		proc.kill("SIGTERM");
		expect(await said()).toBe("stopping");
		proc.kill("SIGINT");
		writeFileSync(pipe, "\n");
		expect(await proc.exited).toBe(143);
		expect(() => process.kill(pid, 0)).toThrow();
		if (mode === "on") expect(readdirSync(slots).filter((name) => /^test-\d+$/.test(name))).toEqual([]);
		else expect(existsSync(slots)).toBe(false);
	});
}

test("switch off leaves only the history of the run, in a folder that stays off; switch on leaves an end record in the temp home only", async () => {
	const off = await run("off", ["build", "--", "true"]);
	// Improvement 741: without the history `heavy check` would never know a command on an install without the slots.
	onlyHistoryOf(off.slots);
	const on = await run("on", ["build", "--", "true"]);
	expect(on.code).toBe(0);
	expect(readdirSync(on.slots).filter((name) => name.startsWith(".end-"))).toHaveLength(1);
});
