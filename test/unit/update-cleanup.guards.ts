import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { CleanupItem } from "../../src/update/cleanup-items.ts";
import type { CleanupLook } from "../../src/update/cleanup-look.ts";
import { load as loadLine, type Modules as LineModules, NEVER, type Rig, turns, withRig } from "../fixtures/message-line.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests of the one cleanup notice after an update (work 3733c3bb): when main gets it, what is in it, and that it
// never comes again. They take the modules as a parameter so the mutation run can execute them against a mutated copy of src/.
// node:assert is used so a killed mutant does not fail the test.

export interface Modules extends LineModules {
	readonly cleanup: typeof import("../../src/update/cleanup.ts");
	readonly items: typeof import("../../src/update/cleanup-items.ts");
	readonly look: typeof import("../../src/update/cleanup-look.ts");
}

export const load = async (src: string): Promise<Modules> => ({ ...await loadLine(src),
	cleanup: await import(join(src, "update/cleanup.ts")), items: await import(join(src, "update/cleanup-items.ts")), look: await import(join(src, "update/cleanup-look.ts")) });

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/cleanup.ts", anchor: "start(): void {" },
	{ file: "src/update/cleanup.ts", anchor: "waiting(): boolean {" },
	{ file: "src/update/cleanup.ts", anchor: "turnEnded(answered: boolean): Promise<void> {" },
	{ file: "src/update/cleanup.ts", anchor: "private async run(): Promise<void> {" },
	{ file: "src/update/cleanup.ts", anchor: "export function cleanupFinished(" },
	{ file: "src/update/cleanup.ts", anchor: "async function searchMemory(" },
	{ file: "src/update/cleanup.ts", anchor: "async function searchFile(" },
	{ file: "src/update/cleanup.ts", anchor: "function excerpt(" },
	{ file: "src/update/cleanup.ts", anchor: "function shown(hits" },
	{ file: "src/update/cleanup-look.ts", anchor: "export function cleanupLook(" },
	{ file: "src/engine/memory.ts", anchor: "export function memoryStoreId(" },
	{ file: "src/hub.ts", anchor: "private async mainTurnEnded(owner: boolean" },
	{ file: "src/hub.ts", anchor: "async cleanupLook(): Promise<CleanupLook | null>" },
	{ file: "src/hub.ts", anchor: "async sendCleanup(notificationId: string" },
	{ file: "src/hub.ts", anchor: "if (rt.wakeStarting) return Promise.resolve();", lines: 1 },
	{ file: "src/hub.ts", anchor: "const ownerTurn = this.store.mainConsumedSource(conv)", lines: 1 },
];

const SESSION = "/sessions/main.jsonl";
const DURABLE = "native-1";
const AT = "2026-12-28T00:00:00.000Z";
const ITEMS: readonly CleanupItem[] = [
	{ id: "alpha", now: "alpha now", outdated: ["old alpha"], keep: "keep alpha", find: [/alpha/i, /old/i] },
	{ id: "beta", now: "beta now", outdated: ["old beta"], keep: "keep beta", find: [/beta/i, /old/i] },
];

interface Sent {
	readonly notification_id: string;
	readonly items: readonly { readonly id: string }[];
	readonly found: {
		readonly memory: { readonly folder: string; readonly sentences: readonly { readonly item: string; readonly at: string; readonly text: string }[]; readonly more?: number } | null;
		readonly rules: readonly { readonly file: string; readonly sentences: readonly { readonly at: string; readonly text: string }[]; readonly more?: number }[];
	};
	readonly instruction: string;
}
/** What the session holds after the notice, one entry each: an assistant's stop reason, the owner's message, a tool result or a context message. */
type Step = "stop" | "toolUse" | "error" | "aborted" | "user" | "toolResult" | `custom:${string}`;

