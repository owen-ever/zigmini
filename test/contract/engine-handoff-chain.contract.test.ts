import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { engineOmo } from "../../src/engine/build-id.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { type SlotRecord, writeRegistry } from "../../src/runtime/slots.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { freePort, startHarness, within } from "./harness.ts";

// Two updates one after the other, with real bridges and engines on one home. The second one hands over from an engine that itself
// took over, and that engine is senpi 2026.12.23-4, which ignores a bare SIGUSR1 (the bridge-drain engine patch). In each update an idle
// main session moves at once, a work in the middle of a turn moves at its next step (bug 704), and the old engine then exits by itself.
// ZGW_STORE_OLD_ENGINE, the folder of an engine users can come from, adds the update that leaves that engine.
const OLD = process.env.ZGW_STORE_OLD_ENGINE;

type Session = { readonly sessionId: string };

async function connect(url: string, token: string) {
	const events: OmoEvent[] = [];
	const waiters: { readonly pred: (event: OmoEvent) => boolean; readonly resolve: () => void }[] = [];
	const ready = Promise.withResolvers<void>();
	const omo = new OmoClient(url, token, {
		onEvent: (event) => {
			events.push(event);
			for (const waiter of [...waiters]) if (waiter.pred(event)) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(); }
		},
		onStatus: (status) => { if (status === "ready") ready.resolve(); },
	}, crypto.randomUUID());
	omo.start();
	await within(ready.promise, "engine connection", 60_000);
	const next = (label: string, pred: (event: OmoEvent) => boolean) => within(new Promise<void>((resolve) => { waiters.push({ pred, resolve }); }), label, 60_000);
	return {
		omo, events,
		parked: (label: string, id: string) => next(`${label} parked`, (event) => event.sessionId === id && event.type === "session_closed" && event.reason === "handoff_parked"),
		entries: async (id: string) => (await omo.command<{ entries: unknown[] }>("get_entries", { sessionId: id })).entries,
		turn: async (id: string, message: string) => {
			const idle = next(`turn "${message}"`, (event) => event.sessionId === id && event.type === "agent_idle");
			await omo.command("prompt", { sessionId: id, message });
			await idle;
		},
	};
}

async function chain(engines: readonly string[]): Promise<void> {
	const h = await startHarness({ omoBin: engines[0]! });
	const slotsFile = join(h.home, "run", "runtime-slots.json");
	const links: Awaited<ReturnType<typeof connect>>[] = [];
	const link = async (url: string) => { const opened = await connect(url, h.token); links.push(opened); return opened; };
	let failed: unknown = null;
	try {
		const slot = (name: "a" | "b", state: SlotRecord["state"], port: number): SlotRecord =>
			({ slot: name, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() });
		const open = ({ omo }: { omo: OmoClient }, file: string, role: "main" | "work") => omo.command<Session>("open_session", {
			sessionPath: join(h.sessionDir, file), cwd: h.workDir, kind: role === "main" ? "interactive" : "worker", retain_on_disconnect: true, auto_title: false,
			context: role === "main" ? { zgw_role: "main", zgw_conv: "main" } : { zgw_role: "work", zgw_work: file, zgw_conv: "main" },
		});
		const control = async (action: "hold" | "release" | "entered", id: string) =>
			expect((await fetch(`${h.fakeModelUrl}/__control/${action}/${id}`, { method: action === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(30_000) })).ok).toBe(true);
		let old = { slot: "a" as "a" | "b", port: Number(new URL(h.url).port), url: h.url };
		let from = await link(old.url);
		let main = await open(from, "main.jsonl", "main");
		await from.turn(main.sessionId, "hello 0");
		for (const [index, engine] of engines.slice(1).entries()) {
			const update = index + 1, gate = `chain-${update}`;
			const fresh = { slot: old.slot === "a" ? "b" as const : "a" as const, port: freePort() };
			writeRegistry(slotsFile, { schema: 1, slots: [slot(old.slot, "active", old.port), slot(fresh.slot, "starting", fresh.port)] });
			const { url } = await h.spawnBridge({ ZGW_RUNTIME_SLOT: fresh.slot, ZGW_OMO_PORT: String(fresh.port), ZGW_OMO_BIN: engine }, `bridge-${update + 1}`);
			const work = await open(from, `work-${update}.jsonl`, "work");
			await control("hold", gate);
			const entered = control("entered", gate);
			await from.omo.command("prompt", { sessionId: work.sessionId, message: `ZGW_TEST_WRITE_HOLD ${gate}` });
			await entered;
			const kept = (await from.entries(main.sessionId)).length;

			writeRegistry(slotsFile, { schema: 1, slots: [slot(old.slot, "draining", old.port), slot(fresh.slot, "active", fresh.port)] });
			const exited = h.waitForOutput(new RegExp(`(after a generation drain; not restarting[\\s\\S]*){${update}}`), `engine ${update} exit`, 90_000);
			const mainParked = from.parked(`main in update ${update}`, main.sessionId);
			const drained = await fetch(new URL("/internal/generation", old.url.replace(/^ws/, "http")), { method: "POST",
				headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "drain" }) });
			expect(drained.status).toBe(200);
			await mainParked;
			const to = await link(url);
			main = await open(to, "main.jsonl", "main");
			expect((await to.entries(main.sessionId)).length).toBeGreaterThanOrEqual(kept);
			await to.turn(main.sessionId, `hello ${update}`);

			expect((await from.omo.command<{ isStreaming: boolean }>("get_state", { sessionId: work.sessionId })).isStreaming).toBe(true);
			const workParked = from.parked(`work in update ${update}`, work.sessionId);
			await control("release", gate);
			await workParked;
			await exited;
			const reopened = await open(to, `work-${update}.jsonl`, "work");
			// The engine's own state records follow the last message.
			const lastRole = async () => (await to.entries(reopened.sessionId)).map((entry) => (entry as { message?: { role?: string } }).message?.role).filter(Boolean).at(-1);
			// The step that ran when the update came is in the session, and nothing after it: the gateway, which is not here, asks for the rest.
			// An engine of 5.1.79 finishes the turn first.
			expect(await lastRole()).toBe(engineOmo(join(engines[index]!, "../../..")) === "5.1.79" ? "assistant" : "toolResult");
			await to.turn(reopened.sessionId, "go on");
			expect(await lastRole()).toBe("assistant");
			from.omo.stop();
			from = to;
			old = { ...fresh, url };
		}
	} catch (error) {
		failed = error;
		console.log(`CHAIN_LOG ${h.processLog().split("\n").filter((line) => !line.startsWith("[fake-model]")).slice(-60).join("\n")}`);
		throw error;
	} finally {
		for (const { omo } of links) omo.stop();
		await h.stop().catch((error) => { if (failed === null) throw error; });
	}
}

test("two updates in a row: each old engine hands its sessions over and exits", () => chain([omoUnderTest(), omoUnderTest(), omoUnderTest()]), 300_000);
test.if(Boolean(OLD))("an update that leaves the engine of ZGW_STORE_OLD_ENGINE, and the next one", () =>
	chain([join(realpathSync(OLD!), "node_modules", ".bin", "omo"), omoUnderTest(), omoUnderTest()]), 300_000);
