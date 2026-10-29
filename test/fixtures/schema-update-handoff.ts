import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { Subprocess } from "bun";
import type { SchemaUpdateOptions } from "../../scripts/fresh-install-check.ts";
import { fakeAgentFiles } from "../../scripts/fresh-install-check.ts";
import { tildeHome } from "../../scripts/private-strings.ts";
import { engineBuildId } from "../../src/engine/build-id.ts";
import { readStoreSchema } from "../../src/engine/schema-guard.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { readRegistry } from "../../src/runtime/slots.ts";
import { createSnapshot } from "../../src/runtime/generations.ts";
import { parseTarget } from "../../src/update/target.ts";
import { connectSocket, type SocketClient } from "../contract/question-notifications.harness.ts";
import { freePort, waitForLine, within } from "../contract/harness.ts";
import { createOwnedServices } from "./schema-update-services.ts";
import { schemaUpdateEnvironment, type SchemaUpdateEnvironment } from "./schema-update-environment.ts";
import { readDurableRegistration } from "./schema-update-registration.ts";
export { schemaUpdateEnvironment } from "./schema-update-environment.ts";

const ROOT = resolve(import.meta.dir, "../..");
type Proc = Subprocess<"ignore", "pipe", "pipe">;
const hash = (bytes: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

export interface SchemaUpdateContext {
	readonly webUrl: string;
	readonly root: string;
	readonly home: string;
	readonly agentDir: string;
	readonly packageRoot: string;
	readonly services: ReturnType<typeof createOwnedServices>;
	readonly env: Readonly<SchemaUpdateEnvironment>;
	readonly output: () => string;
}

function requireThat(value: unknown, label: string): asserts value {
	if (!value) throw new Error(`schema_update_assertion:${label}`);
}

/** A receipt cannot pass on socket readiness, counts, or a successful installer alone. */
export function schemaUpdateProofProblems(proof: Readonly<Record<string, unknown>>): string[] {
	return [
		...(proof.initialSchema === 7 ? [] : ["initial_schema"]),
		...(proof.migratedSchema === 10 ? [] : ["migrated_schema"]),
		...(proof.oldAliveAfterMigration === true ? [] : ["old_not_alive"]),
		...(proof.historyPreserved === true ? [] : ["history_lost"]),
		...(proof.settingsPreserved === true ? [] : ["settings_lost"]),
		...(proof.firstCompletion === true && proof.nextCompletion === true ? [] : ["completion_missing"]),
		...(proof.registeredControls === true ? [] : ["controls_missing"]),
		...(proof.oldDrained === true ? [] : ["old_not_drained"]),
		...(proof.updateSucceeded === true ? [] : ["update_failed"]),
	];
}

export async function runSchemaUpdate(options: SchemaUpdateOptions, afterUpdate?: (context: SchemaUpdateContext) => Promise<void>): Promise<number> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-schema-update-")));
	const home = join(root, "gateway");
	const agent = join(root, "agent");
	const sessionDir = join(home, "sessions");
	const out = resolve(options.out);
	requireThat(!out.startsWith(`${root}/`), "durable_output_outside_fixture");
	const logs: string[] = [];
	const receipts: Record<string, unknown> = { mode: "schema-update", root, startedAt: new Date().toISOString(), proof: {} };
	const proof: Record<string, unknown> = {};
	const processes: { proc: Proc; drained: Promise<void> }[] = [];
	const clients: OmoClient[] = [];
	const idleWaiters = new Map<OmoClient, { sessionId: string; resolve: () => void }[]>();
	let socket: SocketClient | undefined;
	let services: ReturnType<typeof createOwnedServices> | undefined;
	const log = (text: string) => { logs.push(text); };
	const env = schemaUpdateEnvironment(root, process.env);
	const run = async (args: string[], cwd = root) => {
		const proc = Bun.spawn(args, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(900_000) });
		const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		log(`$ ${args.map((arg) => tildeHome(arg)).join(" ")} -> ${code}\n${stdout}${stderr}`);
		requireThat(code === 0, `command_exit_${code}`);
		return stdout;
	};
	const spawn = async (args: string[], childEnv: Record<string, string>, pattern: RegExp, label: string) => {
		const proc = Bun.spawn(args, { cwd: root, env: childEnv, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const monitor = waitForLine(proc, pattern, label, 120_000, (text) => log(`[${label}] ${text}`));
		processes.push({ proc, drained: monitor.drained });
		await monitor.ready;
		return proc;
	};
	const stop = async (proc: Proc) => {
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await within(proc.exited, "fixture child exit", 30_000);
	};
	let ok = false;
	try {
		for (const dir of [home, agent, sessionDir, env.HOME, env.TMPDIR, join(root, "bin"), join(root, "cache")]) mkdirSync(dir, { recursive: true });
		const baseline = resolve(options.baselinePackage);
		const candidate = resolve(options.candidatePackage);
		const tarEntry = (file: string, entry: string): string | null => {
			const result = Bun.spawnSync(["/usr/bin/tar", "-xzOf", file, entry], {
				cwd: root, env, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			return result.exitCode === 0 ? result.stdout.toString() : null;
		};
		const inspect = (file: string) => {
			const compat = tarEntry(file, "package/src/engine/compat.json");
			const pin: { omo: string } = JSON.parse(compat ?? "{}");
			return parseTarget(tarEntry(file, "package/package.json"), compat, file,
				tarEntry(file, `package/host/omo-check/patches/omo-${pin.omo}-gateway-port.manifest.json`));
		};
		const before = inspect(baseline);
		const after = inspect(candidate);
		requireThat(before.version === "0.8.0-beta.7", "baseline_beta7");
		requireThat(before.engine?.omo === "5.1.35" && before.engine.threadSchema === 7, "baseline_engine_schema7");
		requireThat(after.version !== before.version && after.engine?.threadSchema === 10, "candidate_schema10");
		requireThat(before.engine && after.engine, "engine_pins");
		receipts.inputs = {
			baseline: { path: baseline, sha256: hash(readFileSync(baseline)), version: before.version, engine: before.engine },
			candidate: { path: candidate, sha256: hash(readFileSync(candidate)), version: after.version, engine: after.engine },
		};
		const baselineId = engineBuildId(before.engine.omo, before.engine.revision);
		const candidateId = engineBuildId(after.engine.omo, after.engine.revision);
		// Copy only explicit isolated engine distribution inputs, never runtime state.
		for (const [input, id, version] of [[options.baselineEngine, baselineId, before.engine.omo], [options.candidateEngine, candidateId, after.engine.omo]]) {
			requireThat(input && id && version, "engine_input");
			const source = realpathSync(resolve(input));
			requireThat(!source.startsWith(join(homedir(), ".zigmini") + "/"), "production_engine_input_forbidden");
			requireThat(existsSync(join(source, "node_modules/omo-ai/bin/omo.js")), "engine_distribution_root");
			const stock = join(dirname(source), version);
			requireThat(existsSync(join(stock, "node_modules/omo-ai/bin/omo.js")), "pristine_stock_sibling_required");
			cpSync(source, join(home, "omo", id), { recursive: true, dereference: false });
			cpSync(stock, join(home, "omo", version), { recursive: true, dereference: false });
		}
		symlinkSync(baselineId, join(home, "omo/current"));
		const candidateSource = join(root, "candidate-source");
		mkdirSync(candidateSource);
		await run(["/usr/bin/tar", "-xzf", candidate, "-C", candidateSource]);
		const candidateRoot = join(candidateSource, "package");
		const install: typeof import("../../src/engine/install.ts") = await import(join(candidateRoot, "src/engine/install.ts"));
		const manifest = install.manifestOf(after.engine.omo, join(candidateRoot, "host/omo-check/patches"));
		requireThat(manifest, "candidate_manifest");
		install.verifyHashes(join(home, "omo", candidateId), manifest, "patchedSha256");
		receipts.candidateManifestSha256 = hash(readFileSync(join(candidateRoot, `host/omo-check/patches/omo-${after.engine.omo}-gateway-port.manifest.json`)));
		for (const [input, id, version] of [[options.baselineEngine, baselineId, before.engine.omo], [options.candidateEngine, candidateId, after.engine.omo]]) {
			requireThat(input && id && version, "engine_input");
			install.relocateSymlinks(join(home, "omo", id), resolve(input));
			install.relocateSymlinks(join(home, "omo", version), join(dirname(resolve(input)), version));
		}
		receipts.engineInputs = {
			baseline: { path: resolve(options.baselineEngine), version: (await run([process.execPath, join(home, "omo", baselineId, "node_modules/omo-ai/bin/omo.js"), "--version"])).trim() },
			candidate: { path: resolve(options.candidateEngine), version: (await run([process.execPath, join(home, "omo", candidateId, "node_modules/omo-ai/bin/omo.js"), "--version"])).trim() },
		};
		await run([process.execPath, "add", "-g", "--ignore-scripts", baseline]);
		const installed = join(env.BUN_INSTALL, "install/global/node_modules/zigmini");
		const cli = join(installed, "src/cli/main.ts");
		const consent: typeof import("../../src/consent/consent.ts") = await import(join(installed, "src/consent/consent.ts"));
		consent.writeConsent(home, consent.newRecord(before.notice, before.version, new Date()));
		await install.acceptEngineLicense(home, join(home, "omo", candidateId), { acceptLicense: true });
		const modelPort = freePort();
		await spawn([process.execPath, join(ROOT, "test/fixtures/fake-model.ts")], { ...env, FAKE_MODEL_PORT: String(modelPort), FAKE_MODEL_LOG: join(root, "provider.jsonl") }, /fake model listening/, "fake provider");
		for (const [file, text] of Object.entries(fakeAgentFiles(modelPort))) writeFileSync(join(agent, file), text);
		const settingsHash = hash(readFileSync(join(agent, "settings.json")));
		receipts.settingsBeforeSha256 = settingsHash;
		const prefix = `com.zigmini.schema-qa.${basename(root).replaceAll("-", "")}`;
		const serviceToken = crypto.randomUUID();
		const serviceEnv: SchemaUpdateEnvironment = { ...env, ZGW_SCHEMA_SERVICE_TOKEN: serviceToken };
		services = createOwnedServices(root, prefix, serviceEnv, log);
		serviceEnv.ZGW_SCHEMA_SERVICE_URL = services.url;
		env.ZGW_SCHEMA_SERVICE_URL = services.url;
		env.ZGW_SCHEMA_SERVICE_TOKEN = serviceToken;
		copyFileSync(join(ROOT, "test/fixtures/schema-update-launchctl.ts"), join(root, "bin/launchctl"));
		chmodSync(join(root, "bin/launchctl"), 0o755);
		const webPort = freePort();
		const lanPort = freePort();
		const sttPort = freePort();
		const ttsPort = freePort();
		const reservedPorts = new Set([modelPort, webPort, lanPort, sttPort, ttsPort, Number(new URL(services.url).port)]);
		let bridgePort = freePort();
		for (let tries = 0; reservedPorts.has(bridgePort) || reservedPorts.has(bridgePort + 1); tries++) {
			requireThat(tries < 32, "adjacent_bridge_ports_available");
			bridgePort = freePort();
		}
		const config = {
			...env, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: prefix,
			ZGW_PORT: String(webPort), ZGW_LAN_PORT: String(lanPort), ZGW_OMO_PORT: String(bridgePort),
			ZGW_HOST: "127.0.0.1", ZGW_LAN_HOST: "127.0.0.1", ZGW_OMO_AGENT_DIR: agent, ZGW_OMO_SESSION_DIR: sessionDir,
			ZGW_OMO_CWD: join(root, "work"), ZIGMINI_UPDATE_SOURCE: candidate, ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
			ZGW_STT_PORT: String(sttPort), ZGW_TTS_PORT: String(ttsPort),
		};
		mkdirSync(config.ZGW_OMO_CWD);
		Object.assign(env, config);
		writeFileSync(join(home, "config.env"), Object.entries(config).map(([key, value]) => `${key}=${value}`).join("\n") + "\n");
		await run([process.execPath, cli, "start"]);
		const web = `http://127.0.0.1:${webPort}`;
		receipts.webEndpoint = web;
		console.log(`SCHEMA_QA_WEB ${web}`);
		const openWeb = async () => {
			const connected = await connectSocket(web.replace(/^http/, "ws") + "/ws");
			connected.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
			await connected.wait("gateway ready", (event) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
				(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"));
			return connected;
		};
		const turn = async (client: SocketClient, text: string) => {
			const completed = client.wait("gateway turn completed", (event) => event.type === "turn.completed" && event.conv === "main", client.events.length);
			client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
			const result = await completed;
			requireThat(result.data && (result.data as { status?: string }).status === "completed", "completed_not_interrupted");
		};
		socket = await openWeb();
		const historyMarker = "schema-update-existing-history";
		await turn(socket, historyMarker);
		const initial = readStoreSchema(agent);
		proof.initialSchema = initial.state === "ok" ? initial.version : null;
		requireThat(proof.initialSchema === 7, "baseline_created_schema7");
		const token = readFileSync(join(home, "secrets/omo-ws-token"), "utf8").trim();
		const generation = async (port: number, action: string) => {
			const response = await fetch(`http://127.0.0.1:${port}/internal/generation`, { method: "POST",
				headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action }), signal: AbortSignal.timeout(10_000) });
			requireThat(response.ok, "generation_http");
			return await response.json() as { pid: number | null; omo: string };
		};
		const old = await generation(bridgePort, "status");
		requireThat(old.pid, "old_engine_pid");
		receipts.oldEngine = old;
		const connect = async (port: number, key: string) => {
			const ready = Promise.withResolvers<void>();
			const client = new OmoClient(`ws://127.0.0.1:${port}`, key, { onEvent: (event) => {
				for (const waiter of idleWaiters.get(client) ?? []) {
					if (event.type === "agent_idle" && event.sessionId === waiter.sessionId) waiter.resolve();
				}
			}, onStatus: (status, detail) => {
				if (status === "ready") ready.resolve();
				else if (detail) ready.reject(new Error(detail));
			} });
			clients.push(client);
			client.start();
			await within(ready.promise, "RPC ready", 90_000);
			return client;
		};
		const idle = (client: OmoClient, sessionId: string) => {
			const done = Promise.withResolvers<void>();
			const waiter = { sessionId, resolve: done.resolve };
			idleWaiters.set(client, [...idleWaiters.get(client) ?? [], waiter]);
			return within(done.promise, "registered session completion", 120_000).finally(() => {
				idleWaiters.set(client, (idleWaiters.get(client) ?? []).filter((entry) => entry !== waiter));
			});
		};
		const oldRpc = await connect(bridgePort, token);
		const baselineSessions = await oldRpc.command<{ sessions: { sessionPath: string; cwd: string }[] }>("list_sessions", { include_workers: true });
		const baselineHistory: { sessionPath: string; cwd: string; sessionId: string; entries: unknown[] }[] = [];
		for (const entry of baselineSessions.sessions.filter((entry) => entry.sessionPath.startsWith(sessionDir))) {
			const opened = await oldRpc.command<{ sessionId: string }>("open_session", { sessionPath: entry.sessionPath, cwd: entry.cwd, auto_title: false });
			const state = await oldRpc.command<{ sessionId: string }>("get_state", { sessionId: opened.sessionId });
			const history = await oldRpc.command<{ entries: unknown[] }>("get_entries", { sessionId: opened.sessionId });
			if (JSON.stringify(history.entries).includes(historyMarker)) baselineHistory.push({ ...entry, sessionId: state.sessionId, entries: history.entries });
		}
		requireThat(baselineHistory.length > 0, "native_baseline_history");
		oldRpc.stop();
		// A new worker legitimately migrates the SAME synthetic store while the old engine remains alive.
		const migratorHome = join(root, "migrator");
		mkdirSync(join(migratorHome, "omo"), { recursive: true });
		symlinkSync(join(home, "omo", candidateId), join(migratorHome, "omo/current"));
		consent.writeConsent(migratorHome, consent.newRecord(after.notice, after.version, new Date()));
		const migrationPort = freePort();
		const migrationSnapshot = createSnapshot(candidateRoot, join(migratorHome, "generations"), after.version);
		const migration = await spawn([process.execPath, join(migrationSnapshot.dir, "host/omo-bridge/bridge.ts")], {
			...env, ZIGMINI_HOME: migratorHome, ZGW_HOME: migratorHome, ZGW_OMO_PORT: String(migrationPort),
			ZGW_OMO_SOCKET: join(migratorHome, "rpc.sock"), ZGW_OMO_SESSION_DIR: join(root, "migration-sessions"),
		}, /omo bridge: ws:\/\//, "schema migrator");
		const migrationToken = readFileSync(join(migratorHome, "secrets/omo-ws-token"), "utf8").trim();
		const migrating = await connect(migrationPort, migrationToken);
		const worker = await migrating.command<{ sessionId: string }>("open_session", { cwd: config.ZGW_OMO_CWD, kind: "worker", auto_title: false });
		await migrating.command("get_state", { sessionId: worker.sessionId });
		await migrating.command("close_session", { sessionId: worker.sessionId });
		migrating.stop();
		await stop(migration);
		const migrated = readStoreSchema(agent);
		proof.migratedSchema = migrated.state === "ok" ? migrated.version : null;
		const retained = await generation(bridgePort, "status");
		proof.oldAliveAfterMigration = retained.omo === "running" && retained.pid === old.pid;
		receipts.oldAfterMigration = retained;
		requireThat(proof.migratedSchema === 10 && proof.oldAliveAfterMigration, "live_old_schema10_boundary");
		await socket.close();
		socket = undefined;
		// The real packaged gateway owns the backup and launches the real helper via owned service manager.
		const response = await fetch(`${web}/api/update`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ version: after.version, force: true, confirmSchema: true }), signal: AbortSignal.timeout(60_000),
		});
		receipts.updateRequest = { status: response.status, body: await response.json() };
		requireThat(response.status === 202, "packaged_update_accepted");
		await services.waitFor(() => {
			const file = join(home, "update/state.json");
			if (!existsSync(file)) return false;
			const state: { result?: { ok?: boolean } } = JSON.parse(readFileSync(file, "utf8"));
			return state.result !== null && state.result !== undefined;
		}, "packaged update result", 900_000);
		const updateFiles = await import(join(installed, "src/update/state.ts"));
		const update: { result?: { ok?: boolean } } | null = updateFiles.readState(home);
		proof.updateSucceeded = update?.result?.ok === true;
		requireThat(proof.updateSucceeded, "helper_success");
		socket = await openWeb();
		await turn(socket, "schema-update-first-hotfix-prompt");
		proof.firstCompletion = true;
		await turn(socket, "schema-update-next-hotfix-prompt");
		proof.nextCompletion = true;
		const slotsFile = join(home, "run/runtime-slots.json");
		await services.waitFor(() => readRegistry(slotsFile)?.slots.length === 1, "old ownership drain", 180_000);
		const registry = readRegistry(slotsFile);
		const active = registry?.slots.find((entry) => entry.state === "active");
		requireThat(active, "active_generation");
		let oldAlive = true;
		try { process.kill(old.pid, 0); }
		catch (error) {
			if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH") throw error;
			oldAlive = false;
		}
		proof.oldDrained = registry?.slots.length === 1 && !oldAlive && logs.join("").includes("after a generation drain; not restarting");
		const rpc = await connect(active.port, token);
		const registered = await rpc.command<{ sessionId: string }>("open_session", { kind: "worker", cwd: config.ZGW_OMO_CWD, auto_title: false });
		const registeredIdle = idle(rpc, registered.sessionId);
		await rpc.command("prompt", { sessionId: registered.sessionId, message: "schema-update-new-registered-worker" });
		await registeredIdle;
		const registeredState = await rpc.command<{ sessionId: string }>("get_state", { sessionId: registered.sessionId });
		await rpc.command("set_model", { sessionId: registered.sessionId, provider: "fake", modelId: "fake-1" });
		requireThat(typeof registeredState.sessionId === "string" && registeredState.sessionId !== "", "registered_durable_id");
		receipts.registeredWorker = readDurableRegistration(root, agent, registeredState.sessionId,
			join(home, "run", active.slot === "b" ? "omo-rpc-b.sock" : "omo-rpc.sock"));
		await rpc.command("close_session", { sessionId: registered.sessionId });
		proof.registeredControls = true;
		receipts.settingsAfterSha256 = hash(readFileSync(join(agent, "settings.json")));
		proof.settingsPreserved = receipts.settingsAfterSha256 === settingsHash;
		// Query the authoritative native history, not a gateway event count or a log substring.
		let preserved = true;
		const historyReceipts: unknown[] = [];
		for (const entry of baselineHistory) {
			const opened = await rpc.command<{ sessionId: string }>("open_session", { sessionPath: entry.sessionPath, cwd: entry.cwd, auto_title: false });
			const state = await rpc.command<{ sessionId: string }>("get_state", { sessionId: opened.sessionId });
			const history = await rpc.command<{ entries: unknown[] }>("get_entries", { sessionId: opened.sessionId });
			const actual = new Set(history.entries.map((value) => JSON.stringify(value)));
			const missing = entry.entries.filter((value) => !actual.has(JSON.stringify(value)));
			const intact = state.sessionId === entry.sessionId && missing.length === 0;
			preserved &&= intact;
			historyReceipts.push({ path: entry.sessionPath, sessionId: entry.sessionId, afterSessionId: state.sessionId,
				before: entry.entries.length, after: history.entries.length, missingEntryHashes: missing.map((value) => hash(JSON.stringify(value))), intact });
		}
		proof.historyPreserved = preserved;
		receipts.history = historyReceipts;
		const installedPackage: { version: string } = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
		requireThat(installedPackage.version === after.version, "installed_candidate_version");
		receipts.installed = { version: installedPackage.version, packageJsonSha256: hash(readFileSync(join(installed, "package.json"))), engine: realpathSync(join(home, "omo/current")) };
		receipts.active = active;
		receipts.update = update;
		requireThat(schemaUpdateProofProblems(proof).length === 0, schemaUpdateProofProblems(proof).join(","));
		// Keep the actual candidate gateway alive for caller-owned QA; rejection still enters normal cleanup.
		await afterUpdate?.({ webUrl: web, root, home, agentDir: agent, packageRoot: installed, services, env, output: () => logs.join("") });
		ok = true;
	} catch (error) {
		receipts.error = error instanceof Error ? error.stack ?? error.message : String(error);
	} finally {
		const cleanupErrors: string[] = [];
		if (socket) await socket.close().catch((error: unknown) => cleanupErrors.push(String(error)));
		for (const client of clients) client.stop();
		if (services) await services.close().catch((error: unknown) => cleanupErrors.push(String(error)));
		for (const { proc } of [...processes].reverse()) await stop(proc).catch((error: unknown) => cleanupErrors.push(String(error)));
		// Reap detached native workers by owned fixture cwd, including their LSP helpers.
		try { receipts.ownedProcessCleanup = JSON.parse(await run(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root, "--stop"], ROOT)); }
		catch (error) { cleanupErrors.push(String(error)); }
		for (const { drained } of processes) await within(drained, "fixture output drain", 30_000).catch((error: unknown) => cleanupErrors.push(String(error)));
		const updateDir = join(home, "update");
		if (existsSync(updateDir)) {
			for (const name of readdirSync(updateDir).filter((name) => name.endsWith(".log"))) log(`[${name}]\n${readFileSync(join(updateDir, name), "utf8")}`);
			if (existsSync(join(updateDir, "state.json"))) receipts.finalUpdateState = JSON.parse(readFileSync(join(updateDir, "state.json"), "utf8"));
		}
		const providerLog = join(root, "provider.jsonl");
		if (existsSync(providerLog)) receipts.fakeProvider = {
			requests: readFileSync(providerLog, "utf8").trim().split("\n").filter(Boolean).length,
			logSha256: hash(readFileSync(providerLog)),
		};
		if (cleanupErrors.length === 0) rmSync(root, { recursive: true, force: true });
		receipts.cleanup = { ok: cleanupErrors.length === 0 && !existsSync(root), errors: cleanupErrors, rootRemoved: !existsSync(root) };
		receipts.proof = proof;
		receipts.ok = ok && cleanupErrors.length === 0;
		receipts.finishedAt = new Date().toISOString();
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(out, tildeHome(JSON.stringify(receipts, null, 2) + "\n"));
		writeFileSync(`${out}.log`, tildeHome(logs.join("")));
	}
	return receipts.ok === true ? 0 : 1;
}
