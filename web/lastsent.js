// The one-line strip under the chat header shows the newest message the user sent in the current conversation.
// History pages arrive newest-first and then older ones on scroll, so only an event with a higher seq replaces it.

export function nextLastSent(prev, event) {
	const seq = typeof event.seq === "number" ? event.seq : Number.POSITIVE_INFINITY;
	if (prev && prev.seq > seq) return prev;
	const images = Array.isArray(event.data?.images) ? event.data.images.length : 0;
	return { seq, text: String(event.data?.text ?? ""), images };
}

export function lastSentLabel(rec) {
	if (!rec) return "";
	const text = rec.text.replace(/\s+/g, " ").trim();
	const image = rec.images > 0 ? `[이미지 ${rec.images}장]` : "";
	return [image, text].filter(Boolean).join(" ");
}

export function lastSentTooltip(rec) {
	if (!rec) return "";
	const image = rec.images > 0 ? `[이미지 ${rec.images}장]` : "";
	return [image, rec.text.trim()].filter(Boolean).join("\n");
}
