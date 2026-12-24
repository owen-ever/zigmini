import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Bugs 717, 718 and 720: a real Hub and Store with an engine whose answers and refusals each test sets. The modules come in as
// parameters so the mutation run can hand over a mutated copy of src/.
//
// What engine 5.1.79 does with a prompt, measured on 2026-12-23 (bug 718): it says `queued` as soon as it read the command, prepares the
// message, gives it its place, and only then answers. A message sent on the `queued` frame overtook the one before it in 19 of 20 runs;
// a message sent on the answer never did. So here a prompt that comes in while another one is being prepared always overtakes it.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly attachments: typeof import("../../src/attachments/api.ts");
}

export async function load(src: string): Promise<Modules> {
	return { store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")), approvals: await import(join(src, "approvals.ts")),
		client: await import(join(src, "omo/client.ts")), attachments: await import(join(src, "attachments/api.ts")) };
}

/** The engine's own words (senpi agent-session.js), written out: the gateway must know this exact text. */
export const COMPACTING = "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry.";
export const SOURCE = { channel: "web", adapter: "test" } as const;
export const NEVER = new Promise<never>(() => {});
/** Limits no test waits for; a test about a limit sets that one. */
export const LONG = { answerMs: 60_000, missingMs: 60_000, prepareMs: 60_000, summaryCheckMs: 60_000 } as const;

/** What the engine does with one prompt after its `queued` frame. */
export interface Reply {
	/** Its answer (or refusal) comes after this. */
	readonly answer?: Promise<void>;
	readonly refuse?: string;
	/** The fixed name beside the refusal's sentence. */
	readonly code?: string;
	readonly disposition?: string;
}
export interface Wire { readonly text: string; readonly id: string; readonly session: string; readonly interrupts: boolean }
export interface Frame { readonly type: string; readonly data: Record<string, unknown>; readonly seq?: number }

