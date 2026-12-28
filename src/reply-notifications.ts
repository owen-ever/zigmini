import { hiddenAfter } from "./cache-warm.ts";
import type { NotificationSettings, ReplyNotification } from "./protocol.ts";
import type { Store } from "./store.ts";

export interface NativeReplySource {
	readonly sessionPath: string;
	readonly conv: string;
	readonly workId?: string;
	readonly title: string;
}

export interface NativeReplyEntry {
	readonly id?: string;
	readonly type?: string;
	readonly customType?: string;
	readonly message?: {
		readonly role?: string;
		readonly content?: unknown;
		readonly stopReason?: string;
		readonly errorMessage?: string;
	};
}

/** entry_appended carries a persisted entry, unlike message_end's identity-free message object. */
export function nativeReplyEntry(value: unknown): NativeReplyEntry | null {
	if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "string" || !value.id ||
		!("type" in value) || typeof value.type !== "string") return null;
	const message = "message" in value ? value.message : undefined;
	if (typeof message !== "object" || message === null) return { id: value.id, type: value.type,
		...("customType" in value && typeof value.customType === "string" ? { customType: value.customType } : {}) };
	return {
		id: value.id, type: value.type,
		message: {
			role: "role" in message && typeof message.role === "string" ? message.role : undefined,
			stopReason: "stopReason" in message && typeof message.stopReason === "string" ? message.stopReason : undefined,
			errorMessage: "errorMessage" in message && typeof message.errorMessage === "string" ? message.errorMessage : undefined,
			content: "content" in message ? message.content : undefined,
		},
	};
}

function replyText(entry: NativeReplyEntry): string | null {
	const message = entry.type === "message" ? entry.message : undefined;
	// Only native completed assistant messages qualify, including intermediate tool-use messages.
	if (message?.role !== "assistant" || !["stop", "toolUse", "length"].includes(message.stopReason ?? "") || message.errorMessage) return null;
	const content = message.content;
	const text = typeof content === "string" ? content : Array.isArray(content)
		? content.flatMap((part: unknown) => typeof part === "object" && part !== null &&
			"type" in part && part.type === "text" && "text" in part && typeof part.text === "string" ? [part.text] : []).join("")
		: "";
	return text.trim() ? text : null;
}

export class ReplyNotifications<Connection extends object> {
	/** Work 0f5a41be: the session files whose newest entry belongs to a hidden keep-alive turn; its answer is no reply to anyone. */
	private readonly hidden = new Set<string>();
	private readonly devices = new Map<Connection, { deviceId: string; sent: Set<string> }>();

	constructor(private readonly store: Store, private readonly send: (connection: Connection, notification: ReplyNotification) => void) {}

	settings(): NotificationSettings {
		return { mode: this.store.getSetting("notifications.mode") === "all-replies" ? "all-replies" : "inbox-only" };
	}

	revision(): string {
		return this.store.getSetting("notifications.revision") ?? "0";
	}

	/** The read's revision is captured before RPC, so a toggle cannot admit an older in-flight read. */
	observe(source: NativeReplySource, entries: readonly NativeReplyEntry[], revision: string): void {
		if (revision !== this.revision()) return;
		const conv = this.store.getConversation(source.conv);
		const applied = conv?.agentId
			? this.store.getEvent(this.store.lastSeq(source.conv, "agent.applied")) : null;
		const agentNotify = !conv?.agentId || (applied !== null &&
			applied.seq > this.store.lastSeq(source.conv, "session.rotated") &&
			typeof applied.data === "object" && applied.data !== null && "notify" in applied.data && applied.data.notify === true);
		for (const entry of entries) {
			if (typeof entry.id !== "string" || !entry.id) throw new Error("reply_history_entry_without_id");
			const hidden = hiddenAfter(this.hidden.has(source.sessionPath),
				entry.type === "custom_message" ? { role: "custom", customType: entry.customType } : entry.type === "message" ? { role: entry.message?.role } : undefined);
			if (hidden) this.hidden.add(source.sessionPath); else this.hidden.delete(source.sessionPath);
			const text = hidden ? null : replyText(entry);
			const notification = this.settings().mode === "all-replies" && agentNotify && text !== null ? {
				id: crypto.randomUUID(), conv: source.conv, title: source.title, text,
				...(source.workId ? { workId: source.workId } : {}),
			} : null;
			this.store.recordReplyNotification(source.sessionPath, entry.id, notification);
		}
		this.deliver();
	}

	setMode(mode: NotificationSettings["mode"]): void {
		if (mode === this.settings().mode) return;
		this.store.setNotificationMode(mode);
	}

	connectDevice(connection: Connection, deviceId: string): void {
		if (this.devices.get(connection)?.deviceId === deviceId) return;
		this.devices.set(connection, { deviceId, sent: new Set() });
		this.deliver();
	}

	disconnectDevice(connection: Connection): void {
		this.devices.delete(connection);
		this.deliver();
	}

	ack(connection: Connection, id: string): boolean {
		const device = this.devices.get(connection);
		if (!device?.sent.has(id)) return false;
		this.store.ackReplyNotification(id, device.deviceId);
		return true;
	}

	/** Flushes committed occurrences, including explicitly published work replies. */
	deliver(): void {
		if (this.settings().mode !== "all-replies") return;
		for (const [connection, device] of this.devices) {
			for (const notification of this.store.pendingReplyNotifications(device.deviceId)) {
				if ([...this.devices.values()].some((other) => other.deviceId === device.deviceId && other.sent.has(notification.id))) continue;
				device.sent.add(notification.id);
				this.send(connection, notification);
			}
		}
	}
}

/** Native owners use this narrow seam; notification transport never observes synthetic chat publication. */
export type NativeReplyObserver = Pick<ReplyNotifications<object>, "observe" | "revision" | "settings">;

/** Writes serialize across awaited activation snapshots; rejected requests never reach the queue. */
export class NotificationSettingsApi {
	private writes: Promise<unknown> = Promise.resolve();

	constructor(private readonly notifications: Pick<ReplyNotifications<object>, "settings" | "setMode">,
		private readonly baseline: () => Promise<void>, private readonly publish: (settings: NotificationSettings) => void) {}

	async handle(req: Request): Promise<Response> {
		if (req.method === "GET") return Response.json(this.notifications.settings());
		if (req.method !== "PUT") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		const body: unknown = await req.json().catch(() => null);
		if (typeof body !== "object" || body === null || Array.isArray(body) || Object.keys(body).length !== 1 ||
			!("mode" in body) || (body.mode !== "inbox-only" && body.mode !== "all-replies")) {
			return Response.json({ error: "invalid_notification_settings" }, { status: 400 });
		}
		const mode = body.mode;
		const write = this.writes.then(async () => {
			if (mode === "all-replies" && this.notifications.settings().mode !== mode) await this.baseline();
			this.notifications.setMode(mode);
			const settings = this.notifications.settings();
			this.publish(settings);
			return Response.json(settings);
		});
		this.writes = write.catch(() => undefined);
		return write;
	}
}
