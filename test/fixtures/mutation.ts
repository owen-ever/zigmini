import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/**
 * Small in-house code mutator for bun test (StrykerJS has no seeded per-run sampling and no official Bun runner).
 * A region starts on the line containing `anchor` in a repo file under src/: `lines` lines, or else the brace-delimited body.
 * Each run a seed picks a bounded sample of mutants; every mutant is a copy of src/ with one line changed, and the
 * guard tests run against modules imported from that copy. The same seed gives the same mutants.
 *
 * Bug 121: the guards of each mutant run in a child bun process (test/fixtures/mutation-child.ts) in its own process
 * group with a SIGKILL limit, so a mutant that spins synchronously cannot stall the run. A mutant with no verdict
 * within the limit counts as killed with verdict "timeout". The unmutated control must pass within a tenth of the limit
 * (runControl), so a slow machine or slow guards cannot turn ordinary runs into timeout kills.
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
	readonly verdict?: "killed" | "timeout" | "survived";
	readonly ms?: number;
}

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

export const MUTANT_TIMEOUT_MS = 10_000;
const CHILD = join(import.meta.dir, "mutation-child.ts");
export const VERDICT_PREFIX = "ZGW_MUTANT_VERDICT ";
export const ERROR_PREFIX = "ZGW_MUTANT_ERROR ";

/** The per-mutant limit: ZGW_MUTATION_MUTANT_MS, else the suite's timeoutMs, else MUTANT_TIMEOUT_MS. */
export function mutantLimitMs(spec: GuardSpec): number {
	const env = Number(process.env.ZGW_MUTATION_MUTANT_MS);
	if (env > 0) return env;
	return spec.timeoutMs ?? MUTANT_TIMEOUT_MS;
}

function signal(pid: number, name: NodeJS.Signals): void {
	try {
		process.kill(pid, name);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
}

/** Kills a process group. EPERM (seen on macOS for a group whose members are exiting) is treated like ESRCH. */
export function killGroup(pid: number): void {
	try {
		process.kill(-pid, "SIGKILL");
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code !== "ESRCH" && code !== "EPERM") throw error;
	}
}

/**
 * Kills a process and every descendant, including descendants that moved to their own process group (a nested mutant
 * child, a test file's runner). The tree is stopped first so nothing forks or is re-parented while it is collected.
 */
export async function killTree(root: number): Promise<void> {
	const tree = new Set([root]);
	for (let round = 0; round < 3; round++) {
		const parents = new Map<number, number>();
		for (const line of (await Bun.$`/bin/ps -A -o pid=,ppid=`.quiet().text()).split("\n")) {
			const [pid, ppid] = line.trim().split(/\s+/).map(Number);
			if (pid && ppid) parents.set(pid, ppid);
		}
		for (let grew = true; grew;) {
			grew = false;
			for (const [pid, ppid] of parents) if (tree.has(ppid) && !tree.has(pid)) { tree.add(pid); grew = true; }
		}
		for (const pid of tree) signal(pid, "SIGSTOP");
	}
	for (const pid of tree) {
		killGroup(pid);
		signal(pid, "SIGKILL");
	}
}

// The supervisor: forks the command into its own process group with stdin from /dev/null, then waits (woken by SIGCHLD
// through a self-pipe, no polling) until the command exits or its own stdin (a pipe from the parent) reaches end of file
// because the parent died. On a parent death it stops
// and kills the command's whole tree (also descendants that moved to their own group); on an exit it kills the command's
// group. SIGINT, SIGTERM and SIGHUP count as a parent death. Then it removes the cleanup paths and ends like the command
// (same exit code, or the same signal). The script has no &&, ||, ! or number literals on purpose: the line-based mutation
// operators then cannot turn the tree walk into "every process on the machine" (a perl kill does not stop at EPERM).
// The cleanup paths end at a "--" (no count to shift) and only paths named zgw-mutant-* are removed: a count mutant once
// shifted the bun binary into the cleanup list and deleted it (bug 133, 2026-10-19).
const SUPERVISOR = `use POSIX ":sys_wait_h"; use File::Path "remove_tree"; use IO::Select;
my @clean;
while (@ARGV) { my $arg = shift @ARGV; last if $arg eq "--"; push @clean, $arg; }
@clean = grep { m{/zgw-mutant-[^/]+$} } @clean;
my ($status, $gone);
pipe(my $wake, my $waker) or die "pipe: $!";
$SIG{CHLD} = sub { syswrite($waker, "\\n") };
$SIG{$_} = sub { $gone = "signal"; syswrite($waker, "\\n") } for qw(INT TERM HUP);
my $pid = fork() // die "fork: $!";
unless ($pid) { setpgrp; open(STDIN, "<", "/dev/null"); exec @ARGV or die "exec: $!"; }
setpgrp($pid, $pid);
my $ready = IO::Select->new(\\*STDIN, $wake);
for (;;) {
	if (waitpid($pid, WNOHANG) == $pid) { $status = $?; last; }
	last if $gone;
	for ($ready->can_read) { if ($_ == $wake) { scalar <$wake> } elsif (eof(STDIN)) { $gone = "parent" } }
}
if ($gone) {
	my %tree = ($pid => "root");
	for my $round (qw(first second third)) {
		my %parent;
		for (\`/bin/ps -A -o pid=,ppid=\`) { my ($p, $pp) = split; $parent{$p} = $pp; }
		for (my $grew = "yes"; $grew;) { $grew = ""; for (keys %parent) { next unless $tree{$parent{$_}}; $grew = "yes" unless $tree{$_}++; } }
		kill "STOP", keys %tree;
	}
	for (keys %tree) { kill "KILL", -$_; kill "KILL", $_; }
	wait;
} else {
	kill "KILL", -$pid;
}
remove_tree(@clean);
exit if $gone;
$SIG{$_} = "DEFAULT" for qw(INT TERM HUP);
kill WTERMSIG($status), $$ if WIFSIGNALED($status);
exit WEXITSTATUS($status);
`;

