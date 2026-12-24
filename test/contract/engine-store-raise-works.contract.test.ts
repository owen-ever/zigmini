import { expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { type SlotRecord, writeRegistry } from "../../src/runtime/slots.ts";
import { generationHealth } from "../../src/update/handoff-system.ts";
import { engineBin, openThread, STORE_IDLE, STORE_PROBE, storeShows, storeVersion, threadRegistered, threadTool } from "../fixtures/engine-store-rig.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";

// The first update from OMO 5.1.79 to 5.1.188: the new engine's check raises the shared store to schema 22 while main and the works are
// still on the old engine, whose own writes to that store are refused from then on. Messages of the user, instructions of main and reports
// of a work do not go through that store, so all of them must still arrive. The real gateway and both real engines run on the fake
// model in an isolated home. ZGW_STORE_OLD_ENGINE and ZGW_STORE_NEW_ENGINE are engine folders; without both the test is skipped.
const OLD = process.env.ZGW_STORE_OLD_ENGINE;
const NEW = process.env.ZGW_STORE_NEW_ENGINE;
const ROOT = new URL("../..", import.meta.url).pathname;
const TO = 22;
type WorkAnswer = { work?: { id: string; title: string }; command?: { seq: number } };
type WorkView = WorkAnswer & { commands: { seq: number; delivery: string }[]; updates: { kind: string; commandSeq: number }[] };

function until(web: SocketClient, label: string, from: number, matches: (event: Envelope) => boolean): Promise<Envelope> {
	const seen = web.events.slice(from).find(matches);
	if (seen) return Promise.resolve(seen);
	const hit = Promise.withResolvers<Envelope>();
	const listener = () => {
		const event = web.events.at(-1);
		if (event !== undefined && matches(event)) hit.resolve(event);
	};
	web.socket.addEventListener("message", listener);
	return within(hit.promise, label, 120_000).finally(() => web.socket.removeEventListener("message", listener));
}

test.if(Boolean(OLD && NEW))("on the raised store the old engine's main still gets messages, and its works still get instructions and report", async () => {
	const port = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base, omoBin: engineBin(realpathSync(OLD!)), extensions: [STORE_PROBE, STORE_IDLE] });
	const root = dirname(h.home);
	const gatewayHome = join(root, "gateway-home");
	for (const dir of ["data", "transcripts", "media", "run"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	const slot = (name: "a" | "b", state: SlotRecord["state"], at: number): SlotRecord =>
		({ slot: name, state, port: at, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() });
	const registry = (slots: SlotRecord[]) => {
		for (const home of [h.home, gatewayHome]) writeRegistry(join(home, "run", "runtime-slots.json"), { schema: 1, slots });
	};
	const gate = async (operation: string, id: string, method: "GET" | "POST") => {
		const answer = await fetch(`${h.fakeModelUrl}/__control/${operation}/${id}`, { method, signal: AbortSignal.timeout(120_000) });
		if (!answer.ok) throw new Error(`gate ${operation} ${id} answered ${answer.status}`);
	};
	const logs: string[] = [];
	let gateway: { proc: Subprocess<"ignore", "pipe", "pipe">; drained: Promise<void> } | null = null;
	let web: SocketClient | null = null;
	try {
		const active = slot("a", "active", Number(new URL(h.url).port));
		registry([active]);
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: {
			...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
			HOME: join(root, "home"), ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome,
			ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(freePort()),
			ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
			ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
			ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
		} });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, "gateway", 120_000, (text) => { logs.push(text); });
		gateway = { proc, drained: watched.drained };
		await watched.ready;
		const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web = client;
		client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		await until(client, "gateway OMO ready", 0, (event) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
			(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"));

		let typed = "";
		/** Types `text` into main and resolves to the rest of main's answer that starts with `start`. */
		const main = async (text: string, start: string, accepts: (rest: string) => boolean = () => true): Promise<string> => {
			const mark = client.events.length;
			const before = typed;
			typed = text;
			client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
			const rest = (event: Envelope) => String((event.data as { text?: unknown }).text).slice(start.length);
			const answer = await until(client, `main's answer to ${text.slice(0, 80)}`, mark, (event) => event.type === "message.final" && event.conv === "main" &&
				String((event.data as { text?: unknown }).text).startsWith(start) && accepts(rest(event))).catch(async (error) => {
				const requests = h.fakeModelRequests();
				const carrying = (part: string) => requests.filter((request) => request.userMessages.some((message) => message.includes(part))).length;
				console.log(`MAIN_STUCK ${JSON.stringify({ text, carried: carrying(text), carriedBefore: carrying(before) })}`);
				for (const event of client.events.slice(mark).filter((event) => event.conv === "main")) console.log(`MAIN_EVENT ${event.seq} ${event.type} ${JSON.stringify(event.data).slice(0, 420)}`);
				for (const request of requests.slice(-8)) console.log(`MODEL_REQUEST ${request.system.slice(0, 60)} | ${request.userMessages.slice(-3).map((message) => message.slice(-150)).join(" || ")}`);
				const { sessions } = await h.omo.command<{ sessions: { sessionId: string; sessionPath?: string; status: string }[] }>("list_sessions", { include_workers: true });
				for (const session of sessions.filter(({ sessionPath }) => sessionPath?.includes("zgw-main"))) console.log(`MAIN_STATE ${session.status} ${JSON.stringify(await h.omo.command("get_state", { sessionId: session.sessionId })).slice(0, 3000)}`);
				throw error;
			});
			return rest(answer);
		};
		let calls = 0;
		/** A turn of main that a report starts repeats the last tool answer (fake-model.ts), so `mine` tells the answer to this call apart. */
		const tool = async <T extends WorkAnswer>(name: string, args: Record<string, unknown>, mine: (answer: T) => boolean): Promise<T> =>
			JSON.parse(await main(`ZGW_TEST_TOOL ${JSON.stringify({ name, args, id: `call_raise_${++calls}` })}`, "ZGW_TOOL_RESULT ", (rest) => mine(JSON.parse(rest) as T))) as T;
		const view = (id: string, shows: (work: WorkView) => boolean) => tool<WorkView>("zgw_work_get", { work_id: id }, (answer) => answer.work?.id === id && Array.isArray(answer.commands) && shows(answer));
		const works = (event: Envelope) => event.type === "work.status" ? ((event.data as { items?: { kind?: string; id?: string; state?: string }[] }).items ?? []).filter((item) => item.kind === "work") : [];
		const start = async (title: string, instructions: string): Promise<string> => {
			const { work } = await tool("zgw_work_start", { title, goal: "raise contract", cwd: h.workDir, instructions }, (answer) => answer.work?.title === title);
			return work!.id;
		};
		/** Resolves once the engine has taken the second instruction; the work's card moves with it. */
		const accepted = async (id: string): Promise<void> => {
			for (;;) {
				const mark = client.events.length;
				const { commands } = await view(id, (work) => work.commands.some((command) => command.seq === 2));
				if (commands.find((command) => command.seq === 2)?.delivery === "accepted") return;
				await until(client, `second instruction of ${id} taken by the engine`, mark, (event) => works(event).some((item) => item.id === id));
			}
		};
		const STORES = ["open", "closed"] as const;
		// One work at rest and one inside a running turn for each state of the old engine's store, all started before the raise.
		const started: Record<string, { rest: string; running: string }> = {};
		for (const store of STORES) {
			await gate("hold", `work-${store}`, "POST");
			started[store] = { rest: await start(`rest-${store}`, "fixture:silent"), running: await start(`running-${store}`, `fixture:hold:work-${store}`) };
			await gate("entered", `work-${store}`, "GET");
		}
		const probe = await openThread(h.omo, h, "store-idle.jsonl");
		await threadRegistered(h, probe);

		const fresh = slot("b", "starting", freePort());
		registry([active, fresh]);
		await h.spawnBridge({ ZGW_OMO_BIN: engineBin(realpathSync(NEW!)), ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(fresh.port) }, "bridge-b");
		expect(await generationHealth(fresh, h.token, h.sessionDir, h.workDir)).toBe(null);
		await storeShows(join(h.agentDir, "gateway"), `schema ${TO}`, (db) => storeVersion(db) === TO);

		for (const store of STORES) {
			if (store === "closed") {
				expect((await h.omo.command<{ retired: number }>("extension_request", { sessionId: probe.handle, name: "zgw.store.idle", data: {} })).retired).toBeGreaterThan(0);
				expect((await threadTool(h.omo, probe, "thread_list", { all_scope: true })).error?.code).toBe("gateway_schema_too_new");
			}
			expect(await main(`ZGW_TEST_MAIN_PING typed-${store}`, `typed-${store}`)).toBe("");
			const { rest, running } = started[store]!;
			const mark = client.events.length;
			for (const id of [rest, running]) await tool("zgw_work_send", { work_id: id, instructions: `second order, store ${store}` }, (answer) => answer.work?.id === id && answer.command?.seq === 2);
			// The engine has the instruction while the turn still runs; only then the turn goes on.
			await accepted(running);
			await gate("release", `work-${store}`, "POST");
			for (const id of [rest, running]) {
				await until(client, `report of the work at ${id === rest ? "rest" : "a running turn"}, store ${store}`, mark, (event) => works(event).some((item) => item.id === id && item.state === "completed"));
				const { commands } = await view(id, (work) => work.updates.some((update) => update.kind === "completed" && update.commandSeq === 2));
				expect(commands.map((command) => [command.seq, command.delivery]).sort()).toEqual([[1, "accepted"], [2, "accepted"]]);
			}
		}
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
