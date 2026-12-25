import dict from "./i18n/boot.js";
import { applyI18n, isUiLanguage, registerStrings, setLanguage, setWindows, t } from "./i18n.js";

registerStrings(dict);

const POLL_MS = 2000;

/** This device is not trusted yet, so the gateway may refuse the setting; the browser language is the fallback. */
async function pickLanguage() {
	try {
		const res = await fetch("/api/settings/language", { cache: "no-store" });
		const body = res.ok ? await res.json() : null;
		if (isUiLanguage(body?.language)) {
			setWindows(body.windows === true);
			return setLanguage(body.language);
		}
	} catch {
		// Fall through to the browser language.
	}
	setLanguage(String(navigator.language).toLowerCase().startsWith("ko") ? "ko" : "en");
}

async function status() {
	const res = await fetch("/api/device/status", { cache: "no-store" });
	return res.json();
}

function screen() {
	const box = document.createElement("div");
	box.className = "pairing";
	box.innerHTML = `
		<div class="pairing-card">
			<div class="pairing-logo">Z</div>
			<h1 data-i18n="boot.title"></h1>
			<p class="pairing-msg"></p>
			<div class="pairing-code" hidden></div>
			<button type="button" class="send pairing-btn" data-i18n="boot.request" hidden></button>
		</div>`;
	document.body.replaceChildren(box);
	applyI18n(box);
	return {
		msg: box.querySelector(".pairing-msg"),
		code: box.querySelector(".pairing-code"),
		button: box.querySelector(".pairing-btn"),
	};
}

async function pair(first) {
	const ui = screen();
	let countdown = null;
	const show = (s) => {
		clearInterval(countdown);
		ui.button.hidden = true;
		ui.code.hidden = true;
		if (s.state === "approved") {
			location.reload();
		} else if (s.state === "pending") {
			const deadline = Date.now() + s.msLeft;
			const tick = () => {
				const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
				ui.msg.textContent = t("boot.pending", { seconds: left, name: s.name });
			};
			tick();
			countdown = setInterval(tick, 1000);
			ui.code.textContent = s.code;
			ui.code.hidden = false;
		} else if (s.locked) {
			ui.msg.textContent = t("boot.locked");
		} else {
			const head = t(s.state === "denied" ? "boot.denied" : "boot.first");
			ui.msg.textContent = t("boot.hint", { head, left: s.attemptsLeft });
			ui.button.hidden = false;
		}
	};
	ui.button.onclick = async () => {
		ui.button.disabled = true;
		try {
			const res = await fetch("/api/device/request", { method: "POST" });
			const body = await res.json();
			if (res.status === 429) throw new Error(t("boot.busy"));
			if (!res.ok && res.status !== 423) throw new Error(body.error ?? String(res.status));
			show(body);
		} catch (err) {
			ui.msg.textContent = t("boot.failed", { reason: err instanceof Error ? err.message : err });
		} finally {
			ui.button.disabled = false;
		}
	};
	show(first);
	setInterval(() => status().then(show).catch(() => {}), POLL_MS);
}

await pickLanguage();
const first = await status().catch(() => ({ state: "none" }));
if (first.state === "trusted" || first.state === "approved") await import("./app.js");
else await pair(first);
