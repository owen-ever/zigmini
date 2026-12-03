import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { guardDirs } from "../../src/security/git-guard.ts";
import { freePort, startHarness, within, type Harness } from "./harness.ts";

// Bug 499, end to end on the native engine: an isolated bridge (git guard extension and session hooks) and a work session
// (the context src/work.ts opens) that starts category children with a scripted model. A category child runs on the task
// host (execution_mode process), as in production; omo.json task.default_execution_mode "in-process" keeps it in the engine
// process for the unchanged case. Before the fix the task host dropped the guard environment (the daemon allowlist of
// host-daemon-env.js), so the child's git used the repository's own hooks and its commit and push of a baseline value
// went through with no pass or denial record. After the fix the session hook (the second layer) checks them.

const MODEL = new URL("../fixtures/git-guard-subagent-model.ts", import.meta.url).pathname;
const TERM = "zz-guard-e2e-child-499";
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
	GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
type Task = { readonly task_id: string; readonly status: string; readonly execution_mode?: string; readonly final_response?: string };

function tasks(event: OmoEvent): Task[] {
	const text = JSON.stringify(event);
	if (!text.includes("omo.task.updated")) return [];
	const found: Task[] = [];
	JSON.parse(text, (_key, value) => {
		if (value && typeof value === "object" && typeof value.task_id === "string" && typeof value.status === "string") found.push(value);
		return value;
	});
	return found;
}

/** The records of one kind in the guard state (a pass is named by its content key, a denial `<at>-<id>.json`). */
const records = (dir: string) => existsSync(dir) ? readdirSync(dir).filter((name) => !name.startsWith(".")).length : 0;

/** A repository whose staged file.txt holds `content`; a commit with --no-verify and no guard environment made its first commit. */
function repository(root: string, name: string, content: string): { readonly path: string; git(...args: string[]): string } {
	const path = join(root, name);
	mkdirSync(path);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: path, env: { PATH: process.env.PATH, HOME: root, ...GIT_ENV }, encoding: "utf8" });
	git("init", "-q", "-b", "dev");
	// The task host gets no GIT_AUTHOR_* names (the engine's daemon allowlist), so the child's git takes them from the repository.
	git("config", "user.name", "t");
	git("config", "user.email", "t@example.invalid");
	writeFileSync(join(path, "README.md"), "fixture\n");
	git("add", ".");
	git("commit", "-q", "--no-verify", "-m", "init");
	writeFileSync(join(path, "file.txt"), content);
	git("add", "file.txt");
	return { path, git };
}

/** A connection to the bridge that keeps every event, and a run of the child task one prompt starts. */
async function connect(h: Harness) {
	const events: OmoEvent[] = [];
	const waiters: { readonly pred: (task: Task) => boolean; readonly resolve: (task: Task) => void }[] = [];
	const ready = Promise.withResolvers<void>();
	const client = new OmoClient(h.url, h.token, {
		onEvent: (event) => {
			events.push(event);
			for (const waiter of [...waiters]) {
				const hit = tasks(event).find(waiter.pred);
				if (hit) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(hit); }
			}
		},
		onStatus: (status) => { if (status === "ready") ready.resolve(); },
	});
	client.start();
	await within(ready.promise, "connection ready", 30_000);
	/** The first task update from event `from` on that `pred` takes. */
	const update = (label: string, from: number, pred: (task: Task) => boolean) => {
		const hit = events.slice(from).flatMap(tasks).find(pred);
		return hit ? Promise.resolve(hit) : within(new Promise<Task>((resolve) => waiters.push({ pred, resolve })), label, 120_000);
	};
	const child = async (sessionId: string, action: string, repo: string): Promise<Task> => {
		const from = events.length;
		const known = new Set(events.flatMap(tasks).map((task) => task.task_id));
		await client.command("prompt", { sessionId, message: `GG499_PARENT ${action} ${repo}` });
		const first = await update(`${action} child started`, from, (task) => !known.has(task.task_id));
		const done = await update(`${action} child finished`, from, (task) => task.task_id === first.task_id && ["completed", "failed", "cancelled"].includes(task.status));
		const mode = events.slice(from).flatMap(tasks).find((task) => task.task_id === first.task_id && task.execution_mode !== undefined)?.execution_mode;
		return { ...done, execution_mode: done.execution_mode ?? mode };
	};
	const open = async (name: string) => (await client.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, `${name}.jsonl`), cwd: h.workDir, kind: "worker", permissionPreset: "full-access", retain_on_disconnect: true,
		auto_title: false, context: { zgw_role: "work", zgw_work: "499a499a-0000-4000-8000-000000000499", zgw_conv: "main" },
	})).sessionId;
	return { child, open, stop: () => client.stop() };
}

/**
 * The isolated gateway, its baseline in its own home (`secrets/security-baseline.json`, where an installed gateway keeps it),
 * not in ZGW_SECURITY_BASELINE_FILE: a task host gets no such name, and its scan finds the baseline by the guard's home.
 */
