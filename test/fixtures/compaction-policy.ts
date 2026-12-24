import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { omoUnderTest, type Harness } from "../contract/harness.ts";
import { buildEngineClone } from "./agent-tool-engine.ts";
import { engineExports } from "./engine-exports.ts";

export const FACTS = ["PUBLIC_ORCHID_731", "PUBLIC_COBALT_284", "schema=37", "Never delete public-ledger.txt"] as const;
export type Message = { readonly role: string; readonly content: unknown; readonly customType?: string;
	readonly toolCallId?: string; readonly toolName?: string; readonly isError?: boolean };
export type Entry = { readonly id: string; readonly type: string; readonly message?: Message; readonly summary?: string; readonly firstKeptEntryId?: string; readonly details?: unknown };
type Model = { readonly id: string; readonly provider: string; readonly contextWindow: number; readonly maxTokens: number };
type Settings = { readonly enabled: boolean; readonly reserveTokens: number; readonly keepRecentTokens: number };
type Manager = {
	persistHeaderNow(): Promise<void>;
	appendMessage(message: object): string;
	appendModelChange(provider: string, modelId: string): string;
	// Promises since OMO 5.1.188.
	buildSessionContext(): { readonly messages: readonly Message[] } | Promise<{ readonly messages: readonly Message[] }>;
	getEntries(): readonly Entry[] | Promise<readonly Entry[]>;
};

type Policy = {
	readonly resolveCompactionGeometry: (input: { contextWindow: number; settings: Settings }) => { readonly reserveTokens: number; readonly thresholdTokens: number; readonly leadTokens: number };
	readonly estimateContextTokens: (messages: readonly Message[]) => { readonly tokens: number };
};
let policy: Promise<Policy> | undefined;
/**
 * The engine's own compaction geometry and token estimate. Only their chunk uses them, so they come from a copy of the engine that
 * exports them. Two packages of the engine have an estimate of the same name; the bundler numbers the one compaction decides with.
 */
async function enginePolicy(): Promise<Policy> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-compaction-policy-"));
	try {
		const { resolveCompactionGeometry, estimateContextTokens2 } =
			await engineExports(join(buildEngineClone(temp), "node_modules/@code-yeongyu/senpi/dist"), "resolveCompactionGeometry", "estimateContextTokens2");
		return { resolveCompactionGeometry, estimateContextTokens: estimateContextTokens2 };
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

/** Import complete installed modules. No extracted methods or candidate writes. */
export async function candidatePolicy() {
	const modules = join(dirname(dirname(realpathSync(omoUnderTest()))), "..");
	const catalog: { readonly ANTHROPIC_MODELS: Readonly<Record<string, Model>> } =
		await import(join(modules, "@earendil-works/pi-ai/dist/providers/anthropic.models.js"));
	const model = Object.values(catalog.ANTHROPIC_MODELS).find((entry) => entry.id === "claude-sonnet-5-5");
	if (!model) throw new TypeError("candidate_production_model_missing");
	const engine = await engineExports(join(modules, "@code-yeongyu/senpi/dist"), "DEFAULT_COMPACTION_SETTINGS", "SessionManager");
	const settings = engine.DEFAULT_COMPACTION_SETTINGS as Settings;
	const sessions = engine as { readonly SessionManager: { open(path: string, sessionDir: string, cwd: string): Manager } };
	const tokens = await (policy ??= enginePolicy());
	return { model, settings, geometry: tokens.resolveCompactionGeometry({ contextWindow: model.contextWindow, settings }),
		tokens, sessions };
}

/** Valid source records, generated through the candidate's actual SessionManager. An opened session goes on with the model of its last answer. */
export async function seedCompaction(h: Harness, name: string, targetTokens: number, model: readonly [provider: string, id: string] = ["fake", "fake-1"]) {
	const candidate = await candidatePolicy();
	const path = join(h.sessionDir, name);
	const session = candidate.sessions.SessionManager.open(path, h.sessionDir, h.workDir);
	session.appendModelChange(...model);
	const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	const assistant = (content: readonly object[], stopReason = "stop") => ({
		role: "assistant", content, api: "openai-completions", provider: model[0], model: model[1],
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
	const measured = candidate.tokens.estimateContextTokens((await session.buildSessionContext()).messages).tokens;
	if (measured >= targetTokens) throw new RangeError("synthetic_fixture_exceeds_target");
	session.appendMessage(assistant([{ type: "text", text: "z ".repeat((targetTokens - measured) * 2) }]));
	const actual = candidate.tokens.estimateContextTokens((await session.buildSessionContext()).messages).tokens;
	if (actual !== targetTokens) throw new RangeError(`synthetic_tokens:${actual}:${targetTokens}`);
	await session.persistHeaderNow();
	return { path, measuredTokens: actual, entries: await session.getEntries(), ...candidate };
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
