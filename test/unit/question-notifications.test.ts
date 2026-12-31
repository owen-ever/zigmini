import { describe, expect, test } from "bun:test";
import {
	QuestionNotifications,
	type QuestionNotification,
	type WaitingCard,
} from "../../src/question-notifications.ts";

type Connection = { readonly name: string };

const question = (actionId = "q-1"): WaitingCard => ({
	key: `decision-${actionId}`,
	conv: "main",
	actionId,
	title: "Database",
	text: "Storage: Which database should this use?",
});

function setup() {
	const sent = new Map<Connection, QuestionNotification[]>();
	const inbox = new Map<string, WaitingCard>();
	const notifications = new QuestionNotifications<Connection>((connection, notification) => {
		const received = sent.get(connection) ?? [];
		received.push(notification);
		sent.set(connection, received);
	}, { waiting: () => [...inbox.values()], open: (key) => inbox.has(key) });
	return { notifications, sent, raise: (card: WaitingCard) => {
		inbox.set(card.key, card);
		notifications.refresh();
	}, settle: (card: WaitingCard) => {
		inbox.delete(card.key);
		notifications.refresh();
	} };
}

describe("QuestionNotifications", () => {
	test("a visible identified web client suppresses a pending question until it leaves", () => {
		// Given
		const { notifications, sent, raise } = setup();
		const web = { name: "web" };
		const phone = { name: "phone" };
		notifications.setWebPresence(web, true);
		notifications.connectDevice(phone, "device-1");

		// When
		raise(question());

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
		const { notifications, sent, raise } = setup();
		const first = { name: "phone-1" };
		notifications.connectDevice(first, "device-1");

		// When
		raise(question());
		raise(question());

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
		const { notifications, sent, raise, settle } = setup();
		const first = { name: "phone-1" };
		notifications.connectDevice(first, "device-1");
		raise(question());
		notifications.disconnectDevice(first);

		// When
		const second = { name: "phone-2" };
		notifications.connectDevice(second, "device-1");

		// Then
		expect(sent.get(second)).toHaveLength(1);

		// When
		settle(question());
		notifications.disconnectDevice(second);
		const third = { name: "phone-3" };
		notifications.connectDevice(third, "device-1");

		// Then
		expect(sent.get(third)).toBeUndefined();
	});

	test("a question asked again under a new request id does not ring a device that has it", () => {
		// Given
		const { notifications, sent, raise } = setup();
		const phone = { name: "phone" };
		notifications.connectDevice(phone, "device-1");
		raise(question("q-1"));
		notifications.ack(phone, "question:q-1");

		// When
		raise({ ...question("q-1"), actionId: "q-1-again" });
		const reconnected = { name: "phone-2" };
		notifications.disconnectDevice(phone);
		notifications.connectDevice(reconnected, "device-1");

		// Then
		expect(sent.get(phone)?.map((notification) => notification.actionId)).toEqual(["q-1"]);
		expect(sent.get(reconnected)).toBeUndefined();
	});

	test("acks require a connected device that was actually sent the pending notification", () => {
		// Given
		const { notifications, raise } = setup();
		const phone = { name: "phone" };
		const observer = { name: "observer" };
		notifications.connectDevice(phone, "device-1");
		raise(question());

		// When / Then
		expect(notifications.ack(observer, "question:q-1")).toBe(false);
		expect(notifications.ack(phone, "question:missing")).toBe(false);
		expect(notifications.ack(phone, "question:q-1")).toBe(true);
	});
});
