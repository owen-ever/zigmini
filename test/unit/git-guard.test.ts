import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as guard from "../../src/security/git-guard.ts";
import * as scan from "../../src/cli/scan.ts";
import * as repoScan from "../../src/security/repo-scan.ts";
import { writeVoiceSetting } from "../../src/voice-setting.ts";
import { Store } from "../../src/store.ts";
import { SecurityBaseline } from "../../src/security-baseline.ts";
import { ruleKind } from "../../src/security-check.ts";
import gitGuardExtension from "../../host/omo-bridge/git-guard.ts";
import { GUARDS } from "./git-guard.guards.ts";

for (const g of GUARDS) test(`git guard guard: ${g.name}`, () => g.run({ guard, scan, repo: repoScan }));

// Work 4e1eada5: each refusal, pass, failed check and way around reproduced with real git commands, the real scan CLI
// and the real session hooks, in temporary repositories and a temporary install home.

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-term-4e1e";
let temp = "";
let home = "";
let hooks = "";
let state = "";
let baseEnv: NodeJS.ProcessEnv = {};

function baseline(path: string): void {
	writeFileSync(path, JSON.stringify({ schemaVersion: 1, baselineId: "fixture", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
		user: "fixture-owner", allow: [], exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
	chmodSync(path, 0o600);
}

beforeAll(() => {
	temp = mkdtempSync(join(tmpdir(), "zgw-git-guard-"));
	home = join(temp, "home");
	mkdirSync(join(home, "data"), { recursive: true });
	baseline(join(temp, "baseline.json"));
	({ hooks, state } = guard.guardDirs(home));
	guard.writeGuardHooks(hooks, process.execPath, join(ROOT, "host", "git-guard", "hook.ts"));
	baseEnv = {
		PATH: process.env.PATH, HOME: process.env.HOME, USER: process.env.USER, LOGNAME: process.env.LOGNAME, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8",
		ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: "9", ZGW_SECURITY_BASELINE_FILE: join(temp, "baseline.json"),
		ZGW_REPO_SECURITY_CHECK_FILE: join(home, "data", "repo-security-check"),
		GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
		GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
	};
});
afterAll(() => { rmSync(temp, { recursive: true, force: true }); });

const guarded = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({ ...baseEnv, ...guard.guardEnv({}, hooks, state, ROOT), ...extra });
const run = (cwd: string, args: string[], env: NodeJS.ProcessEnv) => spawnSync("git", args, { cwd, env, encoding: "utf8" });
const plainGit = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: baseEnv, encoding: "utf8" }).trim();

let counter = 0;
function repo(withOwnHooks = true): string {
	const dir = join(temp, `repo-${counter++}`);
	mkdirSync(dir);
	plainGit(dir, "init", "-q", "-b", "dev");
	writeFileSync(join(dir, "README.md"), "fixture\n");
	plainGit(dir, "add", ".");
	plainGit(dir, "commit", "-q", "-m", "init");
	if (withOwnHooks) {
		mkdirSync(join(dir, ".githooks"));
		writeFileSync(join(dir, ".githooks", "pre-commit"), "#!/bin/sh\necho own > \"$(git rev-parse --show-toplevel)/.own-pre-commit\"\n", { mode: 0o755 });
		writeFileSync(join(dir, ".githooks", "pre-push"), "#!/bin/sh\ncat > \"$(git rev-parse --show-toplevel)/.own-pre-push\"\n", { mode: 0o755 });
		plainGit(dir, "config", "core.hooksPath", ".githooks");
	}
	return dir;
}

test("a clean commit passes the guard hook and the repository's own pre-commit hook still runs", () => {
	const dir = repo();
	writeFileSync(join(dir, "a.txt"), "clean\n");
	plainGit(dir, "add", "a.txt");
	const result = run(dir, ["commit", "-q", "-m", "clean"], guarded());
	expect(result.status).toBe(0);
	expect(existsSync(join(dir, ".own-pre-commit"))).toBe(true);
}, 30_000);

test("a commit with a baseline value is refused with rule, location and count, never the value", () => {
	const dir = repo();
	writeFileSync(join(dir, "leak.txt"), `line\nvalue ${TERM}\n`);
	plainGit(dir, "add", "leak.txt");
	const result = run(dir, ["commit", "-q", "-m", "leak"], guarded());
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("Git security check: commit refused");
	expect(result.stderr).toContain("leak.txt:2");
	expect(result.stderr).not.toContain(TERM);
	expect(plainGit(dir, "log", "--format=%s", "-n", "1")).toBe("init");
	expect(existsSync(join(dir, ".own-pre-commit"))).toBe(false);
}, 30_000);

test("bug 832: code whose property is named like a server is committed and pushed; the same name in a string is refused", () => {
	const dir = repo(), remote = join(temp, `remote-${counter++}.git`), local = ["lo", "cal"].join(""), name = `after.${local}`;
	plainGit(temp, "init", "-q", "--bare", remote);
	plainGit(dir, "remote", "add", "origin", remote);
	plainGit(dir, "push", "-q", "origin", "dev");
	writeFileSync(join(dir, "a.ts"), `if (${name} !== before.${local}) stop();\n`);
	writeFileSync(join(dir, "b.py"), `import threading\nstore = threading.${local}()\n`);
	plainGit(dir, "add", "a.ts", "b.py");
	expect(run(dir, ["commit", "-q", "-m", "code"], guarded())).toMatchObject({ status: 0 });
	expect(run(dir, ["push", "-q", "origin", "dev"], guarded())).toMatchObject({ status: 0 });
	expect(plainGit(remote, "rev-parse", "dev")).toBe(plainGit(dir, "rev-parse", "dev"));
	writeFileSync(join(dir, "a.ts"), `stop();\nopen("http://${name}/");\n`);
	plainGit(dir, "add", "a.ts");
	const refused = run(dir, ["commit", "-q", "-m", "address"], guarded());
	expect(refused.status).not.toBe(0);
	expect(refused.stderr).toContain("Findings by rule: internal-host 1 (1)");
	expect(refused.stderr).toContain("a.ts:2");
}, 30_000);

test("commit -a is checked with the content it really records", () => {
	const dir = repo();
	writeFileSync(join(dir, "README.md"), `fixture ${TERM}\n`);
	const result = run(dir, ["commit", "-q", "-a", "-m", "all"], guarded());
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("README.md:1");
}, 30_000);

test("the output check switch off lets the commit pass (scan exit 4)", () => {
	const dir = repo();
	writeVoiceSetting(join(home, "data", "repo-security-check"), false);
	try {
		writeFileSync(join(dir, "leak.txt"), `${TERM}\n`);
		plainGit(dir, "add", "leak.txt");
		expect(run(dir, ["commit", "-q", "-m", "off"], guarded()).status).toBe(0);
	} finally { writeVoiceSetting(join(home, "data", "repo-security-check"), true); }
}, 30_000);

test("a scan that cannot run (no baseline, exit 3) refuses the commit as a failed check", () => {
	const dir = repo();
	writeFileSync(join(dir, "a.txt"), "clean\n");
	plainGit(dir, "add", "a.txt");
	const result = run(dir, ["commit", "-q", "-m", "x"], guarded({ ZGW_SECURITY_BASELINE_FILE: join(temp, "missing.json") }));
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("Git security check: check failed");
	expect(result.stderr).toContain("Reason: baseline_missing");
}, 30_000);

test("bug 381: a failed baseline revision check names the scan's own reason on the card and in the guard's denial record", async () => {
	// The gateway answers the revision check with 500, so the real scan CLI ends with exit 3 (baseline_probe_failed).
	const gateway = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("unavailable", { status: 500 }) });
	try {
		const dir = repo();
		writeFileSync(join(dir, "a.txt"), "clean\n");
		plainGit(dir, "add", "a.txt");
		const since = Date.now();
		const child = Bun.spawn(["git", "commit", "-q", "-m", "x"], { cwd: dir, env: guarded({ ZGW_PORT: String(gateway.port) }), stdout: "pipe", stderr: "pipe" });
		const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
		expect(code).not.toBe(0);
		expect(stderr).toContain("Git security check: check failed");
		expect(stderr).toContain("Reason: baseline_probe_failed");
		const denial = new guard.GuardState(state).claimDenials(since, null).find((d) => d.repoName === basename(dir));
		expect(denial?.outcome).toEqual({ kind: "unable", reason: "baseline_probe_failed" });
		expect(guard.guardCard(denial!, "ko").text).toContain("원인: baseline_probe_failed");
	} finally { await gateway.stop(true); }
}, 30_000);

