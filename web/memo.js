import { registerStrings, t } from "./i18n.js";
import strings from "./i18n/memo.js";

registerStrings(strings);

const STORAGE_KEY = "zgw.memo";
const MAX_IMAGES = 2;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const COPIED_MS = 1500;

export function setupMemo({ uploadImage, reportError, copy }) {
	const element = (id) => document.getElementById(id);
	const box = element("memo");
	const text = element("memo-text");
	const toggle = element("toggle-memo");
	const picker = element("memo-image-input");
	const add = element("memo-add-image");
	const copyButton = element("memo-copy");
	const previews = element("memo-images");
	const status = element("memo-status");
	const clientId = crypto.randomUUID();
	/** The newest memo of the gateway that this page has; null until the first one comes. */
	let known = null;
	let images = [];
	let imageBusy = false;
	let timer = null;
	/** The field has words that no save has taken yet. */
	let unsaved = false;
	/** How many saves of the words wait for their answer, and whether another one came due meanwhile. */
	let saving = 0;
	let due = false;
	/** How many changes of the size are under way, from the press on the corner to the answer of the save. */
	let sizing = 0;
	let copiedTimer = null;

	function fail(message, error) {
		status.textContent = `${message}: ${error instanceof Error ? error.message : String(error)}`;
		reportError(status.textContent);
	}
	function renderImages() {
		images = known?.images ?? [];
		previews.replaceChildren();
		element("memo-image-count").textContent = `${images.length}/${MAX_IMAGES}`;
		add.disabled = imageBusy || images.length >= MAX_IMAGES;
		box.setAttribute("aria-busy", String(imageBusy));
		for (const [index, name] of images.entries()) {
			const item = document.createElement("div");
			item.className = "memo-image";
			const link = document.createElement("a");
			link.href = `/api/media/${encodeURIComponent(name)}`;
			link.target = "_blank";
			link.rel = "noopener";
			const image = document.createElement("img");
			image.src = link.href;
			image.alt = t("memo.savedImage", { index: index + 1 });
			link.append(image);
			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "text-btn";
			remove.textContent = t("memo.delete");
			remove.setAttribute("aria-label", t("memo.deleteImage", { index: index + 1 }));
			remove.disabled = imageBusy;
			remove.onclick = () => saveImages(images.filter((_, at) => at !== index));
			item.append(link, remove);
			previews.append(item);
		}
		previews.hidden = images.length === 0;
	}
	function renderCopy() {
		copyButton.disabled = text.value === "";
	}
	function labelCopy(copied) {
		copyButton.dataset.i18n = copied ? "memo.copied" : "memo.copy";
		copyButton.textContent = t(copyButton.dataset.i18n);
	}
	async function copyWords() {
		const copied = await copy(text.value);
		clearTimeout(copiedTimer);
		labelCopy(copied);
		if (copied) copiedTimer = setTimeout(() => labelCopy(false), COPIED_MS);
	}
	function fit({ width, height }) {
		if (width) box.style.width = `${width}px`;
		if (height) box.style.height = `${height}px`;
	}
	/** Shows the gateway's memo. Words and a size that change here stay until the gateway has answered their save. */
	function show() {
		// Setting the same words can move the cursor.
		if (!unsaved && saving === 0 && text.value !== known.text) text.value = known.text;
		renderCopy();
		if (sizing === 0) fit(known);
		// New elements would lose a press on them, so the images are drawn again only when they changed.
		if (known.images.join() !== images.join()) renderImages();
	}
	/**
	 * Takes a memo from the gateway. Answers and notices can arrive in another order than the gateway saved them, so one that is
	 * older than the newest is dropped: it would bring back what was replaced (bug 979). `asked`: the time of the newest when the
	 * page asked. An answer is never older than that, also when the gateway's clock was set back.
	 */
	function take(value, asked) {
		if (known !== null && known.updatedAt !== asked && (value.updatedAt ?? "") < known.updatedAt) return;
		// These words were written before the page had the memo. The gateway's words go before them, so their save loses neither.
		if (known === null && unsaved && value.text) text.setRangeText(`${value.text}\n`, 0, 0, "preserve");
		known = value;
		show();
	}
	/** Reads the memo, or saves a part of it; the gateway answers both with the whole memo. */
	async function ask(init) {
		const asked = known?.updatedAt;
		const response = await fetch("/api/memo", init);
		if (!response.ok) throw new Error(`memo_${response.status}`);
		take(await response.json(), asked);
	}
	function put(patch, keepalive = false) {
		return ask({
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ ...patch, clientId }),
			keepalive,
		});
	}
	/**
	 * Saves the words, one save at a time: the gateway could get two in the wrong order. Only a page that is `leaving` can't wait.
	 * Words never go to the gateway before the page has read its memo, which they would replace unseen.
	 */
	async function flush(leaving = false) {
		clearTimeout(timer);
		if (!unsaved) return;
		if (known === null) {
			try {
				await ask();
			} catch (error) {
				fail(t("memo.saveFailed"), error);
				return;
			}
			await flush(leaving);
			return;
		}
		if (saving > 0 && !leaving) {
			due = true;
			return;
		}
		unsaved = false;
		saving += 1;
		try {
			await put({ text: text.value }, leaving);
		} catch (error) {
			unsaved = true;
			fail(t("memo.saveFailed"), error);
		}
		saving -= 1;
		show();
		if (due) {
			due = false;
			await flush();
		}
	}
	async function saveImages(next) {
		if (imageBusy) return;
		imageBusy = true;
		status.textContent = t("memo.savingImage");
		renderImages();
		try {
			await put({ images: next });
			status.textContent = "";
		} catch (error) {
			fail(t("memo.imageSaveFailed"), error);
		} finally {
			imageBusy = false;
			renderImages();
		}
	}
	async function addImages(selected) {
		const files = [...selected];
		if (imageBusy || files.length === 0) return;
		if (images.length + files.length > MAX_IMAGES) {
			status.textContent = t("memo.imageLimit");
			return;
		}
		if (files.some((file) => !IMAGE_TYPES.has(file.type))) {
			status.textContent = t("memo.imageTypes");
			return;
		}
		imageBusy = true;
		status.textContent = t("memo.uploadingImage");
		renderImages();
		try {
			const added = [];
			for (const file of files) added.push(await uploadImage(file));
			if (known === null) await ask();
			// Another device can have changed the images during the upload.
			const next = [...known.images, ...added];
			if (next.length > MAX_IMAGES) {
				status.textContent = t("memo.imageLimit");
				return;
			}
			await put({ images: next });
			status.textContent = "";
		} catch (error) {
			fail(t("memo.imageStoreFailed"), error);
		} finally {
			imageBusy = false;
			renderImages();
		}
	}
	function rememberOpen(open) {
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ open }));
	}
	function open(value) {
		box.hidden = !value;
		toggle.classList.toggle("on", value);
		toggle.setAttribute("aria-pressed", String(value));
		rememberOpen(value);
		if (value) {
			// The buttons of the images follow a change of the language.
			renderImages();
			text.focus();
			void ask().catch((error) => fail(t("memo.loadFailed"), error));
		} else void flush();
	}

	let saved = {};
	try {
		saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
	}
	const legacy = { text: typeof saved.text === "string" ? saved.text : "", width: saved.width, height: saved.height };
	box.hidden = !saved.open;
	toggle.classList.toggle("on", Boolean(saved.open));
	toggle.setAttribute("aria-pressed", String(Boolean(saved.open)));
	text.value = legacy.text;
	renderCopy();
	fit(legacy);
	renderImages();
	void ask().then(async () => {
		// What an old version kept in this browser goes to a gateway that has none, unless something was written here meanwhile.
		if (!known.text && legacy.text && !unsaved && saving === 0) {
			text.value = legacy.text;
			renderCopy();
			unsaved = true;
			await flush();
		}
		if (!known.width && legacy.width) await put({ width: legacy.width, height: legacy.height });
		if (!unsaved) rememberOpen(!box.hidden);
	}).catch((error) => fail(t("memo.loadFailed"), error));
	toggle.onclick = () => open(box.hidden);
	add.onclick = () => picker.click();
	// The text field keeps the focus and the cursor, and with it a phone keeps its keyboard.
	copyButton.addEventListener("pointerdown", (event) => event.preventDefault());
	copyButton.onclick = () => void copyWords();
	picker.onchange = () => { void addImages(picker.files); picker.value = ""; };
	box.addEventListener("paste", (event) => {
		if (!event.clipboardData?.files.length) return;
		event.preventDefault();
		void addImages(event.clipboardData.files);
	});
	box.addEventListener("dragover", (event) => {
		if ([...event.dataTransfer.types].includes("Files")) event.preventDefault();
	});
	box.addEventListener("drop", (event) => {
		if (!event.dataTransfer.files.length) return;
		event.preventDefault();
		void addImages(event.dataTransfer.files);
	});
	document.addEventListener("pointerdown", (event) => {
		if (!box.hidden && !box.contains(event.target) && !toggle.contains(event.target)) open(false);
	});
	text.addEventListener("input", () => {
		unsaved = true;
		renderCopy();
		clearTimeout(timer);
		timer = setTimeout(flush, 400);
	});
	text.addEventListener("blur", () => void flush());
	window.addEventListener("pagehide", () => void flush(true));
	element("memo-resize").addEventListener("pointerdown", (event) => {
		event.preventDefault();
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		sizing += 1;
		const start = { x: event.clientX, y: event.clientY, width: box.offsetWidth, height: box.offsetHeight };
		const move = (next) => {
			box.style.width = `${start.width + next.clientX - start.x}px`;
			box.style.height = `${start.height - (next.clientY - start.y)}px`;
		};
		const end = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", end);
			handle.removeEventListener("pointercancel", end);
			void put({ width: box.offsetWidth, height: box.offsetHeight }).then(() => {
				sizing -= 1;
				show();
			}, (error) => {
				sizing -= 1;
				fail(t("memo.resizeFailed"), error);
			});
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", end);
		handle.addEventListener("pointercancel", end);
	});
	return { receive(value) { if (value.clientId !== clientId) take(value); } };
}
