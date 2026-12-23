import dict from "./i18n/lastsent.js";
import { registerStrings, t } from "./i18n.js";
import { splitMode } from "./sendmode.js";

registerStrings(dict);

// The one-line strip under the chat header shows the newest message the user sent in the current conversation.
// History pages arrive newest-first and then older ones on scroll, so only an event with a higher seq replaces it.

/**
 * Bug 91: a confirmation-inbox command to main (ZGW_DECISION_COMMAND: recheck, answer, cancel) is stored as a user
 * message that carries `decision_operation`. It is internal: the chat and this strip skip it; the event panel shows it.
 */
export function decisionCommand(event) {
	const data = event?.data;
	return event?.type === "message.user" && typeof data === "object" && data !== null && Object.hasOwn(data, "decision_operation");
}

export function nextLastSent(prev, event) {
	if (decisionCommand(event)) return prev;
	const seq = typeof event.seq === "number" ? event.seq : Number.POSITIVE_INFINITY;
	if (prev && prev.seq > seq) return prev;
	const images = Array.isArray(event.data?.images) ? event.data.images.length : 0;
	const references = Array.isArray(event.data?.references) ? event.data.references.length : 0;
	return { seq, text: splitMode(String(event.data?.text ?? "")).text, images, references };
}

export function lastSentLabel(rec) {
	if (!rec) return "";
	const text = rec.text.replace(/\s+/g, " ").trim();
	const image = rec.images > 0 ? t("lastsent.images", { count: rec.images }) : "";
	const references = rec.references > 0 ? t("lastsent.references", { count: rec.references }) : "";
	return [references, image, text].filter(Boolean).join(" ");
}

export function lastSentTooltip(rec) {
	if (!rec) return "";
	const image = rec.images > 0 ? t("lastsent.images", { count: rec.images }) : "";
	const references = rec.references > 0 ? t("lastsent.references", { count: rec.references }) : "";
	return [references, image, rec.text.trim()].filter(Boolean).join("\n");
}
