import { deepStrictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type * as Baseline from "../fixtures/agent-collaboration-fixture-baseline.ts";

type Modules = typeof Baseline;
export const accepted = {
	sha: "1bffaf35f943a911d27ce7fc2e18887b58bd4f55",
	capabilities: ["agent.files.list", "agent.files.download", "agent.turn.files", "agent.definition.applied", "agent.documentation.extension"],
	knownGaps: [295],
};
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/agent-collaboration-fixture-baseline.ts", anchor: "export function requireBaseline" },
];
export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "accepts consumed capabilities despite the unrelated draft gap", run(m) {
		// Given command 6's accepted baseline, including known gap 295.
		const input = { ...accepted, uxAllComplete: false };
		// When only verified capabilities are consumed.
		const result = m.requireBaseline(input, accepted.sha);
		// Then the exact accepted SHA and capabilities survive the boundary.
		deepStrictEqual(result, accepted);
	} },
	{ name: "rejects a different implementation SHA", run(m) {
		// Given a structurally valid manifest from a different implementation.
		const input = { ...accepted, sha: "0".repeat(40) };
		// When it is compared with the actual source SHA, then no fixture may start.
		throws(() => m.requireBaseline(input, accepted.sha), { code: "dependency_not_ready" });
	} },
	{ name: "rejects every missing required consumed capability", run(m) {
		// Given each required capability omitted in turn.
		for (const missing of accepted.capabilities) {
			const input = { ...accepted, capabilities: accepted.capabilities.filter(value => value !== missing) };
			// When that manifest is consumed, then the dependency gate rejects it.
			throws(() => m.requireBaseline(input, accepted.sha, []), { code: "dependency_not_ready" });
		}
	} },
	{ name: "rejects consuming an interface absent from the verified manifest", run(m) {
		// Given the accepted manifest without collaboration product capabilities.
		// When a caller requests an unverified interface, then it cannot pass the gate.
		throws(() => m.requireBaseline(accepted, accepted.sha, ["collaboration.request"]), { code: "dependency_not_ready" });
	} },
	{ name: "rejects malformed machine manifest fields", run(m) {
		// Given invalid boundary inputs, not prose or a universal UX status.
		for (const input of [null, {}, { ...accepted, capabilities: [true] }, { ...accepted, knownGaps: ["295"] }]) {
			// When parsing the manifest, then no malformed value is accepted.
			throws(() => m.requireBaseline(input, accepted.sha), { code: "dependency_not_ready" });
		}
		// Matching strings are not sufficient when neither is a commit identifier.
		throws(() => m.requireBaseline({ ...accepted, sha: "invalid" }, "invalid"), { code: "dependency_not_ready" });
	} },
];
export async function load(_src: string, root: string): Promise<Modules> {
	return import(join(root, "test/fixtures/agent-collaboration-fixture-baseline.ts"));
}
