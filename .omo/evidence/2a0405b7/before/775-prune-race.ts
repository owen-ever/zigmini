// Bug 775 race: two processes prune one temp cache root at the same moment. Usage: bun 775-prune-race.ts <repository>
// 400 rounds of 40 abandoned generations (no inventory, no builder file); the second process runs once and gets one line per round.
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";

const [repository, role] = process.argv.slice(2);
if (!repository) throw new Error("usage: bun 775-prune-race.ts <repository>");
const { pruneContractEngines } = await import(join(resolve(repository), "test/fixtures/contract-engine.ts"));

function prune(root: string): string {
	try {
		pruneContractEngines(root);
		return "ok";
	} catch (error) {
		const { code, syscall } = error as NodeJS.ErrnoException;
		return `${code} ${syscall}`;
	}
}

if (role === "second") {
	for await (const root of createInterface({ input: process.stdin })) console.log(prune(root));
} else {
	const ROUNDS = 400;
	const second = Bun.spawn([process.execPath, import.meta.path, repository, "second"], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
	const reader = createInterface({ input: Readable.fromWeb(second.stdout as never) })[Symbol.asyncIterator]();
	const root = mkdtempSync(join(tmpdir(), "zgw775-race-"));
	const results = new Map<string, number>();
	let leftover = 0;
	try {
		for (let round = 0; round < ROUNDS; round++) {
			for (let i = 0; i < 40; i++) mkdirSync(join(root, `9.9.9-key${i}.gen-dead${i}`));
			second.stdin.write(`${root}\n`);
			second.stdin.flush();
			const first = prune(root);
			const answer = await reader.next();
			if (answer.done) throw new Error("second_process_ended");
			for (const result of [first, answer.value]) results.set(result, (results.get(result) ?? 0) + 1);
			leftover += readdirSync(root).length;
		}
	} finally {
		second.stdin.end();
		await second.exited;
		rmSync(root, { recursive: true, force: true });
	}
	const total = [...results.values()].reduce((sum, n) => sum + n, 0);
	console.log(`RACE results=${total} failures=${total - (results.get("ok") ?? 0)} leftover=${leftover} ${JSON.stringify(Object.fromEntries(results))}`);
	if ((results.get("ok") ?? 0) !== total || total !== ROUNDS * 2) process.exitCode = 1;
}
