import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withAgentDir } from "../fixtures/engine-source-agent-session.ts";
import { call, connect, fn, loadConnection, type Loose, type Modules, within } from "../fixtures/engine-source-connection.ts";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The parked-transcript patch. A session on the Claude subscription that was parked and opened again sent its whole conversation
// again, although Claude Code still had it. The guards park and open real engine sessions: the engine's session file, context hooks,
// subscription lane and saved binding are its own, and only the Claude Code process is a stand-in that keeps a transcript.
export type { Modules };
const NAME = "parked-transcript";
export const PATCH = patchFile("senpi", NAME);
const LANE = "core/extensions/builtin/anthropic-subscription";
const COMPACTION = "core/extensions/builtin/compaction/index.ts";
const SESSIONS = "core/session-manager.ts";
const TOOLS = "guard:tools";
const SIGNED_IN = "guard:signed-in";
const PROVIDER = "anthropic-subscription";
const ENTRIES = [COMPACTION, ...["index", "sdk-boundary", "auth-lane", "session-registry", "session-reattach"].map((name) => `${LANE}/${name}.ts`)];
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> => loadConnection(src, root, NAME, ENTRIES, options);

interface Block { readonly type: string; readonly text?: string; readonly id?: string; readonly tool_use_id?: string }
/** A line of the transcript. Loose covers the field that names its session. */
type Row = Loose & { readonly type: "user" | "assistant"; readonly uuid: string; readonly parent_tool_use_id: null; readonly message: { readonly role: string; readonly content: string | readonly Block[] } };
/** What the model answers: a text, or the tools it calls. */
type Answer = string | readonly { readonly id: string; readonly name: string }[];

/** Claude Code: keeps one transcript per session id, refuses every tool as the lane's hook tells it to, and resumes by id. */
function claudeCode() {
	const transcripts = new Map<string, Row[]>(), answers: Answer[] = [], started: Loose[] = [], prompts: string[] = [];
	const query = ({ prompt, options }: { readonly prompt: AsyncIterable<{ readonly uuid: string; readonly message: Row["message"] }>; readonly options: Loose }) => {
		started.push(options);
		const id = String(options.resume ?? options.sessionId);
		const rows = transcripts.get(id) ?? [];
		transcripts.set(id, rows);
		const add = (type: Row["type"], content: Row["message"]["content"], uuid: string = crypto.randomUUID()): Row => {
			const row: Row = { type, uuid, session_id: id, parent_tool_use_id: null, message: { role: type, content } };
			rows.push(row);
			return row;
		};
		const event = (body: Loose) => ({ type: "stream_event", event: body, session_id: id, parent_tool_use_id: null, uuid: crypto.randomUUID() });
		return {
			async *[Symbol.asyncIterator]() {
				yield { type: "system", subtype: "init", session_id: id, uuid: crypto.randomUUID() };
				for await (const { uuid, message } of prompt) {
					prompts.push(typeof message.content === "string" ? message.content : message.content.map(({ text }) => text ?? "").join(""));
					yield { ...add("user", message.content, uuid), isReplay: true };
					const answer = answers.shift();
					ok(answer !== undefined, "the engine asked once more than the guard answers");
					const calls = typeof answer === "string" ? [] : answer;
					const blocks: Loose[] = typeof answer === "string" ? [{ type: "text", text: answer }] : calls.map(({ id: call, name }) => ({ type: "tool_use", id: call, name: `mcp__custom-tools__${name}`, input: {} }));
					yield event({ type: "message_start", message: { id: `msg-${uuid}`, usage: { input_tokens: 1, output_tokens: 1 } } });
					for (const [index, block] of blocks.entries()) {
						yield event({ type: "content_block_start", index, content_block: block.type === "text" ? { type: "text", text: "" } : block });
						if (block.type === "text") yield event({ type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } });
						yield event({ type: "content_block_stop", index });
						yield add("assistant", [block as unknown as Block]);
					}
					const reason = calls.length > 0 ? "tool_use" : "end_turn";
					yield event({ type: "message_delta", delta: { stop_reason: reason }, usage: { output_tokens: 1 } });
					for (const { id: call } of calls) yield add("user", [{ type: "tool_result", tool_use_id: call }]);
					yield { type: "result", subtype: "success", is_error: false, stop_reason: reason, result: typeof answer === "string" ? answer : "", user_message_uuid: uuid, session_id: id, uuid: crypto.randomUUID() };
				}
			},
			async interrupt() { return { still_queued: [] }; },
			async initializationResult() { return {}; },
			close() {},
		};
	};
	return { transcripts, answers, started, prompts, query, getSessionMessages: async (id: string) => transcripts.get(id) ?? [] };
}

