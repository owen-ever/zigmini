import dict from "./i18n/fonts.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";

registerStrings(dict);

// The user's font (work 2818469f). The gateway keeps the font files the user uploads and the one in use, for the web and every
// app: GET/PUT/POST/DELETE /api/settings/fonts and the event fonts.updated. This module alone changes --font-ui. It puts the
// font in use in front of the default one, so a letter that font lacks still shows in Pretendard, and it draws the settings.
// A font file that this browser does not have yet loads only after the app is up: on a slow line it would share the line with
// the page's own files and hold the chat back. Text shows in the font before it meanwhile.

export const FONTS_PATH = "/api/settings/fonts";
export const FONT_CACHE_KEY = "zgw.fonts.inUse";
/** Holds the address of the default font's style sheet once this browser has that font's file (the script in web/index.html reads it). */
export const FONT_DEFAULT_KEY = "zgw.fonts.default";

const FONT_ID = /^[0-9a-f]{32}$/;
/** The default font as document.fonts.load takes it; web/font.css names the same family first. */
const DEFAULT_FACE = '16px "Pretendard Variable"';

/** The family name of a gateway font on this page. The id keeps two fonts apart, and no font of the device has such a name. */
export function fontFamily(id) {
	return `zgw-font-${id}`;
}

export function fontUrl(id) {
	return `${FONTS_PATH}/${id}`;
}

/** The value of --font-ui for a font: a letter the font lacks comes from the default font, and then from the device. */
export function fontStack(id) {
	return `"${fontFamily(id)}", var(--font-default)`;
}

/** The weight of a font face: the wght axis of a variable font, held inside the 1 to 1000 that CSS allows, else "normal". */
export function fontWeight(weights) {
	if (weights === null) return "normal";
	return weights.map((value) => Math.min(1000, Math.max(1, value))).join(" ");
}

/** What a face needs of a font, as an answer or the cache names it: the id and the weight axis. Null for anything else. */
function faceInfo(font) {
	if (typeof font?.id !== "string" || !FONT_ID.test(font.id)) return null;
	const axis = font.weights;
	return { id: font.id, weights: Array.isArray(axis) && axis.length === 2 && axis.every(Number.isFinite) ? [axis[0], axis[1]] : null };
}

function fontInfo(font) {
	const face = faceInfo(font);
	return face === null || typeof font.name !== "string" ? null : { ...face, name: font.name };
}

/** A gateway answer as the state, or null for anything else: a refusal, a broken body, the answer of another version. */
export function fontState(body) {
	if (!Array.isArray(body?.fonts)) return null;
	const fonts = body.fonts.map(fontInfo);
	const selected = body.selected ?? null;
	const { maxBytes, maxFonts } = body.limits ?? {};
	if (fonts.includes(null) || !Number.isFinite(maxBytes) || !Number.isFinite(maxFonts)) return null;
	if (selected !== null && !fonts.some((font) => font.id === selected)) return null;
	return { selected, fonts, limits: { maxBytes, maxFonts } };
}

/** The font in use whose file this browser has, for the first paint after a reload: its id and weights, or null. */
export function readFontCache(storage) {
	try {
		return faceInfo(JSON.parse(storage.getItem(FONT_CACHE_KEY)));
	} catch {
		return null;
	}
}

export function writeFontCache(storage, font) {
	if (font === null) storage.removeItem(FONT_CACHE_KEY);
	else storage.setItem(FONT_CACHE_KEY, JSON.stringify({ id: font.id, weights: font.weights }));
}

/** The status line: what was done to which font, or the sentence of an error code. A code without a sentence is named as it is. */
function statusLine(told, limits) {
	if (told === null) return { text: "", error: false };
	if (told.code === undefined) return { text: t(told.key, { name: told.name ?? t("fonts.default") }), error: false };
	const key = `fonts.error.${told.code}`;
	return { text: Object.hasOwn(dict.en, key) ? t(key, limits) : t("fonts.error.other", { error: told.code }), error: true };
}

