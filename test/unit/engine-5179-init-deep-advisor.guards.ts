import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";

// Bugs 429 and 430: the init-deep-advisor patch of omo.js. The advisor never proposes in a child session (a task, DAG or
// member session), and every read of the init-deep skill takes the repository's run record: an explicit run marks the
// HEAD as handled (no new card), and the advisor's own "Run now" turn may not start a second run after an explicit one.
// The guards evaluate only the patched advisor block with the engine's own role helpers, and run the stock advisor runtime.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-init-deep-advisor.patch`;
const OMO = "omo-ai/plugin/extensions/omo.js";
const ADVISOR = "omo-ai/plugin/extensions/omo-init-deep-advisor.js";

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;
type Pi = { readonly handlers: Map<string, Handler[]>; on(name: string, handler: Handler): void; getFlag(): undefined; sessionContext?: Record<string, string> };
type Extension = { register(pi: Pi, host: Record<string, unknown>): void };
type Advisor = (pi: Record<string, unknown>, ctx: Record<string, unknown>, target: { root: string; stateDir: string }) => Promise<void>;
export interface Modules {
	readonly extension: (counter: { scheduled: number }, stateRoot: string) => Extension;
	readonly advisor: Advisor;
	readonly integrity: () => void;
}

function piece(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	const to = text.indexOf(end, from + start.length);
	if (from < 0 || to < 0) throw new Error(`init_deep_advisor_piece_missing:${start}`);
	return text.slice(from, to);
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const text = patched.texts.get(OMO);
	if (text === undefined) throw new Error("init_deep_advisor_omo_unpatched");
	const code = [
		piece(text, "var Hk=[", "function Kk("),
		piece(text, "function kk(", "import{"),
		"function p0(e){return\"object\"==typeof e&&null!==e}",
		piece(text, "function d0(", "function u0("),
		piece(text, "function y0(", "var w0="),
		piece(text, "var zgwInitDeepRun=", "async function k0("),
		"return _0;",
	].join("\n");
	const build = new Function("h0", "v0", "g0", "AM", "s_", "WA", "dR", "fR", "pR", "b0", "w0", "Uk", code);
	const advisor = (await import(join(patched.candidate, ADVISOR))).runAdvisorAfterPreflight as Advisor;
	return {
		extension: (counter, stateRoot) => build(execFileSync, resolve, join, (dir: string, name: string) => join(dir, name), () => stateRoot,
			(_host: unknown, _name: string, run: () => void) => { counter.scheduled += 1; void run; },
			(path: string) => ({ mtimeMs: path.endsWith("onboarding-completed") ? 0 : Infinity }), join, "onboarding-completed",
			Number.MAX_SAFE_INTEGER, { runAfterPreflight: async () => {} }, "OMO_SENPI_TASK_RPC_CHILD")() as Extension,
		advisor,
		integrity: () => {
			patched.integrity([OMO]);
			const patch = readFileSync(join(root, PATCH), "utf8");
			strictEqual(patch.split("\n").filter((line) => line === "@@ replace @@").length, 1);
			strictEqual(text.split("zgwInitDeepRunClaim(t);").length - 1, 1);
		},
	};
}

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
	GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };

/** A repository without AGENTS.md whose src/ folder is big enough for a coverage-gap proposal, and an engine state root. */
function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-init-deep-guard-"));
	const repo = join(dir, "repo");
	const stateRoot = join(dir, "agent");
	mkdirSync(join(repo, "src"), { recursive: true });
	mkdirSync(stateRoot);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env: GIT_ENV, encoding: "utf8" }).trim();
	git("init", "-q", "-b", "main");
	for (let index = 0; index < 8; index += 1) writeFileSync(join(repo, "src", `f${index}.js`), `export const v${index} = ${index};\n`);
	const commit = (message: string) => { git("add", "."); git("commit", "-q", "--no-verify", "-m", message); return git("rev-parse", "HEAD"); };
	commit("init");
	const stateDir = join(stateRoot, "init-deep-advisor-state");
	const session = (over: { header?: Record<string, unknown>; role?: string } = {}) => {
		const counter = { scheduled: 0 };
		const handlers = new Map<string, Handler[]>();
		const pi: Pi = { handlers, on: (name, handler) => handlers.set(name, [...handlers.get(name) ?? [], handler]), getFlag: () => undefined,
			...(over.role === undefined ? {} : { sessionContext: { role: over.role } }) };
		m.extension(counter, stateRoot).register(pi, { logger: { warn() {}, info() {} } });
		for (const handler of handlers.get("session_start") ?? []) {
			handler({ type: "session_start", reason: "startup" }, { ui: {}, hasUI: true, cwd: repo, sessionManager: { getHeader: () => over.header ?? { type: "session" } } });
		}
		const turn = (trigger: string, prompt: string, preview = false) => {
			for (const handler of handlers.get("before_agent_start") ?? []) handler({ type: "before_agent_start", trigger, prompt, ...(preview ? { preview } : {}) }, {});
		};
		const read = async (path: string) => {
			let result: unknown;
			for (const handler of handlers.get("tool_call") ?? []) result ??= await handler({ type: "tool_call", toolName: "read", input: { path } }, { cwd: repo });
			return result as { block?: boolean; reason?: string } | undefined;
		};
		return { counter, turn, read };
	};
	const propose = async (answer = "Run now") => {
		const messages: { content: string }[] = [];
		let cards = 0;
		await m.advisor({ sendMessage: (message: { content: string }) => messages.push(message), appendEntry: () => {} },
			{ ui: { select: async () => { cards += 1; return answer; } } }, { root: repo, stateDir });
		return { cards, run: messages[0]?.content };
	};
	const record = () => {
		const folder = join(stateDir, "init-deep-advisor-proposals");
		const files = existsSync(folder) ? readdirSync(folder).filter((name) => !name.endsWith(".tmp")) : [];
		return files.length === 0 ? null : JSON.parse(readFileSync(join(folder, files[0]!), "utf8")) as Record<string, unknown>;
	};
	const skill = join(dir, "skills", "init-deep", "SKILL.md");
	return { repo, commit, session, propose, record, skill, git, clean: () => rmSync(dir, { recursive: true, force: true }) };
}

