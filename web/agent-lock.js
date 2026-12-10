// The registered-agent lock on the web (improvement 592; the gateway side is src/agent/lock.ts). While the gateway keeps
// agents locked, every agent API request answers HTTP 423 with { "error": "agents_locked" }, and a message or a new
// session for an agent's conversation is refused with an `error` envelope whose message is the same code. Only decisions
// and the two small locked views live here, with no i18n import: app.js hands in `document` and `t`, and the texts are
// the `agents.locked.*` keys of web/i18n/agents.js. Nothing here says whether a gateway is locked: the page learns that
// from the answer to its agent list request alone.

const LOCKED_STATUS = 423;
const LOCKED_CODE = "agents_locked";

/** A failed agent API request as app.js agentApi throws it (`status`, `code`): true only for the lock's refusal. */
export function lockedFailure(failure) {
	return failure?.status === LOCKED_STATUS && failure?.code === LOCKED_CODE;
}

/** The chat line for an `error` envelope the lock refused, in the caller's language; null for any other error. */
export function lockedErrorLine(data, t) {
	return data?.message === LOCKED_CODE ? t("agents.locked.error") : null;
}

/** While agents are locked only a conversation that belongs to no agent opens: main, or a row the page does not hold yet. */
export function selectableWhileLocked(conversation) {
	return !conversation?.agentId;
}

/** Writes a dictionary text with its key (data-i18n), so applyI18n of web/i18n.js redraws it when the language changes. */
function say(el, key, t) {
	el.setAttribute("data-i18n", key);
	el.textContent = t(key);
	return el;
}

/** The sidebar group's only row while agents are locked: one plain line with the empty row's look, never a control. */
export function lockedRow(document, t) {
	const row = say(document.createElement("li"), "agents.locked.side", t);
	row.className = "agent-empty agent-locked";
	return row;
}

/** The agents dialog's only content while agents are locked: the heading and what stays, drawn like its other sections. */
export function lockedPanel(document, t) {
	const panel = document.createElement("section");
	panel.className = "pe-section agent-locked-panel";
	const label = document.createElement("div");
	label.className = "section-label";
	label.append(say(document.createElement("span"), "agents.locked.title", t));
	const body = say(document.createElement("p"), "agents.locked.body", t);
	body.className = "pe-note";
	panel.append(label, body);
	return panel;
}
