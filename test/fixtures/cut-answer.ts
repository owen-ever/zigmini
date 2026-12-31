import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard } from "./mutation.ts";

// The rig of the guards of bugs 988 (test/unit/cut-answer.guards.ts), 342 (test/unit/new-session-recovery.guards.ts), 997
// (test/unit/report-retry.guards.ts) and 1001 (test/unit/moved-turn.guards.ts): real Store and
// Hub, and a fake engine. It keeps what the real one keeps (a session file's entries, the hold it puts on a session whose run was cut)
// and refuses what the real one refuses.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
}

export const src = { channel: "web" as const, adapter: "test" };
export type Params = Record<string, unknown>;

export class Engine {
	hub!: InstanceType<Modules["hub"]["Hub"]>;
	readonly asked: { readonly type: string; readonly params: Params }[] = [];
	private readonly files = new Map<string, Params[]>();
	private path = "";
	private opened = 0;
	/** Commands the engine takes and does not answer before the promise settles. */
	readonly gates = new Map<string, Promise<void>>();
	streaming = false;
	holds: string[] = [];
	pauseSeq = 0;
	/** Why the engine opens no session now. */
	refuse: string | null = null;
	/** The questions the session still asks. */
	questions: Params[] = [];
	/** The answer of `resume_session` instead of the engine's own. */
	resume: Params | null = null;
	/** The session an update takes to the next engine; it is still on the old one. */
	leaving: string | null = null;
	/** Eval cells that run in the background. */
	cells: string[] = [];
	/** The engine takes `interruptResponse` (bug 719). */
	interrupts = false;
	/** The next open finds the session where it was, with its old id. */
	kept = false;
	/** The events the gateway failed at. */
	readonly broken: unknown[] = [];
	/** What the gateway still does about the ends of runs. */
	handled: Promise<unknown> = Promise.resolve();
	private readonly waits: { readonly type: string; readonly count: number; readonly resolve: () => void }[] = [];

