import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Notifications from "../../web/notifications.js";
import type { NotificationSettingsElements, SettingsFetch } from "../../web/notifications.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export type Modules = typeof Notifications;
type Reply = Awaited<ReturnType<SettingsFetch>>;
type Request = {
	readonly path: string;
	readonly init: RequestInit;
	readonly resolve: (response: Reply) => void;
	readonly reject: (reason: Error) => void;
};
const reply = (mode: string, success = true): Reply => ({ ok: success, json: async () => ({ mode }) });

/** A deferred wire: register next() before the action, then release the exact request. */
function wire() {
	const requests: Request[] = [];
	const queued: Request[] = [];
	const listeners: ((request: Request) => void)[] = [];
	const fetcher: SettingsFetch = (path, init) => {
		const gate = Promise.withResolvers<Reply>();
		const request = { path, init, resolve: gate.resolve, reject: gate.reject };
		requests.push(request);
		const listener = listeners.shift();
		if (listener) listener(request);
		else queued.push(request);
		return gate.promise;
	};
	return {
		requests,
		fetcher,
		next: () => {
			const gate = Promise.withResolvers<Request>();
			const request = queued.shift();
			if (request) gate.resolve(request);
			else listeners.push(gate.resolve);
			return gate.promise;
		},
	};
}

function fixture(m: Modules) {
	const network = wire();
	const frames: Notifications.NotificationSettingsView[] = [];
	const controller = m.createNotificationSettings(network.fetcher, (view) => frames.push(view));
	return { ...network, controller, frames };
}

