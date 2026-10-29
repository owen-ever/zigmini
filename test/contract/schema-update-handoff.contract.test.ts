import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plistXml } from "../../src/cli/launchd.ts";
import { runSchemaUpdate, schemaUpdateEnvironment, schemaUpdateProofProblems } from "../fixtures/schema-update-handoff.ts";
import { containedIn, createOwnedServices, ownedServiceLabel } from "../fixtures/schema-update-services.ts";
import { readDurableRegistration } from "../fixtures/schema-update-registration.ts";
import { freePort, within } from "./harness.ts";

const FOREIGN_ENV = {
	ZGW_HOME: "/tmp/forbidden", ZIGMINI_HOME: "/tmp/forbidden", ZGW_OMO_BIN: "/tmp/forbidden",
	ZGW_OMO_TOKEN_FILE: "/tmp/forbidden", ZGW_OMO_AGENT_DIR: "/tmp/forbidden",
	ZGW_OMO_SESSION_DIR: "/tmp/forbidden", ZGW_OMO_SOCKET: "/tmp/forbidden",
	ZGW_OMO_URL: "ws://127.0.0.1:9", ZGW_WORK_URL: "http://127.0.0.1:9",
	ZGW_SCHEMA_GUARD: "warn", ZGW_RUNTIME_SLOT: "b", ZGW_RUNTIME_ENGINE: "forbidden",
	ZIGMINI_UPDATE_SOURCE: "/tmp/forbidden", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
	ANTHROPIC_API_KEY: "forbidden", OPENAI_API_KEY: "forbidden", OPENAI_BASE_URL: "http://127.0.0.1:9",
	SENPI_CODING_AGENT_DIR: "/tmp/forbidden", OMO_CODING_AGENT_DIR: "/tmp/forbidden",
	SENPI_RPC_SESSION_ID: "forbidden", OMO_RPC_SOCKET_PATH: "/tmp/forbidden", RPC_HOST_PID: "1",
} as const;

test("schema update environment excludes inherited production and native ownership controls", () => {
	const environment = schemaUpdateEnvironment("/tmp/schema-contract", {
		...FOREIGN_ENV, USER: "qa", LOGNAME: "qa", HOME: "/tmp/forbidden",
		PATH: "/tmp/forbidden", ZIGMINI_PRIVATE_STRINGS: "/tmp/security-private-list",
	});
	expect(environment.HOME).toBe("/tmp/schema-contract/home");
	expect(environment.BUN_INSTALL).toBe("/tmp/schema-contract/bun");
	for (const key of Object.keys(FOREIGN_ENV)) expect(key in environment).toBe(false);
	expect(environment.USER).toBe("qa");
	expect(environment.LOGNAME).toBe("qa");
	expect(environment.ZIGMINI_PRIVATE_STRINGS).toBe("/tmp/security-private-list");
});

test("schema update proof rejects ready-only and each missing behavioral assertion", () => {
	const proof = {
		initialSchema: 7, migratedSchema: 10, oldAliveAfterMigration: true,
		historyPreserved: true, settingsPreserved: true, firstCompletion: true,
		nextCompletion: true, registeredControls: true, oldDrained: true, updateSucceeded: true,
	};
	expect(schemaUpdateProofProblems(proof)).toEqual([]);
	expect(schemaUpdateProofProblems({ ready: true }).length).toBeGreaterThan(0);
	for (const key of Object.keys(proof)) expect(schemaUpdateProofProblems({ ...proof, [key]: false }).length).toBeGreaterThan(0);
});