	get id(): string { return `rpc-${this.opened}`; }
	/** The session file's own id, which a reopen keeps. */
	private get native(): string { return `native-${[...this.files.keys()].indexOf(this.path)}`; }
	get entries(): Params[] { return this.files.get(this.path)!; }
	/** The next `type` commands wait for the returned release. */
	hold(type: string): () => void {
		const gate = Promise.withResolvers<void>();
		this.gates.set(type, gate.promise);
		return () => { this.gates.delete(type); gate.resolve(); };
	}
	count(type: string): number { return this.asked.filter((one) => one.type === type).length; }
	/** Settles once `count` commands of `type` were asked. */
	until(type: string, count: number): Promise<void> {
		if (this.count(type) >= count) return Promise.resolve();
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`no ${type} number ${count}`)), 2000);
			this.waits.push({ type, count, resolve: () => { clearTimeout(timer); resolve(); } });
		});
	}
	event(type: string, extra: Params = {}): void {
		const done = this.hub.onEvent({ type, sessionId: this.id, ...extra } as never).catch((error: unknown) => { this.broken.push(error); });
		if (type === "agent_settled") this.handled = Promise.all([this.handled, done]);
	}
	add(message: Params, extra: Params = {}): void {
		this.entries.push({ type: "message", id: `e${this.entries.length + 1}`, parentId: this.entries.at(-1)?.id ?? null, timestamp: "2099-01-01T00:00:00.000Z", message, ...extra });
	}
	private start(): void {
		this.streaming = true;
		this.event("agent_start");
	}
	async command(type: string, params: Params = {}): Promise<unknown> {
		this.asked.push({ type, params });
		for (const wait of this.waits) if (this.count(wait.type) >= wait.count) wait.resolve();
		await this.gates.get(type);
		switch (type) {
			case "open_session":
				if (this.refuse !== null) throw new Error(this.refuse);
				if (this.kept) this.kept = false;
				else this.opened++;
				if (this.path !== params.sessionPath) {
					this.path = String(params.sessionPath);
					this.holds = [];
					if (!this.files.has(this.path)) this.files.set(this.path, []);
				}
				return { sessionId: this.id, state: { sessionId: this.native, isStreaming: this.streaming, clientInputIdentity: true, responseInterrupt: this.interrupts, pendingQuestions: [] } };
			case "close_session": return {};
			case "extension_request": if (params.name === "eval_cells.list") return [...this.cells.map((cellId) => ({ cellId, state: "detached" })), { cellId: "cell-old", state: "completed" }];
				if (params.name === "eval_cells.stop_all") return { stopped: this.cells.splice(0).map((cellId) => ({ cellId })), failed: [] };
				return { version: 1, status: this.streaming ? "unknown" : "ready", reason: this.streaming ? "native_run" : null,
				sessionId: this.native, sessionPath: this.path, waiting: [], carry: { goal: null, todos: [], children: [],
					cut: { cells: [], terminals: [], monitors: [], tools: [], inProcess: [], other: [] }, unknown: [] } };
			case "get_state": return { sessionId: this.native, sessionFile: this.path, isStreaming: this.streaming, isCompacting: false, isBashRunning: false,
				pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", holds: this.holds.map((key) => ({ kind: "session_hold", key })), pause: { pauseSeq: this.pauseSeq }, pendingQuestions: this.questions };
			case "get_entries": {
				const from = params.since === undefined ? 0 : this.entries.findIndex(({ id }) => id === params.since) + 1;
				return { entries: this.entries.slice(from), leafId: this.entries.at(-1)?.id ?? null };
			}
			case "get_commands": return { commands: [] };
			case "list_sessions": return { sessions: [] };
			case "prompt": {
				// A person's input lets a held session go on.
				this.holds = [];
				const message = { role: "user", content: [{ type: "text", text: params.message }], clientInputId: params.clientInputId };
				const idle = !this.streaming;
				if (idle) this.start();
				this.add(message);
				this.event("message_end", { message });
				return { disposition: idle ? "started" : "queued" };
			}
			case "send_custom_message": {
				if (this.holds.length > 0) return {};
				const details = params.details as Params;
				if (!this.streaming) this.start();
				this.entries.push({ type: "custom_message", id: `e${this.entries.length + 1}`, parentId: this.entries.at(-1)?.id ?? null, timestamp: "2099-01-01T00:00:00.000Z", customType: params.customType, content: params.content, details });
				this.event("message_end", { message: { role: "custom", customType: params.customType, details } });
				return {};
			}
			case "resume_session":
				if (this.resume) return this.resume;
				if (!this.holds.includes("interrupted-run")) return { resumed: false, reason: "not_paused" };
				if (params.mode === "release" && params.unlessStopped === true) {
					this.holds = [];
					return { resumed: true, turnStarted: false };
				}
				if (params.mode !== "interrupted" || params.unlessStopped !== true || params.expectedSeq !== this.pauseSeq) return { resumed: false, reason: "stale" };
				this.holds = [];
				this.start();
				return { resumed: true, turnStarted: true };
			case "abort":
				if (this.streaming) this.end("stopped here", "aborted");
				return {};
			default: return {};
		}
	}
	send(): void {}
	/** The engine puts something in front of the model, for example its goal. */
	note(customType: string, content = ""): void {
		this.entries.push({ type: "custom_message", id: `e${this.entries.length + 1}`, parentId: this.entries.at(-1)?.id ?? null, timestamp: "2099-01-01T00:00:00.000Z", customType, content });
	}
	/** The model writes and has not ended its message. */
	write(text: string): void {
		this.event("message_start", { message: { role: "assistant", content: [] } });
		this.event("message_update", { assistantMessageEvent: { type: "text_delta", delta: text } });
	}
	/** A whole message, as the engine stores and announces it. */
	say(text: string, stopReason: string): void {
		const message = { role: "assistant", content: [{ type: "text", text }], stopReason };
		this.event("message_start", { message });
		this.add(message);
		this.event("message_end", { message });
	}
	end(text: string, stopReason = "stop"): void {
		this.say(text, stopReason);
		this.settle();
	}
	settle(): void {
		this.streaming = false;
		this.event("agent_end", { messages: [] });
		this.event("agent_settled");
	}
	/** An update asks for this session: the running tool goes on in the background, and the run ends after this step. */
	leave(cell: string | null = "cell-1"): void {
		this.leaving = this.id;
		if (this.entries.at(-1)?.type === "message" && (this.entries.at(-1)!.message as Params).role === "user") this.say("", "toolUse");
		const status = cell === null ? "complete" : "detached";
		if (cell !== null) this.cells.push(cell);
		this.event("tool_execution_end", { toolCallId: cell ?? "cell-0", toolName: "eval", result: { content: [{ type: "text", text: status }], details: { cells: [{ status }] } } });
		this.add({ role: "toolResult", content: [{ type: "text", text: status }] });
		this.settle();
	}
	/** The next engine goes on with the moved session. `seen`: its start reaches the gateway. */
	goOn(customType = "zgw:engine-handoff", content = "go on", seen = true): void {
		this.streaming = true;
		if (seen) this.event("agent_start");
		this.note(customType, content);
		if (seen) this.event("message_end", { message: { role: "custom", customType, content } });
	}
	/** The model uses a tool. */
	use(): void { this.event("tool_execution_start", { toolCallId: "call-next", toolName: "eval", args: {} }); }
	/** The model reads how a tool in the background ended, in a run of its own. */
	tell(cell: string): void { this.goOn("senpi-codemode:notification", `<system-reminder>Detached eval cell ${cell} (js) completed.</system-reminder>`); }
}

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-cut-answer-"));
	const store = new m.store.Store(dir);
	const engine = new Engine();
	const events: Envelope[] = [];
	const listeners = new Set<() => void>();
	let reports = 0;
	const timers: { run: () => void; ms: number }[] = [], looks: { run: () => void; ms: number }[] = [];
	const logged: string[] = [];
	const clock = (kept: typeof timers) => ({
		setTimeout: (run: () => void, ms: number) => { kept.push({ run, ms }); return kept.at(-1) as never; },
		clearTimeout: (timer: unknown) => { const at = kept.indexOf(timer as never); if (at >= 0) kept.splice(at, 1); },
	});
	const newHub = () => new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko", reportRetry: clock(timers), handover: clock(looks),
			moving: (sessionId) => sessionId === engine.leaving }, (event) => { events.push(event); for (const look of listeners) look(); });
	let hub = newHub();
	const attach = () => {
		engine.hub = hub;
		hub.attachOmo(engine as never);
	};
	attach();
	const main = (type: string) => events.filter((event) => event.type === type && event.conv === "main").map((event) => event.data as Params);
	const until = (what: string, ok: () => boolean): Promise<void> => new Promise((resolve, reject) => {
		const timer = setTimeout(() => { listeners.delete(look); reject(new Error(`never: ${what}`)); }, 2000);
		const look = () => { if (!ok()) return; clearTimeout(timer); listeners.delete(look); resolve(); };
		listeners.add(look);
		look();
	});
	return {
		store, engine, events, until, logged,
		get hub() { return hub; },
		/** The gateway's process is gone and a new one starts on the same data; the engine and its sessions go on. */
		restartGateway: async () => {
			timers.length = looks.length = 0;
			hub = newHub();
			attach();
			engine.kept = true;
			await hub.onOmoStatus("ready");
		},
		/** The waits before a report is tried again that run now. */
		waits: () => timers.map(({ ms }) => ms),
		/** The one wait is over. */
		fire: async () => {
			timers.shift()!.run();
			await hub.notifyWorkUpdates("main");
		},
		ready: () => hub.onOmoStatus("ready"),
		/** The old engine gave the session up; the gateway opens it on the next one. */
		park: async () => {
			engine.event("session_closed", { reason: "handoff_parked" });
			engine.leaving = null;
			await hub.recover();
		},
		/** The looks at a moved session that wait. */
		looks: () => looks.map(({ ms }) => ms),
		/** The one look is due. */
		look: () => { looks.shift()!.run(); },
		activity: () => hub.activity("main").main,
		/** What the web and the app were told last about main. */
		shown: () => main("activity.updated").at(-1)?.main,
		/** Settles once the gateway is through with every end of a run. The fake engine answers without a timer, so one turn of the loop is enough. */
		settled: async () => {
			await new Promise((resolve) => setImmediate(resolve));
			await engine.handled;
		},
		/** The owner's message; settles once main's answer started. */
		ask: async (text: string) => {
			const starts = main("turn.started").length;
			await hub.sendText("main", text, src, "owner");
			await until(`the turn of ${text}`, () => main("turn.started").length > starts);
		},
		away: () => { void hub.onOmoStatus("disconnected"); },
		/** The engine's process is gone in the middle of its run (SIGKILL): the next one finds the session marked. */
		kill: () => {
			void hub.onOmoStatus("disconnected");
			engine.streaming = false;
			engine.holds = ["interrupted-run"];
			engine.pauseSeq++;
		},
		/** The bridge ends its engine cleanly: the cut answer is stored as aborted and the session carries no mark. */
		restartBridge: (written: string) => {
			void hub.onOmoStatus("disconnected");
			engine.add({ role: "assistant", content: [{ type: "text", text: written }], stopReason: "aborted" });
			engine.streaming = false;
		},
		/** An open work of main. */
		work: () => store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: join(dir, "w.jsonl"),
			requestKey: "open", sourceSessionPath: join(dir, "m.jsonl"), payload: { instructions: "go" } }).work,
		/** A work's new report; main has not read it. */
		report: () => {
			reports++;
			const { work, command } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: join(dir, `w${reports}.jsonl`),
				requestKey: `report-${reports}`, sourceSessionPath: join(dir, "m.jsonl"), payload: { instructions: "go" } });
			store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
		},
		notices: () => main("notice").map(({ kind, message }) => kind ?? message),
		said: () => main("notice").map(({ message }) => String(message)),
		finals: () => main("message.final").map(({ text }) => text),
		errors: () => main("error").length,
		turns: () => main("turn.completed").map(({ status }) => status),
		answering: () => store.lastSeq("main", "turn.started") > store.lastSeq("main", "turn.completed"),
		/** How often the engine was asked to go on with a cut run. */
		resumes: () => engine.asked.filter(({ type, params }) => type === "resume_session" && params.mode === "interrupted").length,
		prompts: () => engine.asked.filter(({ type }) => type === "prompt").map(({ params }) => String(params.message)),
		ended: (count: number) => until(`turn end ${count}`, () => main("turn.completed").length >= count),
		cleanup: () => { store.close(); rmSync(dir, { recursive: true, force: true }); },
	};
}
export type Rig = ReturnType<typeof rig>;

export const guard = (name: string, run: (t: Rig) => Promise<void>): Guard<Modules> => ({ name, run: async (m) => {
	const original = console.error;
	const t = rig(m);
	console.error = (...line: unknown[]) => { t.logged.push(line.join(" ")); };
	try {
		await t.ready();
		await run(t);
		if (t.engine.broken.length > 0) throw t.engine.broken[0];
	} finally {
		await t.hub.onOmoStatus("disconnected");
		t.cleanup();
		console.error = original;
	}
} });

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")), approvals: await import(join(src, "approvals.ts")),
});