test("a push is refused when a middle commit added a value that the next commit removed", () => {
	const dir = repo();
	const remote = join(temp, `remote-${counter++}.git`);
	plainGit(temp, "init", "-q", "--bare", remote);
	plainGit(dir, "remote", "add", "origin", remote);
	plainGit(dir, "push", "-q", "origin", "dev");
	writeFileSync(join(dir, "note.txt"), `${TERM}\n`);
	plainGit(dir, "add", "note.txt");
	plainGit(dir, "commit", "-q", "--no-verify", "-m", "add");
	writeFileSync(join(dir, "note.txt"), "removed\n");
	plainGit(dir, "commit", "-q", "--no-verify", "-am", "remove");
	const result = run(dir, ["push", "-q", "origin", "dev"], guarded());
	expect(result.status).not.toBe(0);
	expect(result.stderr).toContain("Git security check: push refused");
	expect(result.stderr).toContain("note.txt:1");
	expect(plainGit(dir, "ls-remote", "origin", "refs/heads/dev")).not.toContain(plainGit(dir, "rev-parse", "HEAD"));
}, 30_000);

test("a clean push passes and the repository's own pre-push hook gets the same input", () => {
	const dir = repo();
	const remote = join(temp, `remote-${counter++}.git`);
	plainGit(temp, "init", "-q", "--bare", remote);
	plainGit(dir, "remote", "add", "origin", remote);
	writeFileSync(join(dir, "b.txt"), "clean\n");
	plainGit(dir, "add", "b.txt");
	plainGit(dir, "commit", "-q", "--no-verify", "-m", "b");
	const result = run(dir, ["push", "-q", "origin", "dev"], guarded());
	expect(result.status).toBe(0);
	expect(readFileSync(join(dir, ".own-pre-push"), "utf8")).toContain(`refs/heads/dev ${plainGit(dir, "rev-parse", "HEAD")}`);
}, 30_000);