/** Tools as the gateway's: one whose long English result the model reads on, and one that ends the turn. */
const tools = (pi: { registerTool(tool: object): void }): void => {
	for (const [name, text, terminate] of [["look", "a long line of tool output. ".repeat(200), false], ["hand_over", "handed over", true]] as const)
		pi.registerTool({ name, label: name, description: name, parameters: { type: "object", properties: {} }, execute: async () => ({ content: [{ type: "text", text }], details: {}, terminate }) });
};

interface Opened {
	readonly id: string;
	/** Runs one turn on a message of the owner. */
	owner(text: string, ...answers: Answer[]): Promise<void>;
	/** Runs one turn on a report of a work, as the gateway sends it. */
	report(text: string, ...answers: Answer[]): Promise<void>;
	/** How each answer of this session went on: the kind and the reason the engine recorded. */
	continuity(): Promise<string[]>;
	/** Closes the session as the host does when it parks it, and answers with its file. */
	park(): Promise<string>;
}

const withClaude = (run: (open: () => Promise<Opened>, claude: ReturnType<typeof claudeCode>, m: Modules) => Promise<void>) => (m: Modules): Promise<void> => withAgentDir(async (dir) => {
	const claude = claudeCode(), lane = (name: string) => m.at(`${LANE}/${name}.ts`), home = join(dir, "claude");
	mkdirSync(home);
	writeFileSync(join(dir, "agent", "settings.json"), JSON.stringify({ claudeSdkOauthProvider: { enabled: true, tokenInjection: "ambient" } }));
	fn(lane("sdk-boundary"), "overrideSdkBoundary")({ query: claude.query, getSessionMessages: claude.getSessionMessages, createSdkMcpServer: () => ({ type: "sdk", name: "guard" }) });
	fn(lane("auth-lane"), "overrideAuthLaneBoundary")({ env: () => ({ HOME: dir, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_EXECUTABLE: "/usr/bin/true" }), getAgentDir: () => join(dir, "agent") });
	const parks: (() => Promise<string>)[] = [];
	let file: string | undefined;
	const open = async (): Promise<Opened> => {
		const sessions = m.at(SESSIONS).SessionManager;
		const manager = (file === undefined ? call(sessions, "create", dir, join(dir, "sessions")) : call(sessions, "open", file)) as Loose;
		// The lane as the engine registers it; the answer of the Claude CLI on its sign-in is the only thing given.
		const signedIn = (pi: object) => fn(lane("index"), "registerAnthropicSubscriptionExtension")(pi, { readAmbientAuthStatus: async () => true });
		const at: Modules["at"] = (path) => path === TOOLS ? { default: tools } : path === SIGNED_IN ? { default: signedIn } : path === SESSIONS ? { SessionManager: { create: () => manager } } : m.at(path);
		const c = await connect({ ...m, at }, { extensions: [COMPACTION, SIGNED_IN, TOOLS] });
		await call(c.modelRuntime, "getAvailable");
		await c.data({ type: "set_model", provider: PROVIDER, modelId: "claude-opus-4-5" });
		file = call(manager, "getSessionFile") as string;
		const turn = async (start: () => unknown, answers: readonly Answer[]): Promise<void> => {
			claude.answers.push(...answers);
			await start();
			await within("the end of the turn", c.session.waitForIdle());
			strictEqual(claude.answers.length, 0, "the turn ended before the model said everything");
		};
		const entries = async () => await call(manager, "getEntries") as Loose[];
		const id = c.session.sessionId;
		const known = (await entries()).length;
		let parked: Promise<string> | undefined;
		const park = (): Promise<string> => parked ??= (async () => { await call(c.host, "dispose"); await c.close(); return file!; })();
		parks.push(park);
		return {
			id,
			owner: (text, ...answers) => turn(() => c.data({ type: "prompt", message: text }), answers),
			report: (text, ...answers) => turn(() => call(c.session, "sendCustomMessage", { customType: "zgw.work_update", content: text, display: true }, { triggerTurn: true }), answers),
			continuity: async () => (await entries()).slice(known).flatMap((entry) => ((entry.message as Loose | undefined)?.diagnostics as Loose[] | undefined) ?? [])
				.filter(({ type }) => type === "claude_sdk_oauth_session_continuity").map((entry) => { const { kind, reason } = (entry.details ?? entry) as Loose; return `${kind}/${reason}`; }),
			park,
		};
	};
	try { await run(open, claude, m); } finally {
		for (const park of parks.reverse()) await park();
		fn(lane("sdk-boundary"), "resetSdkBoundary")();
		fn(lane("auth-lane"), "resetAuthLaneBoundary")();
	}
});