test("durable registration proof reads the owned WAL copy and preserves its source bytes", () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-registration-")));
	const agent = join(root, "agent");
	mkdirSync(join(agent, "gateway"), { recursive: true });
	const file = join(agent, "gateway/gateway.sqlite");
	const socket = join(root, "gateway/run/omo-rpc-b.sock");
	const db = new Database(file);
	try {
		db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA user_version=10; CREATE TABLE session_meta (durable_id TEXT PRIMARY KEY, incarnation TEXT, endpoint_socket TEXT, endpoint_kind TEXT); PRAGMA wal_checkpoint(TRUNCATE)");
		db.query("INSERT INTO session_meta VALUES (?, ?, ?, ?)").run("durable-worker", "candidate-incarnation", socket, "rpc_host");
		const before = readFileSync(file);
		const walBefore = readFileSync(`${file}-wal`);
		expect(readDurableRegistration(root, agent, "durable-worker", socket)).toEqual({
			durableId: "durable-worker", incarnation: "candidate-incarnation",
			endpointSocket: socket, endpointKind: "rpc_host", walCopied: true,
		});
		expect(readFileSync(file)).toEqual(before);
		expect(readFileSync(`${file}-wal`)).toEqual(walBefore);
		expect(readdirSync(root).filter((name) => name.startsWith("registration-copy-"))).toEqual([]);
	} finally {
		db.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test("durable registration proof refuses absent incarnation, stale host, wrong kind and non-owned agent", () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-registration-")));
	const agent = join(root, "agent");
	mkdirSync(join(agent, "gateway"), { recursive: true });
	const socket = join(root, "gateway/run/omo-rpc-b.sock");
	const db = new Database(join(agent, "gateway/gateway.sqlite"));
	try {
		db.exec("CREATE TABLE session_meta (durable_id TEXT PRIMARY KEY, incarnation TEXT, endpoint_socket TEXT, endpoint_kind TEXT)");
		expect(() => readDurableRegistration(root, agent, "durable-worker", socket)).toThrow("schema_registration_missing_or_wrong_owner");
		for (const [incarnation, endpoint, kind] of [
			[null, socket, "rpc_host"], ["", socket, "rpc_host"], ["candidate", null, "rpc_host"],
			["candidate", join(root, "gateway/run/omo-rpc.sock"), "rpc_host"], ["candidate", socket, "tui"],
		]) {
			db.query("INSERT OR REPLACE INTO session_meta VALUES (?, ?, ?, ?)").run("durable-worker", incarnation ?? null, endpoint ?? null, kind ?? null);
			expect(() => readDurableRegistration(root, agent, "durable-worker", socket)).toThrow("schema_registration_missing_or_wrong_owner");
		}
		expect(() => readDurableRegistration(root, root, "durable-worker", socket)).toThrow("schema_registration_not_owned_agent");
		expect(readdirSync(root).filter((name) => name.startsWith("registration-copy-"))).toEqual([]);
	} finally {
		db.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test("owned service manager refuses production labels and paths without launching them", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-schema-services-"));
	const prefix = "com.zigmini.schema-qa.contract";
	const manager = createOwnedServices(root, prefix, schemaUpdateEnvironment(root, process.env), () => {});
	try {
		expect(ownedServiceLabel(prefix, `${prefix}.gateway`)).toBe(true);
		expect(ownedServiceLabel(prefix, "com.zigmini.gateway")).toBe(false);
		expect(containedIn(root, root)).toBe(true);
		expect(containedIn(root, tmpdir())).toBe(false);
		expect((await manager.command(["print", "gui/1/com.zigmini.gateway"])).code).toBe(1);
		expect((await manager.command(["bootstrap", "gui/1", "/tmp/nonexistent.plist"])).code).toBe(1);
		expect(await manager.close()).toEqual({ processes: 0, services: 0 });
	} finally {
		await manager.close();
		rmSync(root, { recursive: true, force: true });
	}
});

test.if(process.platform === "darwin")("PATH service command runs a fake HTTP provider and drains its real child without launchd", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-schema-service-child-"));
	const prefix = "com.zigmini.schema-qa.child";
	const environment = schemaUpdateEnvironment(root, { ...process.env, ...FOREIGN_ENV });
	environment.ZGW_SCHEMA_SERVICE_TOKEN = crypto.randomUUID();
	for (const dir of [environment.HOME, environment.TMPDIR]) mkdirSync(dir, { recursive: true });
	const lines: string[] = [];
	const manager = createOwnedServices(root, prefix, environment, (text) => lines.push(text));
	environment.ZGW_SCHEMA_SERVICE_URL = manager.url;
	const file = join(root, "probe.plist");
	const command = join(root, "launchctl");
	const modelPort = freePort();
	copyFileSync(join(import.meta.dir, "../fixtures/schema-update-launchctl.ts"), command);
	chmodSync(command, 0o755);
	writeFileSync(file, plistXml({
		label: `${prefix}.gateway`,
		args: [process.execPath, join(import.meta.dir, "../fixtures/fake-model.ts")],
		workingDirectory: root, env: { FAKE_MODEL_PORT: String(modelPort) }, log: join(root, "probe.log"),
	}));
	const invoke = async (args: string[]) => {
		const proc = Bun.spawn([process.execPath, command, ...args], {
			cwd: root, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		const [code, stdout, stderr] = await within(Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]), "service command", 15_000);
		expect(stderr).toBe("");
		expect(code).toBe(0);
		return stdout;
	};
	try {
		await invoke(["bootstrap", "gui/1", file]);
		await manager.waitFor(() => lines.join("").includes("fake model listening"), "owned fake provider ready", 10_000);
		const response = await fetch(`http://127.0.0.1:${modelPort}/v1/chat/completions`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ model: "fake-1", stream: true, messages: [{ role: "user", content: "hello" }] }),
			signal: AbortSignal.timeout(10_000),
		});
		expect(response.ok).toBe(true);
		expect(await response.text()).toContain("chat.completion.chunk");
		writeFileSync(file, plistXml({
			label: `${prefix}.environment`,
			args: [process.execPath, join(import.meta.dir, "../fixtures/schema-update-environment.ts")],
			workingDirectory: root, env: {}, log: join(root, "environment.log"),
		}));
		await invoke(["bootstrap", "gui/1", file]);
		await manager.waitFor(() => lines.join("").includes("SCHEMA_ENV "), "real service child environment", 10_000);
		const payload = /SCHEMA_ENV (\{[^\n]+\})/.exec(lines.join(""))?.[1];
		if (!payload) throw new Error("service_environment_probe_missing");
		const observed: { home: string; keys: string[] } = JSON.parse(payload);
		expect(observed.home).toBe(environment.HOME);
		for (const key of Object.keys(FOREIGN_ENV)) expect(observed.keys).not.toContain(key);
		expect(await invoke(["print", `gui/1/${prefix}.gateway`])).toMatch(/pid = \d+/);
		await invoke(["bootout", `gui/1/${prefix}.gateway`]);
		expect((await manager.command(["print", `gui/1/${prefix}.gateway`])).code).toBe(1);
		expect(await manager.close()).toEqual({ processes: 0, services: 0 });
	} finally {
		await manager.close();
		rmSync(root, { recursive: true, force: true });
	}
}, 30_000);

