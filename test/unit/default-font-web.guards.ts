import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as ServerModule from "../../src/cli/onboarding-server.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { openPage } from "./onboarding-server.guards.ts";

// Mutation guard tests for the default font of the web and setup pages (web/font.css, the two style sheets and pages, and the
// font files src/cli/onboarding-server.ts serves). They read the pages under `root`, so a mutated copy can be checked.

export interface Modules {
	readonly server: typeof ServerModule;
	readonly root: string;
}

export const load = async (src: string, root: string): Promise<Modules> => ({ server: await import(join(src, "cli/onboarding-server.ts")), root });

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/font.css", anchor: "--font-default:", lines: 2 },
	{ file: "web/style.css", anchor: "body { font-family: var(--font-ui);", lines: 1 },
	{ file: "web/style.css", anchor: "input, select, textarea {", lines: 1 },
	{ file: "web/style.css", anchor: ".ev-text {", lines: 1 },
	{ file: "web/style.css", anchor: ".ws-pub-name { font-family", lines: 1 },
	{ file: "web/onboarding-bootstrap/style.css", anchor: "body { display: flex; font-family", lines: 1 },
	{ file: "web/index.html", anchor: "/vendor/pretendard-", lines: 3 },
	{ file: "web/onboarding-bootstrap/index.html", anchor: "/vendor/pretendard-", lines: 3 },
	{ file: "src/cli/onboarding-server.ts", anchor: "const ASSETS" },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "font-variable-bypass", pattern: /var\(--font-(?:ui|default)\)/g, replace: () => "system-ui" },
	{ name: "family-drop", pattern: /"Pretendard Variable", |Pretendard, |"Noto Sans KR", |system-ui, /g, replace: () => "" },
	{ name: "inherit-drop", pattern: /font(?:-family)?: inherit;/g, replace: () => "font: initial;" },
	{ name: "selector-drop", pattern: /input, |select, |, textarea/g, replace: () => "" },
	{ name: "link-change", pattern: /href="\/[^"]+\.css"/g, replace: () => 'href="/missing.css"' },
	{ name: "content-type-change", pattern: /"(?:font\/woff2|text\/css; charset=utf-8)"/g, replace: () => '"text/plain"' },
	{ name: "asset-drop", pattern: /^\t(?:"\/font\.css"|\[FONT_(?:CSS|FILE)\]): .*,$/g, replace: () => "" },
];

const VENDOR = "web/vendor/pretendard-1.3.9";
const CSS = `${VENDOR}/pretendardvariable.css`;
const PAGES = ["web/index.html", "web/onboarding-bootstrap/index.html"];
const DEFAULT = '"Pretendard Variable", Pretendard, "Noto Sans KR", system-ui, sans-serif';

const read = (m: Modules, file: string) => readFileSync(join(m.root, file), "utf8");

/** Every rule of a style sheet as [selector, declarations], comments removed. */
function rules(css: string): [string, string][] {
	return [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => [rule[1]!.trim(), rule[2]!]);
}

/** The values a property gets in the rules of one selector, in order. */
function values(css: string, selector: string, property: string): string[] {
	return rules(css).filter(([name]) => name === selector)
		.flatMap(([, body]) => [...body.matchAll(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, "g"))].map((match) => match[1]!.trim()));
}

