import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runMutant, type GuardSpec } from "../fixtures/mutation.ts";
import { MutationLeafError, runLeafChild, superviseLeaf } from "../fixtures/mutation-safe.ts";

const ORIGINAL = "export const value = () => 1;";
const MUTANT = { id: "leaf-value", file: "src/value.ts", line: 1, operator: "number-shift", before: ORIGINAL, after: ORIGINAL };
const GUARD_SOURCE = `
import { strictEqual } from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export const load = async (src) => {
	mkdtempSync(join(tmpdir(), "guard-"));
	return await import(join(src, "value.ts"));
};
export const GUARDS = [{ name: "value", run: (m) => {
	strictEqual(m.value(), 1, "value_changed");
} }];
`;

for (const row of [
	{ name: "normal exit", after: ORIGINAL, verdict: "survived", killedBy: null, timeoutMs: 10_000 },
	{ name: "guard failure", after: "export const value = () => 2;", verdict: "killed", killedBy: "value: value_changed", timeoutMs: 10_000 },
	{ name: "timeout", after: "export const value = () => { for (;;) {} };", verdict: "timeout",
		killedBy: "timeout: no verdict in 1500 ms (SIGKILL)", timeoutMs: 1_500 },
	// Bug 990: it holds 300 MiB and grows no further, so a runner that does not stop it does no harm.
	{ name: "memory over the limit", after: "export const value = () => { const kept = globalThis.kept = []; while (kept.length < 30) kept.push(new Uint8Array(10 << 20).fill(1)); for (;;) {} };",
		verdict: "memory", killedBy: null, timeoutMs: 10_000, limitMb: "200" },
	{ name: "startup failure", after: `throw new Error("leaf_load_failed"); ${ORIGINAL}`, phase: "startup",
		diagnostic: /leaf_load_failed/, timeoutMs: 10_000 },
	{ name: "sandbox denial", after: `export const value = () => Bun.spawn(["/usr/bin/true"]);`, phase: "verdict",
		diagnostic: /EPERM|operation not permitted/i, timeoutMs: 10_000 },
	{ name: "exit with no verdict", after: `export const value = () => process.exit(1);`, phase: "verdict",
		diagnostic: /missing guard verdict/, timeoutMs: 10_000 },
] as const) {
	test.if(process.platform === "darwin")(`leaf mutator reports ${row.name} only after removing the owned trees`, async () => {
		const root = mkdtempSync(join(tmpdir(), "zgw-mutation-leaf-test-"));
		const scratch = join(root, "tmp");
		const previous = process.env.TMPDIR;
		const previousLimit = process.env.ZGW_MUTATION_MUTANT_MB;
		try {
			if (row.limitMb !== undefined) process.env.ZGW_MUTATION_MUTANT_MB = row.limitMb;
			mkdirSync(scratch);
			mkdirSync(join(root, "src"));
			writeFileSync(join(root, MUTANT.file), `${ORIGINAL}\n`);
			const guards = join(root, "guards.ts");
			writeFileSync(guards, GUARD_SOURCE);
			process.env.TMPDIR = scratch;
			const spec: GuardSpec = { module: guards, root, childProcess: "leaf", timeoutMs: row.timeoutMs };

			const pending = runMutant({ ...MUTANT, after: row.after }, spec);
			if (row.diagnostic !== undefined) {
				const error = await pending.then(() => null, (error: unknown) => error);
				expect(error).toBeInstanceOf(MutationLeafError);
				expect(error).toMatchObject({ phase: row.phase, diagnostic: expect.stringMatching(row.diagnostic) });
			} else {
				const { verdict, killedBy } = await pending;
				expect({ verdict, killedBy }).toEqual({ verdict: row.verdict, killedBy: row.killedBy });
			}
			expect(readdirSync(scratch)).toEqual([]);
		} finally {
			if (previous === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = previous;
			if (previousLimit === undefined) delete process.env.ZGW_MUTATION_MUTANT_MB;
			else process.env.ZGW_MUTATION_MUTANT_MB = previousLimit;
			rmSync(root, { recursive: true, force: true });
		}
	}, 15_000);
}

test.if(process.platform === "darwin")("leaf supervisor prevents new processes and reaps its child when the owner disconnects", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-mutant-leaf-test-"));
	const script = `
		try {
			const child = Bun.spawn(["/usr/bin/true"], { env: process.env, stdin: "ignore" });
			await child.exited;
			throw new Error("fork_allowed");
		} catch (error) {
			if (error.code !== "EPERM") throw error;
		}
		console.log("LEAF_READY " + process.pid);
		for (;;) {}
	`;
	const supervisor = Bun.spawn(superviseLeaf([process.execPath, "--no-env-file", "-e", script], [root], 8_000), {
		env: process.env, stdin: "pipe", stdout: "pipe", stderr: "pipe",
	});
	const stderr = new Response(supervisor.stderr).text();
	const reader = supervisor.stdout.pipeThrough(new TextDecoderStream()).getReader();
	try {
		let output = "";
		let pid: number | undefined;
		while (pid === undefined) {
			const { done, value } = await reader.read();
			if (done) throw new Error(`leaf did not start: ${await stderr}`);
			output += value;
			const child = /^LEAF_READY ([1-9]\d*)$/m.exec(output);
			if (child) pid = Number(child[1]);
		}
		expect(pid).toBeGreaterThan(1);

		await supervisor.stdin.end();

		expect(await supervisor.exited).toBe(124);
		expect((await stderr).trim()).toBe("ZGW_MUTANT_LEAF_CLEANUP interrupted");
		expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
		expect(existsSync(root)).toBe(false);
	} finally {
		await supervisor.stdin.end();
		await supervisor.exited;
		await reader.cancel();
		rmSync(root, { recursive: true, force: true });
	}
}, 12_000);

test.if(process.platform === "darwin")("leaf runner fails instead of returning a kill when it cannot verify cleanup", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-mutation-leaf-test-"));
	try {
		const result = await runLeafChild([process.execPath, "-e", "process.exit(1)"], {
			cwd: root, temp: root, cleanup: [root], limitMs: 5_000, limitBytes: 2 ** 31,
		}).then(() => null, (error: unknown) => error);
		expect(result).toBeInstanceOf(MutationLeafError);
		expect(result).toMatchObject({ phase: "cleanup" });
		expect(existsSync(root)).toBe(true);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}, 10_000);
