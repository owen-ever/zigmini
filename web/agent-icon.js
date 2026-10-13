// Improvement 60: the agent's (Zig's) profile icon. Double-clicking the agent avatar opens a small editor: choose a
// PNG/JPEG/WebP of at most 1 MB, see it center-cropped to a square, save it, or go back to the default icon. Escape closes
// the editor without a change. The gateway keeps the image (/api/profile/icon); `agentIcon` in the profile is its version.

export const DEFAULT_AGENT_ICON = "zigmini-profile.svg";
export const AGENT_ICON_KEY = "zgw.profile.agentIcon";
export const ICON_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const ICON_MAX_BYTES = 1024 * 1024;
/** The saved square's side in pixels: sharp at the 36px avatar on 2x screens and enough for the particle sampling. */
export const ICON_SIDE = 256;

/** The icon URL for a gateway icon version; null or blank is the default icon. */
export function agentIconUrl(version) {
	return typeof version === "string" && version ? `/api/profile/icon?v=${encodeURIComponent(version)}` : DEFAULT_AGENT_ICON;
}

/** Null when [file] can be used, else the Korean message to show. */
export function iconFileProblem(file) {
	if (!ICON_TYPES.includes(file?.type)) return "PNG, JPEG, WebP 이미지만 쓸 수 있습니다.";
	if (file.size > ICON_MAX_BYTES) return "이미지가 1MB보다 큽니다. 더 작은 이미지를 고르세요.";
	return null;
}

/** The largest centered square of a [width] x [height] image. */
export function squareCrop(width, height) {
	const size = Math.min(width, height);
	return { sx: Math.floor((width - size) / 2), sy: Math.floor((height - size) / 2), size };
}

export function readAgentIcon(storage) {
	return storage.getItem(AGENT_ICON_KEY) || null;
}

export function writeAgentIcon(storage, version) {
	const value = typeof version === "string" && version ? version : null;
	if (value) storage.setItem(AGENT_ICON_KEY, value);
	else storage.removeItem(AGENT_ICON_KEY);
	return value;
}

/** [file] center-cropped and scaled to an ICON_SIDE square PNG (transparency kept). */
async function squarePng(file) {
	const bitmap = await createImageBitmap(file);
	const { sx, sy, size } = squareCrop(bitmap.width, bitmap.height);
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = ICON_SIDE;
	canvas.getContext("2d").drawImage(bitmap, sx, sy, size, size, 0, 0, ICON_SIDE, ICON_SIDE);
	bitmap.close();
	return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode_failed"))), "image/png"));
}

/**
 * Opens the icon editor in [host] showing [currentUrl]. [onSave] gets the square PNG blob and [onReset] restores the
 * default; both return a promise that rejects with a message on failure. Returns false when an editor is already open.
 */
export function editAgentIcon(host, currentUrl, { onSave, onReset }) {
	if (host.querySelector(".icon-editor")) return false;
	const editor = document.createElement("div");
	editor.className = "icon-editor";
	editor.setAttribute("role", "dialog");
	editor.setAttribute("aria-label", "에이전트 아이콘 바꾸기");
	editor.innerHTML = `<img class="icon-editor-preview" alt="" width="64" height="64" />
		<div class="icon-editor-hint">PNG, JPEG, WebP · 1MB 이하 · 가운데를 정사각형으로 자릅니다</div>
		<div class="icon-editor-error" role="alert" hidden></div>
		<input type="file" accept="${ICON_TYPES.join(",")}" hidden />
		<div class="icon-editor-actions">
			<button type="button" data-act="pick">이미지 선택</button>
			<button type="button" data-act="save" disabled>저장</button>
			<button type="button" data-act="reset">기본 아이콘</button>
			<button type="button" data-act="cancel">취소</button>
		</div>`;
	const preview = editor.querySelector(".icon-editor-preview");
	const error = editor.querySelector(".icon-editor-error");
	const input = editor.querySelector("input");
	const button = (act) => editor.querySelector(`[data-act="${act}"]`);
	preview.src = currentUrl;
	let chosen = null;
	let previewUrl = null;
	let busy = false;
	const showError = (text) => { error.textContent = text ?? ""; error.hidden = !text; };
	const close = () => {
		if (previewUrl) URL.revokeObjectURL(previewUrl);
		document.removeEventListener("keydown", onKey, true);
		document.removeEventListener("pointerdown", onOutside, true);
		editor.remove();
	};
	const onKey = (event) => { if (event.key === "Escape" && !busy) { event.preventDefault(); event.stopPropagation(); close(); } };
	const onOutside = (event) => { if (!busy && !editor.contains(event.target)) close(); };
	const run = async (action) => {
		busy = true;
		for (const b of editor.querySelectorAll("button")) b.disabled = true;
		try {
			await action();
			close();
		} catch (failure) {
			showError(failure instanceof Error ? failure.message : String(failure));
			busy = false;
			for (const b of editor.querySelectorAll("button")) b.disabled = b.dataset.act === "save" && !chosen;
		}
	};
	input.addEventListener("change", async () => {
		const file = input.files?.[0];
		input.value = "";
		if (!file) return;
		const problem = iconFileProblem(file);
		if (problem) { showError(problem); return; }
		try {
			chosen = await squarePng(file);
		} catch {
			showError("이미지를 읽지 못했습니다. 다른 이미지를 고르세요.");
			return;
		}
		showError(null);
		if (previewUrl) URL.revokeObjectURL(previewUrl);
		previewUrl = URL.createObjectURL(chosen);
		preview.src = previewUrl;
		button("save").disabled = false;
		button("save").focus();
	});
	button("pick").addEventListener("click", () => input.click());
	button("save").addEventListener("click", () => { if (chosen) void run(() => onSave(chosen)); });
	button("reset").addEventListener("click", () => void run(onReset));
	button("cancel").addEventListener("click", close);
	document.addEventListener("keydown", onKey, true);
	document.addEventListener("pointerdown", onOutside, true);
	host.append(editor);
	button("pick").focus();
	return true;
}
