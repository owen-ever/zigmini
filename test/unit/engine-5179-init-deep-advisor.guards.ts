import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";
import { advisorGit, populateAdvisorRepo } from "./engine-5179-advisor-repo.ts";

// Bugs 429 and 430: the init-deep-advisor patch of omo.js. The advisor never proposes in a child session (a task, DAG or
// member session), and every read of the init-deep skill takes the repository's run claim: one run per repository at a
// time. A read in another session waits for the running claim and takes its AGENTS.md result for the same HEAD; a
// holder that fails, is aborted, closes or dies hands the claim to one waiting read. The guards evaluate only the patched
// advisor block with the engine's own role helpers, and run the stock advisor runtime.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-init-deep-advisor.patch`;
const OMO = "omo-ai/plugin/extensions/omo.js";
const ADVISOR = "omo-ai/plugin/extensions/omo-init-deep-advisor.js";

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;
type Pi = { readonly handlers: Map<string, Handler[]>; on(name: string, handler: Handler): void; getFlag(): undefined; sessionContext?: Record<string, string> };
type Extension = { register(pi: Pi, host: Record<string, unknown>): void };
type Advisor = (pi: Record<string, unknown>, ctx: Record<string, unknown>, target: { root: string; stateDir: string }) => Promise<void>;
type Wait = { limitMs: number; stepMs: number };
type Refusal = { block?: boolean; reason?: string } | undefined;
export interface Modules {
	readonly extension: (counter: { scheduled: number }, stateRoot: string, wait?: Partial<Wait>) => Extension;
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
		"return [_0, zgwInitDeepWait];",
	].join("\n");
	const build = new Function("h0", "v0", "g0", "AM", "s_", "WA", "dR", "fR", "pR", "b0", "w0", "Uk", code);
	const advisor = (await import(join(patched.candidate, ADVISOR))).runAdvisorAfterPreflight as Advisor;
	return {
		extension: (counter, stateRoot, wait = {}) => {
			const [make, timing] = build(execFileSync, resolve, join, (dir: string, name: string) => join(dir, name), () => stateRoot,
				(_host: unknown, _name: string, run: () => void) => { counter.scheduled += 1; void run; },
				(path: string) => ({ mtimeMs: path.endsWith("onboarding-completed") ? 0 : Infinity }), join, "onboarding-completed",
				Number.MAX_SAFE_INTEGER, { runAfterPreflight: async () => {} }, "OMO_SENPI_TASK_RPC_CHILD") as [() => Extension, Wait];
			Object.assign(timing, { limitMs: 10_000, stepMs: 2 }, wait);
			return make();
		},
		advisor,
		integrity: () => {
			patched.integrity([OMO]);
			const patch = readFileSync(join(root, PATCH), "utf8");
			strictEqual(patch.split("\n").filter((line) => line === "@@ replace @@").length, 1);
			strictEqual(text.split("zgwInitDeepRunClaim(t);").length - 1, 1);
		},
	};
}

const STOP = { messages: [{ role: "assistant", stopReason: "stop" }] };