/** Lets everything that can run now run; nothing the line waits for comes from here. */
export async function turns(count = 30): Promise<void> {
	for (let i = 0; i < count; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

interface Item { readonly text: string; readonly id: string }

/**
 * The turns of engine 5.1.79, for the order of messages in a whole conversation (measured on 2026-12-23, bug 718). An idle engine takes a
 * while to start the turn of a message (40 ms in the middle, 522 at most). What arrives meanwhile waits in its queue, and it still
 * says that it does not run; a queued message resumed in that time runs first, and the one being started goes behind all others.
 * While it starts the turn of a context message (a work notice) it queues nothing: a message waits until that whole turn ended
 * (agent-session.js `_waitForSettledSessionWork`, read in the source; changed in 5.1.188).
 */
export class Turns {
	phase: "idle" | "starting" | "running" = "idle";
	readonly queue: Item[] = [];
	/** The texts as the model read them. */
	readonly order: string[] = [];
	resumes = 0;
	stopped = false;
	/** How long one step of a turn takes; what is queued meanwhile is read after it. */
	step: () => Promise<unknown> = () => Bun.sleep(20);
	#noticeStarts = false;
	#idle: (() => void)[] = [];
	constructor(private readonly event: (type: string, data?: Record<string, unknown>) => Promise<void>,
		readonly start: (text: string) => Promise<void> = () => Bun.sleep(60)) {}

	async prompt(item: Item): Promise<{ disposition: string }> {
		while (this.#noticeStarts) await this.idle();
		if (this.phase === "idle") {
			await this.#begin(item);
			return { disposition: "started" };
		}
		this.queue.push(item);
		await turns(2);
		return { disposition: "queued" };
	}

	/** A context message that asks for a turn is answered when that turn ended. */
	async notice(text: string): Promise<void> {
		if (this.phase !== "idle") return void this.queue.push({ text, id: "" });
		this.#noticeStarts = true;
		try { await this.#begin({ text, id: "" }); }
		finally {
			this.#noticeStarts = false;
			if ((this.phase as string) === "idle") for (const resolve of this.#idle.splice(0)) resolve();
		}
		await this.idle();
	}

	resume(id: string): { disposition: string } {
		this.resumes += 1;
		if (this.phase === "running") return { disposition: "busy" };
		if (this.queue[0]?.id !== id) return { disposition: "not_queued" };
		this.#run(this.queue.shift()!);
		return { disposition: "scheduled" };
	}

	state(): Record<string, unknown> {
		return { isStreaming: this.phase === "running", queueEpoch: "epoch", pendingMessageCount: this.queue.length,
			ordered: this.queue.map((item) => ({ text: item.text, mode: "steer", clientInputId: item.id })) };
	}

	async idle(): Promise<void> {
		if (this.phase !== "idle") await new Promise<void>((resolve) => this.#idle.push(resolve));
	}

	async #begin(item: Item): Promise<void> {
		this.phase = "starting";
		try { await this.start(item.text); }
		catch (error) {
			if ((this.phase as string) === "starting") this.phase = "idle";
			throw error;
		}
		if ((this.phase as string) === "running") this.queue.push(item);
		else this.#run(item);
	}

	#run(first: Item): void {
		this.phase = "running";
		this.order.push(first.text);
		void (async () => {
			await this.event("agent_start");
			do {
				this.order.push(...this.queue.splice(0).map((item) => item.text));
				await this.step();
			} while (this.queue.length > 0 && !this.stopped);
			if (this.stopped) return;
			this.phase = "idle";
			await this.event("agent_end", { messages: [] });
			await this.event("agent_settled");
			for (const resolve of this.#idle.splice(0)) resolve();
		})();
	}
}

export function rig(m: Modules, extra: Record<string, unknown> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-line-"));
	const store = new m.store.Store(dir);
	const wires: Wire[] = [], placed: string[] = [], frames: Frame[] = [], asked: string[] = [];
	let preparing = 0;
	const waiting: { count: number; resolve: () => void }[] = [];
	const engine = {
		currentStatus: "ready", protocolInfo: {}, session: "rpc-1", path: "",
		reply: (_text: string, _attempt: number): Reply => ({}),
		opening: Promise.resolve() as Promise<void>,
		/** False is an engine that does not name a message by its input number, only by its text. */
		identity: true,
		/** True is an engine that takes `interruptResponse` (bug 719). */
		interruptible: false,
		listCommands: () => Promise.resolve([] as { name: string; source: string }[]),
		state: () => ({}) as Record<string, unknown>,
		entries: () => [] as Record<string, unknown>[],
		extension: (_name: string, _data: unknown) => Promise.resolve({}) as Promise<unknown>,
		/** Set for a test about whole turns; `reply` is not read then. */
		turns: null as Turns | null,
		/** `onQueued` hands the `queued` frame to a gateway that asks for it, as an earlier try of this fix did. */
		async command(type: string, params: Record<string, unknown> = {}, onQueued?: () => void): Promise<unknown> {
			asked.push(type);
			switch (type) {
				case "open_session":
					engine.path = String(params.sessionPath);
					await engine.opening;
					return { sessionId: engine.session, state: { sessionId: "native-1", isStreaming: false, clientInputIdentity: engine.identity, originalInputProtectionVersion: 1, atomicQueuedResume: true, responseInterrupt: engine.interruptible, pendingQuestions: [], autoCompactionEnabled: true } };
				case "list_sessions": return { sessions: [] };
				case "get_state": return { sessionId: "native-1", sessionFile: engine.path, isStreaming: false, ...engine.turns?.state(), ...engine.state() };
				case "get_entries": { const entries = engine.entries(); return { entries, leafId: entries.at(-1)?.id ?? null }; }
				case "get_commands": return { commands: await engine.listCommands() };
				case "extension_request": return engine.extension(String(params.name), params.data);
				case "prompt": {
					const text = String(params.message);
					const attempt = wires.filter((wire) => wire.text === text).length;
					wires.push({ text, id: String(params.clientInputId), session: String(params.sessionId), interrupts: params.interruptResponse === true });
					for (const wait of waiting) if (wires.length >= wait.count) wait.resolve();
					const reply = engine.reply(text, attempt);
					onQueued?.();
					void hub.onEvent({ type: "queued", for_request: `request-${wires.length}`, position: 1, in_flight: 0 } as never);
					if (engine.turns) return engine.turns.prompt({ text, id: String(params.clientInputId) });
					if (reply.refuse === undefined) {
						const overtakes = preparing > 0;
						preparing += 1;
						if (!overtakes) await turns(6);
						preparing -= 1;
						placed.push(text);
					}
					await reply.answer;
					if (reply.refuse !== undefined) throw new m.client.OmoCommandError("prompt", reply.refuse, undefined, reply.code);
					return { disposition: reply.disposition ?? "started" };
				}
				case "resume_queued_input": return engine.turns?.resume(String(params.clientInputId)) ?? {};
				case "send_custom_message": return engine.turns?.notice("notice");
				default: return {};
			}
		},
		send() {},
	};
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko",
			messageLine: LONG, ...extra }, (frame) => frames.push(frame as unknown as Frame));
	hub.attachOmo(engine as never);
	const ready = async () => { void hub.onOmoStatus("ready"); await turns(3); };
	const send = (text: string, conv = "main") => hub.sendText(conv, text, SOURCE, "owner");
	/** Resolves with the texts on the wire once `count` prompts were written; a run that never gets there fails with what it has. */
	const written = async (count: number): Promise<string[]> => {
		const reached = Promise.withResolvers<void>();
		waiting.push({ count, resolve: reached.resolve });
		if (wires.length >= count) reached.resolve();
		const timer = setTimeout(() => reached.reject(new Error(`only ${wires.length} of ${count} prompts were written: ${wires.map((wire) => wire.text).join(", ")}`)), 1500);
		try { await reached.promise; } finally { clearTimeout(timer); }
		return wires.map((wire) => wire.text);
	};
	/** Resolves with the first frame of this kind. */
	const shown = async (kind: string): Promise<Frame> => {
		for (const end = performance.now() + 1500; performance.now() < end; await turns(1)) {
			const found = frames.find((frame) => frame.data?.kind === kind);
			if (found) return found;
		}
		throw new Error(`no ${kind} frame; shown: ${frames.filter((frame) => frame.type === "notice" || frame.type === "error").map((frame) => String(frame.data.kind ?? frame.data.message)).join(", ")}`);
	};
	const event = (type: string, data: Record<string, unknown> = {}) => hub.onEvent({ type, sessionId: engine.session, ...data } as never);
	const pending = (conv = "main") => store.pendingMainUsers(conv).map((message) => (message.data as { text: string }).text);
	const errors = () => frames.filter((frame) => frame.type === "error").map((frame) => String(frame.data.message));
	const cleanup = () => { if (engine.turns) engine.turns.stopped = true; void hub.onOmoStatus("disconnected"); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { dir, store, hub, engine, wires, placed, frames, asked, ready, send, written, shown, event, pending, errors, cleanup };
}

export type Rig = ReturnType<typeof rig>;

export async function withRig(m: Modules, run: (t: Rig) => Promise<void>, extra: Record<string, unknown> = {}): Promise<void> {
	const t = rig(m, extra);
	try { await run(t); } finally { t.cleanup(); }
}
