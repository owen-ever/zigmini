import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as guard from "../../src/security/git-guard.ts";
import gitGuardExtension from "../../host/omo-bridge/git-guard.ts";

// Improvement 398: git commit and git push in the engine's memory store skip the git security guard; every other
// repository is checked as before, also one that only looks like the memory store (a name, a symbolic link, a worktree,
// a ".." path). Real git, the real session hooks and the real scan CLI, in a temporary install home and user home.

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-memory-398";
let temp = "";
let home = "";
let hooks = "";
let state = "";
let memoryRoot = "";
let baseEnv: NodeJS.ProcessEnv = {};

beforeAll(() => {
	temp = mkdtempSync(join(tmpdir(), "zgw-git-guard-memory-"));
	home = join(temp, "gateway");
	mkdirSync(join(home, "data"), { recursive: true });
	// The engine's default memory root for this user home: <HOME>/.omo/memory (omo-ai memory-core).
	memoryRoot = join(temp, "user", ".omo", "memory");
	mkdirSync(join(memoryRoot, "agents"), { recursive: true });
	const baseline = join(temp, "baseline.json");
	writeFileSync(baseline, JSON.stringify({ schemaVersion: 1, baselineId: "fixture", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
		user: "fixture-owner", allow: [], exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
	chmodSync(baseline, 0o600);
	({ hooks, state } = guard.guardDirs(home));
	guard.writeGuardHooks(hooks, process.execPath, join(ROOT, "host", "git-guard", "hook.ts"));
	baseEnv = {
		PATH: process.env.PATH, HOME: process.env.HOME, USER: process.env.USER, LOGNAME: process.env.LOGNAME, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8",
		ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: "9", ZGW_SECURITY_BASELINE_FILE: baseline,
		ZGW_REPO_SECURITY_CHECK_FILE: join(home, "data", "repo-security-check"),
		GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
		GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
	};
});
afterAll(() => { rmSync(temp, { recursive: true, force: true }); });

/** The engine's environment as the bridge builds it: the guard hooks plus the memory root of that engine. */
const engineEnv = (root: string | null = memoryRoot): NodeJS.ProcessEnv => ({ ...baseEnv, ...guard.guardEnv({}, hooks, state, ROOT, root) });
const run = (cwd: string, args: string[], env: NodeJS.ProcessEnv) => spawnSync("git", args, { cwd, env, encoding: "utf8" });
const plainGit = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: baseEnv, encoding: "utf8" }).trim();

let counter = 0;
function repoAt(dir: string): string {
	mkdirSync(dir, { recursive: true });
	plainGit(dir, "init", "-q", "-b", "dev");
	writeFileSync(join(dir, "README.md"), "fixture\n");
	plainGit(dir, "add", ".");
	plainGit(dir, "commit", "-q", "-m", "init");
	return dir;
}
const memoryRepo = () => repoAt(join(memoryRoot, "agents", `agent-${counter++}`, "repo"));
const ordinaryRepo = () => repoAt(join(temp, "projects", `repo-${counter++}`));
function stageLeak(dir: string, file = "notes.md"): void {
	writeFileSync(join(dir, file), `fact ${TERM}\n`);
	plainGit(dir, "add", file);
}
function bareRemote(dir: string): void {
	const remote = join(temp, `remote-${counter++}.git`);
	plainGit(temp, "init", "-q", "--bare", remote);
	plainGit(dir, "remote", "add", "origin", remote);
}
const lastSubject = (dir: string) => plainGit(dir, "log", "--format=%s", "-n", "1");

test("a commit with a baseline value in the engine memory store passes the session hook", () => {
	const dir = memoryRepo();
	stageLeak(dir);
	const result = run(dir, ["commit", "-q", "-m", "chore(facts): extract 1 facts"], engineEnv());
	expect(result.stderr).not.toContain("Git security check");
	expect(result.status).toBe(0);
	expect(lastSubject(dir)).toBe("chore(facts): extract 1 facts");
}, 30_000);

test("a push of a value from the engine memory store passes the session hook", () => {
	const dir = memoryRepo();
	bareRemote(dir);
	stageLeak(dir);
	plainGit(dir, "commit", "-q", "--no-verify", "-m", "fact");
	const result = run(dir, ["push", "-q", "origin", "dev"], engineEnv());
	expect(result.stderr).not.toContain("Git security check");
	expect(result.status).toBe(0);
	expect(plainGit(dir, "ls-remote", "origin", "refs/heads/dev")).toContain(plainGit(dir, "rev-parse", "HEAD"));
}, 30_000);

test("the same value in an ordinary repository is still refused for commit and push", () => {
	const dir = ordinaryRepo();
	bareRemote(dir);
	stageLeak(dir);
	const commit = run(dir, ["commit", "-q", "-m", "leak"], engineEnv());
	expect(commit.status).not.toBe(0);
	expect(commit.stderr).toContain("Git security check: commit refused");
	expect(lastSubject(dir)).toBe("init");
	plainGit(dir, "commit", "-q", "--no-verify", "-m", "leak");
	const push = run(dir, ["push", "-q", "origin", "dev"], engineEnv());
	expect(push.status).not.toBe(0);
	expect(push.stderr).toContain("Git security check: push refused");
}, 30_000);

test("a symbolic link inside the memory root to an ordinary repository gets no exemption", () => {
	const target = ordinaryRepo();
	const link = join(memoryRoot, "agents", `linked-${counter++}`);
	symlinkSync(target, link);
	stageLeak(target);
	const result = run(link, ["commit", "-q", "-m", "leak"], engineEnv());
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("Git security check: commit refused");
}, 30_000);

test("a worktree of an ordinary repository placed inside the memory root gets no exemption", () => {
	const source = ordinaryRepo();
	const tree = join(memoryRoot, "agents", `worktree-${counter++}`, "repo");
	mkdirSync(join(tree, ".."), { recursive: true });
	plainGit(source, "worktree", "add", "-q", "-b", "side", tree);
	stageLeak(tree);
	const result = run(tree, ["commit", "-q", "-m", "leak"], engineEnv());
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("Git security check: commit refused");
}, 30_000);

test("a repository that only copies the memory path's name, or reaches it through '..', gets no exemption", () => {
	const lookalike = repoAt(join(temp, "elsewhere", ".omo", "memory", "agents", "a", "repo"));
	stageLeak(lookalike);
	expect(run(lookalike, ["commit", "-q", "-m", "leak"], engineEnv()).status).not.toBe(0);
	const sibling = repoAt(`${memoryRoot}-other/agents/a/repo`);
	stageLeak(sibling);
	expect(run(sibling, ["commit", "-q", "-m", "leak"], engineEnv()).status).not.toBe(0);
	const outside = ordinaryRepo();
	stageLeak(outside);
	const dotted = join(memoryRoot, "agents", "..", "..", "..", "..", "projects", outside.split("/").pop()!);
	const result = run(dotted, ["commit", "-q", "-m", "leak"], engineEnv());
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("Git security check: commit refused");
}, 30_000);

test("with no memory root (unknown engine root) the memory store is checked as before", () => {
	const dir = memoryRepo();
	stageLeak(dir);
	const result = run(dir, ["commit", "-q", "-m", "leak"], engineEnv(null));
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("Git security check: commit refused");
}, 30_000);

test("the repository's own hook still runs in the memory store, and no denial is written", () => {
	const dir = memoryRepo();
	mkdirSync(join(dir, ".githooks"));
	writeFileSync(join(dir, ".githooks", "pre-commit"), "#!/bin/sh\necho own > \"$(git rev-parse --show-toplevel)/.own-pre-commit\"\n", { mode: 0o755 });
	plainGit(dir, "config", "core.hooksPath", ".githooks");
	stageLeak(dir);
	const before = existsSync(join(state, "denials")) ? readdirSync(join(state, "denials")).length : 0;
	expect(run(dir, ["commit", "-q", "-m", "fact"], engineEnv()).status).toBe(0);
	expect(existsSync(join(dir, ".own-pre-commit"))).toBe(true);
	const after = existsSync(join(state, "denials")) ? readdirSync(join(state, "denials")).length : 0;
	expect(after).toBe(before);
}, 30_000);

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;
/** The extension inside an engine whose environment carries `env` (the bridge's guard env and memory root). */
async function inEngine(env: NodeJS.ProcessEnv, body: (call: (command: string, cwd: string) => Promise<unknown>, asked: string[]) => Promise<void>): Promise<void> {
	const keys = [...new Set([...Object.keys(env), guard.GUARD_ENV_MEMORY])];
	const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
	const apply = (values: Record<string, string | undefined>) => {
		for (const key of keys) {
			if (values[key] === undefined) delete process.env[key];
			else process.env[key] = values[key];
		}
	};
	apply(env);
	try {
		const handlers = new Map<string, Handler>();
		const asked: string[] = [];
		gitGuardExtension({
			sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "w1" },
			on: (name: string, handler: Handler) => { handlers.set(name, handler); },
			appendEntry: () => {}, rpc: { emit: () => {} }, sendMessage: () => {},
		} as never);
		const ctx = (cwd: string) => ({ cwd, sessionManager: { getSessionFile: () => undefined, getEntries: () => [] },
			ui: { select: async (title: string) => { asked.push(title); return "Fix and try again"; } } });
		let id = 0;
		await body((command, cwd) => Promise.resolve(handlers.get("tool_call")!({ toolName: "bash", toolCallId: `m${id++}`, input: { command } }, ctx(cwd))), asked);
	} finally { apply(previous); }
}

test("PreToolUse lets a memory store commit through without a card and still scans an ordinary commit", async () => {
	const memory = memoryRepo();
	stageLeak(memory);
	const ordinary = ordinaryRepo();
	stageLeak(ordinary);
	await inEngine(engineEnv(), async (call, asked) => {
		expect(await call("git commit -m fact", memory)).toBeUndefined();
		expect(asked).toEqual([]);
		const blocked = await call("git commit -m leak", ordinary) as { block: boolean; reason: string };
		expect(blocked.block).toBe(true);
		expect(blocked.reason).toStartWith("GIT_GUARD_BLOCKED commit");
		expect(asked[0]?.split("\n")[0]).toBe("Git security check: commit refused");
		// Ways around the hook stay refused in the memory store too.
		expect(await call("git commit --no-verify -m fact", memory)).toEqual({ block: true, reason: "GIT_GUARD_BYPASS no_verify" });
	});
}, 60_000);
