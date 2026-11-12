import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, within,
	type GatewayProcess, type SocketClient } from "../contract/question-notifications.harness.ts";
import { DependencyNotReady, requireBaseline, VERIFIED_UX_SHA } from "./agent-collaboration-fixture-baseline.ts";
import { startSessionRpc } from "./agent-session.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
const definition = "---\nname: Collaboration fixture\ndescription: T1 isolated agent\nmodel: { provider: fake, modelId: fake-1 }\nrules: { gateway: false, install: false }\n---\nROLE_292\n";
type Agent = { readonly id: string; readonly convId: string; readonly definitionSha: string };
type ToolInvocation = {
	readonly actor: { readonly role: "main"; readonly convId: "main" } |
		{ readonly role: "agent"; readonly convId: string; readonly agentId: string };
	readonly tool: string;
	readonly args: Readonly<Record<string, unknown>>;
	readonly key: string;
};
type Cleanup = {
	readonly home: string;
	readonly gatewayPid: number | null;
	readonly gatewayExited: boolean;
	readonly toolPids: readonly number[];
	readonly toolProcessesExited: boolean;
	readonly ports: readonly number[];
	readonly ownedProcessScan: unknown;
	readonly socketsClosed: boolean;
	readonly listenersClosed: boolean;
	readonly rootTrashed: boolean;
};
function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
async function closedPort(port: number): Promise<void> {
	try {
		const socket = await Bun.connect({ hostname: "127.0.0.1", port, socket: { data() {}, open() {} } });
		socket.end();
		throw new TypeError(`fixture_listener_still_open:${port}`);
	} catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ECONNREFUSED") return;
		throw error;
	}
}
async function trash(root: string): Promise<void> {
	// Every root passed here is created by this fixture, never supplied by a caller.
	console.log("T1_OWNED_ROOT_TO_TRASH", root);
	const child = Bun.spawn(["osascript", "-e", `tell application "Finder" to delete POSIX file ${JSON.stringify(root)}`],
		{ stdout: "pipe", stderr: "pipe" });
	const [exit, error] = await Promise.all([within(child.exited, "fixture Trash", 10_000), new Response(child.stderr).text()]);
	if (exit !== 0) throw new TypeError(`fixture_trash_failed:${error}`);
}

