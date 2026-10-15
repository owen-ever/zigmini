import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Small in-house code mutator for bun test (StrykerJS has no seeded per-run sampling and no official Bun runner).
 * A region starts on the line containing `anchor` in a repo file under src/: `lines` lines, or else the brace-delimited body.
 * Each run a seed picks a bounded sample of mutants; every mutant is a copy of src/ with one line changed, and the
 * guard tests run against modules imported from that copy. The same seed gives the same mutants.
 */
export interface MutationRegion {
	readonly file: string;
	readonly anchor: string;
	readonly lines?: number;
}

export interface Mutant {
	readonly id: string;
	readonly file: string;
	readonly line: number;
	readonly operator: string;
	readonly before: string;
	readonly after: string;
}

export interface MutantResult extends Mutant {
	readonly killedBy: string | null;
}

export interface Guard<M> {
	readonly name: string;
	readonly run: (modules: M) => void | Promise<void>;
}

const ROOT = join(import.meta.dir, "../..");
const SWAP: Record<string, string> = {
	'"pending"': '"needs_review"', '"needs_review"': '"pending"', '"submitted"': '"pending"', '"live"': '"unknown"',
	'"unknown"': '"live"', '"recheck"': '"answer"', '"answer"': '"recheck"', '"question"': '"select"',
	'"closed"': '"pending"', '"delivered"': '"pending"', '"live_response"': '"follow_up_command"',
};
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "equality-flip", pattern: /[!=]==/g, replace: (m) => m === "===" ? "!==" : "===" },
	{ name: "logical-flip", pattern: /&&|\|\|/g, replace: (m) => m === "&&" ? "||" : "&&" },
	{ name: "negation-removal", pattern: /!(?=[\w(])/g, replace: () => "" },
	{ name: "boolean-flip", pattern: /\b(?:true|false)\b/g, replace: (m) => m === "true" ? "false" : "true" },
	{ name: "literal-swap", pattern: /"(?:pending|needs_review|submitted|live|unknown|recheck|answer|question|closed|delivered|live_response)"/g, replace: (m) => SWAP[m]! },
	{ name: "return-change", pattern: /return null;/g, replace: () => 'return "context_changed";' },
];
const DELETABLE = /^(?:if \(.*\) (?:return|throw) .*;|this\.[^=]*;|return .*;)$/;

function balanced(text: string): boolean {
	let depth = 0;
	for (const ch of text) {
		if (ch === "(") depth++;
		else if (ch === ")" && --depth < 0) return false;
	}
	return depth === 0;
}

function region(lines: readonly string[], anchor: string, span?: number): [number, number] {
	const start = lines.findIndex((line) => line.includes(anchor));
	if (start < 0) throw new Error(`mutation_anchor_missing:${anchor}`);
	if (span !== undefined) return [start, start + span - 1];
	let depth = 0;
	let opened = false;
	for (let i = start; i < lines.length; i++) {
		for (const ch of lines[i]!) {
			if (ch === "{") { depth++; opened = true; } else if (ch === "}") depth--;
		}
		if (opened && depth === 0) return [start, i];
	}
	throw new Error(`mutation_region_unclosed:${anchor}`);
}

/** Every mutant of the regions, in a stable order. */
export interface MutationOperator {
	readonly name: string;
	readonly pattern: RegExp;
	readonly replace: (match: string) => string;
}

/** Opt-in operators for numeric code; suites that do not pass them keep their candidate sets. */
export const RELATIONAL_FLIP: MutationOperator = {
	name: "relational-flip", pattern: / (?:<=|>=|<|>) /g,
	replace: (m) => ({ " <= ": " < ", " >= ": " > ", " < ": " <= ", " > ": " >= " })[m]!,
};
export const NUMBER_SHIFT: MutationOperator = {
	name: "number-shift", pattern: /(?<![\w.])\d+(?![\w.])/g, replace: (m) => String(Number(m) + 1),
};

/** Every mutant of the regions, in a stable order. */
export function enumerateMutants(regions: readonly MutationRegion[], extra: readonly MutationOperator[] = []): Mutant[] {
	const mutants: Mutant[] = [];
	const seen = new Set<string>();
	for (const { file, anchor, lines: span } of regions) {
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const [start, end] = region(lines, anchor, span);
		for (let line = start; line <= end; line++) {
			const before = lines[line]!;
			const code = before.trim();
			if (!code || code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) continue;
			const add = (operator: string, occurrence: number, after: string) => {
				const id = `${file}#${operator}#${occurrence}#${code}`;
				if (after === before || seen.has(id)) return;
				seen.add(id);
				mutants.push({ id, file, line: line + 1, operator, before, after });
			};
			for (const { name, pattern, replace } of [...OPERATORS, ...extra]) {
				let occurrence = 0;
				for (const match of before.matchAll(pattern)) {
					const at = match.index!;
					add(name, occurrence++, before.slice(0, at) + replace(match[0]) + before.slice(at + match[0].length));
				}
			}
			if (DELETABLE.test(code) && balanced(code)) add("statement-deletion", 0, "");
		}
	}
	return mutants;
}

function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * A seeded, bounded sample; the order of `candidates` and the seed fully determine it. ZGW_MUTATION_SLICE=k/n instead
 * returns the k-th of n slices of the whole seeded shuffle and ignores `count`: with one seed, slices 1..n of a suite
 * cover every candidate exactly once, each in its own process (each mutant's module copy stays in memory).
 */
export function sampleMutants(candidates: readonly Mutant[], seed: number, count: number): Mutant[] {
	const random = mulberry32(seed);
	const pool = [...candidates];
	for (let i = pool.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[pool[i], pool[j]] = [pool[j]!, pool[i]!];
	}
	const slice = /^(\d+)\/(\d+)$/.exec(process.env.ZGW_MUTATION_SLICE ?? "");
	if (slice) return pool.filter((_, index) => index % Number(slice[2]) === Number(slice[1]) - 1);
	return pool.slice(0, count);
}

/** Runs every guard against one materialized mutant; the first failing guard kills it. The copy is always removed. */
export async function runMutant<M>(mutant: Mutant, load: (srcDir: string) => Promise<M>, guards: readonly Guard<M>[]): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		cpSync(join(ROOT, "src"), join(dir, "src"), { recursive: true });
		const target = join(dir, mutant.file);
		const lines = readFileSync(target, "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(target, lines.join("\n"));
		let modules: M;
		try {
			modules = await load(join(dir, "src"));
		} catch (error) {
			return { ...mutant, killedBy: `load: ${error instanceof Error ? error.message : String(error)}` };
		}
		for (const guard of guards) {
			try {
				await guard.run(modules);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
