import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import type { TestCrashPoint } from "../../src/test-crash.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within, type Harness } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";

// Q-10 with a real gateway process. Each case runs the real bridge, the real OMO and the real gateway (`bun src/main.ts`) on
// an isolated home with a deterministic fake model. Agent A asks agent B one question. The first gateway runs with
// ZGW_TEST_CRASH_AT=<boundary> (src/test-crash.ts): at that boundary it prints a marker and stops itself, and the test
// SIGKILLs it. A second gateway then starts on the same home without the variable. Every wait is on a gateway socket
// event, a fake-model call or a process line, each with a bound; there is no fixed sleep.

const ROOT = new URL("../..", import.meta.url).pathname;
// The mutation watcher (test/mutation/agent-collaboration-gaps-restart.test.ts) points this at a mutated copy of src/.
const SOURCE = process.env.RESTART_MUTATION_SOURCE ?? join(ROOT, "src");
const MODEL = join(import.meta.dir, "../fixtures/agent-collaboration-restart-model.ts");
const WAIT_MS = Number(process.env.RESTART_WAIT_MS ?? 120_000);
type Proc = Subprocess<"ignore", "pipe", "pipe">;
type Observation = { actor: "A" | "B"; phase: string; key: string; ordinal: number; copies: number; requestId: string | null };
const matrix: Record<string, unknown>[] = [];

function inherited(): Record<string, string | undefined> {
	return Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key)));
}

function gatewayEnv(home: string, root: string, h: Harness, port: number, lanPort: number, crash?: TestCrashPoint) {
	return {
		...inherited(),
		HOME: join(root, "home"), ZIGMINI_HOME: home, ZGW_HOME: home,
		ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
		ZGW_DATA_DIR: join(home, "data"), ZGW_TRANSCRIPT_DIR: join(home, "transcripts"), ZGW_MEDIA_DIR: join(home, "media"),
		ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
		ZGW_NOTION_TOKEN_FILE: join(root, "missing-notion-token"), ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"),
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
		...testTrashEnv(join(root, "test-trash")),
		...(crash ? { ZGW_TEST_CRASH_AT: crash } : {}),
	};
}

function until(web: SocketClient, label: string, predicate: (event: Envelope) => boolean, timeoutMs = 120_000): Promise<Envelope> {
	const seen = web.events.find(predicate);
	if (seen) return Promise.resolve(seen);
	const hit = Promise.withResolvers<Envelope>();
	const listener = () => {
		const event = web.events.find(predicate);
		if (event) hit.resolve(event);
	};
	web.socket.addEventListener("message", listener);
	return within(hit.promise, label, timeoutMs).finally(() => web.socket.removeEventListener("message", listener));
}

const omoReady = (event: Envelope) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready")
	|| (event.type === "omo.status" && (event.data as { status?: string }).status === "ready");

async function connectWeb(port: number): Promise<SocketClient> {
	const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
	web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	await until(web, "gateway OMO ready", omoReady);
	return web;
}

/** A finished owner ping turn on A proves A is idle and every earlier A turn was closed. */
async function pingA(web: SocketClient, convA: string): Promise<void> {
	web.socket.send(JSON.stringify({ type: "input.text", conv: convA, data: { text: "Q10_OWNER_PING" } }));
	const input = await until(web, "owner ping journaled on A", event => event.conv === convA && event.type === "main.input" &&
		(event.data as { wire_message?: string }).wire_message === "Q10_OWNER_PING");
	await until(web, "owner ping turn on A", event => event.conv === convA && event.type === "turn.completed" && (event.seq ?? 0) > (input.seq ?? 0));
}

async function replyTurn(web: SocketClient, convA: string): Promise<number> {
	const input = await until(web, "reply input journaled for A", event => event.conv === convA && event.type === "main.input" &&
		(event.data as { origin?: string; input_ref?: { direction?: string } }).input_ref?.direction === "reply", WAIT_MS);
	await until(web, "reply turn completed on A", event => event.conv === convA && event.type === "turn.completed" && (event.seq ?? 0) > (input.seq ?? 0), WAIT_MS);
	return input.seq ?? 0;
}

type Outcome = {
	readonly point: TestCrashPoint;
	readonly killedBy: string | null;
	readonly requests: { id: string; state: string; resultId: string | null }[];
	readonly activations: { requestId: string; direction: string; state: string; quiesced: boolean; inputId: string }[];
	readonly events: { conv: "A" | "B"; type: string; data: unknown }[];
	readonly results: number;
	readonly openTurns: { A: boolean; B: boolean };
	readonly model: Observation[];
	readonly replyInputSeqAfterRestart: number | null;
	/** A bounded wait that ended without its event; the state assertions run first, then this must be empty. */
	readonly waitFailures: string[];
};