async function within(m: Modules, run: (w: ReturnType<typeof world>) => Promise<void>): Promise<void> {
	const w = world(m);
	try { await run(w); } finally { w.clean(); }
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "429 the advisor proposes in a top-level session and never in a task, DAG or member child session", run: (m) => within(m, async (w) => {
		const scheduled = (over: Parameters<typeof w.session>[0]) => w.session(over).counter.scheduled;
		strictEqual(scheduled({}), 1);
		strictEqual(scheduled({ header: { type: "session", spawnedBy: { parentSessionId: "p", rootSessionId: "p", taskId: "t1" } } }), 0);
		for (const role of ["child", "dag_child", "member", "other"]) strictEqual(scheduled({ role }), 0, role);
		strictEqual(scheduled({ header: { type: "session", parentSession: "fork-of-root" } }), 1);
	}) },
	{ name: "430 an explicit init-deep read marks the HEAD as handled, so the stock advisor shows no card for it", run: (m) => within(m, async (w) => {
		const s = w.session();
		strictEqual(await s.read(join(w.repo, "..", "skills", "other", "SKILL.md")), undefined);
		strictEqual(await s.read(join(w.repo, "..", "skills", "init-deep", "README.md")), undefined);
		strictEqual(w.record(), null);
		strictEqual(await s.read(w.skill), undefined);
		const head = w.git("rev-parse", "HEAD");
		const marked = w.record()!;
		deepStrictEqual([marked.lastProposedHead, marked.lastRunHead, marked.lastRunSource], [head, head, "explicit"]);
		strictEqual((await w.propose()).cards, 0);
		writeFileSync(join(w.repo, "src", "f9.js"), "export const v9 = 9;\n");
		w.commit("more");
		strictEqual((await w.propose("Skip this time")).cards, 1);
	}) },
	{ name: "430 the advisor's Run now turn after an explicit run of the same HEAD is refused", run: (m) => within(m, async (w) => {
		const s = w.session();
		const proposal = await w.propose();
		strictEqual(proposal.cards, 1);
		ok(proposal.run?.endsWith("/init-deep/SKILL.md with the read tool and follow it."));
		s.turn("delivery", "ZGW_WORK_COMMAND run init-deep");
		strictEqual(await s.read(w.skill), undefined);
		s.turn("extension", proposal.run!);
		s.turn("prompt", "", true);
		const refused = await s.read(w.skill);
		strictEqual(refused?.block, true);
		ok(refused?.reason?.includes("Do not start init-deep again"));
		s.turn("extension", "Read the init-deep skill at /x/init-deep/SKILL.md first.");
		strictEqual(await s.read(w.skill), undefined);
	}) },
	{ name: "430 an advisor run that started first may read the skill again, and an explicit run is never refused", run: (m) => within(m, async (w) => {
		const s = w.session();
		const proposal = await w.propose();
		s.turn("extension", proposal.run!);
		strictEqual(await s.read(w.skill), undefined);
		strictEqual(w.record()!.lastRunSource, "advisor");
		strictEqual(await s.read(w.skill), undefined);
		s.turn("prompt", "run init-deep");
		strictEqual(await s.read(w.skill), undefined);
		strictEqual(w.record()!.lastRunSource, "explicit");
	}) },
	{ name: "430 an explicit run of an older HEAD does not refuse the advisor run of a new HEAD", run: (m) => within(m, async (w) => {
		const s = w.session();
		strictEqual(await s.read(w.skill), undefined);
		writeFileSync(join(w.repo, "src", "f9.js"), "export const v9 = 9;\n");
		w.commit("more");
		s.turn("extension", `Read the init-deep skill at ${join(w.repo, "..", "skills")}/init-deep/SKILL.md with the read tool and follow it.`);
		strictEqual(await s.read(w.skill), undefined);
	}) },
];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 init-deep-advisor patch binds omo.js with one replace block", run: ({ integrity }) => integrity() },
];

const ADDED = "+var zgwInitDeepRun=";
export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: PATCH, anchor: ADDED, lines: 1 }];
const swap = (name: string, from: string, to: string): MutationOperator => ({ name, pattern: new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => to });
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	swap("child-check-dropped", "if(void 0!==Jk(t)||void 0!==i.sessionManager?.getHeader?.()?.spawnedBy)return;", ""),
	swap("spawned-check-dropped", "||void 0!==i.sessionManager?.getHeader?.()?.spawnedBy", ""),
	swap("role-check-dropped", "void 0!==Jk(t)||", ""),
	swap("claim-unregistered", "zgwInitDeepRunClaim(t);", ""),
	swap("advisor-turn-ignored", "t=\"extension\"===e.trigger&&", "t=!1&&"),
	swap("preview-counted", "!0!==e.preview&&", ""),
	swap("skill-path-loosened", "init-deep[\\\\/]SKILL\\.md$", "SKILL\\.md$"),
	swap("block-dropped", "return{block:!0,", "return void{block:!0,"),
	swap("head-unchecked", "&&c.lastRunHead===o", ""),
	swap("proposal-time-ignored", "c.lastRunAt>=d", "c.lastRunAt<d"),
	swap("source-swapped", "lastRunSource:t?\"advisor\":\"explicit\"", "lastRunSource:\"explicit\""),
	swap("proposal-head-not-written", "lastProposedHead:o,", ""),
];
