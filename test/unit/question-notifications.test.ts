import { describe, expect, test } from "bun:test";
import {
	QuestionNotifications,
	type QuestionNotification,
} from "../../src/question-notifications.ts";
import type { Envelope } from "../../src/protocol.ts";

type Connection = { readonly name: string };

const question = (
	actionId = "q-1",
): Envelope<"action.request", Record<string, unknown>> => ({
	v: 1,
	id: `event-${actionId}`,
	ts: "2026-10-01T00:00:00.000Z",
	conv: "main",
	type: "action.request",
	data: {
		actionId,
		conv: "main",
		method: "question",
		title: "Database",
		detail: "",
		questions: [
			{
				id: "database",
				header: "Storage",
				question: "Which database should this use?",
				options: [{ label: "SQLite" }, { label: "Postgres" }],
			},
		],
	},
});

function setup() {
	const sent = new Map<Connection, QuestionNotification[]>();
	const notifications = new QuestionNotifications<Connection>((connection, notification) => {
		const received = sent.get(connection) ?? [];
		received.push(notification);
		sent.set(connection, received);
	});
	return { notifications, sent };
}

describe("QuestionNotifications", () => {
	test("a visible identified web client suppresses a pending question until it leaves", () => {
		// Given
		const { notifications, sent } = setup();
		const web = { name: "web" };
		const phone = { name: "phone" };
		notifications.setWebPresence(web, true);
		notifications.connectDevice(phone, "device-1");

		// When
		notifications.onEnvelope(question());

		// Then
		expect(sent.get(phone)).toBeUndefined();

		// When
		notifications.disconnectWeb(web);

		// Then
		expect(sent.get(phone)).toEqual([
			{
				id: "question:q-1",
				conv: "main",
				actionId: "q-1",
				title: "Database",
				text: "Storage: Which database should this use?",
			},
		]);
	});

	test("repeat publication is deduplicated and an acknowledged device reconnect stays quiet", () => {
		// Given
		const { notifications, sent } = setup();
		const first = { name: "phone-1" };
		notifications.connectDevice(first, "device-1");

		// When
		notifications.onEnvelope(question());
		notifications.onEnvelope(question());

		// Then
		expect(sent.get(first)).toHaveLength(1);
		expect(notifications.ack(first, "question:q-1")).toBe(true);

		// When
		notifications.disconnectDevice(first);
		const reconnected = { name: "phone-2" };
		notifications.connectDevice(reconnected, "device-1");

		// Then
		expect(sent.get(reconnected)).toBeUndefined();
	});

	test("an unacknowledged question survives reconnect but resolution removes it", () => {
		// Given
		const { notifications, sent } = setup();
		const first = { name: "phone-1" };
		notifications.connectDevice(first, "device-1");
		notifications.onEnvelope(question());
		notifications.disconnectDevice(first);

		// When
		const second = { name: "phone-2" };
		notifications.connectDevice(second, "device-1");

		// Then
		expect(sent.get(second)).toHaveLength(1);

		// When
		notifications.onEnvelope({
			conv: "main",
			type: "action.resolved",
			data: { actionId: "q-1", by: "user" },
		});
		notifications.disconnectDevice(second);
		const third = { name: "phone-3" };
		notifications.connectDevice(third, "device-1");

		// Then
		expect(sent.get(third)).toBeUndefined();
	});

	test("snapshot sync keeps only actual pending questions and ignores other traffic", () => {
		// Given
		const { notifications, sent } = setup();
		const phone = { name: "phone" };
		notifications.connectDevice(phone, "device-1");

		// When
		notifications.sync([
			(question("q-live").data),
			{ actionId: "permission-1", conv: "main", method: "select", title: "Permission required" },
		]);
		notifications.onEnvelope({
			conv: "main",
			type: "progress.update",
			data: { itemId: "tool-1", status: "inProgress" },
		});

		// Then
		expect(sent.get(phone)?.map((notification) => notification.actionId)).toEqual(["q-live"]);

		// When
		notifications.sync([]);
		notifications.disconnectDevice(phone);
		const reconnected = { name: "phone-2" };
		notifications.connectDevice(reconnected, "device-1");

		// Then
		expect(sent.get(reconnected)).toBeUndefined();
	});

	test("acks require a connected device that was actually sent the pending notification", () => {
		// Given
		const { notifications } = setup();
		const phone = { name: "phone" };
		const observer = { name: "observer" };
		notifications.connectDevice(phone, "device-1");
		notifications.onEnvelope(question());

		// When / Then
		expect(notifications.ack(observer, "question:q-1")).toBe(false);
		expect(notifications.ack(phone, "question:missing")).toBe(false);
		expect(notifications.ack(phone, "question:q-1")).toBe(true);
	});
});
