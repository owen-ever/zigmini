export type NotificationMode = "inbox-only" | "all-replies";
export const NOTIFICATION_SETTINGS_PATH: string;
export interface NotificationSettingsView {
	readonly mode: NotificationMode;
	readonly ready: boolean;
	readonly online: boolean;
	readonly busy: boolean;
	readonly error: string;
}
export interface NotificationSettingsController {
	readonly view: () => NotificationSettingsView;
	readonly read: () => Promise<void>;
	readonly set: (mode: NotificationMode) => Promise<void>;
	readonly connect: () => Promise<void>;
	readonly disconnect: () => void;
	readonly updated: (body: unknown) => void;
}
export type SettingsFetch = (path: string, init: RequestInit) => Promise<Pick<Response, "ok" | "json">>;
export function notificationMode(body: unknown): NotificationMode | null;
export function createNotificationSettings(fetcher: SettingsFetch, render: (view: NotificationSettingsView) => void): NotificationSettingsController;
export interface NotificationSettingsElements {
	readonly choice: { value: string; disabled: boolean; onchange: (() => Promise<void>) | null };
	readonly status: { textContent: string | null; classList: Pick<DOMTokenList, "toggle"> };
}
export function setupNotificationSettings(elements: NotificationSettingsElements, fetcher?: SettingsFetch): NotificationSettingsController;
