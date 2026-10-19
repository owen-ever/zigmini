import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { omoUnderTest } from "./harness.ts";

// Bug 32 and 69 guard tests. They drive OMO's own ask-user resume code (resume.js and tool.js of an OMO install) with a fake
// session branch, so a mutant of those files can be checked in milliseconds. A "restart" is a fresh session id with
// the same branch: the in-process question registry is empty again, as it is in a new OMO process.

type Entry = { type: string; customType?: string; data?: Record<string, unknown>; message?: Record<string, unknown> };
type Question = { request: { requestId: string; waitForAnswer: boolean }; resolve: (response: Record<string, unknown>) => void };
type Pending = { request: { requestId: string }; completion: Promise<{ status: string }>; cancel: () => void };
type SessionManager = { getSessionId: () => string; getBranch: () => Entry[]; appendCustomEntry: (customType: string, data: Record<string, unknown>) => void };

export interface Modules {
	readonly resumeDanglingQuestion: (pi: unknown, event: { reason: string }, ctx: unknown) => Promise<void>;
	readonly getPendingQuestions: (sessionId: string) => Pending[];
	readonly interruptRequiredQuestionsForHostShutdown: (sessionManager: SessionManager) => void;
	readonly startQuestion: (pi: unknown, ctx: unknown, request: unknown, signal: undefined, state: Record<string, boolean>, variant: string) => Promise<{ status: string }>;
	readonly toCanonical: (variant: string, args: unknown, options: { requestId: string; timeoutMs: number }) => Question["request"];
}

export interface Guard {
	readonly name: string;
	readonly run: (modules: Modules) => Promise<void>;
}

export const RESUMED = "ask-user:resumed";
export const SETTLEMENT = "ask-user:settlement";
export const INTERRUPTED = "ask-user:interrupted";

export function askUserDir(omoBin: string): string {
	const real = realpathSync(omoBin);
	const root = real.slice(0, real.indexOf("/node_modules/") + "/node_modules".length);
	return join(root, "@code-yeongyu/senpi/dist/core/extensions/builtin/ask-user");
}

export async function loadModules(dir: string, resumeFile = join(dir, "resume.js")): Promise<Modules> {
	const resume = await import(resumeFile) as Pick<Modules, "resumeDanglingQuestion" | "interruptRequiredQuestionsForHostShutdown">;
	const tool = await import(join(dirname(resumeFile), "tool.js")) as Pick<Modules, "startQuestion">;
	const registry = await import(join(dir, "registry.js")) as Pick<Modules, "getPendingQuestions">;
	const schema = await import(join(dir, "schema.js")) as Pick<Modules, "toCanonical">;
	return {
		resumeDanglingQuestion: resume.resumeDanglingQuestion,
		interruptRequiredQuestionsForHostShutdown: resume.interruptRequiredQuestionsForHostShutdown,
		startQuestion: tool.startQuestion,
		getPendingQuestions: registry.getPendingQuestions,
		toCanonical: schema.toCanonical,
	};
}

function call(id: string, waitForAnswer: boolean): Entry {
	return { type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name: "ask_user_question", arguments: {
		questions: [{ header: "DB", question: "Which database?", options: [{ label: "SQLite" }, { label: "Postgres" }], multiSelect: false }], waitForAnswer,
	} }] } };
}

function accepted(id: string): Entry {
	return { type: "message", message: { role: "toolResult", toolCallId: id, isError: false, content: [], details: { accepted: true, requestId: id, status: "pending" } } };
}

class Branch {
	readonly entries: Entry[];
	constructor(...entries: Entry[]) { this.entries = entries; }

	async restart(modules: Modules, sessionId = `bug32-guard-${crypto.randomUUID()}`, reason = "resume"): Promise<{ sessionId: string; asked: Question[]; sessionManager: SessionManager }> {
		const { pi, ctx, asked, sessionManager } = this.open(sessionId);
		await modules.resumeDanglingQuestion(pi, { reason }, ctx);
		return { sessionId, asked, sessionManager };
	}

