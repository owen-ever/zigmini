import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The provider-port patch: what the gateway needs from the engine's provider and account code.
// - every AuthStorage of one auth.json answers from one snapshot, and the account list refreshes it first
// - the request hook gets the final Claude SDK options of every attempt, and its answer is sent (the request rules)
// - a refusal is final: the words of its explanation never switch the account or start a retry
// - an upload the model already answered is not sent again in a flat replay
// - an idle agent can start from one named queued input (resume_queued_input)
// The guards drive the engine's own modules with a scripted SDK, a scripted model and a temp agent folder.
export const PATCH = patchFile("senpi", "provider-port");
const CORE = "packages/coding-agent/src/core";
const LANE = `${CORE}/extensions/builtin/anthropic-subscription`;
const AGENT = "packages/agent/src/agent.ts";
const RUNTIME = `${CORE}/model-runtime.ts`;
const PROVIDER = "anthropic-subscription";

type Loose = Record<string, unknown>;
type Call = (...args: unknown[]) => unknown;
/** Calls the export or method `name` of an engine object. */
const call = <T>(owner: unknown, name: string, ...args: unknown[]): T => (owner as Record<string, Call>)[name]!(...args) as T;
const make = <T>(module: Loose, name: string, ...args: unknown[]): T => new (module[name] as new (...a: unknown[]) => T)(...args);

interface Block { readonly type: string; readonly text?: string; readonly data?: string; readonly mimeType?: string }
interface Message { readonly role: string; readonly content: string | readonly Block[]; readonly [key: string]: unknown }
interface Replayed { readonly history: ReadonlyMap<number, readonly Block[]>; readonly currentTurn: readonly Block[] }
interface Credential { readonly type: string; readonly key?: string }
interface Storage {
	get(provider: string): Credential | undefined;
	set(provider: string, credential: Credential): unknown;
	list(): Promise<readonly { readonly providerId: string }[]>;
}
interface Accounts {
	/** Opens auth.json at `path`; every call answers a new instance. */
	readonly open: (path: string) => Storage;
	readonly inMemory: () => Storage;
	readonly list: (storage: Storage, provider: string) => Promise<readonly { readonly name: string }[]>;
}
type Hook = (payload: Loose, model: unknown, request?: { readonly streamKind?: string }) => unknown;
interface Agent {
	steer(message: Message): void;
	followUp(message: Message): void;
	hasQueuedMessages(): boolean;
	readonly continueQueuedInput?: (id: string, options?: { timeoutMs?: number; onStart?: () => void }) => Promise<string>;
}
interface Answer { readonly stopReason: string; readonly errorMessage?: string; readonly stopDetails?: { readonly type: string; readonly explanation?: string } }
export interface Modules {
	readonly lane: (file: string) => Loose;
	readonly agentModule: Loose;
	readonly runtimeModule: Loose;
	readonly engineModule: (path: string) => Promise<Loose>;
	/** A fresh copy of the account modules: the engine shares one snapshot per process, for the first auth.json it opens. */
	readonly accounts: () => Promise<Accounts>;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", "provider-port", options);
	// The whole lane folder is placed, so its modules share one refusal class, one SDK boundary and one session registry.
	const files = readdirSync(join(source.tree, LANE)).filter((name) => name.endsWith(".ts")).map((name) => `${LANE}/${name}`);
	const lane = await importPlaced(source, files);
	const agentModule = (await importPlaced(source, [AGENT]))[AGENT]!;
	const runtimeModule = (await importPlaced(source, [RUNTIME]))[RUNTIME]!;
	return {
		agentModule, runtimeModule,
		lane: (file) => {
			const found = lane[`${LANE}/${file}`];
			if (found === undefined) throw new Error(`engine_source_lane_missing:${file}`);
			return found;
		},
		engineModule: async (path) => await import(join(source.tree, path)) as Loose,
		accounts: async () => {
			const storageFile = `${CORE}/auth-storage.ts`;
			const accountsFile = `${CORE}/credential-accounts.ts`;
			const placed = await importPlaced(source, [storageFile, accountsFile]);
			const storage = placed[storageFile]!.AuthStorage;
			return {
				open: (path) => call(storage, "create", path),
				inMemory: () => call(storage, "inMemory"),
				list: (opened, provider) => call(placed[accountsFile], "getCredentialAccounts", opened, provider, {}),
			};
		},
	};
}

