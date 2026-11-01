import type { Envelope } from "./protocol.ts";
import { say, type Text } from "./server-text.ts";

const DEFAULT_TITLE: Text = { en: "An answer is needed", ko: "답변이 필요합니다" };

export interface QuestionNotification {
	readonly id: string;
	readonly conv: string;
	readonly actionId: string;
	readonly title: string;
	readonly text: string;
}

type DeviceConnection = {
	readonly deviceId: string;
	readonly sent: Set<string>;
};

type PendingQuestion = {
	notification: QuestionNotification;
	readonly acknowledgedDevices: Set<string>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function questionText(data: Record<string, unknown>, fallback: string): string {
	if (!Array.isArray(data.questions)) return typeof data.detail === "string" && data.detail.trim() ? data.detail.trim() : fallback;
	const lines = data.questions.flatMap((value) => {
		if (!isRecord(value) || typeof value.question !== "string" || !value.question.trim()) return [];
		const header = typeof value.header === "string" && value.header.trim() ? `${value.header.trim()}: ` : "";
		return [`${header}${value.question.trim()}`];
	});
	return lines.length > 0 ? lines.join("\n") : fallback;
}

function notificationOf(data: unknown, envelopeConv = "*"): QuestionNotification | null {
	if (!isRecord(data) || data.method !== "question" || typeof data.actionId !== "string" || !data.actionId) return null;
	const conv = typeof data.conv === "string" && data.conv ? data.conv : envelopeConv;
	const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : say(DEFAULT_TITLE);
	return {
		id: `question:${data.actionId}`,
		conv,
		actionId: data.actionId,
		title,
		text: questionText(data, title),
	};
}

/** Tracks live work questions and offers each one once per paired-device connection until acknowledged. */
export class QuestionNotifications<Connection extends object> {
	private readonly devices = new Map<Connection, DeviceConnection>();
	private readonly webPresence = new Map<Connection, boolean>();
	private readonly pending = new Map<string, PendingQuestion>();

	constructor(private readonly send: (connection: Connection, notification: QuestionNotification) => void) {}

	connectDevice(connection: Connection, deviceId: string): void {
		if (this.devices.get(connection)?.deviceId === deviceId) return;
		this.devices.set(connection, { deviceId, sent: new Set() });
		this.deliverOutstanding();
	}

	disconnectDevice(connection: Connection): void {
		if (!this.devices.delete(connection)) return;
		this.deliverOutstanding();
	}

	setWebPresence(connection: Connection, visible: boolean): void {
		this.webPresence.set(connection, visible);
		if (!this.hasVisibleWeb()) this.deliverOutstanding();
	}

	disconnectWeb(connection: Connection): void {
		if (!this.webPresence.delete(connection)) return;
		if (!this.hasVisibleWeb()) this.deliverOutstanding();
	}

	onEnvelope(envelope: Pick<Envelope, "type" | "conv" | "data">): void {
		switch (envelope.type) {
			case "action.request": {
				const notification = notificationOf(envelope.data, envelope.conv);
				if (notification) this.upsert(notification);
				return;
			}
			case "action.resolved": {
				if (!isRecord(envelope.data) || typeof envelope.data.actionId !== "string") return;
				this.remove(envelope.data.actionId);
				return;
			}
			default:
				return;
		}
	}

	sync(approvals: unknown): void {
		if (!Array.isArray(approvals)) return;
		const live = new Set<string>();
		for (const approval of approvals) {
			const notification = notificationOf(approval);
			if (!notification) continue;
			live.add(notification.id);
			this.upsert(notification);
		}
		for (const id of this.pending.keys()) {
			if (!live.has(id)) this.pending.delete(id);
		}
	}

	ack(connection: Connection, id: string): boolean {
		const device = this.devices.get(connection);
		const question = this.pending.get(id);
		if (!device || !question || !device.sent.has(id)) return false;
		question.acknowledgedDevices.add(device.deviceId);
		return true;
	}

	private upsert(notification: QuestionNotification): void {
		const existing = this.pending.get(notification.id);
		if (existing) existing.notification = notification;
		else this.pending.set(notification.id, { notification, acknowledgedDevices: new Set() });
		this.deliverOutstanding();
	}

	private remove(actionId: string): void {
		this.pending.delete(`question:${actionId}`);
	}

	private hasVisibleWeb(): boolean {
		return [...this.webPresence.values()].some(Boolean);
	}

	private deliverOutstanding(): void {
		if (this.hasVisibleWeb()) return;
		for (const [id, question] of this.pending) {
			const activeDeliveries = new Set(
				[...this.devices.values()]
					.filter((device) => device.sent.has(id))
					.map((device) => device.deviceId),
			);
			for (const [connection, device] of this.devices) {
				if (question.acknowledgedDevices.has(device.deviceId) || activeDeliveries.has(device.deviceId)) continue;
				this.send(connection, question.notification);
				device.sent.add(id);
				activeDeliveries.add(device.deviceId);
			}
		}
	}
}
