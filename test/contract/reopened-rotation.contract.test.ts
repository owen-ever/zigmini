import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { existsSync, readdirSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { writeRegistry, type SlotRecord } from "../../src/runtime/slots.ts";
import { Store } from "../../src/store.ts";
import { freePort, type Harness, startHarness, within } from "./harness.ts";

// Production 2026-10-20 13:02:11Z: after an engine handoff the successor host reopens main's handoff-parked session with no
// connection. The engine counted that reopen as one attachment nobody owns; the gateway's own open made it two, and the
// rotation's close_session released only the gateway's one, so the old session stayed listed and rotateSession threw
// session_retirement_unconfirmed. Real bridge+engine generations, real Hub and Store, fake model.

const parked = (e: OmoEvent) => e.type === "session_parked" || (e.type === "session_closed" && e.reason === "handoff_parked");

/** Resolves once the successor has reopened every parked session: it deletes each record after its reopen succeeds. */
function parkedRecordsCleared(root: string): Promise<void> {
	const dirs = (readdirSync(root, { recursive: true }) as string[]).filter((path) => path.endsWith("handover-parked")).map((path) => join(root, path));
	if (dirs.length !== 1) throw new Error(`expected one handover-parked directory under ${root}, found ${JSON.stringify(dirs)}`);
	const dir = dirs[0]!;
	const empty = () => !readdirSync(dir).some((name) => name.endsWith(".json"));
	if (empty()) return Promise.resolve();
	const done = Promise.withResolvers<void>();
	const watcher = watch(dir, () => { if (empty()) done.resolve(); });
	if (empty()) done.resolve();
	return within(done.promise, "successor reopened the parked session", 60_000).finally(() => watcher.close());
}

function slot(state: SlotRecord["state"], port: number): SlotRecord {
	return { slot: "a", state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
}

test("main rotates after the successor engine host reopened its handoff-parked session", async () => {
	let h: Harness | undefined;
	let hub: Hub | undefined;
	let store: Store | undefined;
	let successor: OmoClient | undefined;
	let failed: unknown = null;
	const signals = new EventEmitter();
	try {
		h = await startHarness({ onEvent(event) { hub?.onEvent(event); } });
		const active = h;
		const slotsFile = join(active.home, "run", "runtime-slots.json");
		writeRegistry(slotsFile, { schema: 1, slots: [slot("active", Number(new URL(active.url).port))] });
		store = new Store(join(active.home, "reopened-rotation-db"));
		const db = store;
		const mainHub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
			cwd: active.workDir, sessionDir: active.sessionDir, permissionPreset: "full-access", sttLanguage: "en",
		}, (event) => {
			if (event.conv === "main" && ["turn.completed", "session.rotated"].includes(event.type)) signals.emit(event.type, event.data);
		});
		hub = mainHub;
		mainHub.attachOmo(active.omo);
		await mainHub.onOmoStatus("ready");
		const send = async (text: string) => {
			const done = once(signals, "turn.completed");
			await mainHub.sendText("main", text, { channel: "web", adapter: "reopened-rotation-contract" }, "owner");
			await within(done, `main turn for ${text}`, 60_000);
		};
		await send("hello before the handoff");
		const oldPath = db.getConversation("main")?.threadId;
		expect(oldPath?.startsWith(active.sessionDir)).toBe(true);

		// The old generation drains: main is parked for the successor, and the old engine host exits.
		await mainHub.onOmoStatus("disconnected");
		const mainParked = active.waitForEvent("main parked", parked, 60_000);
		const exited = active.waitForOutput(/after a generation drain; not restarting/, "drained engine exit", 90_000);
		const response = await fetch(new URL("/internal/generation", active.url.replace(/^ws/, "http")), {
			method: "POST", headers: { authorization: `Bearer ${active.token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "drain" }),
		});
		expect(response.status).toBe(200);
		await mainParked;
		await exited;

		// The successor engine host on the same socket reopens the parked session by itself, with no connection.
		const nextPort = freePort();
		writeRegistry(slotsFile, { schema: 1, slots: [slot("active", nextPort)] });
		const next = await active.spawnBridge({ ZGW_RUNTIME_SLOT: "a", ZGW_OMO_PORT: String(nextPort) }, "bridge-a-next");
		await parkedRecordsCleared(dirname(active.home));

		const ready = Promise.withResolvers<void>();
		successor = new OmoClient(next.url, active.token, {
			onEvent(event) { mainHub.onEvent(event); },
			onStatus(status) { if (status === "ready") ready.resolve(); },
		});
		successor.start();
		await within(ready.promise, "successor connection ready", 60_000);
		mainHub.attachOmo(successor);
		await mainHub.onOmoStatus("ready");

		const rotated = within(once(signals, "session.rotated"), "session.rotated", 60_000);
		await mainHub.rotateSession("main", "manual");
		const [data] = await rotated as [{ from: string; to: string }];
		const newPath = db.getConversation("main")?.threadId;
		expect(newPath).not.toBe(oldPath);
		expect(data).toMatchObject({ from: oldPath!, to: newPath! });
		const listed = await successor.command<{ sessions: { sessionPath?: string }[] }>("list_sessions", { include_all: true, include_workers: true });
		expect(listed.sessions.some((entry) => entry.sessionPath === oldPath)).toBe(false);

		await send("hello after the rotation");
		expect(existsSync(newPath!)).toBe(true);
	} catch (error) {
		failed = error;
		console.log(`REOPENED_ROTATION_FAILURE ${String(error)}\n${h?.processLog().slice(-4000) ?? ""}`);
		throw error;
	} finally {
		const errors: unknown[] = [];
		for (const close of [
			() => hub?.onOmoStatus("disconnected"),
			() => successor?.stop(),
			() => h?.stop(),
			() => store?.close(),
		]) {
			try { await close(); } catch (error) { errors.push(error); }
		}
		signals.removeAllListeners();
		if (errors.length && failed === null) throw new AggregateError(errors, "reopened rotation contract cleanup failed");
	}
}, 240_000);