/** The session is taken up again. The connection gives each opening a work folder of its own, which counts as other tools. */
const GOES_ON = "fork/toolset_changed";
const KOREAN_REPORT = "작업이 끝났습니다. 결과를 확인해 주세요.";
/** The turn of a report whose long English tool results make the engine add a note on the reply language. */
const readsLongResults = async (session: Opened): Promise<void> => session.report(KOREAN_REPORT, [{ id: "t1", name: "look" }], [{ id: "t2", name: "look" }], "확인했습니다");
/** The transcript of the only Claude Code conversation so far. */
const onlyTranscript = (claude: ReturnType<typeof claudeCode>): Row[] => {
	strictEqual(claude.transcripts.size, 1);
	return [...claude.transcripts.values()][0]!;
};
const row = (rows: readonly Row[], type: Row["type"], content: Row["message"]["content"]): Row => ({ ...rows.at(-1)!, type, uuid: crypto.randomUUID(), message: { role: type, content } });

/** Parks a session after `turn`, lets `change` alter what Claude Code or the session file holds, and expects a new conversation. */
const refuses = (turn: (session: Opened) => Promise<void>, change: (rows: Row[], file: string) => void, reason?: string) => withClaude(async (open, claude) => {
	const first = await open();
	await turn(first);
	const file = await first.park();
	const rows = onlyTranscript(claude);
	change(rows, file);
	const held = rows.length;
	const again = await open();
	await again.owner("and now", "done");
	const [how, ...more] = await again.continuity();
	deepStrictEqual(more, []);
	ok(reason === undefined ? how?.startsWith("flatten/") : how === `flatten/${reason}`, `the session went on with ${how}`);
	strictEqual(claude.transcripts.size, 2);
	strictEqual(rows.length, held, "the refused conversation got a message");
});
const endsWithTool = (session: Opened): Promise<void> => session.owner("go", [{ id: "t1", name: "hand_over" }]);
const endsWithText = (session: Opened): Promise<void> => session.owner("go", "done");
/** Another first message in the session file than the one that was sent. */
const rewrite = (from: string) => (_rows: Row[], file: string): void => {
	const text = readFileSync(file, "utf8"), changed = text.replaceAll(JSON.stringify(from), JSON.stringify("something else"));
	ok(changed !== text, "the session file does not hold the message");
	writeFileSync(file, changed);
};

