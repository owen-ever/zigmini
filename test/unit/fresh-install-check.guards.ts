import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { CleanupState, Layout, RunProgram, StepResult } from "../../scripts/fresh-install-check.ts";

// Mutation guard tests for plan Todo 32 (scripts/fresh-install-check.ts). They take the module as a parameter so the
// mutation run can execute them against a mutated copy of the script. They are pure: no process, port or launchd job. Only the guards
// of bug 789 start programs, each on a free port and in a folder of its own.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "scripts/fresh-install-check.ts";
export interface Modules { readonly check: typeof import("../../scripts/fresh-install-check.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function isRunId", "export function makeRunId", "export function parseArgs", "export function layout",
	"export function parseSchemaUpdateArgs",
	"export function qaVersions", "export function shellEnv", "export function isolationProblems", "export function labelsWithPrefix",
	"export function redact", "export function outputTail", "export function enrollUrl", "export function usageMessage",
	"export function blockedBy", "export function summarize", "export function cleanupProblems", "export function fakeAgentFiles",
	"export function parseReleaseGateArgs", "export function parseBrokenVersions", "export function chooseBaseline", "export function promptAnswer",
	"export function productionUpdaterPlist", "export function chooseServiceBun", "export function zigminiCommand",
	"export function runProcessIds", "export function recordFiles", "export function removeRun",
	"export async function bundleProgram", "export function startProgram", "export async function waitListening",
].map((anchor) => ({ file: SCRIPT_FILE, anchor }));

const ID = "20261015141607";

function put(file: string, text: string): void {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, text);
}

/** A run in a folder of its own instead of ~/.zigmini/qa. */
function withRun(check: Modules["check"], body: (l: Layout, qa: string) => void): void {
	const qa = mkdtempSync(join(tmpdir(), "zgw-776-"));
	try {
		body(check.layout(ID, qa), qa);
	} finally {
		rmSync(qa, { recursive: true, force: true });
	}
}

/** A port that nothing uses. The run's own ports may belong to a real check on this Mac. */
export function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = server.port!;
	server.stop(true);
	return port;
}

/** A run whose programs really start. They are ended before its folder goes. */
async function withPrograms(check: Modules["check"], body: (l: Layout, start: (script: string, env?: Record<string, string>) => RunProgram) => Promise<void>): Promise<void> {
	const qa = mkdtempSync(join(tmpdir(), "zgw-789-")), l = check.layout(ID, qa), started: RunProgram[] = [];
	for (const dir of [l.home, l.work]) mkdirSync(dir, { recursive: true });
	try {
		await body(l, (script, env = {}) => {
			const program = check.startProgram(l, script, env);
			started.push(program);
			return program;
		});
	} finally {
		for (const { child } of started) {
			child.kill("SIGKILL");
			await child.exited;
		}
		rmSync(qa, { recursive: true, force: true });
	}
}

function cleanEnv(check: Modules["check"], l: Layout): Record<string, string> {
	return check.shellEnv(l, { USER: "qa", LOGNAME: "qa-login", TMPDIR: "/var/folders/qa/T/" });
}

