import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type GuardSpec } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/frame-socket.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/frame-socket.guards.ts"),
	copy: ["src/omo/frame-socket.ts"],
	timeoutMs: 30_000,
};

const EQUIVALENT: readonly string[] = [];

test("frame socket guards detect a fresh bounded sample of real code mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT, {
		name: "mask-dropped", pattern: /payload\[i\]! \^ mask\[i & 3\]!/g, replace: () => "payload[i]!",
	}]);
	const sample = sampleMutants(candidates, seed, 20);
	const first = sample[0];
	if (!first) throw new Error("frame_socket_mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	await runControl(first, SPEC);
	const results = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, `frame-socket-seed${seed}.json`),
		`${JSON.stringify({ target: "src/omo/frame-socket.ts", seed, candidates: candidates.length, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 600_000);
