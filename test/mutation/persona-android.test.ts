import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runPersonaAndroidGuards } from "../unit/persona-android.guards.ts";

test("Android persona guards kill a seeded sample of real ChatState code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	console.log(`MUTATION_SEED seed=${seed}`);
	const log = await runPersonaAndroidGuards(seed);
	const header = /^seed=(\d+) mutants=(\d+) excluded=(\d+) chosen=(\d+)$/m.exec(log);
	expect(header).not.toBeNull();
	const results = log.split("\n").filter((line) => line.startsWith("apply@")).map((line) => ({
		id: line.split(" ")[0],
		killedBy: line.includes(" killed: ") ? line.slice(line.indexOf(" killed: ") + 9) : null,
	}));
	const survivors = results.filter((result) => result.killedBy === null);
	const excluded = log.split("\n").filter((line) => line.startsWith("excluded "));
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `task-14-mutation-seed${seed}.json`), `${JSON.stringify({
		target: "android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:ChatState.apply",
		seed, candidates: Number(header?.[2]), selected: Number(header?.[4]), excluded,
		watchers: 4, newBehaviorTests: 5, results, survivors, log,
	}, null, 2)}\n`);
	expect(Number(header?.[1])).toBe(seed);
	expect(results.length).toBe(Number(header?.[4]));
	expect(results.length).toBeGreaterThan(0);
	expect(excluded.length).toBe(Number(header?.[3]));
	expect(survivors).toEqual([]);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length}/${results.length} survived=${survivors.length}`);
}, 270_000);
