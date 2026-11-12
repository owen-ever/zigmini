import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const repository = resolve(import.meta.dir, "../..");

async function run(args: string[], prepare?: (temp: string) => Record<string, string>) {
	const actualHome = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-cli-")));
	try {
		const child = Bun.spawn([process.execPath, join(repository, "scripts/check-attachments.ts"), ...args], {
			cwd: repository, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: { HOME: temp, TMPDIR: temp, PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "en_US.UTF-8",
				ATTACHMENT_EVIDENCE_DIR: join(temp, "evidence"), ...prepare?.(temp) },
			signal: AbortSignal.timeout(20_000),
		});
		const [exit, stdout, stderr] = await Promise.all([
			child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
		]);
		return { exit, output: stdout + stderr };
	} finally {
		renameSync(temp, join(actualHome, ".Trash", `${basename(temp)}-${Date.now()}`));
	}
}

test("configured Q03 refuses to run when the candidate engine is missing", async () => {
	const result = await run(["--scenario", "Q03", "--provider", "configured"],
		(temp) => ({ ATTACHMENT_Q03_ENGINE_ROOT: join(temp, "missing") }));
	expect(result.exit).toBe(3);
	expect(result.output).toContain("Q03_BLOCKED candidate_required");
});

test("configured provider rejects any scenario other than Q03", async () => {
	const result = await run(["--scenario", "Q03,Q01", "--provider", "configured"]);
	expect(result.exit).toBe(2);
});

test("configured Q03 stops before reading a blocked subscription account while the host network is unverified", async () => {
	const result = await run(["--scenario", "Q03", "--provider", "configured"], (temp) => {
		const candidate = join(temp, "candidate");
		const core = join(candidate, "node_modules/@code-yeongyu/senpi/dist");
		mkdirSync(core, { recursive: true });
		writeFileSync(join(core, "cli.js"), "");
		const auth = join(temp, "synthetic-auth.json");
		writeFileSync(auth, JSON.stringify({ "anthropic-subscription": {
			type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
			expires: 4_102_444_800_000, accounts: [{
				name: "one", access: "synthetic-access", refresh: "synthetic-refresh",
				expires: Date.now() + 3_600_000, blockedUntil: Date.now() + 3_600_000,
			}],
		} }));
		return { ATTACHMENT_Q03_ENGINE_ROOT: candidate, ATTACHMENT_Q03_AUTH_PATH: auth };
	});
	expect(result.exit).toBe(3);
	expect(result.output).toContain("Q03_BLOCKED host_network_unverified");
});

test("fixture provider still rejects unknown scenarios", async () => {
	const result = await run(["--scenario", "Q99", "--provider", "fixture"]);
	expect(result.exit).toBe(2);
	expect(result.output).toContain("unknown_scenario:Q99");
});

test("configured Q03 records blocked attempts separately from earlier success evidence", async () => {
	const home = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-cli-evidence-")));
	const evidence = join(temp, "evidence");
	const previous = JSON.stringify({ Q03: { status: "passed" } });
	mkdirSync(evidence);
	writeFileSync(join(evidence, "coverage.json"), previous);
	try {
		for (let index = 0; index < 2; index++) {
			const child = Bun.spawn([process.execPath, join(repository, "scripts/check-attachments.ts"), "--scenario", "Q03", "--provider", "configured"], {
				cwd: repository, stdin: "ignore", stdout: "pipe", stderr: "pipe",
				env: { HOME: temp, TMPDIR: temp, PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "en_US.UTF-8",
					ATTACHMENT_Q03_ENGINE_ROOT: join(temp, "missing"), ATTACHMENT_EVIDENCE_DIR: evidence },
				signal: AbortSignal.timeout(20_000),
			});
			const [exit] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			expect(exit).toBe(3);
		}
		expect(readFileSync(join(evidence, "coverage.json"), "utf8")).toBe(previous);
		const runs = readdirSync(evidence, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name.startsWith("q03-"));
		expect(runs).toHaveLength(2);
		for (const run of runs) {
			const result: unknown = JSON.parse(readFileSync(join(evidence, run.name, "coverage.json"), "utf8"));
			const q03: unknown = result !== null && typeof result === "object" ? Reflect.get(result, "Q03") : undefined;
			expect(q03 !== null && typeof q03 === "object" ? Reflect.get(q03, "status") : undefined).toBe("blocked");
		}
	} finally { renameSync(temp, join(home, ".Trash", `${basename(temp)}-${Date.now()}`)); }
});