	open(sessionId: string): { pi: unknown; ctx: unknown; asked: Question[]; sessionManager: SessionManager } {
		const asked: Question[] = [];
		const pi = {
			appendEntry: (customType: string, data: Record<string, unknown>) => { this.entries.push({ type: "custom", customType, data }); },
			sendUserMessage: (content: string) => { this.entries.push({ type: "message", message: { role: "user", content } }); },
			events: { emit: () => {} },
		};
		const sessionManager: SessionManager = {
			getSessionId: () => sessionId,
			getBranch: () => this.entries,
			appendCustomEntry: (customType, data) => { this.entries.push({ type: "custom", customType, data }); },
		};
		const ctx = {
			sessionManager,
			getAskUserSettings: () => ({ timeoutMinutes: 30 }),
			isIdle: () => true,
			ui: {
				notify: () => {},
				question: (request: Question["request"]) => new Promise((resolve) => { asked.push({ request, resolve }); }),
			},
		};
		return { pi, ctx, asked, sessionManager };
	}

	custom(type: string): Record<string, unknown>[] {
		return this.entries.filter((entry) => entry.customType === type).map((entry) => entry.data ?? {});
	}
}

async function settle(modules: Modules, sessionId: string, question: Question, response: Record<string, unknown>): Promise<void> {
	const pending = modules.getPendingQuestions(sessionId).find((entry) => entry.request.requestId === question.request.requestId);
	if (!pending) throw new Error("question not registered");
	question.resolve(response);
	await pending.completion;
}

function expectAsked(asked: Question[], ids: string[], label: string): void {
	const got = asked.map((question) => question.request.requestId);
	if (JSON.stringify(got) !== JSON.stringify(ids)) throw new Error(`${label}: asked ${JSON.stringify(got)}, expected ${JSON.stringify(ids)}`);
}