test("content that already passed is not scanned again by the hook (one check per content)", () => {
	const dir = repo(false);
	writeFileSync(join(dir, "leak.txt"), `${TERM}\n`);
	plainGit(dir, "add", "leak.txt");
	const target = guard.commitTarget(dir, false, baseEnv);
	new guard.GuardState(state).recordPass(target.key);
	expect(run(dir, ["commit", "-q", "-m", "cached"], guarded()).status).toBe(0);
}, 30_000);

test("a one-time approval lets exactly one hook run through", async () => {
	const dir = repo(false);
	writeFileSync(join(dir, "leak.txt"), `${TERM}\n`);
	plainGit(dir, "add", "leak.txt");
	const target = guard.commitTarget(dir, false, baseEnv);
	new guard.GuardState(state).approve(target.key, null);
	const deps = { packageRoot: ROOT, lang: "en" as const };
	expect((await guard.runHook("pre-commit", [], "", guarded(), dir, deps)).code).toBe(0);
	expect((await guard.runHook("pre-commit", [], "", guarded(), dir, deps)).code).toBe(1);
}, 30_000);

test("the stall limit ends a scan with no progress; steady progress outlives it; the total limit still ends it", async () => {
	const stalled = await guard.runGuardScan(["/bin/sh", "-c", "sleep 30"], { cwd: temp, env: baseEnv, stallMs: 300, totalMs: 20_000 });
	expect(stalled).toEqual({ kind: "unable", reason: "stalled" });
	const steady = await guard.runGuardScan(["/bin/sh", "-c", "for i in 1 2 3 4 5 6; do echo SCAN_PROGRESS $i/6 >&2; sleep 0.2; done"],
		{ cwd: temp, env: baseEnv, stallMs: 600, totalMs: 20_000 });
	expect(steady).toEqual({ kind: "pass" });
	const endless = await guard.runGuardScan(["/bin/sh", "-c", "while true; do echo SCAN_PROGRESS 1/2 >&2; sleep 0.1; done"],
		{ cwd: temp, env: baseEnv, stallMs: 600, totalMs: 1_000 });
	expect(endless).toEqual({ kind: "unable", reason: "total_timeout" });
}, 30_000);

