import { expect, test } from "bun:test";
import { randomInt } from "node:crypto";
import { mkdtempSync, mkdirSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/q03-sdk-proxy.py";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);

async function run(proxy: string): Promise<{ exit: number; stdout: string; stderr: string }> {
	const fixture = new URL("../fixtures/attachments/runtime/q03-sdk-proxy-check.py", import.meta.url).pathname;
	const broker = new URL("../fixtures/attachments/runtime/q03-sdk-broker.py", import.meta.url).pathname;
	const child = Bun.spawn(["/Library/Developer/CommandLineTools/usr/bin/python3", "-B", fixture, proxy, broker], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, PATH: "/usr/bin:/bin", LANG: "C" },
		signal: AbortSignal.timeout(15_000),
	});
	const [exit, stdout, stderr] = await Promise.all([
		child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
	]);
	return { exit, stdout: stdout.trim(), stderr: stderr.trim() };
}

test("Q03 SDK proxy detects directional descriptor mutations", async () => {
	const proxy = new URL("../fixtures/attachments/runtime/q03-sdk-proxy.py", import.meta.url).pathname;
	const source = await Bun.file(proxy).text();
	expect(await run(proxy)).toEqual({ exit: 0, stdout: "Q03_SDK_PROXY_IO_OK", stderr: "" });
	const operators: readonly MutationOperator[] = [
		{
			name: "input-wrong-end",
			pattern: /array\.array\("i", \[input_read, output_write, error_write\]\)/g,
			replace: () => 'array.array("i", [input_write, output_write, error_write])',
		},
		{
			name: "output-wrong-end",
			pattern: /array\.array\("i", \[input_read, output_write, error_write\]\)/g,
			replace: () => 'array.array("i", [input_read, output_read, error_write])',
		},
		{
			name: "error-wrong-end",
			pattern: /array\.array\("i", \[input_read, output_write, error_write\]\)/g,
			replace: () => 'array.array("i", [input_read, output_write, error_read])',
		},
	];
	const candidates = enumerateMutants([{ file, anchor: "handles = array.array", lines: 1 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 1);
	expect(sample).toHaveLength(1);
	const root = mkdtempSync(join(tmpdir(), "q03-sdk-proxy-mutation-"));
	const trash = join(homedir(), ".Trash");
	try {
		const mutant = sample[0];
		if (!mutant) throw new Error("missing_proxy_mutant");
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		const path = join(root, "proxy.py");
		await Bun.write(path, lines.join("\n"));
		const result = await run(path);
		const killed = result.exit !== 0 && result.stderr.includes("sdk_fds_not_directional");
		console.log("Q03_SDK_PROXY_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: 1, results: [{ id: mutant.id, killed }], excluded: [] }));
		expect(killed).toBe(true);
	} finally {
		mkdirSync(trash, { recursive: true });
		renameSync(root, join(trash, basename(root)));
	}
});
