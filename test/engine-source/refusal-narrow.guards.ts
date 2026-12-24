import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Engine, sessionEngine } from "../fixtures/engine-source-session.ts";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The refusal-narrow patch. The engine leaves a turn that a provider refused out of every later request, and a turn starts at a
// user message only, so an hour of work that notices and wake-ups continued was forgotten at once. With the patch a first refusal
// leaves out only what was added after the last accepted response of the turn, a second one in a row the whole turn, and a short
// notice stands where content was left out. The guards build stored sessions with the real session manager and read what the next
// request or summary would carry; the last ones run a real session on a scripted model.
const NAME = "refusal-narrow";
const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core";

type Fields = Record<string, unknown>;
type Part = { readonly type: string; readonly text?: string; readonly id?: string };
interface Message { readonly role: string; readonly content: string | readonly Part[]; readonly toolCallId?: string }
interface Entry { readonly id: string; readonly type: string }
interface Manager {
	appendOwnedMessage(message: Fields): string;
	appendCustomMessageEntry(customType: string, content: string, display: boolean): string;
	appendContextEdit(targetId: string, replacement: { content: unknown } | null): string;
	appendCompaction(summary: string, firstKeptEntryId: string, tokensBefore: number): string;
	buildSessionContext(): Promise<{ readonly messages: readonly Message[] }>;
	getBranch(): Promise<Entry[]>;
	getBranchStructure(): Entry[];
	getEntries(): Promise<Entry[]>;
	getLeafId(): string | null;
	getSessionFile(): string | undefined;
	dispose(): void;
}
interface Preparation { readonly messagesToSummarize: readonly Message[]; readonly turnPrefixMessages: readonly Message[] }
interface Streak {
	refused(turn: { model: string; input: string; inputId?: string; partial?: boolean; at: string }): string;
	readonly blocked: { readonly refusals: number } | undefined;
}
export interface Modules {
	readonly engine: Engine;
	readonly create: (cwd: string, dir: string) => Manager;
	readonly open: (file: string) => Manager;
	readonly project: (entries: readonly Entry[], leafId: string | null) => { readonly messages: readonly Message[] };
	readonly convert: (messages: readonly Message[]) => Message[];
	readonly compaction: (entries: readonly Entry[], settings: Fields) => Preparation | undefined;
	readonly branch: (entries: readonly Entry[]) => { readonly messages: readonly Message[] };
	readonly streak: () => Streak;
	/** The engine's own notice; undefined on the engine without the patch. */
	readonly notice: string | undefined;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const engine = await sessionEngine(source);
	const at = async (path: string): Promise<Record<string, unknown>> => await import(join(source.tree, CORE, path));
	const sessions = await at("session-manager.ts");
	const manager = sessions.SessionManager as { create(cwd: string, dir: string): Manager; open(file: string): Manager };
	const { PolicyRefusalStreak } = await at("policy-refusal-streak.ts") as { PolicyRefusalStreak: new () => Streak };
	const { refusalNotice } = await at("policy-refusal-exchange.ts") as { refusalNotice?: (timestamp: number) => Message };
	const notice = refusalNotice?.(0);
	return {
		engine,
		create: (cwd, dir) => manager.create(cwd, dir),
		open: (file) => manager.open(file),
		project: sessions.buildSessionProjection as Modules["project"],
		convert: (await at("messages.ts")).convertToLlm as Modules["convert"],
		compaction: (await at("compaction/compaction.ts")).prepareCompaction as Modules["compaction"],
		branch: (await at("compaction/branch-summarization.ts")).prepareBranchEntries as Modules["branch"],
		streak: () => new PolicyRefusalStreak(),
		notice: notice === undefined ? undefined : textOf(notice),
	};
}

function textOf(message: Message): string {
	return typeof message.content === "string" ? message.content : message.content.map((part) => part.text ?? "").join("");
}

/** What a refused request carried; no later request or summary may hold it. */
const FLAGGED = "FLAGGED";
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (content: readonly Fields[], stopReason: string, extra: Fields = {}): Fields => ({ role: "assistant", content,
	api: "openai-completions", provider: "openai", model: "gpt-x", usage, stopReason, timestamp: 0, ...extra });
const REFUSED = { errorMessage: "Cyber safeguards flagged this message. (invalid_request)" };
const toolCalls = (ids: readonly string[]): Fields[] => ids.map((id) => ({ type: "toolCall", id, name: "read", arguments: { path: "a" } }));

