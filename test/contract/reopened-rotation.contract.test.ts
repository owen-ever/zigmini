import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { existsSync, readdirSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";
import { writeRegistry, type SlotRecord } from "../../src/runtime/slots.ts";
import { Store } from "../../src/store.ts";
import { leaveUnclassified } from "../fixtures/parked-session.ts";
import { freePort, type Harness, startHarness, within } from "./harness.ts";

// Production 2026-10-20 13:00:38-13:02:11Z. Slot b held main. A new slot a engine host found a stale handoff-parked
// record of main in its own daemon directory (left by slot a's earlier drain), and its reopen failed with session_held
// while slot b still held the session. Slot b drained and exited, the retried reopen succeeded with no connection, and
// the engine counted that reopen as an attachment nobody owns. The gateway's open made it two, the rotation's
// close_session released only the gateway's one, and rotateSession threw session_retirement_unconfirmed.
// Bug 562: the engine counted each session_held refusal as a failed open and dropped the park after 8 (about 2 s), so a
// slot b that held main longer than that lost the reopen. Slot b drains here only after the successor logged its second
// hold line (its 40th held poll, past the old cap); an engine that still counts held refusals gives up first.
// Real bridge+engine generations, real Hub and Store, fake model.

const parked = (e: OmoEvent) => e.type === "session_parked" || (e.type === "session_closed" && e.reason === "handoff_parked");
type Listed = { sessions: { sessionId?: string; sessionPath?: string }[] };

function parkedDirs(root: string): string[] {
	return (readdirSync(root, { recursive: true }) as string[]).filter((path) => path.endsWith("handover-parked")).map((path) => join(root, path));
}

const hasRecords = (dir: string) => readdirSync(dir).some((name) => name.endsWith(".json"));

/** Resolves once `dir` holds no parked record: the successor deletes each record after its reopen succeeds. */
function recordsCleared(dir: string, label: string): Promise<void> {
	if (!hasRecords(dir)) return Promise.resolve();
	const done = Promise.withResolvers<void>();
	const watcher = watch(dir, () => { if (!hasRecords(dir)) done.resolve(); });
	if (!hasRecords(dir)) done.resolve();
	return within(done.promise, label, 60_000).finally(() => watcher.close());
}

function slot(name: "a" | "b", state: SlotRecord["state"], port: number): SlotRecord {
	return { slot: name, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
}

async function drain(url: string, token: string): Promise<void> {
	const response = await fetch(new URL("/internal/generation", url.replace(/^ws/, "http")), {
		method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "drain" }),
	});
	expect(response.status).toBe(200);
}

async function connect(url: string, token: string, onEvent: (event: OmoEvent) => void): Promise<OmoClient> {
	const ready = Promise.withResolvers<void>();
	const client = new OmoClient(url, token, { onEvent, onStatus(status: OmoStatus) { if (status === "ready") ready.resolve(); } });
	client.start();
	await within(ready.promise, `connection to ${url}`, 60_000);
	return client;
}

