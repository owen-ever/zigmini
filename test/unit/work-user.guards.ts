import { deepStrictEqual, equal, ok, rejects, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoClient, OmoEvent } from "../../src/omo/client.ts";
import type { WorkCommand, WorkItem } from "../../src/store.ts";
import { load as loadLine, type Modules as LineModules, type Rig as LineRig, turns, withRig as withHub } from "../fixtures/message-line.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 5417268e: what the user writes or stops in a work's own conversation. The real store, router, hub and watcher run; only the engine's
// far side is a fake. It keeps a prompt that meets a hold as a notice, as the real one does (test/unit/work-ended-hold.guards.ts).
export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly user: typeof import("../../src/work-user.ts");
	readonly api: typeof import("../../src/work-chat-api.ts");
	readonly line: LineModules;
}

export const load = async (src: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), watch: await import(join(src, "work-watch.ts")),
	client: await import(join(src, "omo/client.ts")), user: await import(join(src, "work-user.ts")), api: await import(join(src, "work-chat-api.ts")), line: await loadLine(src),
});

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-user.ts", anchor: "export function byUser(" },
	{ file: "src/work-user.ts", anchor: "export function userMessageId(" },
	{ file: "src/work-user.ts", anchor: "export function answersOnly(" },
	{ file: "src/work-user.ts", anchor: "export function userPictures(" },
	{ file: "src/work-user.ts", anchor: "export function userMessagePayload(" },
	{ file: "src/work-user.ts", anchor: "export function reportRuleOf(" },
	{ file: "src/work-user.ts", anchor: "export function userNoteView(" },
	{ file: "src/work-user.ts", anchor: "export function unreadNotesRefusal(" },
	{ file: "src/store.ts", anchor: "const answer = answersOnly(request.payload);", lines: 4 },
	{ file: "src/store.ts", anchor: "const answers = terminalWork(work.status)", lines: 3 },
	{ file: "src/store.ts", anchor: "addUserCommand(workId: string" },
	{ file: "src/store.ts", anchor: "noteAnswerStopped(workId: string): number {" },
	{ file: "src/store.ts", anchor: "dropAnswerStopped(id: number): void {" },
	{ file: "src/store.ts", anchor: "readUserNote(id: number): void {" },
	{ file: "src/store.ts", anchor: "for (const id of source.user_notes ?? []) this.readUserNote(id);", lines: 1 },
	{ file: "src/work.ts", anchor: "private userNotesFirst(work: WorkItem" },
	{ file: "src/work.ts", anchor: "if (!existing) this.userNotesFirst(work, p.read_user_note);", lines: 1 },
	{ file: "src/work.ts", anchor: "reachable(work: WorkItem): boolean {" },
	{ file: "src/work.ts", anchor: "userMessage(workId: string, message:" },
	{ file: "src/work.ts", anchor: "userStop(workId: string, id: string): WorkCommand {" },
	{ file: "src/work.ts", anchor: "async stopAnswer(workId: string): Promise<void> {" },
	{ file: "src/work.ts", anchor: "private goesOn(workId: string): boolean {" },
	{ file: "src/work.ts", anchor: "payload: TERMINAL_WORK.has(work.status) ? { instructions: ANSWER_CUT", lines: 2 },
	{ file: "src/work.ts", anchor: "if ((cleanUp || answersOnly(command.payload))", lines: 1 },
	{ file: "src/store.ts", anchor: "standingAnswerStop(workId: string): string | null {" },
	{ file: "src/work.ts", anchor: "answerStopped: this.store.standingAnswerStop(workId) !== null,", lines: 1 },
	{ file: "src/housekeeping/reconcile/work.ts", anchor: "if (e.answerStopped) return keep(", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "if (answerStopped && !(live.lastError", lines: 3 },
	{ file: "src/hub.ts", anchor: "private userNotesFor(convId: string): UserNote[] {" },
	{ file: "src/work-chat-api.ts", anchor: "if (what === undefined) return Response.json(this.chat.page(", lines: 2 },
	{ file: "src/work-chat-api.ts", anchor: "private async act(work: WorkItem" },
	{ file: "src/work-chat-api.ts", anchor: "...(verdict.waitingFor ?", lines: 1 },
];

