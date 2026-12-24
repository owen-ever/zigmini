import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import * as web from "../../web/app-download.js";
import { GUARDS } from "./app-download-web.guards.ts";

setLanguage("ko");

for (const guard of GUARDS) test(`app-download-web guard: ${guard.name}`, () => guard.run(web));

const ROOT = join(import.meta.dir, "../..");

test("the 설정 dialog has the 앱 내려받기 area after 기기 등록: the 생성 button in the place of the QR box, countdown, version and message", () => {
	const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
	const dialog = html.slice(html.indexOf("<aside class=\"settings\""), html.indexOf("</aside>", html.indexOf("<aside class=\"settings\"")));
	expect(dialog.indexOf("id=\"enroll\"")).toBeLessThan(dialog.indexOf("id=\"app-download\""));
	for (const id of ["apk-title", "apk-left", "apk-qr", "apk-version", "apk-message", "apk-renew"]) expect(dialog).toContain(`id="${id}"`);
	expect(dialog).toMatch(/<span id="apk-title" data-i18n="settings\.apk\.title">[^<]+<\/span>/);
	expect(dialog.indexOf("id=\"apk-qr\"")).toBeLessThan(dialog.indexOf("id=\"apk-renew\""));
	expect(dialog.indexOf("id=\"apk-renew\"")).toBeLessThan(dialog.indexOf("id=\"apk-message\""));
	const body = dialog.slice(dialog.indexOf("<div class=\"settings-body\">"));
	expect(body.indexOf("id=\"enroll\"")).toBeGreaterThan(0);
	expect(body.indexOf("id=\"app-download\"")).toBeGreaterThan(body.indexOf("id=\"enroll\""));
	const css = readFileSync(join(ROOT, "web/style.css"), "utf8");
	expect(css).toContain(".settings-body { flex: 1; min-height: 0; overflow-y: auto;");
	expect(css).toContain(".enroll-qr { flex: none;");
});

test("app.js drives the area through web/app-download.js: start on open, stop on close, 생성 makes a QR", () => {
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
	expect(app).toContain("import { createAppDownload } from \"./app-download.js\";");
	const open = app.slice(app.indexOf("function openSettings()"), app.indexOf("function closeSettings()"));
	expect(open).toContain("\tappDownload.start();");
	const close = app.slice(app.indexOf("function closeSettings()"));
	expect(close.slice(0, close.indexOf("\n}\n"))).toContain("appDownload.stop();");
	expect(app).toContain("apkEls.renew.onclick = () => void appDownload.renew();");
});
