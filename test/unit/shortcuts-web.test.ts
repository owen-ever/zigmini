import { expect, test } from "bun:test";
import { panelShortcut } from "../../web/shortcuts.js";

const key = (code: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing", boolean>> = {}) => ({
	code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, ...mods,
});

test("Ctrl+E toggles the 이벤트 panel and Ctrl+I toggles 확인함, matched by physical key on any layout", () => {
	expect(panelShortcut(key("KeyE", { ctrlKey: true }))).toBe("events");
	expect(panelShortcut(key("KeyI", { ctrlKey: true }))).toBe("inbox");
	expect(panelShortcut(key("KeyK", { ctrlKey: true }))).toBeNull();
	expect(panelShortcut(key("KeyE"))).toBeNull();
});

test("Cmd, Alt and Shift combinations and IME composition are left to the browser", () => {
	for (const mod of ["metaKey", "altKey", "shiftKey", "isComposing"] as const) {
		expect(panelShortcut(key("KeyE", { ctrlKey: true, [mod]: true }))).toBeNull();
		expect(panelShortcut(key("KeyI", { ctrlKey: true, [mod]: true }))).toBeNull();
	}
	expect(panelShortcut(key("KeyI", { metaKey: true }))).toBeNull();
});

test("the header puts 확인함 just left of 이벤트, both exposing open state and shortcut", async () => {
	const html = await Bun.file(new URL("../../web/index.html", import.meta.url)).text();
	const buttons = [...html.matchAll(/<button[^>]*id="(toggle-[a-z]+)"[^>]*>/g)].map((m) => ({ id: m[1], tag: m[0] }));
	const ids = buttons.map((b) => b.id);
	expect(ids.indexOf("toggle-dev") - ids.indexOf("toggle-inbox")).toBe(1);
	const inbox = buttons.find((b) => b.id === "toggle-inbox")!.tag;
	const dev = buttons.find((b) => b.id === "toggle-dev")!.tag;
	expect(inbox).toContain('aria-expanded="false"');
	expect(inbox).toContain('aria-controls="inbox"');
	expect(inbox).toContain('aria-keyshortcuts="Control+I"');
	expect(dev).toContain('aria-expanded="false"');
	expect(dev).toContain('aria-controls="dev"');
	expect(dev).toContain('aria-keyshortcuts="Control+E"');
});
