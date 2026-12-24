import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { answerAnchors, region } from "../fixtures/mutation.ts";
import { runAgentAndroidGuards } from "../unit/agent-android.guards.ts";

const SOURCE = "android/core/src/main/kotlin/dev/zigmini/core/Chat.kt";

// Bug 752: the Gradle run mutates the compiled ChatState.apply (AgentApplyMutator). The anchor check of scripts/mutation-select.ts
// stops here, without that build: the method must still be in its class. region() throws when one of them is gone.
const kotlin = readFileSync(join(import.meta.dir, "../..", SOURCE), "utf8").split("\n");
const owner = kotlin.slice(region(kotlin, "data class ChatState(", 1)[0]);
const body = owner.slice(0, owner.indexOf("}") + 1);
region(body, "    fun apply(e: Envelope", 1);
answerAnchors(1);

test("Android agent guards kill a seeded sample of real ChatState code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	console.log(`MUTATION_SEED seed=${seed}`);
	const log = await runAgentAndroidGuards(seed);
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
		target: `${SOURCE}:ChatState.apply`,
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
