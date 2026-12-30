import { expect, test } from "bun:test";
import mainStrings from "../../web/i18n/main.js";
import * as shortcuts from "../../web/shortcuts.js";
import { panelShortcut } from "../../web/shortcuts.js";
import { GUARDS } from "./shortcuts-web.guards.ts";

const key = (code: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing", boolean>> = {}) => ({
	code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, ...mods,
});

test("Ctrl+E toggles the 이벤트 panel and Ctrl+C toggles 확인함, matched by physical key on any layout", () => {
	expect(panelShortcut(key("KeyE", { ctrlKey: true }))).toBe("events");
	expect(panelShortcut(key("KeyC", { ctrlKey: true }))).toBe("inbox");
	expect(panelShortcut(key("KeyI", { ctrlKey: true }))).toBeNull();
	expect(panelShortcut(key("KeyK", { ctrlKey: true }))).toBeNull();
	expect(panelShortcut(key("KeyE"))).toBeNull();
});

test("Cmd, Alt and Shift combinations and IME composition are left to the browser", () => {
	for (const mod of ["metaKey", "altKey", "shiftKey", "isComposing"] as const) {
		expect(panelShortcut(key("KeyE", { ctrlKey: true, [mod]: true }))).toBeNull();
		expect(panelShortcut(key("KeyC", { ctrlKey: true, [mod]: true }))).toBeNull();
	}
	expect(panelShortcut(key("KeyC", { metaKey: true }))).toBeNull();
});

for (const guard of GUARDS) test(`guard: ${guard.name}`, () => guard.run(shortcuts));

test("the keydown handler passes the page and focused-field selection, so Ctrl+C with a selection copies", async () => {
	const app = await Bun.file(new URL("../../web/app.js", import.meta.url)).text();
	expect(app).toContain("panelShortcut(ev, hasTextSelection(window.getSelection(), document.activeElement))");
	const handler = app.slice(app.indexOf("panelShortcut(ev,"));
	expect(handler.indexOf("if (!panel) return;")).toBeLessThan(handler.indexOf("ev.preventDefault();"));
});

test("the menu holds 확인함 and the chat's own menu 이벤트, both exposing open state, shortcut and a tooltip with the key", async () => {
	const html = await Bun.file(new URL("../../web/index.html", import.meta.url)).text();
	const buttons = [...html.matchAll(/<button[^>]*id="(toggle-[a-z]+)"[^>]*>/g)].map((m) => ({ id: m[1], tag: m[0] }));
	const part = (start: string, end: string) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
	expect(part('<nav class="side-nav"', "</nav>")).toContain('id="toggle-inbox"');
	expect(part('<div class="menu head-menu"', "</div>")).toContain('id="toggle-dev"');
	const inbox = buttons.find((b) => b.id === "toggle-inbox")!.tag;
	const dev = buttons.find((b) => b.id === "toggle-dev")!.tag;
	// The inbox is a screen of the menu: while it shows, its control is marked as the current one (web/pages.js).
	const [app, pages] = await Promise.all(["app", "pages"].map((name) => Bun.file(new URL(`../../web/${name}.js`, import.meta.url)).text()));
	expect(app).toContain('inbox: () => $("toggle-inbox")');
	expect(pages).toContain('if (page === at) el?.setAttribute("aria-current", "page");\n\t\t\telse el?.removeAttribute("aria-current");');
	expect(inbox).toContain('aria-controls="inbox"');
	expect(inbox).toContain('aria-keyshortcuts="Control+C"');
	// The tooltip text is the UI-language dictionary's (data-i18n-tip); both languages name the key.
	const tip = (tag: string) => /data-i18n-tip="([^"]+)"/.exec(tag)?.[1] ?? "";
	for (const lang of ["en", "ko"] as const) expect(mainStrings[lang][tip(inbox)]).toMatch(/\(Ctrl\+C\)$/);
	expect(inbox).not.toContain("Ctrl+I");
	for (const lang of ["en", "ko"] as const) expect(mainStrings[lang][tip(inbox)]).not.toContain("Ctrl+I");
	expect(dev).toContain('aria-expanded="false"');
	expect(dev).toContain('aria-controls="dev"');
	expect(dev).toContain('aria-keyshortcuts="Control+E"');
	for (const lang of ["en", "ko"] as const) expect(mainStrings[lang][tip(dev)]).toMatch(/\(Ctrl\+E\)$/);
});