async function scenario(point: TestCrashPoint): Promise<Outcome> {
	const port = freePort(), lanPort = freePort();
	const h = await startHarness({
		modelFixture: MODEL, workUrl: `http://127.0.0.1:${port}`,
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		async cleanupRoot(root) {
			removeOwnedTemp(root);
		},
	});
	// The bridge's agent extension reads agent files from its own home, so the gateway shares the harness home.
	const root = dirname(h.home), home = h.home;
	const logs: string[] = [];
	const owned: { proc: Proc; drained: Promise<void> }[] = [];
	const clients: SocketClient[] = [];
	const marker = Promise.withResolvers<void>();
	const launch = async (crash: TestCrashPoint | undefined, label: string) => {
		// Improvement 592: these cases check the unlocked collaboration flow, so the gateway runs with the agent lock open.
		const proc = Bun.spawn(["bun", join(ROOT, "test/fixtures/agent-open-gateway.ts"), join(SOURCE, "main.ts")], { cwd: dirname(SOURCE), env: gatewayEnv(home, root, h, port, lanPort, crash),
			stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, label, 120_000, text => {
			logs.push(`[${label}] ${text}`);
			if (crash && text.includes(`ZGW_TEST_CRASH_POINT ${crash}`)) marker.resolve();
		});
		owned.push({ proc, drained: watched.drained });
		await watched.ready;
		return proc;
	};
	const model = async (path: string) => {
		const response = await fetch(`${h.fakeModelUrl}${path}`, { signal: AbortSignal.timeout(120_000) });
		expect(response.ok).toBe(true);
		return response.json() as Promise<unknown>;
	};
	try {
		for (const dir of ["data", "transcripts", "media", "agents"]) mkdirSync(join(home, dir), { recursive: true });
		const files = new AgentFileStore({ ZIGMINI_HOME: home, ZGW_HOME: home });
		const definition = (label: string, targets: readonly string[]) =>
			`---\nname: Restart ${label}\ndescription: Q10 fixture\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(targets)}\n---\nRestart`;
		const b = files.create(definition("B", []));
		const a = files.create(definition("A", [b]));
		const convA = "cq10a", convB = "cq10b";
		const seed = new Store(join(home, "data"));
		try { seed.createConversation(convA, "A", a); seed.createConversation(convB, "B", b); } finally { seed.close(); }
		expect((await fetch(`${h.fakeModelUrl}/__configure`, { method: "POST", body: JSON.stringify({ actors: [a, b] }) })).ok).toBe(true);
		// The input crosses into the engine while the first gateway dies; B's model call waits until the second gateway is up.
		if (point === "collaboration.input.rpc-written") await model("/__hold?phase=request&ordinal=0");

		const first = await launch(point, "gateway-1");
		const web1 = await connectWeb(port);
		clients.push(web1);
		web1.socket.send(JSON.stringify({ type: "input.text", conv: convA, data: { text: "Q10_OWNER_START" } }));
		await within(marker.promise, `crash point ${point}`, 120_000);
		first.kill("SIGKILL");
		await within(first.exited, "first gateway exit", 30_000);
		const killedBy = first.signalCode;
		await web1.close().catch(() => {});

		await launch(undefined, "gateway-2");
		const web2 = await connectWeb(port);
		clients.push(web2);
		let replyInputSeqAfterRestart: number | null = null;
		const waitFailures: string[] = [];
		const bounded = (work: Promise<unknown>) => work.catch((error: unknown) => { waitFailures.push(error instanceof Error ? error.message : String(error)); });
		switch (point) {
			case "collaboration.admission.before-commit":
				await model("/__wait?phase=owner&ordinal=1");
				break;
			case "collaboration.admission.after-commit":
			case "collaboration.result.committed":
				await bounded(replyTurn(web2, convA).then(seq => { replyInputSeqAfterRestart = seq; }));
				break;
			case "collaboration.input.rpc-written":
				await model("/__wait?phase=request&ordinal=0");
				await model("/__release");
				await bounded(until(web2, "B turn completed after restart", event => event.conv === convB && event.type === "turn.completed", WAIT_MS));
				break;
		}
		await pingA(web2, convA);
		const second = owned.at(-1)!.proc;
		second.kill("SIGTERM");
		await within(second.exited, "second gateway exit", 30_000);

		const observed = await model("/__observations") as { observations: Observation[] };
		const store = new Store(join(home, "data"));
		try {
			const requests = store.listAgentRequests(convA).requests;
			const name = (conv: string): "A" | "B" => conv === convA ? "A" : "B";
			return {
				point, killedBy,
				requests: requests.map(r => ({ id: r.id, state: r.state, resultId: r.resultId })),
				activations: requests.flatMap(r => store.agentActivations(r.id).map(x => ({ requestId: r.id, direction: x.direction, state: x.state, quiesced: x.quiesced, inputId: x.inputId }))),
				events: [convA, convB].flatMap(conv => store.eventsAfter(conv, 0)
					.filter(e => e.type.startsWith("agent.collaboration.") || e.type === "message.collaboration" || e.type === "main.input")
					.map(e => ({ conv: name(conv), type: e.type, data: e.data }))),
				results: requests.filter(r => r.resultId !== null && store.agentResult(r.resultId) !== null).length,
				openTurns: { A: store.mainTurn(convA) !== null, B: store.mainTurn(convB) !== null },
				model: observed.observations, replyInputSeqAfterRestart, waitFailures,
			};
		} finally { store.close(); }
	} catch (error) {
		const events = clients.flatMap(c => c.events.slice(-25).map(e => `${e.conv} ${e.type} ${JSON.stringify(e.data).slice(0, 300)}`)).join("\n");
		const calls = await fetch(`${h.fakeModelUrl}/__observations`, { signal: AbortSignal.timeout(5_000) }).then(r => r.text()).catch(String);
		throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- socket ---\n${events}\n--- model ---\n${calls}\n--- gateway ---\n${logs.join("").slice(-6000)}\n--- harness ---\n${h.processLog().slice(-3000)}`
			.replaceAll(root, "<fixture>"));
	} finally {
		for (const client of clients.reverse()) await client.close().catch(() => {});
		for (const { proc, drained } of owned.reverse()) {
			if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
			await within(proc.exited, `gateway ${proc.pid} exit`, 30_000).catch(() => {});
			await within(drained, `gateway ${proc.pid} drain`, 30_000).catch(() => {});
		}
		await h.stop();
	}
}

function record(outcome: Outcome, summary: Record<string, unknown>): void {
	const kinds = (type: string) => outcome.events.filter(e => e.type === type).length;
	console.log("Q10_RESTART_OUTCOME", JSON.stringify({ point: outcome.point, requests: outcome.requests, activations: outcome.activations,
		events: outcome.events.map(e => `${e.conv}:${e.type}:${JSON.stringify(e.data).slice(0, 160)}`), openTurns: outcome.openTurns, model: outcome.model }));
	matrix.push({ boundary: outcome.point, killedBy: outcome.killedBy, requests: outcome.requests.map(r => r.state),
		activations: outcome.activations.map(a => `${a.direction}:${a.state}${a.quiesced ? ":quiesced" : ""}`), results: outcome.results,
		deliveryUnknownEvents: kinds("agent.collaboration.delivery_unknown"), openTurns: outcome.openTurns,
		modelCalls: outcome.model.map(o => `${o.actor}:${o.phase}:${o.ordinal}:copies=${o.copies}`), waitFailures: outcome.waitFailures, ...summary });
}

afterAll(() => {
	const dir = process.env.ZGW_RESTART_EVIDENCE_DIR;
	if (dir && matrix.length) writeFileSync(join(dir, "restart-matrix.json"), `${JSON.stringify({ scenario: "Q-10", gateway: "bun src/main.ts (real process)", rows: matrix }, null, 2)}\n`);
});

test("Q-10 SIGKILL before the admission commit leaves no admitted request after a real gateway restart", async () => {
	const outcome = await scenario("collaboration.admission.before-commit");
	record(outcome, { expected: "no admitted request; nothing reaches B" });
	expect(outcome.killedBy).toBe("SIGKILL");
	expect(outcome.requests).toEqual([]);
	expect(outcome.activations).toEqual([]);
	expect(outcome.events.filter(e => e.type === "message.collaboration" || e.type.startsWith("agent.collaboration.") && e.type !== "agent.collaboration.binding" && e.type !== "agent.collaboration.call")).toEqual([]);
	expect(outcome.model.filter(o => o.actor === "B")).toEqual([]);
	expect(outcome.openTurns).toEqual({ A: false, B: false });
	expect(outcome.waitFailures).toEqual([]);
}, 600_000);

test("Q-10 SIGKILL after the admission commit resumes the unsent request once after a real gateway restart", async () => {
	const outcome = await scenario("collaboration.admission.after-commit");
	record(outcome, { expected: "the committed request is dispatched by the restarted gateway and answered once" });
	expect(outcome.killedBy).toBe("SIGKILL");
	expect(outcome.requests.map(r => r.state)).toEqual(["completed"]);
	expect(outcome.results).toBe(1);
	expect(outcome.activations.map(a => [a.direction, a.state, a.quiesced]).sort()).toEqual([["reply", "consumed", true], ["request", "consumed", true]]);
	expect(outcome.events.filter(e => e.type === "agent.collaboration.delivery_unknown")).toEqual([]);
	expect(outcome.model.filter(o => o.phase === "request" && o.ordinal === 0).map(o => o.copies)).toEqual([1]);
	expect(outcome.model.filter(o => o.phase === "reply" && o.ordinal === 0).map(o => o.copies)).toEqual([1]);
	expect(outcome.openTurns).toEqual({ A: false, B: false });
	expect(outcome.waitFailures).toEqual([]);
}, 600_000);

test("Q-10 SIGKILL right after the collaboration input RPC write marks the delivery unknown and never replays it", async () => {
	const outcome = await scenario("collaboration.input.rpc-written");
	const [request] = outcome.requests;
	const activation = outcome.activations.find(a => a.direction === "request");
	const statuses = outcome.events.filter(e => e.type === "agent.collaboration.status" && (e.data as { requestId?: string }).requestId === request?.id)
		.map(e => (e.data as { state: string }).state);
	record(outcome, { expected: "unknown/unresolved_delivery at restart; the input is never sent again", requestStates: statuses });
	expect(outcome.killedBy).toBe("SIGKILL");
	expect(outcome.requests).toHaveLength(1);
	expect(outcome.events.filter(e => e.type === "agent.collaboration.delivery_unknown").map(e => (e.data as { requestId?: string }).requestId)).toEqual([request!.id]);
	expect(statuses).toContain("unresolved_delivery");
	expect(statuses.indexOf("unresolved_delivery")).toBeGreaterThan(statuses.indexOf("running"));
	expect(outcome.activations.filter(a => a.direction === "request")).toHaveLength(1);
	expect(outcome.events.filter(e => e.conv === "B" && e.type === "main.input" && (e.data as { input_id?: string }).input_id === activation?.inputId)).toHaveLength(1);
	expect(outcome.events.filter(e => e.conv === "B" && e.type === "agent.collaboration.admitted")).toHaveLength(1);
	expect(outcome.model.filter(o => o.phase === "request").every(o => o.copies === 1)).toBe(true);
	expect(outcome.model.filter(o => o.phase === "request" && o.ordinal === 0)).toHaveLength(1);
	expect(outcome.results).toBe(0);
	expect(request?.state).not.toBe("completed");
	// The request ended without a result, so A gets one reply with that final state; the input itself is never resent.
	expect(request?.state).toBe("interrupted");
	expect(outcome.activations.filter(a => a.direction === "reply").map(a => a.requestId)).toEqual([request!.id]);
	expect(outcome.openTurns).toEqual({ A: false, B: false });
	expect(outcome.waitFailures).toEqual([]);
}, 600_000);

test("Q-10 SIGKILL right after the result commit delivers the result to the requester exactly once", async () => {
	const outcome = await scenario("collaboration.result.committed");
	record(outcome, { expected: "the committed result reaches A once, from the restarted gateway" });
	expect(outcome.killedBy).toBe("SIGKILL");
	expect(outcome.requests.map(r => r.state)).toEqual(["completed"]);
	expect(outcome.results).toBe(1);
	expect(outcome.replyInputSeqAfterRestart).not.toBeNull();
	expect(outcome.activations.filter(a => a.direction === "reply").map(a => [a.state, a.quiesced])).toEqual([["consumed", true]]);
	expect(outcome.events.filter(e => e.conv === "A" && e.type === "message.collaboration" && (e.data as { direction?: string; outgoing?: boolean }).direction === "reply")).toHaveLength(1);
	expect(outcome.events.filter(e => e.conv === "A" && e.type === "main.input" && (e.data as { input_ref?: { direction?: string } }).input_ref?.direction === "reply")).toHaveLength(1);
	expect(outcome.model.filter(o => o.phase === "reply").map(o => o.copies)).toEqual([1]);
	expect(outcome.model.filter(o => o.phase === "request" && o.ordinal === 0)).toHaveLength(1);
	expect(outcome.openTurns).toEqual({ A: false, B: false });
	expect(outcome.waitFailures).toEqual([]);
}, 600_000);
