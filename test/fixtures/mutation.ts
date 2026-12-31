import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { basename, dirname, join, normalize, resolve } from "node:path";
import { tildeHome } from "../../src/security/terms.ts";
import { emittedCode } from "./mutation-emitted.ts";
import { watchMemory } from "./mutation-memory.ts";
import { bunPath, ERROR_PREFIX, killGroup, killTree, reapTree, removeTemp, runLeafChild, VERDICT_PREFIX } from "./mutation-safe.ts";

/**
 * Small in-house code mutator for bun test (StrykerJS has no seeded per-run sampling and no official Bun runner).
 * A region starts on the line containing `anchor` in a repo file under src/: `lines` lines, or else the brace-delimited body.
 * Each run a seed picks a bounded sample of mutants; every mutant is a copy of src/ with one line changed, and the
 * guard tests run against modules imported from that copy. The same seed gives the same mutants.
 *
 * Bug 121: the guards of each mutant run in a child bun process (test/fixtures/mutation-child.ts) in its own process
 * group with a SIGKILL limit, so a mutant that spins synchronously cannot stall the run. A mutant with no verdict
 * within the limit counts as killed with verdict "timeout". The unmutated control must pass within a tenth of the limit
 * (runControl), so a slow machine or slow guards cannot turn ordinary runs into timeout kills. Improvement 514 E: the
 * limit is calibrated to the measured control (up to four times the base), so load from other work stretches the limit
 * with the control instead of failing the run.
 *
 * Bug 990: a mutant that uses more memory than its limit (mutantLimitBytes) is stopped at once with verdict "memory" and is not
 * killed, so its suite fails until a guard bounds what the mutant repeats or collects. A child that something else ends with
 * SIGKILL, as macOS does when the memory runs out, has no verdict and fails the run (mutation_undecided).
 *
 * Bug 133: every child runs under a supervisor (supervised) that ends the child's tree and removes its temp dirs when
 * the child exits or when the parent dies (the supervisor's stdin pipe from the parent closes), and the guards' TMPDIR
 * points into a temp dir that is always removed, so a killed parent leaves no spinning process and no temp dir.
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
	readonly verdict?: "killed" | "timeout" | "survived" | "memory";
	readonly ms?: number;
	/** The most memory the child and everything below it used at one time; absent where it cannot be read (Linux). */
	readonly peakBytes?: number;
}

type ChildVerdict = Pick<MutantResult, "killedBy" | "verdict" | "ms" | "peakBytes">;

/**
 * Where a mutant's guards live. `module` (absolute path or file URL) exports `load(srcDir, rootDir)` and the guard
 * arrays named in `guards` (default ["GUARDS"]); `only` keeps the guards whose name starts with it. `copy` lists the repo
 * paths copied into the mutant tree (default ["src"]); `root` is the tree they are copied from (default the repo).
 */
