import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { applyRequestRules, REQUEST_RULES_TAG } from "../../src/agent-request-rules.ts";

type Kind = "main" | "auxiliary";
type ObjectValue = Record<string, unknown>;
interface Model extends ObjectValue {
	readonly id: string;
	readonly api: string;
	readonly provider: string;
}
interface Context {
	readonly systemPrompt: string;
	readonly messages: ObjectValue[];
	readonly tools?: ObjectValue[];
}
interface Reply extends ObjectValue {
	readonly role: "assistant";
	readonly content: ObjectValue[];
	readonly stopReason: string;
}
interface Stream extends AsyncIterable<unknown> {
	result(): Promise<Reply>;
}
interface Metadata {
	readonly model: Model;
	readonly streamKind?: Kind;
}
interface StreamOptions extends ObjectValue {
	readonly onPayload: (payload: unknown, model: Model, request?: Metadata) => Promise<unknown>;
}
interface QueryInput {
	readonly prompt: string | AsyncIterable<ObjectValue>;
	readonly options?: ObjectValue;
}
interface QueryHandle extends AsyncIterable<ObjectValue> {
	close(): void;
	interrupt(): Promise<unknown>;
}
type Query = (input: QueryInput) => QueryHandle;
interface Capture {
	readonly slot: string;
	readonly count: number;
	readonly snapshot: unknown;
	readonly basePrefixEqual: boolean;
	readonly historyEqual: boolean;
	readonly retryHookIdempotent: boolean;
	readonly historyShape: string[];
}
const MARKER = "REQUEST_RULES_PROBE ";
const BASE = "SYNTHETIC_STABLE_BASE";
const OVERRIDE = "SYNTHETIC_OVERRIDE_BASE";
const SYNTHETIC_TEXT = "SYNTHETIC_OK";
const SESSION = "00000000-0000-4000-8000-000000000181";
const USAGE = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
class ProbeFailure extends Error {
	constructor(readonly code: string) {
		super(code);
	}
}
function requireProbe(value: unknown, code: string): asserts value {
	if (!value) throw new ProbeFailure(code);
}
function object(value: unknown): ObjectValue {
	requireProbe(isRecord(value), "invalid_boundary_object");
	return value;
}
function isRecord(value: unknown): value is ObjectValue {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function slot(payload: unknown, api: string): { name: string; text: string; snapshot: unknown } {
	const p = object(payload);
	if (api === "openai-codex-responses") {
		requireProbe(typeof p.instructions === "string", "missing_codex_instructions");
		return { name: "instructions", text: p.instructions, snapshot: null };
	}
	const system = p.systemPrompt;
	if (typeof system === "string") return { name: "systemPrompt", text: system, snapshot: null };
	if (Array.isArray(system)) return { name: "systemPrompt", text: system.join("\n\n"), snapshot: null };
	const s = object(system);
	if (s.type === "preset") return { name: "systemPrompt.append", text: typeof s.append === "string" ? s.append : "", snapshot: s.snapshot ?? null };
	requireProbe(s.type === "custom", "unsupported_sdk_system_prompt");
	requireProbe(typeof s.prompt === "string" || Array.isArray(s.prompt), "invalid_sdk_custom_prompt");
	return { name: "systemPrompt.prompt", text: typeof s.prompt === "string" ? s.prompt : s.prompt.join("\n\n"), snapshot: s.snapshot ?? null };
}
function history(payload: unknown, api: string): unknown {
	const p = object(payload);
	return api === "openai-codex-responses" ? p.input : undefined;
}
function historyShape(payload: unknown): string[] {
	const input = object(payload).input;
	return Array.isArray(input) ? input.map((entry: unknown) => {
		const item = object(entry);
		return typeof item.type === "string" ? item.type : typeof item.role === "string" ? item.role : "unknown";
	}) : [];
}
function summarize(payload: unknown, undecorated: unknown, model: Model, kind: Kind | undefined, block: string): Capture {
	const before = slot(undecorated, model.api);
	const after = slot(payload, model.api);
	const count = after.text.split(`<${REQUEST_RULES_TAG}>`).length - 1;
	const again = applyRequestRules({ payload, model, streamKind: kind }, block);
	const end = `<${REQUEST_RULES_TAG}>\n${block}\n</${REQUEST_RULES_TAG}>`;
	const restored = kind === "main" ? after.text.slice(0, -end.length).replace(/\n\n$/, "") : after.text;
	return {
		slot: after.name, count, snapshot: after.snapshot,
		basePrefixEqual: restored === before.text,
		historyEqual: JSON.stringify(history(payload, model.api)) === JSON.stringify(history(undecorated, model.api)),
		retryHookIdempotent: JSON.stringify(again) === JSON.stringify(payload),
		historyShape: historyShape(payload),
	};
}
function checkCapture(capture: Capture, api: string, kind: Kind | undefined): void {
	requireProbe(capture.count === (kind === "main" ? 1 : 0), "instruction_count");
	requireProbe(capture.basePrefixEqual, "base_prefix_changed");
	requireProbe(capture.historyEqual, "provider_history_changed");
	requireProbe(capture.retryHookIdempotent, "retry_hook_not_idempotent");
	if (api === "claude-sdk-oauth" && kind === "main") requireProbe(capture.snapshot === false, "sdk_snapshot_not_false");
}
function assistant(model: Model, content: ObjectValue[] = [{ type: "text", text: SYNTHETIC_TEXT }]): Reply {
	return { role: "assistant", content, api: model.api, provider: model.provider, model: model.id, usage: USAGE, stopReason: "stop", timestamp: 0 };
}
function initial(prompt = "SYNTHETIC_FIRST"): Context {
	return { systemPrompt: BASE, messages: [{ role: "user", content: prompt, timestamp: 0 }] };
}
function toolContext(model: Model): Context {
	return {
		systemPrompt: BASE,
		messages: [
			...initial().messages,
			assistant(model, [{ type: "toolCall", id: "call_probe", name: "probe", arguments: {} }]),
			{ role: "toolResult", toolCallId: "call_probe", toolName: "probe", content: [{ type: "text", text: "SYNTHETIC_TOOL_RESULT" }], isError: false, timestamp: 0 },
		],
		tools: [{ name: "probe", description: "Synthetic boundary probe", parameters: { type: "object", properties: {} } }],
	};
}
function safeText(text: string): string {
	return text
		.replace(/(?:\/(?:Users|home)\/|[A-Z]:\\Users\\)[^\s"'<>]+/g, "~[redacted]")
		.replace(/\b(?:sk-|eyJ)[A-Za-z0-9_.-]+/g, "[redacted-token]")
		.replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "[redacted-email]")
		.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[redacted-address]")
		.replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[redacted-id]")
		.slice(0, 12_000);
}

export function createMockQuery(captureBoundary: (payload: unknown, model: Model) => void, current: () => Model | undefined, handles: Set<QueryHandle>, sdkInputs: { first: boolean; next: boolean; toolResult: boolean; count: number }[]): Query {
	return (input) => {
		const currentModel = current();
		requireProbe(currentModel, "missing_current_model");
		captureBoundary(input.options, currentModel);
		let closed = false;
		const stopped = Promise.withResolvers<IteratorResult<ObjectValue>>();
		const session = { ["session_" + "id"]: SESSION };
		const iterator = (async function* () {
			yield { type: "system", subtype: "init", ...session };
			const prompt = input.prompt;
			const prompts: AsyncIterable<ObjectValue> = typeof prompt === "string"
				? (async function* () { yield { message: { role: "user", content: prompt } }; })()
				: prompt;
			const source = prompts[Symbol.asyncIterator]();
			try {
				while (!closed) {
					const next = await Promise.race([source.next(), stopped.promise]);
					if (next.done || closed) return;
					const user = next.value;
					const serialized = JSON.stringify(user.message);
					const count = serialized.split(`<${REQUEST_RULES_TAG}>`).length - 1;
					requireProbe(count === 0, "sdk_history_contains_request_rules");
					sdkInputs.push({ first: serialized.includes("SYNTHETIC_FIRST"), next: serialized.includes("SYNTHETIC_NEXT"), toolResult: serialized.includes("SYNTHETIC_TOOL_RESULT"), count });
					// Echo the UUID before streaming, as the resident pump requires.
					yield { ...user, type: "user", isReplay: true, ...session, parent_tool_use_id: null };
					yield {
						type: "assistant", uuid: crypto.randomUUID(), ...session, parent_tool_use_id: null,
						message: { id: "synthetic-message", type: "message", role: "assistant", content: [{ type: "text", text: SYNTHETIC_TEXT }], model: "synthetic", stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
					};
					yield {
						type: "result", subtype: "success", is_error: false, result: SYNTHETIC_TEXT,
						uuid: crypto.randomUUID(), ...session, user_message_uuid: user.uuid,
						duration_ms: 0, duration_api_ms: 0, num_turns: 1, total_cost_usd: 0,
						stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 },
						modelUsage: {}, permission_denials: [],
					};
					if (process.env.SENPI_CLAUDE_SDK_OAUTH_RESUME !== "auto") return;
				}
			} finally {
				// Resident input controllers are closed by registry.closeSession.
				closed = true;
			}
		})();
		const handle: QueryHandle = {
			[Symbol.asyncIterator]: () => iterator,
			close: () => { closed = true; stopped.resolve({ done: true, value: undefined }); handles.delete(handle); },
			interrupt: async () => { handle.close(); return undefined; },
		};
		handles.add(handle);
		return handle;
	};
}
export function createCaptureFetch(captureBoundary: (payload: unknown, model: Model) => void, current: () => Model | undefined, nativeFetch: typeof fetch, live: boolean): typeof fetch {
	return Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
		const currentModel = current();
		requireProbe(currentModel, "missing_current_model");
		const request = new Request(input, init);
		const bytes = Buffer.from(await request.arrayBuffer());
		const raw = request.headers.get("content-encoding") === "zstd" ? zstdDecompressSync(bytes) : bytes;
		const payload: unknown = JSON.parse(raw.toString("utf8"));
		captureBoundary(payload, currentModel);
		if (live) return nativeFetch(input, init);
		const item = { type: "message", id: "msg_probe", role: "assistant", status: "completed", content: [{ type: "output_text", text: SYNTHETIC_TEXT, annotations: [] }] };
		const events = [
			{ type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
			{ type: "response.output_item.done", output_index: 0, item },
			{ type: "response.completed", response: { id: "resp_probe", status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
		];
		return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
	}, { preconnect: nativeFetch.preconnect });
}

export { BASE, OVERRIDE, SYNTHETIC_TEXT, SESSION, MARKER, ProbeFailure, requireProbe, object, slot, summarize, checkCapture, initial, toolContext, safeText };
export type { Kind, ObjectValue, Model, Context, Reply, Stream, StreamOptions, Capture, Query, QueryHandle };
export async function runMockCases(gpt: Model, claudeModel: Model, run: (name: string, model: Model, context: Context, kind?: Kind | "unspecified", resident?: boolean) => Promise<Reply>, home: string): Promise<void> {
		const first = await run("gpt-first", gpt, initial());
		await run("gpt-next", gpt, { systemPrompt: BASE, messages: [...initial().messages, first, { role: "user", content: "SYNTHETIC_NEXT", timestamp: 0 }] });
		await run("gpt-tool-continuation", gpt, toolContext(gpt));
		await run("gpt-auxiliary", gpt, initial(), "auxiliary");
		await run("gpt-unspecified-kind", gpt, initial(), "unspecified");
		for (const mode of ["full", "preset-append", "override"]) {
			process.env.SENPI_CLAUDE_SDK_OAUTH_SYSTEM_PROMPT_MODE = mode;
			process.env.SENPI_CLAUDE_SDK_OAUTH_TOKEN_INJECTION = "ambient";
			if (mode === "override") {
				const file = join(home, "synthetic-system.md");
				await writeFile(file, OVERRIDE, { mode: 0o600 });
				process.env.SENPI_CLAUDE_SDK_OAUTH_SYSTEM_PROMPT_FILE = file;
			}
			const response = await run(`claude-${mode}-first`, claudeModel, initial());
			await run(`claude-${mode}-next`, claudeModel, { systemPrompt: BASE, messages: [...initial().messages, response, { role: "user", content: "SYNTHETIC_NEXT", timestamp: 0 }] });
			await run(`claude-${mode}-tool-continuation`, claudeModel, toolContext(claudeModel));
			await run(`claude-${mode}-auxiliary`, claudeModel, initial(), "auxiliary");
		}
		process.env.SENPI_CLAUDE_SDK_OAUTH_SYSTEM_PROMPT_MODE = "full";
		process.env.SENPI_CLAUDE_SDK_OAUTH_TOKEN_INJECTION = "oauth-slots";
		await run("claude-managed-first", claudeModel, initial());
		process.env.SENPI_CLAUDE_SDK_OAUTH_RESUME = "auto";
		const residentFirst = await run("claude-resident-first", claudeModel, initial(), "main", true);
		await run("claude-resident-delta", claudeModel, { systemPrompt: BASE, messages: [...initial().messages, residentFirst, { role: "user", content: "SYNTHETIC_NEXT", timestamp: 0 }] }, "main", true);
}
