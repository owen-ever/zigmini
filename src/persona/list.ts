import type { PersonaDefinition } from "./definition.ts";

export interface PersonaListEntry { readonly name: string; readonly description: string; readonly link: string }

/**
 * The read-only list main sees: name, one-line purpose and the gateway-relative web link of the conversation.
 * `visible` holds only non-hidden conversations, so a trashed persona (hidden conversation) never appears.
 * Definition body and knowledge are never part of the result.
 */
export function personaList(
	personas: readonly { readonly id: string; readonly definition: PersonaDefinition }[],
	visible: readonly { readonly id: string; readonly personaId?: string | null }[],
): PersonaListEntry[] {
	const entries: PersonaListEntry[] = [];
	for (const { id, definition } of personas) {
		const conv = visible.find((row) => row.personaId === id);
		if (!conv) continue;
		entries.push({ name: String(definition.fields.name), description: String(definition.fields.description), link: `/#conv=${encodeURIComponent(conv.id)}` });
	}
	return entries;
}