test("the real scan CLI reports progress lines for the staged scope", () => {
	const dir = repo(false);
	writeFileSync(join(dir, "a.txt"), "clean\n");
	plainGit(dir, "add", "a.txt");
	const result = spawnSync(guard.scanCommand(ROOT, dir, ["--scope", "staged"])[0]!, guard.scanCommand(ROOT, dir, ["--scope", "staged"]).slice(1), { cwd: dir, env: baseEnv, encoding: "utf8" });
	expect(result.status).toBe(0);
	expect(result.stderr).toContain("SCAN_PROGRESS 0/1");
	expect(result.stderr).toContain("SCAN_PROGRESS 1/1");
}, 30_000);

/** Set the fixture env keys (and `extra`) on the live process.env and restore exactly those keys; never replace the process.env object. */
async function withBaseEnv(body: () => Promise<void>, extra: NodeJS.ProcessEnv = {}): Promise<void> {
	const values = { ...baseEnv, ...extra };
	const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
	const apply = (values: Record<string, string | undefined>) => {
		for (const [key, value] of Object.entries(values)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	};
	apply(values);
	try { await body(); }
	finally { apply(previous); }
}

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;
function extension(role: "main" | "work", answer: string | undefined, sessionFile?: string) {
	const handlers = new Map<string, Handler>();
	const asked: string[] = [];
	const entries: Record<string, unknown>[] = [];
	let onAsk: (title: string) => void = () => {};
	const rpc = new Map<string, (data: unknown) => unknown>();
	const previous = { ZIGMINI_HOME: process.env.ZIGMINI_HOME, ZGW_HOME: process.env.ZGW_HOME };
	process.env.ZIGMINI_HOME = home;
	process.env.ZGW_HOME = home;
	gitGuardExtension({
		sessionKind: role === "main" ? "interactive" : "worker",
		sessionContext: role === "main" ? { zgw_role: "main", zgw_conv: "main" } : { zgw_role: "work", zgw_work: "w1" },
		on: (name: string, handler: Handler) => { handlers.set(name, handler); },
		appendEntry: (customType: string, data: unknown) => { entries.push({ id: `e${entries.length}`, type: "custom", customType, data }); },
		rpc: { emit: () => {}, handle: (name: string, handler: (data: unknown) => unknown) => { rpc.set(name, handler); } },
	} as never);
	Object.assign(process.env, previous);
	for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key];
	const ctx = (cwd: string) => ({ cwd, sessionManager: { getSessionFile: () => sessionFile, getEntries: () => entries },
		ui: { select: async (title: string) => { asked.push(title); onAsk(title); return answer; } } });
	/** Resolves with the next card title; rejects after a bounded wait. */
	const nextAsk = (ms: number) => new Promise<string>((done, fail) => {
		const timer = setTimeout(() => fail(new Error("no card within the wait")), ms);
		onAsk = (title) => { clearTimeout(timer); onAsk = () => {}; done(title); };
	});
	return { handlers, asked, rpc, entries, ctx, nextAsk };
}

function leakRepo(): string {
	const dir = repo(false);
	writeFileSync(join(dir, "leak.txt"), `${TERM}\n`);
	plainGit(dir, "add", "leak.txt");
	return dir;
}

test("PreToolUse refuses a way around the guard before git runs", async () => {
	const ext = extension("work", undefined);
	const result = await ext.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "t1", input: { command: "git commit --no-verify -m x" } }, ext.ctx(temp));
	expect(result).toEqual({ block: true, reason: "GIT_GUARD_BYPASS no_verify" });
	expect(ext.asked).toEqual([]);
});

test("bug 397: PreToolUse lets an eval cell that only reads the hooks path run, refuses an override, and reads the cell in its language", async () => {
	const ext = extension("work", undefined);
	const call = (code: string, language?: string) => ext.handlers.get("tool_call")!({ toolName: "eval", toolCallId: "e1", input: { code, language } }, ext.ctx(temp));
	const read = "await Bun.$`git worktree add -b docs/x ../w origin/dev`;\nconst hooks = (await Bun.$`git -C ../w config --get core.hooksPath`.text()).trim();";
	expect(await call(read, "js")).toBeUndefined();
	expect(await call("await Bun.$`git -c core.hooksPath=/dev/null commit -m x`", "js")).toEqual({ block: true, reason: "GIT_GUARD_BYPASS hooks_path_override" });
	expect(await call("# core.hooksPath\nprint(1)", "py")).toBeUndefined();
	expect(await call("# core.hooksPath\nprint(1)", "js")).toEqual({ block: true, reason: "GIT_GUARD_BYPASS hooks_path_override" });
	expect(ext.asked).toEqual([]);
});

