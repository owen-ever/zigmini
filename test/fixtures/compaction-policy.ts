import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { omoUnderTest, type Harness } from "../contract/harness.ts";

export const FACTS = ["PUBLIC_ORCHID_731", "PUBLIC_COBALT_284", "schema=37", "Never delete public-ledger.txt"] as const;
export type Message = { readonly role: string; readonly content: unknown; readonly customType?: string;
	readonly toolCallId?: string; readonly toolName?: string; readonly isError?: boolean };
export type Entry = { readonly id: string; readonly type: string; readonly message?: Message; readonly summary?: string; readonly firstKeptEntryId?: string };
type Model = { readonly id: string; readonly provider: string; readonly contextWindow: number; readonly maxTokens: number };
type Settings = { readonly enabled: boolean; readonly reserveTokens: number; readonly keepRecentTokens: number };
type Manager = {
	persistHeaderNow(): Promise<void>;
	appendMessage(message: object): string;
	appendModelChange(provider: string, modelId: string): string;
	buildSessionContext(): { readonly messages: readonly Message[] };
	getEntries(): readonly Entry[];
};

/** Import complete installed modules. No extracted methods or candidate writes. */
export async function candidatePolicy() {
	const modules = join(dirname(dirname(realpathSync(omoUnderTest()))), "..");
	const core = join(modules, "@code-yeongyu/senpi/dist/core");
	const catalog: { readonly ANTHROPIC_MODELS: Readonly<Record<string, Model>> } =
		await import(join(modules, "@earendil-works/pi-ai/dist/providers/anthropic.models.js"));
	const model = Object.values(catalog.ANTHROPIC_MODELS).find((entry) => entry.id === "claude-sonnet-5-5");
	if (!model) throw new TypeError("candidate_production_model_missing");
	const settings: { readonly DEFAULT_COMPACTION_SETTINGS: Settings } = await import(join(core, "compaction/compaction-settings.js"));
	const geometry: { resolveCompactionGeometry(input: { contextWindow: number; settings: Settings }): {
		readonly reserveTokens: number; readonly thresholdTokens: number; readonly leadTokens: number;
	} } = await import(join(core, "extensions/builtin/compaction/orchestration.js"));
	const tokens: { estimateContextTokens(messages: readonly Message[]): { readonly tokens: number } } =
		await import(join(core, "compaction/compaction.js"));
	const sessions: { readonly SessionManager: { open(path: string, sessionDir: string, cwd: string): Manager } } =
		await import(join(core, "session-manager.js"));
	return { model, settings: settings.DEFAULT_COMPACTION_SETTINGS,
		geometry: geometry.resolveCompactionGeometry({ contextWindow: model.contextWindow, settings: settings.DEFAULT_COMPACTION_SETTINGS }),
		tokens, sessions };
}

/** Valid source records, generated through the candidate's actual SessionManager. */
export async function seedCompaction(h: Harness, name: string, targetTokens: number) {
	const candidate = await candidatePolicy();
	const path = join(h.sessionDir, name);
	const session = candidate.sessions.SessionManager.open(path, h.sessionDir, h.workDir);
	session.appendModelChange("fake", "fake-1");
	const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	const assistant = (content: readonly object[], stopReason = "stop") => ({
		role: "assistant", content, api: "openai-completions", provider: "fake", model: "fake-1",
		usage, stopReason, timestamp: 0,
	});
	session.appendMessage({ role: "user", content: `Build the public ledger. ${FACTS.join("\n")}`, timestamp: 0 });
	for (let index = 0; index < 32; index++) {
		session.appendMessage(assistant([{ type: "toolCall", id: `public-read-${index}`, name: "read", arguments: { path: "public-ledger.txt" } }], "toolUse"));
		session.appendMessage({ role: "toolResult", toolCallId: `public-read-${index}`, toolName: "read",
			content: [{ type: "text", text: `public fixture row ${index}` }], isError: false, timestamp: 0 });
		session.appendMessage(assistant([{ type: "text", text: "public synthetic software record. ".repeat(Math.floor(targetTokens / 300)) }]));
		session.appendMessage({ role: "user", content: `Continue public batch ${index}.`, timestamp: 0 });
	}
	const measured = candidate.tokens.estimateContextTokens(session.buildSessionContext().messages).tokens;
	if (measured >= targetTokens) throw new RangeError("synthetic_fixture_exceeds_target");
	session.appendMessage(assistant([{ type: "text", text: "z ".repeat((targetTokens - measured) * 2) }]));
	const actual = candidate.tokens.estimateContextTokens(session.buildSessionContext().messages).tokens;
	if (actual !== targetTokens) throw new RangeError(`synthetic_tokens:${actual}:${targetTokens}`);
	await session.persistHeaderNow();
	return { path, measuredTokens: actual, entries: session.getEntries(), ...candidate };
}

export async function snapshot(h: Harness, sessionId: string) {
	const records = await h.omo.command<{ readonly entries: readonly Entry[] }>("get_entries", { sessionId });
	const active = await h.omo.command<{ readonly messages: readonly Message[] }>("get_messages", { sessionId });
	return { records: records.entries, active: active.messages };
}

/** Seed valid public source history through the existing native RPC, not an oversized provider output. */
export async function appendContinuityHistory(h: Harness, sessionId: string): Promise<void> {
	const { entries } = await h.omo.command<{ entries: { id: string }[] }>("get_entries", { sessionId });
	let parentId = entries.at(-1)?.id ?? null;
	for (let index = 0; index < 13; index++) {
		const id = crypto.randomUUID();
		await h.omo.command("append_session_entry", {
			sessionId,
			entry: {
				type: "message", id, parentId, timestamp: new Date(1_770_000_000_000 + index).toISOString(),
				message: {
					role: "assistant", api: "openai-completions", provider: "fake", model: "fake-1",
					content: [{ type: "text", text: `Public synthetic history ${index}.\n${"x".repeat(32_000)}` }],
					stopReason: "stop", timestamp: 1_770_000_000_000 + index,
					usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
				},
			},
		});
		parentId = id;
	}
}

/** Context meaning, not mutable diagnostics, billing or reconstructed timestamps. */
export function workingProjection(messages: readonly Message[]) {
	return messages.map((message) => ({ role: message.role, content: message.content,
		customType: message.customType, toolCallId: message.toolCallId,
		toolName: message.toolName, isError: message.isError }));
}

/** Only caller-selected public observations are persisted; never raw harness logs. */
export function evidence(group: "task-7-continuity" | "task-7-failure", name: string, observation: object): void {
	const root = process.env.ZGW_COMPACTION_RUNTIME_EVIDENCE;
	if (!root) return;
	const directory = join(root, group);
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, `${name}.json`), `${JSON.stringify(observation, null, 2)}\n`);
}
