export type Block = { readonly type: string; readonly text?: string; readonly raw?: object };
export type Message = { readonly role: string; readonly content: string | readonly Block[]; readonly timestamp: number; readonly stopReason?: string; readonly provider?: string; readonly model?: string; readonly api?: string; readonly responseModel?: string; readonly usage?: object };
export type Entry = { readonly id: string; readonly parentId: string | null; readonly type: string; readonly timestamp: string; readonly message?: Message; readonly summary?: string; readonly firstKeptEntryId?: string; readonly tokensBefore?: number; readonly details?: Details };
export type SourceText = { readonly id: string; readonly text: string };
export type Protection = { readonly taskIntent?: string; readonly sources: readonly SourceText[] };
export type Details = { readonly schema?: string; readonly taskIntent?: string; readonly intentProtection?: Protection; readonly replacementInput?: readonly object[]; readonly origin?: object; readonly requestedProvider?: string; readonly requestedModel?: string; readonly observedProvider?: string; readonly observedModel?: string; readonly selectionMode?: string };
export type Result = { readonly summary: string; readonly firstKeptEntryId: string; readonly tokensBefore: number; readonly details: Details };
export type Model = { readonly id: string; readonly provider: string; readonly api: string; readonly contextWindow: number; readonly maxTokens: number; readonly baseUrl: string; readonly input: readonly string[]; readonly reasoning: boolean; readonly compat?: object };
export const ANCHOR = "ORIGINAL_REQUEST: Build PUBLIC_ATLAS_71.\nTASK_TYPE: software implementation\nMUST_PRESERVE: schema 23; do not delete the archive.\n" + "保全🧭é\n".repeat(700) + "PUBLIC_END_72";
export const DIRECTION = "Change direction explicitly: stop building and audit PUBLIC_BEACON_74 instead. Keep schema 23 and do not delete the archive.";
export const LOCAL = "For this answer only, do not repeat the original request. This restriction expires after this answer.";
export const OPAQUE = "PUBLIC_OPAQUE_ENVELOPE";
export const MODEL: Model = { id: "claude-sonnet-4-6", provider: "anthropic-subscription", api: "anthropic-messages", contextWindow: 200000, maxTokens: 32768, baseUrl: "https://api.example.com", input: ["text"], reasoning: false };
export const REMOTE_MODEL: Model = { ...MODEL, id: "gpt-5.6-luna", provider: "openai", api: "openai-responses", contextWindow: 400000, baseUrl: "https://api.example.com/v1", compat: { supportsRemoteCompactionV2: false, supportsWebSocket: false } };
export const assistant = (text: string, timestamp: number, model = MODEL): Message => ({
	role: "assistant", content: [{ type: "text", text }], timestamp, stopReason: "stop",
	api: model.api, provider: model.provider, model: model.id,
	usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
});
export function transcript(): Entry[] {
	const messages: Message[] = [
		{ role: "user", content: [{ type: "text", text: ANCHOR }], timestamp: 1 },
		assistant("Public design work.\n" + "public implementation record ".repeat(3000), 2),
		{ role: "user", content: [{ type: "text", text: DIRECTION }], timestamp: 3 },
		assistant("Public audit work.\n" + "public audit record ".repeat(3000), 4),
		{ role: "user", content: [{ type: "text", text: LOCAL }], timestamp: 5 },
		assistant("Public answer.\n" + "public checked record ".repeat(3000), 6),
		{ role: "user", content: "Continue the audit under the durable constraints.", timestamp: 7 },
		assistant("Public audit continuation.\n" + "public continuation record ".repeat(3000), 8),
	];
	return messages.map((message, index) => ({ id: `public-source-${index + 1}`, parentId: index ? `public-source-${index}` : null,
		type: "message", timestamp: new Date(index + 1).toISOString(), message }));
}
