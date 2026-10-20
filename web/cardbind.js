// Which chat cards show one decision (bug 154). A question that is rebound (for example after a session change) gets a
// new card that keeps the same decision id, so one decision can own several cards. Every one of them must follow the
// canonical decision; updating only the first left the others open or stuck at "확인 중…" after the answer was delivered.

/**
 * Every mounted card of a decision: the cards that carry its explicit id, else the id-less cards of its original action
 * alias. A card bound to another decision never matches.
 */
export function cardsOfDecision(cards, decisionId, aliasActionId) {
	const list = [...cards];
	const explicit = list.filter((card) => card.dataset.decisionId === decisionId);
	if (explicit.length > 0) return explicit;
	return list.filter((card) => card.dataset.actionId === aliasActionId &&
		(card.dataset.decisionId === undefined || card.dataset.decisionId === decisionId));
}