test("PreToolUse scans a work commit: refusal shows the card, a proceed answer approves once for the hook", async () => {
	const dir = repo(false);
	writeFileSync(join(dir, "leak.txt"), `${TERM}\n`);
	plainGit(dir, "add", "leak.txt");
	await withBaseEnv(async () => {
		const refusing = extension("work", "Fix and try again");
		const blocked = await refusing.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "t2", input: { command: "git commit -m leak" } }, refusing.ctx(dir)) as { block: boolean; reason: string };
		expect(blocked.block).toBe(true);
		expect(blocked.reason).toStartWith("GIT_GUARD_BLOCKED commit");
		expect(blocked.reason).not.toContain(TERM);
		expect(refusing.asked[0]?.split("\n")[0]).toBe("Git security check: commit refused");
		const approving = extension("work", "Proceed this time", "/s/w1.jsonl");
		expect(await approving.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "t3", input: { command: "git commit -m leak" } }, approving.ctx(dir))).toBeUndefined();
		expect(run(dir, ["commit", "-q", "-m", "approved"], guarded({ PI_SESSION_FILE: "/s/other.jsonl" })).status).not.toBe(0);
		expect(run(dir, ["commit", "-q", "-m", "approved"], guarded({ PI_SESSION_FILE: "/s/w1.jsonl" })).status).toBe(0);
	});
}, 60_000);

test("bug 756: a notice to main that cannot even be addressed is logged and leaves no unhandled rejection", async () => {
	const dir = repo(false);
	writeFileSync(join(dir, "a.txt"), "clean\n");
	plainGit(dir, "add", "a.txt");
	const unhandled: unknown[] = [];
	const onUnhandled = (error: unknown) => { unhandled.push(error); settle("unhandled"); };
	let settle: (line: string) => void = () => {};
	const settled = new Promise<string>((done) => { settle = done; });
	const log = console.error;
	console.error = (line: unknown) => { if (String(line).startsWith("git guard: main notice failed")) settle(String(line)); else log(line); };
	process.on("unhandledRejection", onUnhandled);
	try {
		// The scan has no baseline, so the check fails, and this home has no bridge token to send the notice with.
		await withBaseEnv(async () => {
			const work = extension("work", "Fix and try again", "/s/w1.jsonl");
			work.entries.push({ type: "message", message: { role: "user", content: `ZGW_WORK_COMMAND ${JSON.stringify({ version: 1, work_id: "w1", command_id: "c1", command_seq: 1, kind: "start", payload: {} })}` } });
			await work.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "t4", input: { command: "git commit -m clean" } }, work.ctx(dir));
			expect(await settled).toContain("git guard: main notice failed: ENOENT");
		}, { ZGW_SECURITY_BASELINE_FILE: join(temp, "missing.json") });
		expect(unhandled).toEqual([]);
	} finally {
		process.off("unhandledRejection", onUnhandled);
		console.error = log;
	}
}, 60_000);

// Work 5e22b96e: the card shows the found text, and "allow and proceed" keeps its values in the allow list (the gateway's
// part, store and baseline export, runs here for real; the hub's part has its own guards). Found values are built at run time.
const CREDENTIAL = ["Fixture", "Value", "01"].join("");
const KINDS = [
	{ rule: "private-list", value: TERM, line: (v: string) => `note ${v}` },
	{ rule: "credential-assignment", value: CREDENTIAL, line: (v: string) => `${["pass", "word"].join("")} = "${v}"` },
	{ rule: "email", value: ["dev", "corp-fixture.io"].join("@"), line: (v: string) => `mail ${v}` },
	{ rule: "ipv4", value: ["10", "20", "30", "40"].join("."), line: (v: string) => `host ${v}` },
] as const;

