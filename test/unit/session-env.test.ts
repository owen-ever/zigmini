import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");

// Bug 606: what a work session hands a test run besides the few variables a test needs. The last two are names nobody has listed.
const INHERITED = {
	SENPI_RPC_INTERNAL_KEY_STDIN: "1", ZGW_LAN_HOST: "127.0.0.1", GIT_CONFIG_COUNT: "0", XPC_SERVICE_NAME: "test.zigmini.session",
	ZGW_NAME_NOBODY_LISTED: "1", SENPI_NAME_NOBODY_LISTED: "1",
};
const INPUTS = { ZGW_STORE_OLD_ENGINE: "/t/old", ZGW_ENGINE_SOURCE: "/t/source", ZGW_MUTATION_SEED: "7", ZGW_TEST_EVIDENCE_DIR: "/t/evidence" };

/** The names of INHERITED, ZGW_LAN_PORT and INPUTS that `command` sees when a work session, not a test, starts it. */
async function seenBy(dir: string, command: readonly string[]): Promise<string[][]> {
	const held = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	try {
		const tmp = join(dir, "tmp");
		mkdirSync(tmp);
		// guardSpawn marks every child of a test as nested; a work session's child has no such mark.
		const child = Bun.spawn(["/usr/bin/env", "-u", "ZGW_TAILSCALE_ROOT", ...command], { cwd: ROOT, stdout: "pipe", stderr: "pipe",
			env: { ...process.env, ...INHERITED, ...INPUTS, ZGW_LAN_PORT: String(held.port), TMPDIR: tmp } });
		const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		expect(code, err).toBe(0);
		return out.split("\n").filter((line) => line.startsWith("SEEN ")).map((line) => JSON.parse(line.slice(5)) as string[]);
	} finally {
		await held.stop(true);
	}
}

const NAMES = JSON.stringify([...Object.keys(INHERITED), "ZGW_LAN_PORT", ...Object.keys(INPUTS)]);
const PRINT = `console.log("SEEN " + JSON.stringify(${NAMES}.filter((name) => process.env[name] !== undefined)));`;

test("bug 606: a test run and the children it starts get the test inputs and nothing else of the work session", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-session-env-"));
	try {
		writeFileSync(join(dir, "print.js"), PRINT);
		writeFileSync(join(dir, "probe.test.ts"), `import { test } from "bun:test";
import { execFileSync } from "node:child_process";
test("probe", async () => {
	${PRINT}
	const script = ${JSON.stringify(join(dir, "print.js"))};
	for (const options of [{}, { env: { ...process.env } }])
		process.stdout.write(await new Response(Bun.spawn([process.execPath, script], { stdout: "pipe", ...options }).stdout).text());
	process.stdout.write(execFileSync(process.execPath, [script]));
});
`);
		const inputs = Object.keys(INPUTS);
		expect(await seenBy(dir, [process.execPath, "test", join(dir, "probe.test.ts")])).toEqual([inputs, inputs, inputs, inputs]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);

test("bug 606: a script that starts engines through the contract harness without the test preload is clean as well", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-session-env-"));
	try {
		const script = join(dir, "script.ts");
		writeFileSync(script, `import ${JSON.stringify(join(ROOT, "test/contract/harness.ts"))};\n${PRINT}\n`);
		expect(await seenBy(dir, [process.execPath, script])).toEqual([Object.keys(INPUTS)]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);