function world(m: Modules, items: readonly CleanupItem[] = ITEMS) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-cleanup-"));
	const memory = join(dir, "memory");
	const rules = [join(dir, "rules.md"), join(dir, "AGENTS.md")];
	const store = new m.store.Store(join(dir, "data"));
	const sent: Sent[] = [];
	const state = {
		unfinished: false, busy: false, looks: 0,
		look: { items: items.map((item) => item.id), memory } as CleanupLook | null,
		/** The engine's answer to the send. */
		answer: async (_id: string): Promise<void> => {},
	};
	const write = (files: Readonly<Record<string, string>>) => {
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, name)), { recursive: true });
			writeFileSync(join(dir, name), text);
		}
	};
	/** A gateway start: a new object that knows only what the store holds. */
	const start = () => {
		const cleanup = new m.cleanup.UpdateCleanup({
			items, store, ruleFiles: rules, now: () => new Date(AT), log: (line) => { log.push(line); },
			updateUnfinished: async () => state.unfinished,
			look: async () => { state.looks++; return state.look; },
			send: async (id, content, sending) => {
				if (state.busy) return false;
				sending();
				sent.push(JSON.parse(content) as Sent);
				await state.answer(id);
				return true;
			},
		});
		cleanup.start();
		return cleanup;
	};
	const log: string[] = [];
	const record = (id: string) => JSON.parse(store.getSetting(`cleanup.${id}`) ?? "null") as Record<string, unknown> | null;
	/** Main's session: an answered owner turn, the notice, and `after`. */
	const session = (id: string, after: readonly Step[], path = SESSION) => {
		const entries: Parameters<typeof store.rebuildLedger>[3][number][] = [];
		const add = (over: Partial<typeof entries[number]>) => entries.push({ entryId: `e${entries.length}`, parentId: entries.length === 0 ? null : `e${entries.length - 1}`,
			type: "message", ts: AT, role: null, stopReason: null, customType: null, clientInputId: null, notificationId: null, text: null, data: null, ...over });
		add({ role: "user" });
		add({ role: "assistant", stopReason: "stop" });
		add({ type: "custom_message", customType: m.cleanup.CLEANUP_MESSAGE, notificationId: id });
		for (const step of after) {
			if (step === "user" || step === "toolResult") add({ role: step });
			else if (step.startsWith("custom:")) add({ type: "custom_message", customType: step.slice(7) });
			else add({ role: "assistant", stopReason: step });
		}
		store.rebuildLedger("main", path, DURABLE, entries, `e${entries.length - 1}`);
	};
	return { dir, memory, rules, store, sent, state, log, write, start, record, session,
		used: () => { store.appendEvent("main", "message.user", { text: "hello" }); },
		close: () => { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}
type World = ReturnType<typeof world>;

async function withWorld(m: Modules, run: (t: World) => Promise<void>, items?: readonly CleanupItem[]): Promise<void> {
	const t = world(m, items);
	try { await run(t); } finally { t.close(); }
}

const OLD = { "memory/system/note.md": "Do the old alpha thing.\n" };

/** The engine's history of one turn of main: the message as the gateway sent it, and how the answer ended. */
function history(t: Rig, stopReason: string, text = "answer"): void {
	t.engine.entries = () => [
		{ type: "message", id: "e0", parentId: null, timestamp: AT, message: { role: "user", content: [{ type: "text", text: t.wires[0]?.text ?? "" }], clientInputId: t.wires[0]?.id } },
		{ type: "message", id: "e1", parentId: "e0", timestamp: AT, message: { role: "assistant", content: [{ type: "text", text }], stopReason } },
		// The engine writes its own records after the answer.
		{ type: "custom", id: "e2", parentId: "e1", timestamp: AT, customType: "session-lifecycle", data: {} },
	];
}
async function ownerTurn(t: Rig, stopReason = "stop"): Promise<void> {
	const count = t.wires.length + 1;
	await t.send("hello");
	await t.written(count);
	history(t, stopReason);
	await t.event("agent_start");
	await t.event("message_end", { message: { role: "user", content: [{ type: "text", text: "hello" }], clientInputId: t.wires.at(-1)!.id } });
	await t.event("agent_settled");
	await turns();
}
/** Records what the gateway sends as a context message; `answer` is the engine's answer to it. */
function notices(t: Rig, answer: () => Promise<unknown> = async () => ({})): Record<string, unknown>[] {
	const seen: Record<string, unknown>[] = [];
	const command = t.engine.command;
	t.engine.command = async (type, params = {}, onQueued) => {
		if (type !== "send_custom_message") return command(type, params, onQueued);
		seen.push(params);
		return answer();
	};
	return seen;
}
function workReport(t: Rig): void {
	const { work, command } = t.store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
		requestKey: "start", sourceSessionPath: SESSION, payload: { instructions: "go" } });
	t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-new-installation-records-every-item-at-its-first-start-and-gets-no-notice", run: (m) => withWorld(m, async (t) => {
		t.write(OLD);
		const cleanup = t.start();
		for (const id of ["alpha", "beta"]) deepStrictEqual(t.record(id), { state: "done", result: "new_install", at: AT });
		strictEqual(cleanup.waiting(), false);
		t.used();
		await cleanup.turnEnded(true);
		await t.start().turnEnded(true);
		deepStrictEqual([t.sent, t.state.looks], [[], 0]);
	}) },
	{ name: "a-start-of-a-used-installation-records-nothing-and-keeps-what-is-recorded", run: (m) => withWorld(m, async (t) => {
		const earlier = { state: "done", result: "finished", at: "earlier" };
		t.store.setSetting("cleanup.alpha", JSON.stringify(earlier));
		t.start();
		deepStrictEqual([t.record("alpha"), t.record("beta")?.result], [earlier, "new_install"], "a start changes no record");
		t.store.deleteSetting("cleanup.beta");
		t.used();
		strictEqual(t.start().waiting(), true);
		strictEqual(t.record("beta"), null, "a version with a new item: it waits");
	}) },
	{ name: "nothing-outdated-ends-the-items-without-waking-main", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write({ "memory/system/note.md": "Do the new alpha thing.\nAn old thing.\n", "rules.md": "<!-- old alpha -->\n1. fine\n" });
		const cleanup = t.start();
		await cleanup.turnEnded(true);
		for (const id of ["alpha", "beta"]) deepStrictEqual(t.record(id), { state: "done", result: "nothing_found", at: AT });
		deepStrictEqual([t.sent, cleanup.waiting(), t.state.looks], [[], false, 1]);
		deepStrictEqual(t.log, ["update cleanup: alpha nothing_found", "update cleanup: beta nothing_found"]);
		t.write(OLD);
		await t.start().turnEnded(true);
		deepStrictEqual(t.sent, [], "a later memory with these words brings no notice");
	}) },
	{ name: "main-gets-one-message-with-the-items-the-sentences-and-where-they-are", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write({
			"memory/notes/b.md": "# Title\nFirst sentence. The OLD alpha one! Last sentence.\n",
			"memory/system/z.md": "old beta and old alpha\n",
			"memory/notes/2026-12-01-old.md": "old alpha that day\n", "memory/notes/rules-2026-12-15.md": "keep the old alpha\n",
			"memory/.git/x.md": "old alpha\n", "memory/notes/.hidden.md": "old alpha\n", "memory/notes/list.txt": "old alpha\n",
			"rules.md": "<!-- old alpha\nold alpha -->\nold beta rule\n",
		});
		await t.start().turnEnded(true);
		strictEqual(t.sent.length, 1);
		const [message] = t.sent as [Sent];
		match(message.notification_id, /^[0-9a-f-]{36}$/);
		deepStrictEqual(message, {
			notification_id: message.notification_id,
			items: ITEMS.map(({ id, now, outdated, keep }) => ({ id, now, outdated, keep })),
			found: {
				memory: { folder: t.memory, sentences: [
					{ item: "alpha", at: `${join("system", "z.md")}:1`, text: "old beta and old alpha" },
					{ item: "beta", at: `${join("system", "z.md")}:1`, text: "old beta and old alpha" },
					{ item: "alpha", at: `${join("notes", "b.md")}:2`, text: "The OLD alpha one!" },
					{ item: "alpha", at: `${join("notes", "rules-2026-12-15.md")}:1`, text: "keep the old alpha" },
				] },
				rules: [{ file: t.rules[0], sentences: [{ item: "beta", at: "3", text: "old beta rule" }] }],
			},
			instruction: m.cleanup.CLEANUP_INSTRUCTION,
		});
		for (const id of ["alpha", "beta"]) deepStrictEqual(t.record(id), { state: "sent", sends: 1, notification_id: message.notification_id, at: AT });
	}) },
	{ name: "only-the-items-that-are-found-go-out-and-the-others-are-done", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write({ "AGENTS.md": "the old beta way\n" });
		await t.start().turnEnded(true);
		deepStrictEqual(t.sent.map((message) => [message.items.map((item) => item.id), message.found.memory, message.found.rules.map((rule) => rule.file)]), [[["beta"], null, [t.rules[1]]]]);
		deepStrictEqual([t.record("alpha")?.result, t.record("beta")?.state], ["nothing_found", "sent"]);
	}) },
	{ name: "the-notice-waits-for-an-answer-to-the-owner", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write(OLD);
		const cleanup = t.start();
		await cleanup.turnEnded(false);
		deepStrictEqual([t.sent, t.state.looks, t.record("alpha")], [[], 0, null]);
		await cleanup.turnEnded(true);
		strictEqual(t.sent.length, 1);
	}) },
	{ name: "an-update-that-may-still-be-rolled-back-sends-and-records-nothing", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write(OLD);
		t.state.unfinished = true;
		const cleanup = t.start();
		await cleanup.turnEnded(true);
		deepStrictEqual([t.sent, t.state.looks, t.record("alpha"), t.record("beta")], [[], 0, null, null]);
		t.state.unfinished = false;
		await cleanup.turnEnded(false);
		strictEqual(t.sent.length, 1, "main answered on the new version already; the next end of a turn is enough");
	}) },
	{ name: "a-session-that-does-not-know-an-item-leaves-it-waiting", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write({ "memory/system/note.md": "old alpha\nold beta\n" });
		const cleanup = t.start();
		t.state.look = null;
		await cleanup.turnEnded(true);
		deepStrictEqual([t.sent, t.record("alpha"), t.record("beta")], [[], null, null]);
		t.state.look = { items: ["alpha"], memory: t.memory };
		await cleanup.turnEnded(false);
		deepStrictEqual(t.sent.map((message) => message.items.map((item) => item.id)), [["alpha"]]);
		deepStrictEqual([t.record("beta"), cleanup.waiting()], [null, true]);
	}) },
	{ name: "a-busy-main-gets-the-notice-after-its-next-turn", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write(OLD);
		const cleanup = t.start();
		t.state.busy = true;
		await cleanup.turnEnded(true);
		deepStrictEqual([t.sent, t.record("alpha")], [[], null], "nothing left, so nothing is recorded as sent");
		t.state.busy = false;
		await cleanup.turnEnded(false);
		strictEqual(t.sent.length, 1);
	}) },
	{ name: "a-finished-notice-never-comes-again", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write(OLD);
		const cleanup = t.start();
		await cleanup.turnEnded(true);
		t.session(t.sent[0]!.notification_id, ["toolUse", "toolResult", "stop"]);
		strictEqual(cleanup.waiting(), true);
		await cleanup.turnEnded(false);
		deepStrictEqual([t.record("alpha"), cleanup.waiting()], [{ state: "done", result: "finished", at: AT }, false]);
		await cleanup.turnEnded(true);
		await t.start().turnEnded(true);
		strictEqual(t.sent.length, 1);
	}) },
	{ name: "the-end-of-the-notices-turn-counts-also-when-the-engine-answers-the-send-after-it", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write(OLD);
		const cleanup = t.start();
		let end: Promise<void> | undefined;
		t.state.answer = async (id) => {
			t.session(id, ["stop"]);
			end = cleanup.turnEnded(false);
		};
		await cleanup.turnEnded(true);
		await end;
		strictEqual(t.record("alpha")?.result, "finished");
	}) },
	{ name: "an-interrupted-notice-comes-once-more-after-the-next-answer-and-then-never", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write(OLD);
		const cleanup = t.start();
		await cleanup.turnEnded(true);
		t.session(t.sent[0]!.notification_id, ["error"]);
		await cleanup.turnEnded(false);
		strictEqual(t.sent.length, 1, "not before main can answer again");
		t.session(t.sent[0]!.notification_id, ["error", "user", "stop"]);
		await cleanup.turnEnded(true);
		strictEqual(t.sent.length, 2);
		deepStrictEqual([t.record("alpha")?.sends, t.record("alpha")?.notification_id], [2, t.sent[1]!.notification_id]);
		t.session(t.sent[1]!.notification_id, ["aborted"]);
		await cleanup.turnEnded(false);
		strictEqual(t.record("alpha")?.state, "sent");
		await cleanup.turnEnded(true);
		deepStrictEqual([t.sent.length, t.record("alpha")], [2, { state: "done", result: "interrupted", at: AT }]);
	}) },
	{ name: "a-restart-in-the-middle-of-the-notice-brings-it-once-more-and-only-for-what-is-left", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write({ "memory/system/note.md": "old alpha\n", "rules.md": "old beta\n" });
		await t.start().turnEnded(true);
		t.session(t.sent[0]!.notification_id, ["toolUse", "toolResult", "user", "stop"]);
		t.write({ "memory/system/note.md": "tidy\n" });
		await t.start().turnEnded(true);
		deepStrictEqual(t.sent.map((message) => message.items.map((item) => item.id)), [["alpha", "beta"], ["beta"]]);
		strictEqual(t.record("alpha")?.result, "nothing_found");
	}) },
	{ name: "the-notice-is-finished-only-by-a-normal-answer-of-its-own-run", run: (m) => withWorld(m, async (t) => {
		const cases: readonly (readonly [readonly Step[], boolean])[] = [
			[["stop"], true],
			[["toolUse", "toolResult", "toolUse", "toolResult", "stop"], true],
			[["error", "stop"], true],
			[["custom:omo-memory.notice", "stop"], true],
			[["toolUse", "custom:omo-memory.notice", "stop"], true],
			[[], false],
			[["toolUse"], false],
			[["error"], false],
			[["error", "user", "stop"], false],
			[["error", "custom:omo-goal.continuation", "stop"], false],
			[["user", "stop"], false],
			[["toolUse", "toolResult", "user", "stop"], false],
			[["custom:zgw.work_update", "stop"], false],
			[["toolUse", "custom:zigmini.cache-warm", "stop"], false],
		];
		strictEqual(m.cleanup.cleanupFinished(t.store, "n1"), false, "main has no history yet");
		for (const [after, finished] of cases) {
			t.session("n1", after);
			strictEqual(m.cleanup.cleanupFinished(t.store, "n1"), finished, after.join(" ") || "nothing");
		}
		t.session("n1", ["stop"]);
		strictEqual(m.cleanup.cleanupFinished(t.store, "n2"), false, "another notice");
		t.session("n3", ["stop"], "/sessions/next.jsonl");
		strictEqual(m.cleanup.cleanupFinished(t.store, "n1"), false, "main has another session now");
	}) },
	{ name: "without-memories-only-the-rule-files-are-searched", run: (m) => withWorld(m, async (t) => {
		t.used();
		t.write({ ...OLD, "rules.md": "old alpha\n" });
		// Windows has no mode bits, and root writes anywhere.
		const readOnly = process.platform !== "win32" && process.getuid?.() !== 0;
		if (readOnly) chmodSync(t.memory, 0o500);
		try {
			for (const memory of [null, join(t.dir, "none"), ...(readOnly ? [t.memory] : [])]) {
				t.store.deleteSetting("cleanup.alpha");
				t.state.look = { items: ["alpha"], memory };
				await t.start().turnEnded(true);
				strictEqual(t.sent.at(-1)?.found.memory, null);
				strictEqual(t.sent.at(-1)?.found.rules.length, 1);
			}
			strictEqual(t.sent.length, readOnly ? 3 : 2);
		} finally {
			chmodSync(t.memory, 0o700);
		}
	}, [ITEMS[0]!]) },
	{ name: "many-or-long-sentences-are-cut-and-counted", run: (m) => withWorld(m, async (t) => {
		t.used();
		const long = (before: number, after: number) => `${"x".repeat(before)} alpha old ${"y".repeat(after)}`;
		t.write({ "memory/system/many.md": `${"old alpha\n".repeat(39)}`, "memory/notes/more.md": "old alpha\n".repeat(3),
			"rules.md": "old alpha\n".repeat(40), "AGENTS.md": [long(0, 249), long(0, 250), long(400, 400), long(400, 0), long(0, 400), long(130, 400)].join("\n") });
		await t.start().turnEnded(true);
		const { memory, rules } = t.sent[0]!.found;
		deepStrictEqual([memory?.sentences.length, memory?.more, memory?.sentences.at(-1)?.at], [40, 2, `${join("notes", "more.md")}:1`]);
		deepStrictEqual([rules[0]?.sentences.length, rules[0]?.more], [40, undefined]);
		const texts = rules[1]!.sentences.map((sentence) => sentence.text);
		deepStrictEqual(texts.map((text) => [text.length, text.startsWith("…"), text.endsWith("…")]), [[259, false, false], [260, false, false], [262, true, true], [261, true, false],
			[261, false, true], [262, true, true]]);
		for (const text of texts) ok(text.includes("alpha old"), text);
		strictEqual(texts[2]!.indexOf("alpha"), 131, "the word is in the middle");
	}, [ITEMS[0]!]) },
	{ name: "a-file-that-cannot-be-read-is-logged-and-the-item-waits", run: (m) => withWorld(m, async (t) => {
		t.used();
		mkdirSync(t.rules[0]!);
		await t.start().turnEnded(true);
		deepStrictEqual([t.sent, t.record("alpha")], [[], null]);
		match(t.log.join("\n"), /^update cleanup: .*EISDIR/);
	}) },
	{ name: "the-work-watch-item-finds-the-replaced-habits-and-not-the-monitors-that-stay", run: ({ items }) => {
		const { find } = items.CLEANUP_ITEMS.find((item) => item.id === "work-watch")!;
		const found = (sentence: string) => find.every((pattern) => pattern.test(sentence));
		for (const sentence of [
			"작업의 세션 기록이 30분 넘게 바뀌지 않으면 main을 깨우는 감시를 직접 건다.",
			"약속한 시각에 작업을 확인하려고 감시를 띄운다.",
			"main은 기록이 30분 조용하면 알리는 감시를 직접 겁니다.",
			"작업을 맡기면 모니터를 걸고 기다린다.",
			"Always arm a monitor when you start a long work.",
			"Watch every work and wake up when its record is quiet for 30 minutes.",
			"Until told otherwise, main keeps a watchdog on each long run.",
			"Set a monitor to look at the work at the promised time.",
		]) ok(found(sentence), sentence);
		for (const sentence of [
			"PR이 머지되면 알리는 감시를 건다.",
			"로그인이 끝나는지 30초마다 감시한다.",
			"새 테스트의 20%는 뮤테이션 감시로 만든다.",
			"작업이 멈추면 사용자에게 알린다.",
			"Watch the pipeline every minute.",
			"The network keeps working after a restart.",
		]) ok(!found(sentence), sentence);
	} },
	{ name: "the-goal-monitor-item-finds-a-monitor-that-is-kept-for-the-goal-or-the-cache", run: ({ items }) => {
		const { find } = items.CLEANUP_ITEMS.find((item) => item.id === "goal-monitor")!;
		const found = (sentence: string) => find.every((pattern) => pattern.test(sentence));
		for (const sentence of [
			"목표 기능이 자주 깨우면 감시를 하나 남겨 둔다.",
			"감시가 하나도 없으면 목표 때문에 10초 만에 깨어난다.",
			"캐시가 식지 않게 270초마다 울리는 감시를 띄운다.",
			"Keep one monitor running so the goal does not continue every 10 seconds.",
			"Leave one monitor running while a goal is open.",
			"A monitor every 4 minutes keeps the cache warm.",
		]) ok(found(sentence), sentence);
		for (const sentence of [
			"목표를 만들 때는 끝나는 조건을 한 문장으로 적는다.",
			"작업의 기록이 30분 조용하면 깨우는 감시를 건다.",
			"Close a goal as soon as it is done.",
			"Set a monitor that tells when the pull request is merged.",
		]) ok(!found(sentence), sentence);
	} },
	{ name: "main-says-where-the-engine-keeps-its-memories", run: ({ look, items }) => {
		const mark = (id: string, edge: string) => `<!-- senpi-memory:${id}:${edge} -->`;
		const prompt = `You are main.\n\n${mark("home-1a2b", "begin")}\nmy memory\n${mark("home-1a2b", "end")}\n\nrules`;
		const ids = items.CLEANUP_ITEMS.map((item) => item.id);
		const folder = join(tmpdir(), "memory-root");
		deepStrictEqual(look.cleanupLook(prompt, { OMO_MEMORY_HOME: folder }), { items: ids, memory: join(folder, "agents", "home-1a2b", "repo") });
		for (const none of ["", "You are main.", `the text ${mark("x", "begin")} in a sentence\n${mark("x", "end")}`, mark("x", "begin"), `${mark("x", "begin")}\n${mark("y", "end")}`]) {
			deepStrictEqual(look.cleanupLook(none, { OMO_MEMORY_HOME: folder }), { items: ids, memory: null }, none);
		}
		strictEqual(look.cleanupLook(prompt, {}).memory, null, "no home, no folder");
	} },
	{ name: "the-end-of-a-turn-says-whether-the-owner-got-an-answer", run: async (m) => {
		const ended: boolean[] = [];
		let waiting = true;
		await withRig(m, async (t) => {
			await t.ready();
			await ownerTurn(t);
			deepStrictEqual(ended.splice(0), [true]);
			await t.event("agent_start");
			await t.event("agent_settled");
			await turns();
			deepStrictEqual(ended.splice(0), [false], "a turn the owner did not start");
			waiting = false;
			const asked = t.asked.filter((type) => type === "get_entries").length;
			await t.event("agent_start");
			await t.event("agent_settled");
			await turns();
			deepStrictEqual([ended, t.asked.filter((type) => type === "get_entries").length], [[], asked], "nothing waits: main's history is not read for it");
		}, { cleanup: { waiting: () => waiting, turnEnded: async (answered: boolean) => { ended.push(answered); } } });
		waiting = true;
		for (const stopReason of ["error", "aborted"]) await withRig(m, async (t) => {
			await t.ready();
			await ownerTurn(t, stopReason);
			deepStrictEqual(ended.splice(0), [false], stopReason);
		}, { cleanup: { waiting: () => true, turnEnded: async (answered: boolean) => { ended.push(answered); } } });
	} },
	{ name: "the-notice-is-a-hidden-message-that-starts-a-turn-of-main", run: (m) => withRig(m, async (t) => {
		const seen = notices(t);
		let recorded = 0;
		await t.ready();
		strictEqual(await t.hub.sendCleanup("n1", "text", () => { recorded++; }), false, "main has no open session yet");
		await ownerTurn(t);
		strictEqual(await t.hub.sendCleanup("n1", "text", () => { strictEqual(seen.length, 0, "recorded before it leaves"); recorded++; }), true);
		deepStrictEqual(seen, [{ sessionId: "rpc-1", customType: "zgw.update_cleanup", display: false, triggerTurn: true, deliverAs: "followUp",
			details: { notification_id: "n1" }, content: "text" }]);
		strictEqual(recorded, 1);
	}) },
	{ name: "a-busy-main-gets-no-notice", run: async (m) => {
		const busy: Readonly<Record<string, (t: Rig) => Promise<unknown>>> = {
			"a turn runs": (t) => t.event("agent_start"),
			"a message of the owner is on its way": async (t) => { t.engine.reply = () => ({ answer: NEVER }); void t.send("next"); await t.written(2); },
			"a work report wakes main": async (t) => { workReport(t); void t.hub.notifyWorkUpdates("main"); await turns(); },
			"the engine is gone": async (t) => { void t.hub.onOmoStatus("disconnected"); await turns(); },
			"a forced new session waits": async (t) => { t.engine.extension = () => NEVER; t.hub.requestForcedRotation("main"); await turns(); },
			"main changes its session": async (t) => { t.engine.extension = () => NEVER; void t.hub.rotateSession("main", "manual"); await turns(); },
			"the close of a session is not confirmed": async (t) => { t.store.appendEvent("main", "session.close.unknown", { sessionPath: t.engine.path, sessionId: "rpc-1", message: "lost" }); },
			"maintenance": async (t) => { Object.assign(t.hub, { maintenanceId: "m1" }); },
		};
		for (const [name, begin] of Object.entries(busy)) await withRig(m, async (t) => {
			await t.ready();
			await ownerTurn(t);
			const seen = notices(t, () => NEVER);
			await begin(t);
			const before = seen.length;
			let recorded = false;
			strictEqual(await Promise.race([t.hub.sendCleanup("n1", "text", () => { recorded = true; }), turns().then(() => "sent")]), false, name);
			deepStrictEqual([seen.length - before, recorded], [0, false], name);
		});
	} },
	{ name: "an-open-card-does-not-hold-the-notice", run: (m) => withRig(m, async (t) => {
		await t.ready();
		await ownerTurn(t);
		const seen = notices(t);
		await t.event("extension_ui_request", { id: "card-1", method: "input", title: "Which one?" });
		strictEqual(await t.hub.sendCleanup("n1", "text", () => {}), true);
		strictEqual(seen.length, 1);
	}) },
	{ name: "a-work-report-and-a-message-wait-while-the-turn-of-the-notice-starts", run: (m) => withRig(m, async (t) => {
		await t.ready();
		await ownerTurn(t);
		const answered = Promise.withResolvers<void>();
		const seen = notices(t, () => answered.promise);
		const sent = t.hub.sendCleanup("n1", "text", () => {});
		workReport(t);
		await t.hub.notifyWorkUpdates("main");
		void t.send("next");
		await turns();
		deepStrictEqual([seen.map((params) => params.customType), t.wires.length], [["zgw.update_cleanup"], 1], "the engine must not start two turns at once");
		await t.event("agent_start");
		await turns();
		strictEqual(t.wires.length, 2, "the turn runs, so the message goes into it");
		answered.resolve();
		strictEqual(await sent, true);
	}) },
	{ name: "a-notice-the-engine-refuses-frees-the-line-again", run: (m) => withRig(m, async (t) => {
		await t.ready();
		await ownerTurn(t);
		const refused = Promise.withResolvers<void>();
		notices(t, () => refused.promise);
		const sent = t.hub.sendCleanup("n1", "text", () => {});
		void t.send("next");
		await turns();
		strictEqual(t.wires.length, 1);
		refused.reject(new Error("refused"));
		await rejects(sent, /refused/);
		await t.written(2);
	}) },
	{ name: "the-look-asks-mains-open-session-and-an-old-one-gives-nothing", run: (m) => withRig(m, async (t) => {
		const asked: string[] = [];
		t.engine.extension = async (name) => { asked.push(name); return { items: ["alpha"], memory: null }; };
		await t.ready();
		strictEqual(await t.hub.cleanupLook(), null, "no open session");
		await ownerTurn(t);
		asked.length = 0;
		deepStrictEqual(await t.hub.cleanupLook(), { items: ["alpha"], memory: null });
		deepStrictEqual(asked, ["zgw.cleanup_look"]);
		t.engine.extension = async () => { throw new Error("no handler"); };
		strictEqual(await t.hub.cleanupLook(), null, "the extension of an older version");
		t.engine.extension = async () => ({ items: ["alpha"], memory: null });
		void t.hub.onOmoStatus("disconnected");
		strictEqual(await t.hub.cleanupLook(), null);
	}) },
];
