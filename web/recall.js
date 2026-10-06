// ArrowUp/ArrowDown in the chat input walks the messages the user sent, like a shell history.
// Only a plain key with a collapsed caret counts: ArrowUp on the first line, ArrowDown on the last line while
// walking. Anything else (IME composition, modifiers, a selection, a caret between lines) is normal editing.

export function createRecall() {
	return { index: -1, draft: "" };
}

export function resetRecall(rec) {
	rec.index = -1;
	rec.draft = "";
}

export function recallKey(ev, input, rec, history) {
	if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return null;
	if (input.selectionStart !== input.selectionEnd) return null;
	const caret = input.selectionStart;
	if (ev.key === "ArrowUp") {
		if (input.value.slice(0, caret).includes("\n")) return null;
		if (rec.index + 1 >= history.length) return null;
		if (rec.index === -1) rec.draft = input.value;
		rec.index += 1;
		return history[history.length - 1 - rec.index];
	}
	if (ev.key === "ArrowDown") {
		if (rec.index === -1 || input.value.slice(caret).includes("\n")) return null;
		rec.index -= 1;
		return rec.index === -1 ? rec.draft : history[history.length - 1 - rec.index];
	}
	return null;
}
