import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as manual from "../../src/manual.ts";
import * as i18n from "../../web/i18n.js";
import * as web from "../../web/manual.js";
import { GUARDS } from "./manual.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

for (const guard of GUARDS) test(`manual guard: ${guard.name}`, () => guard.run({ manual, web, i18n }));

test("both manuals exist where the route reads them and link each other on the first line", () => {
	expect(manual.MANUAL_DIR).toBe(join(ROOT, "docs"));
	for (const file of ["manual.md", "manual.ko.md"]) expect(existsSync(join(manual.MANUAL_DIR, file))).toBe(true);
	expect(web.manualLinkLang(/\]\(([^)]+)\)/.exec(read("docs/manual.md").split("\n")[0]!)?.[1])).toBe("ko");
	expect(web.manualLinkLang(/\]\(([^)]+)\)/.exec(read("docs/manual.ko.md").split("\n")[0]!)?.[1])).toBe("en");
});

test("the npm package ships both manuals", () => {
	const files = (JSON.parse(read("package.json")) as { files: string[] }).files;
	expect(files).toContain("docs/manual.md");
	expect(files).toContain("docs/manual.ko.md");
});

test("the gateway routes /api/manual before the app-port-only and native paths, for both ports", () => {
	const main = read("src/main.ts");
	const route = main.indexOf("if (url.pathname === MANUAL_PATH) return serveManual(req, url);");
	expect(route).toBeGreaterThan(main.indexOf("const gate = appPortGate(store, req.headers);"));
	expect(route).toBeLessThan(main.indexOf("const nativeRoute ="));
});

test("설정 has the 매뉴얼 button and app.js renders the fetched Markdown with the chat renderer", () => {
	const html = read("web/index.html");
	for (const id of ["manual-open", "manual", "manual-title", "manual-close", "manual-lang", "manual-body"]) expect(html).toContain(`id="${id}"`);
	expect(html.indexOf('id="manual-open"')).toBeGreaterThan(html.indexOf('id="settings"'));
	const app = read("web/app.js");
	expect(app).toContain('from "./manual.js"');
	expect(app).toContain("fetch(manualUrl(lang))");
	expect(app).toContain("renderMarkdown(manualEls.body, text)");
	expect(app).toContain("manualLinkLang(");
});

test("the manual opens in the UI language, its texts come from web/i18n/manual.js, and a language change reloads an open manual", () => {
	const app = read("web/app.js");
	const open = app.slice(app.indexOf("function openManual()"), app.indexOf("function closeManual()"));
	expect(open).toContain("void loadManual(getLanguage());");
	expect(app).toContain("if (manualView.open) void loadManual(getLanguage());");
	expect(app).toContain("manualEls.lang.textContent = t(`language.name.${otherLang(lang)}`);");
	const source = read("web/manual.js");
	expect(source).toContain('import manualStrings from "./i18n/manual.js";');
	expect(source).toContain("registerStrings(manualStrings);");
	for (const line of source.split("\n")) if (!line.trimStart().startsWith("//")) expect(line).not.toMatch(/[\uAC00-\uD7A3]/);
	expect(read("web/manual.d.ts")).toContain("MANUAL_MISSING_KEY");
});
