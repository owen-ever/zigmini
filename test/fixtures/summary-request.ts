/** Words of the engine's prompt for a conversation summary (extensions/builtin/compaction/prompts.ts); 5.1.79 and 5.1.188 share them. */
const PROMPT = "The structured output portion MUST be wrapped as";

/**
 * True for a request that asks a fake model to summarize the conversation. Engine 5.1.188 sends a summary without tools, and then without
 * `tool_choice: "none"` too, so only the prompt tells it from a turn.
 */
export function isSummaryRequest(toolChoice: unknown, messages: readonly { readonly role: string }[]): boolean {
	return toolChoice === "none" || (JSON.stringify(messages.filter((message) => message.role === "user").at(-1)) ?? "").includes(PROMPT);
}