/** A repository without AGENTS.md whose src/ folder is big enough for a coverage-gap proposal, and an engine state root. */
function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-init-deep-guard-"));
	const repo = join(dir, "repo");
	const stateRoot = join(dir, "agent");
	populateAdvisorRepo(repo);
	mkdirSync(stateRoot);
	const git = (...args: string[]) => advisorGit(repo, args);
	const commit = (message: string) => { git("add", "src"); git("commit", "-q", "-m", message); };
	const stateDir = join(stateRoot, "init-deep-advisor-state");
	const runs = join(stateDir, "init-deep-advisor-runs");
	const key = createHash("sha256").update(realpathSync(resolve(repo, git("rev-parse", "--git-common-dir")))).digest("hex");
	const lockPath = join(runs, `${key}.lock`);
	const proposalPath = join(stateDir, "init-deep-advisor-proposals", key);
	const session = (over: { header?: Record<string, unknown>; role?: string; cwd?: string; id?: string; wait?: Partial<Wait> } = {}) => {
		const counter = { scheduled: 0 };
		const handlers = new Map<string, Handler[]>();
		const cwd = over.cwd ?? repo;
		const pi: Pi = { handlers, on: (name, handler) => handlers.set(name, [...handlers.get(name) ?? [], handler]), getFlag: () => undefined,
			...(over.role === undefined ? {} : { sessionContext: { role: over.role } }) };
		m.extension(counter, stateRoot, over.wait).register(pi, { logger: { warn() {}, info() {} } });
		for (const handler of handlers.get("session_start") ?? []) {
			handler({ type: "session_start", reason: "startup" }, { ui: {}, hasUI: true, cwd, sessionManager: { getHeader: () => over.header ?? { type: "session" } } });
		}
		const turn = (trigger: string, prompt: string, preview = false) => {
			for (const handler of handlers.get("before_agent_start") ?? []) handler({ type: "before_agent_start", trigger, prompt, ...(preview ? { preview } : {}) }, {});
		};
		const read = async (path: string, extra: { signal?: AbortSignal; onWait?: (status: string) => void; toolName?: string } = {}) => {
			let result: unknown;
			const ctx = { cwd, signal: extra.signal, updateToolHookStatus: extra.onWait,
				...(over.id === undefined ? {} : { sessionManager: { getSessionId: () => over.id } }) };
			for (const handler of handlers.get("tool_call") ?? []) result ??= await handler({ type: "tool_call", toolName: extra.toolName ?? "read", input: { path } }, ctx);
			return result as Refusal;
		};
		const fire = async (name: string, event: Record<string, unknown>) => {
			for (const handler of handlers.get(name) ?? []) await handler({ type: name, ...event }, {});
		};
		return { counter, turn, read, end: (event: Record<string, unknown> = STOP) => fire("agent_end", event), shutdown: () => fire("session_shutdown", { reason: "quit" }) };
	};
	type Session = ReturnType<typeof session>;
	/** A read that must start waiting: `waiting` settles at its first status update; `done` is the read's result. */
	const waitingRead = (s: Session, path: string, signal?: AbortSignal) => {
		let seen!: () => void;
		const started = new Promise<void>((settle) => { seen = settle; });
		const done = s.read(path, { signal, onWait: () => seen() });
		const waiting = Promise.race([started, done.then((result) => { throw new Error(`read did not wait: ${JSON.stringify(result)}`); })]);
		return { waiting, done };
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
	const lock = () => existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, "utf8")) as Record<string, unknown> : null;
	const writeLock = (value: unknown) => { mkdirSync(runs, { recursive: true }); writeFileSync(lockPath, typeof value === "string" ? value : JSON.stringify(value)); };
	const finish = (tree: string, head: string, timestamp = Date.now(), agents = true) => {
		mkdirSync(join(tree, ".omo"), { recursive: true });
		if (agents) writeFileSync(join(tree, "AGENTS.md"), "# fixture\n");
		writeFileSync(join(tree, ".omo", "init-deep.json"), JSON.stringify({ commitSha: head, fileCount: 8, loc: 8, timestamp, mode: "local" }));
	};
	const skill = join(dir, "skills", "init-deep", "SKILL.md");
	return { dir, repo, commit, session, waitingRead, propose, record, proposalPath, lock, lockPath, writeLock, finish, skill, git,
		clean: () => rmSync(dir, { recursive: true, force: true }) };
}

async function within(m: Modules, run: (w: ReturnType<typeof world>) => Promise<void>): Promise<void> {
	const w = world(m);
	try { await run(w); } finally { w.clean(); }
}