/**
 * The font of the page and the state behind the settings section. `env.fetch` talks to the gateway and `env.storage` keeps what
 * the next first paint may load at once. `env.FontFace`, `env.faces` (document.fonts) and `env.root` (the root element) show a
 * font. `env.sheet` is the <link> of the default font's style sheet, which web/index.html turns off in a browser that is new.
 */
export function createFonts(env) {
	const s = { state: null, cached: null, held: true, chosen: undefined, unread: false, busy: false, confirm: false, status: null };
	/** The faces this page added to the document, by font id: the font in use and the one whose sample shows. `here` says that the file has loaded. */
	const faces = new Map();
	/** The fonts this browser could not load since the last read. */
	const failed = new Set();
	/** The settings section draws itself here after every change. Until app.js binds it, nothing is drawn. */
	let paint = () => {};

	const find = (id) => s.state?.fonts.find((font) => font.id === id) ?? null;
	/** The font the page shows: the gateway's, and before its first answer the one the cache names. */
	const used = () => (s.state === null ? s.cached : find(s.state.selected));
	/** The entry the list shows: the user's choice, else the font in use. Null is the default font. */
	const shown = () => (s.chosen === undefined ? s.state?.selected ?? null : s.chosen);
	/** Why a request failed: the gateway's code, "offline" when no answer came, else the HTTP status. */
	const refusal = ({ status, body }) => (typeof body?.error === "string" ? body.error : status === 0 ? "offline" : String(status));

	/**
	 * The cache names the font in use only while this browser has its file: its face has loaded here, or the cache named it
	 * before and the file did not fail. A first download that was cut off never counts, so the next first paint waits for the app.
	 */
	function remember() {
		const font = used();
		const here = font !== null && !failed.has(font.id) && (faces.get(font.id)?.here || font.id === s.cached?.id);
		s.cached = here ? font : null;
		writeFontCache(env.storage, s.cached);
	}

	/** Text shows in the font before this one until the file is here (swap), so it is never invisible. */
	function load(font) {
		const entry = { face: new env.FontFace(fontFamily(font.id), `url("${fontUrl(font.id)}")`, { display: "swap", weight: fontWeight(font.weights) }), here: false };
		faces.set(font.id, entry);
		env.faces.add(entry.face);
		entry.face.load().then(() => {
			entry.here = true;
			remember();
		}, () => {
			// A face that was taken away meanwhile no longer counts.
			if (faces.get(font.id) !== entry) return;
			failed.add(font.id);
			s.status = null;
			show();
			remember();
			paint();
		});
	}

	/**
	 * Puts the page and the sample in step with the state: adds the faces they need, takes the others away and sets --font-ui.
	 * Until the app is up, only the font of the cache loads. Its file is in the browser already; another one would be a download.
	 */
	function show() {
		const font = used();
		const wanted = [font, find(shown())].filter((one) => one !== null && !failed.has(one.id) && (!s.held || one.id === s.cached?.id));
		for (const [id, entry] of faces) {
			if (wanted.some((one) => one.id === id)) continue;
			env.faces.delete(entry.face);
			faces.delete(id);
		}
		for (const one of wanted) if (!faces.has(one.id)) load(one);
		if (wanted.includes(font)) env.root.style.setProperty("--font-ui", fontStack(font.id));
		else env.root.style.removeProperty("--font-ui");
	}

	/** A state from an answer or the event. The list, the cache and the page's font follow it. */
	function take(state) {
		// What the status line said ("not in use yet") no longer holds once another font is in use.
		if (s.state?.selected !== state.selected) s.status = null;
		s.state = state;
		if (typeof s.chosen === "string" && find(s.chosen) === null) {
			s.chosen = undefined;
			s.confirm = false;
		}
		remember();
		show();
		paint();
	}

	/** One request. `state` is the state of a good answer, else null, and `status` is 0 when no answer came. */
	async function ask(path, init) {
		try {
			const response = await env.fetch(path, init);
			const body = await response.json().catch(() => null);
			return { status: response.status, body, state: response.ok ? fontState(body) : null };
		} catch {
			return { status: 0, body: null, state: null };
		}
	}

	/** Reads the state. An answer that a newer state overtook is dropped. A reconnect comes here, so a font that failed is tried again. */
	async function read() {
		const before = s.state;
		const { state } = await ask(FONTS_PATH, { cache: "no-store" });
		if (before !== s.state) return;
		if (state !== null) {
			failed.clear();
			return take(state);
		}
		s.unread = true;
		paint();
	}

	function say(status) {
		s.status = status;
		paint();
	}

	/** Sends one change. The controls are off until its answer is here, and its state is taken unless a newer one came first. */
	async function send(path, init) {
		s.busy = true;
		s.confirm = false;
		paint();
		const before = s.state;
		const reply = await ask(path, init);
		s.busy = false;
		if (reply.state !== null && before === s.state) take(reply.state);
		return reply;
	}

	/** The status line after a change: what was done, else why not. A font that is gone means the list is old, so it is read again. */
	async function settle(reply, done) {
		const code = reply.state === null ? refusal(reply) : null;
		say(code === null ? done : { code });
		if (code === "font_not_found") await read();
	}

	/** Makes the shown entry the font of the web and of every app. */
	async function use() {
		const id = shown();
		const name = find(id)?.name ?? null;
		const reply = await send(FONTS_PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ selected: id }) });
		await settle(reply, { key: "fonts.status.applied", name });
	}

	/**
	 * Uploads a font file. The size and whether this browser can open the file are checked here first, so a wrong file is told
	 * at once and never sent. The new font is then the shown entry with its sample. It is not in use.
	 */
	async function upload(file) {
		const wrong = file.size === 0 ? "font_empty" : file.size > s.state.limits.maxBytes ? "font_too_large" : null;
		if (wrong !== null) return say({ code: wrong });
		s.busy = true;
		s.confirm = false;
		say({ key: "fonts.status.checking" });
		let bytes;
		try {
			bytes = await file.arrayBuffer();
			await new env.FontFace(fontFamily("check"), bytes).load();
		} catch {
			s.busy = false;
			return say({ code: "font_type" });
		}
		say({ key: "fonts.status.uploading" });
		// This content type makes a browser ask first (CORS preflight), so the gateway takes no upload from another web site.
		const reply = await send(FONTS_PATH, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
		const added = reply.state === null ? null : find(reply.body.added);
		if (added !== null) {
			s.chosen = added.id;
			show();
		}
		await settle(reply, added === null ? null : { key: reply.status === 201 ? "fonts.status.added" : "fonts.status.exists", name: added.name });
	}

	/** The first press on Delete only asks. The choice is held, so the question keeps naming this font when the font in use changes elsewhere. */
	function askDelete() {
		s.chosen = shown();
		s.confirm = true;
		paint();
	}

	function keep() {
		s.confirm = false;
		paint();
	}

	async function remove() {
		const font = find(shown());
		const reply = await send(fontUrl(font.id), { method: "DELETE" });
		await settle(reply, { key: "fonts.status.deleted", name: font.name });
	}

	/** Shows an entry of the list with its sample. The font of the page stays as it is. */
	function choose(id) {
		s.chosen = id;
		s.confirm = false;
		s.status = null;
		show();
		paint();
	}

	/** A font this browser could not load: the one in use (the default shows instead), else the one of the sample. */
	function trouble() {
		const font = used();
		if (font !== null && failed.has(font.id)) return { code: "in_use" };
		return failed.has(shown()) ? { code: "sample" } : null;
	}

	/** What the section shows. Until the first answer the list has the default font only, and nothing can be changed. */
	function view() {
		const ready = s.state !== null;
		const selected = s.state?.selected ?? null;
		const chosen = shown();
		const limits = ready ? { size: s.state.limits.maxBytes / 1048576, count: s.state.limits.maxFonts } : {};
		const label = (id, name) => (ready && id === selected ? `${name} \u00b7 ${t("fonts.inUse")}` : name);
		return {
			ready,
			busy: s.busy,
			options: [{ id: null, label: label(null, t("fonts.default")) }, ...(s.state?.fonts ?? []).map(({ id, name }) => ({ id, label: label(id, name) }))],
			chosen,
			sample: chosen === null ? "var(--font-default)" : fontStack(chosen),
			canUse: !s.busy && chosen !== selected,
			canDelete: chosen !== null,
			confirm: s.confirm ? t("fonts.delete.ask", { name: find(chosen).name }) : null,
			status: statusLine(ready ? s.status ?? trouble() : s.unread ? { code: "read" } : null, limits),
			note: ready ? t("fonts.note", limits) : "",
		};
	}

	/** The first paint: the font of the cache is back at once, and the gateway is asked. Nothing waits for the answer. */
	function start() {
		s.cached = readFontCache(env.storage);
		show();
		return read();
	}

	function updated(body) {
		const state = fontState(body);
		if (state !== null) take(state);
	}

	/**
	 * The default font for a browser that did not have its file: the style sheet comes back on, and once the font has loaded the
	 * browser counts as having it. A new version has a new address, so it counts as new by itself.
	 */
	async function loadDefault() {
		const href = env.sheet.getAttribute("href");
		if (env.storage.getItem(FONT_DEFAULT_KEY) === href) return;
		env.sheet.disabled = false;
		// A browser that kept the sheet while it was off has it at once. One that fetches it again says when, also when that failed.
		if (!env.sheet.sheet) await new Promise((done) => ["load", "error"].forEach((event) => env.sheet.addEventListener(event, done)));
		const loaded = await env.faces.load(DEFAULT_FACE).catch(() => []);
		if (loaded.length > 0) env.storage.setItem(FONT_DEFAULT_KEY, href);
	}

	/** The app is up: font files that this browser does not have may load now. */
	function appReady() {
		s.held = false;
		show();
		return loadDefault();
	}

	return { start, appReady, read, updated, view, choose, use, upload, askDelete, keep, remove, onChange: (draw) => { paint = draw; } };
}