test("the real scan CLI reveals the found values, their lines and whether they can be allowed only with --reveal", () => {
	const dir = repo(false);
	writeFileSync(join(dir, "a.txt"), `one\nvalue ${TERM}\nthree\n`);
	plainGit(dir, "add", "a.txt");
	const rows = (args: string[]) => {
		const command = [process.execPath, join(ROOT, "src", "cli", "main.ts"), "scan", dir, "--scope", "staged", "--json", ...args];
		const result = spawnSync(command[0]!, command.slice(1), { cwd: dir, env: baseEnv, encoding: "utf8" });
		expect(result.status).toBe(1);
		return result.stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Record<string, unknown>);
	};
	const column = "value ".length;
	expect(rows(["--reveal"]).find((row) => row.type === "finding")).toEqual({ type: "finding", rule: "private-list", file: "a.txt", line: 2, values: [TERM],
		allowable: true, excerpt: { first: 1, lines: ["one", `value ${TERM}`, "three"], marks: [{ line: 2, start: column, end: column + TERM.length }] } });
	const plain = JSON.stringify(rows([]));
	expect(plain).not.toContain(TERM);
	expect(plain).not.toContain("values");
}, 30_000);

test("work 5e22b96e: a value allowed on one file's card passes in another file and repository until it is deleted, for each kind of finding", async () => {
	const store = new Store(join(temp, "allow-store"));
	const gateway = new SecurityBaseline(store, { secrets: join(temp, "allow-secrets"), gatewayVersion: "0.0.0-fixture" }, { home: "/var/empty/fixture-owner", user: "fixture-owner" });
	gateway.addTerm(TERM);
	const exported = { ZGW_SECURITY_BASELINE_FILE: join(temp, "allow-secrets", "security-baseline.json") };
	try {
		for (const kind of KINDS) {
			const session = `/s/allow-${kind.rule}.jsonl`;
			const first = repo(false);
			writeFileSync(join(first, "a.txt"), `before\n${kind.line(kind.value)}\nafter\n`);
			plainGit(first, "add", "a.txt");
			const work = extension("work", "Allow and proceed", session);
			await withBaseEnv(async () => {
				expect(await work.handlers.get("tool_call")!({ toolName: "bash", toolCallId: `allow-${kind.rule}`, input: { command: "git commit -m a" } }, work.ctx(first))).toBeUndefined();
			}, exported);
			const { title, allow } = guard.takeGuardAllow(work.asked[0]!);
			const line = kind.line(kind.value);
			const column = line.indexOf(kind.value);
			expect(title).toContain(`+ 2 | ${line}\n${" ".repeat("+ 2 | ".length + column)}${"^".repeat(kind.value.length)}\n`);
			expect(title).toContain(`**a.txt:2** · ${kind.rule}`);
			expect(allow).toEqual({ option: "Allow and proceed", values: [{ value: kind.value, rule: kind.rule }] });
			// The gateway's answer path: keep the card's values for the repository check and export the baseline (src/main.ts).
			const kept = store.addSecurityRepoValues(allow!.values.map(({ value, rule }) => ({ value, ...ruleKind(rule) })), { client: "web", deviceId: null }, "git-guard:test");
			expect(kept.changed).toBe(1);
			gateway.export();
			expect(run(first, ["commit", "-q", "-m", "a"], guarded({ ...exported, PI_SESSION_FILE: session })).status).toBe(0);
			const other = repo(false);
			writeFileSync(join(other, "elsewhere.md"), `# other\n\n- ${kind.line(kind.value)}\n`);
			plainGit(other, "add", "elsewhere.md");
			expect(run(other, ["commit", "-q", "-m", "b"], guarded({ ...exported, PI_SESSION_FILE: "/s/another.jsonl" })).status).toBe(0);
			const entry = store.securityAllowedValues().values.find((value) => value.value === kind.value)!;
			store.deleteSecurityAllowedValues(store.securityAllowedValues().revision, entry.id);
			gateway.export();
			writeFileSync(join(other, "again.md"), `${kind.line(kind.value)}\n`);
			plainGit(other, "add", "again.md");
			const refused = run(other, ["commit", "-q", "-m", "c"], guarded({ ...exported, PI_SESSION_FILE: "/s/another.jsonl" }));
			expect(refused.status).not.toBe(0);
			expect(refused.stderr).toContain(`${kind.rule} again.md:1`);
			expect(refused.stderr).not.toContain(kind.value);
		}
	} finally { store.close(); }
}, 120_000);