const handedOver = (result: Refusal, head: string) => result?.block === true && result.reason!.includes("init-deep already finished") && result.reason!.includes(head);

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
		strictEqual(await s.read(w.skill, { toolName: "write" }), undefined);
		strictEqual(w.record(), null);
		// Only an object can be a proposal. Ignore an unrelated JSON string instead of saving its indexed characters.
		mkdirSync(dirname(w.proposalPath), { recursive: true });
		writeFileSync(w.proposalPath, JSON.stringify("old"));
		strictEqual(await s.read(w.skill), undefined);
		const head = w.git("rev-parse", "HEAD");
		const marked = w.record()!;
		strictEqual(Object.hasOwn(marked, "0"), false);
		strictEqual(marked.lastProposedAt, marked.lastRunAt, "an explicit first run also sets the initial proposal time");
		ok(typeof marked.lastProposedAt === "number" && marked.lastProposedAt > 0);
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
	{ name: "430 a read in another session waits while a run holds the repository, then takes that run's result for the same HEAD", run: (m) => within(m, async (w) => {
		const head = w.git("rev-parse", "HEAD");
		const a = w.session({ id: "A" });
		const b = w.session({ id: "B" });
		strictEqual(await a.read(w.skill), undefined);
		deepStrictEqual([w.lock()?.session, w.lock()?.head], ["A", head]);
		const late = w.waitingRead(b, w.skill);
		await late.waiting;
		w.finish(w.repo, head);
		await a.end();
		ok(handedOver(await late.done, head));
		strictEqual(w.lock(), null);
	}) },
	{ name: "430 a holder keeps the run over a normal or retried end and hands it to one waiting read when it fails, is aborted or closes", run: (m) => within(m, async (w) => {
		const head = w.git("rev-parse", "HEAD");
		const a = w.session({ id: "A" });
		const b = w.session({ id: "B" });
		const c = w.session({ id: "C" });
		const d = w.session({ id: "D" });
		strictEqual(await a.read(w.skill), undefined);
		const late = w.waitingRead(b, w.skill);
		await late.waiting;
		w.finish(w.repo, head, Date.now(), false);
		await a.end();
		await a.end({ aborted: true, willRetry: true, messages: [] });
		strictEqual(w.lock()?.session, "A");
		await a.end({ aborted: true, messages: [] });
		strictEqual(await late.done, undefined);
		strictEqual(w.lock()?.session, "B");
		const later = w.waitingRead(c, w.skill);
		await later.waiting;
		await b.end({ messages: [{ role: "assistant", stopReason: "error" }, { role: "toolResult" }] });
		strictEqual(await later.done, undefined);
		strictEqual(w.lock()?.session, "C");
		const last = w.waitingRead(d, w.skill);
		await last.waiting;
		await c.shutdown();
		strictEqual(await last.done, undefined);
		strictEqual(w.lock()?.session, "D");
	}) },
	{ name: "430 a waiting read stops at its time limit or when its turn aborts, and never starts a run", run: (m) => within(m, async (w) => {
		const a = w.session();
		strictEqual(await a.read(w.skill), undefined);
		const timedOut = await w.session({ id: "B", wait: { limitMs: 40 } }).read(w.skill);
		strictEqual(timedOut?.block, true);
		ok(timedOut.reason!.includes("init-deep is still running in this repository (session unknown started it at"));
		const abort = new AbortController();
		abort.abort();
		const preAborted = await w.session({ id: "C", wait: { limitMs: 1_000 } }).read(w.skill, { signal: abort.signal });
		strictEqual(preAborted?.block, true);
		ok(preAborted?.reason?.includes("this read stopped waiting because the turn was aborted"));
		const whileWaiting = new AbortController();
		const aborted = w.waitingRead(w.session({ id: "C", wait: { limitMs: 1_000 } }), w.skill, whileWaiting.signal);
		await aborted.waiting;
		whileWaiting.abort();
		ok((await aborted.done)?.reason?.includes("this read stopped waiting because the turn was aborted"));
		strictEqual(w.lock()?.session, null);
	}) },
	{ name: "430 a claim of a dead process, of a closed session of this process or a broken claim is taken at once; a live process keeps it", run: (m) => within(m, async (w) => {
		const dead = spawnSync("true").pid;
		const owned = (id: string) => w.session({ id, wait: { limitMs: 30 } });
		const take = async (claim: unknown, id: string) => {
			w.writeLock(claim);
			const s = owned(id);
			strictEqual(await s.read(w.skill, { onWait: () => { throw new Error(`waited for a stale claim: ${id}`); } }), undefined);
			strictEqual(w.lock()?.session, id);
			await s.shutdown();
			strictEqual(w.lock(), null);
		};
		await take({ pid: dead, token: "gone", session: "gone", startedAt: Date.now() }, "after-dead-process");
		await take({ pid: process.pid, token: "closed-session", session: "closed", startedAt: Date.now() }, "after-closed-session");
		await take("{", "after-broken-claim");
		w.writeLock({ pid: process.ppid, token: "other-process", session: "other", startedAt: Date.now() });
		ok((await owned("E").read(w.skill))?.reason?.includes("init-deep is still running"));
		const holder = owned("F");
		rmSync(w.lockPath);
		strictEqual(await holder.read(w.skill), undefined);
		w.writeLock({ pid: process.ppid, token: "taken-over", session: "other", startedAt: Date.now() });
		await holder.shutdown();
		strictEqual(w.lock()?.token, "taken-over");
	}) },
	{ name: "430 a read at another HEAD, in another working tree, or after the result was written runs instead of taking a result that is not its own", run: (m) => within(m, async (w) => {
		const head = w.git("rev-parse", "HEAD");
		const tree = join(w.dir, "tree");
		w.git("worktree", "add", "-q", "--detach", tree, "HEAD");
		const a = w.session({ id: "A" });
		const b = w.session({ id: "B", cwd: tree });
		strictEqual(await a.read(w.skill), undefined);
		const other = w.waitingRead(b, w.skill);
		await other.waiting;
		w.finish(w.repo, head, w.lock()!.startedAt as number);
		await a.end();
		strictEqual(await other.done, undefined);
		strictEqual(w.lock()?.session, "B");
		await b.shutdown();
		const c = w.session({ id: "C" });
		strictEqual(await c.read(w.skill), undefined);
		writeFileSync(join(w.repo, "src", "f9.js"), "export const v9 = 9;\n");
		w.commit("more");
		const d = w.session({ id: "D" });
		const newer = w.waitingRead(d, w.skill);
		await newer.waiting;
		w.finish(w.repo, head, w.lock()!.startedAt as number);
		await c.end();
		strictEqual(await newer.done, undefined);
		strictEqual(w.lock()?.session, "D");
	}) },
	{ name: "430 the holding session reads again during its run, shares the claim between parallel reads, and gets its own result after the run", run: (m) => within(m, async (w) => {
		const head = w.git("rev-parse", "HEAD");
		const s = w.session({ id: "S", wait: { limitMs: 200 } });
		deepStrictEqual(await Promise.all([s.read(w.skill), s.read(w.skill)]), [undefined, undefined]);
		strictEqual(await s.read(w.skill), undefined);
		w.finish(w.repo, head);
		ok(handedOver(await s.read(w.skill), head));
		strictEqual(w.lock(), null);
	}) },
	{ name: "430 a read hands over at once when a holder that started before this session already wrote the result", run: (m) => within(m, async (w) => {
		const head = w.git("rev-parse", "HEAD");
		strictEqual(await w.session({ id: "A" }).read(w.skill), undefined);
		const startedAt = Date.now() - 60_000;
		w.writeLock({ ...w.lock(), startedAt });
		w.finish(w.repo, head, startedAt + 1);
		ok(handedOver(await w.session({ id: "B", wait: { limitMs: 300 } }).read(w.skill), head));
		strictEqual(w.lock()?.session, "A");
	}) },
	{ name: "430 an unreadable claim fails the read with its file error instead of spinning", run: (m) => within(m, async (w) => {
		w.writeLock({ pid: process.ppid, token: "other-process", session: "other", startedAt: Date.now() });
		chmodSync(w.lockPath, 0);
		try { await rejects(w.session({ id: "S" }).read(w.skill), (error: NodeJS.ErrnoException) => error.code === "EACCES"); }
		finally { chmodSync(w.lockPath, 0o600); }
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
	swap("block-dropped", "return{block:!0,reason:`init-deep already started", "return void{block:!0,reason:`init-deep already started"),
	swap("head-unchecked", "&&m.lastRunHead===c", ""),
	swap("proposal-time-ignored", "m.lastRunAt>=f", "m.lastRunAt<f"),
	swap("source-swapped", "lastRunSource:t?\"advisor\":\"explicit\"", "lastRunSource:\"explicit\""),
	swap("proposal-head-not-written", "lastProposedHead:c,", ""),
	swap("wait-skipped", "if(n?.lock!==y){", "if(!1){"),
	swap("claim-not-exclusive", "d.linkSync(T,y),", "d.copyFileSync(T,y),"),
	swap("live-token-not-added", ",zgwInitDeepLive.add(C.token)", ""),
	swap("own-claim-not-shared", "if(null!==n&&L?.token===n.token)break;", ""),
	swap("same-process-stale-ignored", "return!zgwInitDeepLive.has(e.token)", "return!1"),
	swap("dead-process-kept", "return\"EPERM\"!==t?.code", "return!1"),
	swap("live-process-stale", "return process.kill(e.pid,0),!1", "return process.kill(e.pid,0),!0"),
	swap("waiting-result-ignored", "if(null!==R)return{block:!0,reason:zgwInitDeepHandover(R)};", ""),
	swap("holder-start-ignored", "\"number\"==typeof L.startedAt&&(w=Math.min(w,L.startedAt));", ""),
	swap("abort-ignored", "if(!0===a.signal?.aborted)return", "if(!1)return"),
	swap("time-limit-ignored", "if(Date.now()>=b)return", "if(!1)return"),
	swap("finished-result-ignored", "if(null!==$)return await o(),", "if(!1)return await o(),"),
	swap("result-head-unchecked", "i.commitSha===n&&", ""),
	swap("result-time-unchecked", "&&i.timestamp>=r", ""),
	swap("result-agents-unchecked", "&&e.existsSync(g0(t,\"AGENTS.md\"))", ""),
	swap("abort-release-dropped", "||!0===e.aborted", ""),
	swap("error-release-dropped", "||\"error\"===t?.stopReason", ""),
	swap("retry-release-kept", "||!0===e.willRetry", ""),
	swap("result-release-dropped", "null!==zgwInitDeepResult(await i,n.root,n.head,n.startedAt)||", ""),
	swap("shutdown-release-dropped", "e.on(\"session_shutdown\",o);", ""),
	swap("release-token-unchecked", "zgwInitDeepJson(t,e.lock)?.token===e.token&&", ""),
	swap("read-error-swallowed", "if(\"ENOENT\"===e?.code)continue;throw e", "continue"),
	swap("status-repeated-or-lost", "S!==G&&", "S===G&&"),
];
