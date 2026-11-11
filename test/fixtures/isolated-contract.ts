import { expect, test } from "bun:test";
import { basename } from "node:path";

const REPO = new URL("../../", import.meta.url).pathname;

/**
 * Runs one engine contract file in its own `bun test` process. The 294 engine contracts load a pinned engine clone into the
 * test process; another engine loaded later in the same process (attachment-engine) then resolved its bare package imports
 * to the first engine's modules. A child process per file keeps every engine's module graph to itself.
 */
export function isolatedContract(file: string, timeoutMs: number): void {
	test(`${basename(file)} passes in its own bun test process`, async () => {
		const child = Bun.spawn([process.execPath, "test", file], { cwd: REPO, env: process.env, stdout: "pipe", stderr: "pipe",
			timeout: timeoutMs - 10_000, killSignal: "SIGKILL" });
		const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		process.stdout.write(out);
		process.stderr.write(err);
		const lines = `${out}\n${err}`.split("\n");
		expect({ code, failed: lines.filter((line) => line.startsWith("(fail)")), ran: lines.some((line) => /^ *\d+ pass$/.test(line)) })
			.toEqual({ code: 0, failed: [], ran: true });
	}, timeoutMs);
}
