import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import * as enroll from "../../web/enroll.js";
import enrollStrings from "../../web/i18n/enroll.js";
import { settingsSection } from "../fixtures/web-page.ts";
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

test("the page has the 설정 screen with the 기기 등록 area: the 생성 button in the place of the QR box, countdown and the device list", () => {
	const html = read("web/index.html");
	expect(html).toContain('id="toggle-settings"');
	expect(html).toMatch(/<section class="page settings" id="settings" role="region" aria-labelledby="settings-title"[^>]* hidden>/);
	expect(settingsSection(html, "enroll").pane).toBe("phone");
	// A screen has no close button: opening another one of the menu closes it, and so does Escape.
	const app = read("web/app.js");
	expect(app).toMatch(/const pages = createPages\(\{(?:(?!\n\}\);)[\s\S])*settings: \(\) => closeSettings\(\)/);
	expect(app).toMatch(/settings\.el\.addEventListener\("keydown", \(ev\) => \{(?:(?!\n\}\);)[\s\S])*\n\tif \(ev\.key === "Escape"\) \{(?:(?!\n\t\})[\s\S])*closeSettings\(\);/);
	for (const id of ["settings-title", "enroll-qr", "enroll-left", "enroll-message", "enroll-renew", "device-list"]) expect(html).toContain(`id="${id}"`);
	// The texts are the UI-language dictionary's (web/i18n/main.js), named by key on the elements.
	expect(html).toMatch(/<button type="button" class="text-btn" id="enroll-renew" data-i18n="settings\.enroll\.renew" hidden>[^<]+<\/button>/);
	expect(html).toMatch(/<div class="enroll-qr" id="enroll-qr" role="img" data-i18n-attr="aria-label:settings\.enroll\.qrLabel" hidden><\/div>/);
	// Improvement 762: without a QR the button stands where the QR shows, ahead of the message.
	expect(html.indexOf('id="enroll-qr"')).toBeLessThan(html.indexOf('id="enroll-renew"'));
	expect(html.indexOf('id="enroll-renew"')).toBeLessThan(html.indexOf('id="enroll-message"'));
	// Bug 760: the copy button starts hidden and shows with the QR alone.
	expect(html).toMatch(/<button type="button" class="text-btn" id="enroll-copy" data-i18n="settings\.enroll\.copy" hidden>[^<]+<\/button>/);
});

test("app.js drives the panel through web/enroll.js: start on open, stop on close, device.list pushes, 생성 button, revoke per row", () => {
	const app = read("web/app.js");
	expect(app).toContain('import { createEnrollment, NO_DEVICES_LINE, openRequest, reenrollNotice, REVOKE_ARMED_LABEL, REVOKE_LABEL } from "./enroll.js";');
	// The enrollment draws both the settings and the row above the chat from one list (work 56d17a48).
	expect(app).toMatch(/case "device\.list":\n\t\t\tenrollment\.setDevices\(e\.data\);\n\t\t\treturn;/);
	const open = app.slice(app.indexOf("function openSettings("), app.indexOf("function closeSettings()"));
	expect(open).toContain("void enrollment.start();");
	const close = app.slice(app.indexOf("function closeSettings()"), app.indexOf('settings.el.addEventListener("keydown"'));
	expect(close).toContain("enrollment.stop();");
	expect(app).toContain("enrollEls.renew.onclick = () => void enrollment.renew();");
	expect(app).toContain("enrollEls.copy.onclick = () => void enrollment.copy();");
	expect(app).toContain("\tenrollEls.copy.hidden = !view.qr;\n");
	expect(app).toContain("revoke.onclick = () => enrollment.revoke(row.id)");
	expect(app).toContain("qrcode: globalThis.qrcode,");
	const render = app.slice(app.indexOf("function renderEnrollment("), app.indexOf("const enrollment = createEnrollment("));
	expect(render).toContain('new DOMParser().parseFromString(svg, "image/svg+xml").documentElement');
	expect(render).not.toContain("payload");
	expect(render).not.toContain("token");
});

test("contract 6: the browser's own request screen, the unlock row and the lock event are gone from the page", () => {
	const boot = read("web/boot.js");
	for (const gone of ["/api/device/request", "/api/device/status", "pairing"]) expect(boot).not.toContain(gone);
	expect(boot).toContain('await import("./app.js");');
	expect(existsSync(join(ROOT, "web/i18n/boot.js"))).toBe(false);
	const app = read("web/app.js");
	for (const gone of ['case "device.pairing"', "deviceBannerState", '"unlock"']) expect(app).not.toContain(gone);
	expect(read("web/style.css")).not.toContain(".pairing");
});

test("the note under a version 2 QR code quotes the answer of an older app word for word, in both languages", () => {
	const own = read("android/core/src/main/kotlin/dev/zigmini/core/strings/AppStrings.kt").match(/"app\.notEnrollQr" to \("([^"]+)" to "([^"]+)"\)/);
	expect(own).not.toBeNull();
	expect(enrollStrings.en["enroll.olderApp"]).toContain(`"${own![1]}"`);
	expect(enrollStrings.ko["enroll.olderApp"]).toContain(`"${own![2]}"`);
});

test("the enrollment payload the QR carries never appears in any text the view model or the terminal drawing produce", () => {
	const view = enroll.enrollView({ status: "ready", error: "", made: { text: PAYLOAD, expiresAt: Date.now() + 60_000 }, svg: "<svg/>", left: 60 }, true);
	expect(JSON.stringify(view)).not.toContain("zigmini://");
	expect(JSON.stringify(view)).not.toContain(new URL(PAYLOAD).searchParams.get("t")!);
});
