import { deepStrictEqual, ok, strictEqual, throws, rejects } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as GenerationsModule from "../../src/runtime/generations.ts";
import type * as RouterModule from "../../src/omo/generations.ts";
import type * as SlotsModule from "../../src/runtime/slots.ts";
import type { OmoClientHandlers, OmoEvent, OmoStatus } from "../../src/omo/client.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 77 guard tests: slot registry, generation snapshots and the gateway's generation router. They take the
// modules as parameters so the mutation run (test/mutation/runtime-generations.test.ts) can run them on mutated copies.

export interface Modules { readonly slots: typeof SlotsModule; readonly snapshots: typeof GenerationsModule; readonly router: typeof RouterModule }

const record = (slot: "a" | "b", state: "starting" | "active" | "draining", port = slot === "a" ? 18990 : 18991) =>
	({ slot, state, port, version: "0.8.0", snapshot: null, engine: null, since: "2026-10-18T00:00:00.000Z" });

function tempDir(): string {
	return mkdtempSync(join(tmpdir(), "zgw-gen-guard-"));
}

/** Lets resolved promises and their continuations run; no wall-clock wait. */
async function flush(): Promise<void> {
	for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
}

type Listed = { sessionId: string; sessionPath: string };

class FakeClient {
	currentStatus: OmoStatus = "disconnected";
	protocolInfo: unknown;
	readonly commands: [string, Record<string, unknown>][] = [];
	readonly sent: Record<string, unknown>[] = [];
	sessions: Listed[] = [];
	resumed = 0;
	stopped = false;
	/** Bug 118: each open_session takes the next refusal first; `always` refuses every open. */
	openErrors: Error[] = [];
	always: Error | null = null;
	/** Bug 714: the next open_session answers without a session id. */
	noId = false;
	private next = 1;
	/** Bug 704: an engine from revision 24 on puts its host's own name into its ids. */
	ids = "rpc-";
	constructor(readonly slot: string, private readonly handlers: OmoClientHandlers) {
		this.protocolInfo = { slot };
	}
	command<T>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		this.commands.push([type, params]);
		if (type === "list_sessions") return Promise.resolve({ sessions: [...this.sessions] } as T);
		if (type === "open_session") {
			const refusal = this.always ?? this.openErrors.shift();
			if (refusal) return Promise.reject(refusal);
			if (this.noId) { this.noId = false; return Promise.resolve({ note: "no id" } as T); }
			// Bug 714: numbered as each engine host numbers its own sessions, so two generations report the same ids.
			const sessionId = `${this.ids}${this.next++}`;
			this.sessions.push({ sessionId, sessionPath: String(params.sessionPath) });
			return Promise.resolve({ sessionId } as T);
		}
		return Promise.resolve({ slot: this.slot } as T);
	}
	send(record: Record<string, unknown>): void {
		this.sent.push(record);
	}
	resumeUi(): Promise<unknown> {
		this.resumed++;
		return Promise.resolve();
	}
	start(): void {}
	stop(): void {
		this.stopped = true;
	}
	status(status: OmoStatus): void {
		this.currentStatus = status;
		this.handlers.onStatus(status);
	}
	event(event: OmoEvent): void {
		this.handlers.onEvent(event);
	}
}

function harness(router: typeof RouterModule, slots: readonly ("a" | "b")[], active: "a" | "b", liveness: RouterModule.SlotLiveness | (() => Promise<RouterModule.SlotLiveness>) = "running") {
	const clients = new Map<string, FakeClient>();
	const statuses: OmoStatus[] = [];
	const events: OmoEvent[] = [];
	const released: string[] = [];
	const logs: string[] = [];
	const ready = Promise.withResolvers<void>();
	// Bug 118: open retries wait on this fake clock, never on wall-clock time.
	const clock = { now: 0, waits: [] as number[] };
	let onWait: (() => void) | undefined;
	let releaseWait: (() => void) | undefined;
	let heldWait: Promise<void> | undefined;
	const r = new router.GenerationRouter(slots.map((slot) => ({ slot, url: `ws://127.0.0.1:${slot === "a" ? 18990 : 18991}` })), active, {
		connect: (endpoint, handlers) => {
			const client = new FakeClient(endpoint.slot, handlers);
			clients.set(endpoint.slot, client);
			return client;
		},
		liveness: () => typeof liveness === "function" ? liveness() : Promise.resolve(liveness),
		log: (line) => logs.push(line),
		now: () => clock.now,
		wait: (ms) => {
			// A retry loop that never reaches its limit (a mutant) must end the guard instead of spinning forever.
			if (clock.waits.length >= 40) return Promise.reject(new Error("open retry did not stop"));
			clock.waits.push(ms);
			clock.now += ms;
			if (heldWait) {
				onWait?.();
				const wait = heldWait;
				heldWait = undefined;
				return wait;
			}
			return Promise.resolve();
		},
	}, {
		onEvent: (event) => events.push(event),
		onStatus: (status) => { statuses.push(status); if (status === "ready") ready.resolve(); },
		onReleased: (slot) => released.push(slot),
	});
	return { r, a: () => clients.get("a")!, b: () => clients.get("b")!, statuses, events, released, logs, clock, ready: ready.promise,
		holdNextWait: () => {
			const waiting = new Promise<void>((resolve) => {
				onWait = () => { onWait = undefined; resolve(); };
			});
			heldWait = new Promise<void>((resolve) => { releaseWait = resolve; });
			return { started: waiting, release: () => releaseWait?.() };
		},
	};
}

/** The refusal OMO sends while another host (an older generation) still holds the session file. */
function pathInUse(errorData?: unknown): Error {
	return Object.assign(new Error("open_session: session_path_in_use"), { command: "open_session", code: "session_path_in_use", errorData });
}

/** Bug 134: OMO's refusal while a live host outside its daemon family (an older generation) holds the session. */
function held(): Error {
	return Object.assign(new Error("open_session: session_held"), { command: "open_session", code: "session_held", errorData: { holders: [{ pid: 4242 }] } });
}