/**
 * Bug 133: the argv that runs `command` under the supervisor. Spawn it with stdin "pipe" and keep the pipe open: when this
 * process dies the pipe closes, and the supervisor kills the command's tree and removes `cleanup`.
 */
export function supervised(command: readonly string[], cleanup: readonly string[] = []): string[] {
	return ["/usr/bin/perl", "-e", SUPERVISOR, ...cleanup, "--", ...command];
}

/**
 * Bug 133: a temp dir for a child's TMPDIR, so the temp dirs its guards make go away with it. Not under a test:mutation
 * file run, whose TMPDIR (ZGW_MUTATION_TMP) is already such a dir: one level keeps socket paths short.
 */
export function childTemp(): string | null {
	if (process.env.ZGW_MUTATION_TMP === tmpdir()) return null;
	return mkdtempSync(join(tmpdir(), "zgw-mutant-tmp-"));
}

async function verdictInChild(spec: GuardSpec, dir: string, limitMs: number, owned: readonly string[] = []): Promise<Pick<MutantResult, "killedBy" | "verdict" | "ms">> {
	const input = JSON.stringify({ module: spec.module, guards: spec.guards ?? ["GUARDS"], only: spec.only ?? null, src: join(dir, "src"), root: dir });
	const temp = childTemp();
	try {
		return await verdictWithTemp(input, temp, limitMs, temp === null ? owned : [...owned, temp]);
	} finally {
		if (temp !== null) rmSync(temp, { recursive: true, force: true });
	}
}

async function verdictWithTemp(input: string, temp: string | null, limitMs: number, cleanup: readonly string[]): Promise<Pick<MutantResult, "killedBy" | "verdict" | "ms">> {
	const started = performance.now();
	const child = Bun.spawn(supervised([process.execPath, CHILD, input], cleanup),
		{ cwd: ROOT, env: temp === null ? process.env : { ...process.env, TMPDIR: temp }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	const stdout = new Response(child.stdout).text();
	const stderr = new Response(child.stderr).text();
	let timedOut = false;
	let killing: Promise<void> = Promise.resolve();
	const timer = setTimeout(() => {
		timedOut = true;
		killing = killTree(child.pid);
	}, limitMs);
	const code = await child.exited;
	clearTimeout(timer);
	await killing;
	const ms = Math.round(performance.now() - started);
	killGroup(child.pid);
	const lines = (await stdout).split("\n");
	const error = lines.find((line) => line.startsWith(ERROR_PREFIX));
	if (error) throw new Error(error.slice(ERROR_PREFIX.length));
	const verdict = lines.find((line) => line.startsWith(VERDICT_PREFIX));
	if (verdict) {
		const { killedBy } = JSON.parse(verdict.slice(VERDICT_PREFIX.length)) as { killedBy: string | null };
		return { killedBy, verdict: killedBy === null ? "survived" : "killed", ms };
	}
	if (timedOut) return { killedBy: `timeout: no verdict in ${limitMs} ms (SIGKILL)`, verdict: "timeout", ms };
	const last = (await stderr).trim().split("\n").at(-1) ?? "";
	return { killedBy: `crash: exit ${code} ${last}`.trim(), verdict: "killed", ms };
}

/**
 * Runs the spec's guards against an already prepared mutant tree in a child process with the per-mutant limit; the
 * spec's load gets `<dir>/src` and `dir`. For suites that build their own tree (web files, scripts, OMO files).
 */
export async function runGuardsInChild(spec: GuardSpec, dir: string): Promise<Pick<MutantResult, "killedBy" | "verdict" | "ms">> {
	return await verdictInChild(spec, dir, mutantLimitMs(spec));
}

/**
 * Copies the spec's paths into a temp tree, changes the mutant's line, and runs the guards against that tree in a child
 * process with the per-mutant limit; the first failing guard kills the mutant. The tree is always removed.
 */
export async function runMutant(mutant: Mutant, spec: GuardSpec): Promise<MutantResult> {
	const root = spec.root ?? ROOT;
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		for (const path of spec.copy ?? ["src"]) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			cpSync(join(root, path), join(dir, path), { recursive: true });
		}
		const target = join(dir, mutant.file);
		const lines = readFileSync(target, "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(target, lines.join("\n"));
		return { ...mutant, ...await verdictInChild(spec, dir, mutantLimitMs(spec), [dir]) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/**
 * Runs the unmutated tree (the given mutant with its line unchanged). It must survive within a tenth of the limit;
 * otherwise the run fails, because a timeout verdict is only trustworthy when ordinary runs finish far inside the limit.
 */
/** True when the unmutated control took more than a tenth of the per-mutant limit. */
export function controlTooSlow(ms: number, limitMs: number): boolean {
	return ms > limitMs / 10;
}

export async function runControl(mutant: Mutant, spec: GuardSpec,
	run: (mutant: Mutant) => Promise<MutantResult> = (control) => runMutant(control, spec)): Promise<MutantResult> {
	const limitMs = mutantLimitMs(spec);
	const control = await run({ ...mutant, id: `control-${mutant.file}`, after: mutant.before });
	if (control.killedBy !== null) throw new Error(`mutation_control_killed: ${control.killedBy}`);
	if (controlTooSlow(control.ms!, limitMs)) throw new Error(`mutation_control_slow: ${control.ms} ms is over a tenth of the ${limitMs} ms mutant limit`);
	console.log(`MUTATION_CONTROL ms=${control.ms} limit=${limitMs}`);
	return control;
}
