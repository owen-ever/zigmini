import { registerStrings, t } from "./i18n.js";
import { splitMode } from "./sendmode.js";
import strings from "./i18n/reference.js";

registerStrings(strings);

// Message references (backlog 28): a right-click (or the row's reference button) on a stored message of the open conversation
// adds it as a removable tag above the composer. A send carries the sources' stored event seqs
// (`input.text.data.references`); the gateway stores canonical snapshots on the user message
// (`message.user.data.references`), which history shows as quotes. Nothing is copied into the draft text.

export const MAX_REFERENCES = 4;
// The gateway forwards the tagged sources' images with the new attachments and admits at most this many in one message.
export const MAX_IMAGES = 4;
// The assistant label is the agent's profile name (improvement 87): app.js passes `{ ...ROLE_LABELS, assistant: agentName }`.
export const ROLE_LABELS = { get user() { return t("reference.user"); }, assistant: "zigmini" };
export const NOTICES = Object.defineProperties({}, {
	duplicate: { enumerable: true, get: () => t("reference.duplicate") },
	full: { enumerable: true, get: () => t("reference.full", { count: MAX_REFERENCES }) },
	locked: { enumerable: true, get: () => t("reference.locked") },
	images: { enumerable: true, get: () => t("reference.images", { count: MAX_IMAGES }) },
});

/** The words of a source as the chat shows them: a user's text without the skill command of its send mode. */
function shownText(role, text) {
	return role === "user" ? splitMode(text).text : text;
}

/**
 * The reference a stored chat event can be the source of, or null. Only an event with a stored seq counts: a user
 * message with text or images, or a finished reply (message.final) with text. Deltas, thinking, system lines, progress
 * and question/permission rows never do.
 */
export function referenceSource(event) {
	if (!event || typeof event !== "object" || !Number.isInteger(event.seq)) return null;
	const data = event.data && typeof event.data === "object" ? event.data : {};
	const text = typeof data.text === "string" ? data.text : "";
	if (event.type === "message.user") {
		const images = imageNames(data.images);
		if (!text.trim() && images.length === 0) return null;
		return { seq: event.seq, role: "user", text: shownText("user", text), images };
	}
	if (event.type === "message.final") {
		if (!text.trim()) return null;
		return { seq: event.seq, role: "assistant", text, images: [] };
	}
	return null;
}

function imageNames(list) {
	return Array.isArray(list) ? list.filter((name) => typeof name === "string") : [];
}

/** One line for a tag: the image count first, then the text with its whitespace collapsed (CSS clips the rest). */
export function referenceLabel(ref) {
	const image = ref.images.length > 0 ? t("reference.imageCount", { count: ref.images.length }) : "";
	return [image, ref.text.replace(/\s+/g, " ").trim()].filter(Boolean).join(" ");
}

export function referenceTitle(ref) {
	const image = ref.images.length > 0 ? t("reference.imageCount", { count: ref.images.length }) : "";
	return [image, ref.text.trim()].filter(Boolean).join("\n");
}

export function createReferences() {
	return { conv: null, items: [], locked: false, notice: "" };
}

/**
 * Adds [source] as a tag of [conv]. Tags of another conversation never carry over. Returns "added", or why not: the
 * same message is already tagged, the tray is full, or an image upload holds the tags; the reason is also left as the
 * tray's notice until the next change.
 */
export function addReference(refs, conv, source) {
	if (refs.locked) {
		refs.notice = NOTICES.locked;
		return "locked";
	}
	if (refs.conv !== conv) {
		refs.items = [];
		refs.conv = conv;
	}
	if (refs.items.some((r) => r.seq === source.seq)) {
		refs.notice = NOTICES.duplicate;
		return "duplicate";
	}
	if (refs.items.length >= MAX_REFERENCES) {
		refs.notice = NOTICES.full;
		return "full";
	}
	refs.items.push({ seq: source.seq, role: source.role, text: source.text, images: [...source.images] });
	refs.notice = "";
	return "added";
}

export function removeReference(refs, seq) {
	if (refs.locked) return false;
	const at = refs.items.findIndex((r) => r.seq === seq);
	if (at === -1) return false;
	refs.items.splice(at, 1);
	refs.notice = "";
	return true;
}

export function clearReferences(refs) {
	refs.items = [];
	refs.conv = null;
	refs.notice = "";
}

export function referenceSeqs(refs) {
	return refs.items.map((r) => r.seq);
}

/** The images one send would carry: each tagged source's images once, plus the new attachments. */
export function plannedImages(refs, attachments) {
	return new Set(refs.items.flatMap((r) => r.images)).size + attachments;
}

/** input.text data: the typed text, then the uploaded image names and the reference seqs, each only when there are any. */
export function inputData(text, { images = [], references = [] } = {}) {
	const data = { text };
	if (images.length) data.images = images;
	if (references.length) data.references = references;
	return data;
}