test("main rotates after a stale parked record let the next slot a host reopen it once slot b released it", async () => {
	let h: Harness | undefined;
	let hub: Hub | undefined;
	let store: Store | undefined;
	const clients: OmoClient[] = [];
	let failed: unknown = null;
	const signals = new EventEmitter();
	try {
		h = await startHarness({ onEvent(event) { hub?.onEvent(event); } });
		const active = h;
		const slotsFile = join(active.home, "run", "runtime-slots.json");
		const aPort = Number(new URL(active.url).port);
		const bPort = freePort();
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", aPort)] });
		store = new Store(join(active.home, "reopened-rotation-db"));
		const db = store;
		const mainHub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
			cwd: active.workDir, sessionDir: active.sessionDir, permissionPreset: "full-access", sttLanguage: "en",
		}, (event) => {
			if (event.conv === "main" && ["turn.completed", "session.rotated"].includes(event.type)) signals.emit(event.type, event.data);
		});
		hub = mainHub;
		const useEngine = async (client: OmoClient) => {
			mainHub.attachOmo(client);
			await mainHub.onOmoStatus("ready");
		};
		const send = async (text: string) => {
			const done = once(signals, "turn.completed");
			await mainHub.sendText("main", text, { channel: "web", adapter: "reopened-rotation-contract" }, "owner");
			await within(done, `main turn for ${text}`, 60_000);
		};
		await useEngine(active.omo);
		await send("hello on slot a");
		const oldPath = db.getConversation("main")?.threadId;
		expect(oldPath?.startsWith(active.sessionDir)).toBe(true);

		// Slot a drains: main's park record stays in slot a's daemon directory, and nothing consumes it yet.
		await mainHub.onOmoStatus("disconnected");
		const parkedOnA = active.waitForEvent("main parked on slot a", parked, 60_000);
		const exitedA = active.waitForOutput(/after a generation drain; not restarting/, "slot a engine exit", 90_000);
		await drain(active.url, active.token);
		await parkedOnA;
		await exitedA;
		leaveUnclassified(oldPath!);
		const dirs = parkedDirs(dirname(active.home));
		expect(dirs.length).toBe(1);
		const slotADir = dirs[0]!;
		expect(hasRecords(slotADir)).toBe(true);

		// Slot b becomes active and the gateway's main runs there.
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "draining", aPort), slot("b", "active", bPort)] });
		const b = await active.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		const onB = await connect(b.url, active.token, (event) => mainHub.onEvent(event));
		clients.push(onB);
		await useEngine(onB);
		await send("hello on slot b");
		expect(db.getConversation("main")?.threadId).toBe(oldPath);

		// A new slot a host reads the stale record and is refused while slot b holds main; slot b then drains. Slot a is active here: a
		// generation that an update starts drops such a record first (bug 704, src/engine/left-parks.ts), a restarted active one reads it.
		const nextAPort = freePort();
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", nextAPort), slot("b", "draining", bPort)] });
		const held = active.waitForOutput(/successor reopen parked session [^\n]*(?:failed|waiting on the holder):[^\n]*session_held/,
			"slot a reopen refused while slot b holds main", 60_000);
		const pastCap = active.waitForOutput(/waiting on the holder:[^\n]*session_held[\s\S]*waiting on the holder:[^\n]*session_held|gave up reopening parked session/,
			"slot a still waiting on slot b past the old attempt cap", 120_000);
		const nextA = await active.spawnBridge({ ZGW_RUNTIME_SLOT: "a", ZGW_OMO_PORT: String(nextAPort) }, "bridge-a-next");
		await held;
		await pastCap;
		expect(active.processLog()).not.toContain("gave up reopening parked session");
		await mainHub.onOmoStatus("disconnected");
		await drain(b.url, active.token);
		await recordsCleared(slotADir, "slot a reopened main after slot b released it");
		expect(active.processLog()).not.toContain("gave up reopening parked session");

		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", nextAPort), slot("b", "draining", bPort)] });
		const onA = await connect(nextA.url, active.token, (event) => mainHub.onEvent(event));
		clients.push(onA);
		await useEngine(onA);
		const rotated = within(once(signals, "session.rotated"), "session.rotated", 60_000);
		await mainHub.rotateSession("main", "manual");
		const [data] = await rotated as [{ from: string; to: string }];
		const newPath = db.getConversation("main")?.threadId;
		expect(newPath).not.toBe(oldPath);
		expect(data).toMatchObject({ from: oldPath!, to: newPath! });
		const listed = await onA.command<Listed>("list_sessions", { include_all: true, include_workers: true });
		expect(listed.sessions.some((entry) => entry.sessionPath === oldPath)).toBe(false);

		await send("hello after the rotation");
		expect(existsSync(newPath!)).toBe(true);
	} catch (error) {
		failed = error;
		console.log(`REOPENED_ROTATION_FAILURE ${String(error)}\n${h?.processLog().slice(-5000) ?? ""}`);
		throw error;
	} finally {
		const errors: unknown[] = [];
		for (const close of [
			() => hub?.onOmoStatus("disconnected"),
			...clients.map((client) => () => client.stop()),
			() => h?.stop(),
			() => store?.close(),
		]) {
			try { await close(); } catch (error) { errors.push(error); }
		}
		signals.removeAllListeners();
		if (errors.length && failed === null) throw new AggregateError(errors, "reopened rotation contract cleanup failed");
	}
}, 240_000);

test("a session the successor reopened with no connection is gone after its owner's one close_session", async () => {
	const h = await startHarness();
	const clients: OmoClient[] = [];
	let failed: unknown = null;
	try {
		const slotsFile = join(h.home, "run", "runtime-slots.json");
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", Number(new URL(h.url).port))] });
		const sessionPath = join(h.sessionDir, "main.jsonl");
		const open = (client: OmoClient) => client.command<{ sessionId: string; attached?: boolean }>("open_session", {
			sessionPath, cwd: h.workDir, kind: "interactive", retain_on_disconnect: true, auto_title: false, permissionPreset: "full-access",
			context: { zgw_role: "main", zgw_conv: "main" },
		});
		const first = await open(h.omo);
		const idle = h.waitForEvent("first turn idle", (e) => e.type === "agent_idle" && e.sessionId === first.sessionId, 60_000);
		await h.omo.command("prompt", { sessionId: first.sessionId, message: "hello" });
		await idle;
		const mainParked = h.waitForEvent("main parked", parked, 60_000);
		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained engine exit", 90_000);
		await drain(h.url, h.token);
		await mainParked;
		await exited;
		leaveUnclassified(sessionPath);
		const dirs = parkedDirs(dirname(h.home));
		expect(dirs.length).toBe(1);

		const nextPort = freePort();
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", nextPort)] });
		const next = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "a", ZGW_OMO_PORT: String(nextPort) }, "bridge-a-next");
		await recordsCleared(dirs[0]!, "successor reopened the parked session");
		const owner = await connect(next.url, h.token, () => {});
		clients.push(owner);
		const reopened = await open(owner);
		expect(reopened.attached).toBe(true);
		await owner.command("close_session", { sessionId: reopened.sessionId });
		const listed = await owner.command<Listed>("list_sessions", { include_all: true, include_workers: true });
		expect(listed.sessions.filter((entry) => entry.sessionId === reopened.sessionId || entry.sessionPath === sessionPath)).toEqual([]);
	} catch (error) {
		failed = error;
		console.log(`REOPENED_CLOSE_FAILURE ${String(error)}\n${h.processLog().slice(-4000)}`);
		throw error;
	} finally {
		for (const client of clients) client.stop();
		await h.stop().catch((error) => { if (failed === null) throw error; });
	}
}, 180_000);
