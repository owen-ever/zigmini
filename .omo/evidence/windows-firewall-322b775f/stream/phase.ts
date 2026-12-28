// The checks of test/unit/http-answers.guards.ts started at 20 points of Bun's 4 s round, with 250 ms between the parts of the streamed answer
// so that the old order meets a look often. "old" is the file of origin/dev, "new" the one of the tree.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const W = join(import.meta.dir, "../../..");
const answers = await import(join(W, "src/http-answers.ts"));
const dir = mkdtempSync(join(tmpdir(), "zgw-851-"));
// Keeps the round of this process going while the checks start and stop their own servers.
const clock = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("ok") });
let bad = 0;
try {
	const sources = {
		old: Bun.spawnSync(["git", "-C", W, "show", "origin/dev:test/unit/http-answers.guards.ts"]).stdout.toString(),
		new: await Bun.file(join(W, "test/unit/http-answers.guards.ts")).text(),
	};
	for (const [name, source] of Object.entries(sources)) {
		const slow = source.replace("setImmediate(resolve);", "setTimeout(resolve, 250);").replaceAll('"../', `"${join(W, "test")}/`);
		if (!slow.includes("setTimeout(resolve, 250)")) throw new Error("the stream was not found");
		writeFileSync(join(dir, `${name}.ts`), slow);
	}
	for (const name of Object.keys(sources)) {
		const { GUARDS } = await import(join(dir, `${name}.ts`)) as { GUARDS: { name: string; run: (modules: unknown) => Promise<void> }[] };
		const failures = await Promise.all(Array.from({ length: 20 }, async (_, phase) => {
			await Bun.sleep(phase * 200);
			const modules = { answers: { ...answers } };
			const failed: string[] = [];
			for (const guard of GUARDS) await guard.run(modules).catch(() => { failed.push(guard.name); });
			return failed;
		}));
		const runs = failures.filter((failed) => failed.length > 0).length;
		console.log(`${name}: ${runs} of 20 runs failed, ${JSON.stringify([...new Set(failures.flat())])}`);
		if (name === "new" ? runs > 0 : runs === 0) bad++;
	}
} finally {
	await clock.stop(true);
	rmSync(dir, { recursive: true, force: true });
}
console.log(`PHASE bad=${bad}`);
process.exit(bad);
