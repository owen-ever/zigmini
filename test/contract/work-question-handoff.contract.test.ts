import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { writeRegistry, type SlotRecord } from "../../src/runtime/slots.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Bug 127: two works each ask an optional question (waitForAnswer false), then the update's zero-downtime handoff
// (improvement 77) promotes a second bridge+OMO generation and drains the first, which closes both native waits. The
// real gateway (src/main.ts), both real bridges and OMOs run on the fake model. Both questions must stay answerable: one
// takes a resume answer that reaches its work on the new generation; the other is rechecked, and the work's replacement
// report with details as a JSON string must replace it. Every wait is on a gateway event or a process line.

const ROOT = new URL("../..", import.meta.url).pathname;
type Proc = Subprocess<"ignore", "pipe", "pipe">;

function slot(name: "a" | "b", state: SlotRecord["state"], port: number): SlotRecord {
	return { slot: name, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
}

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}

function until(web: SocketClient, label: string, predicate: (event: Envelope) => boolean, timeoutMs = 120_000): Promise<Envelope> {
	const seen = web.events.find(predicate);
	if (seen) return Promise.resolve(seen);
	const hit = Promise.withResolvers<Envelope>();
	const listener = () => {
		const event = web.events.at(-1);
		if (event !== undefined && predicate(event)) hit.resolve(event);
	};
	web.socket.addEventListener("message", listener);
	return within(hit.promise, label, timeoutMs).finally(() => web.socket.removeEventListener("message", listener));
}

function latest(web: SocketClient, id: string): DecisionInfo | undefined {
	return web.events.map(decisionOf).filter((decision) => decision?.id === id).at(-1);
}

