import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 406: after the owner's "proceed" main runs the same commit again through the bash tool. The guard extension's check
// before the command lets that commit reach git, and git's hook uses the approval up. Real extension, state, hook code and
// repositories. No security baseline exists here, so every check of content without an approval refuses ("unable").
export interface Modules {
	readonly guard: typeof import("../../src/security/git-guard.ts");
	readonly extension: typeof import("../../host/omo-bridge/git-guard.ts").default;
	readonly root: string;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/security/git-guard.ts", anchor: "\tprivate recent(file: string): boolean {" },
	{ file: "src/security/git-guard.ts", anchor: "\thasApproval(key: string, sessionFile: string | null): boolean {", lines: 1 },
	{ file: "host/omo-bridge/git-guard.ts", anchor: "const approvedForHook = (key: string, ctx: Context): boolean => {" },
	{ file: "host/omo-bridge/git-guard.ts", anchor: "|| approvedForHook(target.key, ctx)) continue;", lines: 1 },
];

const MAIN = "/s/main.jsonl";
const PROCEED = "Proceed this time";
const TEN_MINUTES = 10 * 60_000;
type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;

async function rig(m: Modules, run: (t: ReturnType<typeof rigParts>) => Promise<void>): Promise<void> {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-guard-approval-")));
	const home = join(temp, "home");
	const { hooks, state } = m.guard.guardDirs(home);
	const values: Record<string, string> = {
		ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: "9", ZGW_SECURITY_BASELINE_FILE: join(temp, "missing.json"),
		GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
		GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
	};
	// The bridge gives the engine process, and so every git it starts, the guard's environment.
	Object.assign(values, m.guard.guardEnv({}, hooks, state, m.root));
	const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
	Object.assign(process.env, values);
	const t = rigParts(m, temp, state);
	try { await run(t); }
	finally {
		for (const stop of t.stops) stop();
		for (const [key, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		rmSync(temp, { recursive: true, force: true });
	}
}

function rigParts(m: Modules, temp: string, stateDir: string) {
	const plain = m.guard.withoutGuardEnv(process.env) as NodeJS.ProcessEnv;
	const repo = join(temp, "repo");
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env: plain, encoding: "utf8" }).trim();
	const stage = (text: string) => { writeFileSync(join(repo, "file.txt"), text); git("add", "file.txt"); };
	mkdirSync(repo);
	git("init", "-q", "-b", "dev");
	writeFileSync(join(repo, "seed.txt"), "fixture\n");
	git("add", ".");
	git("commit", "-q", "-m", "init");
	stage("one\n");
	const state = new m.guard.GuardState(stateDir), stops: (() => void)[] = [];
	/** A session's guard extension. A work's card waits for its answer; the gateway keeps main's and brings the answer later. */
	const session = (role: "main" | "work", sessionFile: string | undefined) => {
		const handlers = new Map<string, Handler>(), cards: ((answer: string) => void)[] = [], rpc = new Map<string, (data: unknown) => unknown>();
		m.extension({
			sessionKind: role === "main" ? "interactive" : "worker",
			sessionContext: role === "main" ? { zgw_role: "main", zgw_conv: "main" } : { zgw_role: "work", zgw_work: "w1" },
			on: (name: string, handler: Handler) => { handlers.set(name, handler); },
			appendEntry: () => {}, rpc: { emit: () => {}, handle: (name: string, handler: (data: unknown) => unknown) => { rpc.set(name, handler); } },
		} as never);
		const ctx = { cwd: repo, sessionManager: { getSessionFile: () => sessionFile, getEntries: () => [] },
			ui: { select: async (title: string) => {
				if (role === "work") return new Promise<string>((resolve) => { cards.push(resolve); });
				const { held } = m.guard.takeHeldCard(m.guard.takeGuardAllow(title).title);
				cards.push((answer) => { rpc.get(m.guard.GIT_GUARD_ANSWER_RPC)!({ card: held!.card, answer, at: Date.now() }); });
				return undefined;
			} } };
		handlers.get("session_start")?.({}, ctx);
		stops.push(() => { handlers.get("session_shutdown")?.({}, ctx); });
		/** The bash tool's call of `command`: "runs" when the guard lets it reach git, else "refused". */
		const bash = async (command = "git commit -m x") =>
			await handlers.get("tool_call")!({ toolName: "bash", toolCallId: crypto.randomUUID(), input: { command } }, ctx) === undefined ? "runs" : "refused";
		/** Answers the newest card and lets the waiting guard act on it. */
		const answer = async (value: string) => { cards.at(-1)!(value); await new Promise<void>((resolve) => setImmediate(resolve)); };
		return { bash, answer, cards };
	};
	/** git's own hook for a commit or push of `sessionFile`: whether git goes on. */
	const hook = async (sessionFile: string | null, name = "pre-commit", args: readonly string[] = [], input = "") =>
		(await m.guard.runHook(name, args, input, { ...process.env, ...(sessionFile === null ? {} : { PI_SESSION_FILE: sessionFile }) }, repo, { packageRoot: m.root, lang: "en" })).code === 0;
	const key = () => m.guard.commitTarget(repo, false, plain).key;
	return { m, repo, git, stage, state, stateDir, stops, session, hook, key, plain };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "main's approved commit reaches git without a second card, git's hook uses the approval up, and the next one asks again", run: (m) => rig(m, async (t) => {
		const main = t.session("main", MAIN);
		strictEqual(await main.bash(), "refused");
		strictEqual(await main.bash(), "refused", "no approval before the answer");
		await main.answer(PROCEED);
		strictEqual(await main.bash(), "runs");
		strictEqual(await main.bash(), "runs", "the check itself uses nothing up");
		strictEqual(main.cards.length, 2);
		ok(await t.hook(MAIN), "the hook takes the approval");
		ok(!await t.hook(MAIN), "once");
		strictEqual(await main.bash(), "refused");
		strictEqual(main.cards.length, 3);
	}) },
	{ name: "an answer that is not a proceed approves nothing", run: (m) => rig(m, async (t) => {
		const main = t.session("main", MAIN);
		await main.bash();
		await main.answer("Fix and try again");
		strictEqual(await main.bash(), "refused");
		ok(!await t.hook(MAIN));
	}) },
	{ name: "a file changed after the card opened is asked about again, whether it changed before or after the answer", run: (m) => rig(m, async (t) => {
		const main = t.session("main", MAIN);
		await main.bash();
		t.stage("changed before the answer\n");
		await main.answer(PROCEED);
		strictEqual(await main.bash(), "refused");
		ok(!await t.hook(MAIN), "the hook refuses the changed content too");
		await main.answer(PROCEED);
		t.stage("changed after the answer\n");
		strictEqual(await main.bash(), "refused");
		ok(!await t.hook(MAIN));
	}) },
	{ name: "content that already passed, and a commit with nothing staged, reach git without a check as before", run: (m) => rig(m, async (t) => {
		const main = t.session("main", MAIN);
		t.state.recordPass(t.key());
		strictEqual(await main.bash(), "runs");
		t.git("reset", "-q");
		strictEqual(await main.bash(), "runs");
		strictEqual(main.cards.length, 0);
	}) },
	{ name: "only the same session's approval counts: not another session's, not engine git's", run: (m) => rig(m, async (t) => {
		t.state.approve(t.key(), "/s/other.jsonl");
		t.state.approve(t.key(), null);
		strictEqual(await t.session("main", MAIN).bash(), "refused");
		strictEqual(await t.session("main", undefined).bash(), "refused", "a session without a file has no approval of its own");
	}) },
	{ name: "an approval ten minutes old no longer counts", run: (m) => rig(m, async (t) => {
		new m.guard.GuardState(t.stateDir, () => Date.now() - TEN_MINUTES).approve(t.key(), MAIN);
		strictEqual(await t.session("main", MAIN).bash(), "refused");
		let now = 5_000;
		const state = new m.guard.GuardState(t.stateDir, () => now);
		state.approve("k", MAIN);
		now += TEN_MINUTES - 1;
		ok(state.hasApproval("k", MAIN));
		ok(!state.hasApproval("k", null));
		ok(!state.hasApproval("other", MAIN));
		now += 1;
		ok(!state.hasApproval("k", MAIN));
	}) },
	{ name: "where git would run without the guard's hook an approval does not open the check", run: (m) => rig(m, async (t) => {
		t.state.approve(t.key(), MAIN);
		const main = t.session("main", MAIN);
		strictEqual(await main.bash(), "runs");
		process.env[m.guard.GUARD_ENV_STATE] = "/elsewhere";
		strictEqual(await main.bash(), "refused");
	}) },
	{ name: "a work still asks inside its call, also with an unused approval of its session", run: (m) => rig(m, async (t) => {
		t.state.approve(t.key(), "/s/work.jsonl");
		const work = t.session("work", "/s/work.jsonl");
		const asked = Promise.withResolvers<void>();
		const push = work.cards.push.bind(work.cards);
		work.cards.push = (card) => { asked.resolve(); return push(card); };
		const call = work.bash();
		await Promise.race([asked.promise, call]);
		strictEqual(work.cards.length, 1);
		await work.answer("Fix and try again");
		strictEqual(await call, "refused");
	}) },
	{ name: "a push approval counts once for the commits its card showed; changed commits are refused", run: (m) => rig(m, async (t) => {
		t.git("commit", "-q", "-m", "one");
		const line = () => `refs/heads/dev ${t.git("rev-parse", "HEAD")} refs/heads/dev ${"0".repeat(40)}\n`;
		const pushed = () => t.hook(MAIN, "pre-push", ["origin", "/nowhere"], line());
		const key = m.guard.pushTarget(t.repo, "origin", m.guard.parsePushInput(line()), t.plain).key;
		ok(!await pushed());
		deepStrictEqual(t.state.claimDenials(0, MAIN).map((denial) => [denial.mode, denial.key]), [["push", key]]);
		t.state.approve(key, MAIN);
		t.stage("two\n");
		t.git("commit", "-q", "--amend", "-m", "changed");
		ok(!await pushed(), "the changed commit is not the approved content");
		t.git("reset", "-q", "--soft", "HEAD@{1}");
		ok(await pushed());
		ok(!await pushed(), "once");
	}) },
];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	guard: await import(join(src, "security/git-guard.ts")),
	extension: (await import(join(root, "host/omo-bridge/git-guard.ts"))).default,
	root,
});