async function harness(mode: "process" | "in-process") {
	const h = await startHarness({ modelFixture: MODEL, omoConfig: { categories: { quick: { model: "fake/fake-1" } }, task: { default_execution_mode: mode } },
		inheritedEnv: { ...process.env, ...GIT_ENV, ZGW_PORT: String(freePort()) } });
	const baseline = join(h.home, "secrets", "security-baseline.json");
	mkdirSync(join(h.home, "secrets"), { recursive: true, mode: 0o700 });
	writeFileSync(baseline, JSON.stringify({ schemaVersion: 1, baselineId: "e2e", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
		user: "fixture-owner", allow: [], exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
	chmodSync(baseline, 0o600);
	return h;
}

const head = (repo: { git(...args: string[]): string }) => repo.git("log", "--format=%s", "-n", "1").trim();
const seen = (task: Task) => ({ mode: task.execution_mode, response: task.final_response?.slice(0, 500) });

test("499 a work's task-host child: its commit and push of a finding are refused by the session hook, a clean commit passes", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-git-guard-499-"));
	let h: Harness | undefined;
	let stop = () => {};
	const evidence: Record<string, unknown> = {};
	try {
		h = await harness("process");
		const state = guardDirs(h.home).state;
		const denials = () => records(join(state, "denials")), passes = () => records(join(state, "pass"));
		const c = await connect(h);
		stop = c.stop;
		const work = await c.open("gg499-work");
		const hooksLine = `HOOKS ${guardDirs(h.home).hooks} GUARD_ENV true`;
		// Every case runs and is recorded first, so a run before the fix shows all of them; the checks follow.

		// 1. The child commits a finding straight from an eval cell (Bun.$ with the child's own environment).
		const leak = repository(temp, "leak", `value ${TERM}\n`);
		const direct = await c.child(work, "direct", leak.path);
		evidence.direct = { ...seen(direct), head: head(leak), denials: denials() };
		// 2. A clean commit from the same kind of child passes and leaves a pass record.
		const clean = repository(temp, "clean", "value clean\n");
		const passesBefore = passes();
		const cleanRun = await c.child(work, "direct", clean.path);
		evidence.clean = { ...seen(cleanRun), head: head(clean), passes: passes() - passesBefore };
		// 3. The child commits a finding through tool.bash, the way a model usually commits.
		const leakBash = repository(temp, "leak-bash", `value ${TERM}\n`);
		const denialsBeforeBash = denials();
		const bash = await c.child(work, "bash", leakBash.path);
		evidence.bash = { ...seen(bash), head: head(leakBash), denials: denials() - denialsBeforeBash };
		// 4. Push: the child pushes a commit with a finding (made without the guard) to a bare remote.
		const remote = join(temp, "remote.git");
		execFileSync("git", ["init", "-q", "--bare", "-b", "dev", remote], { env: { PATH: process.env.PATH, ...GIT_ENV } });
		const pushed = repository(temp, "pushed", `value ${TERM}\n`);
		pushed.git("commit", "-q", "--no-verify", "-m", "leak");
		pushed.git("remote", "add", "origin", remote);
		const remoteRefs = () => execFileSync("git", ["--git-dir", remote, "for-each-ref", "--format=%(refname)", "refs/heads"],
			{ env: { PATH: process.env.PATH, ...GIT_ENV }, encoding: "utf8" }).trim();
		const denialsBeforePush = denials();
		const push = await c.child(work, "push", pushed.path);
		evidence.push = { ...seen(push), remoteRefs: remoteRefs(), denials: denials() - denialsBeforePush };
		console.log(`GG499_PROCESS_EVIDENCE ${JSON.stringify(evidence)}`);

		for (const task of [direct, cleanRun, bash, push]) {
			expect(task.execution_mode).toBe("process");
			expect(task.final_response).toContain(hooksLine);
		}
		expect(direct.final_response).toMatch(/EXIT [1-9]/);
		expect(direct.final_response).toContain("Git security check: commit refused");
		expect(evidence.direct).toMatchObject({ head: "init", denials: 1 });
		expect(cleanRun.final_response).toContain("EXIT 0");
		expect(evidence.clean).toMatchObject({ head: "gg499", passes: 1 });
		expect(bash.final_response).toContain("Git security check: commit refused");
		expect(evidence.bash).toMatchObject({ head: "init", denials: 1 });
		expect(push.final_response).toMatch(/EXIT [1-9]/);
		expect(push.final_response).toContain("Git security check: push refused");
		expect(evidence.push).toMatchObject({ remoteRefs: "", denials: 1 });
	} catch (error) {
		console.log(`GG499_PROCESS_FAILURE ${JSON.stringify(evidence)}`);
		throw error;
	} finally {
		stop();
		await h?.stop();
		rmSync(temp, { recursive: true, force: true });
	}
}, 300_000);

test("499 unchanged: a work's in-process child keeps the session hook in the engine process", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-git-guard-499-"));
	let h: Harness | undefined;
	let stop = () => {};
	const evidence: Record<string, unknown> = {};
	try {
		h = await harness("in-process");
		const c = await connect(h);
		stop = c.stop;
		// task.default_execution_mode "in-process": the child runs in the engine process, which always had the guard environment.
		const work = await c.open("gg499-inprocess");
		const leak = repository(temp, "leak", `value ${TERM}\n`);
		const inProcess = await c.child(work, "direct", leak.path);
		evidence.inProcess = { ...seen(inProcess), head: head(leak) };
		console.log(`GG499_UNCHANGED_EVIDENCE ${JSON.stringify(evidence)}`);
		expect(inProcess.execution_mode).toBe("in-process");
		expect(inProcess.final_response).toContain(`HOOKS ${guardDirs(h.home).hooks} GUARD_ENV true`);
		expect(inProcess.final_response).toMatch(/EXIT [1-9]/);
		expect(inProcess.final_response).toContain("Git security check: commit refused");
		expect(head(leak)).toBe("init");
	} catch (error) {
		console.log(`GG499_UNCHANGED_FAILURE ${JSON.stringify(evidence)}`);
		throw error;
	} finally {
		stop();
		await h?.stop();
		rmSync(temp, { recursive: true, force: true });
	}
}, 300_000);
