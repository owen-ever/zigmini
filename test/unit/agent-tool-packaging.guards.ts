import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { cpSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as Installer from "../../src/engine/install.ts";
import type * as Shape from "../../scripts/package-shape.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { installFixture } from "../fixtures/engine-install.ts";
import { engineHostSource } from "../fixtures/engine-install-host.ts";

// 294 item 13: the pinned engine must prove the agent tool authority before `current` moves, and the package must carry
// the engine patch set, the sandbox profile and the runtime files. The guards take the code under test as a parameter.

export type Modules = typeof Installer & typeof Shape;

const ROOT = join(import.meta.dir, "..", "..");
const CAPABILITY = "agent_tool_authority";
const POLICY = { revision: 1, grants: [], missing: "deny" };
const QUICKJS = "node_modules/quickjs-wasi/package.json";
const MISSING_MESSAGE = new RegExp(`^engine_capability_missing:${CAPABILITY}$`);
const MISSING = new RegExp(`^Error: engine_capability_missing:${CAPABILITY}$`);

/** The fixture host plus the policy command: `ack` decides what the engine acknowledges; null keeps the stock refusal. */
function policyHost(ack: string | null): string {
	const source = engineHostSource();
	return ack === null ? source : source.split('case "close_session":').join(`case "zgw.agent_tool_policy": data = ${ack}; break;\n        case "close_session":`);
}
const EXACT_ACK = "{revision:command.policy.revision,grants:command.policy.grants.length,missing:command.policy.missing}";

function withQuickjs(stock: string): void {
	mkdirSync(join(stock, "node_modules/quickjs-wasi"), { recursive: true });
	writeFileSync(join(stock, QUICKJS), '{"name":"quickjs-wasi","version":"3.6.2"}\n');
}

function candidateDir(dir: string, quickjs: boolean): string {
	if (quickjs) withQuickjs(dir);
	return dir;
}

/** A command function recording each call and answering with `answer` (or throwing it when it is an Error). */
function fakeCommand(answer: unknown) {
	const calls: { type: string; params: Record<string, unknown> }[] = [];
	const command = async (type: string, params: Record<string, unknown>) => {
		calls.push({ type, params });
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { calls, command };
}

const leftovers = (omo: string) => readdirSync(omo).filter((name) => name.startsWith("."));

const BINDING_CAPABILITY = "agent_tool_authority_binding";
const BINDING_MISSING = new RegExp(`^Error: engine_capability_missing:${BINDING_CAPABILITY}$`);
const PROBE_IDENTITY = { role: "agent", agentId: "zigmini-install-probe", convId: "zigmini-install-probe" };
const PROBE_BINDING = { ...PROBE_IDENTITY, convEpoch: 1, lifecycleEpoch: 1, durableSessionId: "durable-1", sessionIncarnation: "probe", gatewayGeneration: "probe" };

/**
 * A managed-binding engine as a command function: open_session answers `managed-1`, get_state names the durable id, a policy
 * without a binding is refused, an install answers `installed` with a digest and the activate of that digest answers `active`.
 * `change` replaces one step's answer (an Error is thrown) to show that step decides the proof.
 */
function bindingEngine(change: Partial<Record<string, unknown>> = {}) {
	const calls: { type: string; params: Record<string, unknown> }[] = [];
	const answers: Record<string, unknown> = {
		open_session: { sessionId: "managed-1" },
		get_state: { sessionId: "durable-1" },
		unbound: new Error("agent_policy_binding_required"),
		install: { phase: "installed", digest: "d1", binding: "b1" },
		activate: { phase: "active", digest: "d1", binding: "b1" },
		close_session: {},
		...change,
	};
	const command = async (type: string, params: Record<string, unknown>) => {
		calls.push({ type, params });
		const key = type === "zgw.agent_tool_policy" ? (params.binding === undefined ? "unbound" : "install") : type === "zgw.agent_tool_activate" ? "activate" : type;
		const answer = answers[key];
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { calls, command };
}

const AUTH_CAPABILITY = "auth_rpc";
const AUTH_MISSING_MESSAGE = new RegExp(`^engine_capability_missing:${AUTH_CAPABILITY}$`);
const AUTH_MISSING = new RegExp(`^Error: engine_capability_missing:${AUTH_CAPABILITY}$`);
const PROVIDERS = { providers: [{ id: "zgw-fake", name: "Fake provider", authType: "api_key" }] };

/**
 * Web onboarding todo 5: the engine's auth RPC as a command function. get_auth_providers answers `providers`, login_cancel
 * answers {}; `change` replaces one answer (an Error is thrown). Any other command, login_start included, is refused.
 */
function authEngine(change: Partial<Record<string, unknown>> = {}) {
	const calls: { type: string; params: Record<string, unknown> }[] = [];
	const answers: Record<string, unknown> = { get_auth_providers: PROVIDERS, login_cancel: {}, ...change };
	const command = async (type: string, params: Record<string, unknown>) => {
		calls.push({ type, params });
		if (!Object.hasOwn(answers, type)) throw new Error("unexpected-command");
		const answer = answers[type];
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { calls, command };
}
const AUTH_CALLS = (sessionId: string) => [
	{ type: "get_auth_providers", params: { sessionId } },
	{ type: "login_cancel", params: { sessionId, provider: "zgw-probe-none" } },
];

/** The fixture host with its get_auth_providers answer replaced by `data` (a JS expression). */
function authHost(data: string): string {
	const source = engineHostSource();
	const original = source.match(/case "get_auth_providers": data = .*; break;/)?.[0];
	if (original === undefined) throw new Error("fixture_host_without_auth_rpc");
	return source.split(original).join(`case "get_auth_providers": data = ${data}; break;`);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "exact-policy-acknowledgement-with-quickjs-proves-the-capability", async run(m) {
		const f = installFixture();
		try {
			const { calls, command } = fakeCommand({ revision: 1, grants: 0, missing: "deny" });
			await m.proveCapabilities(command, "probe-session", candidateDir(f.stock, true), [CAPABILITY]);
			deepStrictEqual(calls, [{ type: "zgw.agent_tool_policy", params: { sessionId: "probe-session", policy: POLICY } }]);
			const none = fakeCommand(new Error("never called"));
			await m.proveCapabilities(none.command, "probe-session", f.stock, []);
			strictEqual(none.calls.length, 0);
		} finally { f.clean(); }
	} },
	{ name: "a-wrong-acknowledgement-a-failed-command-or-no-quickjs-is-a-missing-capability", async run(m) {
		const f = installFixture();
		try {
			for (const answer of [{ revision: 2, grants: 0, missing: "deny" }, { revision: 1, grants: 1, missing: "deny" },
				{ revision: 1, grants: 0, missing: "hold" }, { revision: "1", grants: 0, missing: "deny" }, null, "ok"]) {
				await rejects(m.proveCapabilities(fakeCommand(answer).command, "s", candidateDir(f.stock, true), [CAPABILITY]), MISSING);
			}
			const cause = new Error("unexpected-command");
			await rejects(m.proveCapabilities(fakeCommand(cause).command, "s", f.stock, [CAPABILITY]),
				(error: Error) => MISSING_MESSAGE.test(error.message) && error.cause === cause);
			const bare = installFixture();
			try {
				const unread = fakeCommand({ revision: 1, grants: 0, missing: "deny" });
				await rejects(m.proveCapabilities(unread.command, "s", bare.stock, [CAPABILITY]), MISSING);
				strictEqual(unread.calls.length, 0);
			} finally { bare.clean(); }
		} finally { f.clean(); }
	} },
	{ name: "an-unknown-required-capability-refuses-instead-of-passing", async run(m) {
		const f = installFixture();
		try {
			for (const name of ["agent_tool_future", "constructor", "toString"]) {
				const { calls, command } = fakeCommand({ revision: 1, grants: 0, missing: "deny" });
				await rejects(m.proveCapabilities(command, "s", candidateDir(f.stock, true), [name]), new RegExp(`^Error: engine_capability_unknown:${name}$`));
				strictEqual(calls.length, 0);
			}
		} finally { f.clean(); }
	} },
	{ name: "pin-capabilities-accept-only-a-list-of-names", run(m) {
		deepStrictEqual(m.pinCapabilities({}), []);
		deepStrictEqual(m.pinCapabilities({ capabilities: [CAPABILITY] }), [CAPABILITY]);
		for (const capabilities of [CAPABILITY, [1], [CAPABILITY, null], { 0: CAPABILITY }]) {
			throws(() => m.pinCapabilities({ capabilities }), /^Error: engine_pin_invalid:capabilities$/);
		}
	} },
	{ name: "the-shipping-pin-requires-the-agent-tool-authority-its-managed-binding-and-the-auth-rpc", run(m) {
		const pin = JSON.parse(readFileSync(join(ROOT, "src/engine/compat.json"), "utf8"));
		deepStrictEqual(m.pinCapabilities(pin), [CAPABILITY, BINDING_CAPABILITY, AUTH_CAPABILITY]);
	} },
	{ name: "auth-rpc-a-provider-array-and-a-cancelled-login-prove-the-capability-without-starting-a-login", async run(m) {
		for (const listed of [PROVIDERS, { providers: [] }]) {
			const { calls, command } = authEngine({ get_auth_providers: listed });
			await m.proveCapabilities(command, "smoke-1", "/candidate", [AUTH_CAPABILITY], "/scratch");
			deepStrictEqual(calls, AUTH_CALLS("smoke-1"));
		}
	} },
	{ name: "auth-rpc-a-missing-provider-array-or-a-failed-command-is-a-missing-capability", async run(m) {
		for (const listed of [undefined, null, {}, { providers: {} }, { providers: "zgw-fake" }, { providers: null }, [PROVIDERS]]) {
			const { calls, command } = authEngine({ get_auth_providers: listed });
			await rejects(m.proveCapabilities(command, "smoke-1", "/candidate", [AUTH_CAPABILITY]), AUTH_MISSING, JSON.stringify(listed));
			deepStrictEqual(calls, AUTH_CALLS("smoke-1").slice(0, 1), JSON.stringify(listed));
		}
		for (const [type, count] of [["get_auth_providers", 1], ["login_cancel", 2]] as const) {
			const cause = new Error("unexpected-command");
			const { calls, command } = authEngine({ [type]: cause });
			await rejects(m.proveCapabilities(command, "smoke-1", "/candidate", [AUTH_CAPABILITY]),
				(error: Error) => AUTH_MISSING_MESSAGE.test(error.message) && error.cause === cause, type);
			deepStrictEqual(calls, AUTH_CALLS("smoke-1").slice(0, count), type);
		}
	} },
	{ name: "auth-rpc-the-install-smoke-pins-an-engine-that-answers-it-and-refuses-one-without-providers", async run(m) {
		const f = installFixture();
		try {
			symlinkSync("previous", join(f.omo, "current"));
			writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), authHost("{}"));
			await rejects(m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000, capabilities: [AUTH_CAPABILITY] } }), AUTH_MISSING);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
			deepStrictEqual(leftovers(f.omo), []);
			rmSync(join(f.omo, "1.0.0-zgw"), { recursive: true, force: true });
			writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource());
			strictEqual(await m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000, capabilities: [AUTH_CAPABILITY] } }), "1.0.0-zgw");
			strictEqual(readlinkSync(join(f.omo, "current")), "1.0.0-zgw");
			deepStrictEqual(leftovers(f.omo), []);
		} finally { f.clean(); }
	} },
	{ name: "a-managed-session-that-refuses-an-unbound-policy-and-activates-its-exact-install-proves-the-binding", async run(m) {
		const { calls, command } = bindingEngine();
		await m.proveCapabilities(command, "smoke-1", "/candidate", [BINDING_CAPABILITY], "/scratch");
		const policy = { revision: 1, grants: [], missing: "deny" };
		deepStrictEqual(calls, [
			{ type: "open_session", params: { cwd: "/scratch", kind: "interactive", context: { zgw_tool_binding: JSON.stringify(PROBE_IDENTITY) } } },
			{ type: "get_state", params: { sessionId: "managed-1" } },
			{ type: "zgw.agent_tool_policy", params: { sessionId: "managed-1", policy } },
			{ type: "zgw.agent_tool_policy", params: { sessionId: "managed-1", policy, binding: PROBE_BINDING } },
			{ type: "zgw.agent_tool_activate", params: { sessionId: "managed-1", binding: PROBE_BINDING, revision: 1, digest: "d1" } },
			{ type: "close_session", params: { sessionId: "managed-1" } },
		]);
	} },
	{ name: "an-unmanaged-creation-a-wrong-install-or-a-wrong-activate-is-a-missing-binding-and-the-probe-session-is-closed", async run(m) {
		const wrong: Partial<Record<string, unknown>>[] = [
			{ unbound: { revision: 1, grants: 0, missing: "deny" } },
			{ install: { phase: "active", digest: "d1" } }, { install: { phase: "installed" } }, { install: new Error("agent_policy_binding_invalid") },
			{ activate: { phase: "installed", digest: "d1" } }, { activate: { phase: "active", digest: "d2" } }, { activate: new Error("agent_policy_activate_mismatch") },
			{ get_state: { sessionId: 1 } }, { get_state: null },
		];
		for (const change of wrong) {
			const { calls, command } = bindingEngine(change);
			await rejects(m.proveCapabilities(command, "smoke-1", "/candidate", [BINDING_CAPABILITY], "/scratch"), BINDING_MISSING, JSON.stringify(change));
			deepStrictEqual(calls.at(-1), { type: "close_session", params: { sessionId: "managed-1" } }, JSON.stringify(change));
			strictEqual(calls.filter((call) => call.type === "close_session").length, 1);
		}
		for (const opened of [null, {}, { sessionId: 7 }]) {
			const { calls, command } = bindingEngine({ open_session: opened });
			await rejects(m.proveCapabilities(command, "smoke-1", "/candidate", [BINDING_CAPABILITY]), BINDING_MISSING);
			deepStrictEqual(calls.map((call) => call.type), ["open_session"]);
			deepStrictEqual(calls[0]!.params, { kind: "interactive", context: { zgw_tool_binding: JSON.stringify(PROBE_IDENTITY) } });
		}
	} },
	{ name: "an-engine-without-the-policy-command-is-refused-before-current-moves-and-running-engines-survive", async run(m) {
		const f = installFixture();
		const running = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
		try {
			writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), policyHost(null));
			withQuickjs(f.stock);
			symlinkSync("previous", join(f.omo, "current"));
			await rejects(m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000, capabilities: [CAPABILITY] } }), MISSING);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
			deepStrictEqual(leftovers(f.omo), []);
			strictEqual(running.exitCode, null);
		} finally {
			running.kill("SIGKILL");
			await running.exited;
			f.clean();
		}
	} },
	{ name: "an-engine-that-acknowledges-the-policy-is-pinned", async run(m) {
		const f = installFixture();
		try {
			writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), policyHost(EXACT_ACK));
			withQuickjs(f.stock);
			symlinkSync("previous", join(f.omo, "current"));
			strictEqual(await m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000, capabilities: [CAPABILITY] } }), "1.0.0-zgw");
			strictEqual(readlinkSync(join(f.omo, "current")), "1.0.0-zgw");
			deepStrictEqual(leftovers(f.omo), []);
		} finally { f.clean(); }
	} },
	{ name: "installing-the-pinned-version-applies-the-pin-capabilities-by-default", async run(m) {
		const pin = JSON.parse(readFileSync(join(ROOT, "src/engine/compat.json"), "utf8")) as { omo: string };
		const f = installFixture();
		try {
			const stock = join(f.omo, pin.omo);
			renameSync(f.stock, stock);
			rmSync(join(stock, "node_modules/.bin/omo"));
			symlinkSync(join(stock, "node_modules/omo-ai/bin/omo.js"), join(stock, "node_modules/.bin/omo"));
			writeFileSync(join(stock, "node_modules/omo-ai/bin/omo.js"), policyHost(null).split("omo 1.0.0 (engine").join(`omo ${pin.omo} (engine`));
			withQuickjs(stock);
			cpSync(f.manifestPath, join(f.patches, `omo-${pin.omo}-gateway-port.manifest.json`));
			symlinkSync("previous", join(f.omo, "current"));
			await rejects(m.installEngine({ home: f.home, patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000 } }), MISSING);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
			// Another version (the fixture stock) carries no pin capabilities and still installs.
			const other = installFixture();
			try {
				writeFileSync(join(other.stock, "node_modules/omo-ai/bin/omo.js"), policyHost(null));
				strictEqual(await m.installEngine({ home: other.home, version: "1.0.0", patchDir: other.patches, acceptLicense: true, smoke: { timeoutMs: 5000 } }), "1.0.0-zgw");
			} finally { other.clean(); }
		} finally { f.clean(); }
	} },
	{ name: "engine-patch-files-name-the-manifest-and-every-patch-under-the-patch-folder", run(m) {
		deepStrictEqual(m.enginePatchFiles("5.1.51", ["a.patch", "b-2.patch"]), [
			"host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json", "host/omo-check/patches/a.patch", "host/omo-check/patches/b-2.patch"]);
		for (const [version, patches] of [["5.1", ["a.patch"]], ["5.1.51-zgw.6", ["a.patch"]], ["5.1.51", []], ["5.1.51", ["../a.patch"]], ["5.1.51", ["a.diff"]], ["5.1.51", ["sub/a.patch"]]] as const) {
			throws(() => m.enginePatchFiles(version, patches));
		}
	} },
	{ name: "engine-pack-violations-report-each-missing-file-by-name", run(m) {
		const required = ["host/omo-bridge/agent-execution.sb", "host/omo-check/patches/x.patch"];
		deepStrictEqual(m.findEnginePackViolations({ files: [...required, "src/main.ts"], size: 1 }, required), []);
		deepStrictEqual(m.findEnginePackViolations({ files: ["src/main.ts"], size: 1 }, required), required.map((file) => `missing: ${file}`));
		deepStrictEqual(m.findEnginePackViolations({ files: [required[1]!], size: 1 }, required), [`missing: ${required[0]}`]);
	} },
	{ name: "a-malformed-pin-or-manifest-is-refused-by-name", run(m) {
		const f = installFixture();
		try {
			mkdirSync(join(f.home, "src/engine"), { recursive: true });
			mkdirSync(join(f.home, "host/omo-check/patches"), { recursive: true });
			const write = (pin: unknown, manifest: unknown) => {
				writeFileSync(join(f.home, "src/engine/compat.json"), JSON.stringify(pin));
				writeFileSync(join(f.home, "host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json"), JSON.stringify(manifest));
			};
			write({ omo: "5.1.51" }, { patches: ["a.patch"] });
			deepStrictEqual(m.readEnginePackageFiles(f.home).slice(-2), ["host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json", "host/omo-check/patches/a.patch"]);
			write({ senpi: "x" }, { patches: ["a.patch"] });
			throws(() => m.readEnginePackageFiles(f.home), /^Error: engine_pin_invalid$/);
			for (const patches of ["a.patch", undefined, { 0: "a.patch" }, [1], ["a.patch", null]]) {
				write({ omo: "5.1.51" }, { patches });
				throws(() => m.readEnginePackageFiles(f.home), /^Error: engine_manifest_invalid$/);
			}
		} finally { f.clean(); }
	} },
	{ name: "an-artifact-manifest-needs-no-patch-file-in-the-package-and-a-broken-one-is-refused", run(m) {
		const f = installFixture();
		try {
			const path = "host/omo-check/patches/omo-5.1.188-gateway-port.manifest.json";
			mkdirSync(join(f.home, "src/engine"), { recursive: true });
			mkdirSync(join(f.home, "host/omo-check/patches"), { recursive: true });
			writeFileSync(join(f.home, "src/engine/compat.json"), JSON.stringify({ omo: "5.1.188" }));
			const read = (manifest: unknown) => {
				writeFileSync(join(f.home, path), JSON.stringify(manifest));
				return m.readEnginePackageFiles(f.home);
			};
			const artifact = { sha256: "a".repeat(64), size: 1, urls: ["https://example.com/engine.tar.gz"], packages: {} };
			deepStrictEqual(read({ revision: 1, artifact }), [...m.AGENT_TOOL_RUNTIME_FILES, path]);
			throws(() => read({ revision: 1, artifact, patches: ["a.patch"] }), /^Error: engine_manifest_two_kinds$/);
			throws(() => read({ revision: 0, artifact }), /^Error: engine_revision_invalid/);
			throws(() => read({ revision: 1, artifact: null }), /^Error: engine_manifest_invalid:artifact\.sha256$/);
			for (const [field, value] of [["sha256", "a"], ["size", 0], ["urls", "https://example.com/engine.tar.gz"], ["packages", null]] as const) {
				throws(() => read({ revision: 1, artifact: { ...artifact, [field]: value } }), new RegExp(`^Error: engine_manifest_invalid:artifact\\.${field}$`));
			}
		} finally { f.clean(); }
	} },
	{ name: "the-repository-package-list-carries-the-authority-patch-sandbox-profile-and-runtime", run(m) {
		const files = m.readEnginePackageFiles(ROOT);
		const { omo } = JSON.parse(readFileSync(join(ROOT, "src/engine/compat.json"), "utf8")) as { omo: string };
		const manifest = `host/omo-check/patches/omo-${omo}-gateway-port.manifest.json`;
		// An artifact engine has the authority patch built in.
		const built = (JSON.parse(readFileSync(join(ROOT, manifest), "utf8")) as { artifact?: unknown }).artifact !== undefined;
		for (const file of [...(built ? [] : [`host/omo-check/patches/omo-${omo}-agent-tool-authority.patch`]), manifest,
			"host/omo-bridge/agent-execution.sb", "host/omo-bridge/agent-execution.ts", "host/omo-bridge/agent-tool-permissions.ts", "src/engine/compat.json"]) {
			ok(files.includes(file), file);
		}
		deepStrictEqual(files.slice(0, m.AGENT_TOOL_RUNTIME_FILES.length), [...m.AGENT_TOOL_RUNTIME_FILES]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/install.ts", anchor: "const CAPABILITY_PROBES:" },
	{ file: "src/engine/install.ts", anchor: "export async function proveCapabilities(" },
	{ file: "src/engine/install.ts", anchor: "export function pinCapabilities(" },
	{ file: "src/engine/install.ts", anchor: "const capabilities = options.smoke?.capabilities", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "await bounded(proveCapabilities(", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "await smokeEngine(options.home, candidate, {", lines: 1 },
	{ file: "scripts/package-shape.ts", anchor: "export function enginePatchFiles(" },
	{ file: "scripts/package-shape.ts", anchor: "export function readEnginePackageFiles(" },
	{ file: "scripts/package-shape.ts", anchor: "export function findEnginePackViolations(" },
];

/** Imports the modules under test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	...await import(join(src, "engine/install.ts")),
	...await import(join(root, "scripts/package-shape.ts")),
});
