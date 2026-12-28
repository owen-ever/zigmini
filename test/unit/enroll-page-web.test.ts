import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS } from "./enroll-page-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
const css = readFileSync(join(ROOT, "web/style.css"), "utf8");

for (const guard of GUARDS) test(`enroll page guard: ${guard.name}`, () => guard.run({ app }));

test("the settings hold the new lines where they belong: the note under the enrollment line, the line above the device list, the problem under the address and the Home Wi-Fi line under the form", () => {
	const order = [...html.matchAll(/ id="(enroll-message|enroll-note|device-reenroll|device-list|access-current|access-problem|access-form|access-note|access-message)"/g)].map((match) => match[1]);
	expect(order).toEqual(["enroll-message", "enroll-note", "device-reenroll", "device-list", "access-current", "access-problem", "access-form", "access-note", "access-message"]);
	expect(html).toContain('<p class="enroll-message" id="enroll-note" hidden></p>');
	expect(html).toContain('<p class="enroll-message" id="device-reenroll" hidden></p>');
	expect(html).toContain('<p class="enroll-message error" id="access-problem" hidden></p>');
	// A screen reader hears what Home Wi-Fi does with the field it belongs to.
	expect(html).toMatch(/<select class="access-input" id="access-choice" aria-describedby="access-note" /);
	expect(html).toMatch(/<p class="enroll-message" id="access-note" data-i18n="settings\.access\.homeWifi\.note" hidden>[^<]+<\/p>/);
});

test("the page has a place for requests where the QR code is, a region that says a new request to a screen reader, and sends the answers with the owner proof", () => {
	expect(html).toContain('<div class="enroll-requests" id="enroll-requests" role="list" data-i18n-attr="aria-label:settings.enroll.requests"></div>');
	expect(html.indexOf('id="enroll-requests"')).toBeGreaterThan(html.indexOf('id="enroll-title"'));
	expect(html.indexOf('id="enroll-requests"')).toBeLessThan(html.indexOf('id="enroll-qr"'));
	expect(html).toContain('<div class="sr-only" id="device-request-alert" role="alert"></div>');
	expect(app).toContain("announce: (text) => { requestAlert.textContent = text; },");
	expect(app).toContain("ownerFetch: (path, init) => macOwnerFetch((owner) => fetch(path, { ...init, headers: owner })),");
});

test("on a phone the settings take the width of the screen and no more, and the answers of a request are 44px high", () => {
	// Seen at 390px in English before the fix: a device row that does not wrap made the card 426px wide.
	const phone = css.slice(css.indexOf("@media (max-width: 640px) {\n\t/* The column takes the width of the screen"));
	expect(phone.slice(0, phone.indexOf("\n}"))).toContain("\t.settings { padding: 0; grid-template-columns: minmax(0, 1fr); }\n");
	expect(phone.slice(0, phone.indexOf("\n}"))).toContain("\t#enroll .btn, .device-request .btn { min-height: 44px; }\n");
});

test("app.js binds the method field to the line under it, and the setup page moves the whole External access block", () => {
	expect(app).toContain("accessEls.choice.onchange = renderAccessChoice;");
	expect(app).toContain("access: [$(\"access-title\").parentElement, accessEls.current, accessEls.problem, accessEls.form, accessEls.note, accessEls.message, accessEls.ask]");
});
