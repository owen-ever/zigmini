import { strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ManualModule from "../../src/manual.ts";
import type * as WebI18n from "../../web/i18n.js";
import type * as ManualWeb from "../../web/manual.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for the user manual (web 설정 "매뉴얼" button, app work status screen): the gateway route and the web
// view rules. They take the modules as a parameter so the mutation run can execute them against mutated copies.

export interface Modules {
	readonly manual: typeof ManualModule;
	readonly web: typeof ManualWeb;
	/** The i18n module the web manual view reads its texts from (the same instance, so the language set here is its language). */
	readonly i18n: typeof WebI18n;
}

async function withDocs(files: Record<string, string>, body: (dir: string) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-manual-guard-"));
	try {
		for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
		await body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const get = (query: string) => ({ req: new Request(`http://gw/api/manual${query}`), url: new URL(`http://gw/api/manual${query}`) });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "lang-query-picks-korean-by-default", run: ({ manual }) => {
		strictEqual(manual.manualLang(null), "ko");
		strictEqual(manual.manualLang(""), "ko");
		strictEqual(manual.manualLang("ko"), "ko");
		strictEqual(manual.manualLang("en"), "en");
		strictEqual(manual.manualLang("EN"), null);
		strictEqual(manual.manualLang("fr"), null);
		strictEqual(manual.manualFile("en"), "manual.md");
		strictEqual(manual.manualFile("ko"), "manual.ko.md");
	} },
	{ name: "route-serves-the-chosen-file", run: async ({ manual }) => {
		await withDocs({ "manual.md": "# EN", "manual.ko.md": "# KO" }, async (dir) => {
			for (const [query, text, lang] of [["", "# KO", "ko"], ["?lang=ko", "# KO", "ko"], ["?lang=en", "# EN", "en"]] as const) {
				const { req, url } = get(query);
				const res = await manual.serveManual(req, url, dir);
				strictEqual(res.status, 200, query);
				strictEqual(await res.text(), text, query);
				strictEqual(res.headers.get("content-type"), "text/markdown; charset=utf-8");
				strictEqual(res.headers.get("content-language"), lang);
			}
		});
	} },
	{ name: "route-refuses-other-methods-and-languages", run: async ({ manual }) => {
		await withDocs({ "manual.md": "# EN", "manual.ko.md": "# KO" }, async (dir) => {
			const url = new URL("http://gw/api/manual");
			strictEqual((await manual.serveManual(new Request(url, { method: "POST" }), url, dir)).status, 405);
			const bad = get("?lang=fr");
			const res = await manual.serveManual(bad.req, bad.url, dir);
			strictEqual(res.status, 400);
			strictEqual(((await res.json()) as { error: string }).error, "unknown_lang");
		});
	} },
	{ name: "route-missing-file-is-404-with-a-hint", run: async ({ manual }) => {
		await withDocs({ "manual.md": "# EN" }, async (dir) => {
			const ko = get("?lang=ko");
			const missing = await manual.serveManual(ko.req, ko.url, dir);
			strictEqual(missing.status, 404);
			const body = (await missing.json()) as { error: string; message: string };
			strictEqual(body.error, "manual_missing");
			strictEqual(typeof body.message, "string");
			const en = get("?lang=en");
			strictEqual((await manual.serveManual(en.req, en.url, dir)).status, 200);
		});
	} },
	{ name: "web-url-and-language-switch", run: ({ web }) => {
		strictEqual(web.manualUrl("ko"), "/api/manual?lang=ko");
		strictEqual(web.manualUrl("en"), "/api/manual?lang=en");
		strictEqual(web.manualUrl("x"), "/api/manual?lang=ko");
		strictEqual(web.otherLang("ko"), "en");
		strictEqual(web.otherLang("en"), "ko");
	} },
	{ name: "web-language-links-are-recognized", run: ({ web }) => {
		strictEqual(web.manualLinkLang("manual.md"), "en");
		strictEqual(web.manualLinkLang("manual.ko.md"), "ko");
		strictEqual(web.manualLinkLang("./manual.ko.md#top"), "ko");
		strictEqual(web.manualLinkLang("docs/manual.md?x=1"), "en");
		strictEqual(web.manualLinkLang("https://example.com/other.md"), null);
		strictEqual(web.manualLinkLang("manual.md.bak"), null);
		strictEqual(web.manualLinkLang(null), null);
	} },
	{ name: "web-section-links-are-recognized", run: ({ web }) => {
		strictEqual(web.manualLinkAnchor("#heavy-slots"), "heavy-slots");
		strictEqual(web.manualLinkAnchor(encodeURI("#42-기기-등록")), "42-기기-등록");
		strictEqual(web.manualLinkAnchor("manual.md"), null);
		strictEqual(web.manualLinkAnchor("manual.ko.md#top"), null);
		strictEqual(web.manualLinkAnchor("https://example.com/#top"), null);
		strictEqual(web.manualLinkAnchor(null), null);
		strictEqual(web.manualLinkAnchor(undefined), null);
	} },
	{ name: "web-failure-lines-in-both-languages", run: ({ web, i18n }) => {
		i18n.setLanguage("en", null);
		strictEqual(web.manualFailureText(404), i18n.t(web.MANUAL_MISSING_KEY));
		strictEqual(web.manualFailureText(404), "This gateway version has no manual. Update the gateway to see it.");
		strictEqual(web.manualFailureText(500), "Could not load the manual (HTTP 500).");
		strictEqual(web.manualFailureText(0), "Could not load the manual. Check the gateway connection.");
		i18n.setLanguage("ko", null);
		strictEqual(web.manualFailureText(404), "이 게이트웨이 버전에는 매뉴얼이 없습니다. 게이트웨이를 업데이트하면 볼 수 있습니다.");
		strictEqual(web.manualFailureText(500), "매뉴얼을 불러오지 못했습니다 (HTTP 500).");
		strictEqual(web.manualFailureText(0), "매뉴얼을 불러오지 못했습니다. 게이트웨이 연결을 확인하세요.");
		i18n.setLanguage("en", null);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/manual.ts", anchor: "export function manualLang" },
	{ file: "src/manual.ts", anchor: "export function manualFile" },
	{ file: "src/manual.ts", anchor: "export async function serveManual" },
	{ file: "web/manual.js", anchor: "export function manualUrl" },
	{ file: "web/manual.js", anchor: "export function otherLang" },
	{ file: "web/manual.js", anchor: "export function manualLinkLang" },
	{ file: "web/manual.js", anchor: "export function manualLinkAnchor" },
	{ file: "web/manual.js", anchor: "export function manualFailureText" },
];

/** Imports the modules the guards test from a mutant tree (runMutant copies src/ and the web files for this spec). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	manual: await import(join(src, "manual.ts")),
	web: await import(join(root, "web", "manual.js")),
	i18n: await import(join(root, "web", "i18n.js")),
}) as Modules;
