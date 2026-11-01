import strings from "./i18n/turn-stats.js";
import { registerStrings, t } from "./i18n.js";

registerStrings(strings);
/** Unknown fields are omitted, not rendered as zero. Model time excludes tools and wall time. */
export function turnStatsLabel(stats) {
	if (!stats || typeof stats !== "object") return "";
	const parts = [];
	if (Number.isFinite(stats.tokensPerSecond) && stats.tokensPerSecond > 0) parts.push(`TPS ${stats.tokensPerSecond.toFixed(1)} tok/s`);
	if (Number.isFinite(stats.modelDurationMs) && stats.modelDurationMs > 0) parts.push(t("turnStats.model", { seconds: (stats.modelDurationMs / 1000).toFixed(1) }));
	if (Number.isFinite(stats.cacheHitPercent) && stats.cacheHitPercent >= 0 && stats.cacheHitPercent <= 100) parts.push(t("turnStats.cache", { percent: stats.cacheHitPercent.toFixed(1) }));
	return parts.join(" · ");
}

/**
 * One transcript in one gateway origin. Nothing is shared in storage or across app instances.
 * Keep unmatched stats until their final's older page arrives; never fall back to the latest row.
 */
export function createTurnStats() {
	let conv = null;
	const rows = new Map();
	const labels = new Map();
	function draw(key) {
		const body = rows.get(key);
		const label = labels.get(key);
		if (!body || !label || body.querySelector(".turn-stats")) return;
		const line = body.ownerDocument.createElement("div");
		line.className = "turn-stats";
		// Generated content stays out of selection text and ordinary transcript text exports.
		// The accessible name still exposes the same metadata to assistive technology.
		line.dataset.label = label;
		line.setAttribute("role", "note");
		line.setAttribute("aria-label", label);
		body.appendChild(line);
	}
	return {
		reset(nextConv) {
			conv = nextConv;
			rows.clear();
			labels.clear();
		},
		accept(event, body) {
			if (!event || event.conv !== conv || !event.data) return;
			const data = event.data;
			if (typeof data.itemId !== "string" || !data.itemId) return;
			const seq = event.type === "message.final" ? event.seq : data.messageSeq;
			if (!Number.isInteger(seq) || seq <= 0) return;
			const key = JSON.stringify([data.itemId, seq]);
			if (event.type === "message.final") {
				if (!body) return;
				rows.set(key, body);
				draw(key);
			} else if (event.type === "message.stats") {
				if (typeof data.turnId !== "string" || !data.turnId) return;
				const label = turnStatsLabel(data.stats);
				if (!label) return;
				if (!labels.has(key)) labels.set(key, label);
				draw(key);
			}
		},
	};
}