test("main is refused at once; the answer the gateway brings later approves the commit once, for main's session", async () => {
	const dir = repo(false);
	writeFileSync(join(dir, "leak.txt"), `${TERM}\n`);
	plainGit(dir, "add", "leak.txt");
	await withBaseEnv(async () => {
		// The gateway keeps the card and ends the dialog without a choice.
		const main = extension("main", undefined, "/s/main-t4.jsonl");
		new guard.GuardState(state).claimDenials(0, null);
		main.handlers.get("session_start")!({}, main.ctx(dir));
		try {
			const blocked = await main.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "t4", input: { command: "git commit -m leak" } }, main.ctx(dir)) as { block: boolean; reason: string };
			expect(blocked.block).toBe(true);
			expect(blocked.reason).toContain("The user answers in the inbox card");
			const { held } = guard.takeHeldCard(guard.takeGuardAllow(main.asked[0]!).title);
			expect(held).toMatchObject({ mode: "commit", engine: false, proceed: "Proceed this time", replaces: [] });
			const commit = (sessionFile: string) => run(dir, ["commit", "-q", "-m", "approved"], guarded({ PI_SESSION_FILE: sessionFile })).status;
			expect(commit("/s/main-t4.jsonl")).not.toBe(0);
			main.rpc.get(guard.GIT_GUARD_ANSWER_RPC)!({ card: held!.card, answer: "Proceed this time", at: Date.now() });
			expect(commit("/s/other.jsonl")).not.toBe(0);
			expect(commit("/s/main-t4.jsonl")).toBe(0);
		} finally { main.handlers.get("session_shutdown")!({}, main.ctx(dir)); }
	});
}, 60_000);

test("a refusal by the session hook (push, eval scripts) becomes the same card through the tool result", async () => {
	const ext = extension("work", "Fix and try again", "/s/w5.jsonl");
	await ext.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "t5", input: { command: "git push" } }, ext.ctx(temp));
	new guard.GuardState(state).recordDenial({ key: "push-key", mode: "push", repoName: "r", outcome: { kind: "found", total: 1, byRule: { "private-term": 1 }, locations: [] }, at: Date.now(), sessionFile: "/s/w5.jsonl" });
	const result = await ext.handlers.get("tool_result")!({ toolName: "bash", toolCallId: "t5", content: [{ type: "text", text: "error: failed to push" }] }, ext.ctx(temp)) as { content: { text: string }[] };
	expect(ext.asked[0]?.split("\n")[0]).toBe("Git security check: push refused");
	expect(result.content[1]?.text).toContain("GIT_GUARD_BLOCKED push");
});

// Bug 399: denials and approvals belong to the session whose git caused them (PI_SESSION_FILE, which the engine's bash
// tool and eval kernels put into their children), or to no session (git the engine process runs itself).

test("the hook records the caller's session file: a bash child, an eval Bun.$ child, and engine git without a session", async () => {
	const since = Date.now();
	const dir = leakRepo();
	expect(run(dir, ["commit", "-q", "-m", "bash"], guarded({ PI_SESSION_FILE: "/s/bash.jsonl" })).status).not.toBe(0);
	const fromEval = await Bun.$`git commit -q -m eval`.cwd(dir).env(guarded({ PI_SESSION_FILE: "/s/eval.jsonl" }) as Record<string, string>).nothrow().quiet();
	expect(fromEval.exitCode).not.toBe(0);
	expect(run(dir, ["commit", "-q", "-m", "engine"], guarded()).status).not.toBe(0);
	const shared = new guard.GuardState(state);
	const repoName = dir.split("/").pop() ?? "";
	for (const owner of ["/s/bash.jsonl", "/s/eval.jsonl"]) {
		const claimed = shared.claimDenials(since, owner);
		expect(claimed.map((d) => [d.sessionFile, d.repoName])).toEqual([[owner, repoName]]);
	}
	const engine = shared.claimDenials(since, null).filter((d) => d.repoName === repoName);
	expect(engine.map((d) => d.sessionFile)).toEqual([null]);
}, 60_000);

