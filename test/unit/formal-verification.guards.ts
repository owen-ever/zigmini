import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AgentRulesModule from "../../src/agent-rules.ts";
import type * as FormalModule from "../../src/formal-verification.ts";
import type * as RepoSettingModule from "../../src/repo-security-setting.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 250 (formal verification and repository security check switches) and bug 259
// (per-tool Install action, no overall switch). Homebrew is a fake in-process runner and downloads are an injected
// fetch, so no real package is installed.

export interface Modules {
	readonly formal: typeof FormalModule;
	readonly repo: typeof RepoSettingModule;
	readonly rules: typeof AgentRulesModule;
}

const JAR = new TextEncoder().encode("fake tla2tools jar bytes");
const JAR_SHA = createHash("sha256").update(JAR).digest("hex");

function tool(m: Modules, overrides: Partial<FormalModule.FormalTool> = {}): FormalModule.FormalTool {
	return { id: "tla-tlc", label: "TLA+ test", description: { en: "test tool", ko: "test tool" }, brew: ["openjdk@21"], java: "openjdk@21",
		artifacts: [{ name: "tla2tools.jar", url: "https://example.invalid/tla2tools.jar", sha256: JAR_SHA, size: JAR.byteLength }],
		defaultOn: true, ...overrides };
}

async function inTempDir(run: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-formal-"));
	try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** A fake brew: `list` reports nothing, `install` makes <prefix>/bin/java (or fails when FAIL exists), `--prefix` prints it. */
function fakeBrew(dir: string): { brew: string; log: () => string[]; run: FormalModule.FormalDeps["run"] } {
	const prefix = join(dir, "prefix");
	const calls: string[] = [];
	const run: FormalModule.FormalDeps["run"] = async (_cmd, args) => {
		calls.push(args.join(" "));
		if (args[0] === "list") return { code: 1, stdout: "", stderr: "" };
		if (args[0] === "install") {
			if (existsSync(join(dir, "FAIL"))) return { code: 1, stdout: "", stderr: "Error: no bottle\n" };
			mkdirSync(join(prefix, "bin"), { recursive: true });
			writeFileSync(join(prefix, "bin/java"), "");
			return { code: 0, stdout: "", stderr: "" };
		}
		return { code: 0, stdout: `${prefix}\n`, stderr: "" };
	};
	return { brew: join(dir, "brew"), log: () => [...calls], run };
}

function deps(m: Modules, brew: string | null, body: Uint8Array = JAR, run?: FormalModule.FormalDeps["run"]): FormalModule.FormalDeps {
	return { brew: () => brew, run: run ?? (async () => ({ code: 1, stdout: "", stderr: "" })), fetch: async () => new Response(new Blob([body as Uint8Array<ArrayBuffer>])) };
}

function make(m: Modules, dir: string, d: FormalModule.FormalDeps, t = tool(m)) {
	const events: FormalModule.FormalState[] = [];
	const formal = new m.formal.FormalVerification(join(dir, "formal.json"), join(dir, "tools"), d, (s) => events.push(s), [t]);
	return { formal, events };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "settings-default-to-the-tool-default-and-a-new-file-has-no-overall-switch", run: (m) => inTempDir((dir) => {
		const file = join(dir, "formal.json");
		deepStrictEqual(m.formal.readFormalSettings(file, [tool(m)]), { tools: { "tla-tlc": true } });
		writeFileSync(file, "not json");
		deepStrictEqual(m.formal.readFormalSettings(file, [tool(m)]), { tools: { "tla-tlc": true } });
		writeFileSync(file, JSON.stringify({ tools: { "tla-tlc": "no" } }));
		deepStrictEqual(m.formal.readFormalSettings(file, [tool(m)]), { tools: { "tla-tlc": true } });
		m.formal.writeFormalSettings(file, { tools: { "tla-tlc": false } });
		deepStrictEqual(m.formal.readFormalSettings(file, [tool(m)]), { tools: { "tla-tlc": false } });
		deepStrictEqual(JSON.parse(readFileSync(file, "utf8")), { tools: { "tla-tlc": false } });
		deepStrictEqual(m.formal.readFormalSettings(file, [tool(m, { defaultOn: false })]).tools, { "tla-tlc": false });
	}) },
	{ name: "a-file-from-before-bug-259-with-the-overall-switch-not-on-keeps-every-tool-off", run: (m) => inTempDir((dir) => {
		const file = join(dir, "formal.json");
		const pair = [tool(m), tool(m, { id: "tla-two" })];
		writeFileSync(file, JSON.stringify({ enabled: false, tools: { "tla-tlc": true } }));
		deepStrictEqual(m.formal.readFormalSettings(file, pair), { tools: { "tla-tlc": false, "tla-two": false } });
		writeFileSync(file, JSON.stringify({ enabled: "yes", tools: { "tla-tlc": true } }));
		deepStrictEqual(m.formal.readFormalSettings(file, pair), { tools: { "tla-tlc": false, "tla-two": false } });
		writeFileSync(file, JSON.stringify({ enabled: true, tools: { "tla-tlc": false } }));
		deepStrictEqual(m.formal.readFormalSettings(file, pair), { tools: { "tla-tlc": false, "tla-two": true } });
		writeFileSync(file, JSON.stringify({ enabled: false, tools: { "tla-tlc": true } }));
		const { formal } = make(m, dir, deps(m, null));
		strictEqual(formal.state().enabled, false);
		strictEqual(formal.state().tools[0]?.enabled, false);
		strictEqual(formal.state().tools[0]?.status, "not_installed");
	}) },
	{ name: "the-real-registry-pins-tlc-1-7-4-with-openjdk-21", run: (m) => {
		const tlc = m.formal.FORMAL_TOOLS.find((t) => t.id === "tla-tlc");
		ok(tlc);
		deepStrictEqual(tlc.brew, ["openjdk@21"]);
		strictEqual(tlc.artifacts[0]?.sha256, "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88");
		strictEqual(tlc.artifacts[0]?.size, 2274532);
	} },
	{ name: "installing-without-homebrew-fails-that-tool-with-the-homebrew-cause-and-keeps-its-switch", run: (m) => inTempDir(async (dir) => {
		const { formal, events } = make(m, dir, deps(m, null));
		const state = formal.install("tla-tlc");
		ok(typeof state === "object");
		strictEqual(state.tools[0]?.status, "installing");
		await formal.idle();
		const after = formal.state();
		strictEqual(after.tools[0]?.status, "failed");
		strictEqual(after.tools[0]?.error, m.formal.FORMAL_ERRORS.brew_missing!.en);
		strictEqual(after.tools[0]?.enabled, true);
		strictEqual(after.error, null);
		strictEqual(m.formal.readFormalSettings(join(dir, "formal.json"), [tool(m)]).tools["tla-tlc"], true);
		strictEqual(events.at(-1)?.tools[0]?.status, "failed");
		strictEqual(events.at(-1)?.busy, false);
	}) },
	{ name: "every-published-state-has-a-newer-revision-than-the-answer-it-follows", run: (m) => inTempDir(async (dir) => {
		const before = Date.now();
		const { formal, events } = make(m, dir, deps(m, null));
		const start = formal.state().revision;
		ok(start >= before && start <= Date.now(), "the revision starts at the process time, so it grows across a restart");
		strictEqual(formal.state().revision, start, "reading the state changes nothing");
		const answer = formal.install("tla-tlc");
		ok(typeof answer === "object");
		strictEqual(answer.revision, start + 1);
		await formal.idle();
		deepStrictEqual(events.map((s) => s.revision), [start + 1, start + 2, start + 3]);
		deepStrictEqual(events.map((s) => [s.busy, s.tools[0]?.status]), [[true, "installing"], [true, "failed"], [false, "failed"]]);
		strictEqual(formal.state().revision, start + 3);
		const toggled = formal.setTool("tla-tlc", false);
		ok(typeof toggled === "object");
		strictEqual(toggled.revision, start + 4);
		const again = make(m, dir, deps(m, null)).formal;
		ok(again.state().revision >= start, "a new process does not start below the old one's start");
	}) },
	{ name: "the-install-action-installs-with-brew-and-verifies-the-pinned-file", run: (m) => inTempDir(async (dir) => {
		const fake = fakeBrew(dir);
		const { formal, events } = make(m, dir, deps(m, fake.brew, JAR, fake.run));
		const first = formal.install("tla-tlc");
		ok(typeof first === "object");
		strictEqual(first.busy, true);
		strictEqual(first.tools[0]?.status, "installing");
		strictEqual(formal.install("tla-tlc"), "busy");
		strictEqual(formal.setTool("tla-tlc", false), "busy");
		strictEqual(formal.setEnabled(false), "busy");
		await formal.idle();
		const state = formal.state();
		strictEqual(state.enabled, true);
		strictEqual(state.busy, false);
		strictEqual(state.error, null);
		strictEqual(state.tools[0]?.status, "installed");
		deepStrictEqual(fake.log(), ["list --versions openjdk@21", "install openjdk@21", "--prefix openjdk@21"]);
		ok(!fake.log().some((line) => line.startsWith("link")));
		ok(m.formal.installedTool(tool(m), join(dir, "tools")) !== null);
		strictEqual(events.at(-1)?.tools[0]?.status, "installed");
	}) },
	{ name: "a-hash-or-size-mismatch-fails-the-tool-and-a-later-install-can-succeed", run: (m) => inTempDir(async (dir) => {
		const fake = fakeBrew(dir);
		const wrong = new TextEncoder().encode("fake tla2tools jar byteX");
		let body = wrong;
		const { formal } = make(m, dir, { ...deps(m, fake.brew, JAR, fake.run), fetch: async () => new Response(new Blob([body as Uint8Array<ArrayBuffer>])) });
		formal.install("tla-tlc");
		await formal.idle();
		const state = formal.state();
		strictEqual(state.enabled, true);
		strictEqual(state.error, null);
		strictEqual(state.tools[0]?.enabled, true);
		strictEqual(state.tools[0]?.status, "failed");
		ok(state.tools[0]?.error?.startsWith(m.formal.FORMAL_ERRORS.hash_mismatch!.en));
		formal.setTool("tla-tlc", false);
		strictEqual(formal.state().tools[0]?.status, "failed", "a switch change keeps the failure until the next install");
		ok(!existsSync(join(dir, "tools/tla-tlc/tla2tools.jar")));
		body = JAR;
		const retry = formal.install("tla-tlc");
		ok(typeof retry === "object");
		strictEqual(retry.tools[0]?.status, "installing");
		strictEqual(retry.tools[0]?.error, null);
		await formal.idle();
		strictEqual(formal.state().tools[0]?.status, "installed");
		strictEqual(formal.state().tools[0]?.enabled, false, "installing does not change the switch");
		await inTempDir(async (other) => {
			const short = make(m, other, deps(m, fakeBrew(other).brew, JAR.slice(1), fakeBrew(other).run));
			short.formal.install("tla-tlc");
			await short.formal.idle();
			ok(short.formal.state().tools[0]?.error?.startsWith(m.formal.FORMAL_ERRORS.size_mismatch!.en));
		});
	}) },
	{ name: "a-brew-install-failure-names-the-formula-and-keeps-the-tool-switch", run: (m) => inTempDir(async (dir) => {
		const fake = fakeBrew(dir);
		writeFileSync(join(dir, "FAIL"), "");
		const { formal } = make(m, dir, deps(m, fake.brew, JAR, fake.run));
		formal.setTool("tla-tlc", false);
		formal.install("tla-tlc");
		await formal.idle();
		const error = formal.state().tools[0]?.error ?? "";
		ok(error.startsWith(m.formal.FORMAL_ERRORS.brew_failed!.en), error);
		ok(error.includes("openjdk@21") && error.includes("no bottle"), error);
		strictEqual(m.formal.readFormalSettings(join(dir, "formal.json"), [tool(m)]).tools["tla-tlc"], false);
		strictEqual(formal.state().tools[0]?.status, "failed");
	}) },
	{ name: "a-tool-switch-saves-the-choice-and-never-installs", run: (m) => inTempDir(async (dir) => {
		const fake = fakeBrew(dir);
		const { formal } = make(m, dir, deps(m, fake.brew, JAR, fake.run));
		strictEqual(formal.setTool("missing", true), "unknown_tool");
		strictEqual(formal.install("missing"), "unknown_tool");
		const fresh = formal.state();
		strictEqual(fresh.busy, false);
		strictEqual(fresh.tools[0]?.enabled, true);
		strictEqual(fresh.tools[0]?.status, "not_installed");
		const off = formal.setTool("tla-tlc", false);
		ok(typeof off === "object");
		strictEqual(off.enabled, false);
		strictEqual(off.tools[0]?.enabled, false);
		strictEqual(off.tools[0]?.status, "not_installed");
		const on = formal.setTool("tla-tlc", true);
		ok(typeof on === "object");
		strictEqual(on.enabled, true);
		strictEqual(on.busy, false);
		strictEqual(on.tools[0]?.status, "not_installed");
		strictEqual(m.formal.readFormalSettings(join(dir, "formal.json"), [tool(m)]).tools["tla-tlc"], true);
		deepStrictEqual(fake.log(), []);
		formal.install("tla-tlc");
		await formal.idle();
		formal.setTool("tla-tlc", false);
		formal.setTool("tla-tlc", true);
		const again = formal.install("tla-tlc");
		ok(typeof again === "object");
		strictEqual(again.busy, false, "an installed tool is not installed again");
		strictEqual(again.tools[0]?.status, "installed");
		strictEqual(fake.log().filter((line) => line.startsWith("install")).length, 1);
	}) },
	{ name: "the-old-overall-put-installs-switched-on-tools-or-turns-every-switch-off", run: (m) => inTempDir(async (dir) => {
		const fake = fakeBrew(dir);
		const pair = [tool(m), tool(m, { id: "tla-two", artifacts: [{ ...tool(m).artifacts[0]!, name: "two.jar" }] })];
		const formal = new m.formal.FormalVerification(join(dir, "formal.json"), join(dir, "tools"), deps(m, fake.brew, JAR, fake.run), () => {}, pair);
		formal.setTool("tla-two", false);
		const on = formal.setEnabled(true);
		ok(typeof on === "object");
		deepStrictEqual(on.tools.map((t) => t.status), ["installing", "not_installed"]);
		await formal.idle();
		deepStrictEqual(formal.state().tools.map((t) => t.status), ["installed", "not_installed"]);
		const off = formal.setEnabled(false);
		ok(typeof off === "object");
		strictEqual(off.enabled, false);
		deepStrictEqual(off.tools.map((t) => t.enabled), [false, false]);
		deepStrictEqual(m.formal.readFormalSettings(join(dir, "formal.json"), pair).tools, { "tla-tlc": false, "tla-two": false });
		const nothing = formal.setEnabled(true);
		ok(typeof nothing === "object");
		strictEqual(nothing.busy, false, "with every switch off the old PUT installs nothing");
		strictEqual(fake.log().filter((line) => line.startsWith("install")).length, 1);
	}) },
	{ name: "the-api-reads-on-both-ports-and-changes-only-on-the-trusted-port", run: (m) => inTempDir(async (dir) => {
		const { formal } = make(m, dir, deps(m, null));
		const url = (path: string) => new URL(`http://127.0.0.1${path}`);
		const put = (body: unknown) => new Request("http://127.0.0.1/x", { method: "PUT", body: JSON.stringify(body) });
		const path = m.formal.FORMAL_VERIFICATION_PATH;
		const get = await m.formal.handleFormalVerification(new Request("http://127.0.0.1/x"), url(path), false, formal);
		strictEqual(get?.status, 200);
		const read = (await get!.json()) as FormalModule.FormalState;
		deepStrictEqual([read.enabled, read.error, read.tools[0]?.enabled, read.tools[0]?.status], [true, null, true, "not_installed"]);
		strictEqual((await m.formal.handleFormalVerification(put({ enabled: true }), url(path), false, formal))?.status, 403);
		strictEqual((await m.formal.handleFormalVerification(put({ enabled: 1 }), url(path), true, formal))?.status, 400);
		strictEqual((await m.formal.handleFormalVerification(put({ enabled: true }), url(`${m.formal.FORMAL_TOOLS_PATH}/nope`), true, formal))?.status, 404);
		const post = () => new Request("http://127.0.0.1/x", { method: "POST" });
		const installPath = `${m.formal.FORMAL_TOOLS_PATH}/tla-tlc/install`;
		strictEqual((await m.formal.handleFormalVerification(post(), url(installPath), false, formal))?.status, 403);
		strictEqual(formal.state().busy, false, "the untrusted port starts no install");
		strictEqual((await m.formal.handleFormalVerification(post(), url(`${m.formal.FORMAL_TOOLS_PATH}/nope/install`), true, formal))?.status, 404);
		strictEqual(await m.formal.handleFormalVerification(post(), url(path), true, formal), null);
		strictEqual(await m.formal.handleFormalVerification(post(), url(`${m.formal.FORMAL_TOOLS_PATH}/tla-tlc`), true, formal), null);
		strictEqual(await m.formal.handleFormalVerification(new Request("http://127.0.0.1/x"), url(installPath), true, formal), null);
		strictEqual((await m.formal.handleFormalVerification(put({ enabled: true }), url(installPath), true, formal))?.status, 404);
		const installed = await m.formal.handleFormalVerification(post(), url(installPath), true, formal);
		strictEqual(installed?.status, 200);
		strictEqual(((await installed!.json()) as FormalModule.FormalState).tools[0]?.status, "installing");
		await formal.idle();
		strictEqual(formal.state().tools[0]?.error, m.formal.FORMAL_ERRORS.brew_missing!.en);
		const off = await m.formal.handleFormalVerification(put({ enabled: false }), url(path), true, formal);
		strictEqual(off?.status, 200);
		strictEqual(((await off!.json()) as FormalModule.FormalState).enabled, false);
		const toolOn = await m.formal.handleFormalVerification(put({ enabled: true }), url(`${m.formal.FORMAL_TOOLS_PATH}/tla-tlc`), true, formal);
		strictEqual(toolOn?.status, 200);
		strictEqual(((await toolOn!.json()) as FormalModule.FormalState).tools[0]?.enabled, true);
		strictEqual(await m.formal.handleFormalVerification(new Request("http://127.0.0.1/x"), url("/api/other"), true, formal), null);
		strictEqual(await m.formal.handleFormalVerification(put({ enabled: true }), url("/api/other"), true, formal), null);
		await inTempDir(async (other) => {
			const fake = fakeBrew(other);
			const base = deps(m, fake.brew, JAR, fake.run);
			let release = () => {};
			const gate = new Promise<void>((resolve) => { release = resolve; });
			const slow: FormalModule.FormalDeps = { ...base, fetch: async (...args: Parameters<FormalModule.FormalDeps["fetch"]>) => { await gate; return base.fetch(...args); } };
			const running = make(m, other, slow).formal;
			running.install("tla-tlc");
			const busy = await m.formal.handleFormalVerification(put({ enabled: false }), url(`${m.formal.FORMAL_TOOLS_PATH}/tla-tlc`), true, running);
			strictEqual(busy?.status, 409);
			strictEqual(((await busy!.json()) as { error: string }).error, "busy");
			const busyInstall = await m.formal.handleFormalVerification(post(), url(installPath), true, running);
			strictEqual(busyInstall?.status, 409);
			const body = (await busyInstall!.json()) as { error: string; state: FormalModule.FormalState };
			strictEqual(body.error, "busy");
			strictEqual(body.state.tools[0]?.status, "installing");
			release();
			await running.idle();
		});
	}) },
	{ name: "formal-check-skips-off-missing-and-modelless-tools-and-fails-a-failing-model", run: (m) => inTempDir(async (dir) => {
		const settingsFile = join(dir, "formal.json");
		const toolsDir = join(dir, "tools");
		const repo = join(dir, "repo");
		const lines: string[] = [];
		const runs: string[][] = [];
		let code = 0;
		const checkDeps = { run: async (cmd: string, args: readonly string[]) => {
			runs.push([cmd, ...args]);
			const meta = args[args.indexOf("-metadir") + 1]!;
			if (code !== 0) {
				mkdirSync(join(meta, "sub"), { recursive: true });
				writeFileSync(join(meta, "sub/state"), "");
			}
			return code;
		}, log: (l: string) => lines.push(l) };
		const options = { repo, settingsFile, toolsDir, timeoutS: 7 };
		const t = tool(m);
		strictEqual(await m.formal.formalCheck(options, checkDeps, [t]), 0);
		ok(lines.at(-1)?.includes("설치되지 않아"), lines.at(-1) ?? "");
		m.formal.writeFormalSettings(settingsFile, { tools: { "tla-tlc": false } });
		strictEqual(await m.formal.formalCheck(options, checkDeps, [t]), 0);
		ok(lines.at(-1)?.includes("꺼져 있어"), lines.at(-1) ?? "");
		m.formal.writeFormalSettings(settingsFile, { tools: { "tla-tlc": true } });
		const fake = fakeBrew(dir);
		await m.formal.installTool(t, toolsDir, deps(m, fake.brew, JAR, fake.run));
		strictEqual(await m.formal.formalCheck(options, checkDeps, [t]), 0);
		ok(lines.at(-1)?.includes("모델"));
		mkdirSync(join(repo, "specs/tla"), { recursive: true });
		for (const name of ["Rot.tla", "Rot.cfg", "Rot_dropGuard.cfg", "Orphan.cfg"]) writeFileSync(join(repo, "specs/tla", name), "");
		deepStrictEqual(m.formal.tlaModels(repo).map((x) => x.cfg.split("/").at(-1)), ["Rot.cfg", "Rot_dropGuard.cfg"]);
		code = 12;
		strictEqual(await m.formal.formalCheck(options, checkDeps, [t]), 1);
		ok(lines.at(-1)?.endsWith("Rot_dropGuard.cfg 실패(종료 코드 12)"), lines.at(-1) ?? "");
		strictEqual(runs.length, 2);
		strictEqual(runs[0]?.[3], "7");
		strictEqual(existsSync(runs[0]![runs[0]!.indexOf("-metadir") + 1]!), false, "the TLC state folder is removed with its contents");
		ok(runs[0]?.includes("tlc2.TLC") && runs[0]?.includes("-config"));
		code = 0;
		strictEqual(await m.formal.formalCheck(options, checkDeps, [t]), 0);
		ok(lines.at(-1)?.endsWith("Rot_dropGuard.cfg 통과"), lines.at(-1) ?? "");
		m.formal.writeFormalSettings(settingsFile, { tools: { "tla-tlc": false } });
		runs.length = 0;
		strictEqual(await m.formal.formalCheck(options, checkDeps, [t]), 0);
		strictEqual(runs.length, 0);
		writeFileSync(settingsFile, JSON.stringify({ enabled: false, tools: { "tla-tlc": true } }));
		strictEqual(await m.formal.formalCheck(options, checkDeps, [t]), 0);
		strictEqual(runs.length, 0, "an installed tool of a file from before bug 259 with the overall switch off does not start running");
		ok(lines.at(-1)?.includes("꺼져 있어"), lines.at(-1) ?? "");
	}) },
	{ name: "state-changes-are-saved-and-published-and-install-errors-name-their-cause", run: (m) => inTempDir(async (dir) => {
		let error = "";
		let detail: string | undefined;
		const fail = async (run: () => Promise<unknown>) => { error = ""; detail = undefined; try { await run(); } catch (e) { error = (e as Error).message; detail = (e as { detail?: string }).detail; } };
		await fail(() => m.formal.installTool(tool(m), join(dir, "t1"), deps(m, null)));
		strictEqual(error, "brew_missing");
		const noisy: FormalModule.FormalDeps["run"] = async (_cmd, args) => args[0] === "install" ? { code: 1, stdout: "", stderr: "a\nb\nc\nd\ne\n" } : { code: 1, stdout: "", stderr: "" };
		await fail(() => m.formal.installTool(tool(m), join(dir, "t2"), deps(m, join(dir, "brew"), JAR, noisy)));
		deepStrictEqual([error, detail], ["brew_failed", "openjdk@21: c d e"]);
		const noJava: FormalModule.FormalDeps["run"] = async (_cmd, args) => args[0] === "list" ? { code: 0, stdout: "openjdk@21 21\n", stderr: "" } : { code: 0, stdout: `${join(dir, "empty")}\n`, stderr: "" };
		let fetched = 0;
		await fail(() => m.formal.installTool(tool(m), join(dir, "t3"), { ...deps(m, join(dir, "brew"), JAR, noJava), fetch: async () => { fetched++; return new Response(JAR); } }));
		deepStrictEqual([error, fetched, existsSync(join(dir, "t3/tla-tlc/java.json"))], ["java_missing", 0, false]);
		const fake = fakeBrew(dir);
		const { formal, events } = make(m, dir, deps(m, fake.brew, JAR, fake.run));
		formal.install("tla-tlc");
		await formal.idle();
		const pair = [tool(m), tool(m, { id: "tla-two", artifacts: [{ ...tool(m).artifacts[0]!, name: "two.jar" }] })];
		const pairEvents: FormalModule.FormalState[] = [];
		const both = new m.formal.FormalVerification(join(dir, "pair.json"), join(dir, "pair-tools"), deps(m, fake.brew, JAR, fake.run), (s) => pairEvents.push(s), pair);
		both.setEnabled(true);
		await both.idle();
		ok(pairEvents.some((s) => s.tools[0]?.status === "installed" && s.tools[1]?.status === "installing"), "each finished tool is published before the next one ends");
		strictEqual(events.at(-1)?.busy, false);
		strictEqual(events.at(-1)?.tools[0]?.status, "installed");
		const off = formal.setTool("tla-tlc", false);
		strictEqual(typeof off === "object" && off.enabled, false);
		strictEqual(m.formal.readFormalSettings(join(dir, "formal.json"), [tool(m)]).tools["tla-tlc"], false);
		strictEqual(events.at(-1)?.enabled, false);
		strictEqual(events.at(-1)?.tools[0]?.enabled, false);
		await inTempDir(async (other) => {
			writeFileSync(join(other, "FAIL"), "");
			const again = make(m, other, deps(m, fakeBrew(other).brew, JAR, fakeBrew(other).run));
			again.formal.install("tla-tlc");
			await again.formal.idle();
			strictEqual(again.formal.state().tools[0]?.status, "failed");
			strictEqual(again.formal.state().busy, false);
			strictEqual(again.events.at(-1)?.tools[0]?.status, "failed", "the failure is published");
			strictEqual(existsSync(join(other, "formal.json")), false, "a failed install saves nothing");
		});
	}) },
	{ name: "the-repo-security-switch-removes-only-the-scan-duty-from-the-package-rules", run: (m) => inTempDir(async (dir) => {
		const env = { ZIGMINI_HOME: dir, ZGW_REPO_SECURITY_CHECK_FILE: join(dir, "repo-security-check") };
		const pkg = join(dir, "package-rules.md");
		writeFileSync(pkg, "A. 앞 <!--repo-security-check-->zigmini scan 의무<!--/repo-security-check--> 뒤\nB. 다음");
		ok(m.rules.agentRules(env, pkg).text.includes("zigmini scan 의무"));
		const put = (enabled: unknown, trusted = true) => m.repo.handleRepoSecurityCheckSetting(
			new Request("http://127.0.0.1/x", { method: "PUT", body: JSON.stringify({ enabled }) }), trusted, env.ZGW_REPO_SECURITY_CHECK_FILE, () => {});
		strictEqual((await put(false, false))?.status, 403);
		strictEqual((await put("off"))?.status, 400);
		strictEqual((await put(false))?.status, 200);
		const text = m.rules.agentRules(env, pkg).text;
		ok(!text.includes("zigmini scan"), text);
		ok(text.includes("A. 앞") && text.includes("뒤") && text.includes("B. 다음"), text);
		const get = await m.repo.handleRepoSecurityCheckSetting(new Request("http://127.0.0.1/x"), false, env.ZGW_REPO_SECURITY_CHECK_FILE, () => {});
		deepStrictEqual(await get!.json(), { enabled: false });
		strictEqual(m.repo.SCAN_DISABLED_EXIT, 4);
		ok(m.repo.scanDisabledNotice(env.ZGW_REPO_SECURITY_CHECK_FILE, ["."], "ko")?.includes("결과물 검사"));
		ok(m.repo.scanDisabledNotice(env.ZGW_REPO_SECURITY_CHECK_FILE, [], "en")?.includes("exit 4"));
		strictEqual(m.repo.scanDisabledNotice(env.ZGW_REPO_SECURITY_CHECK_FILE, ["--help"], "ko"), null);
		strictEqual(m.repo.scanDisabledNotice(env.ZGW_REPO_SECURITY_CHECK_FILE, ["-h"], "ko"), null);
		await put(true);
		ok(m.rules.agentRules(env, pkg).text.includes("zigmini scan 의무"));
		strictEqual(m.repo.scanDisabledNotice(env.ZGW_REPO_SECURITY_CHECK_FILE, ["."], "ko"), null);
	}) },
	{ name: "install-edge-cases-http-errors-same-size-wrong-file-and-a-failed-prefix", run: (m) => inTempDir(async (dir) => {
		const t = tool(m);
		const fake = fakeBrew(dir);
		const failing: FormalModule.FormalDeps = { ...deps(m, fake.brew, JAR, fake.run), fetch: async () => new Response("gone", { status: 500 }) };
		let error = "";
		let detail: string | undefined;
		try { await m.formal.installTool(t, join(dir, "tools"), failing); } catch (e) { error = (e as Error).message; detail = (e as { detail?: string }).detail; }
		strictEqual(error, "download_failed");
		strictEqual(detail, "HTTP 500");
		const installed = await m.formal.installTool(t, join(dir, "tools"), deps(m, fake.brew, JAR, fake.run));
		deepStrictEqual(installed, { java: join(dir, "prefix/bin/java"), files: { "tla2tools.jar": join(dir, "tools/tla-tlc/tla2tools.jar") } });
		deepStrictEqual(m.formal.installedTool(t, join(dir, "tools")), installed);
		let fetches = 0;
		const counting: FormalModule.FormalDeps = { ...deps(m, fake.brew, JAR, fake.run), fetch: async () => { fetches++; return new Response("gone", { status: 500 }); } };
		deepStrictEqual(await m.formal.installTool(t, join(dir, "tools"), counting), installed);
		strictEqual(fetches, 0, "a file that already has the pinned size and SHA-256 is not downloaded again");
		const javaRecord = join(dir, "tools/tla-tlc/java.json");
		const saved = readFileSync(javaRecord, "utf8");
		rmSync(javaRecord);
		strictEqual(m.formal.installedTool(t, join(dir, "tools")), null);
		writeFileSync(javaRecord, JSON.stringify({ java: join(dir, "missing/java") }));
		strictEqual(m.formal.installedTool(t, join(dir, "tools")), null);
		writeFileSync(javaRecord, saved);
		const calls: string[] = [];
		const listing = (code: number, stdout: string): FormalModule.FormalDeps["run"] => async (cmd, args) => {
			calls.push(args[0]!);
			return args[0] === "list" ? { code, stdout, stderr: "" } : fake.run(cmd, args);
		};
		await m.formal.installTool(t, join(dir, "tools3"), deps(m, fake.brew, JAR, listing(1, "openjdk@21 21.0.5\n")));
		ok(calls.includes("install"), calls.join());
		calls.length = 0;
		await m.formal.installTool(t, join(dir, "tools4"), deps(m, fake.brew, JAR, listing(0, "openjdk@21 21.0.5\n")));
		ok(!calls.includes("install"), calls.join());
		const jar = join(dir, "tools/tla-tlc/tla2tools.jar");
		writeFileSync(jar, "X".repeat(JAR.byteLength));
		strictEqual(m.formal.installedTool(t, join(dir, "tools")), null);
		const badPrefix: FormalModule.FormalDeps["run"] = async (cmd, args) => args[0] === "--prefix"
			? { code: 1, stdout: `${join(dir, "prefix")}\n`, stderr: "" } : fake.run(cmd, args);
		error = "";
		try { await m.formal.installTool(t, join(dir, "tools2"), deps(m, fake.brew, JAR, badPrefix)); } catch (e) { error = (e as Error).message; }
		strictEqual(error, "java_missing");
		strictEqual(m.formal.installedTool(tool(m, { java: undefined }), join(dir, "tools")), null);
		const post = new Request("http://127.0.0.1/x", { method: "POST", body: "{}" });
		strictEqual(await m.repo.handleRepoSecurityCheckSetting(post, true, join(dir, "repo"), () => {}), null);
		const { formal } = make(m, dir, deps(m, null));
		strictEqual(await m.formal.handleFormalVerification(post, new URL(`http://127.0.0.1${m.formal.FORMAL_VERIFICATION_PATH}`), true, formal), null);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/formal-verification.ts", anchor: "export function readFormalSettings" },
	{ file: "src/formal-verification.ts", anchor: "export function installedTool" },
	{ file: "src/formal-verification.ts", anchor: "export async function installTool" },
	{ file: "src/formal-verification.ts", anchor: "export class FormalVerification" },
	{ file: "src/formal-verification.ts", anchor: "export async function handleFormalVerification" },
	{ file: "src/formal-verification.ts", anchor: "export function tlaModels" },
	{ file: "src/formal-verification.ts", anchor: "export async function formalCheck" },
	{ file: "src/repo-security-setting.ts", anchor: "export async function handleRepoSecurityCheckSetting" },
	{ file: "src/repo-security-setting.ts", anchor: "export function scanDisabledNotice" },
	{ file: "src/agent-rules.ts", anchor: "export function packageRulesDrop" },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	formal: await import(join(src, "formal-verification.ts")),
	repo: await import(join(src, "repo-security-setting.ts")),
	rules: await import(join(src, "agent-rules.ts")),
}) as Modules;
