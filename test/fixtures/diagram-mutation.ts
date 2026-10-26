import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec } from "./mutation.ts";
import { GUARDS } from "./diagram-delivery-guards.ts";

// Standalone local command only. CI and the ordinary delivery test never run mutations.
if (import.meta.main) {
	const value = process.env.ZGW_MUTATION_SEED;
	const seed = value === undefined ? crypto.getRandomValues(new Uint32Array(1))[0] : Number(value);
	if (seed === undefined || !Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("invalid_diagram_mutation_seed");
	const candidates = enumerateMutants([{
		file: "src/message-references.ts", anchor: "export function resolveMessageReferences(",
	}], [{
		name: "canonical-source-truncation", pattern: /text: data\.text/g, replace: () => "text: data.text.slice(1)",
	}]).filter((mutant) =>
		mutant.operator === "canonical-source-truncation" ||
		(mutant.operator === "equality-flip" &&
			(mutant.before.includes("event.conv !== conv") || mutant.before.includes('role: event.type === "message.user"'))));
	const spec: GuardSpec = {
		module: new URL("./diagram-delivery-guards.ts", import.meta.url).pathname,
		copy: ["src"], timeoutMs: 10_000,
	};
	const selected = sampleMutants(candidates, seed, 4);
	if (selected.length !== 4) throw new Error("diagram_mutation_candidates_missing");
	console.log(`DIAGRAM_MUTATION seed=${seed} count=${selected.length} guards=4 contractCases=18 boundMs=60000`);
	const first = selected[0];
	if (!first) throw new Error("diagram_mutation_empty");
	await runControl(first, spec);
	const started = performance.now();
	let survivors = 0;
	for (const mutant of selected) {
		const guardResults = [];
		// The shared child stops at its first failure. Run each existing case
		// separately so all four execute against every actual source mutation.
		for (const guard of GUARDS) {
			const remaining = 60_000 - (performance.now() - started);
			if (remaining <= 0) throw new Error("diagram_mutation_budget_exceeded");
			const result = await runMutant(mutant, {
				...spec, only: guard.name, timeoutMs: Math.min(10_000, remaining),
			});
			if (result.verdict === "timeout") throw new Error("diagram_mutation_guard_timeout");
			guardResults.push({ name: guard.name, verdict: result.verdict, killedBy: result.killedBy });
		}
		const killed = guardResults.some((result) => result.killedBy !== null);
		console.log(JSON.stringify({
			file: mutant.file, line: mutant.line, operator: mutant.operator,
			before: mutant.before, after: mutant.after, verdict: killed ? "killed" : "survived",
			executedGuards: guardResults.length, guardResults,
		}));
		if (!killed) survivors++;
	}
	console.log(`DIAGRAM_MUTATION_RESULT seed=${seed} survivors=${survivors}`);
	if (survivors) throw new Error("diagram_mutation_survived");
}