/** One stored entry: its kind, then its text or the ids of its tool calls. */
type Step =
	| readonly ["user" | "wake" | "answer", string]
	| readonly ["call" | "refusedCall", ...string[]]
	| readonly ["result", string, string]
	| readonly ["refused"] | readonly ["failed"];

function add(manager: Manager, step: Step): string {
	const say = (message: Fields) => manager.appendOwnedMessage(message);
	switch (step[0]) {
		case "user": return say({ role: "user", content: step[1], timestamp: 0 });
		// A notice or a wake-up continues the turn: it is stored as a custom message, not as a user message.
		case "wake": return manager.appendCustomMessageEntry("guard-wake", step[1], false);
		case "answer": return say(assistant([{ type: "text", text: step[1] }], "stop"));
		case "call": return say(assistant(toolCalls(step.slice(1)), "toolUse"));
		case "refusedCall": return say(assistant(toolCalls(step.slice(1)), "toolUse", { stopDetails: { type: "refusal" } }));
		case "result": return say({ role: "toolResult", toolCallId: step[1], toolName: "read", content: [{ type: "text", text: step[2] }],
			details: { userWords: step[2].includes(FLAGGED) ? [{ label: "words", text: `${FLAGGED} words` }] : [] }, isError: false, timestamp: 0 });
		case "refused": return say(assistant([], "error", REFUSED));
		case "failed": return say(assistant([], "error", { errorMessage: "overloaded_error" }));
	}
}
const addAll = (manager: Manager, steps: readonly Step[]): string[] => steps.map((step) => add(manager, step));

/** Every call has its result right behind it, and every result its call. */
function assertPaired(messages: readonly Message[]): void {
	let open: string[] = [];
	for (const message of messages) {
		if (message.role === "toolResult") {
			ok(open.includes(message.toolCallId!), `result ${message.toolCallId} has no call`);
			open = open.filter((id) => id !== message.toolCallId);
			continue;
		}
		deepStrictEqual(open, [], "a call has no result");
		if (message.role === "assistant" && typeof message.content !== "string")
			open = message.content.flatMap((part) => part.type === "toolCall" ? [part.id!] : []);
	}
	deepStrictEqual(open, [], "a call has no result");
}

/** Messages in short: role and text, NOTICE for the engine's notice, EMPTY for a result whose text is not the tool's. */
function short(m: Modules, messages: readonly Message[]): string[] {
	return messages.map((message) => {
		const text = textOf(message);
		const shown = text === m.notice ? "NOTICE" : text.includes("SUMMARY") ? "SUMMARY" : text;
		if (message.role === "toolResult") return `${message.toolCallId}:${shown === "NOTICE" || shown.startsWith("output") ? shown : "EMPTY"}`;
		const ids = typeof message.content === "string" ? [] : message.content.flatMap((part) => part.type === "toolCall" ? [part.id] : []);
		return `${message.role}:${shown}${ids.length > 0 ? `[${ids.join(" ")}]` : ""}`;
	});
}

/** What the next request would carry. */
async function sent(m: Modules, manager: Manager): Promise<string[]> {
	const messages = m.convert((await manager.buildSessionContext()).messages);
	assertPaired(messages);
	return short(m, messages);
}

