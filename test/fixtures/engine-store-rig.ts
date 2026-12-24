import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, rmSync, watch } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { type SlotRecord, writeRegistry } from "../../src/runtime/slots.ts";
import { openedBy } from "../../src/update/engine-store.ts";
import { freePort, type Harness, type HarnessOptions, startHarness, within } from "../contract/harness.ts";

/** Settings extension that lets a test call the engine's own thread tools (threadTool). */
export const STORE_PROBE = join(import.meta.dir, "engine-store-probe.ts");
/** Settings extension that lets a test end the idle time of the engine's stores. */
export const STORE_IDLE = join(import.meta.dir, "engine-store-idle.ts");

const FILES = ["gateway.sqlite", "gateway.sqlite-wal"] as const;

export const engineBin = (root: string) => join(root, "node_modules", ".bin", "omo");

/** Opens a copy of the store, never the live file. */
export function withStoreCopy<T>(gateway: string, use: (db: Database) => T): T {
	const dir = mkdtempSync(join(tmpdir(), "zgw-store-rows-"));
	try {
		for (const name of FILES) if (existsSync(join(gateway, name))) copyFileSync(join(gateway, name), join(dir, name));
		const db = new Database(join(dir, "gateway.sqlite"));
		try {
			return use(db);
		} finally {
			db.close();
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const storeVersion = (db: Database) => (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;

/** Waits until a copy of the live store passes `shows`; it looks again at each change of the store's folder. */
export async function storeShows(gateway: string, label: string, shows: (db: Database) => boolean): Promise<void> {
	const seen = Promise.withResolvers<void>();
	let last: unknown = "not there yet";
	const look = () => {
		try {
			if (withStoreCopy(gateway, shows)) seen.resolve();
		} catch (error) {
			// A copy taken in the middle of a write can be unreadable; the write's next change brings another look.
			last = error;
		}
	};
	const watcher = watch(gateway, look);
	try {
		look();
		await within(seen.promise, label, 60_000);
	} catch (error) {
		throw new Error(`${label} was not seen in the store`, { cause: [error, last] });
	} finally {
		watcher.close();
	}
}

export interface StoreThread {
	/** The connection's handle. */
	readonly handle: string;
	/** The session's durable id, which the thread tools and the store use. */
	readonly id: string;
}

export async function openThread(client: OmoClient, h: Harness, file: string): Promise<StoreThread> {
	const { sessionId: handle } = await client.command<{ sessionId: string }>("open_session",
		{ sessionPath: join(h.sessionDir, file), cwd: h.workDir, permissionPreset: "full-access", auto_title: false });
	const { sessionId: id } = await client.command<{ sessionId: string }>("get_state", { sessionId: handle });
	return { handle, id };
}

/** The engine registers a session in the store after open_session answered; only then a message can reach it. */
export const threadRegistered = (h: Harness, thread: StoreThread) => storeShows(join(h.agentDir, "gateway"), `registration of ${thread.id}`, (db) =>
	(db.query("SELECT endpoint_socket FROM session_meta WHERE durable_id = ?").get(thread.id) as { endpoint_socket: string | null } | null)?.endpoint_socket != null);

export interface ThreadAnswer {
	readonly error?: { readonly code: string; readonly message: string };
	readonly threads?: readonly { readonly thread: string }[];
}

export async function threadTool(client: OmoClient, thread: StoreThread, name: string, args: Readonly<Record<string, unknown>>): Promise<ThreadAnswer> {
	const { text } = await within(client.command<{ text: string | null }>("extension_request", { sessionId: thread.handle, name: "zgw.store.tool", data: { name, args } }), name, 60_000);
	if (text === null) throw new Error(`${name} returned no text`);
	return JSON.parse(text) as ThreadAnswer;
}

/** True when a request to the fake model carried `text`. */
export const reachedModel = (h: Harness, text: string) =>
	h.fakeModelRequests().some((request) => [request.system, ...request.userMessages].some((message) => message.includes(text)));

export interface StoreEngine {
	readonly client: OmoClient;
	/** Subscribe before the trigger. */
	next(label: string, matches: (event: OmoEvent) => boolean): Promise<OmoEvent>;
	turn(thread: StoreThread, message: string): Promise<void>;
	/** Sends through `from`'s own thread tool and waits for the turn the message starts in `to`. */
	send(from: StoreThread, to: StoreThread, message: string): Promise<ThreadAnswer>;
	/** Ends the engine and proves that no process has the store open any more. */
	end(): Promise<void>;
}

/** Real engines one after the other, or side by side, on one isolated home with the fake model. The first one is `first`. */
export async function startStoreRig(first: string, options: Pick<HarnessOptions, "compactionSettings" | "extensions"> = {}) {
	const h = await startHarness({ ...options, omoBin: engineBin(first), extensions: [STORE_PROBE, ...(options.extensions ?? [])] });
	const gateway = join(h.agentDir, "gateway");
	const clients: OmoClient[] = [];
	let ended = 0;

	const attach = async (url: string): Promise<StoreEngine> => {
		const waiters = new Set<{ readonly matches: (event: OmoEvent) => boolean; readonly resolve: (event: OmoEvent) => void }>();
		const ready = Promise.withResolvers<void>();
		const client = new OmoClient(url, h.token, {
			onEvent: (event) => {
				for (const waiter of [...waiters]) if (waiter.matches(event)) { waiters.delete(waiter); waiter.resolve(event); }
			},
			onStatus: (status) => { if (status === "ready") ready.resolve(); },
		});
		clients.push(client);
		client.start();
		await within(ready.promise, "engine connection", 90_000);
		const next = (label: string, matches: (event: OmoEvent) => boolean) => {
			const found = within(new Promise<OmoEvent>((resolve) => { waiters.add({ matches, resolve }); }), label, 60_000);
			// The trigger can fail first; the caller still gets this rejection when it waits.
			void found.catch(() => {});
			return found;
		};
		const idle = (label: string, thread: StoreThread) => next(label, (event) => event.type === "agent_idle" && event.sessionId === thread.handle);
		return {
			client, next,
			async turn(thread, message) {
				const done = idle(`turn "${message.slice(0, 60)}"`, thread);
				await client.command("prompt", { sessionId: thread.handle, message });
				await done;
			},
			async send(from, to, message) {
				const done = idle(`message "${message}" at its target`, to);
				const answer = await threadTool(client, from, "thread_send", { thread: to.id, message, all_scope: true });
				if (answer.error === undefined) await done;
				return answer;
			},
			async end() {
				client.stop();
				const count = ++ended;
				const exited = h.waitForOutput(new RegExp(`(?:after a generation drain; not restarting[\\s\\S]*?){${count}}`), `end of engine ${count}`);
				const answer = await fetch(new URL("/internal/generation", url.replace(/^ws/, "http")), { method: "POST",
					headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "terminate" }) });
				if (!answer.ok) throw new Error(`terminate answered ${answer.status}`);
				await exited;
				const holders = openedBy(FILES.map((name) => join(gateway, name)).filter((file) => existsSync(file)));
				if (holders?.length !== 0) throw new Error(`the store is still open in ${holders === null ? "an unknown process" : holders.join(", ")}`);
			},
		};
	};

	return {
		h, gateway,
		first: () => attach(h.url),
		/** One more engine; `overlap` starts it as the update does, next to the running one. */
		async start(root: string, label: string, overlap = false): Promise<StoreEngine> {
			const port = freePort();
			if (overlap) {
				const slot = (name: "a" | "b", state: SlotRecord["state"], at: number): SlotRecord =>
					({ slot: name, state, port: at, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() });
				writeRegistry(join(h.home, "run", "runtime-slots.json"), { schema: 1, slots: [slot("a", "active", Number(new URL(h.url).port)), slot("b", "starting", port)] });
			}
			const { url } = await h.spawnBridge({ ZGW_OMO_BIN: engineBin(root), ZGW_OMO_PORT: String(port), ...(overlap ? { ZGW_RUNTIME_SLOT: "b" } : {}) }, label);
			return attach(url);
		},
		async stop(): Promise<void> {
			for (const client of clients) client.stop();
			await h.stop();
		},
	};
}
export type StoreRig = Awaited<ReturnType<typeof startStoreRig>>;