test("failed explicit package input writes a failure and removes its owned synthetic root", async () => {
	const evidence = mkdtempSync(join(tmpdir(), "zgw-schema-receipt-"));
	const out = join(evidence, "receipt.json");
	let callbackCalled = false;
	try {
		expect(await runSchemaUpdate({ mode: "schema-update", baselinePackage: join(evidence, "missing.tgz"),
			candidatePackage: join(evidence, "missing-new.tgz"), baselineEngine: evidence, candidateEngine: evidence, out }, async () => {
			callbackCalled = true;
		})).toBe(1);
		expect(callbackCalled).toBe(false);
		const receipt: { ok: boolean; cleanup: { ok: boolean }; root: string } = JSON.parse(readFileSync(out, "utf8"));
		expect(receipt.ok).toBe(false);
		expect(receipt.cleanup.ok).toBe(true);
		expect(existsSync(receipt.root)).toBe(false);
	} finally {
		rmSync(evidence, { recursive: true, force: true });
	}
}, 30_000);

const inputs = [
	process.env.ZGW_SCHEMA_BASELINE_PACKAGE, process.env.ZGW_SCHEMA_CANDIDATE_PACKAGE,
	process.env.ZGW_SCHEMA_BASELINE_ENGINE, process.env.ZGW_SCHEMA_CANDIDATE_ENGINE,
	process.env.ZGW_SCHEMA_QA_OUT,
];
test.if(inputs.some(Boolean))("packaged beta7 live-old/schema10 update preserves real registered state and completes", async () => {
	const [baselinePackage, candidatePackage, baselineEngine, candidateEngine, out] = inputs;
	if (!baselinePackage || !candidatePackage || !baselineEngine || !candidateEngine || !out) throw new Error("all five explicit ZGW_SCHEMA inputs required");
	let callbackRoot: string | undefined;
	expect(await runSchemaUpdate({ mode: "schema-update", baselinePackage, candidatePackage, baselineEngine, candidateEngine, out }, async (context) => {
		callbackRoot = context.root;
		for (const path of [context.root, context.home, context.agentDir, context.packageRoot]) expect(existsSync(path)).toBe(true);
		expect(context.env.HOME).toBe(join(context.root, "home"));
		const response = await fetch(`${context.webUrl}/api/health`, { signal: AbortSignal.timeout(10_000) });
		expect(response.ok).toBe(true);
		expect((await response.json() as { omo: string }).omo).toBe("ready");
	})).toBe(0);
	expect(callbackRoot).toBeDefined();
	if (callbackRoot) expect(existsSync(callbackRoot)).toBe(false);
}, 1_200_000);
