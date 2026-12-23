import { expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { AgentFileStore } from "../../src/agent/files.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";

// Improvement 592 through the real gateway process (`bun src/main.ts`) and the real bridge with the maintenance native
// fixture: the shipped lock refuses the agent API, the main agent list, messages and the manual new session of an agent
// conversation and new collaboration requests, keeps main and the agent data as they were, ignores an environment value
// named like a switch, and the test-only gateway entry (test/fixtures/agent-open-gateway.ts) gives the unlocked behaviour back.

const ROOT = new URL("../..", import.meta.url).pathname;
const TOKEN = "agent-lock-owned-test-secret";
const AGENT_CONV = "c-lock-agent";
const DEFINITION = "---\nname: Interviewer\ndescription: Practice\n---\nRole\n";

function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = server.port as number;
	server.stop(true);
	return port;
}

async function within<T>(promise: Promise<T>, label: string, timeoutMs: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([promise, new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error(`${label} did not complete within ${timeoutMs}ms`)), timeoutMs);
		})]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

function watch(proc: Subprocess<"ignore", "pipe", "pipe">, pattern: RegExp, output: string[]) {
	const ready = Promise.withResolvers<void>();
	const decoder = new TextDecoder();
	const drain = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
		const reader = stream.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			output.push(decoder.decode(value));
			if (pattern.test(output.join("").slice(-20_000))) ready.resolve();
		}
	};
	const drained = Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(() => undefined);
	void drained.then(() => ready.reject(new Error(`process exited before ready: ${output.join("").slice(-2000)}`)));
	return { ready: ready.promise, drained };
}

/** An isolated home with one agent made as the agent API makes it: definition, managed tool mode, its conversation. */
function seed(): { home: string; agentId: string; definitionPath: string } {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-lock-")));
	for (const dir of ["run", "secrets", "sessions", "data", "work"]) mkdirSync(join(home, dir), { recursive: true });
	writeFileSync(join(home, "secrets/omo-ws-token"), TOKEN);
	const files = new AgentFileStore({ ZIGMINI_HOME: home });
	const agentId = files.create(DEFINITION);
	const store = new Store(join(home, "data"));
	try {
		store.toolPermissions.startManaged(agentId);
		store.createConversation(AGENT_CONV, "Interviewer", agentId);
	} finally {
		store.close();
	}
	return { home, agentId, definitionPath: join(files.root, agentId, "agent.md") };
}

