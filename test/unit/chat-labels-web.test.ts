import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { GUARDS } from "./chat-labels-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

const app = readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8");

for (const guard of GUARDS) test(`chat labels guard: ${guard.name}`, () => guard.run({ app, i18n, strings: mainStrings }));

test("bug 260: every caller hands messageRow a tag key that exists in both languages, never translated text", () => {
	expect(app).not.toMatch(/\btag: t\(/);
	expect(app).not.toMatch(/\? t\("chat\.tag\./);
	const keys = [...app.matchAll(/\btag(?: =|:) [^;\n]*?"((?:chat\.tag|approval)\.[\w.]+)"(?: : "([\w.]+)")?/g)].flatMap((match) => match.slice(1).filter(Boolean));
	expect(keys.sort()).toEqual(["approval.permissionRequest", "approval.question", "chat.tag.notice", "chat.tag.voice"]);
	for (const lang of ["en", "ko"] as const) for (const key of keys) expect(mainStrings[lang][key], `${lang}:${key}`).toBeTruthy();
	expect(mainStrings.en["chat.read"]).toBe("Read");
	expect(appFunction(app, "messageRow")).toContain("tagEl.textContent = t(tag);");
});
