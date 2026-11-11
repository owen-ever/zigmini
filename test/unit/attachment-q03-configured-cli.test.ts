import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";

test("configured Q03 reports an unverified host as blocked", async () => {
	const root = mkdtempSync(join(tmpdir(), "q03-cli-block-"));
	const candidate = join(root, "candidate");
	const authDirectory = join(root, "not-a-credential");
	const evidence = join(root, "evidence");
	const trash = join(homedir(), ".Trash");
	try {
		const cli = join(candidate, "node_modules/@code-yeongyu/senpi/dist");
		mkdirSync(cli, { recursive: true });
		writeFileSync(join(cli, "cli.js"), "");
		mkdirSync(authDirectory);
		const child = Bun.spawn([process.execPath, "scripts/check-attachments.ts", "--scenario", "Q03", "--provider", "configured"], {
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
			env: {
				HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, PATH: process.env.PATH,
				USER: process.env.USER, LOGNAME: process.env.LOGNAME, SHELL: process.env.SHELL, LANG: "C",
				ATTACHMENT_Q03_ENGINE_ROOT: candidate, ATTACHMENT_Q03_AUTH_PATH: authDirectory,
				ATTACHMENT_EVIDENCE_DIR: evidence,
			},
			signal: AbortSignal.timeout(15_000),
		});
		const [exit, stdout, stderr] = await Promise.all([
			child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
		]);
		expect(exit).toBe(3);
		expect(stderr.trim()).toBe("Q03_BLOCKED host_network_unverified");
		expect(stdout).toContain("Q03_EVIDENCE");
		const records = readdirSync(evidence);
		expect(records).toHaveLength(1);
		const record = records[0];
		if (!record) throw new Error("q03_evidence_missing");
		const coverage: unknown = await Bun.file(join(evidence, record, "coverage.json")).json();
		expect(coverage).toEqual({ Q03: { status: "blocked", reason: "host_network_unverified" } });
	} finally {
		mkdirSync(trash, { recursive: true });
		renameSync(root, join(trash, basename(root)));
	}
});