const SESSION = "work-session", MAIN = "main-session";
type Prompt = { readonly id: string; readonly held: boolean; readonly images: unknown; readonly envelope: { command_seq: number; report_rule: string; payload: Record<string, unknown> } };

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-user-"));
	const cwd = join(dir, "folder");
	mkdirSync(cwd);
	const store = new m.store.Store(dir);
	const mainPath = join(dir, "main.jsonl"), workPath = join(dir, "work.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", mainPath);
	const engine = { held: false, streaming: false, holdError: null as Error | null, prompts: [] as Prompt[], calls: [] as string[] };
	const errors: unknown[] = [];
	const told = { updates: 0 };
	let settled = Promise.withResolvers<void>();
	const { work } = store.createWork({ ownerConv: "main", title: "A work", goal: "The goal", cwd, sessionPath: workPath, sourceSessionPath: mainPath,
		requestKey: "start", payload: { instructions: "Begin" } });
	const omo = {
		currentStatus: "ready",
		send() {},
		async command(type: string, params: Record<string, unknown> = {}) {
			switch (type) {
				case "open_session": return { sessionId: SESSION, state: { pendingQuestions: [] } };
				case "list_sessions": return { sessions: [{ sessionId: SESSION, sessionPath: workPath, status: "open" }, { sessionId: MAIN, sessionPath: mainPath, status: "open" }] };
				case "extension_request":
					if (params.name !== "zgw.work_identity") return {};
					return params.sessionId === MAIN ? { role: "main", conv: "main", sessionPath: mainPath } : { role: "work", workId: work.id, sessionPath: workPath };
				case "get_entries": return { entries: [] };
				case "get_state": return { isStreaming: engine.streaming, lifecycle: { state: engine.streaming ? "running" : "done", waitingOn: { children: 0, background: [] } } };
				case "prompt": {
					const text = String(params.message);
					engine.prompts.push({ id: String(params.clientInputId), held: engine.held, images: params.images, envelope: JSON.parse(text.slice(text.indexOf("{"))) });
					return { disposition: engine.held ? "handled" : "started" };
				}
				case "interrupt":
					engine.calls.push(`interrupt:${params.background}`);
					if (engine.holdError) throw engine.holdError;
					engine.held = true;
					return { interrupted: engine.streaming, background: { stopped: [], failed: [] } };
				case "resume_session":
					engine.calls.push("release");
					engine.held = false;
					return {};
			}
			throw new Error(`Unexpected engine call: ${type}`);
		},
	} as unknown as OmoClient;
	const router = new m.work.WorkRouter(store, omo, {
		sessionDir: dir, permissionPreset: "full-access", onPublished() {}, onUpdate: () => void told.updates++, onSettled: () => settled.resolve(), onError: (error) => errors.push(error),
		pictures: (names) => names.map((name) => ({ type: "image", data: name, mimeType: "image/png" })), children: () => 0,
	});
	const event = (type: string, data: Record<string, unknown> = {}) => router.onEvent({ type, sessionId: SESSION, ...data } as OmoEvent);
	const now = () => store.getWork(work.id)!;
	let call = 0;
	const t = {
		dir, cwd, store, router, engine, errors, work, event, now, told,
		/** Resolves when the router has nothing more to send by itself: no turn of the event loop in a row found any of it. */
		async quiet() {
			for (let still = 0; still < 5; still = router["scheduled"].size + router["flights"].size > 0 ? 0 : still + 1) await new Promise((resolve) => setImmediate(resolve));
		},
		/** The work took its first command, and its turn runs. */
		async start(): Promise<WorkItem> {
			await router.onStatus("ready");
			await router.dispatch(work.id);
			t.turnStarts();
			return work;
		},
		turnStarts() {
			engine.streaming = true;
			event("agent_start");
		},
		/** The turn ends; resolves when the router read the stopped session and its line of sending is empty. */
		async turnEnds() {
			// The router takes a work for stopped only by a state read in a later millisecond than the command was taken.
			for (const taken = Date.now(); Date.now() === taken;);
			settled = Promise.withResolvers<void>();
			engine.streaming = false;
			event("agent_end");
			event("agent_settled");
			await settled.promise;
			await router.dispatch(work.id);
		},
		reads: (command: WorkCommand) => event("message_end", { message: { role: "user", content: [], clientInputId: command.id } }),
		report: (kind: "completed" | "failed" | "cancelled" | "waiting" | "progress", seq: number, key = `${kind}-${seq}`) =>
			store.recordWorkUpdate(work.id, { sourceKey: key, kind, commandSeq: seq, summary: key, details: {} }),
		/** An ended work whose session is held (bug 768). */
		async ended(kind: "completed" | "failed" | "cancelled") {
			await t.start();
			t.report(kind, 1);
			await t.turnEnds();
			deepStrictEqual([now().status, engine.held], [kind, true], "set-up: the ended work is held");
		},
		write: (text: string, extra: { id?: string; images?: string[]; reopen?: boolean } = {}) =>
			router.userMessage(work.id, { id: extra.id ?? `m${++call}`, text, images: extra.images ?? [], reopen: extra.reopen ?? false }),
		/** main calls one of its work tools. */
		main: (operation: "send" | "cancel" | "close", payload: Record<string, unknown>, key = `call-${++call}`) =>
			router.request({ operation, sourceSessionPath: mainPath, requestKey: JSON.stringify([mainPath, key]), payload: { work_id: work.id, ...payload } }),
		notes: () => store.unreadUserNotes("main").map(({ kind, commandSeq }) => [kind, commandSeq]),
		commands: () => store["listWorkCommands"](work.id).length,
		cleanup() {
			router.stop();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
	return t;
}

const withRig = (run: (t: ReturnType<typeof rig>, m: Modules) => Promise<void>) => async (m: Modules) => {
	const t = rig(m);
	try {
		await run(t, m);
		deepStrictEqual(t.errors, []);
	} finally { t.cleanup(); }
};

const refusal = (code: string, status = 409) => (error: unknown) => {
	const refused = error as { code?: string; status?: number };
	return refused.code === code && refused.status === status;
};
type Refused = { readonly extra: { readonly notes: readonly { readonly note: number; readonly text?: string; readonly kind: string }[]; readonly detail: string } };
const refused = async (call: Promise<unknown>): Promise<Refused["extra"]> => {
	let extra: Refused["extra"] | undefined;
	await rejects(call, (error) => {
		extra = (error as Refused).extra;
		return refusal("unread_user_notes")(error);
	});
	return extra!;
};

/** The real watcher on the stored record of a stopped work. */
function judged(m: Modules, t: ReturnType<typeof rig>, laterMs = 0, modelError = false) {
	const began = Date.now() + 1_000;
	const watcher = new m.watch.WorkWatcher(t.store, { requestStatus() {}, alerted() {}, changed() {}, sessionActivityAt: () => null }, m.watch.DEFAULT_WATCH, () => began);
	watcher.beginObserving();
	watcher.resume();
	if (modelError) for (const event of [{ type: "agent_start" }, { type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: "overloaded" } }, { type: "agent_settled" }]) {
		watcher.observe(t.work.id, { sessionId: SESSION, ...event } as unknown as OmoEvent);
	}
	watcher.runtime(t.work.id, false);
	watcher.childTasks(t.work.id, []);
	watcher.lifecycle(t.work.id, { state: "done", waitingOn: { children: 0, background: [] } });
	const { state, waitingFor, reason, action } = watcher.verdict(t.now(), began + laterMs);
	watcher.stop();
	return [state, waitingFor ?? null, reason, action ?? null];
}