async function gateway(home: string, open: boolean) {
	const entry = open ? ["bun", "test/fixtures/agent-open-gateway.ts", "src/main.ts"] : ["bun", "src/main.ts"];
	const bridgePort = freePort(), gatewayPort = freePort(), lanPort = freePort(), controlPort = freePort();
	const native = join(home, "maintenance-native");
	copyFileSync(join(ROOT, "test/fixtures/maintenance-native.ts"), native);
	chmodSync(native, 0o700);
	const inherited = { ...process.env };
	for (const key of Object.keys(inherited)) {
		if (/^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/.test(key)) delete inherited[key];
	}
	const env = {
		...inherited, HOME: home, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_BIN: native, ZGW_OMO_SOCKET: join(home, "rpc.sock"),
		ZGW_OMO_PORT: String(bridgePort), ZGW_TEST_CONTROL_PORT: String(controlPort), ZGW_PORT: String(gatewayPort), ZGW_HOST: "127.0.0.1",
		ZGW_LAN_PORT: String(lanPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_DATA_DIR: join(home, "data"), ZGW_TRANSCRIPT_DIR: join(home, "transcripts"),
		ZGW_MEDIA_DIR: join(home, "media"), ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: `ws://127.0.0.1:${bridgePort}`,
		ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"), ZGW_OMO_CWD: join(home, "work"), ZGW_OMO_SESSION_DIR: join(home, "sessions"),
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
		// An installed gateway (bun src/main.ts) must stay locked whatever its environment holds: no value reopens it.
		ZGW_TEST_AGENT_FEATURE: "open", ZGW_AGENT_FEATURE: "open", ZGW_AGENTS_LOCKED: "0",
	};
	const output: string[] = [];
	const processes: { proc: Subprocess<"ignore", "pipe", "pipe">; watched: ReturnType<typeof watch> }[] = [];
	const launch = async (command: string[], pattern: RegExp) => {
		const proc = Bun.spawn(command, { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = watch(proc, pattern, output);
		processes.push({ proc, watched });
		await within(watched.ready, `${command.at(-1)} ready`, 15_000);
	};
	let socket: WebSocket | undefined;
	const stop = async () => {
		socket?.close();
		for (const { proc, watched } of [...processes].reverse()) {
			if (proc.exitCode === null) proc.kill("SIGTERM");
			try {
				await within(proc.exited, `process ${proc.pid} exit`, 10_000);
				await within(watched.drained, `process ${proc.pid} drain`, 10_000);
			} catch {
				if (proc.exitCode === null) proc.kill("SIGKILL");
				await proc.exited;
			}
		}
		const nativePid = join(home, "native-fixture.pid");
		if (existsSync(nativePid)) {
			try {
				process.kill(Number(readFileSync(nativePid, "utf8")), "SIGKILL");
			} catch (error) {
				if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
			}
		}
	};
	try {
		await launch(["bun", "host/omo-bridge/bridge.ts"], /omo bridge: ws:\/\//);
		await launch(entry, /zigmini-gateway listening/);
		const events: Envelope[] = [];
		const waiters: { from: number; predicate: (event: Envelope) => boolean; resolve: (event: Envelope) => void }[] = [];
		socket = new WebSocket(`ws://127.0.0.1:${gatewayPort}/ws`);
		const opened = Promise.withResolvers<void>();
		socket.addEventListener("open", () => opened.resolve());
		socket.addEventListener("error", () => opened.reject(new Error("gateway websocket failed")));
		socket.addEventListener("message", (message) => {
			const event = JSON.parse(String(message.data)) as Envelope;
			events.push(event);
			for (const waiter of [...waiters]) {
				if (events.length <= waiter.from || !waiter.predicate(event)) continue;
				waiters.splice(waiters.indexOf(waiter), 1);
				waiter.resolve(event);
			}
		});
		await within(opened.promise, "gateway websocket open", 10_000);
		const wait = (predicate: (event: Envelope) => boolean, from: number, label: string) => {
			const existing = events.slice(from).find(predicate);
			return within(existing ? Promise.resolve(existing) : new Promise<Envelope>((resolve) => waiters.push({ from, predicate, resolve })), label, 10_000);
		};
		const ws = socket;
		ws.send(JSON.stringify({ type: "hello" }));
		await wait((event) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
			(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"), 0, "gateway OMO ready");
		const request = (path: string, init: { method?: string; body?: unknown; bearer?: boolean } = {}) => fetch(`http://127.0.0.1:${gatewayPort}${path}`, {
			method: init.method ?? (init.body === undefined ? "GET" : "POST"),
			headers: { ...(init.bearer ? { authorization: `Bearer ${TOKEN}` } : {}), "content-type": "application/json" },
			...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), signal: AbortSignal.timeout(20_000),
		});
		const sendFrame = (frame: Record<string, unknown>, done: (event: Envelope) => boolean, label: string) => {
			const from = events.length;
			ws.send(JSON.stringify(frame));
			return wait(done, from, label);
		};
		const prompts = async () => ((await (await fetch(`http://127.0.0.1:${controlPort}/state`, { headers: { authorization: `Bearer ${TOKEN}` } })).json()) as
			{ calls: { type?: string }[] }).calls.filter((call) => call.type === "prompt").length;
		return { events, request, sendFrame, prompts, stop };
	} catch (error) {
		await stop();
		throw error;
	}
}

const collaboration = (agentId: string) => ({ operation: "request", payload: { agentId, kind: "task", text: "do it", files: [] },
	sourceSessionPath: "/s.jsonl", toolCallId: "call-1", context: {} });

test("the shipped gateway entry stays locked whatever its environment holds: it refuses agent creation, use and new collaboration, and leaves main and the agent data as they were", async () => {
	const { home, agentId, definitionPath } = seed();
	const definition = readFileSync(definitionPath, "utf8");
	try {
		const g = await gateway(home, false);
		try {
			// Given the agent API, the main agent list tool and a new collaboration request, when they run locked, then 423.
			for (const [path, init] of [
				["/api/agents", {}], ["/api/agents", { body: { source: DEFINITION } }], [`/api/agents/${agentId}`, {}],
				[`/api/agents/${agentId}`, { method: "PUT", body: { source: DEFINITION } }], ["/api/agents/defaults", {}], ["/api/agents/drafts", {}],
				["/internal/agent-list", { bearer: true }], ["/internal/agent-collaboration", { body: collaboration(agentId), bearer: true }],
			] as const) {
				const response = await g.request(path, init);
				expect({ path, status: response.status, body: await response.json() }).toEqual({ path, status: 423, body: { error: "agents_locked" } });
			}
			// The owner tool-permission routes stay routed (open inbox cards, revoke): never the lock's 423.
			expect((await g.request(`/api/agents/${agentId}/tool-permissions`)).status).not.toBe(423);
			// A message and a manual new session of the agent conversation are refused and reach neither the store nor the engine.
			for (const frame of [{ type: "input.text", conv: AGENT_CONV, data: { text: "hello agent" } }, { type: "conversation.rotate", conv: AGENT_CONV, open: true }]) {
				const refused = await g.sendFrame(frame, (event) => event.type === "error", `${frame.type} refusal`);
				expect(refused.data).toMatchObject({ message: "agents_locked" });
			}
			expect(await g.prompts()).toBe(0);
			// Main is not locked: its message is a normal turn.
			await g.sendFrame({ type: "input.text", conv: "main", data: { text: "hello main" } }, (event) => event.type === "turn.completed" && event.conv === "main", "main turn");
			expect(await g.prompts()).toBe(1);
			expect(g.events.filter((event) => event.type === "message.user").map((event) => event.conv)).toEqual(["main"]);
		} finally {
			await g.stop();
		}
		// The gateway is stopped: the agent's definition and conversation are unchanged and nothing was stored for it.
		expect(readFileSync(definitionPath, "utf8")).toBe(definition);
		const store = new Store(join(home, "data"));
		try {
			expect(store.listConversations(false).filter((row) => row.agentId === agentId).map((row) => row.id)).toEqual([AGENT_CONV]);
			expect(store.eventsAfter(AGENT_CONV, 0, -1).filter((event) => event.type === "message.user")).toEqual([]);
		} finally {
			store.close();
		}
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}, 90_000);

test("the test-only open entry gives the unlocked behaviour: the gateway lists the agent and admits a collaboration request to authentication", async () => {
	const { home, agentId } = seed();
	try {
		const g = await gateway(home, true);
		try {
			const list = await g.request("/api/agents");
			expect(list.status).toBe(200);
			expect(((await list.json()) as { id: string }[]).map((row) => row.id)).toEqual([agentId]);
			const tool = await g.request("/internal/agent-list", { bearer: true });
			expect(tool.status).toBe(200);
			expect(JSON.stringify(await tool.json())).toContain("Interviewer");
			// Past the lock the request reaches the managed-call proof check, which this unsigned call fails.
			const request = await g.request("/internal/agent-collaboration", { body: collaboration(agentId), bearer: true });
			expect(request.status).not.toBe(423);
		} finally {
			await g.stop();
		}
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}, 90_000);