/** Real HTTP/WS gateway plus the existing controllable engine wire double; no collaboration product is simulated. */
export async function startCollaborationRig(manifest: unknown) {
	const shaProcess = Bun.spawn(["git", "rev-parse", `${VERIFIED_UX_SHA}^{commit}`], { cwd: ROOT, env: { ...process.env, GIT_MASTER: "1" }, stdout: "pipe", stderr: "pipe" });
	const [shaExit, sha] = await Promise.all([shaProcess.exited, new Response(shaProcess.stdout).text()]);
	if (shaExit !== 0) throw new TypeError("fixture_source_sha_unavailable");
	requireBaseline(manifest, sha.trim());
	// Later collaboration commits may extend this verified ancestor without pretending to be a new UX baseline.
	const ancestry = Bun.spawn(["git", "merge-base", "--is-ancestor", VERIFIED_UX_SHA, "HEAD"],
		{ cwd: ROOT, env: { ...process.env, GIT_MASTER: "1" }, stdout: "pipe", stderr: "pipe" });
	if (await ancestry.exited !== 0) throw new DependencyNotReady();
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-collaboration-")));
	const port = freePort(), appPort = freePort();
	const base = `http://127.0.0.1:${port}`, app = `http://127.0.0.1:${appPort}`;
	const rpc = startSessionRpc();
	const rpcPort = Number(new URL(rpc.url).port);
	const clients: SocketClient[] = [];
	const tools: Subprocess<"ignore", "pipe", "pipe">[] = [];
	let gateway: GatewayProcess | null = null;
	let cleanup: Cleanup | null = null;
	let stopPromise: Promise<void> | undefined;
	const redact = (key: string, value: unknown): unknown => {
		if (key === "home" || key === "cwd" || key === "sessionPath") return "<isolated>";
		return typeof value === "string" && process.env.HOME ? value.replaceAll(process.env.HOME, "~") : value;
	};
	const api = (path: string, method = "GET", body?: unknown) => fetch(`${base}${path}`, {
		method, signal: AbortSignal.timeout(10_000),
		...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
	});
	const stop = (): Promise<void> => {
		if (stopPromise) return stopPromise;
		stopPromise = (async () => {
			const errors: unknown[] = [];
			for (const close of [...clients.map(client => () => client.close()), ...tools.map(child => async () => {
				if (child.exitCode === null) child.kill("SIGTERM");
				await within(child.exited, "fixture tool exit");
			}), () => stopQuestionGateway(gateway), () => rpc.stop()]) {
				try { await close(); } catch (error) { errors.push(error); }
			}
			const gatewayExited = gateway === null || gateway.process.exitCode !== null || gateway.process.signalCode !== null;
			const toolProcessesExited = tools.every(child => child.exitCode !== null || child.signalCode !== null);
			const socketsClosed = clients.every(client => client.socket.readyState === WebSocket.CLOSED);
			let listenersClosed = false, rootTrashed = false;
			let ownedProcessScan: unknown;
			try {
				const scan = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), home, "--stop"],
					{ stdout: "pipe", stderr: "pipe" });
				const [exit, stdout, stderr] = await Promise.all([within(scan.exited, "fixture owned process drain", 30_000),
					new Response(scan.stdout).text(), new Response(scan.stderr).text()]);
				if (exit !== 0) throw new TypeError(`fixture_owned_process_cleanup:${stderr}`);
				ownedProcessScan = JSON.parse(stdout);
			} catch (error) { errors.push(error); }
			try {
				await Promise.all([port, appPort, rpcPort].map(closedPort));
				listenersClosed = true;
			} catch (error) { errors.push(error); }
			if (gatewayExited && toolProcessesExited && socketsClosed && listenersClosed && ownedProcessScan !== undefined) {
				try { await trash(home); rootTrashed = true; } catch (error) { errors.push(error); }
			}
			cleanup = { home, gatewayPid: gateway?.process.pid ?? null, gatewayExited, toolPids: tools.map(child => child.pid),
				toolProcessesExited, ports: [port, appPort, rpcPort], ownedProcessScan, socketsClosed, listenersClosed, rootTrashed };
			if (!rootTrashed) errors.push(new TypeError("fixture_teardown_incomplete"));
			if (errors.length) throw new AggregateError(errors, "collaboration fixture teardown failed");
		})();
		return stopPromise;
	};
	try {
		gateway = await startQuestionGateway(home, port, appPort, rpc.url);
		const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		clients.push(web);
		const readySignal = web.wait("collaboration fixture ready", event =>
			(event.type === "state.snapshot" && record(event.data) && event.data.omo === "ready") ||
			(event.type === "omo.status" && record(event.data) && event.data.status === "ready"));
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "T1" } }));
		const ready = await readySignal;
		return {
			home, base, app, rpc, web, ready, api, redact, stop,
			get cleanup() { return cleanup; },
			waitEvent(type: string, conv: string, cursor = web.events.length): Promise<Envelope> {
				return web.wait(type, event => event.type === type && event.conv === conv, cursor);
			},
			async create(): Promise<Agent> {
				const response = await api("/api/agents", "POST", { source: definition });
				if (response.status !== 201) throw new TypeError(`fixture_create_${response.status}`);
				const result: unknown = await response.json();
				if (!record(result) || typeof result.id !== "string" || typeof result.convId !== "string" ||
					typeof result.definitionSha !== "string") throw new TypeError("fixture_agent_shape");
				return { id: result.id, convId: result.convId, definitionSha: result.definitionSha };
			},
			async call(invocation: ToolInvocation): Promise<unknown> {
				const child = Bun.spawn(["bun", join(ROOT, "test/fixtures/agent-collaboration-fixture-tool.ts"),
					invocation.tool, JSON.stringify(invocation.args), invocation.key, JSON.stringify(invocation.actor)], {
					cwd: ROOT, env: { ...process.env, HOME: home, ZIGMINI_HOME: home, ZGW_HOME: home,
						ZGW_WORK_URL: base, ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"),
						T1_SESSION_PATH: join(home, "sessions", `zgw-${invocation.actor.convId}.jsonl`) },
					stdout: "pipe", stderr: "pipe",
				});
				tools.push(child);
				const [exit, stdout, stderr] = await Promise.all([within(child.exited, "registered tool execute", 15_000),
					new Response(child.stdout).text(), new Response(child.stderr).text()]);
				if (exit !== 0) throw new TypeError(`fixture_tool_failed:${redact("", stderr)}`);
				return JSON.parse(stdout);
			},
		};
	} catch (error) {
		try { await stop(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], "fixture startup and teardown failed"); }
		throw error;
	}
}