/** Notes in the text of a prompt to main, or null when it carries none. */
function carried(text: string): { text?: string; kind: string; command_seq?: number }[] | null {
	const line = text.split("\n").find((one) => one.startsWith("ZGW_WORK_USER_NOTES "));
	return line ? JSON.parse(line.slice("ZGW_WORK_USER_NOTES ".length)).notes : null;
}
const hubWork = (t: LineRig, key = "work") => t.store.createWork({ ownerConv: "main", title: `title ${key}`, goal: "g", cwd: "/w", sessionPath: `/sessions/${key}.jsonl`,
	requestKey: key, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } }).work;
const hubMessage = (m: Modules, t: LineRig, work: WorkItem, text: string) => t.store.addUserCommand(work.id, "message", { kind: "instruct", requestKey: `user ${text}`, sourceSessionPath: work.sessionPath,
	payload: m.user.userMessagePayload({ text, images: [], ended: null, reopen: false }) });
/** main read this prompt: the engine put it into the conversation. */
const mainReads = (t: LineRig, at: number) => t.event("message_end", { message: { role: "user", content: t.wires[at]!.text, clientInputId: t.wires[at]!.id } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a message reaches a running work once, as the user's own, however often the page sends it", run: withRig(async (t) => {
		await t.start();
		const first = t.write("Why this way?", { id: "one" });
		equal(t.write("Why this way?", { id: "one" }).id, first.id);
		await t.router.dispatch(t.work.id);
		equal(t.write("Why this way?", { id: "one" }).id, first.id);
		await t.router.dispatch(t.work.id);
		const [start, ...messages] = t.engine.prompts;
		deepStrictEqual(messages.map(({ envelope, images }) => [envelope.command_seq, envelope.payload, images]), [[2, { instructions: "Why this way?", author: "user", report: "none" }, undefined]]);
		ok(messages[0]!.envelope.report_rule !== start!.envelope.report_rule, "the work is told who wrote it and when to report");
		deepStrictEqual(t.notes(), [["message", 2]], "main's note is stored once, too");
	}) },
	{ name: "a message and a stop go to the engine by themselves, and the board hears of each at once", run: withRig(async (t, m) => {
		await t.start();
		// Nothing of the start is left that would send the message as well.
		await t.quiet();
		const step = async (act: () => unknown) => {
			const before = t.told.updates;
			act();
			const told = t.told.updates - before;
			await t.quiet();
			return told;
		};
		deepStrictEqual([await step(() => t.write("Go on")), t.engine.prompts.length, t.engine.prompts.at(-1)!.envelope.payload.instructions], [1, 2, "Go on"]);
		const before = t.told.updates;
		await t.router.stopAnswer(t.work.id);
		deepStrictEqual([t.now().status, t.now().statusReason, t.told.updates > before], ["waiting", "answer_stopped", true], "it waits before the engine says that the turn ended");
		deepStrictEqual(await step(() => t.router.userStop(t.work.id, "s1")), 1);
		deepStrictEqual(t.engine.calls.filter((call) => call.startsWith("interrupt")).length, 2);
		equal(m.user.userMessageId(m.user.userMessageKey(t.work.id, "one")), "one");
	}) },
	{ name: "a work that an update cuts goes on, also right after a message, but not when the user stops it or when it has ended", run: async (m) => {
		const cases: readonly [string, (t: ReturnType<typeof rig>) => unknown, string, number][] = [
			["runs", () => {}, "running", 1], ["has a new message", (t) => t.write("Go on"), "submitted", 1],
			["is being stopped", (t) => t.router.userStop(t.work.id, "s1"), "running", 0], ["has ended", (t) => t.report("completed", 1), "completed", 0],
		];
		for (const [name, act, status, cut] of cases) await withRig(async (t) => {
			await t.start();
			act(t);
			equal(t.now().status, status, name);
			t.event("session_closed", { reason: "host_shutdown", cutByUpdate: true });
			const cuts = t.store["listWorkCommands"](t.work.id).filter(({ payload }) => (payload as { watcher?: string }).watcher === "update_cut");
			equal(cuts.length, cut, name);
			await t.router.dispatch(t.work.id);
		})(m);
	} },
	{ name: "a notice of the gateway leaves a work that waits as it is, and asks any other to go on", run: withRig(async (t) => {
		const states = (["waiting", "waiting_input", "running"] as const).map((status) => {
			t.store.observeWork(t.work.id, status, "set-up");
			t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey: `notice ${status}`, sourceSessionPath: "main", payload: { instructions: "n", notice: "merge" } });
			return t.now().status;
		});
		deepStrictEqual(states, ["waiting", "waiting_input", "submitted"]);
	}) },
	{ name: "the time of an ended work moves with a report on its own task and with another end, not with an answer", run: withRig(async (t) => {
		await t.ended("completed");
		const moves = (act: () => unknown) => {
			const was = t.now().updatedAt;
			for (const taken = Date.now(); Date.now() === taken;);
			act();
			return t.now().updatedAt !== was;
		};
		equal(moves(() => t.report("progress", 1, "late")), true);
		t.write("What came out?");
		await t.router.dispatch(t.work.id);
		equal(moves(() => t.report("progress", 2, "answer")), false);
		deepStrictEqual([moves(() => t.report("failed", 2)), t.now().status], [true, "failed"]);
	}) },
	{ name: "a gateway that stops takes neither a message nor a stop", run: withRig(async (t) => {
		await t.start();
		t.router.stop();
		throws(() => t.write("Hello"), refusal("work_router_stopped", 503));
		throws(() => t.router.userStop(t.work.id, "s1"), refusal("work_router_stopped", 503));
		deepStrictEqual([t.commands(), t.notes()], [1, []]);
	}) },
	{ name: "a work that main cancelled is held once it ended, whether or not the engine told that it read the cancel", run: withRig(async (t) => {
		await t.start();
		await t.main("cancel", { reason: "enough" });
		await t.router.dispatch(t.work.id);
		t.report("cancelled", 2);
		await t.turnEnds();
		deepStrictEqual([t.now().status, t.engine.held], ["cancelled", true]);
	}) },
	{ name: "pictures go to the engine with the message that names them, and only with that one", run: withRig(async (t) => {
		await t.start();
		t.write("Look", { images: ["a.png", "b.png"] });
		await t.router.dispatch(t.work.id);
		t.write("And now?");
		await t.router.dispatch(t.work.id);
		deepStrictEqual(t.engine.prompts.slice(1).map(({ images }) => (images as { data: string }[] | undefined)?.map(({ data }) => data)), [["a.png", "b.png"], undefined]);
		const [note] = t.store.unreadUserNotes("main").map((one) => (one.payload as { images?: string[] }).images);
		deepStrictEqual(note, ["a.png", "b.png"]);
	}) },
	{ name: "a waiting work that answers a message without a report waits again", run: withRig(async (t) => {
		await t.start();
		t.report("waiting", 1, "step 1 is done");
		await t.turnEnds();
		t.write("How long did it take?");
		await t.router.dispatch(t.work.id);
		t.turnStarts();
		equal(t.now().status, "running");
		await t.turnEnds();
		deepStrictEqual([t.now().status, t.now().statusReason], ["waiting", "step 1 is done"]);
		equal(t.store.unreportedWorkUpdates("main").length, 1, "main hears of the report only");
	}) },
	{ name: "an ended work answers a message and nothing about its end changes, also while it answers", run: async (m) => {
		for (const kind of ["completed", "failed", "cancelled"] as const) await withRig(async (t) => {
			await t.ended(kind);
			const before = t.now();
			const message = t.write("What did you change?");
			const same = () => deepStrictEqual({ ...t.now(), latestCommandSeq: 1 }, before);
			same();
			await t.router.dispatch(t.work.id);
			const { held, envelope } = t.engine.prompts.at(-1)!;
			deepStrictEqual([held, envelope.payload.ended, envelope.payload.report], [false, kind, "none"], "the hold is lifted first, or the engine keeps the message as a notice");
			// The end of an earlier turn must not hold the session before it read the message.
			t.event("agent_end");
			await t.router.dispatch(t.work.id);
			equal(t.engine.held, false, "held before the message was read");
			t.reads(message);
			t.turnStarts();
			same();
			await t.turnEnds();
			same();
			deepStrictEqual(t.engine.calls, ["interrupt:hold", "release", "interrupt:hold"], "held again after the answer");
		})(m);
	} },
	{ name: "a late report on the ended work's own command still counts after a message it only answers", run: withRig(async (t, m) => {
		await t.ended("completed");
		t.write("Thanks");
		equal(m.store.workNotice(t.store.latestWorkCommand(t.work.id)!.payload), true);
		equal(m.work.staleTerminalReport("completed", 1, t.store.workCommandsAfter(t.work.id, 1)), null, "the work is closed, so nothing says that it is not");
	}) },
	{ name: "reopening gives an ended work a new task that it reports on; on an open work it is a plain message", run: withRig(async (t) => {
		await t.ended("completed");
		t.write("Now do step 2", { reopen: true });
		deepStrictEqual([t.now().status, t.now().statusReason], ["submitted", null]);
		await t.router.dispatch(t.work.id);
		const { held, envelope } = t.engine.prompts.at(-1)!;
		deepStrictEqual([held, envelope.payload], [false, { instructions: "Now do step 2", author: "user" }]);
		t.write("One more thing", { reopen: true });
		deepStrictEqual(t.store.latestWorkCommand(t.work.id)!.payload, { instructions: "One more thing", author: "user", report: "none" });
		deepStrictEqual(t.notes(), [["reopen", 2], ["message", 3]]);
	}) },
	{ name: "each kind of command has its own report rule, and only an open work is asked to report", run: (m) => {
		const rule = (payload: unknown) => m.user.reportRuleOf(payload, "USUAL");
		const message = (over: Partial<Parameters<typeof m.user.userMessagePayload>[0]>) => m.user.userMessagePayload({ text: "x", images: [], ended: null, reopen: false, ...over });
		const [open, ended, reopened] = [rule(message({})), rule(message({ ended: "completed" })), rule(message({ reopen: true }))];
		equal(rule({ instructions: "x", report: "none" }), "USUAL", "main's own no-report instruction");
		equal(rule({ instructions: "x" }), "USUAL");
		deepStrictEqual([open.includes("USUAL"), ended.includes("USUAL"), reopened.includes("USUAL")], [false, false, true]);
		// The tool name is what the work acts on.
		deepStrictEqual([open.includes("zgw_work_report"), ended.includes("zgw_work_report")], [true, false]);
		const cut = rule({ instructions: "x", ended: "completed", watcher: "update_cut" });
		ok(ended.endsWith(cut) && cut.length < ended.length, "the gateway's own request does not say that the user wrote it");
	} },
	{ name: "a work whose folder is gone takes a message only while the engine has its session open", run: withRig(async (t) => {
		await t.start();
		await t.turnEnds();
		rmSync(t.cwd, { recursive: true });
		const first = t.write("Still there?", { id: "one" });
		await t.router.dispatch(t.work.id);
		const commands = t.commands();
		t.event("session_closed", { reason: "released" });
		throws(() => t.write("And now?"), refusal("folder_missing"));
		equal(t.write("Still there?", { id: "one" }).id, first.id, "the page asks again for the message it already sent");
		deepStrictEqual([t.commands(), t.notes().length], [commands, 1], "nothing is stored that can never be sent");
		equal(t.router.reachable(t.now()), false);
		mkdirSync(t.cwd);
		equal(t.router.reachable(t.now()), true);
	}) },
	{ name: "main's instruction, close and cancel wait until it read what the user wrote", run: async (m) => {
		for (const [operation, payload] of [["send", { instructions: "Stop now" }], ["close", { summary: "met" }], ["cancel", { reason: "enough" }]] as const) await withRig(async (t) => {
			await t.start();
			t.report("waiting", 1);
			await t.turnEnds();
			t.write("Do not stop");
			await t.router.dispatch(t.work.id);
			const commands = t.commands();
			const { notes, detail } = await refused(t.main(operation, payload));
			deepStrictEqual(notes.map(({ kind, text }) => [kind, text]), [["message", "Do not stop"]]);
			ok(detail.includes(`read_user_note ${notes[0]!.note}`), "main is told how to go on");
			deepStrictEqual([t.commands(), t.now().status, t.notes().length], [commands, "submitted", 1], "nothing was done, and the note is not read yet");
			// The user writes again before main does: the number main has does not cover that.
			t.write("Really, go on");
			await t.router.dispatch(t.work.id);
			const again = await refused(t.main(operation, { ...payload, read_user_note: notes[0]!.note }));
			deepStrictEqual(again.notes.map(({ text }) => text), ["Do not stop", "Really, go on"]);
			await t.main(operation, { ...payload, read_user_note: again.notes[1]!.note });
			deepStrictEqual(t.notes(), [], "main read both");
			equal(t.commands(), operation === "close" ? commands + 1 : commands + 2);
			equal(t.now().status === "completed", operation === "close");
		})(m);
	} },
	{ name: "a call main already made is answered from the store although the user wrote since, and a wrong number is refused", run: withRig(async (t) => {
		await t.start();
		const { command } = await t.main("send", { instructions: "Step 2" }, "first") as { command: WorkCommand };
		t.write("Wait");
		equal((await t.main("send", { instructions: "Step 2" }, "first") as { command: WorkCommand }).command.id, command.id);
		await rejects(t.main("send", { instructions: "Step 3", read_user_note: "all" }), refusal("invalid_read_user_note", 400));
		equal(t.notes().length, 1);
	}) },
	{ name: "a completed report on main's older instruction leaves a work open that the user wrote to", run: withRig(async (t) => {
		await t.start();
		const message = t.write("Do not finish yet");
		await t.router.dispatch(t.work.id);
		t.report("completed", 1);
		equal(t.now().status, "submitted");
		t.report("completed", message.seq);
		equal(t.now().status, "completed");
	}) },
	{ name: "stopping the answer holds the session and keeps the work waiting; the next message lifts the hold", run: withRig(async (t, m) => {
		await t.start();
		await t.router.stopAnswer(t.work.id);
		await t.turnEnds();
		deepStrictEqual([t.engine.calls, t.now().status, t.notes()], [["interrupt:hold"], "waiting", [["stop_answer", null]]]);
		// Neither a stall nor a breakdown, however long the user takes, and also after a notice of the gateway.
		deepStrictEqual(judged(m, t, 24 * 3_600_000), ["waiting", "instruction", "answer_stopped", null]);
		t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey: "notice", sourceSessionPath: "main", payload: { instructions: "n", notice: "merge" } });
		await t.router.dispatch(t.work.id);
		deepStrictEqual([t.engine.held, judged(m, t)[2]], [true, "answer_stopped"]);
		const next = t.write("Why did you do it this way?");
		await t.router.dispatch(t.work.id);
		deepStrictEqual([t.engine.prompts.at(-1)!.id, t.engine.prompts.at(-1)!.held], [next.id, false], "the message was lost in the held session");
		t.turnStarts();
		await t.turnEnds();
		deepStrictEqual(judged(m, t, 24 * 3_600_000), ["waiting", "instruction", "answer_stopped", null], "it answered and waits as before");
		// The stored status counts too: with an unknown work the gateway knows no state of main either.
		deepStrictEqual([t.now().status, t.now().statusReason], ["waiting", "answer_stopped"]);
		deepStrictEqual(t.store.unreportedWorkUpdates("main"), [], "main is not told of a work that the user stopped");
		equal(judged(m, t, 0, true)[2], "model_error", "an answer that failed is news");
	}) },
	{ name: "the stop of an answer ends with main's next instruction or a report of the work, and then a silent stop is news again", run: async (m) => {
		for (const how of ["instruction", "report"] as const) await withRig(async (t) => {
			await t.start();
			await t.router.stopAnswer(t.work.id);
			await t.turnEnds();
			equal(typeof t.store.standingAnswerStop(t.work.id), "string");
			if (how === "instruction") {
				const { notes } = await refused(t.main("send", { instructions: "Go on" }));
				await t.main("send", { instructions: "Go on", read_user_note: notes.at(-1)!.note });
			} else {
				t.write("Go on");
				await t.router.dispatch(t.work.id);
				t.report("progress", 1);
			}
			await t.router.dispatch(t.work.id);
			equal(t.store.standingAnswerStop(t.work.id), null);
			t.turnStarts();
			await t.turnEnds();
			equal(t.store.unreportedWorkUpdates("main").length, 1, how === "report" ? "the report itself" : "main hears that its instruction got no report");
		})(m);
	} },
	{ name: "a stop is refused when no answer is being written, and one that failed leaves no trace", run: withRig(async (t, m) => {
		await t.start();
		t.engine.holdError = new m.client.OmoCommandError("interrupt", "not_now");
		await rejects(t.router.stopAnswer(t.work.id));
		deepStrictEqual([t.notes(), t.now().status, t.store.standingAnswerStop(t.work.id)], [[], "running", null]);
		t.engine.holdError = null;
		await t.turnEnds();
		await rejects(t.router.stopAnswer(t.work.id), refusal("not_running"));
		deepStrictEqual([t.engine.calls, t.notes()], [["interrupt:hold"], []]);
	}) },
	{ name: "stopping the whole work is one user Stop of its session, and an ended work has nothing to stop", run: withRig(async (t) => {
		await t.start();
		const stop = t.router.userStop(t.work.id, "s1");
		equal(t.router.userStop(t.work.id, "s1").id, stop.id);
		await t.router.dispatch(t.work.id);
		deepStrictEqual([stop.kind, (stop.payload as { mode: string; author: string }).mode, (stop.payload as { author: string }).author, t.engine.calls, t.notes()],
			["cancel", "interrupt", "user", ["interrupt:session"], [["stop_work", 2]]]);
		t.store.recordWorkUpdate(t.work.id, { sourceKey: "end", kind: "cancelled", commandSeq: 2, summary: "stopped", details: {} });
		equal(t.router.userStop(t.work.id, "s1").id, stop.id, "the page asks again for the stop it already has");
		throws(() => t.router.userStop(t.work.id, "s2"), refusal("work_ended"));
	}) },
	{ name: "an update that cuts the answer of an ended work asks for that answer again, and only for that", run: withRig(async (t) => {
		await t.ended("completed");
		t.event("session_closed", { reason: "drain_deadline", cutByUpdate: true });
		equal(t.commands(), 1, "nothing ran");
		await t.router.dispatch(t.work.id);
		const message = t.write("What did you change?");
		await t.router.dispatch(t.work.id);
		t.reads(message);
		t.turnStarts();
		t.event("session_closed", { reason: "drain_deadline", cutByUpdate: true });
		await t.router.dispatch(t.work.id);
		const { envelope, held } = t.engine.prompts.at(-1)!;
		deepStrictEqual([envelope.command_seq, envelope.payload.ended, envelope.payload.author, held, t.now().status], [3, "completed", undefined, false, "completed"]);
		equal(t.notes().length, 1, "the gateway's own request is no news for main");
	}) },
	{ name: "a note alone wakes nobody; main's next input carries it once, and reading that input marks it read", run: async (m) => withHub(m.line, async (t) => {
		await t.ready();
		const work = hubWork(t);
		hubMessage(m, t, work, "Do not finish");
		await t.hub.notifyWorkUpdates("main");
		await turns();
		equal(t.asked.includes("send_custom_message"), false, "main was woken");
		void t.send("hello");
		await t.written(1);
		deepStrictEqual(carried(t.wires[0]!.text)?.map(({ text, kind, command_seq }) => [text, kind, command_seq]), [["Do not finish", "message", 2]]);
		ok(t.wires[0]!.text.endsWith("hello"));
		// The first input is on its way: the next one does not repeat the note, and it is not read yet.
		void t.send("second");
		await t.written(2);
		deepStrictEqual([carried(t.wires[1]!.text), t.store.unreadUserNotes("main").length], [null, 1]);
		await mainReads(t, 0);
		await turns();
		equal(t.store.unreadUserNotes("main").length, 0);
		hubMessage(m, t, work, "Something new");
		void t.send("third");
		await t.written(3);
		deepStrictEqual(carried(t.wires[2]!.text)?.map(({ text }) => text), ["Something new"]);
	}) },
	{ name: "a note goes again when main's turn ended without the input that carried it", run: async (m) => withHub(m.line, async (t) => {
		await t.ready();
		hubMessage(m, t, hubWork(t), "Do not finish");
		void t.send("hello");
		await t.written(1);
		t.store.appendEvent("main", "turn.completed", {});
		void t.send("again");
		await t.written(2);
		deepStrictEqual(carried(t.wires[1]!.text)?.map(({ text }) => text), ["Do not finish"]);
	}) },
	{ name: "the wake of a work report carries the notes too, so the report of a work the user wrote to does not come alone", run: async (m) => withHub(m.line, async (t) => {
		const sent: { updates: { work_id: string; not_closed?: unknown }[]; user_notes?: { notes: { text: string }[] } }[] = [];
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params = {}, onQueued) => {
			if (type === "send_custom_message") sent.push(JSON.parse(String(params.content)));
			return await command(type, params, onQueued);
		};
		await t.ready();
		const work = hubWork(t);
		hubMessage(m, t, work, "Do not finish");
		t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: 1, summary: "s", details: {} });
		void t.hub.notifyWorkUpdates("main");
		await turns();
		equal(sent.length, 1);
		deepStrictEqual(sent[0]!.updates.map(({ work_id, not_closed }) => [work_id, not_closed]), [[work.id, { status: "submitted", latest_command_seq: 2 }]]);
		deepStrictEqual(sent[0]!.user_notes?.notes.map(({ text }) => text), ["Do not finish"]);
	}) },
	{ name: "notes and commands outlive the gateway: a new one still has them and sends the message once", run: withRig(async (t, m) => {
		await t.start();
		t.router.stop();
		const stored = t.store.addUserCommand(t.work.id, "message", { kind: "instruct", requestKey: m.user.userMessageKey(t.work.id, "late"), sourceSessionPath: t.work.sessionPath,
			payload: m.user.userMessagePayload({ text: "Before the restart", images: [], ended: null, reopen: false }) });
		const again = new m.store.Store(t.dir);
		try {
			deepStrictEqual(again.unreadUserNotes("main").map(({ commandSeq }) => commandSeq), [stored.seq]);
			deepStrictEqual([again.securityReceipt({ kind: "work_message", requestKey: stored.requestKey }), again.securityReceipt({ kind: "work_message", requestKey: "none" })], ["sent", null]);
			deepStrictEqual(again.userMessages(t.work.id, 5).map(({ id }) => id), [stored.id]);
		} finally { again.close(); }
	}) },
	{ name: "while the gateway takes no commands, the conversation can be read and neither a message nor a stop enters", run: withRig(async (t, m) => {
		await t.start();
		let open = false, verdict: object = { state: "working", note: null, since: 0 };
		const api = new m.api.WorkChatApi({ store: t.store, work: t.router, watcher: { verdict: () => verdict as never }, board: { board: { slots: [] } as never },
			guard: { holdOrPass() {} }, checker: { runtimeOccurrences: () => [] }, home: "/home", mediaDir: t.dir, envelope: (_type, data) => JSON.stringify(data),
			admit: async (operation) => open ? operation() : Response.json({ error: "maintenance_held" }, { status: 503 }) });
		let last: { error?: string; stopped?: boolean } = {};
		const ask = async (path: string, body?: Record<string, unknown>) => {
			const url = new URL(`http://127.0.0.1/api/works/${t.work.id}/chat${path}`);
			const answer = (await api.handle(new Request(url, body && { method: "POST", body: JSON.stringify({ id: crypto.randomUUID(), ...body }) }), url))!;
			last = await answer.json() as { error?: string; stopped?: boolean };
			return [answer.status, last.error];
		};
		const asked = [["/messages", { text: "Hello" }], ["/stop", { what: "answer" }], ["/stop", { what: "work" }]] as const;
		// Bug 931: the conversation gets what its card gets, so both say the same about a work that stands still.
		equal((await ask(""))[0], 200);
		for (const reason of [{}, { waitingFor: "work" }, { stopped: true }]) {
			verdict = { state: "waiting", note: null, since: 0, ...reason };
			const frames: { work: { waitingFor?: string; stopped?: boolean } }[] = [];
			const screen = { send: (frame: string) => { frames.push(JSON.parse(frame)); } };
			api.message(screen as never, { type: "work.chat.open", data: { workId: t.work.id } });
			api.leave(screen as never);
			const { waitingFor, stopped } = frames[0]!.work;
			deepStrictEqual({ ...(waitingFor && { waitingFor }), ...(stopped && { stopped }) }, reason);
		}
		for (const [path, body] of asked) deepStrictEqual(await ask(path, body), [503, "maintenance_held"]);
		deepStrictEqual([t.commands(), t.notes(), t.engine.calls], [1, [], []]);
		open = true;
		deepStrictEqual([await ask("/stop", { what: "all" }), await ask("/stop", { what: "work", id: "one" })], [[400, "invalid_request"], [400, "invalid_request"]]);
		const bare = new URL(`http://127.0.0.1/api/works/${t.work.id}/chat/messages`);
		equal((await api.handle(new Request(bare, { method: "POST", body: "null" }), bare))!.status, 400);
		for (const [path, body] of asked) deepStrictEqual([await ask(path, body), last.stopped], [[200, undefined], path === "/stop" ? true : undefined]);
		deepStrictEqual(t.notes().map(([kind]) => kind), ["message", "stop_answer", "stop_work"]);
	}) },
	{ name: "a note shows main a bounded text and the refusal the oldest notes", run: (m) => {
		const note = (id: number, text: string) => ({ id, workId: "w", title: "t", kind: "message" as const, at: "2026-12-29T00:00:00.000Z", commandSeq: id, payload: { instructions: text, author: "user" } });
		const long = m.user.userNoteView(note(1, "a".repeat(m.user.USER_NOTE_TEXT + 1)));
		deepStrictEqual([long.text?.length, long.text_cut], [m.user.USER_NOTE_TEXT, true]);
		deepStrictEqual([m.user.userNoteView(note(1, "a".repeat(m.user.USER_NOTE_TEXT))).text_cut, m.user.userNoteView(note(1, "b")).pictures], [undefined, undefined]);
		equal(m.user.userNoteView({ ...note(1, ""), payload: { instructions: "", author: "user", images: ["a.png"] } }).pictures, 1);
		const many = Array.from({ length: m.user.USER_NOTES_PAGE + 5 }, (_, index) => note(index + 1, "x"));
		const { notes, detail } = m.user.unreadNotesRefusal(many);
		deepStrictEqual([notes.length, notes.at(-1)!.note, detail.includes(`read_user_note ${m.user.USER_NOTES_PAGE}.`)], [m.user.USER_NOTES_PAGE, m.user.USER_NOTES_PAGE, true]);
	} },
];
