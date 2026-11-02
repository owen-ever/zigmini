import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import * as enroll from "../../web/enroll.js";
import { GUARDS, PAYLOAD } from "./enroll-web.guards.ts";

// The guards compare the Korean texts.
setLanguage("ko");

// Plan Todo 15: the 기기 등록 area of the web 설정 panel. The decisions live in web/enroll.js and run through the guards;
// the page wiring (index.html, app.js) is checked on its source, the way voice-web.test.ts does.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

for (const guard of GUARDS) test(`enroll-web guard: ${guard.name}`, () => guard.run(enroll));

test("the vendored qrcode-generator is the unmodified 1.4.4 file and is listed for the page before boot.js", () => {
	const sha = createHash("sha256").update(readFileSync(join(ROOT, "web/vendor/qrcode.js"))).digest("hex");
	expect(sha).toBe("18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780");
	expect(read("web/vendor/VERSIONS.txt")).toContain("qrcode-generator 1.4.4 (MIT)");
	const html = read("web/index.html");
	expect(html.indexOf('<script src="/vendor/qrcode.js"></script>')).toBeGreaterThan(-1);
	expect(html.indexOf('<script src="/vendor/qrcode.js"></script>')).toBeLessThan(html.indexOf('<script src="/boot.js"'));
});

test("the page has the 설정 dialog with the 기기 등록 area: QR box, countdown, 새로 만들기 and the device list", () => {
	const html = read("web/index.html");
	expect(html).toContain('id="toggle-settings"');
	expect(html).toMatch(/<aside class="settings" id="settings" role="dialog" aria-labelledby="settings-title" hidden>/);
	for (const id of ["settings-title", "settings-close", "enroll-qr", "enroll-left", "enroll-message", "enroll-renew", "device-list"]) expect(html).toContain(`id="${id}"`);
	// The texts are the UI-language dictionary's (web/i18n/main.js), named by key on the elements.
	expect(html).toMatch(/<button type="button" class="text-btn" id="enroll-renew" data-i18n="settings\.enroll\.renew" hidden>[^<]+<\/button>/);
	expect(html).toMatch(/<div class="enroll-qr" id="enroll-qr" role="img" data-i18n-attr="aria-label:settings\.enroll\.qrLabel" hidden><\/div>/);
});

test("app.js drives the panel through web/enroll.js: start on open, stop on close, device.list pushes, renew button, revoke per row", () => {
	const app = read("web/app.js");
	expect(app).toContain('import { createEnrollment, NO_DEVICES_LINE, REVOKE_ARMED_LABEL, REVOKE_LABEL } from "./enroll.js";');
	expect(app).toMatch(/case "device\.list":\n\t\t\trenderDeviceRequests\(e\.data\);\n\t\t\tenrollment\.setDevices\(e\.data\);/);
	const open = app.slice(app.indexOf("function openSettings()"), app.indexOf("function closeSettings()"));
	expect(open).toContain("void enrollment.start();");
	const close = app.slice(app.indexOf("function closeSettings()"), app.indexOf('settings.el.addEventListener("keydown"'));
	expect(close).toContain("enrollment.stop();");
	expect(app).toContain("enrollEls.renew.onclick = () => void enrollment.renew();");
	expect(app).toContain("revoke.onclick = () => enrollment.revoke(row.id)");
	expect(app).toContain("qrcode: globalThis.qrcode,");
	const render = app.slice(app.indexOf("function renderEnrollment("), app.indexOf("const enrollment = createEnrollment("));
	expect(render).toContain('new DOMParser().parseFromString(svg, "image/svg+xml").documentElement');
	expect(render).not.toContain("payload");
	expect(render).not.toContain("token");
});

test("the enrollment payload the QR carries never appears in any text the view model or the terminal drawing produce", () => {
	const view = enroll.enrollView({ status: "ready", error: "", enrollment: { payload: PAYLOAD, expiresAt: Date.now() + 60_000 } }, Date.now());
	expect(JSON.stringify(view)).not.toContain("zigmini://");
	expect(JSON.stringify(view)).not.toContain(new URL(PAYLOAD).searchParams.get("t")!);
});