test("optional work questions closed by an update handoff stay answerable; a JSON-string recheck report replaces its question", async () => {
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base });
	const root = dirname(h.home);
	const gatewayHome = join(root, "gateway-home");
	for (const dir of ["data", "transcripts", "media", "run"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	mkdirSync(join(h.home, "run"), { recursive: true });
	const aPort = Number(new URL(h.url).port);
	const bPort = freePort();
	const registry = (slots: SlotRecord[]) => {
		for (const home of [h.home, gatewayHome]) writeRegistry(join(home, "run", "runtime-slots.json"), { schema: 1, slots });
	};
	const internal = (url: string, path: string, body: unknown) => fetch(new URL(path, url.replace(/^ws/, "http")), {
		method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
		body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
	});
	const logs: string[] = [];
	const logWaiters: (() => void)[] = [];
	const readyLines = () => logs.join("").match(/zgw\.native_lifecycle [^\n]*"event":"ready"/g)?.length ?? 0;
	const logged = (label: string, predicate: () => boolean) => predicate() ? Promise.resolve() : within(new Promise<void>((resolve) => {
		logWaiters.push(() => { if (predicate()) resolve(); });
	}), label, 60_000);
	let gateway: { proc: Proc; drained: Promise<void> } | null = null;
	let web: SocketClient | null = null;
	try {
		registry([slot("a", "active", aPort)]);
		const env = {
			...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
			HOME: join(root, "home"), ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome,
			ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
			ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
			ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
			ZGW_NOTION_TOKEN_FILE: join(root, "missing-notion-token"), ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"),
			ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
		};
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, "gateway", 120_000, (text) => {
			logs.push(`[gateway] ${text}`);
			for (const waiter of logWaiters) waiter();
		});
		gateway = { proc, drained: watched.drained };
		await watched.ready;
		const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web = client;
		client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		await until(client, "gateway OMO ready", (event) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
			(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"));

		const turnMark = client.events.length;
		client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: {
			text: `ZGW_TEST_WORK_START ${JSON.stringify({ count: 2, cwd: h.workDir, gate: "bug127", ask: true })}` } }));
		await until(client, "main turn that started the works", (event) => client.events.indexOf(event) >= turnMark && event.type === "turn.completed" && event.conv === "main");
		const asked = new Map<string, string>();
		await until(client, "both work questions in the inbox", (event) => {
			const decision = decisionOf(event);
			if (decision?.method === "question" && decision.workId !== null && decision.bindingState === "live") asked.set(decision.workId, decision.id);
			return asked.size === 2;
		});
		const [resumeId, recheckId] = [...asked.values()] as [string, string];
		for (const id of [resumeId, recheckId]) {
			expect(latest(client, id)).toMatchObject({ status: "pending", allowedActions: ["answer"], payload: { waitForAnswer: false } });
		}

		registry([slot("a", "active", aPort), slot("b", "starting", bPort)]);
		const b = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		registry([slot("a", "draining", aPort), slot("b", "active", bPort)]);
		// As the update handoff does, reload again once the gateway's connection to the new generation is ready.
		const readyBefore = readyLines();
		let reloaded = await (await internal(base, "/internal/runtime", { action: "reload" })).json() as { active?: string; error?: string };
		if (reloaded.active !== "b") {
			expect(reloaded.error).toBe("generation_not_ready:b");
			await logged("gateway connected to slot b", () => readyLines() > readyBefore);
			reloaded = await (await internal(base, "/internal/runtime", { action: "reload" })).json() as { active?: string };
		}
		expect(reloaded).toMatchObject({ active: "b" });
		expect((await internal(h.url, "/internal/generation", { action: "drain" })).status).toBe(200);

		const closedBoth = (event: Envelope) => [resumeId, recheckId].every((id) => latest(client, id)?.reason === "async_wait_closed") && event !== undefined;
		await until(client, "both native waits closed by the drain", closedBoth).catch((error) => {
			throw new Error(`${String(error)}; decisions ${JSON.stringify([resumeId, recheckId].map((id) => latest(client, id)))}`);
		});
		await h.waitForOutput(/after a generation drain; not restarting/, "drained OMO exit", 120_000);
		for (const id of [resumeId, recheckId]) {
			expect(latest(client, id)).toMatchObject({ status: "pending", bindingState: "closed", allowedActions: ["resume", "recheck"] });
		}
		expect(b.url).toBe(`ws://127.0.0.1:${bPort}`);

		const answer = (id: string, body: Record<string, unknown>) => fetch(`${base}/api/decisions/${id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(30_000),
			body: JSON.stringify({ expectedRevision: latest(client, id)!.revision, submissionId: crypto.randomUUID(), ...body }),
		});
		const resumeQuestion = latest(client, resumeId)!.payload as { questions: { id: string }[] };
		const resumed = await answer(resumeId, { mode: "resume", response: { answers: { [resumeQuestion.questions[0]!.id]: { selected: ["Yes"] } } } });
		expect(resumed.status).toBe(200);
		await until(client, "resume answer received by the work on the new generation", () => latest(client, resumeId)?.status === "delivered");
		const resumedWork = latest(client, resumeId)!.workId!;
		// The fixture work reports completed on the answer command; that report proves the work's model saw the answer.
		await until(client, "work completed on the answer command", (event) => event.type === "work.status" &&
			((event.data as { items?: { kind?: string; id?: string; state?: string }[] }).items ?? [])
				.some((item) => item.kind === "work" && item.id === resumedWork && item.state === "completed"));
		expect(h.fakeModelRequests().some((request) => request.userMessages.some((message) =>
			message.includes("ZGW_WORK_COMMAND ") && message.includes(resumeId) && message.includes('"decision_operation":"answer"')))).toBe(true);

		expect((await answer(recheckId, { mode: "recheck" })).status).toBe(200);
		await until(client, "recheck replaced by the work's JSON-string report", () => latest(client, recheckId)?.reason === "replaced");
		const old = latest(client, recheckId)!;
		expect(old.status).toBe("closed");
		const replacement = await (await fetch(`${base}/api/decisions/${old.supersededBy}`, { signal: AbortSignal.timeout(30_000) })).json();
		expect(replacement).toMatchObject({ method: "select", status: "pending", workId: old.workId, payload: { title: "Work string choice" } });
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-6000)}`);
	} finally {
		await web?.close().catch(() => {});
		if (gateway !== null) {
			if (gateway.proc.exitCode === null) gateway.proc.kill("SIGTERM");
			await within(gateway.proc.exited, "gateway exit", 30_000).catch(() => {});
			await within(gateway.drained, "gateway output drained", 30_000).catch(() => {});
		}
		await h.stop();
	}
}, 600_000);
