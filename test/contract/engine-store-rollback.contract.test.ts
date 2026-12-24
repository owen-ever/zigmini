import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { readStoreSchema } from "../../src/engine/schema-guard.ts";
import { supportedSchema } from "../../src/engine/thread-schema.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { type SlotRecord, writeRegistry } from "../../src/runtime/slots.ts";
import { engineStore, openedBy } from "../../src/update/engine-store.ts";
import { generationHealth } from "../../src/update/handoff-system.ts";
import { openThread, reachedModel, STORE_PROBE, threadRegistered, threadTool, withStoreCopy } from "../fixtures/engine-store-rig.ts";
import { freePort, startHarness, within } from "./harness.ts";

// Port plan 3.9 with two real engines in an isolated home and the fake model. ZGW_STORE_OLD_ENGINE and ZGW_STORE_NEW_ENGINE are
// engine folders (the ones that hold node_modules/.bin/omo) of 5.1.79 and 5.1.188. Without both the test is skipped.
// The bridges are started here instead of by launchd, so the launchctl part of systemEngineStore is not covered.

const OLD = process.env.ZGW_STORE_OLD_ENGINE;
const NEW = process.env.ZGW_STORE_NEW_ENGINE;

function record(slot: "a" | "b", state: SlotRecord["state"], port: number, engine: string): SlotRecord {
	return { slot, state, port, version: "contract", snapshot: "contract", engine, since: new Date().toISOString() };
}

const deliveries = (gateway: string) => withStoreCopy(gateway, (db) =>
	(db.query("SELECT delivery_id FROM deliveries ORDER BY delivery_id").all() as { delivery_id: string }[]).map((row) => row.delivery_id));

