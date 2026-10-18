import { expect, test } from "bun:test";
import { join } from "node:path";
import { OmoClient, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";
import { bridgeLiveness, GenerationRouter } from "../../src/omo/generations.ts";
import { writeRegistry, type SlotRecord } from "../../src/runtime/slots.ts";
import { freePort, startHarness, within } from "./harness.ts";

// Improvement 77 (.omo/plans/gateway-zero-downtime-upgrade.md 0.3): two real bridge+OMO generations on one home.
// The gateway's router opens new sessions on the promoted generation; the old one drains natively (SIGUSR1 from its
// bridge): an idle session parks at once and reopens on the new generation with the same session file, a session in a
// running turn is not parked until its turn ends, and the drained OMO exits and is not restarted.

type State = { readonly sessionId: string; readonly sessionFile: string; readonly isStreaming: boolean };

function slot(slot: "a" | "b", state: SlotRecord["state"], port: number): SlotRecord {
	return { slot, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
}

async function generation(url: string, token: string, action: "status" | "drain"): Promise<Record<string, unknown>> {
	const res = await fetch(new URL("/internal/generation", url.replace(/^ws/, "http")), {
		method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action }),
	});
	expect(res.status).toBe(200);
	return await res.json() as Record<string, unknown>;
}

test("a session parks on the draining generation and reopens on the promoted one with the same file; a running turn is not cut", async () => {
	const h = await startHarness();
	const router: { current: GenerationRouter | null } = { current: null };
	try {
		const slotsFile = join(h.home, "run", "runtime-slots.json");
		const aPort = Number(new URL(h.url).port);
		const bPort = freePort();
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", aPort), slot("b", "starting", bPort)] });
		const b = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		expect((await generation(b.url, h.token, "status")).slot).toBe("b");

		const events: OmoEvent[] = [];
		const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];
		const waitFor = (label: string, pred: (e: OmoEvent) => boolean) => {
			const hit = events.find(pred);
			if (hit) return Promise.resolve(hit);
			return within(new Promise<OmoEvent>((resolve) => waiters.push({ pred, resolve })), label, 60_000);
		};
		const ready = Promise.withResolvers<void>();
		const r = new GenerationRouter([{ slot: "a", url: h.url }, { slot: "b", url: b.url }], "a", {
			connect: (endpoint, handlers) => new OmoClient(endpoint.url, h.token, handlers, crypto.randomUUID()),
			liveness: (endpoint) => bridgeLiveness(endpoint.url, h.token),
			log: () => {},
		}, {
			onEvent: (event) => {
				events.push(event);
				for (const w of [...waiters]) if (w.pred(event)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(event); }
			},
			onStatus: (status: OmoStatus) => { if (status === "ready") ready.resolve(); },
		});
		router.current = r;
		r.start();
		await within(ready.promise, "router ready", 60_000);

		const open = (path: string, role: "main" | "work") => r.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, path), cwd: h.workDir, kind: role === "main" ? "interactive" : "worker", retain_on_disconnect: true,
			context: role === "main" ? { zgw_role: "main", zgw_conv: "main" } : { zgw_role: "work", zgw_work: "handoff-peer", zgw_conv: "main" },
		});
		const main = await open("main.jsonl", "main");
		const peer = await open("peer.jsonl", "work");
		expect([r.ownerOf(main.sessionId), r.ownerOf(peer.sessionId)]).toEqual(["a", "a"]);
		const mainIdle = waitFor("main idle", (e) => e.type === "agent_idle" && e.sessionId === main.sessionId);
		await r.command("prompt", { sessionId: main.sessionId, message: "hello" });
		await mainIdle;
		const before = await r.command<State>("get_state", { sessionId: main.sessionId });
		const entriesBefore = (await r.command<{ entries: unknown[] }>("get_entries", { sessionId: main.sessionId })).entries.length;

		expect((await fetch(`${h.fakeModelUrl}/__control/hold/handoff`, { method: "POST" })).ok).toBe(true);
		const entered = fetch(`${h.fakeModelUrl}/__control/entered/handoff`, { signal: AbortSignal.timeout(30_000) });
		await r.command("prompt", { sessionId: peer.sessionId, message: "ZGW_TEST_WRITE_HOLD handoff" });
		expect((await entered).ok).toBe(true);

		await r.promote("b");
		const fresh = await open("fresh.jsonl", "main");
		expect(r.ownerOf(fresh.sessionId)).toBe("b");

		const mainParked = waitFor("main parked", (e) => e.type === "session_parked" && e.sessionId === main.sessionId);
		const peerParked = waitFor("peer parked", (e) => e.type === "session_parked" && e.sessionId === peer.sessionId);
		expect((await generation(h.url, h.token, "drain")).draining).toBe(true);
		await mainParked;
		expect(r.ownerOf(main.sessionId)).toBeUndefined();
		expect((await r.command<State>("get_state", { sessionId: peer.sessionId })).isStreaming).toBe(true);
		expect(events.some((e) => e.type === "session_parked" && e.sessionId === peer.sessionId)).toBe(false);

		const reopened = await open("main.jsonl", "main");
		expect(r.ownerOf(reopened.sessionId)).toBe("b");
		const after = await r.command<State>("get_state", { sessionId: reopened.sessionId });
		expect([after.sessionId, after.sessionFile]).toEqual([before.sessionId, before.sessionFile]);
		expect((await r.command<{ entries: unknown[] }>("get_entries", { sessionId: reopened.sessionId })).entries.length).toBeGreaterThanOrEqual(entriesBefore);
		const reopenedIdle = waitFor("reopened main idle", (e) => e.type === "agent_idle" && e.sessionId === reopened.sessionId);
		await r.command("prompt", { sessionId: reopened.sessionId, message: "hello again" });
		await reopenedIdle;

		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained OMO exit", 90_000);
		expect((await fetch(`${h.fakeModelUrl}/__control/release/handoff`, { method: "POST" })).ok).toBe(true);
		await peerParked;
		await exited;
		expect((await generation(h.url, h.token, "status")).omo).toBe("exited");
		const peerAgain = await open("peer.jsonl", "work");
		expect(r.ownerOf(peerAgain.sessionId)).toBe("b");

		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", aPort), slot("b", "draining", bPort)] });
		const refused = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(freePort()) }, "bridge-b-refused");
		expect(await within(refused.exited, "draining slot bridge exit", 30_000)).toBe(0);
		await h.waitForOutput(/slot b is not starting or active/, "draining slot refusal", 10_000);
	} finally {
		router.current?.stop();
		await h.stop();
	}
}, 240_000);