async function connected(m: Modules, mode = "inbox-only") {
	const f = fixture(m);
	const next = f.next();
	const done = f.controller.connect();
	(await next).resolve(reply(mode));
	await done;
	return f;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "default-is-inbox-only-and-unconfirmed-offline", run: (m) => {
		// Given / When: construct a controller without a connection.
		const f = fixture(m);
		// Then: the default is not represented as a successful gateway read.
		deepStrictEqual(f.controller.view(), { mode: "inbox-only", ready: false, online: false, busy: false, error: "" });
		strictEqual(f.requests.length, 0);
		strictEqual(f.frames.length, 1);
	} },
	{ name: "parser-accepts-only-the-two-wire-values", run: (m) => {
		strictEqual(m.notificationMode({ mode: "inbox-only" }), "inbox-only");
		strictEqual(m.notificationMode({ mode: "all-replies" }), "all-replies");
		for (const body of [null, undefined, [], "all-replies", {}, { mode: false }, { mode: "unknown" }]) {
			strictEqual(m.notificationMode(body), null);
		}
	} },
	{ name: "connect-reads-shared-path-without-cache", run: async (m) => {
		const f = await connected(m, "all-replies");
		deepStrictEqual(f.requests.map(({ path, init }) => ({ path, init })), [
			{ path: "/api/settings/notifications", init: { cache: "no-store" } },
		]);
		strictEqual(m.NOTIFICATION_SETTINGS_PATH, "/api/settings/notifications");
		deepStrictEqual(f.controller.view(), { mode: "all-replies", ready: true, online: true, busy: false, error: "" });
	} },
	{ name: "put-sends-json-and-never-optimistically-confirms", run: async (m) => {
		const f = await connected(m);
		const next = f.next();
		const done = f.controller.set("all-replies");
		strictEqual(f.controller.view().mode, "inbox-only");
		strictEqual(f.controller.view().busy, true);
		const request = await next;
		deepStrictEqual(request.init, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"mode":"all-replies"}' });
		strictEqual(request.path, "/api/settings/notifications");
		request.resolve(reply("all-replies"));
		await done;
		strictEqual(f.controller.view().mode, "all-replies");
		strictEqual(f.controller.view().busy, false);
	} },
	{ name: "live-event-invalidates-inflight-get", run: async (m) => {
		const f = fixture(m);
		const next = f.next();
		const done = f.controller.connect();
		const request = await next;
		f.controller.updated({ mode: "all-replies" });
		request.resolve(reply("inbox-only"));
		await done;
		strictEqual(f.controller.view().mode, "all-replies");
		strictEqual(f.controller.view().ready, true);
	} },
	{ name: "write-invalidates-older-get-before-wire-starts", run: async (m) => {
		const f = await connected(m);
		const nextRead = f.next();
		const reading = f.controller.read();
		const stale = await nextRead;
		const nextPut = f.next();
		const saving = f.controller.set("all-replies");
		const put = await nextPut;
		put.resolve(reply("all-replies"));
		await saving;
		stale.resolve(reply("inbox-only"));
		await reading;
		strictEqual(f.controller.view().mode, "all-replies");
	} },
	{ name: "late-put-reconciles-instead-of-overwriting-event", run: async (m) => {
		const f = await connected(m);
		const nextPut = f.next();
		const done = f.controller.set("all-replies");
		const put = await nextPut;
		f.controller.updated({ mode: "all-replies" });
		f.controller.updated({ mode: "inbox-only" });
		const nextRead = f.next();
		put.resolve(reply("all-replies"));
		const read = await nextRead;
		strictEqual(read.init.cache, "no-store");
		strictEqual(f.controller.view().mode, "inbox-only");
		read.resolve(reply("inbox-only"));
		await done;
		strictEqual(f.controller.view().mode, "inbox-only");
		strictEqual(f.controller.view().busy, false);
	} },
	{ name: "reconciliation-read-cannot-overwrite-a-newer-event", run: async (m) => {
		const f = await connected(m);
		const nextPut = f.next();
		const done = f.controller.set("all-replies");
		const put = await nextPut;
		f.controller.updated({ mode: "inbox-only" });
		const nextRead = f.next();
		put.resolve(reply("all-replies"));
		const read = await nextRead;
		f.controller.updated({ mode: "all-replies" });
		read.resolve(reply("inbox-only"));
		await done;
		strictEqual(f.controller.view().mode, "all-replies");
	} },
	{ name: "failed-put-keeps-confirmed-mode-and-reports-error", run: async (m) => {
		const f = await connected(m, "all-replies");
		const next = f.next();
		const done = f.controller.set("inbox-only");
		(await next).resolve(reply("inbox-only", false));
		await done;
		strictEqual(f.controller.view().mode, "all-replies");
		strictEqual(f.controller.view().ready, true);
		strictEqual(f.controller.view().busy, false);
		ok(f.controller.view().error.length > 0);
	} },
	{ name: "malformed-put-is-not-a-successful-save", run: async (m) => {
		const f = await connected(m);
		const next = f.next();
		const done = f.controller.set("all-replies");
		(await next).resolve(reply("unknown"));
		await done;
		strictEqual(f.controller.view().mode, "inbox-only");
		ok(f.controller.view().error);
	} },
	{ name: "rejected-put-keeps-confirmed-mode", run: async (m) => {
		const f = await connected(m);
		const next = f.next();
		const done = f.controller.set("all-replies");
		(await next).reject(new TypeError("offline"));
		await done;
		strictEqual(f.controller.view().mode, "inbox-only");
		ok(f.controller.view().error);
		strictEqual(f.controller.view().busy, false);
	} },
	{ name: "failed-get-does-not-confirm-default", run: async (m) => {
		const f = fixture(m);
		const next = f.next();
		const done = f.controller.connect();
		(await next).resolve(reply("all-replies", false));
		await done;
		strictEqual(f.controller.view().ready, false);
		strictEqual(f.controller.view().mode, "inbox-only");
		ok(f.controller.view().error);
	} },
	{ name: "invalid-get-keeps-previous-confirmed-mode", run: async (m) => {
		const f = await connected(m, "all-replies");
		const next = f.next();
		const done = f.controller.read();
		(await next).resolve(reply("unknown"));
		await done;
		strictEqual(f.controller.view().mode, "all-replies");
		ok(f.controller.view().error);
	} },
	{ name: "stale-get-error-cannot-replace-newer-event-state", run: async (m) => {
		const f = fixture(m);
		const next = f.next();
		const done = f.controller.connect();
		const request = await next;
		f.controller.updated({ mode: "all-replies" });
		request.reject(new TypeError("offline"));
		await done;
		strictEqual(f.controller.view().mode, "all-replies");
		strictEqual(f.controller.view().error, "");
	} },
	{ name: "reconnect-invalidates-old-get-and-reads-again", run: async (m) => {
		const f = fixture(m);
		const first = f.next();
		const oldDone = f.controller.connect();
		const old = await first;
		f.controller.disconnect();
		const second = f.next();
		const done = f.controller.connect();
		(await second).resolve(reply("all-replies"));
		await done;
		old.resolve(reply("inbox-only"));
		await oldDone;
		strictEqual(f.controller.view().mode, "all-replies");
		strictEqual(f.requests.length, 2);
	} },
	{ name: "old-connection-put-cannot-affect-reconnected-state", run: async (m) => {
		const f = await connected(m);
		const nextPut = f.next();
		const oldDone = f.controller.set("all-replies");
		const old = await nextPut;
		f.controller.disconnect();
		const nextRead = f.next();
		const done = f.controller.connect();
		(await nextRead).resolve(reply("inbox-only"));
		await done;
		old.resolve(reply("all-replies"));
		await oldDone;
		strictEqual(f.controller.view().mode, "inbox-only");
		strictEqual(f.requests.length, 3);
	} },
	{ name: "disconnect-rejects-events-reads-and-writes", run: async (m) => {
		const f = await connected(m);
		f.controller.disconnect();
		f.controller.updated({ mode: "all-replies" });
		await f.controller.read();
		await f.controller.set("all-replies");
		strictEqual(f.requests.length, 1);
		strictEqual(f.controller.view().mode, "inbox-only");
		strictEqual(f.controller.view().online, false);
	} },
	{ name: "unconfirmed-state-rejects-writes", run: async (m) => {
		const f = fixture(m);
		const next = f.next();
		const done = f.controller.connect();
		await f.controller.set("all-replies");
		strictEqual(f.requests.length, 1);
		(await next).resolve(reply("inbox-only"));
		await done;
	} },
	{ name: "invalid-event-does-not-change-confirmed-mode", run: async (m) => {
		const f = await connected(m, "all-replies");
		f.controller.updated({ mode: "unknown" });
		strictEqual(f.controller.view().mode, "all-replies");
		strictEqual(f.controller.view().error, "");
	} },
	{ name: "queued-writes-are-serialized-and-busy-until-drained", run: async (m) => {
		const f = await connected(m);
		const first = f.next();
		const savingFirst = f.controller.set("all-replies");
		const savingSecond = f.controller.set("inbox-only");
		const put = await first;
		strictEqual(f.requests.length, 2);
		const second = f.next();
		put.resolve(reply("all-replies"));
		await savingFirst;
		const next = await second;
		strictEqual(f.controller.view().busy, true);
		strictEqual(next.init.body, '{"mode":"inbox-only"}');
		next.resolve(reply("inbox-only"));
		await savingSecond;
		strictEqual(f.controller.view().mode, "inbox-only");
		strictEqual(f.controller.view().busy, false);
	} },
	{ name: "failed-first-write-does-not-block-queued-write", run: async (m) => {
		const f = await connected(m);
		const first = f.next();
		const savingFirst = f.controller.set("all-replies");
		const savingSecond = f.controller.set("inbox-only");
		const put = await first;
		const second = f.next();
		put.reject(new TypeError("offline"));
		await savingFirst;
		(await second).resolve(reply("inbox-only"));
		await savingSecond;
		strictEqual(f.controller.view().busy, false);
		strictEqual(f.controller.view().error, "");
	} },
	{ name: "live-event-during-json-parse-invalidates-put", run: async (m) => {
		const f = await connected(m);
		const next = f.next();
		const done = f.controller.set("all-replies");
		const jsonStarted = Promise.withResolvers<void>();
		const jsonBody = Promise.withResolvers<unknown>();
		(await next).resolve({ ok: true, json: () => { jsonStarted.resolve(); return jsonBody.promise; } });
		await jsonStarted.promise;
		f.controller.updated({ mode: "inbox-only" });
		const reconcile = f.next();
		jsonBody.resolve({ mode: "all-replies" });
		(await reconcile).resolve(reply("inbox-only"));
		await done;
		strictEqual(f.controller.view().mode, "inbox-only");
	} },
	{ name: "native-select-restores-confirmed-value-until-save", run: async (m) => {
		const network = wire();
		const classes = new Set<string>();
		const choice: NotificationSettingsElements["choice"] = { value: "", disabled: false, onchange: null };
		const status = { textContent: "", classList: { toggle: (name: string, force?: boolean) => {
			const enabled = force ?? !classes.has(name);
			if (enabled) classes.add(name);
			else classes.delete(name);
			return enabled;
		} } };
		const controller = m.setupNotificationSettings({ choice, status }, network.fetcher);
		strictEqual(choice.value, "inbox-only");
		strictEqual(choice.disabled, true);
		const initial = network.next();
		const connecting = controller.connect();
		// Online transport alone must not enable editing before the gateway setting arrives.
		strictEqual(choice.disabled, true);
		(await initial).resolve(reply("inbox-only"));
		await connecting;
		strictEqual(choice.disabled, false);
		const next = network.next();
		choice.value = "all-replies";
		ok(choice.onchange);
		const saving = choice.onchange();
		strictEqual(choice.value, "inbox-only");
		strictEqual(choice.disabled, true);
		(await next).resolve(reply("all-replies", false));
		await saving;
		strictEqual(choice.value, "inbox-only");
		strictEqual(choice.disabled, false);
		ok(status.textContent);
		strictEqual(classes.has("error"), true);
		controller.updated({ mode: "all-replies" });
		strictEqual(choice.value, "all-replies");
		strictEqual(status.textContent, "");
		strictEqual(classes.has("error"), false);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/notifications.js", anchor: "export function notificationMode" },
	{ file: "web/notifications.js", anchor: "export function createNotificationSettings" },
	{ file: "web/notifications.js", anchor: "export function setupNotificationSettings" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/notifications.js"));
