import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import * as web from "../../web/app-download.js";
import { cssDeclared, settingsSection } from "../fixtures/web-page.ts";
import { GUARDS } from "./app-download-web.guards.ts";

setLanguage("ko");

for (const guard of GUARDS) test(`app-download-web guard: ${guard.name}`, () => guard.run(web));

const ROOT = join(import.meta.dir, "../..");

test("the 설정 screen has the 앱 내려받기 area after 기기 등록 in the same pane: the 생성 button in the place of the QR box, countdown, version and message", () => {
	const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
	const { pane, markup } = settingsSection(html, "app-download");
	expect(pane).toBe(settingsSection(html, "enroll").pane);
	for (const id of ["apk-title", "apk-left", "apk-qr", "apk-version", "apk-message", "apk-renew"]) expect(markup).toContain(`id="${id}"`);
	expect(markup).toMatch(/<span id="apk-title" data-i18n="settings\.apk\.title">[^<]+<\/span>/);
	expect(markup.indexOf("id=\"apk-qr\"")).toBeLessThan(markup.indexOf("id=\"apk-renew\""));
	expect(markup.indexOf("id=\"apk-renew\"")).toBeLessThan(markup.indexOf("id=\"apk-message\""));
	const body = html.slice(html.indexOf("<div class=\"settings-body\" id=\"settings-body\">"), html.indexOf("<footer class=\"setup-foot\""));
	expect(body.indexOf("id=\"enroll\"")).toBeGreaterThan(0);
	expect(body.indexOf("id=\"app-download\"")).toBeGreaterThan(body.indexOf("id=\"enroll\""));
	const css = readFileSync(join(ROOT, "web/style.css"), "utf8");
	// The body scrolls by itself, and the QR code keeps its width: its column in the card is as wide as the code.
	expect([cssDeclared(css, ".settings-body", "min-height"), cssDeclared(css, ".settings-body", "overflow-y")]).toEqual(["0", "auto"]);
	const width = cssDeclared(css, ".enroll-qr", "width");
	expect(width).toMatch(/^\d+px$/);
	expect(cssDeclared(css, ".set-card:has(> .enroll-qr:not([hidden]))", "grid-template-columns")).toBe(`${width} minmax(0, 1fr)`);
});

test("app.js drives the area through web/app-download.js: start on open, stop on close, 생성 makes a QR", () => {
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
	expect(app).toContain("import { createAppDownload } from \"./app-download.js\";");
	const open = app.slice(app.indexOf("function openSettings("), app.indexOf("function closeSettings()"));
	expect(open).toContain("\tappDownload.start();");
	const close = app.slice(app.indexOf("function closeSettings()"));
	expect(close.slice(0, close.indexOf("\n}\n"))).toContain("appDownload.stop();");
	expect(app).toContain("apkEls.renew.onclick = () => void appDownload.renew();");
});
