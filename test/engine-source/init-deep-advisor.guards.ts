import { deepStrictEqual, fail, notStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { advisorGit, populateAdvisorRepo } from "../unit/engine-5179-advisor-repo.ts";

// Bugs 429 and 430: the init-deep-advisor patch. The advisor never proposes in a task, DAG or member child session, and
// every read of the init-deep skill takes the repository's run claim: one run per repository at a time. A read in another
// session waits for the running claim and takes its AGENTS.md result for the same HEAD; a holder that fails, is aborted,
// closes or dies hands the claim to one waiting read. Engine 5.1.188 proposes at the first real prompt of an interactive
// session (not at session start) and words its Run now message differently; the claim and the child check move there.
// Bug 784: the claim takes a request for the advisor's by the message the agent answers, not by who started the turn.
const NAME = "init-deep-advisor";
const DIR = "packages/omo-senpi/src/components/init-deep-advisor";
const COMPONENT = `${DIR}/component.ts`;
const STATE = `${DIR}/state.ts`;
const CONSTANTS = `${DIR}/constants.ts`;
const RUNTIME = `${DIR}/runtime.ts`;
const ELIGIBILITY = `${DIR}/eligibility.ts`;

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;
interface Pi {
	readonly sessionKind: "interactive" | "worker";
	readonly sessionContext?: Record<string, string>;
	on(name: string, handler: Handler, options?: { readonly previewSafe?: boolean }): void;
	getFlag(): undefined;
}
interface Host {
	readonly logger: { warn(): void; info(): void; error(): void; debug(): void };
	readonly config: { getFlag(): undefined };
	readonly deferStartupWork: (label: string, work: () => void) => void;
}
interface Wait { readonly limitMs: number; readonly stepMs: number }
interface ComponentModule {
	createInitDeepAdvisorComponent(dependencies: {
		readonly runAfterPreflight: () => Promise<void>;
		readonly runClaim?: Wait & { readonly stateDir: () => string };
	}): { register(pi: Pi, host: Host): void };
}
interface StateModule {
	writeLastProposedHead(stateDir: string, repoHash: string, head: string): void;
	readLastProposedHead(stateDir: string, repoHash: string): string | null;
	releaseRunClaim?(path: string, token: unknown): void;
}
interface RuntimeModule {
	runAdvisorAfterPreflight(
		pi: { sendMessage(message: Record<string, unknown>): void; appendEntry(): void },
		ctx: { readonly ui: { select(): Promise<string> } },
		preflight: { readonly root: string; readonly stateDir: string },
	): Promise<void>;
}
interface EligibilityModule {
	computeEligibility(root: string, head: string, lastProposedHead: string | null, cooldownUntil: number): unknown;
}
type Refusal = { block?: boolean; reason?: string } | undefined;
export interface Modules {
	readonly component: ComponentModule;
	readonly state: StateModule;
	readonly runtime: RuntimeModule;
	readonly eligibility: EligibilityModule;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, [COMPONENT, STATE, RUNTIME, ELIGIBILITY]);
	return {
		component: modules[COMPONENT] as unknown as ComponentModule,
		state: modules[STATE] as unknown as StateModule,
		runtime: modules[RUNTIME] as unknown as RuntimeModule,
		eligibility: modules[ELIGIBILITY] as unknown as EligibilityModule,
		targets: source.targets,
	};
}

// The advisor's Run now message in its two forms (bundledSkillReference: the built-in label, or a shadowed SKILL.md path).
const RUN_BUILTIN = "Read the built-in `init-deep` skill with the read tool and follow it.";
const runAtPath = (skills: string) => `Read ${skills}/init-deep/SKILL.md with the read tool and follow it.`;
const STOP = { messages: [{ role: "assistant", stopReason: "stop" }] };

