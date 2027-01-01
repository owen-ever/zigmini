import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as notifications from "../../src/reply-notifications.ts";
import * as storeModule from "../../src/store.ts";
import { GUARDS } from "./notification-server.guards.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run({ notifications, store: storeModule }));

test("settings reject invalid requests without writes or events and default invalid persistence", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-notification-api-"));
	const store = new storeModule.Store(dir);
	try {
		// Given: invalid persisted data and the real shared setting handler.
		store.setSetting("notifications.mode", "invalid");
		const replies = new notifications.ReplyNotifications<object>(store, () => {});
		let events = 0;
		const api = new notifications.NotificationSettingsApi(replies, async () => {}, () => events++);
		expect(await (await api.handle(new Request("http://fixture/"))).json()).toEqual({ mode: "inbox-only" });
		// When: invalid bodies and unsupported methods arrive.
		for (const body of ["null", "[]", "{}", '{"mode":"bad"}', '{"mode":"all-replies","extra":true}', "{"]) {
			expect((await api.handle(new Request("http://fixture/", { method: "PUT", body }))).status).toBe(400);
		}
		expect((await api.handle(new Request("http://fixture/", { method: "POST" }))).status).toBe(405);
		// Then: no invalid request mutates state.
		expect(store.getSetting("notifications.mode")).toBe("invalid");
		expect(events).toBe(0);
	} finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("activation is serialized behind a durable native baseline and disable cancels pending", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-notification-api-"));
	const store = new storeModule.Store(dir);
	const replies = new notifications.ReplyNotifications<object>(store, () => {});
	try {
		// Given: a subscribed activation barrier and old native history.
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const events: string[] = [];
		const api = new notifications.NotificationSettingsApi(replies, async () => {
			started.resolve();
			await release.promise;
			replies.observe({ conv: "main", title: "Main", sessionPath: "/sessions/main.jsonl" },
				[{ id: "old", type: "message", message: { role: "assistant", content: "old", stopReason: "stop" } }], replies.revision());
		}, (settings) => events.push(settings.mode));
		const request = (mode: string) => new Request("http://fixture/", { method: "PUT", body: JSON.stringify({ mode }) });
		// When: enable is pending while a subsequent disable is requested.
		const enable = api.handle(request("all-replies"));
		await started.promise;
		const disable = api.handle(request("inbox-only"));
		expect(replies.settings().mode).toBe("inbox-only");
		release.resolve();
		expect((await enable).status).toBe(200);
		expect((await disable).status).toBe(200);
		// Then: events follow durable writes and the last write wins.
		expect(events).toEqual(["all-replies", "inbox-only"]);
		expect(store.getSetting("notifications.mode")).toBe("inbox-only");
		expect(store.pendingReplyNotifications("phone")).toEqual([]);
	} finally { replies.stopCleaning(); store.close(); rmSync(dir, { recursive: true, force: true }); }
});
