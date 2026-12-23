import { expect, test } from "bun:test";
import { basename } from "node:path";

const REPO = new URL("../../", import.meta.url).pathname;

/**
 * Runs one engine contract file in its own `bun test` process, for a file that loads another engine than the one under test into the
 * test process. An engine registers its packages by name for the whole process, so a second engine there gets the modules of the first
 * (bug 715, one-engine.ts finds it). A child process per file keeps every engine's module graph to itself.
 */
export function isolatedContract(file: string, timeoutMs: number): void {
	test(`${basename(file)} passes in its own bun test process`, async () => {
		const child = Bun.spawn([process.execPath, "test", file], { cwd: REPO, env: { ...process.env, ZGW_ISOLATED_CONTRACT: "1" }, stdout: "pipe", stderr: "pipe",
			timeout: timeoutMs - 10_000, killSignal: "SIGKILL" });
		const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		process.stdout.write(out);
		process.stderr.write(err);
		const lines = `${out}\n${err}`.split("\n");
		expect({ code, failed: lines.filter((line) => line.startsWith("(fail)")), ran: lines.some((line) => /^ *\d+ pass$/.test(line)) })
			.toEqual({ code: 0, failed: [], ran: true });
	}, timeoutMs);
}
