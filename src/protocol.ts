export const PROTOCOL_VERSION = 1;

export type Channel = "web" | "app" | "home" | "hud" | "discord";
export type Trust = "owner" | "owner-voice" | "unknown";

export interface Source {
	channel: Channel;
	adapter: string;
	device?: string;
}

export interface Envelope<T extends string = string, D = unknown> {
	v: typeof PROTOCOL_VERSION;
	id: string;
	ts: string;
	conv: string;
	type: T;
	data: D;
	/** Position in the conversation's stored event log; absent for events that are not stored (deltas). */
	seq?: number;
}

export interface ConversationInfo {
	id: string;
	title: string;
	threadId: string | null;
	createdAt: string;
}

export interface ActionAnswerData {
	actionId: string;
	value?: string;
	confirmed?: boolean;
	cancel?: boolean;
	/** ask_user_question answer: question id -> chosen option labels and/or free text. */
	answers?: Record<string, { selected: string[]; text?: string }>;
	comment?: string;
}

export type ClientMessage =
	| { type: "hello"; data: { client: string; version: string } }
	| { type: "client.presence"; data: { visible: boolean } }
	| { type: "history.get"; conv: string; before?: number; after?: number; limit?: number }
	| { type: "conversation.create"; data: { title: string } }
	| { type: "input.text"; conv: string; data: { text: string; images?: string[] } }
	| { type: "input.action"; conv: string; data: ActionAnswerData }
	| { type: "input.interrupt"; conv: string; data: Record<string, never> }
	| { type: "conversation.rotate"; conv: string }
	| { type: "reminder.ack"; data: { id: string } }
	| { type: "question.notification.ack"; data: { id: string } };
