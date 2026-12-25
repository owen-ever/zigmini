import { expect, test } from "bun:test";
import { readdirSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { OmoClient, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";
import { bridgeLiveness, GenerationRouter } from "../../src/omo/generations.ts";
import { writeRegistry, type SlotRecord } from "../../src/runtime/slots.ts";
import { leaveUnclassified } from "../fixtures/parked-session.ts";
import { freePort, startHarness, within } from "./harness.ts";

// Bug 151: after a zero-downtime handoff the new engine host reopens a parked session with no connection, so the
// session binding is created without the gateway's "question" capability. A question asked there was degraded into an
// English select plus a required "Anything else? (optional)" input. Two real bridge+engine generations on the fake
// model: the reopened session and a freshly opened one must each ask one structured `question` request.

const parked = (e: OmoEvent) => e.type === "session_parked" || (e.type === "session_closed" && e.reason === "handoff_parked");
type UiRequest = OmoEvent & { readonly method?: string; readonly title?: string };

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

function slot(slot: "a", state: SlotRecord["state"], port: number): SlotRecord {
	return { slot, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
}

test("a session the new engine host reopened without a connection asks one structured question, like a fresh session", async () => {
	const h = await startHarness();
	const router: { current: GenerationRouter | null } = { current: null };
	let failed: unknown = null;
	const events: OmoEvent[] = [];
	try {
		const slotsFile = join(h.home, "run", "runtime-slots.json");
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", Number(new URL(h.url).port))] });

		const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];
		const waitFor = (label: string, pred: (e: OmoEvent) => boolean, from = 0) => {
			const hit = events.slice(from).find(pred);
			if (hit) return Promise.resolve(hit);
			return within(new Promise<OmoEvent>((resolve) => waiters.push({ pred, resolve })), label, 60_000);
		};
		const connect = async (url: string) => {
			const ready = Promise.withResolvers<void>();
			const r = new GenerationRouter([{ slot: "a", url }], "a", {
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
			router.current?.stop();
			router.current = r;
			r.start();
			await within(ready.promise, "router ready", 60_000);
			// The bridge holds dialog frames until the requester resumes its transport, as the gateway's recovery does.
			await r.command("zgw_transport_resume", {});
			return r;
		};
		const open = (r: GenerationRouter, path: string) => r.command<{ sessionId: string; attached?: boolean }>("open_session", {
			sessionPath: join(h.sessionDir, path), cwd: h.workDir, kind: "interactive", retain_on_disconnect: true, auto_title: false, permissionPreset: "full-access",
			context: { zgw_role: "main", zgw_conv: "main" },
		});
		const ask = async (r: GenerationRouter, sessionId: string, tag: string) => {
			const from = events.length;
			const first = waitFor(`${tag} ui request`, (e) => e.type === "extension_ui_request" && e.sessionId === sessionId &&
				((e as UiRequest).method === "question" || (e as UiRequest).method === "select"), from) as Promise<UiRequest>;
			await r.command("prompt", { sessionId, message: `ZGW_TEST_INBOX_QUESTION ${tag}` });
			const request = await first;
			const idle = waitFor(`${tag} idle`, (e) => e.type === "agent_idle" && e.sessionId === sessionId, from);
			await r.command("abort", { sessionId });
			await idle;
			return { request, all: events.slice(from).filter((e) => e.type === "extension_ui_request" && e.sessionId === sessionId) as UiRequest[] };
		};

		const first = await connect(h.url);
		const main = await open(first, "main.jsonl");
		const mainIdle = waitFor("main idle", (e) => e.type === "agent_idle" && e.sessionId === main.sessionId);
		await first.command("prompt", { sessionId: main.sessionId, message: "hello" });
		await mainIdle;

		const mainParked = waitFor("main parked", (e) => parked(e) && e.sessionId === main.sessionId);
		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained engine exit", 90_000);
		const response = await fetch(new URL("/internal/generation", h.url.replace(/^ws/, "http")), {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "drain" }),
		});
		expect(response.status).toBe(200);
		await mainParked;
		await exited;
		leaveUnclassified(join(h.sessionDir, "main.jsonl"));

		// The next engine host on the same socket reopens the parked session by itself, with no connection.
		const nextPort = freePort();
		writeRegistry(slotsFile, { schema: 1, slots: [slot("a", "active", nextPort)] });
		const next = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "a", ZGW_OMO_PORT: String(nextPort) }, "bridge-a-next");
		await parkedRecordsCleared(dirname(h.home));

		const second = await connect(next.url);
		const fresh = await open(second, "fresh.jsonl");
		expect((await ask(second, fresh.sessionId, "fresh")).request.method).toBe("question");

		const reopened = await open(second, "main.jsonl");
		// The host had reopened it already: this open joined that session. Its handle is not the old host's (bug 704).
		expect(reopened.attached).toBe(true);
		expect(reopened.sessionId).not.toBe(main.sessionId);
		const asked = await ask(second, reopened.sessionId, "reopened");
		expect(asked.request.method).toBe("question");
		expect(asked.all.some((e) => e.title === "Anything else? (optional)")).toBe(false);
	} catch (error) {
		failed = error;
		console.log(`REOPENED_QUESTION_EVENTS ${JSON.stringify(events.filter((e) => !String(e.type).startsWith("message_")).map((e) => [e.type, e.sessionId, (e as UiRequest).method]).slice(-40))}\n${h.processLog().slice(-5000)}`);
		throw error;
	} finally {
		router.current?.stop();
		await h.stop().catch((error) => { if (failed === null) throw error; });
	}
}, 240_000);
