import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import * as update from "../../web/update.js";
import { settingsSection } from "../fixtures/web-page.ts";
import { GUARDS } from "./update-web.guards.ts";

setLanguage("ko");

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

for (const guard of GUARDS) test(`update-web guard: ${guard.name}`, () => guard.run(update));

test("the page has the notice above the chat and the 설정 업데이트 area at the top of the pane the notice opens, and app.js paints them from the status and the event", () => {
	const html = read("web/index.html");
	for (const id of ["update-notice", "update-current", "update-latest", "update-note", "update-changelog"]) expect(html).toContain(`id="${id}"`);
	const { pane } = settingsSection(html, "update");
	expect(new RegExp(`<section [^>]*id="([^"]+)" data-pane="${pane}"`).exec(html)?.[1]).toBe("update");
	const app = read("web/app.js");
	expect(app).toContain(`$("update-notice-open").onclick = () => openSettings("${pane}");`);
	expect(app).toContain('from "./update.js"');
	expect(app).toContain('case "version.available":');
	expect(app).toContain("fetch(UPDATE_STATUS_PATH)");
	expect(read("web/devlog.js")).toContain('"version.available": "system"');
});

test("app.js hides the stored result only against the version the page first loaded on, and live update.result stays unfiltered", () => {
	const app = read("web/app.js");
	expect(app).toContain("showUpdateProgress(progressLine(state, pageVersion))");
	expect(app).toContain("showUpdateProgress(resultLine(e.data))");
});

test("the 설정 업데이트 area has the check button, the failure and restart lines, and reloads the status on every connect", () => {
	const html = read("web/index.html");
	for (const id of ["update-check", "update-error", "update-warning"]) expect(html).toContain(`id="${id}"`);
	expect(html.indexOf('id="update-warning"')).toBeLessThan(html.indexOf('id="update-run"'));
	const app = read("web/app.js");
	expect(app).toContain("fetch(UPDATE_CHECK_PATH, { method: \"POST\" })");
	const onopen = app.slice(app.indexOf("ws.onopen = () => {"), app.indexOf("ws.onmessage ="));
	expect(onopen).toContain("loadUpdateStatus();");
});
