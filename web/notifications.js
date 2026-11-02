import dict from "./i18n/notifications.js";
import { registerStrings, t } from "./i18n.js";

registerStrings(dict);

export const NOTIFICATION_SETTINGS_PATH = "/api/settings/notifications";

/** Parse gateway data without treating a failed or malformed response as a default. */
export function notificationMode(body) {
	if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
	if (body.mode === "inbox-only" || body.mode === "all-replies") return body.mode;
	return null;
}

/** Confirmed gateway state only. Requests belong to one connection epoch; writes run in order. */
export function createNotificationSettings(fetcher, render) {
	let mode = "inbox-only";
	let ready = false;
	let online = false;
	let errorKey = "";
	let epoch = 0;
	let generation = 0;
	let pending = 0;
	let tail = Promise.resolve();
	const view = () => ({ mode, ready, online, busy: pending > 0, error: errorKey ? t(errorKey) : "" });
	const paint = () => render(view());
	const confirm = (value) => {
		mode = value;
		ready = true;
		errorKey = "";
		paint();
	};

	async function read() {
		if (!online) return;
		const connection = epoch;
		const request = ++generation;
		try {
			const response = await fetcher(NOTIFICATION_SETTINGS_PATH, { cache: "no-store" });
			if (!response.ok) throw new Error("notification_read_failed");
			const value = notificationMode(await response.json());
			if (value === null) throw new Error("notification_response_invalid");
			if (connection === epoch && request === generation) confirm(value);
		} catch {
			if (connection === epoch && request === generation) {
				errorKey = "notifications.error.read";
				paint();
			}
		}
	}

	function set(value) {
		if (!online || !ready || notificationMode({ mode: value }) === null) return Promise.resolve();
		const connection = epoch;
		generation += 1;
		pending += 1;
		paint();
		tail = tail.then(async () => {
			try {
				if (connection !== epoch) return;
				const request = ++generation;
				const response = await fetcher(NOTIFICATION_SETTINGS_PATH, {
					method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: value }),
				});
				if (!response.ok) throw new Error("notification_save_failed");
				const saved = notificationMode(await response.json());
				if (saved === null) throw new Error("notification_response_invalid");
				if (connection !== epoch) return;
				if (request === generation) confirm(saved);
				else await read(); // A newer event/read may describe another client's write.
			} catch {
				if (connection === epoch) {
					errorKey = "notifications.error.save";
					paint();
				}
			} finally {
				pending -= 1;
				paint();
			}
		});
		return tail;
	}

	paint();
	return {
		view,
		read,
		set,
		connect() {
			epoch += 1;
			generation += 1;
			online = true;
			ready = false;
			errorKey = "";
			paint();
			return read();
		},
		disconnect() {
			epoch += 1;
			generation += 1;
			online = false;
			paint();
		},
		updated(body) {
			const value = notificationMode(body);
			if (!online || value === null) return;
			generation += 1;
			confirm(value);
		},
	};
}

/** Reuse the settings dialog's native select and live status region. */
export function setupNotificationSettings({ choice, status }, fetcher = fetch) {
	const controller = createNotificationSettings(fetcher, (view) => {
		choice.value = view.mode;
		choice.disabled = !view.online || !view.ready || view.busy;
		status.textContent = view.error || (view.busy ? t("notifications.saving") : !view.online ? t("notifications.waiting") : !view.ready ? t("notifications.checking") : "");
		status.classList.toggle("error", Boolean(view.error));
	});
	choice.onchange = () => controller.set(choice.value);
	return controller;
}