// The messages a session gets, in the shape senpi gives them to its extensions.
type Message = { readonly role: string; readonly content: string; readonly customType?: string };
const custom = (customType: string, content: string): Message => ({ role: "custom", customType, content });
const runNow = (content = RUN_BUILTIN) => custom("omo-init-deep-advisor:run", content);
const person = (content: string): Message => ({ role: "user", content });
const delivery = (content: string) => custom("session_control_delivery", content);
/** What a person wrote while the session was stopped. */
const kept = (content: string) => custom("held-input", content);
/** What the engine and its extensions add by themselves: they ask for nothing new. */
const NOTICES = ["senpi-terminal:notification", "senpi-monitor:notification", "senpi.todo-first-turn", "compaction.post-compact-restoration"].map((type) => custom(type, "A background command finished."));

/** A repository without AGENTS.md whose src/ folder is big enough for a coverage-gap proposal, and an advisor state dir. */
function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-init-deep-guard-"));
	const repo = join(dir, "repo");
	populateAdvisorRepo(repo);
	const git = (...args: string[]) => advisorGit(repo, args);
	const commit = (message: string) => { git("add", "src"); git("commit", "-q", "-m", message); };
	const stateDir = join(dir, "agent", "init-deep-advisor-state");
	const key = createHash("sha256").update(realpathSync(resolve(repo, git("rev-parse", "--git-common-dir")))).digest("hex");
	const lockPath = join(stateDir, "init-deep-advisor-runs", `${key}.lock`);
	const proposalPath = join(stateDir, "init-deep-advisor-proposals", key);
	const session = (over: { header?: Record<string, unknown>; role?: string; cwd?: string; id?: string; wait?: Partial<Wait>; kind?: Pi["sessionKind"] } = {}) => {
		const scheduled = { count: 0 };
		const deferred: (() => void)[] = [];
		let asked = 0;
		const handlers = new Map<string, Handler[]>();
		const previewSafe: (boolean | undefined)[] = [];
		const cwd = over.cwd ?? repo;
		const pi: Pi = {
			sessionKind: over.kind ?? "interactive",
			on: (name, handler, options) => {
				handlers.set(name, [...handlers.get(name) ?? [], handler]);
				if (name === "before_agent_start") previewSafe.push(options?.previewSafe);
			},
			getFlag: () => undefined,
			...(over.role === undefined ? {} : { sessionContext: { role: over.role } }),
		};
		const host: Host = {
			logger: { warn() {}, info() {}, error() {}, debug() {} },
			config: { getFlag: () => undefined },
			deferStartupWork: (_label, work) => { scheduled.count += 1; deferred.push(work); },
		};
		m.component.createInitDeepAdvisorComponent({
			runAfterPreflight: async () => { asked += 1; },
			runClaim: { stateDir: () => stateDir, limitMs: over.wait?.limitMs ?? 10_000, stepMs: over.wait?.stepMs ?? 2 },
		}).register(pi, host);
		const sessionManager = { getHeader: () => over.header ?? { type: "session" }, getSessionId: () => over.id };
		const firstPrompt = () => {
			for (const handler of handlers.get("before_agent_start") ?? []) {
				handler({ type: "before_agent_start", trigger: "prompt", prompt: "hello" }, { ui: {}, hasUI: true, cwd, sessionManager });
			}
			return scheduled.count;
		};
		/** Does what the first prompt put off, on an installation that finished onboarding before the engine started; how often the advisor went on to its card. */
		const cards = () => {
			const home = join(dir, "engine-home");
			const marker = join(home, "omo-senpi", "omo-native", "onboarding-completed");
			mkdirSync(dirname(marker), { recursive: true });
			writeFileSync(marker, "{}\n");
			utimesSync(marker, new Date(2026, 0, 1), new Date(2026, 0, 1));
			const own = process.env.SENPI_CODING_AGENT_DIR;
			process.env.SENPI_CODING_AGENT_DIR = home;
			try {
				for (const work of deferred.splice(0)) work();
			} finally {
				if (own === undefined) delete process.env.SENPI_CODING_AGENT_DIR; else process.env.SENPI_CODING_AGENT_DIR = own;
			}
			return asked;
		};
		const fire = async (name: string, event: Record<string, unknown>) => {
			for (const handler of handlers.get(name) ?? []) await handler({ type: name, ...event }, {});
		};
		/** Messages that enter the conversation of a running turn: the engine asks no before_agent_start handler. */
		const enter = async (...messages: readonly Message[]) => {
			for (const message of messages) { await fire("message_start", { message }); await fire("message_end", { message }); }
		};
		/** A turn of its own: before_agent_start for the message that starts it, then the message itself. */
		const turn = async (message: Message) => {
			const trigger = message.role === "user" ? "prompt" : message.customType === "session_control_delivery" ? "delivery" : "extension";
			await fire("before_agent_start", { trigger, prompt: message.content });
			await fire("agent_start", {});
			await enter(message);
		};
		/** The engine builds the next system prompt ahead: no message follows. */
		const preview = () => fire("before_agent_start", { trigger: "prompt", prompt: "", preview: true });
		const read = async (path: string, extra: { signal?: AbortSignal; onWait?: (status: string) => void; toolName?: string } = {}) => {
			let result: unknown;
			const ctx = { cwd, signal: extra.signal, updateToolHookStatus: extra.onWait, ...(over.id === undefined ? {} : { sessionManager }) };
			for (const handler of handlers.get("tool_call") ?? []) result ??= await handler({ type: "tool_call", toolName: extra.toolName ?? "read", input: { path } }, ctx);
			return result as Refusal;
		};
		return { previewSafe, cards, firstPrompt, turn, enter, preview, fire, read, end: (event: Record<string, unknown> = STOP) => fire("agent_end", event), shutdown: () => fire("session_shutdown", { reason: "quit" }) };
	};
	type Session = ReturnType<typeof session>;
	/** A read that must start waiting: `waiting` settles at its first status update; `done` is the read's result. */
	const waitingRead = (s: Session, path: string, signal?: AbortSignal) => {
		let seen!: () => void;
		const started = new Promise<void>((settle) => { seen = settle; });
		const done = s.read(path, { signal, onWait: () => seen() });
		const waiting = Promise.race([started, done.then((result) => fail(`read did not wait: ${JSON.stringify(result)}`))]);
		return { waiting, done };
	};
	const record = () => {
		const folder = dirname(proposalPath);
		const files = existsSync(folder) ? readdirSync(folder).filter((name) => !name.endsWith(".tmp")) : [];
		return files.length === 0 ? null : JSON.parse(readFileSync(join(folder, files[0]!), "utf8")) as Record<string, unknown>;
	};
	const lock = () => existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, "utf8")) as Record<string, unknown> : null;
	const writeLock = (value: unknown) => { mkdirSync(dirname(lockPath), { recursive: true }); writeFileSync(lockPath, typeof value === "string" ? value : JSON.stringify(value)); };
	const finish = (tree: string, head: string, timestamp = Date.now(), agents = true) => {
		mkdirSync(join(tree, ".omo"), { recursive: true });
		if (agents) writeFileSync(join(tree, "AGENTS.md"), "# fixture\n");
		writeFileSync(join(tree, ".omo", "init-deep.json"), JSON.stringify({ commitSha: head, fileCount: 8, loc: 8, timestamp, mode: "local" }));
	};
	const propose = () => m.state.writeLastProposedHead(stateDir, key, git("rev-parse", "HEAD"));
	const cardFor = (head: string) => m.eligibility.computeEligibility(repo, head, m.state.readLastProposedHead(stateDir, key), 0);
	const skills = join(dir, "skills");
	const skill = join(skills, "init-deep", "SKILL.md");
	return { dir, repo, stateDir, commit, session, waitingRead, propose, cardFor, record, proposalPath, lock, lockPath, writeLock, finish, skills, skill, git,
		clean: () => rmSync(dir, { recursive: true, force: true }) };
}

