// The user's profile nickname: shown in the sidebar profile, on the user's chat messages and on the 작업 상태 user card.
// Double-clicking the profile edits it; the name is kept in this browser's localStorage.

export const NICKNAME_KEY = "zgw.profile.nickname";
export const DEFAULT_NICKNAME = "redacted";
export const NICKNAME_MAX = 20;

export function normalizeNickname(value) {
	const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
	return name ? [...name].slice(0, NICKNAME_MAX).join("") : DEFAULT_NICKNAME;
}

export function readNickname(storage) {
	return normalizeNickname(storage.getItem(NICKNAME_KEY));
}

export function writeNickname(storage, value) {
	const name = normalizeNickname(value);
	storage.setItem(NICKNAME_KEY, name);
	return name;
}

export function nicknameInitial(name) {
	return [...normalizeNickname(name)][0].toUpperCase();
}

/**
 * Turns [nameEl] into a text field holding [current]. Enter or leaving the field saves through [onSave]; Escape keeps the
 * old name. Returns false when an edit is already open.
 */
export function editNickname(nameEl, current, onSave) {
	if (nameEl.querySelector("input")) return false;
	const input = document.createElement("input");
	input.className = "me-name-input";
	input.value = current;
	input.maxLength = NICKNAME_MAX * 2;
	input.setAttribute("aria-label", "프로필 닉네임");
	nameEl.replaceChildren(input);
	input.focus();
	input.select();
	let done = false;
	const finish = (save) => {
		if (done) return;
		done = true;
		const name = save ? onSave(input.value) : current;
		nameEl.replaceChildren(document.createTextNode(name));
	};
	input.addEventListener("keydown", (event) => {
		if (event.key === "Enter") { event.preventDefault(); finish(true); }
		else if (event.key === "Escape") { event.preventDefault(); finish(false); }
	});
	input.addEventListener("blur", () => finish(true));
	return true;
}