/** Engine 5.1.188 (senpi #8975): the host already has a session open with this file's session id. */
function idInUse(): Error {
	return Object.assign(new Error("open_session: session_id_in_use"), { command: "open_session", code: "session_id_in_use" });
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "engine-5188-session-id-in-use-fails-at-once-and-says-why-on-either-generation", run: async ({ router }) => {
		for (const active of ["a", "b"] as const) {
			const h = harness(router, ["a", "b"], active);
			const refusal = idInUse();
			const gen = active === "a" ? h.a() : h.b();
			gen.openErrors = [refusal];
			await rejects(h.r.command("open_session", { sessionPath: "/s/work.jsonl" }), (thrown: unknown) => {
				ok(thrown instanceof router.SessionIdInUseError, String(thrown));
				const error = thrown as InstanceType<typeof router.SessionIdInUseError>;
				strictEqual(error.code, "session_id_in_use");
				strictEqual(error.command, "open_session");
				strictEqual(error.refusal, refusal);
				ok(error.message.startsWith("open_session: session_id_in_use: ") && error.message.length > refusal.message.length, error.message);
				return true;
			});
			deepStrictEqual(h.clock.waits, []);
			strictEqual(gen.commands.filter(([type]) => type === "open_session").length, 1);
			strictEqual(h.logs.filter((line) => line.includes(`slot ${active} refused the open with session_id_in_use`)).length, 1);
			strictEqual(h.r.ownerOf("rpc-1"), undefined);
		}
		strictEqual(router.sessionPathRetryMs(idInUse()), null);
		const other = Object.assign(new Error("open_session: session_closing"), { code: "session_closing" });
		const h = harness(router, ["a"], "a");
		h.a().openErrors = [other];
		await rejects(h.r.command("open_session", { sessionPath: "/s/work.jsonl" }), (error) => error === other);
		deepStrictEqual(h.logs, []);
	} },
	{ name: "registry-accepts-one-active-and-distinct-slots-only", run: ({ slots }) => {
		ok(slots.parseRegistry({ schema: 1, slots: [record("a", "active")] }));
		ok(slots.parseRegistry({ schema: 1, slots: [record("a", "draining"), record("b", "active")] }));
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), record("b", "active")] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "draining")] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), record("a", "starting")] }), null);
		strictEqual(slots.parseRegistry({ schema: 2, slots: [record("a", "active")] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), port: 0 }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), state: "gone" }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), slot: "c" }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), engine: 3 }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), snapshot: 3 }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), since: null }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), version: 8 }] }), null);
		strictEqual(slots.parseRegistry(null), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [null] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), 5] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [{ ...record("a", "active"), port: 1 }] })?.slots[0]?.port, 1);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), { ...record("b", "draining"), slot: "c" }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), { ...record("b", "draining"), state: "gone" }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), { ...record("b", "draining"), port: 1.5 }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), { ...record("b", "draining"), engine: 1 }] }), null);
		strictEqual(slots.parseRegistry({ schema: 1, slots: [record("a", "active"), { ...record("b", "draining"), since: 1 }] }), null);
	} },
	{ name: "registry-file-is-null-when-missing-an-error-when-broken-and-round-trips", run: ({ slots }) => {
		const dir = tempDir();
		try {
			const file = join(dir, "run", "runtime-slots.json");
			strictEqual(slots.readRegistry(file), null);
			const registry = { schema: 1 as const, slots: [record("a", "draining"), { ...record("b", "active"), snapshot: "/g/x", engine: "5.1.30-zgw" }] };
			slots.writeRegistry(file, registry);
			deepStrictEqual(slots.readRegistry(file), registry);
			strictEqual(slots.activeRecord(registry).slot, "b");
			throws(() => slots.writeRegistry(file, { schema: 1, slots: [record("a", "draining")] }));
			deepStrictEqual(slots.readRegistry(file), registry);
			writeFileSync(file, "{");
			throws(() => slots.readRegistry(file), slots.SlotRegistryError);
			writeFileSync(file, JSON.stringify({ schema: 1, slots: [] }));
			throws(() => slots.readRegistry(file), slots.SlotRegistryError);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "a-slot-bridge-runs-only-when-starting-or-active", run: ({ slots }) => {
		strictEqual(slots.bridgeMayRun(null, "a"), true);
		strictEqual(slots.bridgeMayRun(null, "b"), false);
		const registry = { schema: 1 as const, slots: [record("a", "draining"), record("b", "active")] };
		strictEqual(slots.bridgeMayRun(registry, "a"), false);
		strictEqual(slots.bridgeMayRun(registry, "b"), true);
		strictEqual(slots.bridgeMayRun({ schema: 1, slots: [record("a", "active"), record("b", "starting")] }, "b"), true);
		strictEqual(slots.bridgeMayRun({ schema: 1, slots: [record("a", "active")] }, "b"), false);
		deepStrictEqual([slots.otherSlot("a"), slots.otherSlot("b")], ["b", "a"]);
		strictEqual(slots.slotUrl({ port: 18991 }), "ws://127.0.0.1:18991");
		strictEqual(slots.slotRecord(registry, "a")?.state, "draining");
	} },
	{ name: "a-snapshot-copies-the-runtime-entries-once-per-content-and-prunes-the-rest", run: ({ snapshots }) => {
		const dir = tempDir();
		try {
			const pkg = join(dir, "pkg");
			for (const sub of ["bin", "src/x", "host/node_modules/dep", "web", "assets"]) mkdirSync(join(pkg, sub), { recursive: true });
			writeFileSync(join(pkg, "assets/permission-notice.json"), "{}");
			writeFileSync(join(pkg, "package.json"), "{\"version\":\"0.8.0\"}");
			writeFileSync(join(pkg, "src/x/a.ts"), "one");
			writeFileSync(join(pkg, "host/node_modules/dep/i.js"), "dep");
			writeFileSync(join(pkg, "web/app.js"), "web");
			const gens = join(dir, "generations");
			const first = snapshots.createSnapshot(pkg, gens, "0.8.0");
			ok(first.name.startsWith("0.8.0-"));
			strictEqual(first.name.length, "0.8.0-".length + 12);
			strictEqual(readFileSync(join(first.dir, "src/x/a.ts"), "utf8"), "one");
			strictEqual(existsSync(join(first.dir, "host/node_modules")), false);
			strictEqual(existsSync(join(first.dir, "web")), false);
			strictEqual(readFileSync(join(first.dir, "assets/permission-notice.json"), "utf8"), "{}");
			ok(snapshots.isComplete(first.dir));
			writeFileSync(join(first.dir, "kept"), "reused");
			deepStrictEqual(snapshots.createSnapshot(pkg, gens, "0.8.0"), first);
			strictEqual(readFileSync(join(first.dir, "kept"), "utf8"), "reused");
			writeFileSync(join(pkg, "host/node_modules/dep/i.js"), "dep2");
			strictEqual(snapshots.createSnapshot(pkg, gens, "0.8.0").name, first.name);
			writeFileSync(join(pkg, "src/x/a.ts"), "two");
			const second = snapshots.createSnapshot(pkg, gens, "0.8.0");
			ok(second.name !== first.name);
			strictEqual(readFileSync(join(second.dir, "src/x/a.ts"), "utf8"), "two");
			strictEqual(readFileSync(join(first.dir, "src/x/a.ts"), "utf8"), "one");
			mkdirSync(join(gens, ".partial-left"));
			deepStrictEqual(snapshots.pruneSnapshots(gens, new Set([second.name])).sort(), [".partial-left", first.name].sort());
			ok(existsSync(second.dir));
			strictEqual(existsSync(first.dir), false);
			deepStrictEqual(snapshots.pruneSnapshots(join(dir, "none"), new Set()), []);
			const locked = join(pkg, "src/x/locked.ts");
			writeFileSync(locked, "secret");
			chmodSync(locked, 0o000);
			try {
				throws(() => snapshots.createSnapshot(pkg, gens, "0.8.0"));
			} finally {
				chmodSync(locked, 0o600);
			}
			deepStrictEqual(readdirSync(gens).filter((name) => name.startsWith(".")), []);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "one-generation-forwards-ready-at-once-and-sends-everything-to-it", run: async ({ router }) => {
		const h = harness(router, ["a"], "a");
		h.a().status("connecting");
		h.a().status("ready");
		deepStrictEqual(h.statuses, ["connecting", "ready"]);
		strictEqual(h.r.currentStatus, "ready");
		await h.r.command("prompt", { sessionId: "x" });
		await h.r.command("get_protocol_info");
		deepStrictEqual(h.a().commands.map(([type]) => type), ["prompt", "get_protocol_info"]);
		deepStrictEqual(h.r.protocolInfo, { slot: "a" });
		h.a().status("disconnected");
		deepStrictEqual(h.statuses, ["connecting", "ready", "disconnected"]);
		strictEqual(h.r.currentStatus, "disconnected");
	} },
	{ name: "ready-waits-until-the-other-generation-listed-its-sessions-or-failed-to-connect", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "b");
		h.b().status("ready");
		deepStrictEqual(h.statuses, []);
		strictEqual(h.r.currentStatus, "disconnected");
		h.a().sessions = [{ sessionId: "rpc-1", sessionPath: "/s/main.jsonl" }];
		h.a().status("ready");
		await flush();
		deepStrictEqual(h.statuses, ["ready"]);
		strictEqual(h.r.ownerOf("rpc-1"), "a");
		strictEqual(h.a().resumed, 1);
		const down = harness(router, ["a", "b"], "a");
		down.a().status("ready");
		deepStrictEqual(down.statuses, []);
		down.b().status("connecting");
		deepStrictEqual(down.statuses, []);
		down.b().status("disconnected");
		await flush();
		deepStrictEqual(down.statuses, ["ready"]);
	} },
	{ name: "promote-needs-a-connected-generation-and-moves-only-new-sessions", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		const opened = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" });
		strictEqual(opened.sessionId, "rpc-1");
		h.b().status("disconnected");
		await rejects(h.r.promote("b"));
		strictEqual(h.r.activeSlot, "a");
		h.b().status("ready");
		await flush();
		await h.r.promote("b");
		strictEqual(h.r.activeSlot, "b");
		deepStrictEqual(h.logs, ["runtime: active generation is now slot b"]);
		strictEqual((await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/work.jsonl" })).sessionId, "rpc-1@b");
		strictEqual((await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" })).sessionId, "rpc-2");
		await h.r.command("prompt", { sessionId: "rpc-1" });
		h.r.send({ type: "extension_ui_response", sessionId: "rpc-1", id: "q" });
		h.r.send({ type: "extension_ui_response", sessionId: "rpc-1@b", id: "q" });
		deepStrictEqual(h.a().commands.at(-1), ["prompt", { sessionId: "rpc-1" }]);
		deepStrictEqual([h.a().sent.length, h.b().sent.length], [1, 1]);
		deepStrictEqual(h.r.protocolInfo, { slot: "b" });
		const listed = await h.r.command<{ sessions: Listed[] }>("list_sessions", { include_workers: true });
		deepStrictEqual(listed.sessions.map((session) => session.sessionId).sort(), ["rpc-1", "rpc-1@b", "rpc-2"]);
		deepStrictEqual(h.statuses, ["ready"]);
	} },
	{ name: "an-old-generation-that-ends-while-it-lists-its-sessions-is-left-out", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "b");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
		const list = () => h.r.command<{ sessions: Listed[] }>("list_sessions", { include_workers: true }).then(({ sessions }) => sessions.map(({ sessionPath }) => sessionPath));
		const fail = (client: FakeClient, message: string) => { client.command = () => Promise.reject(new Error(message)); };
		for (const message of ["omo_disconnected", "omo_not_connected"]) {
			fail(h.a(), message);
			deepStrictEqual(await list(), ["/s/main.jsonl"]);
		}
		fail(h.a(), "broken");
		await rejects(list(), /broken/);
		fail(h.b(), "omo_disconnected");
		fail(h.a(), "omo_disconnected");
		await rejects(list(), /omo_disconnected/);
	} },
	{ name: "a-park-on-the-old-generation-releases-the-file-to-the-active-one", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
		h.b().status("ready");
		await h.r.promote("b");
		h.a().event({ type: "session_parked", sessionId: "rpc-1", reason: "handoff_parked" });
		deepStrictEqual(h.events.map((event) => event.type), ["session_parked"]);
		deepStrictEqual(h.released, ["a"]);
		strictEqual(h.r.ownerOf("rpc-1"), undefined);
		strictEqual((await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" })).sessionId, "rpc-1@b");
		h.b().event({ type: "session_parked", sessionId: "rpc-1" });
		deepStrictEqual(h.released, ["a"]);
		h.a().event({ type: "agent_start", sessionId: "rpc-9" });
		strictEqual(h.r.ownerOf("rpc-9"), "a");
		deepStrictEqual(h.released, ["a"]);
		await h.r.command("get_state", { sessionId: "rpc-9" });
		deepStrictEqual(h.a().commands.at(-1), ["get_state", { sessionId: "rpc-9" }]);
	} },
	{ name: "bug345-a-generation-that-refused-a-command-is-reported-released-once-also-when-it-is-removed-later", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a", "exited");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
		await h.r.promote("b");
		h.a().status("disconnected");
		await h.r.command("get_state", { sessionId: "rpc-1" }).then(() => { throw new Error("not refused"); }, (error) => ok(error instanceof router.GenerationUnavailableError, String(error)));
		await flush();
		deepStrictEqual(h.released, ["a"]);
		h.r.removeSlot("a");
		deepStrictEqual(h.released, ["a"]);
	} },
	{ name: "an-ended-generation-reports-its-remaining-sessions-closed-and-the-active-one-cannot-be-removed", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
		await h.r.promote("b");
		throws(() => h.r.removeSlot("b"));
		h.r.removeSlot("a");
		ok(h.a().stopped);
		deepStrictEqual(h.events, [{ type: "session_closed", sessionId: "rpc-1", reason: "generation_ended", synthetic: true, cutByUpdate: true }]);
		deepStrictEqual(h.released, ["a"]);
		deepStrictEqual(h.r.slots().map((view) => view.slot), ["b"]);
		h.r.removeSlot("a");
		deepStrictEqual(h.events.length, 1);
	} },
	{ name: "bug704-only-a-draining-generation-that-shuts-down-marks-its-sessions-as-cut-by-the-update", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/active.jsonl" });
		h.a().event({ type: "session_closed", sessionId: "rpc-1", reason: "host_shutdown" });
		await h.r.command("open_session", { sessionPath: "/s/parked.jsonl" });
		await h.r.command("open_session", { sessionPath: "/s/cut.jsonl" });
		await h.r.promote("b");
		h.a().event({ type: "session_closed", sessionId: "rpc-2", reason: "handoff_parked" });
		h.a().event({ type: "session_parked", sessionId: "rpc-3", reason: "host_shutdown" });
		deepStrictEqual(h.events, [
			{ type: "session_closed", sessionId: "rpc-1", reason: "host_shutdown" },
			{ type: "session_closed", sessionId: "rpc-2", reason: "handoff_parked" },
			{ type: "session_parked", sessionId: "rpc-3", reason: "host_shutdown", cutByUpdate: true },
		]);
	} },
	{ name: "bug704-a-session-is-handed-off-by-the-generation-that-holds-it-and-only-the-old-engines-must-support-it", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
		await h.r.promote("b");
		h.b().protocolInfo = { capabilities: ["zgw_handoff_session"] };
		strictEqual(h.r.stepHandoff, false, "the new engine's support does not count");
		for (const protocol of [{}, { capabilities: ["other"] }, { capabilities: "zgw_handoff_session" }]) {
			h.a().protocolInfo = protocol;
			strictEqual(h.r.stepHandoff, false);
		}
		h.a().protocolInfo = { capabilities: ["other", "zgw_handoff_session"] };
		h.b().protocolInfo = null;
		strictEqual(h.r.stepHandoff, true);
		await h.r.handOff("rpc-1");
		deepStrictEqual(h.a().commands.at(-1), ["zgw_handoff_session", { sessionId: "rpc-1" }]);
		strictEqual(h.b().commands.some(([type]) => type === "zgw_handoff_session"), false);
	} },
	{ name: "bug1017-a-gateway-that-just-started-does-not-know-what-the-old-engine-can-do-until-both-links-are-up", run: async ({ router }) => {
		const can = { capabilities: ["zgw_handoff_session"] };
		for (const [protocol, known] of [[can, true], [{ capabilities: [] }, false]] as const) {
			const h = harness(router, ["a", "b"], "b");
			h.a().protocolInfo = h.b().protocolInfo = null;
			strictEqual(h.r.stepHandoff, null, "no link yet");
			h.a().protocolInfo = protocol;
			h.a().status("ready");
			await flush();
			strictEqual(h.r.stepHandoff, null, "the new engine is not there yet, so main cannot be opened");
			h.b().status("ready");
			await flush();
			strictEqual(h.r.stepHandoff, known);
			h.b().status("disconnected");
			strictEqual(h.r.stepHandoff, null, "the link to the new engine dropped");
		}
	} },
	{ name: "bug1017-an-old-engine-that-was-never-reached-stays-unknown-unless-its-bridge-says-that-it-ended", run: async ({ router }) => {
		for (const [liveness, known] of [["running", null], ["unreachable", null], ["exited", true]] as const) {
			const h = harness(router, ["a", "b"], "b", liveness);
			h.a().protocolInfo = null;
			h.a().status("disconnected");
			h.b().status("ready");
			await flush();
			deepStrictEqual([h.r.currentStatus, h.r.stepHandoff], ["ready", known], liveness);
			h.a().protocolInfo = { capabilities: [] };
			h.a().status("ready");
			await flush();
			strictEqual(h.r.stepHandoff, false, "it is there after all, and its own answer counts");
		}
	} },
	{ name: "a-relisted-old-generation-parks-only-the-sessions-it-no-longer-has", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/1.jsonl" });
		await h.r.command("open_session", { sessionPath: "/s/2.jsonl" });
		strictEqual(h.r.ownerOf("rpc-1"), "a");
		await h.r.promote("b");
		strictEqual(h.r.slots().find((view) => view.slot === "a")?.seeded, true);
		h.a().status("disconnected");
		await flush();
		strictEqual(h.r.slots().find((view) => view.slot === "a")?.seeded, false);
		deepStrictEqual(h.events, []);
		strictEqual(h.r.ownerOf("rpc-1"), "a");
		h.a().sessions = h.a().sessions.filter((session) => session.sessionId === "rpc-2");
		h.a().status("ready");
		await flush();
		deepStrictEqual(h.events, [{ type: "session_parked", sessionId: "rpc-1", reason: "handoff_parked", synthetic: true }]);
		strictEqual(h.r.ownerOf("rpc-1"), undefined);
		strictEqual(h.r.ownerOf("rpc-2"), "a");
		deepStrictEqual(h.released, ["a"]);
		strictEqual(h.a().resumed, 1);
		deepStrictEqual(h.statuses, ["ready"]);
		ok(h.a().commands.filter(([type]) => type === "list_sessions").every(([, params]) => params.include_workers === true));
	} },
	{ name: "a-down-active-generation-never-reports-ready-and-another-generation-cannot-take-a-session", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.a().status("ready");
		h.a().status("disconnected");
		h.r.removeSlot("b");
		deepStrictEqual(h.statuses, ["disconnected"]);
		const o = harness(router, ["a", "b"], "a");
		o.b().status("ready");
		o.a().status("ready");
		await flush();
		await o.r.command("open_session", { sessionPath: "/s/1.jsonl" });
		o.b().event({ type: "agent_start", sessionId: "rpc-1" });
		o.b().event({ type: "agent_start" });
		strictEqual(o.r.ownerOf("rpc-1"), "a");
		deepStrictEqual(o.r.slots().map((view) => view.sessions), [1, 1]);
		// Bug 714: the same id from another generation is that generation's own session, known by an alias.
		strictEqual(o.r.ownerOf("rpc-1@b"), "b");
	} },
	{ name: "removing-an-unsettled-generation-releases-the-held-ready-and-promote-reports-ready-when-the-old-active-is-down", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.a().status("ready");
		deepStrictEqual(h.statuses, []);
		h.r.removeSlot("b");
		deepStrictEqual(h.statuses, ["ready"]);
		const p = harness(router, ["a", "b"], "a");
		p.b().status("ready");
		await flush();
		p.a().status("disconnected");
		deepStrictEqual(p.statuses, ["disconnected"]);
		await p.r.promote("b");
		strictEqual(p.a().commands.some(([type]) => type === "list_sessions"), false);
		deepStrictEqual(p.statuses, ["disconnected", "ready"]);
		strictEqual(p.r.currentStatus, "ready");
	} },
	{ name: "an-old-generation-whose-omo-exited-releases-its-sessions-but-a-running-one-keeps-them", run: async ({ router }) => {
		for (const [liveness, expected] of [["exited", ["session_closed"]], ["running", []], ["unreachable", []]] as const) {
			const h = harness(router, ["a", "b"], "a", liveness);
			h.b().status("ready");
			h.a().status("ready");
			await flush();
			await h.r.command("open_session", { sessionPath: "/s/1.jsonl" });
			await h.r.promote("b");
			h.a().status("disconnected");
			await flush();
			deepStrictEqual(h.events.map((event) => event.type), expected);
			strictEqual(h.r.ownerOf("rpc-1"), liveness === "exited" ? undefined : "a");
			strictEqual(h.logs.some((line) => line.includes("slot a OMO has exited")), liveness === "exited");
		}
	} },
	{ name: "bug345-an-exited-generation-that-refused-a-command-reports-released-after-its-sessions-ended", run: async ({ router }) => {
		const answer = Promise.withResolvers<RouterModule.SlotLiveness>();
		const h = harness(router, ["a", "b"], "a", () => answer.promise);
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/1.jsonl" });
		await h.r.promote("b");
		h.a().status("disconnected");
		await rejects(h.r.command("get_state", { sessionId: "rpc-1" }), (error) => error instanceof router.GenerationUnavailableError);
		h.a().event({ type: "session_closed", sessionId: "rpc-1", reason: "handoff_parked" });
		deepStrictEqual(h.released, ["a"]);
		answer.resolve("exited");
		await flush();
		deepStrictEqual(h.released, ["a", "a"], "the refused caller gets its retry signal");
		strictEqual(h.logs.filter((line) => line.includes("slot a OMO has exited")).length, 1);
	} },
	{ name: "a-stale-liveness-reply-cannot-release-a-replacement-generation", run: async ({ router }) => {
		const reply = Promise.withResolvers<RouterModule.SlotLiveness>();
		const queried = Promise.withResolvers<void>();
		const h = harness(router, ["a", "b"], "a", () => { queried.resolve(); return reply.promise; });
		h.b().status("ready");
		h.a().status("ready");
		await h.ready;
		await h.r.command("open_session", { sessionPath: "/s/old.jsonl" });
		await h.r.promote("b");
		h.a().status("disconnected");
		await queried.promise;
		h.r.removeSlot("a");
		h.r.addSlot({ slot: "a", url: "ws://127.0.0.1:18990" });
		h.a().status("ready");
		await h.r.promote("a");
		const fresh = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/new.jsonl" });
		const before = [...h.events];
		reply.resolve("exited");
		// The router subscribed before this await; its synchronous release decision runs first.
		await reply.promise;
		deepStrictEqual(h.events, before, "a late reply belongs only to the removed generation");
		strictEqual(h.r.ownerOf(fresh.sessionId), "a");
	} },
	{ name: "the-active-generation-dropping-is-reported-at-once-and-its-return-waits-for-the-gate", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "b");
		h.a().status("ready");
		h.b().status("ready");
		await flush();
		deepStrictEqual(h.statuses, ["ready"]);
		h.b().status("disconnected");
		deepStrictEqual(h.statuses, ["ready", "disconnected"]);
		h.a().status("disconnected");
		h.b().status("ready");
		await flush();
		deepStrictEqual(h.statuses, ["ready", "disconnected", "ready"]);
		const views = h.r.slots();
		deepStrictEqual(views.map((view) => [view.slot, view.active, view.status]), [["a", false, "disconnected"], ["b", true, "ready"]]);
		throws(() => new router.GenerationRouter([{ slot: "a", url: "ws://x" }], "b", { connect: () => h.a(), liveness: () => Promise.resolve("running"), log: () => {} }, { onEvent: () => {}, onStatus: () => {} }));
	} },
	{ name: "bridge-liveness-reads-the-generation-status-and-treats-failures-as-unreachable", run: async ({ router }) => {
		const seen: string[] = [];
		const answer = (body: unknown, status = 200) => ((url: string | URL | Request, init?: RequestInit) => {
			seen.push(`${String(url)} ${init?.method} ${(init?.headers as Record<string, string>).authorization}`);
			return Promise.resolve(new Response(JSON.stringify(body), { status }));
		}) as typeof fetch;
		strictEqual(await router.bridgeLiveness("ws://127.0.0.1:18991", "t", answer({ omo: "exited" })), "exited");
		strictEqual(seen[0], "http://127.0.0.1:18991/internal/generation POST Bearer t");
		strictEqual(await router.bridgeLiveness("ws://127.0.0.1:18991", "t", answer({ omo: "running" })), "running");
		strictEqual(await router.bridgeLiveness("ws://127.0.0.1:18991", "t", answer({ omo: "exited" }, 426)), "unreachable");
		strictEqual(await router.bridgeLiveness("ws://127.0.0.1:18991", "t", answer({})), "unreachable");
		const down = (() => Promise.reject(new Error("down"))) as unknown as typeof fetch;
		strictEqual(await router.bridgeLiveness("ws://127.0.0.1:18991", "t", down), "unreachable");
		const status = { omo: "running", omoPid: 7, omoStartedAt: 5 };
		deepStrictEqual(await router.bridgeStatus("ws://127.0.0.1:18991", "t", answer(status)), status);
		deepStrictEqual([await router.bridgeStatus("ws://127.0.0.1:18991", "t", answer(status, 426)), await router.bridgeStatus("ws://127.0.0.1:18991", "t", down)], [null, null]);
	} },
	{ name: "bug949-each-engine-is-asked-itself-and-only-a-connected-one-says-what-it-is", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		await flush();
		const engines = h.r.engines();
		deepStrictEqual(engines.map(({ url, info }) => [url, info]), [["ws://127.0.0.1:18990", null], ["ws://127.0.0.1:18991", { slot: "b" }]]);
		const sessions = h.b().sessions = [{ sessionId: "rpc-1", sessionPath: "/s/work.jsonl" }];
		deepStrictEqual(await engines[1]!.ask("list_sessions", { include_workers: true }), { sessions });
		deepStrictEqual([h.b().commands.at(-1), h.a().commands], [["list_sessions", { include_workers: true }], []]);
		strictEqual(h.r.ownerOf("rpc-1"), undefined);
	} },
	{ name: "bug118-open-retries-while-another-host-holds-the-path-then-opens", run: async ({ router }) => {
		const h = harness(router, ["a"], "a");
		h.a().openErrors = [pathInUse({ retry_after_ms: 2000 }), pathInUse({ retry_after_ms: 1500 })];
		const opened = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" });
		strictEqual(opened.sessionId, "rpc-1");
		deepStrictEqual(h.clock.waits, [2000, 1500]);
		strictEqual(h.a().commands.filter(([type]) => type === "open_session").length, 3);
		strictEqual(h.r.ownerOf("rpc-1"), "a");
		strictEqual(h.logs.length, 2);
	} },
	{ name: "bug118-open-gives-up-at-the-wait-limit-with-the-refusal", run: async ({ router }) => {
		const h = harness(router, ["a"], "a");
		const refusal = pathInUse({ retry_after_ms: 25_000 });
		h.a().always = refusal;
		await rejects(h.r.command("open_session", { sessionPath: "/s/main.jsonl" }), (error) => error === refusal);
		deepStrictEqual(h.clock.waits, [25_000, 25_000, router.SESSION_PATH_WAIT_MS - 50_000]);
		strictEqual(h.clock.now, router.SESSION_PATH_WAIT_MS);
		strictEqual(h.a().commands.filter(([type]) => type === "open_session").length, 4);
	} },
	{ name: "bug118-open-waits-with-one-millisecond-left-and-accepts-the-retry", run: async ({ router }) => {
		const h = harness(router, ["a"], "a");
		const wait = h.holdNextWait();
		h.a().openErrors = [pathInUse({ retry_after_ms: 10 }), pathInUse({ retry_after_ms: 10 })];
		const opening = h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" });
		await wait.started;
		h.clock.now = router.SESSION_PATH_WAIT_MS - 1;
		wait.release();
		const opened = await opening;
		strictEqual(opened.sessionId, "rpc-1");
		deepStrictEqual(h.clock.waits, [10, 1]);
		strictEqual(h.clock.now, router.SESSION_PATH_WAIT_MS);
		strictEqual(h.a().commands.filter(([type]) => type === "open_session").length, 3);
	} },
	{ name: "bug118-other-open-failures-are-not-retried", run: async ({ router }) => {
		const h = harness(router, ["a"], "a");
		const other = Object.assign(new Error("open_session: host_memory_pressure"), { code: "host_memory_pressure", errorData: { retry_after_ms: 1000 } });
		h.a().openErrors = [other];
		await rejects(h.r.command("open_session", { sessionPath: "/s/main.jsonl" }), (error) => error === other);
		deepStrictEqual(h.clock.waits, []);
		strictEqual(router.sessionPathRetryMs(new Error("session_path_in_use")), null);
		strictEqual(router.sessionPathRetryMs(null), null);
	} },
	{ name: "bug118-a-refusal-without-a-usable-hint-waits-the-default", run: async ({ router }) => {
		strictEqual(router.sessionPathRetryMs(pathInUse()), router.SESSION_PATH_RETRY_MS);
		strictEqual(router.sessionPathRetryMs(pathInUse({ retry_after_ms: 0 })), router.SESSION_PATH_RETRY_MS);
		strictEqual(router.sessionPathRetryMs(pathInUse({ retry_after_ms: "2000" })), router.SESSION_PATH_RETRY_MS);
		strictEqual(router.sessionPathRetryMs(pathInUse({ retry_after_ms: 700 })), 700);
		strictEqual(router.sessionPathRetryMs(pathInUse({ retry_after_ms: 1 })), 1);
		const h = harness(router, ["a"], "a");
		h.a().openErrors = [pathInUse()];
		await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
		deepStrictEqual(h.clock.waits, [router.SESSION_PATH_RETRY_MS]);
	} },
	{ name: "bug134-startup-reads-the-registry-when-the-omo-url-is-the-local-bridge", run: ({ router }) => {
		const registry = { schema: 1 as const, slots: [record("b", "active"), record("a", "starting")] };
		const both = { endpoints: [{ slot: "b", url: "ws://127.0.0.1:18991" }, { slot: "a", url: "ws://127.0.0.1:18990" }], active: "b" };
		for (const url of [undefined, "", "ws://127.0.0.1:18990", "ws://localhost:18990/"]) {
			deepStrictEqual(router.startupGenerations(url, "ws://127.0.0.1:18990", () => registry), both, String(url));
		}
		deepStrictEqual(router.startupGenerations("ws://127.0.0.1:18990", "ws://127.0.0.1:18990", () => ({ schema: 1, slots: [record("a", "draining"), record("b", "active")] })).active, "b");
	} },
	{ name: "bug134-startup-keeps-one-generation-for-another-omo-url-or-without-a-registry", run: ({ router }) => {
		let reads = 0;
		const registry = () => { reads++; return { schema: 1 as const, slots: [record("b", "active")] }; };
		for (const url of ["ws://127.0.0.1:4000", "ws://10.0.0.2:18990", "wss://127.0.0.1:18990", "ws://127.0.0.1:18990/rpc", "not a url"]) {
			deepStrictEqual(router.startupGenerations(url, "ws://127.0.0.1:18990", registry), { endpoints: [{ slot: "a", url }], active: "a" }, url);
		}
		strictEqual(reads, 0);
		deepStrictEqual(router.startupGenerations(undefined, "ws://127.0.0.1:18990", () => null), { endpoints: [{ slot: "a", url: "ws://127.0.0.1:18990" }], active: "a" });
		deepStrictEqual(router.startupGenerations("ws://localhost:18990", "ws://127.0.0.1:18990", () => null), { endpoints: [{ slot: "a", url: "ws://localhost:18990" }], active: "a" });
	} },
	{ name: "bug134-open-retries-while-a-live-host-holds-the-session-then-opens", run: async ({ router }) => {
		const h = harness(router, ["a"], "a");
		h.a().openErrors = [held(), held()];
		const opened = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/work.jsonl" });
		strictEqual(opened.sessionId, "rpc-1");
		deepStrictEqual(h.clock.waits, [router.SESSION_PATH_RETRY_MS, router.SESSION_PATH_RETRY_MS]);
		strictEqual(h.r.ownerOf("rpc-1"), "a");
		strictEqual(router.sessionPathRetryMs(held()), router.SESSION_PATH_RETRY_MS);
		// Bug 749: only the refusal of an open that waited for another one passes; a broken store does not.
		const store = (action?: string) => Object.assign(new Error("x"), { code: "retirement_store_unavailable", errorData: action && { store: "s", action } });
		deepStrictEqual([store("check_retirement_store_and_retry"), store("repair_retirement_store"), store()].map((error) => router.sessionPathRetryMs(error)), [router.SESSION_PATH_RETRY_MS, null, null]);
	} },
	{ name: "a-session-this-connection-does-not-hold-is-attached-for-one-request-and-let-go", run: async ({ router }) => {
		const refusal = (code: string) => Object.assign(new Error(code), { code });
		const session = { sessionId: "rpc-1", durableSessionId: "native-1" };
		const asked = async (answers: (Error | string)[], failing?: string) => {
			const calls: string[] = [];
			const omo = { command: async (type: string, params: object = {}) => {
				calls.push(`${type} ${JSON.stringify(params)}`);
				if (type === failing) throw refusal("session_identity_mismatch");
				return {} as never;
			} };
			const outcome = await router.whileAttached(omo, session, async () => {
				calls.push("run");
				const answer = answers.shift()!;
				if (typeof answer !== "string") throw answer;
				return answer;
			}).catch((error: { code: string }) => error.code);
			return [outcome, calls];
		};
		const attach = `attach_session ${JSON.stringify(session)}`, release = 'release_attachment {"sessionId":"rpc-1"}';
		deepStrictEqual(await asked(["held already"]), ["held already", ["run"]]);
		deepStrictEqual(await asked([refusal("session_not_attached"), "answer"]), ["answer", ["run", attach, "run", release]]);
		deepStrictEqual(await asked([refusal("session_not_attached"), refusal("later")]), ["later", ["run", attach, "run", release]]);
		deepStrictEqual(await asked([refusal("other")]), ["other", ["run"]]);
		// Another session took the handle meanwhile: nothing is asked of it.
		deepStrictEqual(await asked([refusal("session_not_attached")], "attach_session"), ["session_identity_mismatch", ["run", attach]]);
	} },
	{ name: "bug134-a-held-session-is-never-taken-and-fails-at-the-wait-limit", run: async ({ router }) => {
		const h = harness(router, ["a"], "a");
		const refusal = held();
		h.a().always = refusal;
		await rejects(h.r.command("open_session", { sessionPath: "/s/work.jsonl" }), (error) => error === refusal);
		strictEqual(h.clock.now, router.SESSION_PATH_WAIT_MS);
		strictEqual(h.clock.waits.length, router.SESSION_PATH_WAIT_MS / router.SESSION_PATH_RETRY_MS);
		strictEqual(h.a().commands.filter(([type]) => type === "open_session").length, h.clock.waits.length + 1);
		strictEqual(h.a().commands.some(([type]) => type !== "open_session"), false);
	} },
	{ name: "bug704-and-bug714-an-engine-that-only-counts-and-one-with-unique-ids-keep-main-and-the-works-apart", run: async ({ router }) => {
		// The first update to revision 24: the old engine still counts rpc-1, rpc-2; the ids of the new one never meet those, so no alias is needed.
		const h = harness(router, ["a", "b"], "a");
		h.b().ids = "rpc-0f3a-";
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		const open = async (path: string) => (await h.r.command<{ sessionId: string }>("open_session", { sessionPath: path })).sessionId;
		deepStrictEqual([await open("/s/main.jsonl"), await open("/s/work.jsonl")], ["rpc-1", "rpc-2"]);
		await h.r.promote("b");
		h.a().event({ type: "session_closed", sessionId: "rpc-1", reason: "handoff_parked" });
		deepStrictEqual([await open("/s/main.jsonl"), await open("/s/second.jsonl")], ["rpc-0f3a-1", "rpc-0f3a-2"]);
		const at = { "rpc-2": h.a(), "rpc-0f3a-1": h.b(), "rpc-0f3a-2": h.b() };
		for (const [sessionId, client] of Object.entries(at)) {
			await h.r.command("prompt", { sessionId, message: sessionId });
			deepStrictEqual(client.commands.at(-1), ["prompt", { sessionId, message: sessionId }]);
			client.event({ type: "agent_end", sessionId });
			strictEqual(h.events.at(-1)?.sessionId, sessionId);
		}
		// What is still on its way to main under its old id never reaches the new engine: the old host refuses it, then the router does.
		const seen = h.b().commands.length;
		await h.r.command("prompt", { sessionId: "rpc-1", message: "late" });
		deepStrictEqual(h.a().commands.at(-1), ["prompt", { sessionId: "rpc-1", message: "late" }]);
		h.r.removeSlot("a");
		for (const sessionId of ["rpc-1", "rpc-2"]) await rejects(h.r.command("prompt", { sessionId, message: "late" }), /unknown_session/);
		strictEqual(h.b().commands.length, seen);
	} },
	{ name: "bug714-the-same-host-id-on-two-generations-stays-two-sessions", run: async ({ router }) => {
		// 2026-12-23: the old engine held main as rpc-22 and the new engine gave rpc-22 to a work session.
		const h = harness(router, ["a", "b"], "b");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		const main = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" });
		await h.r.promote("a");
		const work = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/work.jsonl" });
		deepStrictEqual([main.sessionId, work.sessionId], ["rpc-1", "rpc-1@a"]);
		deepStrictEqual([h.r.ownerOf("rpc-1"), h.r.ownerOf("rpc-1@a")], ["b", "a"]);
		// Each command and frame reaches the generation that holds its session, under the id that host knows.
		await h.r.command("get_entries", { sessionId: "rpc-1", since: "e1" });
		await h.r.command("prompt", { sessionId: "rpc-1@a", message: "w" });
		deepStrictEqual(h.b().commands.at(-1), ["get_entries", { sessionId: "rpc-1", since: "e1" }]);
		deepStrictEqual(h.a().commands.at(-1), ["prompt", { sessionId: "rpc-1", message: "w" }]);
		h.r.send({ type: "extension_ui_response", sessionId: "rpc-1@a", id: "qa" });
		h.r.send({ type: "extension_ui_response", sessionId: "rpc-1", id: "qb" });
		deepStrictEqual([h.a().sent, h.b().sent], [[{ type: "extension_ui_response", sessionId: "rpc-1", id: "qa" }], [{ type: "extension_ui_response", sessionId: "rpc-1", id: "qb" }]]);
		// A session list names both and moves neither, whichever generation answers first.
		for (let i = 0; i < 2; i++) {
			const listed = await h.r.command<{ sessions: Listed[] }>("list_sessions", { include_workers: true });
			deepStrictEqual(listed.sessions.map((session) => [session.sessionId, session.sessionPath]).sort(), [["rpc-1", "/s/main.jsonl"], ["rpc-1@a", "/s/work.jsonl"]]);
			deepStrictEqual([h.r.ownerOf("rpc-1"), h.r.ownerOf("rpc-1@a")], ["b", "a"]);
		}
		// The main file still belongs to the old generation: opening it again goes there, not to the active one.
		strictEqual((await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" })).sessionId, "rpc-2");
		strictEqual(h.r.ownerOf("rpc-2"), "b");
		// Events carry the gateway's id, and the end of one session leaves the other.
		h.a().event({ type: "agent_end", sessionId: "rpc-1" });
		h.b().event({ type: "agent_end", sessionId: "rpc-1" });
		h.a().event({ type: "session_closed", sessionId: "rpc-1" });
		deepStrictEqual(h.events.map((event) => [event.type, event.sessionId]), [["agent_end", "rpc-1@a"], ["agent_end", "rpc-1"], ["session_closed", "rpc-1@a"]]);
		deepStrictEqual([h.r.ownerOf("rpc-1"), h.r.ownerOf("rpc-1@a")], ["b", undefined]);
		await h.r.command("abort", { sessionId: "rpc-1" });
		deepStrictEqual(h.b().commands.at(-1), ["abort", { sessionId: "rpc-1" }]);
		// An event of a session that keeps its id, and an event of no session, are passed on as they came.
		const kept = { type: "agent_start", sessionId: "rpc-1" }, bare = { type: "auth_accounts_changed" };
		h.b().event(kept);
		h.b().event(bare);
		ok(h.events.at(-2) === kept && h.events.at(-1) === bare);
	} },
	{ name: "bug714-a-listed-id-the-active-generation-already-uses-is-another-session", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.a().status("ready");
		await h.r.command("open_session", { sessionPath: "/s/new.jsonl" });
		h.b().sessions = [{ sessionId: "rpc-1", sessionPath: "/s/old.jsonl" }];
		h.b().status("ready");
		await flush();
		deepStrictEqual([h.r.ownerOf("rpc-1"), h.r.ownerOf("rpc-1@b")], ["a", "b"]);
		deepStrictEqual(h.r.slots().map((view) => view.sessions), [1, 1]);
		await h.r.command("get_state", { sessionId: "rpc-1@b" });
		deepStrictEqual(h.b().commands.at(-1), ["get_state", { sessionId: "rpc-1" }]);
		strictEqual(h.a().commands.some(([type]) => type === "get_state"), false);
		// A second list of the old generation parks nothing and keeps both ids.
		h.b().status("ready");
		await flush();
		deepStrictEqual(h.events, []);
		deepStrictEqual([h.r.ownerOf("rpc-1"), h.r.ownerOf("rpc-1@b")], ["a", "b"]);
		// The old generation ends: only its own session is reported closed, and its alias is gone.
		h.r.removeSlot("b");
		deepStrictEqual(h.events, [{ type: "session_closed", sessionId: "rpc-1@b", reason: "generation_ended", synthetic: true, cutByUpdate: true }]);
		deepStrictEqual([h.r.ownerOf("rpc-1"), h.r.ownerOf("rpc-1@b")], ["a", undefined]);
		const sent = h.a().commands.length;
		await rejects(h.r.command("get_state", { sessionId: "rpc-1@b" }), (error) => (error as { code?: unknown }).code === "unknown_session");
		strictEqual(h.a().commands.length, sent);
	} },
	{ name: "bug714-an-open-answer-without-a-session-id-is-passed-on-and-names-no-session", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "a");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		h.a().noId = true;
		deepStrictEqual(await h.r.command("open_session", { sessionPath: "/s/odd.jsonl" }), { note: "no id" });
		deepStrictEqual(h.r.slots().map((view) => view.sessions), [0, 0]);
		strictEqual((await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/main.jsonl" })).sessionId, "rpc-1");
		deepStrictEqual(h.r.slots().map((view) => view.sessions), [1, 0]);
	} },
	{ name: "bug714-a-late-command-for-an-ended-session-never-reaches-the-other-generations-session", run: async ({ router }) => {
		const h = harness(router, ["a", "b"], "b");
		h.b().status("ready");
		h.a().status("ready");
		await flush();
		await h.r.command("open_session", { sessionPath: "/s/main.jsonl" });
		await h.r.promote("a");
		// The old engine closes its rpc-1, then the new engine gives rpc-1 to another session.
		h.b().event({ type: "session_closed", sessionId: "rpc-1" });
		strictEqual(h.r.ownerOf("rpc-1"), undefined);
		const work = await h.r.command<{ sessionId: string }>("open_session", { sessionPath: "/s/work.jsonl" });
		strictEqual(work.sessionId, "rpc-1@a");
		const reached = h.a().commands.length;
		// A late prompt, abort and extension request for the old id go to the old engine, which refuses them itself.
		for (const type of ["prompt", "abort", "extension_request"]) {
			await h.r.command(type, { sessionId: "rpc-1" });
			deepStrictEqual(h.b().commands.at(-1), [type, { sessionId: "rpc-1" }]);
		}
		h.r.send({ type: "extension_ui_response", sessionId: "rpc-1", id: "late" });
		deepStrictEqual([h.a().commands.length, h.a().sent.length, h.b().sent.length], [reached, 0, 1]);
		// Once the old generation ended, its id names nothing: the command is refused and the frame dropped, not sent on.
		h.r.removeSlot("b");
		for (const type of ["prompt", "abort", "extension_request"]) {
			await rejects(h.r.command(type, { sessionId: "rpc-1" }), (error) => (error as { code?: unknown }).code === "unknown_session");
		}
		h.r.send({ type: "extension_ui_response", sessionId: "rpc-1", id: "late" });
		deepStrictEqual([h.a().commands.length, h.a().sent.length], [reached, 0]);
		ok(h.logs.some((line) => line.includes("dropped a extension_ui_response frame")));
		// An id no generation reported is refused too; the new session answers by its alias, and a command without a session goes on.
		await rejects(h.r.command("prompt", { sessionId: "rpc-99" }), (error) => (error as { code?: unknown }).code === "unknown_session");
		await h.r.command("prompt", { sessionId: "rpc-1@a", message: "w" });
		deepStrictEqual(h.a().commands.at(-1), ["prompt", { sessionId: "rpc-1", message: "w" }]);
		await h.r.command("get_protocol_info");
		deepStrictEqual(h.a().commands.at(-1), ["get_protocol_info", {}]);
		// The same slot added again is another generation: its rpc-1 is a third session, not the old main.
		h.r.addSlot({ slot: "b", url: "ws://127.0.0.1:18991" });
		h.b().sessions = [{ sessionId: "rpc-1", sessionPath: "/s/third.jsonl" }];
		h.b().status("ready");
		await flush();
		strictEqual(h.r.ownerOf("rpc-1@b2"), "b");
		await rejects(h.r.command("prompt", { sessionId: "rpc-1" }), (error) => (error as { code?: unknown }).code === "unknown_session");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/slots.ts", anchor: "function parseRecord(" },
	{ file: "src/runtime/slots.ts", anchor: "export function parseRegistry(" },
	{ file: "src/runtime/slots.ts", anchor: "export function readRegistry(" },
	{ file: "src/runtime/slots.ts", anchor: "export function bridgeMayRun(" },
	{ file: "src/runtime/generations.ts", anchor: "function removeTree(" },
	{ file: "src/runtime/generations.ts", anchor: "export function createSnapshot(" },
	{ file: "src/runtime/generations.ts", anchor: "export function pruneSnapshots(" },
	{ file: "src/omo/generations.ts", anchor: "export async function bridgeStatus(" },
	{ file: "src/omo/generations.ts", anchor: "export async function bridgeLiveness(" },
	{ file: "src/omo/generations.ts", anchor: "\tengines(): EngineLink[] {" },
	{ file: "src/omo/generations.ts", anchor: "\tremoveSlot(slot: RuntimeSlot): void {" },
	{ file: "src/omo/generations.ts", anchor: "\tasync promote(slot: RuntimeSlot): Promise<void> {" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate target(record: Record<string, unknown>)" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate known(gen: Generation, hostId: string): string {" },
	{ file: "src/omo/generations.ts", anchor: "\tget stepHandoff(): boolean | null {" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate async open(params" },
	{ file: "src/omo/generations.ts", anchor: "if (gen.endpoint.slot !== this.active && lostLink(error)) return null;", lines: 1 },
	{ file: "src/omo/generations.ts", anchor: "\tprivate async openWaiting(" },
	{ file: "src/omo/generations.ts", anchor: "export function sessionPathRetryMs(" },
	{ file: "src/omo/generations.ts", anchor: "export async function whileAttached<T>(" },
	{ file: "src/omo/generations.ts", anchor: "function sessionIdInUse(" },
	{ file: "src/runtime/slots.ts", anchor: "export function isLocalBridge(" },
	{ file: "src/omo/generations.ts", anchor: "export function startupGenerations(" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate async seed(gen: Generation): Promise<void> {" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate onEvent(gen: Generation, event: OmoEvent): void {" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate release(gen: Generation, type" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate onStatus(gen: Generation, status: OmoStatus, detail?: string): void {" },
	{ file: "src/omo/generations.ts", anchor: "\tprivate checkReady(): void {" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	slots: await import(join(src, "runtime", "slots.ts")) as Modules["slots"],
	snapshots: await import(join(src, "runtime", "generations.ts")) as Modules["snapshots"],
	router: await import(join(src, "omo", "generations.ts")) as Modules["router"],
});