test.if(Boolean(OLD && NEW))("an update that fails after the new engine raised the store goes back to an old engine that works", async () => {
	const roots = { old: realpathSync(OLD!), new: realpathSync(NEW!) };
	const bin = (root: string) => join(root, "node_modules", ".bin", "omo");
	// Kinds of subtasks that only the old engine tells apart: the new one merges them in the file.
	const kinds = { categories: { "deep-low": { model: "fixture/low" }, "deep-high": { model: "fixture/high" } } };
	const h = await startHarness({ omoBin: bin(roots.old), omoConfig: kinds, extensions: [STORE_PROBE] });
	const clients: OmoClient[] = [];
	const ports = new Map<string, number>([["old", Number(new URL(h.url).port)]]);
	let failed: unknown = null;
	try {
		const gateway = join(h.agentDir, "gateway");
		const settings = join(h.agentDir, "..", "home", ".omo", "omo.json");
		const kindsNow = () => Object.keys((JSON.parse(readFileSync(settings, "utf8")) as typeof kinds).categories);
		const schema = () => {
			const found = readStoreSchema(h.agentDir);
			return found.state === "ok" ? found.version : null;
		};
		const generation = async (port: number, action: "status" | "terminate") => {
			const answer = await fetch(`http://127.0.0.1:${port}/internal/generation`, { method: "POST",
				headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" }, body: JSON.stringify({ action }) });
			return await answer.json() as { omo: string; omoPid: number };
		};
		const sessions = () => Object.fromEntries(readdirSync(h.sessionDir).filter((name) => name.endsWith(".jsonl")).sort().map((name) => [name, readFileSync(join(h.sessionDir, name), "utf8")]));

		const turn = async (client: OmoClient, idle: (sessionId: string) => Promise<unknown>, path: string, message: string) => {
			const { sessionId } = await client.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, path), cwd: h.workDir, auto_title: false });
			const done = idle(sessionId);
			await client.command("prompt", { sessionId, message });
			await done;
			expect(h.fakeModelRequests().some((request) => request.userMessages.some((text) => text.includes(message)))).toBe(true);
		};
		await turn(h.omo, (id) => h.waitForEvent("first turn", (e) => e.type === "agent_idle" && e.sessionId === id, 60_000), "existing.jsonl", "store check before the update");
		/** The kinds of the lines in the conversation that lives through all of it. */
		const kindsOfLines = () => readFileSync(join(h.sessionDir, "existing.jsonl"), "utf8").trimEnd().split("\n").map((line) => {
			const entry = JSON.parse(line) as { type: string; customType?: string; message?: { role: string } };
			return entry.customType ?? entry.message?.role ?? entry.type;
		});
		const afterTurn = kindsOfLines();
		const before = supportedSchema(roots.old);
		expect(schema()).toBe(before);
		const rows = deliveries(gateway);

		const spawnOld = async (label: string) => {
			const port = freePort();
			ports.set("old", port);
			return await h.spawnBridge({ ZGW_OMO_PORT: String(port) }, label);
		};
		const old = record("a", "active", ports.get("old")!, "old");
		const restarted = Promise.withResolvers<{ readonly url: string }>();
		const store = engineStore({
			folder: join(h.home, "update", "engine-store"), shownFolder: "engine-store", store: () => gateway,
			shownPath: (path) => path, settings: () => realpathSync(settings),
			support: (engine) => {
				try {
					return supportedSchema(roots[engine as keyof typeof roots]);
				} catch {
					return null;
				}
			},
			previousEngine: () => "old",
			holders: (files) => openedBy(files)?.map((pid) => ({ pid, name: "engine", ours: true })) ?? null,
			stop: async (engine) => {
				for (const [name, port] of ports) {
					if (engine !== null && engine !== name) continue;
					const { omoPid } = await generation(port, "terminate");
					// The engine is the bridge's child, not ours, so its end has no event here; the bridge's own answer tells it.
					const deadline = Date.now() + 60_000;
					while ((await generation(port, "status")).omo === "running") if (Date.now() > deadline) throw new Error(`engine ${omoPid} did not end`);
				}
				return true;
			},
			start: async () => { restarted.resolve(await spawnOld("old-again")); return null; },
			log: (line) => console.log(`STORE ${line}`), now: () => Date.now(), sleep: (ms) => Bun.sleep(ms),
		});

		expect(store.interrupted()).toBe(false);
		expect(await store.copy(old, "new")).toBe(null);
		const bPort = freePort();
		const fresh = record("b", "starting", bPort, "new");
		writeRegistry(join(h.home, "run", "runtime-slots.json"), { schema: 1, slots: [old, fresh] });
		await h.spawnBridge({ ZGW_OMO_BIN: bin(roots.new), ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		ports.set("new", bPort);
		expect(await generationHealth(fresh, h.token, h.sessionDir, h.workDir)).toBe(null);
		expect(schema()).toBeGreaterThan(before);
		console.log(`STORE_SCHEMA before=${before} raised=${schema()}`);
		// Only the new engine merges the two; the old one, which still runs, may already have given `deep` its own name again.
		expect(kindsNow()).toHaveLength(1);
		store.checked();

		// Without the copy the old engine's bridge refuses the raised store.
		mkdirSync(join(h.home, "omo"), { recursive: true });
		symlinkSync(roots.old, join(h.home, "omo", "current"));
		const refused = await h.spawnBridge({ ZGW_OMO_PORT: String(freePort()) }, "old-without-the-copy");
		expect(await within(refused.exited, "refused old bridge", 30_000)).toBe(0);
		await h.waitForOutput(/schema guard: 저장소 스키마 \d+ > 엔진 지원/, "schema refusal", 10_000);

		const files = sessions();
		const beforeStop = kindsOfLines();
		const back = await store.putBack(old, "new", true);
		console.log(`STORE_NOTE ${back.note}`);
		expect(back.full).toBe(false);
		expect(back.note).toContain("put back");
		expect(schema()).toBe(before);
		const kept = sessions();
		expect(Object.keys(kept)).toEqual(Object.keys(files));
		// An engine that stops may close its open sessions with a line of its own; what the conversation held stays byte for byte.
		const added = Object.entries(kept).flatMap(([name, text]) => {
			expect([name, text.startsWith(files[name]!)]).toEqual([name, true]);
			return text.slice(files[name]!.length).split("\n").filter(Boolean).map((line) => {
				const entry = JSON.parse(line) as { type: string; customType?: string };
				return `${name} ${entry.customType ?? entry.type}`;
			});
		});
		console.log(`SESSION_ADDED ${JSON.stringify(added)}; lines after the turn ${JSON.stringify(afterTurn)}, then ${JSON.stringify(beforeStop.slice(afterTurn.length))}, while the engines stopped ${JSON.stringify(kindsOfLines().slice(beforeStop.length))}`);
		expect(added.filter((line) => / (?:message|compaction)$/.test(line))).toEqual([]);
		expect(deliveries(gateway)).toEqual(rows);
		expect(kindsNow()).toEqual(["deep-low", "deep-high"]);

		const waiters: { id: string; resolve: () => void }[] = [];
		const ready = Promise.withResolvers<void>();
		const client = new OmoClient((await within(restarted.promise, "old bridge started again", 10_000)).url, h.token, {
			onEvent: (event) => {
				if (event.type === "agent_idle") for (const waiter of waiters) if (waiter.id === event.sessionId) waiter.resolve();
			},
			onStatus: (status) => { if (status === "ready") ready.resolve(); },
		});
		clients.push(client);
		client.start();
		await within(ready.promise, "old engine ready again", 90_000);
		const idle = (id: string) => within(new Promise<void>((resolve) => { waiters.push({ id, resolve }); }), "turn on the old engine", 60_000);
		await turn(client, idle, "existing.jsonl", "store check in the existing conversation");
		// The conversation goes on: the model gets what was said before the update, too.
		const continued = h.fakeModelRequests().filter(({ userMessages }) => userMessages.some((message) => message.includes("store check in the existing conversation")));
		expect(continued.map(({ userMessages }) => userMessages.some((message) => message.includes("store check before the update")))).toContain(true);
		await turn(client, idle, "new.jsonl", "store check in a new conversation");

		// The old engine's own thread tools work on the store that was put back.
		const sender = await openThread(client, h, "sender.jsonl");
		const receiver = await openThread(client, h, "receiver.jsonl");
		await Promise.all([threadRegistered(h, sender), threadRegistered(h, receiver)]);
		const listed = await threadTool(client, sender, "thread_list", { all_scope: true });
		expect(listed.error).toBeUndefined();
		expect(listed.threads?.map(({ thread }) => thread)).toContain(receiver.id);
		const arrived = idle(receiver.handle);
		void arrived.catch(() => {});
		const sent = await threadTool(client, sender, "thread_send", { thread: receiver.id, message: "message through the store that was put back", all_scope: true });
		expect(sent.error).toBeUndefined();
		await arrived;
		expect(reachedModel(h, "message through the store that was put back")).toBe(true);
		expect(deliveries(gateway)).toHaveLength(rows.length + 1);
		expect(schema()).toBe(before);
	} catch (error) {
		failed = error;
		throw error;
	} finally {
		for (const client of clients) client.stop();
		await h.stop().catch((error) => { if (failed === null) throw error; });
	}
}, 600_000);
