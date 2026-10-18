import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as launchd from "../../src/cli/launchd.ts";
import * as main from "../../src/cli/main.ts";
import { systemMigrateRunDeps } from "../../src/cli/migrate.ts";
import { probe as probeUpdate } from "../../src/update/cli.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { context, fakeSystem, GUARDS, legacyPlist, QA_ENV } from "./cli-launchd.guards.ts";

const modules = { launchd, main };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function tempHome(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-cli-launchd-"));
	dirs.push(dir);
	mkdirSync(join(dir, "Library", "LaunchAgents"), { recursive: true });
	return dir;
}

function plutilJson(path: string): Record<string, unknown> {
	const out = Bun.spawnSync(["plutil", "-convert", "json", "-o", "-", path]);
	expect(out.exitCode).toBe(0);
	return JSON.parse(out.stdout.toString()) as Record<string, unknown>;
}

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

test("bug 104: the real health calls of start/status, migrate-run and the update helper wait for a gateway that answers after 5.5 seconds", async () => {
	const slow = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async () => {
		await Bun.sleep(5_500);
		return Response.json({ ok: true, omo: "ready", voice: "off", busy: false });
	} });
	try {
		const home = tempHome();
		const [cli, migrateRun, updateProbe] = await Promise.all([
			launchd.systemDeps().health(`http://127.0.0.1:${slow.port}/api/health`),
			systemMigrateRunDeps({ HOME: home, ZIGMINI_HOME: join(home, "z"), ZGW_PORT: String(slow.port) }).health(),
			probeUpdate(slow.port!),
		]);
		expect(cli).toEqual({ status: 200, omo: "ready", voice: "off" });
		expect(migrateRun).toEqual({ status: 200, busy: false, omo: "ready" });
		// The update helper's probe (improvement 107 limit) asks health and the update status with the same 15 s limit.
		expect(updateProbe).toEqual({ status: 200, omo: "ready", version: null });
	} finally {
		slow.stop(true);
	}
}, 20_000);

// These tests run the real macOS plutil on purpose; Linux CI has none, and the local gates on macOS still run them.
test.if(process.platform === "darwin")("the generated plists pass plutil and launchd reads KeepAlive SuccessfulExit false, RunAtLoad and the throttle", () => {
	const home = tempHome();
	for (const name of launchd.RUN_SERVICES) {
		const path = join(home, `${name}.plist`);
		writeFileSync(path, launchd.plistXml(launchd.agentSpec(context(), name, { PATH: "/p & q" })));
		expect(Bun.spawnSync(["plutil", "-lint", path]).exitCode).toBe(0);
		const plist = plutilJson(path);
		expect(plist.Label).toBe(`com.zigmini.qa-9.${name}`);
		expect(plist.KeepAlive).toEqual({ SuccessfulExit: false });
		expect([plist.RunAtLoad, plist.ThrottleInterval]).toEqual([true, 10]);
		expect((plist.EnvironmentVariables as Record<string, string>).PATH).toBe("/p & q");
		expect(plist.StandardOutPath).toBe(`/z/logs/${name}.log`);
	}
});

test.if(process.platform === "darwin")("the real plist reader refuses an old-format plist from install.sh and leaves its bytes unchanged", async () => {
	const home = tempHome();
	const plist = join(home, "Library", "LaunchAgents", "com.zigmini.qa-9.gateway.plist");
	writeFileSync(plist, legacyPlist("/repo"));
	const before = createHash("sha256").update(readFileSync(plist)).digest("hex");
	const fake = fakeSystem();
	const deps = { ...launchd.systemDeps(), launchctl: fake.deps.launchctl, out: fake.deps.out, err: fake.deps.err };
	const ctx = { ...context(QA_ENV, "/repo"), userHome: home };
	expect(deps.readAgent(plist)).toEqual({ kind: "present", args: ["/bin/bash", "/repo/start.sh"] });
	expect(await launchd.startCommand(deps, ctx)).toBe(1);
	expect(fake.stderr).toContain("이 맥은 옛 실행 방식입니다. `zigmini migrate`를 쓰세요");
	expect(fake.calls).toEqual([]);
	expect(createHash("sha256").update(readFileSync(plist)).digest("hex")).toBe(before);
});

test("the real plist reader reads a missing file as missing", () => {
	const home = tempHome();
	expect(launchd.systemDeps().readAgent(join(home, "none.plist"))).toEqual({ kind: "missing" });
});

test.if(process.platform === "darwin")("the real plist reader reads a broken plist as unreadable", () => {
	const home = tempHome();
	const broken = join(home, "broken.plist");
	writeFileSync(broken, "<plist><dict><key>ProgramArguments</key>");
	expect(launchd.systemDeps().readAgent(broken)).toEqual({ kind: "present", args: null });
});

test("the system context resolves the package root, bun and the runtime paths from the environment", () => {
	const ctx = launchd.systemContext({ HOME: "/u", ZIGMINI_HOME: "/z", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-9" });
	expect(ctx.packageRoot).toBe(join(import.meta.dir, "../.."));
	expect(ctx.bunPath).toBe(process.execPath);
	expect([ctx.userHome, ctx.paths.home, ctx.paths.launchdPrefix]).toEqual(["/u", "/z", "com.zigmini.qa-9"]);
	expect(ctx.paths).toEqual(runtimePaths({ HOME: "/u", ZIGMINI_HOME: "/z", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-9" }));
});

test("the health probe reads omo and voice and treats a closed port as no answer", async () => {
	const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ ok: true, omo: "ready", voice: "off" }) });
	try {
		expect(await launchd.systemDeps().health(`http://127.0.0.1:${server.port}/api/health`)).toEqual({ status: 200, omo: "ready", voice: "off" });
	} finally {
		server.stop(true);
	}
	const closed = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("x") });
	const port = closed.port;
	closed.stop(true);
	expect(await launchd.systemDeps().health(`http://127.0.0.1:${port}/api/health`)).toBeNull();
});

test("the real command probe reads a live command line and the real signal ignores a process that is gone", async () => {
	const sleeper = Bun.spawn(["sleep", "31"]);
	try {
		expect(launchd.systemDeps().command(sleeper.pid)).toBe("sleep 31");
		launchd.systemDeps().signal(sleeper.pid, "SIGKILL");
		expect(await sleeper.exited).not.toBe(0);
		expect(launchd.systemDeps().command(sleeper.pid)).toBeNull();
		expect(() => launchd.systemDeps().signal(sleeper.pid, "SIGTERM")).not.toThrow();
	} finally {
		sleeper.kill();
	}
});

test("the real children probe lists the direct children of a process", async () => {
	const parent = Bun.spawn(["sh", "-c", "sleep 30 & echo $!; wait"], { stdout: "pipe" });
	try {
		const reader = parent.stdout.getReader();
		const child = Number(new TextDecoder().decode((await reader.read()).value).trim());
		expect(launchd.systemDeps().children(parent.pid)).toEqual([child]);
		expect(launchd.systemDeps().children(child)).toEqual([]);
		process.kill(child);
	} finally {
		parent.kill();
		await parent.exited;
	}
});

test("the CLI binary rejects an unknown service argument with exit code 2 and the help", () => {
	const out = Bun.spawnSync(["bun", join(import.meta.dir, "../../src/cli/main.ts"), "stop", "--force"], { env: { ...process.env, HOME: tempHome(), ZIGMINI_HOME: "/nonexistent-qa" } });
	expect(out.exitCode).toBe(2);
	expect(out.stderr.toString()).toContain("잘못된 인자: stop --force");
	expect(out.stderr.toString()).toContain("restart [gateway|bridge]");
});
