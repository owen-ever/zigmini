// bun test/fixtures/attachments/runtime/mutation-run.ts. A fresh seed picks real one-line source changes; each runs the
// scenario that should notice it on a real isolated gateway built from the mutated copy. A surviving mutant fails the run.
import { strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { enumerateMutants, sampleMutants } from "../../mutation.ts";

interface Rule { file: string; anchor: string; token: string; change: string; scenario: string; label: string; expect: RegExp }
const ALL_RULES: readonly Rule[] = [
	{ label: "ux-source-trash", file: "src/agent/api.ts", anchor: 'renameSync(target.file, this.path([".file-trash", id, entry]));', token: 'renameSync(target.file, this.path([".file-trash", id, entry]));', change: 'void entry;', scenario: "J01-ux", expect: /source not moved to its Trash/ },
	{ label: "attachment-dir", file: "src/attachments/service.ts", anchor: 'private attachmentDir(id: string): string { return join(this.o.runtimeHome, "attachments", id); }', token: 'join(this.o.runtimeHome, "attachments", id)', change: 'join(this.o.runtimeHome, "agents")', scenario: "J01-revoke", expect: /the cleanup removed a UX source|agent_not_found/ },
	{ label: "idempotency", file: "src/attachments/store.ts", anchor: "if (old.request_digest !== stableDigest)", token: "old.request_digest !== stableDigest", change: "false", scenario: "Q07", expect: /refusal_timeout/ },
	{ label: "grant-binding", file: "src/attachments/store.ts", anchor: "AND conv_id=? AND recipient_id=? AND revoked_at IS NULL ORDER BY message_seq", token: "AND conv_id=? AND recipient_id=?", change: "AND (conv_id=? OR 1=1) AND (recipient_id=? OR 1=1)", scenario: "Q06", expect: /agent B read agent C's attachment/ },
	{ label: "document-cap", file: "src/attachments/service.ts", anchor: "if (ids.length === 0 || ids.length + request.images.length > 4)", token: "request.images.length > 4", change: "request.images.length > 400", scenario: "Q12", expect: /refusal_timeout|images plus documents/ },
	{ label: "send-scope", file: "src/attachments/service.ts", anchor: "if (!first || rows.some(row => row.scope.convId !== request.convId))", token: "rows.some(row => row.scope.convId !== request.convId)", change: "false", scenario: "Q06", expect: /refusal_timeout/ },
	{ label: "custom-header", file: "src/attachments/api.ts", anchor: 'if (kind !== "download" && req.headers.get(CUSTOM) !== "1")', token: 'req.headers.get(CUSTOM) !== "1"', change: "false", scenario: "Q02", expect: /an unregistered request was accepted/ },
	{ label: "reference-unavailable", file: "src/attachments/service.ts", anchor: "if (referenced.includes(id) && !request.attachments.includes(id) && error instanceof AttachmentStoreError)", token: "referenced.includes(id) && !request.attachments.includes(id) && error instanceof AttachmentStoreError", change: "false", scenario: "Q12", expect: /wrong reference refusal code/ },
	{ label: "integrity", file: "src/attachments/service.ts", anchor: "if (original?.bytes !== row.bytes || original.sha256 !== row.sha256)", token: "original?.bytes !== row.bytes || original.sha256 !== row.sha256", change: "false", scenario: "Q11", expect: /a corrupted sealed blob stayed ready/ },
];
const only = process.env.ATTACHMENT_RUNTIME_RULES?.split(",");
const RULES = only ? ALL_RULES.filter(rule => only.includes(rule.label)) : ALL_RULES;
const root = join(import.meta.dir, "../../../..");
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
const count = Number(process.env.ATTACHMENT_RUNTIME_MUTANTS ?? RULES.length);
const evidence = join(root, ".omo/evidence/attachments-293/takeover/t11-channels");
const temp = mkdtempSync(join(tmpdir(), "attachment-runtime-mutants-"));
const candidates = RULES.flatMap(rule => {
	const pattern = new RegExp(rule.token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
	return enumerateMutants([{ file: rule.file, anchor: rule.anchor, lines: 1 }], [{ name: `runtime-${rule.label}`, pattern, replace: () => rule.change }])
		.filter(mutant => mutant.operator === `runtime-${rule.label}`).map(mutant => ({ mutant, rule }));
});
assert.equal(new Set(candidates.map(item => item.rule.label)).size, RULES.length, "a mutation rule no longer matches its source line");
const byId = new Map(candidates.map(item => [item.mutant.id, item]));
const chosen = sampleMutants(candidates.map(item => item.mutant), seed, count).map(mutant => byId.get(mutant.id)!);
const results: unknown[] = [];
let survivors = 0;
try {
	for (const [index, { mutant, rule }] of chosen.entries()) {
		const copy = join(temp, `m${index}`);
		mkdirSync(copy);
		for (const dir of ["src", "host", "assets"]) cpSync(join(root, dir), join(copy, dir), { recursive: true });
		mkdirSync(join(copy, "scripts"));
		for (const file of ["secret-rules.ts", "secret-scan.rules.json", "secret-scan.allow.json"]) cpSync(join(root, "scripts", file), join(copy, "scripts", file));
		cpSync(join(root, "package.json"), join(copy, "package.json"));
		symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
		const target = join(copy, mutant.file), lines = readFileSync(target, "utf8").split("\n");
		assert.equal(lines[mutant.line - 1], mutant.before);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(target, lines.join("\n"));
		const scenarioEvidence = join(temp, `e${index}`);
		const child = Bun.spawn([process.execPath, join(root, "scripts/check-attachments.ts"), "--scenario", rule.scenario, "--provider", "fixture"],
			{ cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ATTACHMENT_GATEWAY_ENTRY: join(copy, "src/main.ts"), ATTACHMENT_EVIDENCE_DIR: scenarioEvidence } });
		const timer = setTimeout(() => child.kill("SIGKILL"), 280_000);
		const [exit, stdout] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
		clearTimeout(timer);
		const line = stdout.split("\n").find(row => row.startsWith("ATTACHMENT_SCENARIO")) ?? "";
		const killed = exit === 1 && rule.expect.test(line);
		if (!killed) survivors += 1;
		results.push({ id: mutant.id, label: rule.label, file: mutant.file, line: mutant.line, scenario: rule.scenario, exit, verdict: killed ? "killed" : exit === 1 ? "WRONG_FAILURE" : "SURVIVED", detail: line.slice(0, 300) });
		console.log("ATTACHMENT_RUNTIME_MUTANT", JSON.stringify(results.at(-1)));
	}
} finally {
	const report = { seed, candidates: candidates.length, sampled: chosen.length, control: "the same scenarios pass unmutated in runtime/coverage.json", mutants: results, survivors, excluded: [{ label: "listener-auth", file: "src/attachments/api.ts", line: 70, reason: "EQUIVALENT: on the app port src/main.ts returns appPortGate's error before the attachment API unless a device is set, and AttachmentApi.authorize returns from its if (ctx.device) branch first. So ctx.trusted === false with ctx.device === null never reaches line 70." }] };
	writeFileSync(join(evidence, `mutation-seed${seed}.json`), JSON.stringify(report, null, 1));
	renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${Date.now()}`));
}
console.log("ATTACHMENT_RUNTIME_MUTATION", JSON.stringify({ seed, sampled: chosen.length, survivors }));
process.exit(survivors === 0 ? 0 : 1);
