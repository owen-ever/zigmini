import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cssDeclared, PHONE, settingsSection } from "../fixtures/web-page.ts";
import { GUARDS } from "./enroll-page-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
const html = readFileSync(join(ROOT, "web/index.html"), "utf8");
const css = readFileSync(join(ROOT, "web/style.css"), "utf8");

for (const guard of GUARDS) test(`enroll page guard: ${guard.name}`, () => guard.run({ app }));

test("the settings hold the new lines where they belong: the note under the enrollment line, the line above the device list, the problem under the address and the Home Wi-Fi line under the form", () => {
	const lines = (section: string) => [...settingsSection(html, section).markup.matchAll(/ id="(enroll-message|enroll-note|device-reenroll|device-list|access-current|access-problem|access-form|access-note|access-message)"/g)].map((match) => match[1]);
	expect(lines("enroll")).toEqual(["enroll-message", "enroll-note"]);
	expect(lines("device-settings")).toEqual(["device-reenroll", "device-list"]);
	expect(lines("access-settings")).toEqual(["access-current", "access-problem", "access-form", "access-note", "access-message"]);
	// All three are about the phone and stand in one pane.
	expect(["enroll", "device-settings", "access-settings"].map((section) => settingsSection(html, section).pane)).toEqual(["phone", "phone", "phone"]);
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
	// Every grid from the page down to the pane has one column that may not grow past the screen, and the boxes between them may shrink.
	for (const grid of [".app", ".settings-main"]) {
		expect(cssDeclared(css, grid, "grid-template-columns", PHONE), grid).toBe("minmax(0, 1fr)");
	}
	// Work 47ca2c5d: the areas of the phone pane stand one under the other at every width, so the pane is no grid of its own that could grow.
	for (const at of ["", PHONE]) {
		for (const pane of ['.settings[data-pane="phone"]:not(.onboarding) .settings-body', ".settings.onboarding .settings-body:has(> #enroll.setup-current)"]) {
			expect([cssDeclared(css, pane, "display", at), cssDeclared(css, pane, "grid-template-columns", at)], `${pane} ${at}`).toEqual(["", ""]);
		}
	}
	for (const box of [".page", ".settings-section", ".device-row", ".device-main"]) expect(cssDeclared(css, box, "min-width"), box).toBe("0");
	for (const answer of ["#enroll .btn", ".device-request .btn"]) expect(cssDeclared(css, answer, "min-height", PHONE), answer).toBe("44px");
});

test("app.js binds the method field to the line under it", () => {
	expect(app).toContain("accessEls.choice.onchange = renderAccessChoice;");
});