export const GUARDS: readonly Guard[] = [
	{
		name: "a required question is asked again after each of three restarts and each resume is flagged",
		async run(modules) {
			const branch = new Branch(call("g1", true));
			for (let restart = 1; restart <= 3; restart++) {
				const { asked } = await branch.restart(modules);
				expectAsked(asked, ["g1"], `restart ${restart}`);
				if (asked[0]?.request.waitForAnswer !== true) throw new Error(`restart ${restart}: the restored question is not required`);
			}
			const markers = branch.custom(RESUMED);
			if (markers.length !== 3 || markers.some((marker) => marker.toolCallId !== "g1" || marker.settlesDurably !== true)) {
				throw new Error(`resume markers: ${JSON.stringify(markers)}`);
			}
		},
	},
	{
		name: "a resume marker without the flag (written before the patch) still ends the question",
		async run(modules) {
			const branch = new Branch(call("g2", true), { type: "custom", customType: RESUMED, data: { toolCallId: "g2" } });
			expectAsked((await branch.restart(modules)).asked, [], "legacy marker");
			const flagged = new Branch(call("g2f", true), { type: "custom", customType: RESUMED, data: { toolCallId: "g2f", settlesDurably: true } });
			expectAsked((await flagged.restart(modules)).asked, ["g2f"], "flagged marker");
		},
	},
	{
		name: "a resumed question the user cancels is recorded and not asked after the next restart",
		async run(modules) {
			const branch = new Branch(call("g3", true));
			const first = await branch.restart(modules);
			expectAsked(first.asked, ["g3"], "first restart");
			await settle(modules, first.sessionId, first.asked[0]!, { status: "cancelled", answers: {}, unanswered: ["q1"] });
			const settlements = branch.custom(SETTLEMENT);
			if (settlements.length !== 1 || settlements[0]!.requestId !== "g3" || settlements[0]!.status !== "cancelled") {
				throw new Error(`settlement after cancel: ${JSON.stringify(settlements)}`);
			}
			expectAsked((await branch.restart(modules)).asked, [], "restart after cancel");
		},
	},
	{
		name: "a resumed question that is answered is not asked after the next restart",
		async run(modules) {
			const branch = new Branch(call("g4", true));
			const first = await branch.restart(modules);
			await settle(modules, first.sessionId, first.asked[0]!, { status: "answered", answers: { q1: { selected: ["SQLite"] } }, unanswered: [] });
			if (!branch.entries.some((entry) => entry.message?.role === "user")) throw new Error("the answer was not delivered to the model");
			expectAsked((await branch.restart(modules)).asked, [], "restart after answer");
		},
	},
	{
		name: "a question still pending in this process is not asked a second time",
		async run(modules) {
			const branch = new Branch(call("g5", true));
			const first = await branch.restart(modules);
			const again = await branch.restart(modules, first.sessionId);
			expectAsked([...first.asked, ...again.asked], ["g5"], "same process");
			if (branch.custom(RESUMED).length !== 1) throw new Error(`resume markers: ${JSON.stringify(branch.custom(RESUMED))}`);
		},
	},
	{
		name: "only a resume or reload start restores a question",
		async run(modules) {
			for (const reason of ["startup", "new", "fork"]) expectAsked((await new Branch(call(`g10${reason}`, true)).restart(modules, undefined, reason)).asked, [], reason);
			expectAsked((await new Branch(call("g10reload", true)).restart(modules, undefined, "reload")).asked, ["g10reload"], "reload");
		},
	},
	{
		name: "an incomplete tool call and an optional question whose result is not an acceptance are not resumed",
		async run(modules) {
			const incomplete = call("g11i", true);
			const content = (incomplete.message!.content as Record<string, unknown>[]).map((block) => ({ ...block, incomplete: true }));
			expectAsked((await new Branch({ ...incomplete, message: { ...incomplete.message, content } }).restart(modules)).asked, [], "incomplete");
			const refused = { type: "message", message: { role: "toolResult", toolCallId: "g11u", isError: false, content: [], details: { status: "unavailable" } } };
			expectAsked((await new Branch(call("g11u", false), refused).restart(modules)).asked, [], "unavailable");
			const failed = { type: "message", message: { role: "toolResult", toolCallId: "g11e", isError: true, content: [], details: { accepted: true, requestId: "g11e", status: "pending" } } };
			expectAsked((await new Branch(call("g11e", false), failed).restart(modules)).asked, [], "error result");
			expectAsked((await new Branch(call("g11a", false), accepted("g11a")).restart(modules)).asked, ["g11a"], "accepted");
		},
	},
	{
		name: "a required question that already has a tool result is not resumed",
		async run(modules) {
			const branch = new Branch(call("g6", true), { type: "message", message: { role: "toolResult", toolCallId: "g6", isError: true, content: [], details: {} } });
			expectAsked((await branch.restart(modules)).asked, [], "tool result");
		},
	},
	{
		name: "an optional question is resumed again until it settles, and not after it timed out",
		async run(modules) {
			const branch = new Branch(call("g7", false), accepted("g7"));
			const first = await branch.restart(modules);
			expectAsked(first.asked, ["g7"], "first restart");
			const second = await branch.restart(modules);
			expectAsked(second.asked, ["g7"], "second restart");
			await settle(modules, second.sessionId, second.asked[0]!, { status: "timed_out", answers: {}, unanswered: ["q1"] });
			expectAsked((await branch.restart(modules)).asked, [], "restart after timeout");
		},
	},
	{
		name: "a required question recorded as interrupted by a host shutdown is resumed although its abort result exists",
		async run(modules) {
			const aborted = { type: "message", message: { role: "toolResult", toolCallId: "g8", isError: true, content: [{ type: "text", text: "Tool execution aborted" }], details: {} } };
			const branch = new Branch(call("g8", true), { type: "custom", customType: INTERRUPTED, data: { toolCallId: "g8" } }, aborted);
			expectAsked((await branch.restart(modules)).asked, ["g8"], "interrupted");
			const userAbort = new Branch(call("g8u", true), { ...aborted, message: { ...aborted.message, toolCallId: "g8u" } });
			expectAsked((await userAbort.restart(modules)).asked, [], "user abort");
		},
	},
	{
		name: "a host shutdown records only live required questions as interrupted and their abort leaves no settlement",
		async run(modules) {
			const branch = new Branch(call("g9", true));
			const live = await branch.restart(modules);
			const optional = new Branch(call("g9o", false), accepted("g9o"));
			const liveOptional = await optional.restart(modules);
			modules.interruptRequiredQuestionsForHostShutdown(live.sessionManager);
			modules.interruptRequiredQuestionsForHostShutdown(liveOptional.sessionManager);
			const markers = branch.custom(INTERRUPTED);
			if (markers.length !== 1 || markers[0]!.toolCallId !== "g9") throw new Error(`interrupted markers: ${JSON.stringify(markers)}`);
			if (optional.custom(INTERRUPTED).length !== 0) throw new Error("an optional question was recorded as interrupted");
			const pending = modules.getPendingQuestions(live.sessionId).find((entry) => entry.request.requestId === "g9");
			if (!pending) throw new Error("the interrupted question was unregistered before the abort");
			pending.cancel();
			await pending.completion;
			if (branch.custom(SETTLEMENT).length !== 0) throw new Error(`shutdown abort settled the question: ${JSON.stringify(branch.custom(SETTLEMENT))}`);
			expectAsked((await branch.restart(modules)).asked, ["g9"], "restart after shutdown");
			for (const entry of modules.getPendingQuestions(liveOptional.sessionId)) entry.cancel();
		},
	},
	{
		name: "an answer frame alone (records without a settlement) ends a question",
		async run(modules) {
			const branch = new Branch(call("g12", false), accepted("g12"));
			const first = await branch.restart(modules);
			await settle(modules, first.sessionId, first.asked[0]!, { status: "answered", answers: { q1: { selected: ["SQLite"] } }, unanswered: [] });
			const asParts = (entry: Entry): Entry => entry.message?.role === "user" && typeof entry.message.content === "string"
				? { ...entry, message: { ...entry.message, content: [{ type: "image", data: "", mimeType: "image/png" }, { type: "text", text: entry.message.content }] } }
				: entry;
			const withoutSettlement = new Branch(...branch.entries.filter((entry) => entry.customType !== SETTLEMENT).map(asParts));
			expectAsked((await withoutSettlement.restart(modules)).asked, [], "answer frame only");
		},
	},
	{
		name: "a call whose arguments no longer form a question is settled as lost and not shown",
		async run(modules) {
			const broken = call("g13", true);
			const content = (broken.message!.content as Record<string, unknown>[]).map((block) => ({ ...block, arguments: { questions: [], waitForAnswer: true } }));
			const branch = new Branch({ ...broken, message: { ...broken.message, content } });
			expectAsked((await branch.restart(modules)).asked, [], "unrestorable");
			const settlements = branch.custom(SETTLEMENT);
			if (settlements.length !== 1 || settlements[0]!.status !== "orphaned-after-restart") throw new Error(`unrestorable settlement: ${JSON.stringify(settlements)}`);
		},
	},
	{
		name: "a call id that appears twice in the branch is asked and recorded once",
		async run(modules) {
			const branch = new Branch(call("g14", true), call("g14", true));
			expectAsked((await branch.restart(modules)).asked, ["g14"], "duplicate call");
			if (branch.custom(RESUMED).length !== 1) throw new Error(`resume markers: ${JSON.stringify(branch.custom(RESUMED))}`);
		},
	},
	{
		name: "only an interrupted record, not a resume record, reopens a question that has a result",
		async run(modules) {
			const result = { type: "message", message: { role: "toolResult", toolCallId: "g15", isError: true, content: [], details: {} } };
			const branch = new Branch(call("g15", true), { type: "custom", customType: RESUMED, data: { toolCallId: "g15", settlesDurably: true } }, result);
			expectAsked((await branch.restart(modules)).asked, [], "resume record with a result");
		},
	},
	{
		name: "a question asked in this process records a settlement only when its answer is not the tool result",
		async run(modules) {
			for (const [waitForAnswer, settlements] of [[false, 1], [true, 0]] as const) {
				const id = `g16${waitForAnswer}`;
				const branch = new Branch();
				const { pi, ctx, asked } = branch.open(`bug32-guard-${crypto.randomUUID()}`);
				const request = modules.toCanonical("claude", { questions: [{ header: "DB", question: "Which?", options: [{ label: "A" }, { label: "B" }], multiSelect: false }], waitForAnswer },
					{ requestId: id, timeoutMs: 60_000 });
				const completion = modules.startQuestion(pi, ctx, request, undefined, { timedOut: false, unavailable: false }, "claude");
				expectAsked(asked, [id], `asked ${id}`);
				asked[0]!.resolve({ status: "answered", answers: { q1: { selected: ["A"] } }, unanswered: [] });
				await completion;
				if (branch.custom(SETTLEMENT).length !== settlements) throw new Error(`${id}: settlements ${JSON.stringify(branch.custom(SETTLEMENT))}`);
			}
		},
	},
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await loadModules(askUserDir(omoUnderTest()), join(root, "resume.js"));