export interface GuardSpec {
	readonly module: string;
	readonly guards?: readonly string[];
	readonly only?: string;
	readonly copy?: readonly string[];
	readonly timeoutMs?: number;
	readonly root?: string;
	/** A Darwin guard that needs no subprocesses can use an OS-enforced single child. */
	readonly childProcess?: "leaf";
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

/** The first and last line (from 0) of a region; also read by scripts/mutation-select.ts. */
export function region(lines: readonly string[], anchor: string, span?: number): [number, number] {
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

/**
 * Every mutant of the regions, in a stable order.
 * Bug 607: a mutant id names the line by its content, so EQUIVALENT lists survive line moves. Lines of one file with the
 * same content are told apart by their copy number in enumeration order: the first keeps the plain id (existing
 * EQUIVALENT ids stay valid), the next ones end in "#copy<n>". The same line reached again through an overlapping region
 * keeps its copy number, so it is listed once.
 * Bug 773: a mutant whose file runs as the same JavaScript (a changed type or comment) is left out. The ids of the others stay as they were.
 */
export function enumerateMutants(regions: readonly MutationRegion[], extra: readonly MutationOperator[] = []): Mutant[] {
	const mutants: Mutant[] = [];
	const seen = new Set<string>();
	const copies = new Map<string, number[]>();
	for (const { file, anchor, lines: span } of regions) {
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const [start, end] = region(lines, anchor, span);
		for (let line = start; line <= end; line++) {
			const before = lines[line]!;
			const code = before.trim();
			if (!code || code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) continue;
			const sameContent = copies.get(`${file}#${code}`) ?? [];
			if (!sameContent.includes(line)) sameContent.push(line);
			copies.set(`${file}#${code}`, sameContent);
			const copy = sameContent.indexOf(line);
			const suffix = copy === 0 ? "" : `#copy${copy + 1}`;
			const add = (operator: string, occurrence: number, after: string) => {
				const id = `${file}#${operator}#${occurrence}#${code}${suffix}`;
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
	const same = new Map<string, (line: number, after: string) => boolean>();
	for (const file of new Set(mutants.map((mutant) => mutant.file))) {
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const unchanged = emittedCode(ROOT, file, lines.join("\n"));
		same.set(file, (line, after) => unchanged([...lines.slice(0, line - 1), after, ...lines.slice(line)].join("\n")));
	}
	const running = mutants.filter(({ file, line, after }) => !same.get(file)!(line, after));
	if (process.env[ANCHORS_ONLY] !== undefined) requireOperators(extra.filter((operator) => operator !== RELATIONAL_FLIP && operator !== NUMBER_SHIFT), running);
	return running;
}

/**
 * Bug 752: scripts/mutation-select.ts sets this for a mutation file whose anchors it cannot read. The file then finds its targets
 * with its own code and stops in answerAnchors, before a mutant or a control runs.
 */
export const ANCHORS_ONLY = "ZGW_MUTATION_ANCHORS_ONLY";
export const ANCHORS_FOUND = "MUTATION_ANCHORS_FOUND candidates=";

/** Bug 752: in the anchors-only mode, names the number of candidates a file found and ends the process. Else it does nothing. */
export function answerAnchors(candidates: number): void {
	if (process.env[ANCHORS_ONLY] === undefined) return;
	writeSync(1, `\n${ANCHORS_FOUND}${candidates}\n`);
	process.exit(0);
}

export interface ReplacedText {
	readonly file: string;
	readonly before: string;
	/** The text may be in the file more than once. */
	readonly repeats?: boolean;
}

/**
 * Bug 752: the search of a suite that replaces texts itself and takes no sample: every text must be in its file, and there only
 * once unless it `repeats`. Call it before the first build or control, because the anchors-only mode stops here.
 */
export function requireTargets(targets: readonly ReplacedText[]): void {
	for (const { file, before, repeats } of targets) {
		const found = readFileSync(resolve(ROOT, file), "utf8").split(before).length - 1;
		if (found === 0) throw new Error(`mutation_anchor_missing:${file}:${JSON.stringify(before)}`);
		if (found > 1 && !repeats) throw new Error(`mutation_anchor_not_unique:${file}:${JSON.stringify(before)}`);
	}
	answerAnchors(targets.length);
}

/**
 * Bug 752: an operator written for one suite names the code it changes. When it changes nothing, that code is gone and the suite
 * would go on without the mutant.
 */
export function requireOperators(operators: readonly { readonly name: string }[], mutants: readonly { readonly operator: string }[]): void {
	const idle = operators.filter(({ name }) => !mutants.some(({ operator }) => operator === name)).map(({ name }) => name);
	if (idle.length > 0) throw new Error(`mutation_operator_without_target:${idle.join(",")}`);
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
 * Work 63902443: ZGW_MUTATION_ID=<regex> keeps only the candidates whose id matches it; sampleMutants then returns every
 * match (in seeded order) instead of `count` of them. A run can so replay one mutant by its id, or run one group in every
 * suite: the bug 607 sweep ran all new "#copy<n>" mutants with ZGW_MUTATION_ID='#copy\d+$'. A candidate without a
 * string id never matches. Unset, the result is null and every candidate stays.
 */
function matchingId<T>(candidates: readonly T[]): T[] | null {
	const pattern = process.env.ZGW_MUTATION_ID;
	if (!pattern) return null;
	const matcher = new RegExp(pattern);
	const kept = candidates.filter((candidate) => {
		const id = (candidate as { readonly id?: unknown }).id;
		return typeof id === "string" && matcher.test(id);
	});
	console.log(`MUTATION_ID_FILTER pattern=${pattern} kept=${kept.length} of=${candidates.length}`);
	return kept;
}

/**
 * A seeded, bounded sample; the order of `candidates` and the seed fully determine it. ZGW_MUTATION_SLICE=k/n instead
 * returns the k-th of n slices of the whole seeded shuffle and ignores `count`: with one seed, slices 1..n of a suite
 * cover every candidate exactly once, each in its own process (each mutant's module copy stays in memory).
 * ZGW_MUTATION_ID (matchingId) first narrows the candidates and lifts `count`. In the anchors-only mode the file ends here.
 */
export function sampleMutants<T = Mutant>(candidates: readonly T[], seed: number, count: number): T[] {
	answerAnchors(candidates.length);
	const random = mulberry32(seed);
	const matched = matchingId(candidates);
	const pool = [...(matched ?? candidates)];
	for (let i = pool.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[pool[i], pool[j]] = [pool[j]!, pool[i]!];
	}
	const slice = /^(\d+)\/(\d+)$/.exec(process.env.ZGW_MUTATION_SLICE ?? "");
	if (slice) return pool.filter((_, index) => index % Number(slice[2]) === Number(slice[1]) - 1);
	return matched === null ? pool.slice(0, count) : pool;
}

export const MUTANT_TIMEOUT_MS = 10_000;
const CHILD = join(import.meta.dir, "mutation-child.ts");

/**
 * Improvement 514 E (bug 461): the limits runControl calibrated, by limitKey of the spec, and the factor the last calibration
 * stretched its base by, which overBudget applies to a suite budget.
 */
const calibrated = new Map<string, number>();
let budgetScale = 1;

/**
 * What decides how fast a spec's guards run. A suite may pass a copy of its spec (`{ ...SPEC }`) to runGuardsInChild, so
 * the calibration follows the content, not the object; another guard set or base limit is calibrated on its own.
 */
function limitKey(spec: GuardSpec): string {
	return JSON.stringify([spec.module, spec.guards ?? null, spec.only ?? null, spec.timeoutMs ?? null, spec.childProcess ?? null]);
}

/** The per-mutant limit: ZGW_MUTATION_MUTANT_MS, else the limit runControl calibrated, else the suite's timeoutMs, else MUTANT_TIMEOUT_MS. */
export function mutantLimitMs(spec: GuardSpec): number {
	const env = Number(process.env.ZGW_MUTATION_MUTANT_MS);
	if (env > 0) return env;
	return calibrated.get(limitKey(spec)) ?? spec.timeoutMs ?? MUTANT_TIMEOUT_MS;
}

/**
 * Improvement 514 E: how far a calibrated limit may grow over its base. 4 x leaves room over the worst slowdown recorded
 * beside other heavy commands (2.07 x, CHANGELOG bug 461) and keeps a mutant that never ends bounded.
 */
const CALIBRATION_CAP = 4;

/** The limit for a measured control: ten times the control, at least the base and at most CALIBRATION_CAP times it. */
export function calibratedLimitMs(controlMs: number, baseMs: number): number {
	return Math.max(baseMs, Math.min(10 * controlMs, CALIBRATION_CAP * baseMs));
}

/** Bug 990: the memory limits runControl calibrated, by limitKey of the spec. */
const calibratedBytes = new Map<string, number>();
const CONTROL_MEMORY_FACTOR = 4;
const MEMORY_FLOOR_BYTES = 2 * 1024 ** 3;

/** The memory limit for a measured control: four times what it used, at least 2 GiB and at most half of the computer. */
export function calibratedLimitBytes(controlBytes: number | undefined, computerBytes = totalmem()): number {
	return Math.min(Math.max(CONTROL_MEMORY_FACTOR * (controlBytes ?? 0), MEMORY_FLOOR_BYTES), computerBytes / 2);
}

/** The memory limit of one mutant: ZGW_MUTATION_MUTANT_MB (MiB), else the limit runControl calibrated, else that of a small control. */
export function mutantLimitBytes(spec: GuardSpec): number {
	const env = Number(process.env.ZGW_MUTATION_MUTANT_MB);
	if (env > 0) return env * 1024 ** 2;
	return calibratedBytes.get(limitKey(spec)) ?? calibratedLimitBytes(undefined);
}

/**
 * Improvement 514 E: whether a suite's mutant loop is past `budgetMs`, stretched by the factor of the last calibration, so
 * the load that stretched the control and the mutant limit does not end the suite early. ZGW_MUTATION_MUTANT_MS keeps 1.
 */
export function overBudget(started: number, budgetMs: number): boolean {
	return performance.now() - started > budgetMs * budgetScale;
}

// Bug 136: killTree and killGroup live in mutation-safe.ts, outside every mutation region.
export { killGroup, killTree };

const SUPERVISOR = join(import.meta.dir, "mutation-supervisor.pl");

/**
 * Bug 133: the argv that runs `command` under the supervisor. Spawn it with stdin "pipe" and keep the pipe open: when this
 * process dies the pipe closes, and the supervisor kills the command's tree and removes `cleanup`.
 */
export function supervised(command: readonly string[], cleanup: readonly string[] = []): string[] {
	return ["/usr/bin/perl", SUPERVISOR, ...cleanup, "--", ...command];
}

/**
 * Bug 133: a temp dir for a child's TMPDIR, so the temp dirs its guards make go away with it. Not under a test:mutation
 * file run, whose TMPDIR (ZGW_MUTATION_TMP) is already such a dir: one level keeps socket paths short.
 */
export function childTemp(): string | null {
	if (process.env.ZGW_MUTATION_TMP === tmpdir()) return null;
	return mkdtempSync(join(tmpdir(), "zgw-mutant-tmp-"));
}

interface Limits {
	readonly ms: number;
	readonly bytes: number;
}

/** `name` says in the output which mutant went over its memory limit. */
async function verdictInChild(spec: GuardSpec, dir: string, name: string, owned: readonly string[] = []): Promise<ChildVerdict> {
	const input = JSON.stringify({ module: spec.module, guards: spec.guards ?? ["GUARDS"], only: spec.only ?? null, src: join(dir, "src"), root: dir });
	const limits = { ms: mutantLimitMs(spec), bytes: mutantLimitBytes(spec) };
	const result = await (spec.childProcess === "leaf" ? verdictInLeaf(input, limits, owned) : legacyVerdictInChild(input, limits, owned));
	if (result.verdict === "memory") {
		const [used, limit] = [result.peakBytes!, limits.bytes].map((bytes) => Math.round(bytes / 1024 ** 2));
		console.log(`MUTATION_MEMORY ${name} stopped at ${used} MiB, limit ${limit} MiB, after ${result.ms} ms: a guard has to bound what this mutant repeats or collects`);
	}
	return result;
}

async function legacyVerdictInChild(input: string, limits: Limits, owned: readonly string[]): Promise<ChildVerdict> {
	const temp = childTemp();
	try {
		return await verdictWithTemp(input, temp, limits, temp === null ? owned : [...owned, temp]);
	} finally {
		if (temp !== null) removeTemp(temp);
	}
}

async function verdictInLeaf(input: string, limits: Limits, owned: readonly string[]): Promise<ChildVerdict> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-mutant-tmp-"));
	const started = performance.now();
	try {
		const { peakBytes, ...result } = await runLeafChild([bunPath(), CHILD, input], { cwd: ROOT, temp, cleanup: [...owned, temp], limitMs: limits.ms, limitBytes: limits.bytes });
		const ms = Math.round(performance.now() - started);
		if (result.kind === "timeout") return { killedBy: `timeout: no verdict in ${limits.ms} ms (SIGKILL)`, verdict: "timeout", ms, peakBytes };
		if (result.kind === "memory") return { killedBy: null, verdict: "memory", ms, peakBytes };
		return result.killedBy === null ? { killedBy: null, verdict: "survived", ms, peakBytes } :
			{ killedBy: tildeHome(result.killedBy), verdict: "killed", ms, peakBytes };
	} finally {
		removeTemp(temp);
	}
}

async function verdictWithTemp(input: string, temp: string | null, limits: Limits, cleanup: readonly string[]): Promise<ChildVerdict> {
	const started = performance.now();
	const child = Bun.spawn(supervised([bunPath(), CHILD, input], cleanup),
		{ cwd: ROOT, env: temp === null ? process.env : { ...process.env, TMPDIR: temp }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	const stdout = new Response(child.stdout).text();
	const stderr = new Response(child.stderr).text();
	let stopped = null as "timeout" | "memory" | null;
	let killing: Promise<void> = Promise.resolve();
	const stop = (over: "timeout" | "memory") => {
		if (stopped !== null) return;
		stopped = over;
		killing = killTree(child.pid);
	};
	const timer = setTimeout(() => stop("timeout"), limits.ms);
	const memory = watchMemory(child.pid, limits.bytes, () => stop("memory"));
	const code = await child.exited;
	clearTimeout(timer);
	const peakBytes = memory.end(child.resourceUsage()!.maxRSS);
	await killing;
	const ms = Math.round(performance.now() - started);
	killGroup(child.pid);
	const lines = (await stdout).split("\n");
	const error = lines.find((line) => line.startsWith(ERROR_PREFIX));
	if (error) throw new Error(error.slice(ERROR_PREFIX.length));
	const verdict = lines.find((line) => line.startsWith(VERDICT_PREFIX));
	if (verdict) {
		const { killedBy } = JSON.parse(verdict.slice(VERDICT_PREFIX.length)) as { killedBy: string | null };
		return { killedBy: killedBy === null ? null : tildeHome(killedBy), verdict: killedBy === null ? "survived" : "killed", ms, peakBytes };
	}
	if (stopped === "timeout") return { killedBy: `timeout: no verdict in ${limits.ms} ms (SIGKILL)`, verdict: "timeout", ms, peakBytes };
	if (stopped === "memory") return { killedBy: null, verdict: "memory", ms, peakBytes };
	if (child.signalCode === "SIGKILL") throw new Error("mutation_undecided: something else ended the child with SIGKILL before its verdict");
	const last = (await stderr).trim().split("\n").at(-1) ?? "";
	return { killedBy: tildeHome(`crash: exit ${code} ${last}`.trim()), verdict: "killed", ms, peakBytes };
}

/**
 * Runs the spec's guards against an already prepared mutant tree in a child process with the per-mutant limit; the
 * spec's load gets `<dir>/src` and `dir`. For suites that build their own tree (web files, scripts, OMO files).
 */
export async function runGuardsInChild(spec: GuardSpec, dir: string): Promise<ChildVerdict> {
	return await verdictInChild(spec, dir, basename(spec.module));
}

/**
 * Copies the spec's paths into a temp tree, changes the mutant's line, and runs the guards against that tree in a child
 * process with the per-mutant limit; the first failing guard kills the mutant. The tree is always removed.
 */
const RELATIVE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;
const SOURCE_FILE = /\.(?:ts|js|mjs)$/;
/** A file a module reads next to itself: `join(import.meta.dir, "x")` or `new URL("./x", import.meta.url)` with one literal path. */
const MODULE_ASSET = /\bjoin\(\s*import\.meta\.dir\s*,\s*["']([^"']+)["']\s*\)|\bnew URL\(\s*["'](\.{1,2}\/[^"']+)["']\s*,\s*import\.meta\.url\s*\)/g;

function sourceFiles(root: string, path: string): string[] {
	const full = join(root, path);
	if (!existsSync(full)) return [];
	if (!statSync(full).isDirectory()) return SOURCE_FILE.test(path) ? [path] : [];
	return readdirSync(full).filter((name) => name !== "node_modules").flatMap((name) => sourceFiles(root, join(path, name)));
}

/**
 * Bug 308: the repository files a mutant copy needs besides `copy`: every file reached by a relative static import
 * from the copied sources, followed transitively. A hand-written copy list missed new imports (web/i18n.js,
 * src/security/repo-scan.ts) and the unmutated control then failed in the copy instead of testing the guards.
 * Todo 30: also the files a module reads next to itself (MODULE_ASSET), such as the sandbox profile agent-execution.ts
 * reads when it loads; without it every copy that imports that module failed its control with ENOENT.
 */
export function importClosure(root: string, copy: readonly string[]): string[] {
	const covered = (path: string) => copy.some((entry) => path === entry || path.startsWith(`${entry}/`));
	const added: string[] = [];
	const queue = copy.flatMap((entry) => sourceFiles(root, entry));
	const seen = new Set(queue);
	while (queue.length > 0) {
		const file = queue.shift() as string;
		const text = readFileSync(join(root, file), "utf8");
		for (const match of [...text.matchAll(RELATIVE_IMPORT), ...text.matchAll(MODULE_ASSET)]) {
			const target = normalize(join(dirname(file), (match[1] ?? match[2]) as string));
			// Only a file: a module that names its own folder or a parent (join(import.meta.dir, "..")) would copy the whole tree.
			if (target.startsWith("..") || seen.has(target) || !existsSync(join(root, target)) || !statSync(join(root, target)).isFile()) continue;
			seen.add(target);
			if (covered(target)) continue;
			added.push(target);
			if (SOURCE_FILE.test(target)) queue.push(target);
		}
	}
	return added.sort();
}

export async function runMutant(mutant: Mutant, spec: GuardSpec): Promise<MutantResult> {
	const root = spec.root ?? ROOT;
	const copy = spec.copy ?? ["src"];
	// Every copy also gets the files its sources import (only files that exist under the root are added).
	const dependencies = importClosure(root, copy);
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		for (const path of [...copy, ...dependencies]) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			cpSync(join(root, path), join(dir, path), { recursive: true });
		}
		const target = join(dir, mutant.file);
		const lines = readFileSync(target, "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(target, lines.join("\n"));
		return { ...mutant, ...await verdictInChild(spec, dir, `${mutant.file}:${mutant.line} ${mutant.operator}`, [dir]) };
	} finally {
		await removeMutantTree(spec, dir);
	}
}

async function removeMutantTree(spec: GuardSpec, dir: string): Promise<void> {
	if (spec.childProcess !== "leaf") await reapTree(dir);
	removeTemp(dir);
}

/** True when the unmutated control took more than a tenth of the per-mutant limit. */
export function controlTooSlow(ms: number, limitMs: number): boolean {
	return ms > limitMs / 10;
}

/**
 * Runs the unmutated tree (the given mutant with its line unchanged) under the base limit and calibrates the spec's mutant
 * limit to it (improvement 514 E, bug 461): other work on the Mac stretches the wall time of the control and of every mutant
 * alike, so the limit stays ten times the measured control (calibratedLimitMs). A timeout verdict is only trustworthy when
 * ordinary runs finish far inside the limit, so a control over a tenth of the largest limit (CALIBRATION_CAP x base) still
 * fails the run. ZGW_MUTATION_MUTANT_MS is a fixed limit: the control must pass within a tenth of it and nothing adapts.
 * Bug 990: the memory limit follows the control in the same way (calibratedLimitBytes); the control itself may use half of the computer.
 */
export async function runControl(mutant: Mutant, spec: GuardSpec,
	run: (mutant: Mutant) => Promise<MutantResult> = (control) => runMutant(control, spec)): Promise<MutantResult> {
	const key = limitKey(spec);
	calibrated.delete(key);
	const fixed = Number(process.env.ZGW_MUTATION_MUTANT_MS) > 0;
	const baseMs = mutantLimitMs(spec);
	calibratedBytes.set(key, calibratedLimitBytes(Infinity));
	const control = await run({ ...mutant, id: `control-${mutant.file}`, after: mutant.before });
	if (control.verdict === "memory") throw new Error(`mutation_control_memory: the unchanged code used ${control.peakBytes} bytes`);
	if (control.killedBy !== null) throw new Error(`mutation_control_killed: ${control.killedBy}`);
	const largestMs = fixed ? baseMs : CALIBRATION_CAP * baseMs;
	if (controlTooSlow(control.ms!, largestMs)) throw new Error(`mutation_control_slow: ${control.ms} ms is over a tenth of the ${largestMs} ms largest mutant limit (base ${baseMs} ms)`);
	const limitMs = fixed ? baseMs : calibratedLimitMs(control.ms!, baseMs);
	if (!fixed) calibrated.set(key, limitMs);
	calibratedBytes.set(key, calibratedLimitBytes(control.peakBytes));
	budgetScale = limitMs / baseMs;
	console.log(`MUTATION_CONTROL ms=${control.ms} limit=${limitMs} base=${baseMs} bytes=${control.peakBytes ?? "unknown"} limitBytes=${mutantLimitBytes(spec)}`);
	return control;
}
