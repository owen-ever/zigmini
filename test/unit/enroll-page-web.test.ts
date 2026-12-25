import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS } from "./enroll-page-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
const html = readFileSync(join(ROOT, "web/index.html"), "utf8");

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

test("app.js binds the method field to the line under it, and the setup page moves the whole External access block", () => {
	expect(app).toContain("accessEls.choice.onchange = renderAccessChoice;");
	expect(app).toContain("access: [$(\"access-title\").parentElement, accessEls.current, accessEls.problem, accessEls.form, accessEls.note, accessEls.message]");
});
