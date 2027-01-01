import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutantResult, runControl, runGuardsInChild, sampleMutants } from "../fixtures/mutation.ts";

// Bug 769. Local only (bun run test:mutation accounts-sign-in-language, before a dev merge); not part of test:all or CI.
// ZGW_MUTATION_SEED replays a run. The statements of web/accounts.js that keep a text of the page current on a node that
// lives across redraws, and that make a result line at each draw, give the operators of accounts-web.test.ts nothing to
// change. Each target is one such statement with two ways of breaking it. Every run the seed picks one of the two for each
// target, and the language guards of test/unit/accounts-web.guards.ts (their names start alike) must kill it. A mutant is
// materialized like that suite's: the mutated file, the i18n runtime and the dictionary in a temp tree the guards' load() picks up.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/accounts-web.guards.ts"), only: "panel-a-language-change-" };
const ROOT = join(import.meta.dir, "../..");
const TREE = ["web/accounts.js", "web/i18n.js", "web/i18n/accounts.js"];

const REFUSAL = "failureLine(reply.status, reply.body)";
const SAVED = 't("accounts.key.saved", { hint: reply.body.keyHint })';
const REMOVED = 'name === null ? t("accounts.key.removed") : t("accounts.removed", { name })';
const TESTED = 't("accounts.test.result", { name, outcome: [check.outcome, check.reason].filter(Boolean).join(" \\u00b7 ") })';
const KEY_NAME = 'keyForm.input.setAttribute("aria-label", t("accounts.key.label", { name: row.name }));';
const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
/** A result line is made at each draw. The two ways back: the sentence made once, when it is stored, and the sentence itself as before the fix. */
const drawn = (line: string) => literal(`() => ${line}`);
const once = (line: string) => [`((made) => () => made)(${line})`, line] as const;

/** A target's region is its anchor line and the next: five result lines read the same, so such a line is anchored at the line before it. */
const targets: readonly { readonly anchor: string; readonly pattern: RegExp; readonly values: readonly [string, string] }[] = [
	// The redraw writes the texts of the nodes that live on: not at all, or only inside the question (Cancel stands beside it).
	{ anchor: "applyI18n(deps.body);", pattern: literal("applyI18n(deps.body);"), values: ["", "applyI18n(login.box);"] },
	// say and infoTip give a node the key of its text: an empty key, or the text written once as before the fix.
	{ anchor: 'node.setAttribute("data-i18n", key);', pattern: literal('node.setAttribute("data-i18n", key);'), values: ["", 'node.setAttribute("data-i18n", "");'] },
	{ anchor: 'node.setAttribute("data-i18n-tip", key);', pattern: literal('node.setAttribute("data-i18n-tip", key);'),
		values: ['node.setAttribute("data-i18n-tip", "");', 'node.setAttribute("data-tip", t(key));'] },
	{ anchor: 'node.setAttribute("data-i18n-attr", "aria-label:accounts.details");', pattern: literal('node.setAttribute("data-i18n-attr", "aria-label:accounts.details");'),
		values: ['node.setAttribute("data-i18n-attr", "");', 'node.setAttribute("aria-label", t("accounts.details"));'] },
	// The name of the key field: never written, or written once.
	{ anchor: 'keyForm.input.setAttribute("aria-label",', pattern: literal(KEY_NAME), values: ["", `if (!keyForm.input.getAttribute("aria-label")) ${KEY_NAME}`] },
	// The answer of a failed read: its sentence kept in its place, or the answer kept without its reason.
	{ anchor: "s.failure = reply;", pattern: literal("s.failure = reply;"),
		values: [`s.failure = { status: reply.status, body: { message: ${REFUSAL} } };`, "s.failure = { status: reply.status, body: null };"] },
	// Work 47ca2c5d: the end of a sign-in is kept as the gateway's view and its line is made at each draw (endView): the line
	// without its sentence, or the sentence made at the first draw and kept with the end.
	{ anchor: 'const line = part(make("p", "update-line", view.line), "login-end-line");', pattern: literal('make("p", "update-line", view.line)'),
		values: ['make("p", "update-line")', 'make("p", "update-line", (ended.line ??= view.line))'] },
	// Every place that stores a result line, in the order of the file.
	{ anchor: "async function loginReply(provider, reply) {", pattern: drawn(REFUSAL), values: once(REFUSAL) },
	{ anchor: "async function changed(provider, reply) {", pattern: drawn(REFUSAL), values: once(REFUSAL) },
	{ anchor: 'const reply = await post("/key", { provider, key });', pattern: drawn(REFUSAL), values: once(REFUSAL) },
	{ anchor: 'note(provider, () => t("accounts.key.saved",', pattern: drawn(SAVED), values: once(SAVED) },
	{ anchor: 'await post("/remove", { provider, name });', pattern: drawn(REFUSAL), values: once(REFUSAL) },
	{ anchor: "note(provider, () => name === null ?", pattern: drawn(REMOVED), values: once(REMOVED) },
	{ anchor: 'const reply = await post("/test", { provider, name });', pattern: drawn(REFUSAL), values: once(REFUSAL) },
	{ anchor: 'note(provider, () => t("accounts.test.result",', pattern: drawn(TESTED), values: once(TESTED) },
];

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-accounts-language-"));
	try {
		mkdirSync(join(dir, "i18n"), { recursive: true });
		for (const file of TREE) {
			const target = join(dir, file.slice("web/".length));
			if (file !== mutant.file) {
				copyFileSync(join(ROOT, file), target);
				continue;
			}
			const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
			if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
			lines[mutant.line - 1] = mutant.after;
			writeFileSync(target, lines.join("\n"));
		}
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("the language guards kill a seeded mutant of every statement that keeps a text of the page current (web/accounts.js, bug 769)", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const sample = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: "web/accounts.js", anchor: target.anchor, lines: 2 }],
			target.values.map((value, variant) => ({ name: `language-${index}-${variant}`, pattern: target.pattern, replace: () => value })))
			.filter((mutant) => mutant.operator.startsWith("language-"));
		// Exactly the two ways of this statement: an anchor that moved, or a pattern that also fits the next line, fails here.
		expect(candidates.map((mutant) => mutant.operator)).toEqual([`language-${index}-0`, `language-${index}-1`]);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new Error(`mutation_sample_empty:${target.anchor}`);
		return mutant;
	});
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${targets.length * 2} excluded=0`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runWebMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runWebMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-accounts-sign-in-language-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 769 web/accounts.js: the texts of the page on the nodes that live across redraws, and the result lines, after a language change",
		seed, candidates: targets.length * 2, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(ROOT, ".")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