function step(name: string, status: StepResult["status"]): StepResult {
	return { name, status, ms: 1, detail: "" };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "schema-update-explicit-inputs-sentinel", run: ({ check }) => {
		deepStrictEqual(check.parseArgs(["--schema-update", "--baseline-package", "old.tgz", "--candidate-package", "new.tgz",
			"--baseline-engine", "/tmp/old", "--candidate-engine", "/tmp/new", "--out", "receipt.json"]), {
			mode: "schema-update", baselinePackage: "old.tgz", candidatePackage: "new.tgz",
			baselineEngine: "/tmp/old", candidateEngine: "/tmp/new", out: "receipt.json",
		});
	} },
	{ name: "schema-update-missing-inputs-sentinel", run: ({ check }) => {
		const pairs = [["--baseline-package", "old.tgz"], ["--candidate-package", "new.tgz"],
			["--baseline-engine", "/tmp/old"], ["--candidate-engine", "/tmp/new"], ["--out", "receipt.json"]];
		for (let index = 0; index < pairs.length; index++) {
			strictEqual(typeof check.parseArgs(["--schema-update", ...pairs.filter((_, i) => i !== index).flat()]), "string");
		}
		strictEqual(check.parseArgs(["--schema-update", "--out", "--candidate-engine"]), "schema_update_missing_value");
		for (const args of [[], ["--out"], ["--out", ""], ["--out", "--candidate-engine"]]) {
			strictEqual(typeof check.parseArgs(["--schema-update", ...args]), "string");
		}
	} },
	{ name: "schema-update-rejects-mixed-or-duplicate-options-sentinel", run: ({ check }) => {
		const args = ["--schema-update", "--baseline-package", "old.tgz", "--candidate-package", "new.tgz",
			"--baseline-engine", "/tmp/old", "--candidate-engine", "/tmp/new", "--out", "receipt.json"];
		for (const extra of [["--out", "other.json"], ["--with-voice"], ["--from-registry", "0.8.0-beta.7"], ["--cleanup", ID]]) {
			strictEqual(typeof check.parseArgs([...args, ...extra]), "string");
		}
	} },
	{ name: "run-id-is-fourteen-digits", run: ({ check }) => {
		strictEqual(check.isRunId(ID), true);
		for (const bad of ["2026101514160", "202610151416070", "2026101514160a", "../../etc/x", "", ` ${ID}`]) strictEqual(check.isRunId(bad), false, bad);
		strictEqual(check.makeRunId(new Date("2026-10-15T14:16:07.123Z")), ID);
	} },
	{ name: "parse-args-run-options", run: ({ check }) => {
		deepStrictEqual(check.parseArgs([]), { mode: "run", withVoice: false, apk: null, fromRegistry: null, out: null });
		deepStrictEqual(check.parseArgs(["--with-voice", "--apk", "a.apk", "--out", "r.json"]), { mode: "run", withVoice: true, apk: "a.apk", fromRegistry: null, out: "r.json" });
		deepStrictEqual(check.parseArgs(["--from-registry", "0.7.0-beta.15"]), { mode: "run", withVoice: false, apk: null, fromRegistry: "0.7.0-beta.15", out: null });
	} },
	{ name: "parse-args-refuses-bad-input", run: ({ check }) => {
		for (const argv of [["--bogus"], ["--apk"], ["--apk", ""], ["--apk", "--with-voice"], ["--out"], ["--from-registry", "latest"],
			["--from-registry", "1.0.0", "--apk", "a.apk"], ["--cleanup"], ["--cleanup", "x"], ["--cleanup", ID, "--with-voice"], ["--with-voice", "--cleanup", ID]]) {
			strictEqual(typeof check.parseArgs(argv), "string", argv.join(" "));
		}
		deepStrictEqual(check.parseArgs(["--cleanup", ID]), { mode: "cleanup", id: ID });
	} },
	{ name: "layout-is-under-the-qa-root-with-qa-ports-and-labels", run: ({ check }) => {
		const Q = "/Users/qa/.zigmini/qa";
		deepStrictEqual(check.layout(ID, Q), {
			id: ID,
			root: `${Q}/zigmini-qa-32-${ID}`,
			home: `${Q}/zigmini-qa-32-${ID}/home`,
			zigminiHome: `${Q}/zigmini-qa-32-${ID}/home/.zigmini`,
			agentDir: `${Q}/zigmini-qa-32-${ID}/home/.omo/agent`,
			bunInstall: `${Q}/zigmini-qa-32-${ID}/home/.bun`,
			work: `${Q}/zigmini-qa-32-${ID}/work`,
			launchAgents: `${Q}/zigmini-qa-32-${ID}/home/Library/LaunchAgents`,
			labelPrefix: `com.zigmini.qa-32.${ID}`,
			ports: { web: 18640, app: 18647, appTls: 18648, bridge: 18642, stt: 18643, tts: 18644, model: 18645 },
		});
		strictEqual(check.QA_ROOT, join(homedir(), ".zigmini", "qa"));
		strictEqual(check.layout(ID).root, join(homedir(), ".zigmini", "qa", `zigmini-qa-32-${ID}`));
	} },
	{ name: "qa-versions-sort-base-next-broken", run: ({ check }) => {
		deepStrictEqual(check.qaVersions(ID), { base: `0.0.0-qa.${ID}.1`, next: `0.0.0-qa.${ID}.2`, broken: `0.0.0-qa.${ID}.3` });
	} },
	{ name: "shell-env-is-built-from-nothing", run: ({ check }) => {
		const l = check.layout(ID);
		deepStrictEqual(cleanEnv(check, l), {
			HOME: l.home, USER: "qa", LOGNAME: "qa-login", SHELL: "/bin/zsh", PATH: "/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: `${l.root}/tmp/`,
			LANG: "en_US.UTF-8", TERM: "dumb", ZIGMINI_HOME: l.zigminiHome, ZIGMINI_LAUNCHD_PREFIX: l.labelPrefix,
			ZGW_PORT: "18640", ZGW_LAN_PORT: "18647", ZGW_LAN_TLS_PORT: "18648", ZGW_OMO_PORT: "18642", ZGW_STT_PORT: "18643", ZGW_TTS_PORT: "18644",
		});
		const bare = check.shellEnv(l, { USER: "solo" });
		strictEqual(bare.LOGNAME, "solo");
		strictEqual(bare.TMPDIR, `${l.root}/tmp/`);
		strictEqual(check.shellEnv(l, {}).USER, "");
		strictEqual(check.shellEnv(l, {}).LOGNAME, "");
		strictEqual("ZGW_HOME" in check.shellEnv(l, { ZGW_HOME: "/Users/x/.zigmini-gateway" }), false);
	} },
	{ name: "isolation-accepts-the-qa-environment", run: ({ check }) => {
		const l = check.layout(ID);
		deepStrictEqual(check.isolationProblems(cleanEnv(check, l), l), []);
		deepStrictEqual(check.isolationProblems({ ...cleanEnv(check, l), BUN_INSTALL: l.bunInstall, ZGW_LAN_PORT: "18660", ZGW_PORT: "18640" }, l), []);
	} },
	{ name: "isolation-refuses-production-paths-ports-labels", run: ({ check }) => {
		const l = check.layout(ID);
		const env = cleanEnv(check, l);
		const problems = (patch: Record<string, string>) => check.isolationProblems({ ...env, ...patch }, l);
		deepStrictEqual(problems({ ZGW_HOME: "/Users/x/.zigmini-gateway" }), ["leaked_variable: ZGW_HOME"]);
		deepStrictEqual(problems({ HOME: "/Users/x" }), ["home_not_isolated"]);
		deepStrictEqual(problems({ HOME: l.root }), ["home_not_isolated"]);
		deepStrictEqual(problems({ ZIGMINI_HOME: "/Users/x/.zigmini" }), ["zigmini_home_not_isolated"]);
		deepStrictEqual(problems({ BUN_INSTALL: "/Users/x/.bun" }), ["bun_install_not_isolated"]);
		deepStrictEqual(problems({ TMPDIR: "/tmp/" }), ["tmpdir_not_isolated"]);
		deepStrictEqual(problems({ TMPDIR: `${l.root}tmp/` }), ["tmpdir_not_isolated"]);
		deepStrictEqual(problems({ ZIGMINI_LAUNCHD_PREFIX: "com.zigmini" }), ["launchd_prefix_not_isolated"]);
		deepStrictEqual(problems({ ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-32" }), ["launchd_prefix_not_isolated"]);
		deepStrictEqual(problems({ ZGW_PORT: "8700" }), ["port_not_isolated: ZGW_PORT"]);
		deepStrictEqual(problems({ ZGW_LAN_PORT: "18639" }), ["port_not_isolated: ZGW_LAN_PORT"]);
		deepStrictEqual(problems({ ZGW_OMO_PORT: "18661" }), ["port_not_isolated: ZGW_OMO_PORT"]);
		deepStrictEqual(problems({ ZGW_TTS_PORT: "x" }), ["port_not_isolated: ZGW_TTS_PORT"]);
		deepStrictEqual(problems({ ZGW_STT_PORT: "18650.5" }), ["port_not_isolated: ZGW_STT_PORT"]);
		deepStrictEqual(problems({ PATH: "/opt/homebrew/bin:/usr/bin:/bin" }), ["path_not_system_only"]);
		const { ZIGMINI_LAUNCHD_PREFIX: _prefix, ...noPrefix } = env;
		deepStrictEqual(check.isolationProblems(noPrefix, l), ["launchd_prefix_not_isolated"]);
		const { HOME: _home, ...noHome } = env;
		deepStrictEqual(check.isolationProblems(noHome, l), ["home_not_isolated"]);
		const { TMPDIR: _tmp, ...noTmp } = env;
		deepStrictEqual(check.isolationProblems(noTmp, l), ["tmpdir_not_isolated"]);
		const { PATH: _path, ...noPath } = env;
		deepStrictEqual(check.isolationProblems(noPath, l), ["path_not_system_only"]);
	} },
	{ name: "launchctl-list-labels-under-the-run-prefix", run: ({ check }) => {
		const prefix = `com.zigmini.qa-32.${ID}`;
		const list = ["PID\tStatus\tLabel", `123\t0\t${prefix}.gateway`, `-\t78\t${prefix}.bridge`, "456\t0\tcom.zigmini.gateway",
			`-\t0\t${prefix}0.gateway`, `-\t0\tcom.zigmini.qa-32.20261015141608.gateway`, `-\t0\t${prefix}`, ""].join("\n");
		deepStrictEqual(check.labelsWithPrefix(list, prefix), [`${prefix}.gateway`, `${prefix}.bridge`, prefix]);
		deepStrictEqual(check.labelsWithPrefix(list, "com.zigmini.qa-32"), [`${prefix}.gateway`, `${prefix}.bridge`, `${prefix}0.gateway`, "com.zigmini.qa-32.20261015141608.gateway", prefix]);
	} },
	{ name: "redact-keeps-four-characters-and-length", run: ({ check }) => {
		const token = "Ab_-".repeat(8);
		strictEqual(check.redact(`t=${token}&x`), "t=<redacted Ab_- len=32>&x");
		strictEqual(check.redact(`t=${token.slice(1)}`), `t=${token.slice(1)}`);
		strictEqual(check.redact(`/tmp/zigmini-qa-32-${ID}-bun/bin`), `/tmp/zigmini-qa-32-${ID}-bun/bin`);
		strictEqual(check.redact(`/tmp/zigmini-qa-32-${ID}/home`), `/tmp/zigmini-qa-32-${ID}/home`);
		strictEqual(check.redact(`zigmini-qa-32-${ID}0123`), "<redacted zigm len=32>");
		strictEqual(check.redact(`zigmini-qa-32-${ID}-bunx`), "<redacted zigm len=33>");
		strictEqual(check.redact(`xzigmini-qa-32-${ID}-bun`), "<redacted xzig len=33>");
	} },
	{ name: "output-tail-drops-qr-lines-and-redacts", run: ({ check }) => {
		const token = "z".repeat(40);
		const text = ["first", "second", "█▀▀▀▀▀█ ▄▄ █", " ▀▀▀ █▄", "", `token ${token}`, "last"].join("\n");
		strictEqual(check.outputTail(text, 3), `second\ntoken <redacted zzzz len=40>\nlast`);
		strictEqual(check.outputTail(text, 1), "last");
	} },
	{ name: "enroll-url-reads-only-an-app-address", run: ({ check }) => {
		const payload = (u: string) => `zigmini://enroll?v=1&u=${encodeURIComponent(u)}&t=tok&g=gid&n=zig`;
		strictEqual(check.enrollUrl(payload("http://192.168.0.5:18641")), "http://192.168.0.5:18641");
		strictEqual(check.enrollUrl(payload("https://zig.example.com")), "https://zig.example.com");
		for (const bad of [payload("http://192.168.0.5:18641/x"), payload("ftp://h"), payload(""), "https://h?u=http%3A%2F%2Fh", "zigmini://enroll?v=1", "not a url", 42, null, new URL(payload("http://192.168.0.5:18641"))]) {
			strictEqual(check.enrollUrl(bad), null, String(bad));
		}
	} },
	{ name: "usage-message-only-from-usage-notices", run: ({ check }) => {
		strictEqual(check.usageMessage(JSON.stringify({ type: "notice", conv: "main", data: { kind: "usage", level: "info", message: "Account usage\n- fake" } })), "Account usage\n- fake");
		for (const frame of [JSON.stringify({ type: "notice", data: { kind: "version", message: "x" } }), JSON.stringify({ type: "message", data: { kind: "usage", message: "x" } }),
			JSON.stringify({ type: "notice", data: { kind: "usage", message: "  " } }), JSON.stringify({ type: "notice", data: { kind: "usage", message: 3 } }),
			JSON.stringify({ type: "notice" }), "{not json"]) {
			strictEqual(check.usageMessage(frame), null, frame);
		}
	} },
	{ name: "blocked-by-failed-or-missing-steps", run: ({ check }) => {
		const steps = [step("a", "pass"), step("b", "skip"), step("c", "fail")];
		deepStrictEqual(check.blockedBy(steps, []), []);
		deepStrictEqual(check.blockedBy(steps, ["a", "b"]), []);
		deepStrictEqual(check.blockedBy(steps, ["a", "c", "d"]), ["c", "d"]);
	} },
	{ name: "summary-is-ok-only-without-failures-and-with-a-pass", run: ({ check }) => {
		deepStrictEqual(check.summarize([step("a", "pass"), step("b", "skip")]), { ok: true, passed: 1, failed: 0, skipped: 1 });
		deepStrictEqual(check.summarize([step("a", "pass"), step("b", "fail"), step("c", "pass")]), { ok: false, passed: 2, failed: 1, skipped: 0 });
		deepStrictEqual(check.summarize([step("a", "skip")]), { ok: false, passed: 0, failed: 0, skipped: 1 });
		deepStrictEqual(check.summarize([]), { ok: false, passed: 0, failed: 0, skipped: 0 });
	} },
	{ name: "cleanup-problems-name-every-leftover", run: ({ check }) => {
		const none: CleanupState = { labels: [], plists: [], processes: [], ports: [], dirs: [] };
		deepStrictEqual(check.cleanupProblems(none), []);
		deepStrictEqual(check.cleanupProblems({ labels: ["l"], plists: ["p"], processes: ["1 bun x"], ports: [18640], dirs: ["/tmp/d"] }),
			["launchd_label_left: l", "plist_left: p", "process_left: 1 bun x", "port_in_use: 18640", "dir_left: /tmp/d"]);
	} },
	{ name: "bug644-run-processes-work-in-the-run-folder-or-descend-from-one-sentinel", run: ({ check }) => {
		const root = "/q/zigmini-qa-32-1";
		const cwds = ["p10", "fcwd", `n${root}/home`, "p11", "fcwd", `n${root}`, "p12", "fcwd", "n/q/zigmini-qa-32-10/home",
			"p13", "fcwd", "n/elsewhere", "p14", "fcwd", `n${root}x`, "p15", "fcwd", "n/"].join("\n");
		const table = ["    1     0", "   10     1", "   11     1", "   12     1", "   13     1", "   14     1", "   15     1",
			"   20    10", "   21    20", "   22    13", "   23    12", ""].join("\n");
		deepStrictEqual(check.runProcessIds(cwds, table, root, 999), [10, 11, 20, 21]);
		deepStrictEqual(check.runProcessIds(cwds, table, "/q/zigmini-qa-32-2", 999), []);
		deepStrictEqual(check.runProcessIds("", table, root, 999), []);
		// Process ids wrap, so a child can come before its parent in `ps` order: the walk must go on until nothing is added.
		const wrapped = ["    5    21", "   21    20", "   20    10", "   10     1", "    1     0"].join("\n");
		deepStrictEqual(check.runProcessIds(`p10\nfcwd\nn${root}\n`, wrapped, root, 999), [5, 10, 20, 21]);
	} },
	{ name: "bug644-run-processes-never-hold-the-caller-or-its-ancestors-sentinel", run: ({ check }) => {
		const root = "/q/zigmini-qa-32-1";
		const cwds = ["p10", "fcwd", `n${root}`, "p11", "fcwd", `n${root}/work`, "p30", "fcwd", `n${root}`].join("\n");
		const table = ["1 0", "10 1", "11 1", "20 10", "21 20", "30 21"].join("\n");
		deepStrictEqual(check.runProcessIds(cwds, table, root, 21), [11, 30]);
		deepStrictEqual(check.runProcessIds(cwds, table, root, 30), [11]);
		deepStrictEqual(check.runProcessIds(cwds, table, root, 11), [10, 20, 21, 30]);
	} },
	{ name: "zshrc-bun-lines-are-the-setup-guide-command", run: ({ check }) => {
		ok(readFileSync(join(ROOT, "docs/setup.md"), "utf8").includes(`\n     ${check.ZSHRC_BUN_APPEND}\n`), "setup guide install step 5 printf");
	} },
	{ name: "fake-agent-folder-points-at-the-fake-model", run: ({ check }) => {
		const files = check.fakeAgentFiles(18645);
		deepStrictEqual(Object.keys(files).sort(), ["auth.json", "models.json", "settings.json"]);
		deepStrictEqual(JSON.parse(files["models.json"]!), { providers: { fake: { baseUrl: "http://127.0.0.1:18645/v1", api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] } } });
		deepStrictEqual(JSON.parse(files["settings.json"]!), { defaultProvider: "fake", defaultModel: "fake-1", disabledBuiltinExtensions: ["mcp"] });
		deepStrictEqual(JSON.parse(files["auth.json"]!), { fake: { type: "api_key", key: "fake" } });
		for (const text of Object.values(files)) ok(text.endsWith("}\n") && text.includes("\n  \""), "pretty JSON with a final newline");
	} },
	// Improvement 393: the pre-publish install and update check.
	{ name: "release-gate-needs-a-candidate-and-takes-an-optional-out", run: ({ check }) => {
		deepStrictEqual(check.parseArgs(["--release-gate", "--candidate", "z.tgz"]), { mode: "release-gate", candidate: "z.tgz", out: null });
		deepStrictEqual(check.parseArgs(["--release-gate", "--out", "r.json", "--candidate", "z.tgz"]), { mode: "release-gate", candidate: "z.tgz", out: "r.json" });
		for (const argv of [["--release-gate"], ["--release-gate", "--candidate"], ["--release-gate", "--candidate", "--out"],
			["--release-gate", "--candidate", "z.tgz", "--skip", "x"], ["--release-gate", "--out", "r.json"]]) {
			strictEqual(typeof check.parseArgs(argv), "string", argv.join(" "));
		}
	} },
	{ name: "broken-versions-need-a-version-key-and-a-reason", run: ({ check }) => {
		deepStrictEqual(check.parseBrokenVersions('{"1.1.0-beta.6":"bug 392"}'), { "1.1.0-beta.6": "bug 392" });
		deepStrictEqual(check.parseBrokenVersions("{}"), {});
		deepStrictEqual(check.parseBrokenVersions("nope"), "broken_versions_not_json");
		deepStrictEqual(check.parseBrokenVersions("[]"), "broken_versions_not_object");
		deepStrictEqual(check.parseBrokenVersions("null"), "broken_versions_not_object");
		deepStrictEqual(check.parseBrokenVersions('{"latest":"bug 1"}'), "broken_versions_bad_version: latest");
		deepStrictEqual(check.parseBrokenVersions('{"1.0.0":" "}'), "broken_versions_no_reason: 1.0.0");
		deepStrictEqual(check.parseBrokenVersions('{"1.0.0":3}'), "broken_versions_no_reason: 1.0.0");
	} },
	{ name: "the-shipped-broken-list-parses-and-names-bug-392", run: ({ check }) => {
		const list = check.parseBrokenVersions(readFileSync(join(ROOT, check.BROKEN_VERSIONS_FILE), "utf8"));
		ok(typeof list === "object" && list["1.1.0-beta.6"]?.startsWith("bug 392"), JSON.stringify(list));
	} },
	{ name: "baseline-walks-down-from-latest-below-the-candidate-past-broken-versions", run: ({ check }) => {
		const doc = (latest: string, ...versions: string[]) => ({ "dist-tags": { latest }, versions: Object.fromEntries(versions.map((v) => [v, {}])) });
		const all = ["0.0.0-stage", "1.1.0-beta.4", "1.1.0-beta.5", "1.1.0-beta.6"];
		deepStrictEqual(check.chooseBaseline("1.2.0-beta", doc("1.1.0-beta.6", ...all), {}), { version: "1.1.0-beta.6", latest: "1.1.0-beta.6", skipped: [] });
		deepStrictEqual(check.chooseBaseline("1.2.0-beta", doc("1.1.0-beta.6", ...all), { "1.1.0-beta.6": "bug 392" }),
			{ version: "1.1.0-beta.5", latest: "1.1.0-beta.6", skipped: [{ version: "1.1.0-beta.6", reason: "bug 392" }] });
		// The candidate itself and anything above it never count, even when latest already points at the candidate.
		deepStrictEqual(check.chooseBaseline("1.1.0-beta.6", doc("1.1.0-beta.6", ...all), { "1.1.0-beta.6": "bug 392" }),
			{ version: "1.1.0-beta.5", latest: "1.1.0-beta.6", skipped: [] });
		// Versions above latest (a prerelease published without the latest tag) are not a baseline.
		deepStrictEqual(check.chooseBaseline("2.0.0", doc("1.1.0-beta.5", ...all, "1.9.0", "not-a-version"), {}), { version: "1.1.0-beta.5", latest: "1.1.0-beta.5", skipped: [] });
		deepStrictEqual(check.chooseBaseline("1.1.0-beta.5", doc("1.1.0-beta.6", ...all), {}), { version: "1.1.0-beta.4", latest: "1.1.0-beta.6", skipped: [] });
		ok(String(check.chooseBaseline("0.0.0-stage", doc("1.1.0-beta.6", ...all), {})).startsWith("baseline_missing"));
		ok(String(check.chooseBaseline("1.1.0-beta.5", doc("1.1.0-beta.6", "1.1.0-beta.4"), { "1.1.0-beta.4": "bug" })).startsWith("baseline_missing"));
		deepStrictEqual(check.chooseBaseline("1.2.0", { versions: { "1.0.0": {} } }, {}), "registry_latest_missing");
		deepStrictEqual(check.chooseBaseline("1.2.0", null, {}), "registry_latest_missing");
		// A registry document with `versions: null` has no versions (seed 134782092 found this case unguarded).
		ok(String(check.chooseBaseline("1.2.0", { "dist-tags": { latest: "1.0.0" }, versions: null }, {})).startsWith("baseline_missing"));
		deepStrictEqual(check.chooseBaseline("x", doc("1.0.0", "1.0.0"), {}), "candidate_version_invalid: x");
	} },
	{ name: "update-prompts-get-the-consent-word-and-y-once-each-time-they-appear", run: ({ check }) => {
		const consent = check.UPDATE_PROMPTS.find((p) => p.name === "consent")!.match;
		deepStrictEqual(check.promptAnswer("업데이트 시작", []), null);
		deepStrictEqual(check.promptAnswer(`안내\n${consent}`, []), { name: "consent", answer: "동의" });
		deepStrictEqual(check.promptAnswer(`안내\n${consent}`, ["consent"]), null);
		deepStrictEqual(check.promptAnswer(`${consent}\n스키마\n계속하려면 y를 입력하세요: `, ["consent"]), { name: "schema", answer: "y" });
		deepStrictEqual(check.promptAnswer(`${consent}\n${consent}`, ["consent"]), { name: "consent", answer: "동의" });
		deepStrictEqual(check.promptAnswer("계속하려면 y를 입력하세요: ", ["schema"]), null);
	} },
	// Operator decision 2026-11-20: test run folders live under ~/.zigmini/qa, never /tmp, the OS temp folder or a new home folder.
	{ name: "test-root-is-never-tmp-the-os-temp-folder-or-a-new-home-folder", run: ({ check }) => {
		const root = check.layout(ID).root;
		for (const bad of ["/tmp/", "/private/tmp/", `${tmpdir()}/`, "/var/folders/"]) ok(!root.startsWith(bad) && !check.QA_ROOT.startsWith(bad), bad);
		strictEqual(join(check.QA_ROOT, ".."), join(homedir(), ".zigmini"));
		ok(root.startsWith(`${check.QA_ROOT}/`), root);
		const source = readFileSync(join(ROOT, SCRIPT_FILE), "utf8");
		for (const banned of ["tmpdir(", '"/tmp', "'/tmp", "`/tmp", '"/private/tmp', "mkdtemp"]) strictEqual(source.includes(banned), false, banned);
	} },
	// Bug 396: launchd-run test services use the production updater's Bun (already allowed by macOS), never the run folder's Bun.
	{ name: "service-bun-is-the-production-updater-program-in-every-run", run: ({ check }) => {
		strictEqual(check.productionUpdaterPlist("/Users/qa"), "/Users/qa/Library/LaunchAgents/com.zigmini.updater.plist");
		const cellar = "/opt/homebrew/Cellar/bun/1.4.2/bin/bun";
		const links: Record<string, string> = { "/opt/homebrew/bin/bun": cellar, [cellar]: cellar };
		const realPath = (path: string) => links[path] ?? null;
		const versionOf = (bun: string) => bun === cellar ? "1.4.2" : "";
		deepStrictEqual(check.chooseServiceBun(cellar, realPath, versionOf), { path: cellar, version: "1.4.2" });
		// A plist that names the Homebrew link gets the resolved file: TCC and process.execPath both use the real path.
		deepStrictEqual(check.chooseServiceBun("/opt/homebrew/bin/bun", realPath, versionOf), { path: cellar, version: "1.4.2" });
		for (const id of [ID, "20261120042546"]) {
			const l = check.layout(id);
			const chosen = check.chooseServiceBun(cellar, realPath, versionOf);
			ok(typeof chosen === "object" && chosen.path === cellar && !chosen.path.startsWith(`${l.root}/`) && chosen.path !== join(l.bunInstall, "bin", "bun"), id);
		}
	} },
	{ name: "service-bun-refuses-a-missing-relative-or-old-program", run: ({ check }) => {
		const real = (path: string) => path.startsWith("/ok/") ? path : null;
		const version = (map: Record<string, string>) => (bun: string) => map[bun] ?? "";
		for (const program of [null, ""]) strictEqual(check.chooseServiceBun(program, real, version({})), "service_bun_unknown: the production updater plist has no program");
		strictEqual(check.chooseServiceBun("bun", real, version({ bun: "1.4.2" })), "service_bun_not_absolute: bun");
		strictEqual(check.chooseServiceBun("/gone/bun", real, version({ "/gone/bun": "1.4.2" })), "service_bun_missing: /gone/bun");
		strictEqual(check.chooseServiceBun("/ok/bun", real, version({ "/ok/bun": "1.3.9" })), "service_bun_too_old: /ok/bun 1.3.9");
		strictEqual(check.chooseServiceBun("/ok/bun", real, version({})), "service_bun_too_old: /ok/bun (no version)");
		deepStrictEqual(check.chooseServiceBun("/ok/bun", real, version({ "/ok/bun": "1.4.0" })), { path: "/ok/bun", version: "1.4.0" });
	} },
	{ name: "zigmini-commands-run-the-installed-zigmini-with-the-service-bun", run: ({ check }) => {
		strictEqual(check.zigminiCommand("/opt/homebrew/Cellar/bun/1.4.2/bin/bun", "update '1.2.0'"),
			`PATH='/opt/homebrew/Cellar/bun/1.4.2/bin':"$PATH" zigmini update '1.2.0'`);
		strictEqual(check.zigminiCommand("/opt/q'a/bin/bun", "--version"), `PATH='/opt/q'\\''a/bin':"$PATH" zigmini --version`);
	} },
	{ name: "bug-776-the-run-folder-is-deleted-and-its-conversations-and-token-usage-stay", run: ({ check }) => withRun(check, (l, qa) => {
		const records = ["home/.omo/agent/sessions/a/child.jsonl", "home/.zigmini/data/gateway.sqlite", "home/.zigmini/data/gateway.sqlite-wal", "home/.zigmini/sessions/main.jsonl"];
		for (const file of [...records, "home/.zigmini/notes.txt", "home/.zigmini/omo/node_modules/p/data.jsonl", "home/.bun/install/cache/p/data.jsonl"]) put(join(l.root, file), file);
		const outside = join(qa, "outside");
		put(join(outside, "other.jsonl"), "not of this run");
		symlinkSync(outside, join(l.root, "link"));
		deepStrictEqual(check.recordFiles(l.root).sort(), records);
		const notes: string[] = [];
		deepStrictEqual(check.removeRun(l, (line) => notes.push(line)), []);
		strictEqual(existsSync(l.root), false);
		const kept = join(qa, "records", readdirSync(join(qa, "records"))[0]!);
		deepStrictEqual(notes, [`records 4 -> ${kept}`, `delete ${l.root}`]);
		for (const file of records) strictEqual(readFileSync(join(kept, file), "utf8"), file);
		strictEqual(readFileSync(join(outside, "other.jsonl"), "utf8"), "not of this run");
	}) },
	{ name: "bug-776-a-run-without-records-leaves-no-records-folder-and-a-single-record-is-reported", run: ({ check }) => withRun(check, (l, qa) => {
		put(join(l.root, "work/app.txt"), "x");
		const notes: string[] = [];
		deepStrictEqual(check.removeRun(l, (line) => notes.push(line)), []);
		deepStrictEqual([notes, existsSync(l.root), existsSync(join(qa, "records"))], [[`delete ${l.root}`], false, false]);
		put(join(l.root, "only.jsonl"), "x");
		notes.length = 0;
		deepStrictEqual(check.removeRun(l, (line) => notes.push(line)), []);
		deepStrictEqual(notes, [`records 1 -> ${join(qa, "records", readdirSync(join(qa, "records"))[0]!)}`, `delete ${l.root}`]);
	}) },
	{ name: "bug-776-a-run-folder-that-links-elsewhere-is-not-deleted", run: ({ check }) => withRun(check, (l, qa) => {
		const other = join(qa, "other");
		put(join(other, "main.jsonl"), "theirs");
		symlinkSync(other, l.root);
		deepStrictEqual(check.removeRun(l, () => {}), [`run_folder_not_own: ${l.root}`]);
		deepStrictEqual([readFileSync(join(l.root, "main.jsonl"), "utf8"), existsSync(join(qa, "records"))], ["theirs", false]);
	}) },
	{ name: "bug-776-a-record-whose-copy-differs-keeps-the-run-folder", run: ({ check }) => withRun(check, (l) => {
		const first = join(l.root, "a.jsonl"), second = join(l.root, "b.jsonl");
		put(first, "whole");
		put(second, "whole");
		const cut = (from: string, to: string) => from === second ? writeFileSync(to, "who") : copyFileSync(from, to);
		deepStrictEqual(check.removeRun(l, () => {}, cut), [`record_not_kept: ${second}`]);
		deepStrictEqual([readFileSync(first, "utf8"), readFileSync(second, "utf8")], ["whole", "whole"]);
	}) },
	{ name: "bug-789-the-fake-model-and-the-sign-in-gate-listen-from-their-one-file-in-the-run-folder", run: ({ check }) => withPrograms(check, async (l, start) => {
		const model = freePort(), gate = freePort();
		for (const [file, port, env] of [
			["fake-model.ts", model, { FAKE_MODEL_PORT: String(model) }],
			["fake-oauth-provider.ts", gate, { FAKE_AUTH_PORT: String(gate), FAKE_AUTH_UPSTREAM: `http://127.0.0.1:${model}`, FAKE_AUTH_LOG: join(l.work, "fake-auth.jsonl") }],
		] as const) {
			const script = await check.bundleProgram(join(ROOT, "test/fixtures", file), l.work);
			strictEqual(script, join(l.work, file));
			await check.waitListening(start(script, env), port, file);
		}
	}) },
	{ name: "bug-789-a-program-takes-the-files-it-imports-along-and-works-in-the-run-folder", run: ({ check }) => withPrograms(check, async (l, start) => {
		const source = join(l.home, "source"), port = freePort();
		put(join(source, "program.ts"), `import { port } from "./deep/port.ts";
Bun.serve({ hostname: "127.0.0.1", port: port(), fetch: () => Response.json([process.cwd(), process.env.HOME, process.env.PATH]) });\n`);
		put(join(source, "deep/port.ts"), "export const port = (): number => Number(process.env.PROGRAM_PORT);\n");
		const script = await check.bundleProgram(join(source, "program.ts"), l.work);
		rmSync(source, { recursive: true });
		await check.waitListening(start(script, { PROGRAM_PORT: String(port) }), port, "program");
		deepStrictEqual(await (await fetch(`http://127.0.0.1:${port}`)).json(), [realpathSync(l.work), l.home, check.SYSTEM_PATH]);
		deepStrictEqual(readdirSync(l.work).sort(), ["program.ts", "program.ts.err"]);
	}) },
	// No limit here: a wait that doesn't notice the end of the program would never come back.
	{ name: "bug-789-a-program-that-ends-before-it-listens-fails-at-once-with-its-exit-and-its-words", run: ({ check }) => withPrograms(check, async (l, start) => {
		// 13 lines: the last 12 are kept.
		put(join(l.work, "exits.ts"), "for (let line = 1; line <= 13; line++) console.error(`line ${line}`);\nprocess.exit(7);\n");
		const words = Array.from({ length: 12 }, (_, index) => `line ${index + 2}`).join(" / ");
		put(join(l.work, "killed.ts"), `process.kill(process.pid, "SIGKILL");\n`);
		await rejects(check.waitListening(start(join(l.work, "exits.ts")), freePort(), "모델", Infinity), { message: `모델이 포트를 열기 전에 끝났습니다(종료 7): ${words}` });
		await rejects(check.waitListening(start(join(l.work, "killed.ts")), freePort(), "모델", Infinity), { message: "모델이 포트를 열기 전에 끝났습니다(종료 SIGKILL): " });
	}) },
	{ name: "bug-789-a-program-that-lives-but-never-listens-fails-at-the-limit", run: ({ check }) => withPrograms(check, async (l, start) => {
		put(join(l.work, "silent.ts"), "setInterval(() => {}, 1_000);\n");
		const port = freePort();
		// The program is ended after the first look. Without time left that look decides; with any time left a second one sees the end.
		for (const [limit, message] of [[0, `모델이 ${port} 포트에서 응답하지 않습니다`], [1, "모델이 포트를 열기 전에 끝났습니다(종료 SIGKILL): "]] as const) {
			const program = start(join(l.work, "silent.ts"));
			const refused = rejects(check.waitListening(program, port, "모델", limit), { message });
			program.child.kill("SIGKILL");
			await refused;
		}
	}) },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ check: await import(join(root, SCRIPT_FILE)) as Modules["check"] });
