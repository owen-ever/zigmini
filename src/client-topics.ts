/**
 * Bug 119: which chat socket gets which live event. Every chat socket joins both topics; the app (hello client "android",
 * the same in every app version) leaves the thinking topic, since it never shows thinking and each delta costs it work on
 * its main thread. The web page and devlog show thinking and stay on it.
 */
export const CHAT_TOPIC = "clients";
export const THINKING_TOPIC = "thinking";
export const APP_CLIENT = "android";

export function topicOf(type: string): string {
	return type === "thinking.delta" ? THINKING_TOPIC : CHAT_TOPIC;
}

export function showsThinking(client: unknown): boolean {
	return client !== APP_CLIENT;
}