async function within(m: Modules, run: (w: ReturnType<typeof world>) => Promise<void>): Promise<void> {
	const w = world(m);
	try { await run(w); } finally { w.clean(); }
}

const handedOver = (result: Refusal, head: string) => result?.block === true && result.reason!.includes("init-deep already finished") && result.reason!.includes(head);

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	// Operator decision, 2026-12-24: engine 5.1.188 shows the card in interactive sessions only, and the gateway opens a work as a worker.
	{ name: "a work gets the advisor's card as main does, and a sub-task of either kind gets none", run: (m) => within(m, async (w) => {
		const cards = (over: Parameters<typeof w.session>[0]) => { const session = w.session(over); session.firstPrompt(); return session.cards(); };
		deepStrictEqual([cards({ id: "main" }), cards({ id: "work", kind: "worker" })], [1, 1]);
		deepStrictEqual([cards({ id: "task", role: "child" }), cards({ id: "work-task", role: "child", kind: "worker" })], [0, 0]);
	}) },
	{ name: "429 the advisor never proposes in a task, DAG or member child session", run: (m) => within(m, async (w) => {
		strictEqual(w.session({ id: "spawned", header: { type: "session", spawnedBy: { parentSessionId: "p", rootSessionId: "p", taskId: "t1" } } }).firstPrompt(), 0);
		for (const role of ["child", "dag_child", "member", "other"]) strictEqual(w.session({ id: role, role }).firstPrompt(), 0, role);
	}) },
	{ name: "430 an explicit init-deep read marks the HEAD as handled, so the advisor shows no card for it", run: (m) => within(m, async (w) => {
		const s = w.session();
		// Only an object can be a proposal. Ignore an unrelated JSON string instead of saving its indexed characters.
		mkdirSync(dirname(w.proposalPath), { recursive: true });
		writeFileSync(w.proposalPath, JSON.stringify("old"));
		strictEqual(await s.read(w.skill), undefined);
		const head = w.git("rev-parse", "HEAD");
		const marked = w.record();
		ok(marked !== null && typeof marked === "object");
		strictEqual(Object.hasOwn(marked, "0"), false);
		strictEqual(marked.lastProposedAt, marked.lastRunAt, "an explicit first run also sets the initial proposal time");
		ok(typeof marked.lastProposedAt === "number" && marked.lastProposedAt > 0);
		deepStrictEqual([marked.lastProposedHead, marked.lastRunHead, marked.lastRunSource], [head, head, "explicit"]);
		strictEqual(w.cardFor(head), null);
		writeFileSync(join(w.repo, "src", "f9.js"), "export const v9 = 9;\n");
		w.commit("more");
		notStrictEqual(w.cardFor(w.git("rev-parse", "HEAD")), null);
		await s.turn(runNow());
		strictEqual(await s.read(w.skill), undefined, "an explicit run of an older HEAD does not refuse the advisor's run of a new one");
	}) },
	{ name: "430 the advisor's Run now turn after an explicit run of the same HEAD is refused, in both message forms", run: (m) => within(m, async (w) => {
		const s = w.session();
		w.propose();
		const proposedAt = w.record()?.lastProposedAt;
		await s.turn(delivery("ZGW_WORK_COMMAND run init-deep"));
		strictEqual(await s.read(w.skill), undefined);
		strictEqual(w.record()?.lastProposedAt, proposedAt, "a run keeps the time of the proposal it follows");
		for (const run of [RUN_BUILTIN, runAtPath(w.skills)]) {
			await s.turn(runNow(run));
			await s.preview();
			const refused = await s.read(w.skill);
			strictEqual(refused?.block, true, run);
			ok(refused?.reason?.includes("Do not start init-deep again"));
		}
		for (const other of ["Read the init-deep skill at /x/init-deep/SKILL.md first.", "Please read /x/init-deep/SKILL.md with the read tool and follow it.",
			"Read the built-in `other` skill with the read tool and follow it."]) {
			await s.turn(person("run init-deep again"));
			await s.turn(custom("another-extension", other));
			strictEqual(await s.read(w.skill), undefined, other);
		}
	}) },
	{ name: "430 an advisor run that started first may read the skill again, and an explicit run is never refused", run: (m) => within(m, async (w) => {
		const s = w.session();
		w.propose();
		await s.turn(runNow());
		strictEqual(await s.read(w.skill), undefined);
		strictEqual(w.record()?.lastRunSource, "advisor");
		strictEqual(await s.read(w.skill), undefined);
		await s.turn(person("run init-deep"));
		strictEqual(await s.read(w.skill), undefined);
		strictEqual(w.record()?.lastRunSource, "explicit");
	}) },
	{ name: "784 the Run now the advisor sends is refused when it joins the turn of the explicit run", run: (m) => within(m, async (w) => {
		const s = w.session();
		const sent: Record<string, unknown>[] = [];
		await m.runtime.runAdvisorAfterPreflight({ sendMessage: (message) => sent.push(message), appendEntry() {} }, { ui: { select: async () => "Run now" } }, { root: w.repo, stateDir: w.stateDir });
		strictEqual(sent.length, 1);
		strictEqual(sent[0]!.content, RUN_BUILTIN);
		await s.turn(person("run init-deep"));
		strictEqual(await s.read(w.skill), undefined);
		await s.enter({ role: "custom", ...sent[0] } as Message);
		ok((await s.read(w.skill))?.reason?.includes("Do not start init-deep again"));
	}) },
	{ name: "784 a Run now that joins a turn runs init-deep where it never ran, as the advisor's run", run: (m) => within(m, async (w) => {
		const s = w.session();
		w.propose();
		await s.turn(person("fix a typo"));
		await s.enter(runNow());
		strictEqual(await s.read(w.skill), undefined);
		strictEqual(w.record()?.lastRunSource, "advisor");
	}) },
	{ name: "784 a notice, a compaction or a retry between Run now and the read does not end the advisor's request", run: (m) => within(m, async (w) => {
		const s = w.session();
		w.propose();
		await s.turn(person("run init-deep"));
		strictEqual(await s.read(w.skill), undefined);
		const refused = async (when: string) => strictEqual((await s.read(w.skill))?.block, true, when);
		await s.enter(runNow(), ...NOTICES);
		await refused("notices taken from the queue together with it");
		await s.enter({ role: "assistant", content: "" }, { role: "toolResult", content: "" });
		await refused("after a step of the answer");
		for (const notice of NOTICES) { await s.turn(notice); await refused(`a turn of ${notice.customType}`); }
		await s.fire("session_before_compact", {});
		await s.fire("session_compact", {});
		await refused("a compaction");
		await s.end({ willRetry: true, messages: [{ role: "assistant", stopReason: "error" }] });
		await s.fire("agent_start", {});
		await refused("a retry, which sends no message again");
	}) },
	{ name: "784 the last request counts: a later message of a person or of the gateway ends the advisor's, an earlier one does not", run: (m) => within(m, async (w) => {
		const s = w.session();
		w.propose();
		await s.turn(person("run init-deep"));
		strictEqual(await s.read(w.skill), undefined);
		for (const request of [person("run init-deep again"), delivery("run init-deep again"), kept("run init-deep again")]) {
			const kind = request.customType ?? request.role;
			// One at a time: each queued message has its own answer.
			await s.enter(runNow());
			strictEqual((await s.read(w.skill))?.block, true, kind);
			await s.enter(request);
			strictEqual(await s.read(w.skill), undefined, kind);
			// All at once: one answer to every queued message.
			await s.enter(request, runNow());
			strictEqual((await s.read(w.skill))?.block, true, `${kind} before Run now`);
			await s.enter(runNow(), request);
			strictEqual(await s.read(w.skill), undefined, `${kind} after Run now`);
		}
		strictEqual(w.record()?.lastRunSource, "explicit");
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
		const [a, b, c, d] = ["A", "B", "C", "D"].map((id) => w.session({ id }));
		strictEqual(await a!.read(w.skill), undefined);
		const late = w.waitingRead(b!, w.skill);
		await late.waiting;
		w.finish(w.repo, head, Date.now(), false);
		await a!.end();
		await a!.end({ aborted: true, willRetry: true, messages: [] });
		strictEqual(w.lock()?.session, "A");
		await a!.end({ aborted: true, messages: [] });
		strictEqual(await late.done, undefined);
		strictEqual(w.lock()?.session, "B");
		const later = w.waitingRead(c!, w.skill);
		await later.waiting;
		await b!.end({ messages: [{ role: "assistant", stopReason: "error" }, { role: "toolResult" }] });
		strictEqual(await later.done, undefined);
		strictEqual(w.lock()?.session, "C");
		const last = w.waitingRead(d!, w.skill);
		await last.waiting;
		await c!.shutdown();
		strictEqual(await last.done, undefined);
		strictEqual(w.lock()?.session, "D");
	}) },
	{ name: "430 two waiting reads of one session share the claim it takes after the holder", run: (m) => within(m, async (w) => {
		const a = w.session({ id: "A" });
		const s = w.session({ id: "S", wait: { limitMs: 2_000 } });
		strictEqual(await a.read(w.skill), undefined);
		const first = w.waitingRead(s, w.skill);
		const second = w.waitingRead(s, w.skill);
		await Promise.all([first.waiting, second.waiting]);
		await a.end({ aborted: true, messages: [] });
		deepStrictEqual(await Promise.all([first.done, second.done]), [undefined, undefined]);
		strictEqual(w.lock()?.session, "S");
	}) },
	{ name: "430 a waiting read stops at its time limit or when its turn aborts, and never starts a run", run: (m) => within(m, async (w) => {
		const a = w.session();
		strictEqual(await a.read(w.skill), undefined);
		const timedOut = await w.session({ id: "B", wait: { limitMs: 40 } }).read(w.skill);
		strictEqual(timedOut?.block, true);
		ok(timedOut.reason!.includes("init-deep is still running in this repository (session unknown started it at"));
		ok(/started it at \d{4}-\d{2}-\d{2}T/.test(timedOut.reason!), String(timedOut.reason));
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
			strictEqual(await s.read(w.skill, { onWait: () => fail(`waited for a stale claim: ${id}`) }), undefined);
			strictEqual(w.lock()?.session, id);
			await s.shutdown();
			strictEqual(w.lock(), null);
		};
		await take({ pid: dead, token: "gone", session: "gone", startedAt: Date.now() }, "after-dead-process");
		await take({ pid: process.pid, token: "closed-session", session: "closed", startedAt: Date.now() }, "after-closed-session");
		await take("{", "after-broken-claim");
		await take({ token: "no-process", session: "unknown", startedAt: Date.now() }, "after-claim-without-process");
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
	{ name: "430 the holding session reads again during its run and gets its own result after the run", run: (m) => within(m, async (w) => {
		const head = w.git("rev-parse", "HEAD");
		const s = w.session({ id: "S", wait: { limitMs: 200 } });
		deepStrictEqual(await Promise.all([s.read(w.skill), s.read(w.skill)]), [undefined, undefined]);
		strictEqual(await s.read(w.skill), undefined);
		strictEqual(w.lock()?.session, "S");
		w.finish(w.repo, head);
		ok(handedOver(await s.read(w.skill), head));
		strictEqual(w.lock(), null);
	}) },
	{ name: "430 a read hands over at once when a holder that started before this session already wrote the result", run: (m) => within(m, async (w) => {
		const head = w.git("rev-parse", "HEAD");
		strictEqual(await w.session({ id: "A" }).read(w.skill), undefined);
		const startedAt = Date.now() - 60_000;
		const holder = w.lock();
		ok(holder !== null);
		w.writeLock({ ...holder, startedAt });
		w.finish(w.repo, head, startedAt + 1);
		ok(handedOver(await w.session({ id: "B", wait: { limitMs: 300 } }).read(w.skill), head));
		strictEqual(w.lock()?.session, "A");
	}) },
	{ name: "430 removing a claim that is already gone is no error, and a claim with another token stays", run: (m) => within(m, async (w) => {
		const release = m.state.releaseRunClaim;
		ok(typeof release === "function");
		release(w.lockPath, undefined);
		w.writeLock({ pid: process.ppid, token: "kept", session: "other", startedAt: Date.now() });
		release(w.lockPath, "another");
		strictEqual(w.lock()?.token, "kept");
		release(w.lockPath, "kept");
		strictEqual(w.lock(), null);
	}) },
	{ name: "430 an unreadable claim fails the read with its file error instead of spinning", run: (m) => within(m, async (w) => {
		w.writeLock({ pid: process.ppid, token: "other-process", session: "other", startedAt: Date.now() });
		chmodSync(w.lockPath, 0);
		try { await rejects(w.session({ id: "S" }).read(w.skill), (error: NodeJS.ErrnoException) => error.code === "EACCES"); }
		finally { chmodSync(w.lockPath, 0o600); }
	}) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the advisor still arms at the first real prompt of a top-level or forked session, once per session", run: (m) => within(m, async (w) => {
		const top = w.session({ id: "top" });
		strictEqual(top.firstPrompt(), 1);
		strictEqual(top.firstPrompt(), 1);
		strictEqual(w.session({ id: "fork", header: { type: "session", parentSession: "fork-of-root" } }).firstPrompt(), 1);
	}) },
	{ name: "every before_agent_start handler of the advisor is preview-safe", run: (m) => within(m, async (w) => {
		const { previewSafe } = w.session();
		ok(previewSafe.length > 0);
		deepStrictEqual(previewSafe, previewSafe.map(() => true));
	}) },
	{ name: "a read of another file or by another tool takes no claim and writes no record, and the end of such a turn is no error", run: (m) => within(m, async (w) => {
		const s = w.session({ id: "S" });
		strictEqual(await s.read(join(w.skills, "other", "SKILL.md")), undefined);
		strictEqual(await s.read(join(w.skills, "init-deep", "README.md")), undefined);
		strictEqual(await s.read(w.skill, { toolName: "write" }), undefined);
		await s.end();
		strictEqual(w.record(), null);
		strictEqual(w.lock(), null);
	}) },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the advisor's own files", run: ({ targets }) => deepStrictEqual(targets, [COMPONENT, CONSTANTS, RUNTIME, STATE]) },
];