/** A setup page server over an empty temporary home; nothing in it is installed. */
async function withSetupPage(m: Modules, body: (page: ServerModule.Onboarding) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-font-"));
	const page = m.server.startOnboarding({
		home, lang: "en", consent: null, licenseNeeded: false, languageKnown: false, saveLanguage: () => {}, saveLicense: () => {}, licenseSummary: () => "", licenseText: () => "",
		install: async () => "0.0.0", finish: async () => 0, webUrl: "http://127.0.0.1/setup",
		randomToken: () => "f".repeat(64), lock: { dir: home, pid: process.pid, alive: () => false },
	});
	try {
		if ("busy" in page) throw new Error("unexpected_busy");
		await body(page);
	} finally {
		if (!("busy" in page)) await page.close();
		rmSync(home, { recursive: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "font.css names the default font and --font-ui starts as it", run: (m) => {
		const css = read(m, "web/font.css");
		deepStrictEqual(values(css, ":root", "--font-default"), [DEFAULT]);
		deepStrictEqual(values(css, ":root", "--font-ui"), ["var(--font-default)"]);
	} },
	{ name: "normal text of both pages uses --font-ui and only monospace names another font", run: (m) => {
		const web = read(m, "web/style.css");
		for (const selector of ["body", ".ev-text"]) deepStrictEqual(values(web, selector, "font-family"), ["var(--font-ui)"], selector);
		ok(values(web, ".ws-pub-name", "font-family").includes("inherit"), ".ws-pub-name");
		const setup = read(m, "web/onboarding-bootstrap/style.css");
		deepStrictEqual(values(setup, "body", "font-family"), ["var(--font-ui)"]);
		for (const [selector, body] of [...rules(web), ...rules(setup)]) {
			for (const [, value] of body.matchAll(/(?:^|;)\s*font(?:-family)?\s*:\s*([^;]+)/g)) {
				ok(/^(?:inherit|var\(--font-ui\))$|(?:monospace|var\(--mono\))$/.test(value!.trim()), `${selector}: ${value}`);
			}
		}
	} },
	{ name: "form controls show the page font", run: (m) => {
		deepStrictEqual(values(read(m, "web/style.css"), "button, input, select, textarea", "font"), ["inherit"]);
	} },
	{ name: "both pages load the font files and font.css before their own style sheet", run: (m) => {
		for (const page of PAGES) {
			const links = [...read(m, page).matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((match) => match[1]);
			// Work 47ca2c5d: the app also loads the sheet of the windows a phone shows during the installation of the app. Both pages load
			// the sheet of the guide of the first setup after style.css.
			const app = page === "web/index.html";
			deepStrictEqual(links, ["/vendor/pretendard-1.3.9/pretendardvariable.css", "/font.css", "/theme.css", "/icons.css", "/logo.css", "/setup-steps.css",
				...(app ? ["/install-steps.css"] : []), "/style.css", "/setup-guide.css", ...(app ? ["/insight.css", "/workchat.css", "/worktodo.css"] : [])], page);
		}
	} },
	{ name: "every face of the vendor sheet points at a file on disk and shows text while it loads", run: (m) => {
		const faces = rules(read(m, CSS)).filter(([selector]) => selector === "@font-face");
		ok(faces.length > 0);
		for (const [, body] of faces) {
			ok(/font-display:\s*swap;/.test(body), body);
			const urls = [...body.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((match) => match[1]!);
			strictEqual(urls.length, 1, body);
			ok(existsSync(join(m.root, dirname(CSS), urls[0]!)), urls[0]!);
		}
	} },
	{ name: "the setup server answers font.css, the vendor sheet and the font file it names", run: (m) => withSetupPage(m, async (page) => {
		const client = await openPage(page.url);
		const expectFile = async (path: string, type: string) => {
			const res = await client.get(path);
			strictEqual(res.status, 200, path);
			strictEqual(res.headers.get("content-type"), type, path);
			ok(Buffer.from(await res.arrayBuffer()).equals(readFileSync(join(m.root, "web", path))), path);
		};
		// The page's own sheet and the ones it shares with the web app sit beside font.css in the same list, so they are watched here too.
		for (const sheet of ["/theme.css", "/icons.css", "/logo.css", "/setup-steps.css", "/setup-guide.css"]) await expectFile(sheet, "text/css; charset=utf-8");
		strictEqual((await client.get("/style.css")).headers.get("content-type"), "text/css; charset=utf-8");
		await expectFile("/font.css", "text/css; charset=utf-8");
		await expectFile("/vendor/pretendard-1.3.9/pretendardvariable.css", "text/css; charset=utf-8");
		await expectFile("/vendor/pretendard-1.3.9/woff2/PretendardVariable.woff2", "font/woff2");
	}) },
	{ name: "the setup server refuses a font path outside its list", run: (m) => withSetupPage(m, async (page) => {
		const client = await openPage(page.url);
		const folder = "/vendor/pretendard-1.3.9/woff2/";
		for (const path of ["/vendor/pretendard-1.3.9/LICENSE.txt", "/vendor/marked.umd.js", folder, `${folder}missing.woff2`,
			`${folder}..%2F..%2FLICENSE.txt`, `${folder}..%2F..%2F..%2Findex.html`, "/fonts.js", "/index.html"]) {
			strictEqual((await client.get(path)).status, 404, path);
		}
		strictEqual((await client.post("/font.css", {})).status, 404);
	}) },
];