/** Fail without the patch. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session whose last turn ended with a tool goes on in its Claude Code conversation after it was parked",
		run: withClaude(async (open, claude) => {
			const first = await open();
			await endsWithTool(first);
			await first.park();
			const again = await open();
			await again.owner("and now", "done");
			deepStrictEqual(await again.continuity(), [GOES_ON]);
			const rows = onlyTranscript(claude);
			strictEqual(claude.started.at(-1)?.resume, rows[0]!.session_id);
			// Only what Claude Code does not have yet: the tool's real result and the new message.
			const prompt = claude.prompts.at(-1)!;
			ok(prompt.includes("handed over") && prompt.includes("and now") && !prompt.includes("go"), "the engine sent more than the new messages");
		}),
	},
	{
		name: "a turn that ended with several tools goes on after it was parked",
		run: withClaude(async (open, claude) => {
			const first = await open();
			await first.owner("go", [{ id: "t1", name: "hand_over" }, { id: "t2", name: "hand_over" }]);
			await first.park();
			const again = await open();
			await again.owner("and now", "done");
			deepStrictEqual(await again.continuity(), [GOES_ON]);
			onlyTranscript(claude);
		}),
	},
	{
		name: "a session whose requests carried a note the session file has not goes on in its Claude Code conversation after it was parked",
		run: withClaude(async (open, claude) => {
			const first = await open();
			await readsLongResults(first);
			await first.park();
			const again = await open();
			await again.owner("이어서 해줘", "네");
			deepStrictEqual(await again.continuity(), [GOES_ON]);
			onlyTranscript(claude);
			const prompt = claude.prompts.at(-1)!;
			ok(prompt.includes("이어서 해줘") && !prompt.includes(KOREAN_REPORT) && !prompt.includes("tool output"), "the engine sent more than the new message");
		}),
	},
	{
		name: "a session that was parked twice goes on in its Claude Code conversation each time",
		run: withClaude(async (open, claude) => {
			const first = await open();
			await readsLongResults(first);
			await first.park();
			const second = await open();
			await second.report(KOREAN_REPORT, [{ id: "t3", name: "look" }], [{ id: "t4", name: "look" }], [{ id: "t5", name: "hand_over" }]);
			const [reopened] = await second.continuity();
			await second.park();
			const third = await open();
			await third.owner("계속", "네");
			deepStrictEqual([reopened, ...await third.continuity()], [GOES_ON, GOES_ON]);
			onlyTranscript(claude);
		}),
	},
	{
		name: "the lane forgets what a session sent when the session ends",
		run: withClaude(async (open, _claude, m) => {
			const sent = fn(m.at(`${LANE}/session-reattach.ts`), "requestHashes");
			const session = await open();
			await endsWithText(session);
			strictEqual((sent(session.id) as string[] | undefined)?.length, 1);
			await session.park();
			strictEqual(sent(session.id), undefined);
		}),
	},
];

/** Hold on both engines. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session whose last turn ended with a text goes on in its Claude Code conversation after it was parked",
		run: withClaude(async (open, claude) => {
			const first = await open();
			await endsWithText(first);
			await first.park();
			const again = await open();
			await again.owner("and now", "done too");
			deepStrictEqual(await again.continuity(), [GOES_ON]);
			onlyTranscript(claude);
		}),
	},
	{
		name: "a message Claude Code has and the session has no answer to is not sent twice, after a text",
		run: refuses(endsWithText, (rows) => { rows.push(row(rows, "user", [{ type: "text", text: "lost" }])); }, "transcript_missing"),
	},
	{
		name: "a message Claude Code has and the session has no answer to is not sent twice, after a tool",
		run: refuses(endsWithTool, (rows) => { rows.push(row(rows, "user", "lost")); }, "transcript_missing"),
	},
	{
		name: "a message that came together with a tool's result counts as a message",
		run: refuses(endsWithTool, (rows) => { rows.push(row(rows, "user", [{ type: "tool_result", tool_use_id: "t1" }, { type: "text", text: "lost" }])); }, "transcript_missing"),
	},
	{
		name: "an empty message counts as a message",
		run: refuses(endsWithTool, (rows) => { rows.push(row(rows, "user", [])); }, "transcript_missing"),
	},
	{
		name: "a conversation in which Claude Code went on after the tool is not taken up",
		run: refuses(endsWithTool, (rows) => { rows.push(row(rows, "assistant", [{ type: "text", text: "went on" }])); }, "transcript_missing"),
	},
	{
		name: "a conversation without the last answer is not taken up",
		run: refuses(endsWithTool, (rows) => { rows.splice(rows.findIndex(({ type }) => type === "assistant"), 1); }, "transcript_missing"),
	},
	{
		name: "a session file with another history is not joined to the conversation, after a text",
		run: refuses(endsWithText, rewrite("go"), "sent_stream_diverged"),
	},
	{
		name: "a session file with another history is not joined to the conversation, after a tool",
		run: refuses(endsWithTool, rewrite("go")),
	},
	{
		name: "a session file with another history is not joined to the conversation, after a note",
		run: refuses(readsLongResults, rewrite(KOREAN_REPORT)),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: "+	requests.set(senpiSessionId, hashes);" },
	{ anchor: "+	return requests.get(senpiSessionId);" },
	{ anchor: "+	requests.delete(senpiSessionId);" },
	{ anchor: "+	return Array.isArray(content) && content.length > 0 &&" },
	{ anchor: "+			(message) => message.type === \"user\" &&" },
	{ anchor: "+	return !messages", lines: 3 },
	{ anchor: "+			rememberRequest(entry.senpiSessionId, hashes);" },
	{ anchor: "+		const hashes = requestHashes(sessionId);", lines: 2 },
].map((region) => ({ file: PATCH, lines: 1, ...region }));
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "any-block", pattern: /content\.every\(/g, replace: () => "content.some(" },
	{ name: "empty-row", pattern: / && content\.length > 0/g, replace: () => "" },
	{ name: "statement-dropped", pattern: /(?:requests\.(?:set|delete)|rememberRequest)\(.*\)(?=;)/g, replace: () => "void 0" },
	{ name: "request-shortened", pattern: /requestHashes\(sessionId\)/g, replace: (found) => `${found}?.slice(1)` },
];