async function withFolder<T>(run: (folder: string) => Promise<T>): Promise<T> {
	const folder = mkdtempSync(join(tmpdir(), "zgw-provider-port-"));
	try {
		return await run(folder);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** Runs `run` with two instances of one auth.json, which both start from an empty store. */
async function twoStores(modules: Modules, run: (s: { first: Storage; second: Storage; accounts: Accounts; write: (data: object) => void }) => Promise<void>): Promise<void> {
	await withFolder(async (folder) => {
		const path = join(folder, "auth.json");
		// Another process writes the file.
		const write = (data: object) => writeFileSync(path, JSON.stringify(data, null, 2), { mode: 0o600 });
		write({});
		const accounts = await modules.accounts();
		const first = accounts.open(path);
		const second = accounts.open(path);
		strictEqual(second.get("mistral"), undefined);
		await run({ first, second, accounts, write });
	});
}
const KEY: Credential = { type: "api_key", key: "synthetic-key" };

interface Turn {
	/** Number of env token accounts; 0 is the ambient lane. */
	readonly accounts: number;
	readonly onPayload?: Hook;
	/** The words of a refusal the scripted SDK answers with; without them it answers "ok". */
	readonly refusal?: string;
	/** SDK error text of the first query only. */
	readonly firstError?: string;
	/** A main turn in a session, on the resident lane; the scripted SDK then has to refuse. */
	readonly resident?: boolean;
}
interface Outcome { readonly answer: Answer; readonly sent: readonly Loose[] }

/** Sends one request through the Claude subscription lane to a scripted SDK and answers what the SDK got. */
async function ask(modules: Modules, turn: Turn): Promise<Outcome> {
	return await withFolder(async (folder) => {
		const { ENV_AGENT_DIR } = await modules.engineModule("packages/coding-agent/src/config.ts") as { ENV_AGENT_DIR: string };
		const ai = await modules.engineModule("packages/ai/src/index.ts");
		// An explicit empty list keeps the SDK from reading the user's own Claude settings files.
		writeFileSync(join(folder, "settings.json"), JSON.stringify({ anthropicSubscriptionProvider: { settingSources: [] } }));
		// The executable is only checked for its existence: the scripted SDK starts no process.
		const environment: Record<string, string> = { [ENV_AGENT_DIR]: folder, CLAUDE_CODE_EXECUTABLE: process.execPath };
		const before = Object.keys(environment).map((name) => [name, process.env[name]] as const);
		Object.assign(process.env, environment);
		const sent: Loose[] = [];
		const sessionId = turn.resident === true ? `provider-port-${crypto.randomUUID()}` : undefined;
		const refusal = { type: "system", subtype: "model_refusal_no_fallback", original_model: "claude-test", request_id: "request-1",
			api_refusal_category: "cyber", api_refusal_explanation: turn.refusal, content: "refused", uuid: "refusal-1", ...Object.fromEntries([["session_id", sessionId ?? "one-shot"]]) };
		const query = (input: { prompt: AsyncIterable<Loose> | string; options: Loose }) => {
			sent.push(input.options);
			const attempt = sent.length;
			return {
				async *[Symbol.asyncIterator]() {
					if (turn.resident === true && typeof input.prompt !== "string") {
						const submitted = await input.prompt[Symbol.asyncIterator]().next();
						if (submitted.done !== true) yield { ...submitted.value, isReplay: true };
					}
					if (turn.firstError !== undefined && attempt === 1) throw new Error(turn.firstError);
					yield turn.refusal === undefined ? { type: "result", subtype: "success", result: "ok" } : refusal;
				},
				async interrupt() {},
				close() {},
			};
		};
		const tokens = Object.fromEntries(Array.from({ length: turn.accounts }, (_, n) =>
			[n === 0 ? "CLAUDE_CODE_OAUTH_TOKEN" : `CLAUDE_CODE_OAUTH_TOKEN_${n + 1}`, `synthetic-token-${n + 1}`]));
		const store = make<object>(ai, "InMemoryCredentialStore");
		call(modules.lane("sdk-boundary.ts"), "overrideSdkBoundary", { query });
		call(modules.lane("session-registry.ts"), "overrideSessionRegistryBoundary", { queryFactory: query });
		// The wait before a retry ends at once, so no guard depends on the clock.
		call(modules.lane("auth-lane-boundary.ts"), "overrideAuthLaneBoundary",
			{ createStore: () => store, env: () => ({ PATH: "/usr/bin", ...tokens }), getAgentDir: () => folder, sleep: async () => {} });
		try {
			const model = { id: "claude-test", name: "Claude test", api: "claude-sdk-oauth", provider: PROVIDER, baseUrl: "claude-sdk-oauth",
				reasoning: true, input: ["text", "image"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 8_192 };
			const stream = call<{ result(): Promise<Answer> }>(modules.lane("stream.ts"), "streamAnthropicSubscription", model,
				{ messages: [{ role: "user", content: "hello", timestamp: 1 }] },
				{ cwd: folder, ...(turn.onPayload === undefined ? {} : { onPayload: turn.onPayload }), ...(sessionId === undefined ? {} : { sessionId, streamKind: "main" }) });
			return { answer: await stream.result(), sent };
		} finally {
			if (sessionId !== undefined) call(modules.lane("session-registry.ts"), "closeSession", sessionId, "test_cleanup");
			call(modules.lane("session-registry.ts"), "resetSessionRegistryBoundary");
			call(modules.lane("auth-lane-boundary.ts"), "resetAuthLaneBoundary");
			call(modules.lane("sdk-boundary.ts"), "resetSdkBoundary");
			for (const [name, value] of before) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		}
	});
}
/** The hook call with the turn's context, which upstream makes before anything starts, carries messages; the options do not. */
const isOptions = (payload: Loose) => !("messages" in payload);

const image = (name: string): Block => ({ type: "image", data: Buffer.from(`picture ${name}`).toString("base64"), mimeType: "image/png" });
const user = (...content: Block[]): Message => ({ role: "user", content, timestamp: 1 });
const answered = (text = "answer"): Message => ({ role: "assistant", content: [{ type: "text", text }], timestamp: 1 });
const toolResult = (...content: Block[]): Message => ({ role: "toolResult", toolName: "read", toolCallId: "call-1", content, timestamp: 1 });
const replay = (modules: Modules, history: readonly Message[], options?: { inProgressTurn: boolean }): Replayed =>
	call(modules.lane("cold-seed-images.ts"), "replayHistoryImages", history, (name: unknown) => name, options);
const pictures = (blocks: readonly Block[] | undefined) => (blocks ?? []).filter((block) => block.type === "image").length;
const imageText = (modules: Modules) => modules.lane("cold-seed-images.ts").coldSeedImageText as Readonly<Record<string, unknown>>;

interface Requests {
	readonly agent: Agent;
	/** The user texts and the timeout of each request the scripted model got. */
	readonly seen: { readonly texts: readonly string[]; readonly timeoutMs: number | undefined }[];
}
const input = (clientInputId: string): Message => ({ role: "user", clientInputId, content: [{ type: "text", text: clientInputId }], timestamp: 1 });

/** Runs `run` with an idle agent on a scripted model; `onRequest` runs while the first request is open. */
async function withAgent(modules: Modules, run: (requests: Requests) => Promise<void>, onRequest?: (agent: Agent) => Promise<void>): Promise<void> {
	const ai = await modules.engineModule("packages/ai/src/compat.ts");
	const faux = call<{ getModel(): object; setResponses(steps: unknown[]): void; unregister(): void }>(ai, "registerFauxProvider");
	const say = (text: string) => call<object>(ai, "fauxAssistantMessage", text);
	const seen: Requests["seen"] = [];
	try {
		const agent: Agent = make(modules.agentModule, "Agent", {
			initialState: { model: faux.getModel() },
			streamFn: (model: unknown, context: unknown, options: { timeoutMs?: number }) => {
				const messages = (context as { messages: readonly Message[] }).messages.filter((message) => message.role === "user");
				seen.push({ timeoutMs: options.timeoutMs, texts: messages.map((message) => typeof message.content === "string" ? message.content : message.content[0]?.text ?? "") });
				return call(ai, "streamSimple", model, context, options);
			},
		});
		faux.setResponses([async () => {
			await onRequest?.(agent);
			return say("one");
		}, say("two"), say("three")]);
		await run({ agent, seen });
	} finally {
		faux.unregister();
	}
}
async function resume(agent: Agent, id: string, options?: { timeoutMs?: number; onStart?: () => void }): Promise<string> {
	strictEqual(typeof agent.continueQueuedInput, "function");
	return await agent.continueQueuedInput!(id, options);
}

const LIMIT_WORDS = ["synthetic refusal", "HTTP 429 rate_limit", "connection reset by peer", "Extra usage is required for long context"];
/** The refusal error of the lane, as thrown (depth 0) or behind the account pool's wrappers. */
function refusalAt(modules: Modules, explanation: string, depth: number): unknown {
	let error: unknown = make(modules.lane("refusal.ts"), "ClaudeSdkRefusalError", explanation, "cyber");
	for (let n = 0; n < depth; n++) error = Object.assign(new Error((error as Error).message), { original: error });
	return error;
}
const classify = (modules: Modules, error: unknown) => call<object>(modules.lane("errors.ts"), "classifySdkError", error);

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a login one auth store writes is seen by another open store at once",
		run: (modules) => twoStores(modules, async ({ first, second }) => {
			first.set("mistral", KEY);
			strictEqual(first.get("mistral")?.type, "api_key");
			strictEqual(second.get("mistral")?.type, "api_key");
		}),
	},
	{
		name: "a login another process wrote is seen by every open store after one of them read the file",
		run: (modules) => twoStores(modules, async ({ first, second, write }) => {
			write({ mistral: KEY });
			await first.list();
			strictEqual(second.get("mistral")?.type, "api_key");
		}),
	},
	{
		name: "the account list shows a login another process wrote",
		run: (modules) => twoStores(modules, async ({ first, accounts, write }) => {
			write({ mistral: KEY });
			strictEqual((await accounts.list(first, "mistral")).length, 1);
		}),
	},
	...[0, 1].flatMap((accounts): Guard<Modules>[] => {
		const lane = accounts === 0 ? "ambient" : "account";
		return [
			{
				name: `${lane} lane: the options an asynchronous request hook returns are sent`,
				async run(modules) {
					const { answer, sent } = await ask(modules, { accounts, onPayload: async (payload) => {
						await Promise.resolve();
						return isOptions(payload) ? { ...payload, systemPrompt: "from the hook" } : undefined;
					} });
					strictEqual(answer.stopReason, "stop", String(answer.errorMessage));
					strictEqual(sent.length, 1);
					strictEqual(sent[0]!.systemPrompt, "from the hook");
					strictEqual(sent[0]!.pathToClaudeCodeExecutable, process.execPath);
				},
			},
			{
				name: `${lane} lane: options the hook changed in place are sent when it returns nothing`,
				async run(modules) {
					const { answer, sent } = await ask(modules, { accounts, onPayload: async (payload) => {
						await Promise.resolve();
						if (isOptions(payload)) payload.systemPrompt = "in place";
						return undefined;
					} });
					strictEqual(answer.stopReason, "stop", String(answer.errorMessage));
					strictEqual(sent[0]?.systemPrompt, "in place");
				},
			},
			{
				name: `${lane} lane: a hook that rejects the final options stops the request before it is sent`,
				async run(modules) {
					const { answer, sent } = await ask(modules, { accounts, onPayload: async (payload) => {
						if (isOptions(payload)) throw new Error("synthetic_hook_refusal");
						return undefined;
					} });
					strictEqual(sent.length, 0);
					strictEqual(answer.stopReason, "error");
					ok(answer.errorMessage?.includes("synthetic_hook_refusal"), String(answer.errorMessage));
				},
			},
		];
	}),
	{
		name: "the hook gets fresh options for every account that is tried",
		async run(modules) {
			let calls = 0;
			const { answer, sent } = await ask(modules, { accounts: 2, firstError: "rate_limit", onPayload: (payload) =>
				isOptions(payload) ? { ...payload, systemPrompt: `attempt ${++calls}` } : undefined });
			strictEqual(answer.stopReason, "stop", String(answer.errorMessage));
			deepStrictEqual(sent.map((options) => options.systemPrompt), ["attempt 1", "attempt 2"]);
		},
	},
	{
		name: "a resident session starts with the options the hook returned",
		async run(modules) {
			const { sent } = await ask(modules, { accounts: 0, resident: true, refusal: "synthetic refusal", onPayload: async (payload) => {
				await Promise.resolve();
				return isOptions(payload) ? { ...payload, systemPrompt: "from the hook" } : undefined;
			} });
			deepStrictEqual(sent.map((options) => options.systemPrompt), ["from the hook"]);
		},
	},
	{
		name: "a refusal whose words name a limit or a lost connection is final: no other account and no retry",
		async run(modules) {
			for (const refusal of ["HTTP 429 rate_limit", "connection reset by peer"]) {
				const { answer, sent } = await ask(modules, { accounts: 2, refusal });
				strictEqual(sent.length, 1, refusal);
				strictEqual(answer.stopReason, "error");
				strictEqual(answer.stopDetails?.type, "refusal");
				ok(answer.stopDetails?.explanation?.includes(refusal));
			}
		},
	},
	{
		name: "a refusal is classified as final whatever its words are, also behind two wrappers",
		run(modules) {
			for (const words of LIMIT_WORDS) {
				for (const depth of [0, 1, 2]) deepStrictEqual(classify(modules, refusalAt(modules, words, depth)), { kind: "other", retryable: false }, `${words}/${depth}`);
			}
		},
	},
	{
		name: "a request hook is told whether the request is a main turn or an auxiliary one",
		async run(modules) {
			const [ai, stores, auth] = await Promise.all([modules.engineModule("packages/ai/src/compat.ts"),
				modules.engineModule(`${CORE}/models-store.ts`), modules.engineModule(`${CORE}/auth-storage.ts`)]);
			const runtime = await call<Promise<object>>(modules.runtimeModule.ModelRuntime, "create", { credentials: call(auth.AuthStorage, "inMemory"),
				modelsPath: null, modelsStore: make(stores, "InMemoryCodingAgentModelsStore"), allowModelNetwork: false });
			const definition = { id: "fake-1", name: "Fake", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1000, maxTokens: 100 };
			await call<Promise<unknown>>(runtime, "registerProvider", "provider-port", {
				baseUrl: "http://127.0.0.1:9", apiKey: "synthetic-key", api: "provider-port-api", models: [definition],
				streamSimple: (model: unknown, _context: unknown, options: { onPayload: Hook }) => {
					const stream = call<{ push(event: object): void; end(): void }>(ai, "createAssistantMessageEventStream");
					void (async () => {
						await options.onPayload({}, model);
						stream.push({ type: "done", reason: "stop", message: call(ai, "fauxAssistantMessage", "ok") });
						stream.end();
					})();
					return stream;
				},
			}, { refresh: false });
			const model = { ...definition, provider: "provider-port", api: "provider-port-api", baseUrl: "http://127.0.0.1:9" };
			const seen: unknown[] = [];
			for (const streamKind of ["main", "auxiliary", undefined]) {
				await call<{ result(): Promise<unknown> }>(runtime, "streamSimple", model, { messages: [{ role: "user", content: "hello", timestamp: 1 }] },
					{ ...(streamKind === undefined ? {} : { streamKind }), onPayload: (_payload: Loose, _model: unknown, request?: { streamKind?: string }) => { seen.push(request?.streamKind); } }).result();
			}
			deepStrictEqual(seen, ["main", "auxiliary", undefined]);
		},
	},
	{
		name: "an upload the model already answered is replaced by its own note, in every earlier turn",
		run(modules) {
			const note = imageText(modules).userAnswered;
			strictEqual(typeof note, "string");
			const { history } = replay(modules, [user({ type: "text", text: "see" }, image("a")), answered(), user(image("b")), answered(), user({ type: "text", text: "next" })]);
			deepStrictEqual(history.get(0), [{ type: "text", text: "see" }, { type: "text", text: note }]);
			deepStrictEqual(history.get(2), [{ type: "text", text: note }]);
		},
	},
	{
		name: "a picture attached again in the current turn is sent, although an earlier turn answered the same picture",
		run(modules) {
			const { history } = replay(modules, [user(image("a")), answered(), user(image("a"))], { inProgressTurn: true });
			deepStrictEqual([pictures(history.get(0)), pictures(history.get(2))], [0, 1]);
		},
	},
	{
		name: "answered uploads take no place from the pictures of the current turn",
		run(modules) {
			const earlier = Array.from({ length: 8 }, (_, n) => [user(image(`old ${n}`)), answered()]).flat();
			const { currentTurn } = replay(modules, [...earlier, user({ type: "text", text: "open it" }), answered("tool call"), toolResult(image("new"))], { inProgressTurn: true });
			strictEqual(pictures(currentTurn), 1);
		},
	},
	{
		name: "an idle agent starts from the named follow-up, with the first request's time limit",
		run: (modules) => withAgent(modules, async ({ agent, seen }) => {
			agent.followUp(input("a"));
			let started = 0;
			strictEqual(await resume(agent, "a", { timeoutMs: 12_345, onStart: () => { started += 1; strictEqual(seen.length, 0); } }), "resumed");
			strictEqual(started, 1);
			deepStrictEqual(seen, [{ texts: ["a"], timeoutMs: 12_345 }]);
			strictEqual(agent.hasQueuedMessages(), false);
		}),
	},
	{
		name: "a steering input goes first, alone in its request, and only the next input in line can be named",
		run: (modules) => withAgent(modules, async ({ agent, seen }) => {
			agent.followUp(input("later"));
			agent.steer(input("first"));
			agent.steer(input("second"));
			const refused = () => { throw new Error("started"); };
			for (const id of ["later", "second", "unknown"]) strictEqual(await resume(agent, id, { onStart: refused }), "not_head", id);
			strictEqual(seen.length, 0);
			strictEqual(await resume(agent, "first"), "resumed");
			deepStrictEqual(seen[0]?.texts, ["first"]);
		}),
	},
	{
		name: "a notice at the head of the queue and an empty queue start nothing",
		run: (modules) => withAgent(modules, async ({ agent, seen }) => {
			strictEqual(await resume(agent, "a"), "not_head");
			agent.followUp({ role: "custom", customType: "notice", clientInputId: "a", content: "notice", display: false, timestamp: 1 });
			strictEqual(await resume(agent, "a"), "not_head");
			strictEqual(seen.length, 0);
		}),
	},
	{
		name: "a running agent answers busy and keeps its queue",
		async run(modules) {
			const during: string[] = [];
			await withAgent(modules, async ({ agent }) => {
				agent.followUp(input("a"));
				strictEqual(await resume(agent, "a"), "resumed");
				deepStrictEqual(during, ["busy"]);
			}, async (agent) => {
				agent.followUp(input("b"));
				during.push(await resume(agent, "b"));
			});
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "stores that are not one auth.json stay apart",
		async run(modules) {
			const accounts = await modules.accounts();
			const first = accounts.inMemory();
			const second = accounts.inMemory();
			first.set("mistral", KEY);
			strictEqual(first.get("mistral")?.type, "api_key");
			strictEqual(second.get("mistral"), undefined);
		},
	},
	{
		name: "the hook still sees the turn's context once, before anything is sent",
		async run(modules) {
			const contexts: number[] = [];
			const { answer, sent } = await ask(modules, { accounts: 0, onPayload: (payload) => {
				if (!isOptions(payload)) contexts.push((payload.messages as unknown[]).length);
				return undefined;
			} });
			strictEqual(answer.stopReason, "stop", String(answer.errorMessage));
			deepStrictEqual(contexts, [1]);
			strictEqual(sent.length, 1);
		},
	},
	{
		name: "a request without a hook is sent with the engine's own options",
		async run(modules) {
			for (const accounts of [0, 1]) {
				const { answer, sent } = await ask(modules, { accounts });
				strictEqual(answer.stopReason, "stop", String(answer.errorMessage));
				strictEqual(sent[0]?.pathToClaudeCodeExecutable, process.execPath);
			}
		},
	},
	{
		name: "a real limit still moves the turn to the next account",
		async run(modules) {
			const { answer, sent } = await ask(modules, { accounts: 2, firstError: "rate_limit" });
			strictEqual(answer.stopReason, "stop", String(answer.errorMessage));
			strictEqual(sent.length, 2);
			const tokens = sent.map((options) => (options.env as Record<string, string>).CLAUDE_CODE_OAUTH_TOKEN);
			notStrictEqual(tokens[0], tokens[1]);
		},
	},
	{
		name: "errors that are no refusal keep their class",
		run(modules) {
			deepStrictEqual(classify(modules, null), { kind: "other", retryable: false });
			deepStrictEqual(classify(modules, "HTTP 429"), { kind: "rate_limit", retryable: true });
			deepStrictEqual(classify(modules, new Error("HTTP 429")), { kind: "rate_limit", retryable: true });
			deepStrictEqual(classify(modules, new Error("connection reset by peer")), { kind: "other", retryable: true });
			deepStrictEqual(classify(modules, { original: null, message: "synthetic_failure" }), { kind: "other", retryable: false });
			const wrapped = Object.assign(new Error("HTTP 429"), { original: new Error("HTTP 429") });
			deepStrictEqual(classify(modules, wrapped), { kind: "rate_limit", retryable: true });
		},
	},
	{
		name: "an upload that waits for its answer is sent, also during the turn's tool calls",
		run(modules) {
			strictEqual(pictures(replay(modules, [user(image("a"))]).history.get(0)), 1);
			strictEqual(pictures(replay(modules, [user(image("a")), answered("tool call"), toolResult({ type: "text", text: "ok" })], { inProgressTurn: true }).history.get(0)), 1);
		},
	},
	{
		name: "an answered tool picture stays a note about the tool",
		run(modules) {
			const { history, currentTurn } = replay(modules, [user({ type: "text", text: "read" }), toolResult(image("a")), answered(), user({ type: "text", text: "next" })]);
			const note = (imageText(modules).toolImage as (origin: object) => string)({ kind: "tool", toolName: "read", toolCallId: "call-1" });
			deepStrictEqual(history.get(1), [{ type: "text", text: note }]);
			strictEqual(pictures(currentTurn), 0);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: PATCH, anchor, lines });
// apply-patch checks hunk line counts, so each mutant changes one added line in place. Two added awaits and the cleared
// revision have no operator: an async function flattens a returned promise, and a changed file has a new revision anyway.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line('+		if (this.activeRun) return "busy";'),
	line('+		if (head?.role !== "user" || head.clientInputId'),
	line("+		options.onStart?.();", 4),
	line("+		return this.readState.data;"),
	line("+		this.readState.data = data;"),
	line("+	await storage.list();"),
	line('+			const options = await buildOptions("ambient");'),
	line("+			const options = await buildOptions(authLane);"),
	line("+		if (hash === undefined || occurrence.answered) return;"),
	line("+		} else if (occurrence.answered) {"),
	line("+	if (sdkRefusalOf(error)) return OTHER_ERROR;"),
	line('+	return error !== null && typeof error === "object"'),
	line("+				const replacement = await options?.onPayload?.(queryOptions, model);", 2),
	line("+				streamKind: options.streamKind,"),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "busy-check-dropped", pattern: /if \(this\.activeRun\)/g, replace: () => "if (false)" },
	{ name: "start-signal-dropped", pattern: /options\.onStart\?\.\(\);/g, replace: () => "" },
	{ name: "queue-swapped", pattern: /steering \? "steering" : "followUp"/g, replace: () => 'steering ? "followUp" : "steering"' },
	{ name: "steering-poll-kept", pattern: /skipInitialSteeringPoll: steering/g, replace: () => "skipInitialSteeringPoll: false" },
	{ name: "time-limit-dropped", pattern: /initialRequestTimeoutMs: options\.timeoutMs/g, replace: () => "initialRequestTimeoutMs: undefined" },
	{ name: "shared-read-dropped", pattern: /return this\.readState\.data;/g, replace: () => "return {};" },
	{ name: "shared-write-dropped", pattern: /this\.readState\.data = data;/g, replace: () => "" },
	{ name: "refresh-dropped", pattern: /await storage\.list\(\);/g, replace: () => "" },
	{ name: "await-dropped", pattern: /(?<== )await /g, replace: () => "" },
	{ name: "answered-branch-dropped", pattern: /else if \(occurrence\.answered\)/g, replace: () => "else if (false)" },
	{ name: "refusal-check-dropped", pattern: /if \(sdkRefusalOf\(error\)\)/g, replace: () => "if (false)" },
	{ name: "deeper-refusal-dropped", pattern: /sdkRefusalOf\(error\.original\)/g, replace: () => "undefined" },
	{ name: "hook-dropped", pattern: /options\?\.onPayload\?\./g, replace: () => "(undefined as typeof options)?.onPayload?." },
	{ name: "stream-kind-dropped", pattern: /streamKind: options\.streamKind/g, replace: () => "streamKind: undefined" },
];