async function session(m: Modules, run: (manager: Manager, reopen: () => Manager) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-refusal-"));
	const managers = [m.create(dir, join(dir, "sessions"))];
	try {
		await run(managers[0]!, () => {
			const file = managers[0]!.getSessionFile();
			if (file === undefined) throw new Error("guard_session_file_missing");
			managers.push(m.open(file));
			return managers.at(-1)!;
		});
	} finally {
		for (const manager of managers) manager.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Builds a session of `steps` and compares what the next request would carry. */
const carries = (m: Modules, steps: readonly Step[], expected: readonly string[]) => session(m, async (manager) => {
	addAll(manager, steps);
	deepStrictEqual(await sent(m, manager), expected);
});

const OLD: readonly Step[] = [["user", "old"], ["answer", "old answer"]];
const OLD_SENT = ["user:old", "assistant:old answer"];
/** A turn whose last request carried the refused result. */
const WORK: readonly Step[] = [["user", "work"], ["call", "c1"], ["result", "c1", "output one"], ["call", "c2"], ["result", "c2", `output ${FLAGGED}`], ["refused"]];
const WORK_SENT = ["user:work", "assistant:[c1]", "c1:output one", "assistant:[c2]", "c2:NOTICE"];
/** A turn that a wake-up continued with refused content. */
const WOKEN: readonly Step[] = [["user", "work"], ["call", "c1"], ["result", "c1", "output one"], ["answer", "step"], ["wake", FLAGGED], ["refused"]];
const NEXT: readonly Step[] = [["user", "next"], ["answer", "fine"]];

/** The messages of a request without the working folder and date, which the engine puts in front of a user message's own text. */
const withoutEnvironment = (messages: readonly Message[]): Message[] => messages.map((message) => typeof message.content === "string" ? message :
	{ ...message, content: message.content.filter((part) => part.text?.startsWith("<environment_context>") !== true) });

/** Wakes a real session after an answered prompt; answers the refusals its hold names after each wake. */
async function wakes(m: Modules, count: number): Promise<{ blocked: (number | undefined)[]; requests: string[][] }> {
	const { session: live, faux, close } = await m.engine.open({ models: [{ id: "fake-1" }], modelId: "fake-1" });
	const woken = live as unknown as {
		sendCustomMessage(message: Fields, options: Fields): Promise<void>;
		readonly blockedByHistory: { readonly refusals: number } | undefined;
	};
	try {
		faux.setResponses([m.engine.say("one"), ...Array.from({ length: count }, () => m.engine.say("", { stopReason: "error", ...REFUSED }))]);
		await live.prompt("work");
		const blocked: (number | undefined)[] = [];
		for (let index = 0; index < count; index++) {
			await woken.sendCustomMessage({ customType: "guard-wake", content: "wake", display: false }, { triggerTurn: true });
			await live.waitForSettledSessionWork();
			blocked.push(woken.blockedByHistory?.refusals);
		}
		return { blocked, requests: faux.getCallLog().map((call) => short(m, withoutEnvironment(call.context.messages as readonly Message[]))) };
	} finally {
		await close();
	}
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a first refusal leaves out only what was added after the last accepted response", async run(m) {
		await carries(m, [...OLD, ...WORK], [...OLD_SENT, ...WORK_SENT]);
		// A failed request in between is no accepted response.
		await carries(m, [["user", "work"], ["answer", "one"], ["wake", FLAGGED], ["failed"], ["refused"]], ["user:work", "assistant:one", "user:NOTICE"]);
		// Nothing was accepted in the turn yet: its user message is what was added.
		await carries(m, [...OLD, ["user", FLAGGED], ["refused"]], [...OLD_SENT, "user:NOTICE"]);
	} },
	{ name: "a second refusal in a row leaves out the whole turn, with one notice", async run(m) {
		await carries(m, [...OLD, ...WORK, ["user", `again ${FLAGGED}`], ["refused"]], [...OLD_SENT, "user:NOTICE"]);
		await carries(m, [...OLD, ...WORK, ["wake", FLAGGED], ["refused"]], [...OLD_SENT, "user:NOTICE"]);
		// The part an earlier first refusal left in the same turn goes too.
		await carries(m, [...OLD, ...WORK, ["wake", "wake"], ["answer", "fixed"], ["wake", FLAGGED], ["refused"], ["wake", FLAGGED], ["refused"]],
			[...OLD_SENT, "user:wake", "user:NOTICE"]);
	} },
	{ name: "a second refusal after the session file is opened again is still the second", run: (m) => session(m, async (manager, reopen) => {
		addAll(manager, [...OLD, ...WORK]);
		const reopened = reopen();
		deepStrictEqual(await sent(m, reopened), [...OLD_SENT, ...WORK_SENT]);
		// The engine also projects the entries without their texts, and both must leave out the same messages.
		const roles = (messages: readonly Message[]) => messages.map(({ role }) => role);
		deepStrictEqual(roles(m.project(reopened.getBranchStructure(), reopened.getLeafId()).messages), roles((await reopened.buildSessionContext()).messages));
		addAll(reopened, [["user", `again ${FLAGGED}`], ["refused"]]);
		deepStrictEqual(await sent(m, reopened), [...OLD_SENT, "user:NOTICE"]);
	}) },
	{ name: "two refusals with an accepted response in between are two first refusals", run: (m) =>
		carries(m, [...WORK, ["wake", "wake"], ["answer", "fixed"], ["wake", FLAGGED], ["refused"]],
			[...WORK_SENT, "user:wake", "assistant:fixed", "user:NOTICE"]) },
	{ name: "work that notices and wake-ups continued stays", run: (m) =>
		carries(m, [["user", "work"], ["answer", "one"], ["wake", "wake one"], ["call", "c1"], ["result", "c1", "output one"], ["answer", "two"],
			["wake", FLAGGED], ["refused"], ...NEXT],
		["user:work", "assistant:one", "user:wake one", "assistant:[c1]", "c1:output one", "assistant:two", "user:NOTICE", "user:next", "assistant:fine"]) },
	{ name: "a tool call and its result stay together, and a left-out result keeps nothing of the tool's", async run(m) {
		await carries(m, [["user", "work"], ["call", "c1", "c2"], ["result", "c1", `output ${FLAGGED}`], ["result", "c2", `output ${FLAGGED}`], ["refused"], ...NEXT],
			["user:work", "assistant:[c1 c2]", "c1:NOTICE", "c2:EMPTY", "user:next", "assistant:fine"]);
		// The refused response itself called a tool.
		await carries(m, [["user", "work"], ["answer", "one"], ["wake", FLAGGED], ["refusedCall", "c9"], ["result", "c9", `output ${FLAGGED}`]],
			["user:work", "assistant:one", "user:NOTICE"]);
	} },
	{ name: "a summary keeps the accepted work and carries the notice instead of the refused content", run: (m) => session(m, async (manager) => {
		addAll(manager, [...WOKEN, ...NEXT]);
		const entries = await manager.getBranch();
		const prepared = m.compaction(entries, { enabled: true, reserveTokens: 16_384, keepRecentTokens: 1 });
		ok(prepared !== undefined, "nothing to compact");
		const summarized = short(m, m.convert([...prepared.messagesToSummarize, ...prepared.turnPrefixMessages]));
		deepStrictEqual(summarized.slice(0, 5), ["user:work", "assistant:[c1]", "c1:output one", "assistant:step", "user:NOTICE"]);
		ok(!JSON.stringify(summarized).includes(FLAGGED));
		// A branch summary takes no tool results.
		deepStrictEqual(short(m, m.convert(m.branch(entries).messages)),
			["user:work", "assistant:[c1]", "assistant:step", "user:NOTICE", "user:next", "assistant:fine"]);
	}) },
	{ name: "a branch summary says so when only a tool result was left out", run: (m) => session(m, async (manager) => {
		addAll(manager, [...WORK, ...NEXT]);
		deepStrictEqual(short(m, m.convert(m.branch(await manager.getBranch()).messages)),
			["user:work", "assistant:[c1]", "assistant:[c2]", "user:NOTICE", "user:next", "assistant:fine"]);
	}) },
	{ name: "a first refusal right after a compaction keeps the instruction and the summary", run: (m) => session(m, async (manager) => {
		const ids = addAll(manager, [["user", "work"], ["answer", "one"], ["wake", FLAGGED]]);
		manager.appendCompaction("SUMMARY", ids[2]!, 100);
		add(manager, ["refused"]);
		deepStrictEqual(await sent(m, manager), ["user:work", "user:SUMMARY", "user:NOTICE"]);
	}) },
	{ name: "a session of the engine before the update gets its accepted work back", run: (m) => session(m, async (manager, reopen) => {
		const old = addAll(manager, OLD);
		const work = addAll(manager, WORK);
		// An extension left out an older answer in the same go; that stays its decision.
		manager.appendContextEdit(old[1]!, null);
		for (const id of work) manager.appendContextEdit(id, null);
		addAll(manager, NEXT);
		const expected = ["user:old", ...WORK_SENT, "user:next", "assistant:fine"];
		deepStrictEqual(await sent(m, manager), expected);
		deepStrictEqual(await sent(m, reopen()), expected);
	}) },
	{ name: "wake-ups get one more try when a refusal left work in context, and the third refused one is the last", async run(m) {
		const { blocked, requests } = await wakes(m, 4);
		deepStrictEqual(blocked, [undefined, undefined, 2, 2]);
		// The fourth wake is held: it sends no request.
		deepStrictEqual(requests, [
			["user:work"],
			["user:work", "assistant:one", "user:wake"],
			["user:work", "assistant:one", "user:NOTICE", "user:wake"],
			["user:NOTICE", "user:wake"],
		]);
	} },
	{ name: "a refusal that ends with stop reason toolUse counts too", async run(m) {
		const { session: live, faux, close } = await m.engine.open({ models: [{ id: "fake-1" }], modelId: "fake-1" });
		try {
			// Only with a tool call: the agent loop turns stop reason toolUse without one into an ordinary stop.
			const refusal = () => assistant(toolCalls(["c1"]), "toolUse", { stopDetails: { type: "refusal" } });
			faux.setResponses([refusal(), refusal()]);
			await live.prompt("one");
			await live.prompt("two");
			strictEqual((live as unknown as { blockedByHistory?: { refusals: number } }).blockedByHistory?.refusals, 2);
		} finally {
			await close();
		}
	} },
];

