import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import * as cache from "../../src/runtime/compile-cache.ts";
import * as testCache from "../fixtures/test-compile-cache.ts";
import { isolatedBridgeEnvironment, within } from "../contract/harness.ts";
import { GUARDS } from "./compile-cache.guards.ts";

const REPO = join(import.meta.dir, "..", "..");
const BRIDGE = join(REPO, "host/omo-bridge/bridge.ts");

for (const guard of GUARDS) test(`compile cache: ${guard.name}`, () => guard.run({ cache, test: testCache }));

function cacheFiles(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

test("bug 451: a bun test process gives its children a cache of its own, removes it at exit, and a nested bun test keeps it", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-b451-preload-")));
	try {
		const inherited = join(root, "inherited-cache");
		mkdirSync(join(root, "tmp"));
		mkdirSync(join(root, "module"));
		writeFileSync(join(root, "module", "print.js"), "console.log(process.env.NODE_COMPILE_CACHE);\n");
		writeFileSync(join(root, "nested.test.ts"), `import { test } from "bun:test";\nimport { writeFileSync } from "node:fs";\n`
			+ `test("nested", () => writeFileSync(${JSON.stringify(join(root, "nested.json"))}, JSON.stringify(process.env.NODE_COMPILE_CACHE)));\n`);
		writeFileSync(join(root, "outer.test.ts"), `import { test } from "bun:test";\nimport { readdirSync, writeFileSync } from "node:fs";\n`
			+ `test("outer", async () => {\n`
			+ `\tconst child = Bun.spawn([process.execPath, ${JSON.stringify(join(root, "module", "print.js"))}], { stdout: "pipe" });\n`
			+ `\tconst seen = (await new Response(child.stdout).text()).trim();\n\tawait child.exited;\n`
			+ `\tconst nested = Bun.spawn([process.execPath, "test", ${JSON.stringify(join(root, "nested.test.ts"))}], { cwd: ${JSON.stringify(REPO)}, stdout: "ignore", stderr: "ignore" });\n`
			+ `\tif (await nested.exited !== 0) throw new Error("nested bun test failed");\n`
			+ `\tconst own = process.env.NODE_COMPILE_CACHE;\n`
			+ `\twriteFileSync(${JSON.stringify(join(root, "outer.json"))}, JSON.stringify({ own, seen, files: readdirSync(own, { recursive: true }).length }));\n`
			+ `});\n`);
		const env: Record<string, string | undefined> = { ...process.env, TMPDIR: join(root, "tmp"), NODE_COMPILE_CACHE: inherited };
		delete env[testCache.OWNER_ENV];
		const outer = Bun.spawn([process.execPath, "test", join(root, "outer.test.ts")], { cwd: REPO, env, stdout: "pipe", stderr: "pipe" });
		const [code, , stderr] = await Promise.all([outer.exited, new Response(outer.stdout).text(), new Response(outer.stderr).text()]);
		expect(code, stderr).toBe(0);
		const result = JSON.parse(readFileSync(join(root, "outer.json"), "utf8")) as { own: string; seen: string; files: number };
		expect(result.own.startsWith(join(root, "tmp", "zgw-compile-cache-"))).toBe(true);
		expect(result.seen).toBe(result.own);
		expect(JSON.parse(readFileSync(join(root, "nested.json"), "utf8"))).toBe(result.own);
		expect(result.files).toBeGreaterThan(0);
		expect(existsSync(result.own)).toBe(false);
		// An entry names its source as a file URL; outer.test.ts itself (in the inherited cache) only quotes the path.
		const leaked = cacheFiles(inherited).filter((file) => readFileSync(file).toString("latin1").includes(`file://${join(root, "module")}`));
		expect(leaked).toEqual([]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}, 30_000);

test("bug 451: a bun test process stopped by SIGTERM still removes its children's cache folder and ends by that signal", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-b451-stop-")));
	try {
		mkdirSync(join(root, "tmp"));
		writeFileSync(join(root, "waits.test.ts"), `import { test } from "bun:test";\n`
			+ `test("waits", async () => { process.stdout.write(\`READY \${process.env.NODE_COMPILE_CACHE}\\n\`); await new Promise(() => {}); }, 60_000);\n`);
		const env: Record<string, string | undefined> = { ...process.env, TMPDIR: join(root, "tmp"), NODE_COMPILE_CACHE: join(root, "inherited-cache") };
		delete env[testCache.OWNER_ENV];
		const run = Bun.spawn([process.execPath, "test", join(root, "waits.test.ts")], { cwd: REPO, env, stdout: "pipe", stderr: "ignore" });
		const reader = run.stdout.getReader();
		const decoder = new TextDecoder();
		let out = "";
		const ready = (async () => {
			while (!/READY (\S+)\n/.test(out)) {
				const chunk = await reader.read();
				if (chunk.done) throw new Error(`bun test ended before READY: ${out}`);
				out += decoder.decode(chunk.value, { stream: true });
			}
			return /READY (\S+)\n/.exec(out)![1]!;
		})();
		const own = await within(ready, "waiting test ready", 20_000);
		expect(own.startsWith(join(root, "tmp", "zgw-compile-cache-"))).toBe(true);
		expect(existsSync(own)).toBe(true);
		run.kill("SIGTERM");
		await within(run.exited, "stopped bun test exit", 20_000);
		expect(run.signalCode).toBe("SIGTERM");
		expect(existsSync(own)).toBe(false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}, 45_000);

test("bug 451: the bridge starts the engine with its own compile cache folder and prunes old entries at start", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-b451-bridge-")));
	let bridge: Subprocess | undefined;
	try {
		const folder = cache.compileCacheDir(home);
		mkdirSync(join(folder, "v-test"), { recursive: true });
		const old = join(folder, "v-test", "old");
		const fresh = join(folder, "v-test", "fresh");
		writeFileSync(old, "o");
		writeFileSync(fresh, "f");
		const eightDaysAgo = (Date.now() - 8 * 24 * 3_600_000) / 1000;
		utimesSync(old, eightDaysAgo, eightDaysAgo);
		const socket = join(home, "run", "omo-rpc.sock");
		const engineEnvFile = join(home, "engine-env");
		const fake = join(home, "fake-omo");
		writeFileSync(fake, `#!/bin/sh\nprintf '%s' "$NODE_COMPILE_CACHE" > "${engineEnvFile}"\n: > "${socket}"\nexec sleep 120\n`);
		chmodSync(fake, 0o700);
		const proc = Bun.spawn([process.execPath, BRIDGE], {
			env: { ...isolatedBridgeEnvironment(process.env), HOME: home, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_BIN: fake,
				ZGW_OMO_SOCKET: socket, ZGW_OMO_AGENT_DIR: join(home, "agent"), ZGW_OMO_PORT: "0", NODE_COMPILE_CACHE: join(home, "inherited") },
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		bridge = proc;
		const reader = proc.stdout.getReader();
		const decoder = new TextDecoder();
		let out = "";
		const pruned = (async () => {
			while (!out.includes("omo bridge: compile cache pruned")) {
				const chunk = await reader.read();
				if (chunk.done) throw new Error(`bridge stdout closed: ${out}`);
				out += decoder.decode(chunk.value, { stream: true });
			}
		})();
		await within(pruned, "bridge prune log", 20_000);
		expect(out).toContain("compile cache pruned removed=1 removedBytes=1 entries=2 bytes=2");
		expect(readFileSync(engineEnvFile, "utf8")).toBe(folder);
		expect([existsSync(old), existsSync(fresh)]).toEqual([false, true]);
	} finally {
		bridge?.kill("SIGTERM");
		await bridge?.exited;
		rmSync(home, { recursive: true, force: true });
	}
}, 30_000);
