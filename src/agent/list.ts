import type { AgentDefinition } from "./definition.ts";

export interface AgentListEntry { readonly id: string; readonly name: string; readonly description: string; readonly convId: string; readonly link: string }

/**
 * The read-only list main sees: stable agent and conversation ids, name, one-line purpose and gateway-relative link.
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
		entries.push({ id, name: String(definition.fields.name), description: String(definition.fields.description), convId: conv.id, link: `/#conv=${encodeURIComponent(conv.id)}` });
	}
	return entries;
}