/** Holds on both engines. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a session without a refusal keeps its context edits, and a provider error is no refusal", run: (m) => session(m, async (manager) => {
		const old = addAll(manager, OLD);
		const work = addAll(manager, [["user", "work"], ["call", "c1"], ["result", "c1", "output one"], ["failed"]]);
		manager.appendContextEdit(old[1]!, null);
		manager.appendContextEdit(work[2]!, { content: [{ type: "text", text: "output edited" }] });
		addAll(manager, NEXT);
		deepStrictEqual(await sent(m, manager), ["user:old", "user:work", "assistant:[c1]", "c1:output edited", "user:next", "assistant:fine"]);
	}) },
	{ name: "refused content is never sent again, and the stored history does not change", run: (m) => session(m, async (manager) => {
		addAll(manager, [...OLD, ...WORK, ["user", FLAGGED], ["refused"], ...NEXT]);
		const stored = JSON.stringify(await manager.getEntries());
		const context = await sent(m, manager);
		ok(!JSON.stringify(context).includes(FLAGGED));
		deepStrictEqual([context.slice(0, 2), context.slice(-2)], [OLD_SENT, ["user:next", "assistant:fine"]]);
		m.branch(await manager.getBranch());
		strictEqual(JSON.stringify(await manager.getEntries()), stored);
	}) },
	{ name: "a person who sends the same text again is not counted, another input and another model are told apart", run(m) {
		const turn = (model: string, input: string, inputId: string) => ({ model, input, inputId, at: "2026-12-23T00:00:00.000Z" });
		const streak = m.streak();
		deepStrictEqual([streak.refused(turn("a/m", "same", "e1")), streak.refused(turn("a/m", "same", "e2"))], ["input", "input"]);
		strictEqual(streak.refused(turn("a/m", "other", "e3")), "context");
		strictEqual(streak.refused(turn("b/m", "third", "e4")), "input");
		strictEqual(streak.blocked, undefined);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const BEHAVIOR_GUARDS = GUARDS;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"+\t\t\tfor (let index = refusals.length > 1 ? refusal.turnStart : refusal.addedFrom; index <= refusal.at; index++) {",
	"+\t\telse if (message.role === \"compactionSummary\") addedFrom = index + 1;",
	"+\t\t\t} else if (message.stopReason !== \"error\" && message.stopReason !== \"aborted\") {",
	"+\t\t\t\taddedFrom = index + 1;",
	"+\t\tif (caller !== undefined && cuts.has(caller)) cuts.set(index, \"omit\");",
	"+\t\telse if (caller !== undefined && cuts.has(index)) cuts.set(index, \"empty\");",
	"+\t\t\tif (isExchangeMessage(message)) closeRange();",
	"+\treturn { ...message, content: [{ type: \"text\", text }], details: undefined };",
	"+\t\tedits.push(...batch.filter((edit) => edit.replacement !== null || turnOf.get(edit.targetId) !== refusedTurn));",
	"+\tif (message.role === \"assistant\" && isClassifierRefusal(message as never))",
	"+\t\t\tthis.partial = false;",
	"+\t\t} else if (turn.input !== this.lastInput || (turn.inputId !== undefined && turn.inputId === this.lastInputId)) {",
].map((anchor) => ({ file: PATCH, anchor, lines: 1 }));
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "always-the-whole-turn", pattern: /refusals\.length > 1/g, replace: () => "true" },
	{ name: "never-the-whole-turn", pattern: /refusals\.length > 1/g, replace: () => "false" },
	{ name: "accepted-response-left-out", pattern: /(?<=^\+\t{4}addedFrom = )index \+ 1/g, replace: () => "index" },
	{ name: "result-removed", pattern: /"empty"/g, replace: () => '"omit"' },
	{ name: "one-notice-for-all-ranges", pattern: /closeRange\(\);/g, replace: () => ";" },
	{ name: "details-kept", pattern: /, details: undefined/g, replace: () => "" },
];