/**
 * What a composer send does with [text] and [attachments] new images: nothing, a refusal when the images would exceed
 * what the gateway admits (the draft and tags stay), an upload of the attachments first, a local web command (only
 * without references, as before), or an input.text send. With references a web command goes out as text, and text may
 * be empty.
 */
export function planSend(text, refs, parseCommand, attachments = 0) {
	const trimmed = text.trim();
	const references = referenceSeqs(refs);
	if (plannedImages(refs, attachments) > MAX_IMAGES) return { kind: "blocked", notice: NOTICES.images };
	if (attachments > 0) return { kind: "upload", text: trimmed, references };
	if (references.length === 0) {
		if (!trimmed) return { kind: "none" };
		const command = parseCommand(trimmed);
		if (command) return { kind: "command", command };
		return { kind: "send", data: inputData(trimmed) };
	}
	return { kind: "send", data: inputData(trimmed, { references }) };
}

/** The stored snapshots a sent user message carries, keeping only what the gateway shaped as one. */
export function sentReferences(data) {
	const list = Array.isArray(data?.references) ? data.references : [];
	const out = [];
	for (const r of list) {
		if (!r || typeof r !== "object" || !Number.isInteger(r.seq) || (r.role !== "user" && r.role !== "assistant") || typeof r.text !== "string") continue;
		out.push({ seq: r.seq, role: r.role, text: shownText(r.role, r.text), images: imageNames(r.images) });
	}
	return out;
}

// A source row's data comes from its event, never read back from what the row shows.
const rowSources = new WeakMap();

/** Marks [row] as a source and gives it the reference button: the keyboard route to the same tag as a right-click. */
export function markReferenceable(row, source) {
	rowSources.set(row, source);
	row.dataset.refSeq = String(source.seq);
	if (row.querySelector(".msg-ref-btn")) return;
	const button = document.createElement("button");
	button.type = "button";
	button.className = "msg-ref-btn";
	button.textContent = t("reference.button");
	button.title = t("reference.buttonTitle");
	row.querySelector(".msg-head")?.append(button);
}

export function rowSource(row) {
	return (row && rowSources.get(row)) ?? null;
}

function referenceChip(ref, locked, onRemove, labels) {
	const chip = document.createElement("li");
	chip.className = "ref-tag";
	chip.tabIndex = 0;
	chip.dataset.seq = String(ref.seq);
	chip.title = referenceTitle(ref);
	chip.setAttribute("aria-keyshortcuts", "Delete Backspace");
	const label = referenceLabel(ref);
	const role = document.createElement("span");
	role.className = "ref-tag-role";
	role.dataset.role = ref.role;
	role.textContent = labels[ref.role];
	const text = document.createElement("span");
	text.className = "ref-tag-text";
	text.textContent = label;
	const remove = document.createElement("button");
	remove.type = "button";
	remove.className = "ref-tag-remove";
	remove.textContent = "×";
	remove.title = t("reference.remove");
	remove.setAttribute("aria-label", t("reference.removeLabel", { label }));
	remove.disabled = locked;
	remove.onclick = () => onRemove(ref.seq, chip);
	chip.addEventListener("keydown", (ev) => {
		if (ev.key !== "Delete" && ev.key !== "Backspace") return;
		ev.preventDefault();
		if (!locked) onRemove(ref.seq, chip);
	});
	chip.append(role, text, remove);
	return chip;
}

/**
 * Draws the tray: one focusable chip per tag (Delete/Backspace or its button removes it, both idle while locked), then
 * the notice in the live status region. The tray hides when there is neither. [labels] names each role (ROLE_LABELS with
 * the agent's current name as `assistant`).
 */
export function renderReferenceTray({ tray, list, note }, refs, onRemove, labels = ROLE_LABELS) {
	list.replaceChildren(...refs.items.map((ref) => referenceChip(ref, refs.locked, onRemove, labels)));
	note.textContent = refs.notice;
	tray.hidden = refs.items.length === 0 && !refs.notice;
}

/** The quotes a stored user message shows for the references it carried; text goes in as DOM text only. */
export function sentReferenceBlock(list, labels = ROLE_LABELS) {
	const block = document.createElement("div");
	block.className = "msg-refs";
	for (const ref of list) {
		const quote = document.createElement("div");
		quote.className = "msg-ref";
		quote.title = referenceTitle(ref);
		quote.dataset.seq = String(ref.seq);
		const role = document.createElement("span");
		role.className = "msg-ref-role";
		role.dataset.role = ref.role;
		role.textContent = labels[ref.role];
		const text = document.createElement("span");
		text.className = "msg-ref-text";
		text.textContent = referenceLabel(ref);
		quote.append(role, text);
		block.append(quote);
	}
	return block;
}
