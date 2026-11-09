#!/usr/bin/env bun
// bun scripts/check-attachments.ts --scenario Q01,Q02 --provider fixture
// Runs named attachment scenarios against a real isolated gateway. Exit 0: all passed; 1: any failed; 3: none failed but a row has unproven sub-cases.
import { appendFileSync, mkdirSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ledger, safe } from "../test/fixtures/attachments/runtime/world.ts";
import { configure, releaseCorpus, SCENARIOS, type Outcome } from "../test/fixtures/attachments/runtime/scenarios.ts";

function option(name: string): string | undefined {
	const index = process.argv.indexOf(`--${name}`);
	return index >= 0 ? process.argv[index + 1] : undefined;
}
const requested = (option("scenario") ?? "").split(",").filter(Boolean);
if (option("provider") !== "fixture" || requested.length === 0) {
	console.error("usage: check-attachments --scenario Q01,Q02 --provider fixture");
	process.exit(2);
}
if (requested.includes("Q08") && !requested.includes("Q08-swap")) requested.splice(requested.indexOf("Q08") + 1, 0, "Q08-swap", "Q08-ancestor");
if (requested.includes("Q10") && !requested.includes("Q10-barrier")) requested.splice(requested.indexOf("Q10") + 1, 0, "Q10-barrier");
const unknown = requested.filter(id => !SCENARIOS[id]);
if (unknown.length) { console.error(`unknown_scenario:${unknown.join(",")}`); process.exit(2); }
const entry = process.env.ATTACHMENT_GATEWAY_ENTRY;
if (entry) configure({ gatewayEntry: () => entry });
const evidence = process.env.ATTACHMENT_EVIDENCE_DIR ?? join(import.meta.dir, "..", ".omo/evidence/attachments-293/runtime");
mkdirSync(evidence, { recursive: true });
const tracePath = join(evidence, "trace.jsonl");
const trace = (row: Record<string, unknown>) => appendFileSync(tracePath, `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`);
const coverage: Record<string, Outcome> = {};
const freeGiB = () => { const disk = statfsSync(import.meta.dir); return (disk.bavail * disk.bsize) / 2 ** 30; };
for (const id of requested) {
	if (freeGiB() < 15) {
		console.error(`DISK_STOP free ${freeGiB().toFixed(1)} GiB before ${id}`);
		releaseCorpus();
		process.exit(4);
	}
	trace({ scenario: id, event: "start" });
	try {
		coverage[id] = await SCENARIOS[id]!(row => trace({ scenario: id, ...row }));
	} catch (error) {
		coverage[id] = { status: "failed", reason: safe(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)) };
	}
	trace({ scenario: id, event: "end", status: coverage[id]!.status });
	console.log("ATTACHMENT_SCENARIO", id, coverage[id]!.status, coverage[id]!.status === "passed" ? "" : coverage[id]!.reason);
	writeFileSync(join(evidence, "coverage.json"), JSON.stringify(coverage, null, 1));
	writeFileSync(join(evidence, "resources.json"), JSON.stringify(ledger, null, 1));
}
releaseCorpus();
writeFileSync(join(evidence, "resources.json"), JSON.stringify(ledger, null, 1));
const statuses = Object.values(coverage).map(row => row.status);
process.exit(statuses.includes("failed") ? 1 : statuses.includes("unexercised") ? 3 : 0);