const PATCH = patchFile("omo", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+      registerInitDeepRunClaim(pi, ctx, dependencies.runClaim ?? defaultRunClaim)", lines: 1 },
	{ file: PATCH, anchor: "+          if (isTaskChildSession(pi, eventCtx)) return", lines: 1 },
	{ file: PATCH, anchor: "+function isTaskChildSession(" },
	{ file: PATCH, anchor: "+function registerInitDeepRunClaim(" },
	{ file: PATCH, anchor: "+function isSkillRead(" },
	{ file: PATCH, anchor: "+function finishedRun(" },
	{ file: PATCH, anchor: "+function runClaimIsStale(" },
	{ file: PATCH, anchor: "+export const INIT_DEEP_SKILL_PATH =", lines: 1 },
	{ file: PATCH, anchor: "+function isOwnerRequest(" },
	{ file: PATCH, anchor: "+        customType: RUN_MESSAGE_TYPE,", lines: 1 },
	{ file: PATCH, anchor: "+export function writeInitDeepRun(" },
	{ file: PATCH, anchor: "+export function tryTakeRunClaim(" },
	{ file: PATCH, anchor: "+export function readRunClaim(" },
	{ file: PATCH, anchor: "+export function releaseRunClaim(" },
];
const swap = (name: string, from: string, to: string): MutationOperator => ({ name, pattern: new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => to });
// apply-patch checks hunk line counts, so each named mutant rewrites part of one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	swap("claim-unregistered", "registerInitDeepRunClaim(pi, ctx, dependencies.runClaim ?? defaultRunClaim)", "void dependencies.runClaim"),
	swap("child-check-dropped", "if (isTaskChildSession(pi, eventCtx)) return", "if (false) return"),
	swap("role-check-dropped", "if (readSessionRole(pi) !== undefined) return true", "if (false) return true"),
	swap("spawned-check-dropped", "header[\"spawnedBy\"] !== undefined", "false"),
	swap("run-now-ignored", "message[\"customType\"] === RUN_MESSAGE_TYPE) advisorRequest = true", "message[\"customType\"] === RUN_MESSAGE_TYPE) advisorRequest = false"),
	swap("message-seen-at-turn-start-only", "pi.on(\"message_start\", (rawPayload", "pi.on(\"before_agent_start\", (rawPayload"),
	swap("request-never-ends", "else if (isOwnerRequest(message)) advisorRequest = false", "else if (false) advisorRequest = false"),
	swap("any-message-ends-it", "else if (isOwnerRequest(message)) advisorRequest = false", "else advisorRequest = false"),
	swap("person-unheard", "if (message[\"role\"] === \"user\") return true", "if (false) return true"),
	swap("delivery-unheard", "message[\"customType\"] === SESSION_CONTROL_DELIVERY_TYPE || ", ""),
	swap("kept-input-unheard", " || message[\"customType\"] === \"held-input\"", ""),
	swap("sent-as-another-type", "customType: RUN_MESSAGE_TYPE,", "customType: \"omo-init-deep-advisor:proposed\","),
	swap("skill-path-loosened", "init-deep[\\\\/]SKILL\\.md$", "SKILL\\.md$"),
	swap("head-unchecked", "record.lastRunHead === head &&", "true &&"),
	swap("proposal-time-ignored", "record.lastRunAt >= record.lastProposedAt", "record.lastRunAt < record.lastProposedAt"),
	swap("source-swapped", "advisorRequest ? \"advisor\" : \"explicit\"", "\"explicit\""),
	swap("proposal-head-not-written", "lastProposedHead: head,", "lastProposedHead: null,"),
	swap("proposal-time-overwritten", "lastProposedAt: proposedAt || at,", "lastProposedAt: at,"),
	swap("claim-not-exclusive", "linkSync(tmp, path)", "writeFileSync(path, JSON.stringify(claim))"),
	swap("live-token-not-added", "liveRunTokens.add(claim.token)", "void claim.token"),
	swap("own-claim-not-shared", "if (held !== null && other?.[\"token\"] === held.token) break", "if (false) break"),
	swap("same-process-stale-ignored", "return typeof token !== \"string\" || !liveRunTokens.has(token)", "return false"),
	swap("dead-process-kept", "return !(isRecord(error) && error[\"code\"] === \"EPERM\")", "return false"),
	swap("waiting-result-ignored", "if (finished !== null) return { block: true, reason: handoverReason(finished) }", "if (false) return { block: true, reason: handoverReason(finished) }"),
	swap("holder-start-ignored", "if (typeof startedAt === \"number\") since = Math.min(since, startedAt)", "if (false) since = Math.min(since, startedAt)"),
	swap("abort-ignored", "if (signal?.aborted === true) {", "if (false) {"),
	swap("time-limit-ignored", "if (Date.now() >= deadline) {", "if (false) {"),
	swap("result-head-unchecked", "snapshot.commitSha === head && ", ""),
	swap("result-time-unchecked", " && snapshot.timestamp >= since", ""),
	swap("result-agents-unchecked", " && existsSync(join(root, \"AGENTS.md\"))", ""),
	swap("abort-release-dropped", " || rawPayload[\"aborted\"] === true", ""),
	swap("error-release-dropped", " || failed) release()", ") release()"),
	swap("retry-release-kept", " || rawPayload[\"willRetry\"] === true", ""),
	swap("result-release-dropped", "finishedRun(held.root, held.head, held.startedAt) !== null || ", ""),
	swap("shutdown-release-dropped", "pi.on(\"session_shutdown\", () => release())", "void release"),
	swap("release-token-unchecked", "if ((isRecord(current) ? current[\"token\"] : undefined) !== token) return", "if (false) return"),
	swap("read-error-swallowed", "    if (errorCode(error) === \"ENOENT\") return { kind: \"missing\" }", "    return { kind: \"missing\" }"),
];
