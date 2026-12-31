/** What a phone shows for an inbox card. The wire name `question.notification` is older than the other cards (bug 975). */
export interface QuestionNotification {
	readonly id: string;
	readonly conv: string;
	readonly actionId: string;
	readonly title: string;
	readonly text: string;
}

/** An inbox card that waits for the user's answer (src/card-notices.ts). */
export interface WaitingCard extends Omit<QuestionNotification, "id"> {
	/** The decision's id. It stays when the engine asks again under a new request id. */
	readonly key: string;
	/** Main's git security card: its guard record, and the records of the older cards it takes the place of (improvement 822). */
	readonly guard?: { readonly card: string; readonly replaces: readonly string[] };
}

/** The stored inbox, read each time before anything is sent: a card answered elsewhere a moment ago rings no phone. */
export interface WaitingInbox {
	waiting(): readonly WaitingCard[];
	/** Whether a card that is not waiting now can wait again (its answer is on the way, its engine is away). */
	open(key: string): boolean;
}

type DeviceConnection = {
	readonly deviceId: string;
	readonly sent: Set<string>;
};

type Announced = {
	/** The alert's id on the phone. A card that replaces another keeps the older one's id, so the app updates that alert without ringing. */
	readonly id: string;
	readonly acknowledgedDevices: Set<string>;
	card: WaitingCard;
	waiting: boolean;
};

/** Offers each inbox card that waits for an answer once per paired-device connection until the device acknowledged it. */
export class QuestionNotifications<Connection extends object> {
	private readonly devices = new Map<Connection, DeviceConnection>();
	private readonly webPresence = new Map<Connection, boolean>();
	private readonly announced = new Map<string, Announced>();

	constructor(private readonly send: (connection: Connection, notification: QuestionNotification) => void, private readonly inbox: WaitingInbox) {}

	connectDevice(connection: Connection, deviceId: string): void {
		if (this.devices.get(connection)?.deviceId === deviceId) return;
		this.devices.set(connection, { deviceId, sent: new Set() });
		this.refresh();
	}

	disconnectDevice(connection: Connection): void {
		if (!this.devices.delete(connection)) return;
		this.refresh();
	}

	setWebPresence(connection: Connection, visible: boolean): void {
		this.webPresence.set(connection, visible);
		this.refresh();
	}

	disconnectWeb(connection: Connection): void {
		if (!this.webPresence.delete(connection)) return;
		this.refresh();
	}

	/** Reads the inbox again and sends what a device has not seen. Every change of a card calls it. */
	refresh(): void {
		const waiting = new Set<string>();
		for (const card of this.inbox.waiting()) {
			waiting.add(card.key);
			const known = this.announced.get(card.key);
			if (known) Object.assign(known, { card, waiting: true });
			else this.announced.set(card.key, { id: this.replacedBy(card)?.id ?? `question:${card.actionId}`, acknowledgedDevices: new Set(), card, waiting: true });
		}
		for (const [key, known] of this.announced) {
			if (waiting.has(key)) continue;
			known.waiting = false;
			if (!this.inbox.open(key)) this.announced.delete(key);
		}
		this.deliverOutstanding();
	}

	ack(connection: Connection, id: string): boolean {
		const device = this.devices.get(connection);
		const known = [...this.announced.values()].find((candidate) => candidate.id === id);
		if (!device || !known || !device.sent.has(known.card.key)) return false;
		known.acknowledgedDevices.add(device.deviceId);
		return true;
	}

	private replacedBy(card: WaitingCard): Announced | undefined {
		return [...this.announced.values()].find((known) => known.card.guard !== undefined && card.guard?.replaces.includes(known.card.guard.card));
	}

	private hasVisibleWeb(): boolean {
		return [...this.webPresence.values()].some(Boolean);
	}

	private deliverOutstanding(): void {
		if (this.hasVisibleWeb()) return;
		for (const [key, { id, card, waiting, acknowledgedDevices }] of this.announced) {
			if (!waiting) continue;
			const activeDeliveries = new Set(
				[...this.devices.values()]
					.filter((device) => device.sent.has(key))
					.map((device) => device.deviceId),
			);
			for (const [connection, device] of this.devices) {
				if (acknowledgedDevices.has(device.deviceId) || activeDeliveries.has(device.deviceId)) continue;
				this.send(connection, { id, conv: card.conv, actionId: card.actionId, title: card.title, text: card.text });
				device.sent.add(key);
				activeDeliveries.add(device.deviceId);
			}
		}
	}
}