let page = null;

/** The fonts of this page. boot.js starts them before app.js loads, and the settings section of app.js binds to the same ones. */
export function pageFonts() {
	page ??= createFonts({
		fetch: (path, init) => fetch(path, init), storage: localStorage, FontFace, faces: document.fonts, root: document.documentElement,
		sheet: document.getElementById("font-default-gate").previousElementSibling,
	});
	return page;
}

/**
 * Binds the "Font" settings to the fonts. `els` are the nodes of web/index.html. The section is drawn again after every change
 * and in a new language. A font's name comes from its file, so it is only ever written as text.
 */
export function mountFontSettings(fonts, els) {
	function paint() {
		const view = fonts.view();
		els.choice.replaceChildren(...view.options.map(({ id, label }) => {
			const option = els.document.createElement("option");
			option.value = id ?? "";
			option.textContent = label;
			return option;
		}));
		els.choice.value = view.chosen ?? "";
		els.choice.disabled = !view.ready || view.busy;
		els.sample.style.fontFamily = view.sample;
		els.use.disabled = !view.canUse;
		els.upload.disabled = !view.ready || view.busy;
		els.remove.hidden = !view.canDelete;
		els.remove.disabled = view.busy;
		els.confirm.hidden = view.confirm === null;
		els.confirmText.textContent = view.confirm ?? "";
		els.status.textContent = view.status.text;
		els.status.classList.toggle("error", view.status.error);
		els.note.textContent = view.note;
		els.note.hidden = view.note === "";
	}
	els.choice.onchange = () => fonts.choose(els.choice.value || null);
	els.use.onclick = () => fonts.use();
	els.upload.onclick = () => els.file.click();
	els.file.onchange = () => {
		const [file] = els.file.files;
		// Emptied, so the same file can be chosen again after a refusal.
		els.file.value = "";
		if (file) return fonts.upload(file);
	};
	els.remove.onclick = () => {
		fonts.askDelete();
		els.keep.focus();
	};
	els.keep.onclick = () => {
		fonts.keep();
		els.remove.focus();
	};
	els.confirmYes.onclick = async () => {
		await fonts.remove();
		// The question is gone, and Delete with it when the font is. The focus goes where the keyboard finds the section again.
		(els.remove.hidden ? els.choice : els.remove).focus();
	};
	fonts.onChange(paint);
	onLanguageChange(paint);
	paint();
}
