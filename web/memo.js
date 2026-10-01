const STORAGE_KEY = "zgw.memo";
const MAX_IMAGES = 2;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export function setupMemo({ uploadImage, reportError }) {
	const element = (id) => document.getElementById(id);
	const box = element("memo");
	const text = element("memo-text");
	const toggle = element("toggle-memo");
	const picker = element("memo-image-input");
	const add = element("memo-add-image");
	const previews = element("memo-images");
	const status = element("memo-status");
	const clientId = crypto.randomUUID();
	let images = [];
	let imageBusy = false;
	let timer = null;
	let pendingText = null;

	function fail(message, error) {
		status.textContent = `${message}: ${error instanceof Error ? error.message : String(error)}`;
		reportError(status.textContent);
	}
	function renderImages() {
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
			image.alt = `보관한 이미지 ${index + 1}`;
			link.append(image);
			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "text-btn";
			remove.textContent = "삭제";
			remove.setAttribute("aria-label", `보관한 이미지 ${index + 1} 삭제`);
			remove.disabled = imageBusy;
			remove.onclick = () => saveImages(images.filter((_, at) => at !== index));
			item.append(link, remove);
			previews.append(item);
		}
		previews.hidden = images.length === 0;
	}
	function apply(value) {
		if (typeof value.text === "string" && (document.activeElement !== text || pendingText === null)) text.value = value.text;
		if (value.width) box.style.width = `${value.width}px`;
		if (value.height) box.style.height = `${value.height}px`;
		if (Array.isArray(value.images) && !imageBusy) {
			images = value.images;
			renderImages();
		}
	}
	async function put(patch, keepalive = false) {
		const response = await fetch("/api/memo", {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ ...patch, clientId }),
			keepalive,
		});
		if (!response.ok) throw new Error(`memo_${response.status}`);
		return response.json();
	}
	async function pull() {
		const response = await fetch("/api/memo");
		if (!response.ok) throw new Error(`memo_${response.status}`);
		const value = await response.json();
		apply(value);
		return value;
	}
	function flush(keepalive = false) {
		clearTimeout(timer);
		timer = null;
		const value = pendingText;
		if (value === null) return;
		pendingText = null;
		void put({ text: value }, keepalive).catch((error) => {
			pendingText ??= value;
			fail("쪽지 저장 실패", error);
		});
	}
	async function saveImages(next) {
		if (imageBusy) return;
		imageBusy = true;
		status.textContent = "이미지 저장 중";
		renderImages();
		try {
			const saved = await put({ images: next });
			images = saved.images;
			status.textContent = "";
		} catch (error) {
			fail("이미지 저장 실패", error);
		} finally {
			imageBusy = false;
			renderImages();
		}
	}
	async function addImages(selected) {
		const files = [...selected];
		if (imageBusy || files.length === 0) return;
		if (images.length + files.length > MAX_IMAGES) {
			status.textContent = "이미지는 두 개까지 보관할 수 있습니다.";
			return;
		}
		if (files.some((file) => !IMAGE_TYPES.has(file.type))) {
			status.textContent = "PNG, JPEG, GIF, WebP 이미지를 선택해 주세요.";
			return;
		}
		imageBusy = true;
		status.textContent = "이미지 업로드 중";
		renderImages();
		try {
			const next = [...images];
			for (const file of files) next.push(await uploadImage(file));
			const saved = await put({ images: next });
			images = saved.images;
			status.textContent = "";
		} catch (error) {
			fail("이미지 보관 실패", error);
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
			text.focus();
			void pull().catch((error) => fail("쪽지 불러오기 실패", error));
		} else flush();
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
	apply(legacy);
	renderImages();
	void pull().then(async (value) => {
		const patch = {};
		if (!value.text && legacy.text) patch.text = legacy.text;
		if (!value.width && legacy.width) Object.assign(patch, { width: legacy.width, height: legacy.height });
		if (Object.keys(patch).length) { apply(patch); await put(patch); }
		rememberOpen(Boolean(saved.open));
	}).catch((error) => fail("쪽지 불러오기 실패", error));
	toggle.onclick = () => open(box.hidden);
	add.onclick = () => picker.click();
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
		pendingText = text.value;
		clearTimeout(timer);
		timer = setTimeout(flush, 400);
	});
	text.addEventListener("blur", () => flush());
	window.addEventListener("pagehide", () => flush(true));
	element("memo-resize").addEventListener("pointerdown", (event) => {
		event.preventDefault();
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		const start = { x: event.clientX, y: event.clientY, width: box.offsetWidth, height: box.offsetHeight };
		const move = (next) => {
			box.style.width = `${start.width + next.clientX - start.x}px`;
			box.style.height = `${start.height - (next.clientY - start.y)}px`;
		};
		const end = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", end);
			handle.removeEventListener("pointercancel", end);
			void put({ width: box.offsetWidth, height: box.offsetHeight }).catch((error) => fail("쪽지 크기 저장 실패", error));
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", end);
		handle.addEventListener("pointercancel", end);
	});
	return { receive(value) { if (value.clientId !== clientId) apply(value); } };
}
