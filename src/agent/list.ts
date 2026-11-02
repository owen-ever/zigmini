import type { AgentDefinition } from "./definition.ts";

export interface AgentListEntry { readonly name: string; readonly description: string; readonly link: string }

/**
 * The read-only list main sees: name, one-line purpose and the gateway-relative web link of the conversation.
 * `visible` holds only non-hidden conversations, so a trashed agent (hidden conversation) never appears.
 * Definition body and knowledge are never part of the result.
 */
export function agentList(
	agents: readonly { readonly id: string; readonly definition: AgentDefinition }[],
	visible: readonly { readonly id: string; readonly agentId?: string | null }[],
): AgentListEntry[] {
	const entries: AgentListEntry[] = [];
	for (const { id, definition } of agents) {
		const conv = visible.find((row) => row.agentId === id);
		if (!conv) continue;
		entries.push({ name: String(definition.fields.name), description: String(definition.fields.description), link: `/#conv=${encodeURIComponent(conv.id)}` });
	}
	return entries;
}
