export function cardsOfDecision<T extends { readonly dataset: { decisionId?: string; actionId?: string } }>(
	cards: Iterable<T>, decisionId: string, aliasActionId: string,
): T[];
