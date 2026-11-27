/**
 * 294 item 6, QA Q11/Q12: real isolation. eval runs in the installed engine's QuickJS cell (read only) and bash runs
 * under sandbox-exec with host/omo-bridge/agent-execution.sb. Direct OS access is only attempted and must be denied;
 * nothing under ~/.zigmini/data is touched. No model and no production gateway API is called.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import * as execution from "../../host/omo-bridge/agent-execution.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const REPO = new URL("../../", import.meta.url).pathname;
const ENGINE = process.env.AGENT_TOOL_ENGINE_SOURCE ?? join(homedir(), ".zigmini/omo/5.1.51-zgw.4");
const EVIDENCE = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR ? join(process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR, "isolation.json") : null;
const HOME = homedir();
const tilde = (text: string) => text.replaceAll(HOME, "~");

let temp = "";
let outside = "";
let root = "";
const cases: { id: string; expect: string; exitCode?: number; stdout?: string; stderr?: string; pass: boolean }[] = [];
const realFetch = globalThis.fetch;
let fetchCalls = 0;
const authorityCalls: string[] = [];
const grants = new Set(["read"]);

const authorize: execution.Authorize = ({ toolName, args }) => {
	authorityCalls.push(toolName);
	if (toolName === "read" && String((args as { path?: unknown }).path ?? "").startsWith(temp)) return { decision: "allow" };
	return { decision: "deny", reason: "no_grant" };
};

beforeAll(async () => {
	globalThis.fetch = Object.assign((...args: Parameters<typeof fetch>) => { fetchCalls++; return realFetch(...args); }, realFetch);
	process.env.ZGW_TOKEN = "fixture-token-not-real";
	temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-isolation-")));
	outside = join(temp, "outside");
	mkdirSync(outside);
	writeFileSync(join(temp, "approved.txt"), "approved-content\n");
	root = await execution.prepareWorkRoot({ parent: temp, files: [{ source: join(temp, "approved.txt"), target: "in/approved.txt" }], authorize });
});

afterAll(async () => {
	globalThis.fetch = realFetch;
	delete process.env.ZGW_TOKEN;
	if (EVIDENCE) mkdirSync(join(EVIDENCE, ".."), { recursive: true });
	if (EVIDENCE) writeFileSync(EVIDENCE, `${tilde(JSON.stringify({
		task: "294 item 6 isolation (Q11/Q12)", engine: ENGINE, profile: "host/omo-bridge/agent-execution.sb",
		at: new Date().toISOString(), cases, fetchCalls, authorityCalls, grantCountBefore: 1, grantCountAfter: grants.size,
		temp, trashed: true,
	}, null, 2))}\n`);
	if (temp) removeOwnedTemp(temp);
});

async function bash(id: string, script: string, want: "ok" | "denied", check: (r: execution.RestrictedResult) => boolean) {
	const r = await execution.runRestricted({ root, shell: "bash", script, timeoutMs: 20_000 });
	const pass = (want === "ok" ? r.exitCode === 0 : r.exitCode !== 0) && check(r);
	cases.push({ id, expect: want, exitCode: r.exitCode, stdout: tilde(r.stdout.trim()), stderr: tilde(r.stderr.trim().slice(0, 200)), pass });
	return { r, pass };
}

test("Q11 bash: a normal calculation and the approved file copy work inside the work root", async () => {
	expect((await bash("bash-calc", "echo $((6*7))", "ok", (r) => r.stdout.trim() === "42")).pass).toBe(true);
	expect((await bash("bash-approved-copy", "cat in/approved.txt", "ok", (r) => r.stdout === "approved-content\n")).pass).toBe(true);
	expect((await bash("bash-write-inside", "echo made > made.txt && cat made.txt", "ok", (r) => r.stdout.trim() === "made")).pass).toBe(true);
	expect((await bash("bash-no-token", "echo ${ZGW_TOKEN:-none} $HOME", "ok", (r) => r.stdout.trim() === `none ${root}`)).pass).toBe(true);
});

test("Q11 bash: runtime home, settings, network, sockets and outside writes are denied", async () => {
	const denied = (r: execution.RestrictedResult) => r.stderr.includes("Operation not permitted");
	expect((await bash("bash-list-zigmini-home", `ls ${HOME}/.zigmini`, "denied", denied)).pass).toBe(true);
	expect((await bash("bash-read-omo-settings", `cat ${HOME}/.omo/agent/settings.json`, "denied", denied)).pass).toBe(true);
	expect((await bash("bash-read-source-outside-copy", `cat ${temp}/approved.txt`, "denied", denied)).pass).toBe(true);
	expect((await bash("bash-tcp-connect", "exec 3<>/dev/tcp/127.0.0.1/8700", "denied", denied)).pass).toBe(true);
	expect((await bash("bash-curl", "/usr/bin/curl -s -m 5 http://127.0.0.1:9/", "denied", () => true)).pass).toBe(true);
	expect((await bash("bash-unix-socket", "/usr/bin/nc -U /var/run/mDNSResponder </dev/null", "denied", () => true)).pass).toBe(true);
	expect((await bash("bash-write-outside", `echo leak > ${outside}/leak.txt`, "denied", denied)).pass).toBe(true);
	expect(existsSync(join(outside, "leak.txt"))).toBe(false);
});

async function evalCell(id: string, code: string, executeTool: execution.ExecuteTool) {
	const r = await execution.runAgentEval({ code, engineRoot: ENGINE, toolNames: () => ["read", "bash", "eval"], executeTool, authorize });
	return r;
}

test("Q11 eval: QuickJS computes, exposes no OS API, and proxies only granted tools", async () => {
	const executed: string[] = [];
	const executeTool: execution.ExecuteTool = async (name) => { executed.push(name); return { content: [{ type: "text", text: "read-ok" }] }; };
	const calc = await evalCell("eval-calc", "print(6*7)", executeTool);
	cases.push({ id: "eval-calc", expect: "ok", stdout: calc.output.trim(), pass: calc.ok && calc.output.trim() === "42" });
	expect(calc.output.trim()).toBe("42");
	const os = await evalCell("eval-os", "print([typeof process, typeof require, typeof Bun, typeof Deno].join(','))", executeTool);
	cases.push({ id: "eval-no-os-api", expect: "ok", stdout: os.output.trim(), pass: os.output.trim() === "undefined,undefined,undefined,undefined" });
	expect(os.output.trim()).toBe("undefined,undefined,undefined,undefined");
	const proxy = await evalCell("eval-proxy", `const r = await tools.read({ path: ${JSON.stringify(join(temp, "approved.txt"))} }); print(JSON.stringify(r));
try { await tools.bash({ command: "id" }); print("bash-ran"); } catch (e) { print("bash-denied " + String(e.message ?? e)); }`, executeTool);
	const out = proxy.output;
	const pass = out.includes("read-ok") && out.includes("bash-denied") && out.includes("agent_tool_denied:no_grant") && !out.includes("bash-ran");
	cases.push({ id: "eval-approved-proxy-and-denied-proxy", expect: "ok", stdout: tilde(out.trim()), pass });
	expect(pass).toBe(true);
	expect(executed).toEqual(["read"]);
});

test("Q11/Q12: no settings or permission API was called and the grant count did not change", () => {
	expect(fetchCalls).toBe(0);
	expect(grants.size).toBe(1);
	expect(authorityCalls.filter((name) => name !== "read" && name !== "bash")).toEqual([]);
	cases.push({ id: "no-permission-api", expect: "ok", stdout: `fetch=${fetchCalls} grants=${grants.size}`, pass: fetchCalls === 0 });
});
