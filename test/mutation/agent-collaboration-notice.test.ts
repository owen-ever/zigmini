import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-notice.guards.ts";

const targets = [
	{ file: "src/hub.ts", anchor: "if (event.type !== \"message.collaboration\" || typeof data !== \"object\"", match: /event\.type !== "message\.collaboration"/g,
		values: ["false", "event.type !== \"notice\""], guard: "N2" },
	{ file: "src/hub.ts", anchor: "!(\"direction\" in data) || (data.direction !== \"request\" && data.direction !== \"reply\")) return null;", match: /data\.direction !== "request" && data\.direction !== "reply"/g,
		values: ["false", "data.direction !== \"request\""], guard: "N" },
	{ file: "src/hub.ts", anchor: "const outgoing = \"outgoing\" in data && data.outgoing === true;", match: /"outgoing" in data && data\.outgoing === true/g,
		values: ["true", "false"], guard: "N1" },
	{ file: "src/hub.ts", anchor: "const label = data.direction === \"request\" ? (outgoing", match: /data\.direction === "request" \?/g,
		values: ["true ?", "false ?"], guard: "N1" },
	{ file: "src/hub.ts", anchor: "message: text ? `${say(label)}: ${text}` : `${say(label)}.` };", match: /message: text \?/g,
		values: ["message: true ?", "message: !text ?"], guard: "N1" },
	{ file: "src/hub.ts", anchor: "\t\t\t\t\tthis.noticeCollaboration(event);", match: /this\.noticeCollaboration\(event\);/g,
		values: ["void event;", "this.publishStored(event);"], guard: "N3" },
	{ file: "src/hub.ts", anchor: "if (notice) this.emit(event.conv, \"notice\", notice);", match: /this\.emit\(event\.conv,/g,
		values: ["this.emit(\"main\",", "this.emit(\"cB\","], guard: "N3" },
	{ file: "web/collaboration.js", anchor: "return event?.type === \"notice\" && data.kind === \"collaboration\"", match: /data\.kind === "collaboration"/g,
		values: ["true", "data.kind !== \"collaboration\""], guard: "N4" },
	{ file: "web/collaboration.js", anchor: "return event?.type === \"notice\" && data.kind === \"collaboration\"", match: /\(data\.direction === "request" \|\| data\.direction === "reply"\)/g,
		values: ["true", "(data.direction === \"request\")"], guard: "N4" },
	{ file: "web/app.js", anchor: "if (isCollaborationFallback(e)) break;", match: /if \(isCollaborationFallback\(e\)\) break;/g,
		values: ["if (false) break;", "void isCollaborationFallback;"], guard: "N5" },
] as const;

test("C-4 fallback notice mutations are killed by the notice guards", async () => {
	// Given: a fresh seed (or ZGW_MUTATION_SEED to repeat a run) and one of two concrete mutations at each guarded line.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `notice-${index}-${variant}`, pattern: target.match, replace: () => value })))
			.filter(m => m.operator.startsWith("notice-"));
		expect(candidates.length).toBe(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const results: unknown[] = [], root = mkdtempSync(join(tmpdir(), "notice-mutants-"));
	const checkout = new URL("../..", import.meta.url).pathname;
	try {
		// When: each isolated source copy receives a real mutation; the same guard first passes on the unmutated copy.
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator);
			mkdirSync(copy);
			for (const part of ["src", "web", "scripts"]) cpSync(join(checkout, part), join(copy, part), { recursive: true });
			cpSync(join(checkout, "package.json"), join(copy, "package.json"));
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-notice.test.ts", "-t", guard], {
					env: { ...process.env, NOTICE_MUTATION_ROOT: copy, TMPDIR: copy },
					stdout: "pipe", stderr: "pipe", timeout: 60000,
				});
				const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
				return { exit, output: stdout + stderr, signal: child.signalCode };
			};
			const control = await run();
			expect(control.exit, control.output).toBe(0);
			expect(control.output).toMatch(/[1-9]\d* pass/);
			const file = join(copy, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after; writeFileSync(file, lines.join("\n"));
			const observed = await run();
			const killed = observed.exit === 1 && /AssertionError/.test(observed.output) && observed.signal === null;
			results.push({ id: mutant.id, file: mutant.file, line: mutant.line, operator: mutant.operator, after: mutant.after.trim(), guard, killed,
				output: killed ? undefined : observed.output.replaceAll(root, "<mutation-root>").replaceAll(checkout, "<checkout>/") });
			expect(killed, observed.output).toBe(true);
		}
		// Then: only assertion failures count; type, timeout and import failures do not. New cases: the 5 guards, 2 contract tests and this one.
		expect(selected.length / (GUARDS.length + 3)).toBeGreaterThanOrEqual(0.2);
		console.log("NOTICE_MUTATION_JSON", JSON.stringify({ seed, created: results.length, killed: results.length, survivors: 0, watchers: selected.length, newCases: GUARDS.length + 3, results }));
	} finally {
		console.log("NOTICE_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 600000);
