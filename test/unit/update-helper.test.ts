import { expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as consent from "../../src/consent/consent.ts";
import * as text from "../../src/server-text.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import * as cli from "../../src/update/cli.ts";
import * as helper from "../../src/update/helper.ts";
import * as installList from "../../src/update/install-list.ts";
import * as request from "../../src/update/request.ts";
import * as state from "../../src/update/state.ts";
import * as strategy from "../../src/update/strategy.ts";
import * as target from "../../src/update/target.ts";
import * as web from "../../web/update.js";
import { GUARDS } from "./update-helper.guards.ts";

setLanguage("ko");

const modules = { request, helper, installList, state, strategy, target, cli, consent, text };
const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`update-helper guard: ${guard.name}`, () => guard.run(modules));

function temp(): string {
	return mkdtempSync(join(tmpdir(), "zgw-update-test-"));
}

test("the helper keeps the running package with the real `bun pm pack` on a PATH without node or npm", async () => {
	const home = temp();
	try {
		const root = join(home, "pkg");
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "package.json"), JSON.stringify({ name: "zigmini", version: "1.0.0", files: ["src/"] }));
		writeFileSync(join(root, "src", "main.ts"), "export {};\n");
		mkdirSync(join(home, "omo"));
		symlinkSync("5.1.30-zgw", join(home, "omo", "current"));
		const noTools = join(home, "empty-path");
		mkdirSync(noTools);
		const result = await helper.runHelper(
			{ id: "u1", from: "1.0.0", to: "1.0.1", source: "zigmini@1.0.1", noticeChanged: false, engineChanged: false, backup: join(home, "b.sqlite"), origin: "cli", requestedAt: "x" },
			{
				home, packageRoot: root, bunPath: process.execPath, bunInstall: join(home, "bun"), registry: null, dataDir: join(home, "data"), omoCurrent: join(home, "omo", "current"),
				run: async (args, cwd, env) => args[1] === "pm" ? await cli.runCommand(args, cwd, { ...env, PATH: noTools }) : { code: 1, stdout: "", stderr: "stop here" },
				prepare: async () => {}, restart: async () => null, stop: async () => {}, start: async () => null, renewSupervisor: async () => null, probe: async () => null,
				strategy: { name: "test", run: async () => null }, sleep: async () => {}, now: () => 0, readyWaitMs: 0,
			},
		);
		const prev = join(home, "update", "prev-1.0.0.tgz");
		expect(existsSync(prev)).toBe(true);
		expect(target.tarEntry(prev, "package/src/main.ts")).toBe("export {};\n");
		expect(JSON.parse(target.tarEntry(prev, "package/package.json")!).version).toBe("1.0.0");
		expect(target.tarEntry(prev, "package/missing.json")).toBeNull();
		expect(result.ok).toBe(false);
		expect(result.message).toContain("Installing the new version failed: stop here");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("the updater job is one-shot (no KeepAlive) and runs this package's helper command; the services keep KeepAlive", () => {
	const ctx: launchd.LaunchdContext = { packageRoot: "/pkg", bunPath: "/bin/bun", paths: runtimePaths({ ZIGMINI_HOME: "/h", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-23" }, () => false),
		env: {}, userHome: "/u", uid: 501 };
	const spec = launchd.updaterSpec(ctx, { ZIGMINI_UPDATE_SOURCE: "/q/n1.tgz" });
	expect(spec.label).toBe("com.zigmini.qa-23.updater");
	expect(spec.args).toEqual(["/bin/bun", "/pkg/src/cli/main.ts", "_update-helper"]);
	expect(spec.env.ZIGMINI_UPDATE_SOURCE).toBe("/q/n1.tgz");
	expect(launchd.plistXml(spec)).not.toContain("KeepAlive");
	expect(launchd.plistXml(launchd.agentSpec(ctx, "gateway", {}))).toContain("<key>KeepAlive</key>");
	expect(launchd.ownership({ kind: "present", args: spec.args }, ctx, "updater")).toBe("ours");
});

test("launchUpdater boots out a previous run, writes the plist and bootstraps it", async () => {
	const calls: string[] = [];
	const written: Record<string, string> = {};
	const deps = { launchctl: (args: readonly string[]) => { calls.push(args.join(" ")); return { code: 0, stdout: args[0] === "print" ? "state = not running" : "", stderr: "" }; },
		readAgent: () => ({ kind: "missing" as const }), readText: () => null, writeText: (path: string, text: string) => { written[path] = text; }, remove: () => {}, mkdir: () => {},
		health: async () => null, alive: () => false, children: () => [], running: () => [], command: () => null, signal: () => {}, sleep: async () => {}, now: () => 0, out: () => {}, err: () => {} };
	const ctx: launchd.LaunchdContext = { packageRoot: "/pkg", bunPath: "/bin/bun", paths: runtimePaths({ ZIGMINI_HOME: "/h", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-23" }, () => false),
		env: {}, userHome: "/u", uid: 501 };
	expect(await launchd.launchUpdater(deps, ctx)).toBeNull();
	// First whose plist the services and the updater are registered from, then the updater's own state.
	expect(calls).toEqual([...["bridge", "gateway", "updater", "updater"].map((name) => `print gui/501/com.zigmini.qa-23.${name}`), "bootout gui/501/com.zigmini.qa-23.updater", "bootstrap gui/501 /u/Library/LaunchAgents/com.zigmini.qa-23.updater.plist"]);
	expect(Object.keys(written)).toEqual(["/u/Library/LaunchAgents/com.zigmini.qa-23.updater.plist"]);
	const foreign = { ...deps, readAgent: () => ({ kind: "present" as const, args: ["/other/main.ts"] }) };
	expect(await launchd.launchUpdater(foreign, ctx)).toContain("com.zigmini.qa-23.updater.plist");
});

function fakeGateway(answers: { path: string; status: number; body: unknown }[]) {
	const sent: { path: string; body: unknown; timeout: number | boolean | undefined }[] = [];
	const fetcher = async (url: string, init?: BunFetchRequestInit) => {
		const path = new URL(url).pathname;
		sent.push({ path, body: init?.body ? JSON.parse(String(init.body)) : null, timeout: init?.timeout });
		const index = answers.findIndex((answer) => answer.path === path);
		if (index < 0) throw new Error("connection refused");
		const [answer] = answers.splice(index, 1);
		return Response.json(answer!.body, { status: answer!.status });
	};
	return { fetcher, sent };
}

function cliDeps(fetcher: (url: string, init?: RequestInit) => Promise<Response>, replies: string[]) {
	const out: string[] = [];
	let now = 0;
	return { out, deps: { webPort: 18460, fetch: fetcher, prompt: async () => replies.shift() ?? null, out: (t: string) => out.push(t), err: (t: string) => out.push(`ERR ${t}`),
		sleep: async (ms: number) => { now += ms; }, now: () => now } };
}

test("zigmini update asks for the new notice in the terminal, records it, retries and follows the helper to the result", async () => {
	const done = { id: "u9", from: "1.0.0", to: "1.0.1", phase: "done", at: "t", result: { ok: true, from: "1.0.0", to: "1.0.1", rolledBack: false, logPath: "/l", message: "1.0.1으로 업데이트했습니다", omo: "ready", finishedAt: "t" } };
	const gw = fakeGateway([
		{ path: "/api/update", status: 409, body: { ok: false, code: "consent_required", message: "m", notice: { version: 2, text: "새 안내문" } } },
		{ path: "/api/update/consent", status: 200, body: { ok: true } },
		{ path: "/api/update", status: 409, body: { ok: false, code: "schema_confirm", message: "m", lines: ["이 업데이트는 공유 스키마를 6→7로 올립니다."] } },
		{ path: "/api/update", status: 202, body: { ok: true, id: "u9", from: "1.0.0", to: "1.0.1" } },
		{ path: "/api/update/state", status: 200, body: { ...done, phase: "install", result: null } },
		{ path: "/api/update/state", status: 200, body: done },
	]);
	const { out, deps } = cliDeps(gw.fetcher, ["동의", "y"]);
	expect(await cli.updateCommand(["1.0.1"], deps)).toBe(0);
	expect(gw.sent.map((s) => s.path)).toEqual(["/api/update", "/api/update/consent", "/api/update", "/api/update", "/api/update/state", "/api/update/state"]);
	// Bug 1038: the gateway answers once it has the whole new package, which a slow line brings after more than Bun's six minutes.
	expect(gw.sent[0]!.timeout).toBe(false);
	expect(gw.sent[1]!.body).toEqual({ version: "1.0.1", noticeVersion: 2, answer: "동의" });
	expect(gw.sent[3]!.body).toEqual({ version: "1.0.1", force: false, confirmSchema: true, origin: "cli" });
	expect(out.join("")).toContain("새 안내문");
	expect(out.join("")).toContain("- 새 버전을 설치하는 중");
});

test("bug 983: zigmini update shows a new engine license, records the consent to that text and goes on; a refusal starts nothing", async () => {
	const refusal = { path: "/api/update", status: 409, body: { ok: false, code: "license_required", message: "까닭", license: { sha256: "s1", text: "새 라이선스" } } };
	const gw = fakeGateway([refusal, { path: "/api/update/consent", status: 200, body: { ok: true } }, { path: "/api/update", status: 409, body: { ok: false, code: "busy", message: "b" } }]);
	const { out, deps } = cliDeps(gw.fetcher, ["동의"]);
	expect(await cli.updateCommand(["1.0.1"], deps)).toBe(1);
	expect(gw.sent[1]!.body).toEqual({ version: "1.0.1", licenseSha256: "s1", answer: "동의" });
	expect(gw.sent.map((s) => s.path)).toEqual(["/api/update", "/api/update/consent", "/api/update"]);
	expect(out[0]).toContain("새 라이선스\n까닭");
	const declined = fakeGateway([refusal]);
	expect(await cli.updateCommand([], cliDeps(declined.fetcher, ["y"]).deps)).toBe(consent.EXIT_DECLINED);
	expect(declined.sent.map((s) => s.path)).toEqual(["/api/update"]);
});

test("zigmini update exits 3 on a declined notice, 1 on busy without --force, and 1 when the gateway is down", async () => {
	const declined = fakeGateway([{ path: "/api/update", status: 409, body: { ok: false, code: "consent_required", message: "m", notice: { version: 2, text: "t" } } }]);
	expect(await cli.updateCommand([], cliDeps(declined.fetcher, [""]).deps)).toBe(consent.EXIT_DECLINED);
	expect(declined.sent.map((s) => s.path)).toEqual(["/api/update"]);
	const busy = fakeGateway([{ path: "/api/update", status: 409, body: { ok: false, code: "busy", message: "진행 중인 턴이 끊깁니다" } }]);
	const busyRun = cliDeps(busy.fetcher, []);
	expect(await cli.updateCommand(["--force"], busyRun.deps)).toBe(1);
	expect(busy.sent[0]!.body).toEqual({ version: "latest", force: true, confirmSchema: false, origin: "cli" });
	const down = cliDeps(fakeGateway([]).fetcher, []);
	expect(await cli.updateCommand([], down.deps)).toBe(1);
	expect(down.out.join("")).toContain("http://127.0.0.1:18460");
	expect(cli.parseUpdateArgs(["1.0.1", "1.0.2"])).toBe("버전은 하나만 줍니다: 1.0.2");
	expect(cli.parseUpdateArgs(["--yes"])).toBe("알 수 없는 옵션: --yes");
});

test("zigmini update stops on waiting questions, names them and points to the inbox without --force advice", async () => {
	const message = "답을 기다리는 질문이 2개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.";
	const gw = fakeGateway([{ path: "/api/update", status: 409, body: { ok: false, code: "pending_questions", message, count: 2, titles: ["배포할까요?", "권한 요청: bash"] } }]);
	const run = cliDeps(gw.fetcher, []);
	expect(await cli.updateCommand(["--force"], run.deps)).toBe(1);
	expect(gw.sent.map((s) => s.path)).toEqual(["/api/update"]);
	expect(run.out).toEqual([`ERR ${message}\n- 배포할까요?\n- 권한 요청: bash\n`]);
});

test("web and CLI show the launch failure without waiting for a result", async () => {
	const message = "Could not start the update helper: offline";
	const body = { ok: false, code: "helper_failed", message };
	expect(web.updateStep(500, body)).toEqual({ kind: "error", message });
	const gw = fakeGateway([{ path: "/api/update", status: 500, body }]);
	const run = cliDeps(gw.fetcher, []);
	expect(await cli.updateCommand([], run.deps)).toBe(1);
	expect(run.out).toEqual([`ERR ${message}\n`]);
	expect(gw.sent.map((s) => s.path)).toEqual(["/api/update"]);
});

test("a failed update result makes zigmini update exit 1", async () => {
	const result = { ok: false, from: "1.0.0", to: "1.0.1", rolledBack: true, logPath: "/l", message: "되돌렸습니다", omo: "ready", finishedAt: "t" };
	const gw = fakeGateway([
		{ path: "/api/update", status: 202, body: { ok: true, id: "u2", from: "1.0.0", to: "1.0.1" } },
		{ path: "/api/update/state", status: 200, body: { id: "u2", from: "1.0.0", to: "1.0.1", phase: "done", at: "t", result } },
	]);
	expect(await cli.updateCommand([], cliDeps(gw.fetcher, []).deps)).toBe(1);
});

test("the web update texts follow the gateway's answers", () => {
	expect(web.canUpdate({ current: "1.0.0", latest: "1.0.1", updatable: true, available: true })).toBe(true);
	expect(web.canUpdate({ current: "1.0.0", latest: "1.0.1", updatable: false, available: true })).toBe(false);
	expect(web.updateStep(202, { id: "u1", from: "1.0.0", to: "1.0.1" })).toEqual({ kind: "started", id: "u1", line: "업데이트를 시작했습니다: 1.0.0 → 1.0.1" });
	expect(web.updateStep(409, { code: "consent_required", message: "m", notice: { version: 2, text: "t" } })).toEqual({ kind: "consent", message: "m", text: "t", accept: { noticeVersion: 2 } });
	expect(web.updateStep(409, { code: "schema_confirm", message: "m", lines: ["a", 5] })).toEqual({ kind: "schema", message: "m", lines: ["a"] });
	expect(web.updateStep(409, { code: "busy", message: "진행 중인 턴이 끊깁니다" })).toEqual({ kind: "busy", message: "진행 중인 턴이 끊깁니다" });
	expect(web.updateStep(0, null)).toEqual({ kind: "error", message: "업데이트 요청 실패 (HTTP 0)" });
	expect(web.progressLine({ from: "1.0.0", to: "1.0.1", phase: "install", label: "새 버전을 설치하는 중", result: null })).toBe("업데이트 중 (1.0.0 → 1.0.1): 새 버전을 설치하는 중");
	expect(web.progressLine(null)).toBeNull();
	expect(web.resultLine({ ok: true, from: "1.0.0", to: "1.0.1" })).toBe("업데이트를 마쳤습니다: 1.0.0 → 1.0.1. 페이지를 새로 고치세요.");
	expect(web.resultLine({ ok: true, from: "1.0.0", to: "1.0.1", message: "x", supervisorError: "y" })).toBe(web.resultLine({ ok: true, from: "1.0.0", to: "1.0.1" }));
	expect(web.resultLine({ ok: false, message: "되돌렸습니다.", logPath: "/l" })).toBe("되돌렸습니다. (로그: /l)");
	expect(web.progressLine({ phase: "done", result: { ok: false, message: "x", logPath: "" } })).toBe("x");
});

test("the engine pin carries the shared schema the pinned engine writes", () => {
	const pin = target.parseEnginePin(readFileSync(join(ROOT, "src/engine/compat.json"), "utf8"));
	expect(pin?.omo).toBe(JSON.parse(readFileSync(join(ROOT, "src/engine/compat.json"), "utf8")).omo);
	expect(Number.isInteger(pin?.threadSchema)).toBe(true);
});