test("two work sessions with open calls: only the session whose git was refused gets the card; engine git goes to neither", async () => {
	const dir = leakRepo();
	const a = extension("work", "Fix and try again", "/s/work-a.jsonl");
	const b = extension("work", "Fix and try again", "/s/work-b.jsonl");
	await a.handlers.get("tool_call")!({ toolName: "eval", toolCallId: "a1", input: { code: "await Bun.sleep(1)" } }, a.ctx(dir));
	await b.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "b1", input: { command: "git push" } }, b.ctx(dir));
	expect(run(dir, ["commit", "-q", "-m", "b"], guarded({ PI_SESSION_FILE: "/s/work-b.jsonl" })).status).not.toBe(0);
	expect(run(dir, ["commit", "-q", "-m", "engine"], guarded()).status).not.toBe(0);
	const outputA = await a.handlers.get("tool_result")!({ toolName: "eval", toolCallId: "a1", content: [{ type: "text", text: "done" }] }, a.ctx(dir));
	expect(outputA).toBeUndefined();
	expect(a.asked).toEqual([]);
	const outputB = await b.handlers.get("tool_result")!({ toolName: "bash", toolCallId: "b1", content: [{ type: "text", text: "refused" }] }, b.ctx(dir)) as { content: { text: string }[] };
	expect(b.asked.map((title) => title.split("\n")[0])).toEqual(["Git security check: commit refused"]);
	expect(outputB.content[1]?.text).toContain("GIT_GUARD_BLOCKED commit");
	const repoName = dir.split("/").pop();
	expect(new guard.GuardState(state).claimDenials(0, null).filter((d) => d.repoName === repoName).length).toBe(1);
}, 60_000);

test("main shows engine git's sessionless denial without a tool call, and its proceed answer approves engine git only", async () => {
	const dir = leakRepo();
	const shared = new guard.GuardState(state);
	shared.claimDenials(0, null);
	const main = extension("main", undefined, "/s/main.jsonl");
	const ctx = main.ctx(dir);
	await main.handlers.get("session_start")!({}, ctx);
	try {
		const card = main.nextAsk(10_000);
		expect(run(dir, ["commit", "-q", "-m", "engine"], guarded()).status).not.toBe(0);
		const title = await card;
		expect(title.split("\n")[0]).toBe("Git security check: commit refused");
		expect(title).toContain(`Repository: ${dir.split("/").pop()}`);
		const { held } = guard.takeHeldCard(guard.takeGuardAllow(title).title);
		expect(held?.engine).toBe(true);
		main.rpc.get(guard.GIT_GUARD_ANSWER_RPC)!({ card: held!.card, answer: "Proceed this time", at: Date.now() });
		expect(run(dir, ["commit", "-q", "-m", "main"], guarded({ PI_SESSION_FILE: "/s/main.jsonl" })).status).not.toBe(0);
		expect(run(dir, ["commit", "-q", "-m", "engine again"], guarded()).status).toBe(0);
	} finally { await main.handlers.get("session_shutdown")!({}, ctx); }
}, 60_000);

test("main drops stale engine denials (left by the old code, or older than 10 minutes) without a card and still shows a fresh one (bug 399)", async () => {
	const shared = new guard.GuardState(state);
	shared.claimDenials(0, null);
	const outcome = { kind: "unable" as const, reason: "stalled" };
	// A denial the code before bug 399 wrote and nobody claimed: no sessionFile field, written 11 minutes ago.
	shared.recordDenial({ key: "old", mode: "commit", repoName: "legacy", outcome, at: Date.now() - 11 * 60_000 } as never);
	shared.recordDenial({ key: "fresh", mode: "commit", repoName: "fresh", outcome, at: Date.now(), sessionFile: null });
	const main = extension("main", "Fix and try again", "/s/main.jsonl");
	const ctx = main.ctx(temp);
	const card = main.nextAsk(10_000);
	await main.handlers.get("session_start")!({}, ctx);
	try {
		expect(await card).toContain("Repository: fresh");
		await new Promise((done) => setImmediate(done));
		expect(main.asked.length).toBe(1);
		expect(shared.claimDenials(0, null)).toEqual([]);
	} finally { await main.handlers.get("session_shutdown")!({}, ctx); }
}, 60_000);
