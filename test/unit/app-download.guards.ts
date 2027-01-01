import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as DownloadModule from "../../src/app-download.ts";
import type * as PairModule from "../../src/cli/pair.ts";
import qrcode from "../../web/vendor/qrcode.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsPhone from "./windows-phone.guards.ts";

// Mutation guard tests for plan Todo 20 (src/app-download.ts and the APK parts of src/cli/pair.ts). They take the modules
// as a parameter so the mutation run can execute them against a mutated copy of src/. node:assert keeps a killed mutant
// from failing the test. Times, sizes and limits are literals on purpose.

export interface Modules {
	readonly dl: typeof DownloadModule;
	readonly pair: typeof PairModule;
}

const T0 = Date.parse("2026-10-15T12:00:00.000Z");
const TTL = 600_000;
const KEEP = 86_400_000;
export const APK_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 250, 255]);
export const APK_SHA = createHash("sha256").update(APK_BYTES).digest("hex");
const ALL_DIGITS_SHA = "0123456789abcdef".repeat(4);
const NAME_64 = `9${"a".repeat(63)}`;

/** A temp folder holding the APK and its manifest as the package ships them; `manifest: null` leaves the manifest out. */
export function apkDir(manifest: unknown = { versionCode: 7, versionName: "0.7.0-beta.15", sha256: APK_SHA }, bytes: Uint8Array | null = APK_BYTES): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-apk-"));
	if (bytes !== null) writeFileSync(join(dir, "zigmini.apk"), bytes);
	if (manifest !== null) writeFileSync(join(dir, "zigmini.apk.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
	return dir;
}

async function withDir(dir: string, run: (dir: string) => Promise<void> | void): Promise<void> {
	try {
		await run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

class Clock {
	constructor(public at = T0) {}
	readonly now = (): number => this.at;
}

const sha = async (res: Response): Promise<string> => createHash("sha256").update(new Uint8Array(await res.arrayBuffer())).digest("hex");
const get = (path: string, method = "GET"): [Request, URL] => {
	const url = new URL(`http://192.0.2.10:18401${path}`);
	return [new Request(url, { method }), url];
};

/** Work 47ca2c5d: what the page of the download QR code answers with, whatever it says. */
const PAGE_HEADERS = {
	"content-type": "text/html; charset=utf-8",
	"cache-control": "no-store",
	"referrer-policy": "no-referrer",
	"content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
	"x-content-type-options": "nosniff",
};
const PAGE_START = (lang: string) => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>`;
const pageOf = async (res: Response) => ({ status: res.status, headers: Object.fromEntries(res.headers), html: await res.text() });
/** What a page's links (`href`) or its images (`src`) point at. */
const targets = (html: string, attr: "href" | "src"): string[] => [...html.matchAll(new RegExp(` ${attr}="([^"]*)"`, "g"))].map((match) => match[1]!);

type Res = { status: number; json(): Promise<unknown> };
const json = (status: number, body: unknown): Res => ({ status, json: async () => body });
const LINK = "http://192.0.2.10:18401/app/zigmini.apk?t=Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig";

async function apkReason(m: Modules, answer: () => Res | Promise<Res>): Promise<string> {
	try {
		await m.pair.mintApkLink(async () => await answer(), 18400);
		return "ok";
	} catch (error) {
		return error instanceof m.pair.PairError ? error.reason : `other:${String(error)}`;
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the manifest needs a positive integer code, a file-name-safe name of 1 to 64 characters and a 64-digit lowercase sha256", run: ({ dl }) => {
		deepStrictEqual(dl.parseApkManifest({ versionCode: 1, versionName: "0", sha256: ALL_DIGITS_SHA, extra: 1 }), { versionCode: 1, versionName: "0", sha256: ALL_DIGITS_SHA });
		deepStrictEqual(dl.parseApkManifest({ versionCode: 9_007_199_254_740_991, versionName: NAME_64, sha256: APK_SHA })?.versionName, NAME_64);
		deepStrictEqual(dl.parseApkManifest({ versionCode: 2, versionName: "Z+b.1-x", sha256: APK_SHA })?.versionCode, 2);
		const bad: unknown[] = [
			null, "x", [], { versionCode: 0, versionName: "1", sha256: APK_SHA }, { versionCode: -1, versionName: "1", sha256: APK_SHA },
			{ versionCode: 1.5, versionName: "1", sha256: APK_SHA }, { versionCode: "7", versionName: "1", sha256: APK_SHA },
			{ versionCode: 9_007_199_254_740_992, versionName: "1", sha256: APK_SHA }, { versionCode: 1, versionName: "", sha256: APK_SHA },
			{ versionCode: 1, versionName: `${NAME_64}a`, sha256: APK_SHA }, { versionCode: 1, versionName: ".1", sha256: APK_SHA },
			{ versionCode: 1, versionName: "1/2", sha256: APK_SHA }, { versionCode: 1, versionName: "1\"", sha256: APK_SHA }, { versionCode: 1, versionName: 1, sha256: APK_SHA },
			{ versionCode: 1, versionName: "1", sha256: APK_SHA.toUpperCase() }, { versionCode: 1, versionName: "1", sha256: APK_SHA.slice(1) },
			{ versionCode: 1, versionName: "1", sha256: `${APK_SHA}0` }, { versionCode: 1, versionName: "1", sha256: `g${APK_SHA.slice(1)}` },
			{ versionCode: 1, versionName: "1" },
		];
		for (const body of bad) strictEqual(dl.parseApkManifest(body), null, JSON.stringify(body));
	} },
	{ name: "the source is on only with both files and a matching sha256, and hashes a file once per size and modification time", run: async ({ dl }) => {
		await withDir(apkDir(), (dir) => {
			let hashed = 0;
			const source = new dl.ApkSource(dir, (file) => {
				hashed++;
				return dl.sha256File(file);
			});
			deepStrictEqual(source.info(), { versionCode: 7, versionName: "0.7.0-beta.15", sha256: APK_SHA, file: join(dir, "zigmini.apk"), size: 16 });
			source.info();
			strictEqual(hashed, 1);
			writeFileSync(join(dir, "zigmini.apk"), APK_BYTES.slice(1));
			utimesSync(join(dir, "zigmini.apk"), new Date(T0), new Date(T0));
			deepStrictEqual(source.info(), { off: "sha256_mismatch" });
			strictEqual(hashed, 2);
		});
		await withDir(apkDir(null), (dir) => deepStrictEqual(new dl.ApkSource(dir).info(), { off: "missing" }));
		await withDir(apkDir(undefined, null), (dir) => deepStrictEqual(new dl.ApkSource(dir).info(), { off: "missing" }));
		await withDir(apkDir("{not json"), (dir) => deepStrictEqual(new dl.ApkSource(dir).info(), { off: "manifest_invalid" }));
		await withDir(apkDir({ versionCode: 0, versionName: "1", sha256: APK_SHA }), (dir) => deepStrictEqual(new dl.ApkSource(dir).info(), { off: "manifest_invalid" }));
		strictEqual(dl.sha256File(join(import.meta.dir, "../../web/vendor/qrcode.js")).length, 64);
	} },
	{ name: "a link token is valid for exactly 10 minutes, many times, and an expired one is remembered for exactly 24 hours", run: ({ dl }) => {
		strictEqual(dl.APK_LINK_TTL_MS, TTL);
		strictEqual(dl.EXPIRED_KEEP_MS, KEEP);
		const clock = new Clock();
		const links = new dl.DownloadLinks(clock.now);
		const first = links.mint();
		strictEqual(first.expiresAt, T0 + TTL);
		ok(/^[A-Za-z0-9_-]{43}$/.test(first.token), first.token);
		strictEqual(links.check(first.token), "ok");
		strictEqual(links.check(first.token), "ok");
		strictEqual(links.check(`${first.token}x`), "unknown");
		strictEqual(links.check(null), "missing");
		strictEqual(links.check(""), "missing");
		clock.at = T0 + TTL - 1;
		strictEqual(links.check(first.token), "ok");
		clock.at = T0 + TTL;
		strictEqual(links.check(first.token), "expired");
		clock.at = T0 + TTL + KEEP;
		const second = links.mint();
		ok(second.token !== first.token);
		strictEqual(links.check(first.token), "expired");
		clock.at = T0 + TTL + KEEP + 1;
		links.mint();
		strictEqual(links.check(first.token), "unknown");
		strictEqual(links.check(second.token), "ok");
		strictEqual(new dl.DownloadLinks(clock.now, 5).mint().expiresAt, clock.at + 5);
	} },
	{ name: "the APK path needs a known, unexpired token (403 without one or with an unknown one, 410 expired) and answers GET and HEAD only", run: async ({ dl }) => {
		await withDir(apkDir(), async (dir) => {
			const clock = new Clock();
			const links = new dl.DownloadLinks(clock.now);
			const deps = { source: new dl.ApkSource(dir), links };
			const { token } = links.mint();
			const call = async (path: string, method = "GET") => {
				const [req, url] = get(path, method);
				const res = dl.serveApk(req, url, deps);
				return { status: res.status, body: res.headers.get("content-type") === "application/json;charset=utf-8" ? await res.json() : null };
			};
			deepStrictEqual(await call("/app/zigmini.apk"), { status: 403, body: { error: "token_required" } });
			deepStrictEqual(await call("/app/zigmini.apk?t="), { status: 403, body: { error: "token_required" } });
			deepStrictEqual(await call("/app/zigmini.apk?t=nope"), { status: 403, body: { error: "invalid_token" } });
			deepStrictEqual(await call(`/app/zigmini.apk?t=${token}`, "POST"), { status: 405, body: { error: "method_not_allowed" } });
			deepStrictEqual(await call(`/app/zigmini.apk?t=${token}`, "DELETE"), { status: 405, body: { error: "method_not_allowed" } });
			clock.at = T0 + TTL;
			deepStrictEqual(await call(`/app/zigmini.apk?t=${token}`), { status: 410, body: { error: "token_expired" } });
		});
	} },
	{ name: "a valid download is the shipped file with the APK type, the versioned file name, its length and no caching; HEAD has headers only", run: async ({ dl }) => {
		await withDir(apkDir(), async (dir) => {
			const links = new dl.DownloadLinks(() => T0);
			const deps = { source: new dl.ApkSource(dir), links };
			const { token } = links.mint();
			for (let i = 0; i < 2; i++) {
				const [req, url] = get(`/app/zigmini.apk?t=${token}`);
				const res = dl.serveApk(req, url, deps);
				strictEqual(res.status, 200);
				deepStrictEqual(Object.fromEntries(res.headers), {
					"content-type": "application/vnd.android.package-archive",
					"content-disposition": "attachment; filename=\"zigmini-0.7.0-beta.15.apk\"",
					"content-length": "16",
					"cache-control": "no-store",
				});
				strictEqual(await sha(res), APK_SHA);
			}
			const [req, url] = get(`/app/zigmini.apk?t=${token}`, "HEAD");
			const head = dl.serveApk(req, url, deps);
			strictEqual(head.status, 200);
			strictEqual(head.headers.get("content-length"), "16");
			strictEqual(head.body, null);
		});
		await withDir(apkDir(null), async (dir) => {
			const links = new dl.DownloadLinks(() => T0);
			const [req, url] = get(`/app/zigmini.apk?t=${links.mint().token}`);
			const res = dl.serveApk(req, url, { source: new dl.ApkSource(dir), links });
			deepStrictEqual([res.status, await res.json()], [404, { error: "apk_unavailable", reason: "missing" }]);
		});
		strictEqual(dl.APK_MIME, "application/vnd.android.package-archive");
	} },
	{ name: "a download link needs POST and a served APK; the web port needs the address, the app port gets the path alone", run: async ({ dl }) => {
		await withDir(apkDir(), async (dir) => {
			const links = new dl.DownloadLinks(() => T0);
			const source = new dl.ApkSource(dir);
			const post = (init?: RequestInit) => new Request("http://127.0.0.1:18400/api/app/download-link", { method: "POST", ...init });
			const web = await (await dl.createDownloadLink(post(), { source, links, baseUrl: () => "http://192.0.2.10:18401", requireUrl: true, release: null })).json() as Record<string, string>;
			const token = /^\/app\/zigmini\.apk\?t=([A-Za-z0-9_-]{43})$/.exec(web.path ?? "")?.[1];
			ok(token !== undefined, String(web.path));
			// Work 47ca2c5d: `page` is what the QR code of the web shows a phone, under the same token; `url` stays the app itself.
			deepStrictEqual(web, {
				path: `/app/zigmini.apk?t=${token}`, url: `http://192.0.2.10:18401/app/zigmini.apk?t=${token}`, page: `http://192.0.2.10:18401/app/install?t=${token}`,
				expiresAt: "2026-10-15T12:10:00.000Z", versionCode: 7, versionName: "0.7.0-beta.15", sha256: APK_SHA,
			});
			strictEqual(links.check(token!), "ok");
			const app = await dl.createDownloadLink(post(), { source, links, baseUrl: () => null, requireUrl: false, release: null });
			strictEqual(app.status, 200);
			const alone = await app.json() as { url: unknown; page: unknown; path: string };
			deepStrictEqual([alone.url, alone.page, /^\/app\/zigmini\.apk\?t=[A-Za-z0-9_-]{43}$/.test(alone.path)], [null, null, true]);
			const noAddress = await dl.createDownloadLink(post(), { source, links, baseUrl: () => null, requireUrl: true, release: null });
			deepStrictEqual([noAddress.status, await noAddress.json()], [503, { error: "access_url_unknown" }]);
			const wrong = await dl.createDownloadLink(new Request("http://127.0.0.1:18400/api/app/download-link"), { source, links, baseUrl: () => "http://x", requireUrl: true, release: null });
			deepStrictEqual([wrong.status, await wrong.json()], [405, { error: "method_not_allowed" }]);
		});
		await withDir(apkDir(undefined, null), async (dir) => {
			const res = await dl.createDownloadLink(new Request("http://127.0.0.1:18400/x", { method: "POST" }), { source: new dl.ApkSource(dir), links: new dl.DownloadLinks(() => T0), baseUrl: () => "http://x", requireUrl: true, release: null });
			deepStrictEqual([res.status, await res.json()], [404, { error: "apk_unavailable", reason: "missing" }]);
		});
	} },
	{ name: "the page of the download QR code asks what the app asks: 403 without a token or with an unknown one, 410 for one that is over, 404 without an app, and GET and HEAD only", run: async ({ dl }) => {
		await withDir(apkDir(), async (dir) => {
			const clock = new Clock();
			const links = new dl.DownloadLinks(clock.now);
			const deps = { source: new dl.ApkSource(dir), links };
			const { token } = links.mint();
			const ask = async (path: string) => {
				const [req, url] = get(path);
				return pageOf(await dl.serveApkPage(req, url, deps));
			};
			for (const path of ["/app/install", "/app/install?t=", "/app/install?t=nope", `/app/install?t=${token}x`]) {
				const refused = await ask(path);
				deepStrictEqual([refused.status, refused.headers], [403, PAGE_HEADERS], path);
				// A refusal is a page for a person: nothing to press, and nothing about the app.
				deepStrictEqual([targets(refused.html, "href"), refused.html.includes("0.7.0-beta.15"), refused.html.includes("<ol")], [[], false, false], path);
			}
			for (const method of ["POST", "PUT", "DELETE"]) {
				const [req, url] = get(`/app/install?t=${token}`, method);
				const res = await dl.serveApkPage(req, url, deps);
				deepStrictEqual([res.status, await res.json()], [405, { error: "method_not_allowed" }], method);
			}
			clock.at = T0 + TTL - 1;
			strictEqual((await ask(`/app/install?t=${token}`)).status, 200);
			clock.at = T0 + TTL;
			const over = await ask(`/app/install?t=${token}`);
			deepStrictEqual([over.status, over.headers, targets(over.html, "href"), over.html.includes("<ol")], [410, PAGE_HEADERS, [], false]);
			// Only the link that is over says that its 10 minutes have passed.
			notStrictEqual(over.html, (await ask("/app/install?t=nope")).html);
		});
		await withDir(apkDir(null), async (dir) => {
			const links = new dl.DownloadLinks(() => T0);
			const [req, url] = get(`/app/install?t=${links.mint().token}`);
			const none = await pageOf(await dl.serveApkPage(req, url, { source: new dl.ApkSource(dir), links }));
			deepStrictEqual([none.status, none.headers, targets(none.html, "href")], [404, PAGE_HEADERS, []]);
		});
	} },
	{ name: "a valid page is one document with nothing from another address: no script, no cookie, never kept and no referrer; its one button is the app under the same token, and HEAD has the headers alone", run: async ({ dl }) => {
		await withDir(apkDir(), async (dir) => {
			const links = new dl.DownloadLinks(() => T0);
			const deps = { source: new dl.ApkSource(dir), links };
			const { token } = links.mint();
			const [req, url] = get(`/app/install?t=${token}`);
			const page = await pageOf(await dl.serveApkPage(req, url, deps));
			deepStrictEqual([page.status, page.headers], [200, PAGE_HEADERS]);
			ok(/^<!doctype html><html lang="(en|ko)"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>/.test(page.html), page.html.slice(0, 160));
			ok(!/<script|<link|<iframe|<form|@import|url\((?!"data:)/i.test(page.html), "a script, a sheet, a frame, a form or an outside address");
			const images = targets(page.html, "src");
			ok(images.length > 1 && images.every((src) => src.startsWith("data:image/svg+xml;base64,")), images.join(" ").slice(0, 200));
			const [app, help, ...more] = targets(page.html, "href");
			deepStrictEqual([more, new URL(help!).protocol], [[], "https:"]);
			// The button is relative, so it leads to the app behind any address that leads here, and it carries the page's own token.
			ok(!app!.includes("/") && !app!.includes(":"), String(app));
			const file = new URL(app!.replaceAll("&amp;", "&"), url);
			deepStrictEqual([file.origin, file.pathname, file.searchParams.get("t")], [url.origin, "/app/zigmini.apk", token]);
			const apk = dl.serveApk(new Request(file), file, deps);
			deepStrictEqual([apk.status, await sha(apk)], [200, APK_SHA]);
			deepStrictEqual([page.html.includes("0.7.0-beta.15"), (page.html.match(/<li class="install-step /g) ?? []).length], [true, 9]);
			// Every name of the theme that the page's sheet asks for has its value inside the page.
			const sheet = /<style>(.*)<\/style>/s.exec(page.html)![1]!;
			const asked = [...new Set([...sheet.matchAll(/var\((--[\w-]+)\)/g)].map((match) => match[1]!))];
			deepStrictEqual([asked.includes("--accent"), asked.filter((name) => !sheet.includes(`${name}:`))], [true, []]);
			const [headReq, headUrl] = get(`/app/install?t=${token}`, "HEAD");
			const head = await dl.serveApkPage(headReq, headUrl, deps);
			deepStrictEqual([head.status, Object.fromEntries(head.headers), head.body], [200, PAGE_HEADERS, null]);
		});
	} },
	{ name: "the page is written in the phone's language: the first of its languages that is Korean or English, else the gateway's", run: async ({ dl }) => {
		const cases: [string | null, "en" | "ko", "en" | "ko"][] = [
			["ko-KR,ko;q=0.9,en-US;q=0.8", "en", "ko"], ["en-US,en;q=0.9,ko;q=0.8", "ko", "en"], ["KO", "en", "ko"], ["en", "ko", "en"], ["ja,en;q=0.8", "ko", "en"],
			["fr-FR, ko ;q=0.5", "en", "ko"], ["kok-IN,ja", "en", "en"], ["ja,de", "ko", "ko"], ["ja,de", "en", "en"], ["", "ko", "ko"], [null, "en", "en"], ["*", "ko", "ko"],
			["english", "ko", "ko"],
		];
		for (const [accept, fallback, want] of cases) strictEqual(dl.pageLanguage(accept, fallback), want, `${accept} with ${fallback}`);
		await withDir(apkDir(), async (dir) => {
			const links = new dl.DownloadLinks(() => T0);
			const url = new URL(`http://192.0.2.10:18401/app/install?t=${links.mint().token}`);
			const made = async (accept: string) => pageOf(await dl.serveApkPage(new Request(url, { headers: { "accept-language": accept } }), url, { source: new dl.ApkSource(dir), links }));
			const [korean, english] = [await made("ko-KR,ko;q=0.9"), await made("en-GB")];
			deepStrictEqual([korean.html.startsWith(PAGE_START("ko")), english.html.startsWith(PAGE_START("en"))], [true, true]);
			notStrictEqual(korean.html, english.html);
		});
	} },
	{ name: "the page's sheet gets the values of the names it uses and of the names those use: the light one, the dark one under the dark scheme, each name once with its first value, and no name it does not use", run: ({ dl }) => {
		const sheets = [
			"\t--page: light-dark(#fcfcfd, #313338);", "\t--card: light-dark(rgb(42 44 53 / 0.031), rgb(0 0 0 / 0.102));", "\t--shadow: 0 1px 4px light-dark(rgb(31 33 40 / 0.059), rgb(0 0 0 / 0.149));",
			"\t--r-card: 12px;", "\t--unused: light-dark(#111111, #222222);", "\t--icon: url(\"data:image/svg+xml,%3Csvg%3E\");", ":root[data-lite] { --r-card: 1px; }", "\t--page: #000000;",
			"\t--font-default: \"A B\", serif;", "\t--font-ui: var(--font-default);", "\t--loop: var(--loop);",
		].join("\n");
		const css = ".a { background: var(--page); color: var(--missing); box-shadow: var(--shadow); border-radius: var(--r-card); font-family: var(--font-ui); } "
			+ ".b { background: var(--card); mask: var(--icon); width: var(--own, 1px); color: var(--page); margin: var(--loop); }";
		strictEqual(dl.pageTokens(sheets, css), ":root{color-scheme:light dark;--page:#fcfcfd;--shadow:0 1px 4px rgb(31 33 40 / 0.059);--r-card:12px;--font-ui:var(--font-default);--font-default:\"A B\", serif;"
			+ "--card:rgb(42 44 53 / 0.031);--icon:url(\"data:image/svg+xml,%3Csvg%3E\");--loop:var(--loop)}"
			+ "@media (prefers-color-scheme:dark){:root{--page:#313338;--shadow:0 1px 4px rgb(0 0 0 / 0.149);--card:rgb(0 0 0 / 0.102)}}");
	} },
	{ name: "the repository of the release comes from package.json", run: ({ dl }) => {
		strictEqual(dl.githubRepository("git+https://github.com/owner-x/repo.y.git"), "owner-x/repo.y");
		strictEqual(dl.githubRepository("https://github.com/owner-x/repo"), "owner-x/repo");
	} },
	{ name: "the GitHub address is given only for a release with the same file, and a match is remembered", run: async ({ dl }) => {
		const info = { versionCode: 7, versionName: "0.7.0-beta.15", sha256: APK_SHA };
		const url = "https://github.com/owner-x/repo/releases/download/v0.7.0-beta.15/zigmini.apk";
		const asset = (digest: unknown, name = "zigmini.apk") => ({ assets: [{ name: "other.zip", digest: `sha256:${APK_SHA}` }, { name, digest }] });
		const asked: string[] = [];
		const release = (answer: () => Response) => new dl.GithubRelease("owner-x/repo", async (target, init) => {
			ok(init?.signal instanceof AbortSignal, "the question has a time limit");
			asked.push(target);
			return answer();
		});
		const cases: [() => Response, unknown][] = [
			[() => Response.json(asset(`sha256:${APK_SHA}`)), { url }],
			[() => Response.json(asset(`sha256:${"0".repeat(64)}`)), { error: "apk_release_differs" }],
			[() => Response.json(asset(null)), { error: "apk_release_differs" }],
			[() => Response.json(asset(`sha256:${APK_SHA}`, "zigmini-debug.apk")), { error: "apk_release_missing" }],
			[() => Response.json({ assets: [] }), { error: "apk_release_missing" }],
			[() => new Response("{}", { status: 404 }), { error: "apk_release_missing" }],
			[() => Response.json(asset(`sha256:${APK_SHA}`), { status: 403 }), { error: "apk_release_unreachable" }],
			[() => new Response("not json"), { error: "apk_release_unreachable" }],
			[() => Response.json(null), { error: "apk_release_unreachable" }],
			[() => Response.json({}), { error: "apk_release_unreachable" }],
			[() => { throw new Error("offline"); }, { error: "apk_release_unreachable" }],
		];
		for (const [answer, want] of cases) deepStrictEqual(await release(answer).find(info), want);
		deepStrictEqual([...new Set(asked.splice(0))], ["https://api.github.com/repos/owner-x/repo/releases/tags/v0.7.0-beta.15"]);
		let online = false;
		const kept = release(() => { if (!online) throw new Error("offline"); return Response.json(asset(`sha256:${APK_SHA}`)); });
		deepStrictEqual(await kept.find(info), { error: "apk_release_unreachable" });
		online = true;
		deepStrictEqual(await kept.find(info), { url });
		online = false;
		deepStrictEqual(await kept.find(info), { url });
		strictEqual(asked.length, 2, "a match is not asked again");
		deepStrictEqual(await kept.find({ ...info, sha256: "0".repeat(64) }), { error: "apk_release_unreachable" }, "another file is asked for again");
	} },
	{ name: "with the encrypted connection the link is the GitHub address alone, never an http one and no path on this gateway", run: async ({ dl }) => {
		await withDir(apkDir(), async (dir) => {
			const links = new dl.DownloadLinks(() => T0);
			const ask = async (found: { url: string } | { error: "apk_release_missing" }) => {
				const res = await dl.createDownloadLink(new Request("http://127.0.0.1:18400/x", { method: "POST" }),
					{ source: new dl.ApkSource(dir), links, baseUrl: () => "http://192.0.2.10:18401", requireUrl: true, release: { find: async () => found } });
				return { status: res.status, json: await res.json() as Record<string, string> };
			};
			const good = await ask({ url: "https://github.com/o/r/releases/download/v1/zigmini.apk" });
			deepStrictEqual([good.status, good.json.url, good.json.expiresAt], [200, "https://github.com/o/r/releases/download/v1/zigmini.apk", "2026-10-15T12:10:00.000Z"]);
			deepStrictEqual(Object.keys(good.json).sort(), ["expiresAt", "sha256", "url", "versionCode", "versionName"]);
			const refused = await ask({ error: "apk_release_missing" });
			deepStrictEqual([refused.status, refused.json.error, refused.json.url], [503, "apk_release_missing", undefined]);
			ok(refused.json.message);
		});
	} },
	{ name: "the version answer says what is served or why nothing is, to GET only", run: async ({ dl }) => {
		await withDir(apkDir(), async (dir) => {
			const res = dl.appVersion(new Request("http://127.0.0.1/api/app/version"), new dl.ApkSource(dir));
			deepStrictEqual([res.status, await res.json()], [200, { available: true, versionCode: 7, versionName: "0.7.0-beta.15", sha256: APK_SHA, size: 16 }]);
			const post = dl.appVersion(new Request("http://127.0.0.1/api/app/version", { method: "POST" }), new dl.ApkSource(dir));
			strictEqual(post.status, 405);
		});
		deepStrictEqual(dl.versionBody({ off: "sha256_mismatch" }), { available: false, reason: "sha256_mismatch" });
	} },
	{ name: "the CLI mints the link on the web port and maps every failure to a reason", run: async (m) => {
		const calls: { url: string; init: RequestInit }[] = [];
		const link = await m.pair.mintApkLink(async (url, init) => {
			calls.push({ url, init });
			return json(200, { url: LINK, expiresAt: "2026-10-15T12:10:00.000Z", versionName: "0.7.0-beta.15", path: "/x" });
		}, 18400);
		deepStrictEqual(link, { url: LINK, expiresAt: T0 + TTL, versionName: "0.7.0-beta.15" });
		deepStrictEqual(calls, [{ url: "http://127.0.0.1:18400/api/app/download-link", init: { method: "POST", keepalive: false } }]);
		const good = { url: LINK, expiresAt: "2026-10-15T12:10:00.000Z", versionName: "1" };
		const cases: [() => Res | Promise<Res>, string][] = [
			[() => { throw new Error("refused"); }, "gateway_down"],
			[() => json(503, { error: "access_url_unknown" }), "access_url_unknown"],
			[() => json(503, { error: "other" }), "http_503"],
			...(["apk_release_missing", "apk_release_differs", "apk_release_unreachable"] as const).map((error): [() => Res, string] => [() => json(503, { error }), error]),
			[() => json(500, { error: "apk_release_missing" }), "http_500"],
			[() => json(200, { ...good, url: "https://github.com/owner-x/repo/releases/download/v0.7.0-beta.15/zigmini.apk" }), "ok"],
			[() => json(200, { ...good, url: "http://github.com/owner-x/repo/releases/download/v0.7.0-beta.15/zigmini.apk" }), "bad_response"],
			[() => json(200, { ...good, url: "https://github.com/owner-x/repo/releases/download/v0.7.0-beta.15/other.apk" }), "bad_response"],
			[() => json(404, { error: "apk_unavailable" }), "apk_unavailable"],
			[() => json(404, { error: "not_found" }), "http_404"],
			[() => json(200, { error: "apk_unavailable" }), "bad_response"],
			[() => json(201, good), "http_201"],
			[() => json(200, null), "bad_response"],
			[() => ({ status: 200, json: async () => { throw new Error("not json"); } }), "bad_response"],
			[() => json(200, { ...good, url: "http://192.0.2.10:18401/app/other.apk?t=x" }), "bad_response"],
			[() => json(200, { ...good, url: `ftp${LINK.slice(4)}` }), "bad_response"],
			[() => json(200, { ...good, url: `${LINK} x` }), "bad_response"],
			[() => json(200, { ...good, expiresAt: 1 }), "bad_response"],
			[() => json(200, { ...good, expiresAt: "soon" }), "bad_response"],
			[() => json(200, { ...good, versionName: 1 }), "bad_response"],
			[() => json(200, good), "ok"],
			[() => json(200, { ...good, url: `https://home.example/app/zigmini.apk?t=abc` }), "ok"],
		];
		for (const [answer, reason] of cases) strictEqual(await apkReason(m, answer), reason);
	} },
	{ name: "the CLI text is caption with version and minutes, the QR of the link, the address without the token and the install hint", run: async ({ pair }) => {
		const link = { url: LINK, expiresAt: T0 + TTL, versionName: "0.7.0-beta.15" };
		const text = pair.apkLinkText(qrcode, link, T0);
		strictEqual(text, `앱 내려받기 QR (지그미니 0.7.0-beta.15, 10분 동안 쓸 수 있음)\n${pair.qrAnsi(qrcode, LINK)}`
			+ "접속 주소: http://192.0.2.10:18401\n폰 카메라로 QR을 찍어 APK를 받으세요. 출처를 알 수 없는 앱 설치 허가가 필요합니다. 만료되면 `zigmini pair --apk`로 새 QR을 만듭니다.\n");
		ok(!text.includes("Zig1Zig1"));
		ok(pair.apkLinkText(qrcode, link, T0 + 540_001).startsWith("앱 내려받기 QR (지그미니 0.7.0-beta.15, 1분 동안"));
		strictEqual(pair.APK_INSTALL_HINT, "출처를 알 수 없는 앱 설치 허가가 필요합니다");
		strictEqual(pair.apkFailureLine(new pair.PairError("apk_unavailable")), "앱 내려받기 QR을 만들지 못했습니다: 이 설치에는 내려받을 앱(APK)이 없습니다.");
		strictEqual(pair.apkFailureLine(new pair.PairError("http_500")), "앱 내려받기 QR을 만들지 못했습니다: 게이트웨이 응답 http_500");
		strictEqual(pair.apkFailureLine(new pair.PairError("encrypted_port_unavailable", "port 8702 is in use")), "앱 내려받기 QR을 만들지 못했습니다: port 8702 is in use", "the gateway's own words");
		strictEqual(pair.apkFailureLine(new Error("gateway_down")), "앱 내려받기 QR을 만들지 못했습니다: 게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.");
		strictEqual(pair.apkFailureLine("boom"), "앱 내려받기 QR을 만들지 못했습니다: 게이트웨이 응답 boom");
	} },
	{ name: "`zigmini pair --apk` prints the APK QR and exits 0, or prints the APK failure line on stderr and exits 1", run: async ({ pair }) => {
		const run = async (answer: () => Res, apk: boolean) => {
			const out: string[] = [];
			const err: string[] = [];
			const code = await pair.pairCommand({ fetch: async (url) => {
				ok(url.endsWith(apk ? "/api/app/download-link" : "/api/enroll/tokens"), url);
				return answer();
			}, webPort: 18400, now: () => T0, out: (t) => out.push(t), err: (t) => err.push(t) }, apk);
			return { code, out: out.join(""), err: err.join("") };
		};
		const fine = await run(() => json(200, { url: LINK, expiresAt: "2026-10-15T12:10:00.000Z", versionName: "0.7.0-beta.15" }), true);
		deepStrictEqual([fine.code, fine.err], [0, ""]);
		ok(fine.out.startsWith("앱 내려받기 QR (지그미니 0.7.0-beta.15, 10분 동안 쓸 수 있음)\n\x1b[30;107m"), fine.out);
		const off = await run(() => json(404, { error: "apk_unavailable" }), true);
		deepStrictEqual(off, { code: 1, out: "", err: "앱 내려받기 QR을 만들지 못했습니다: 이 설치에는 내려받을 앱(APK)이 없습니다.\n" });
		const enroll = await run(() => json(500, {}), false);
		deepStrictEqual(enroll, { code: 1, out: "", err: "폰 등록 QR을 만들지 못했습니다: 게이트웨이 응답 http_500\n" });
		const urls: string[] = [];
		const plain = await pair.pairCommand({ fetch: async (url) => {
			urls.push(url);
			return json(500, {});
		}, webPort: 18400, now: () => T0, out: () => {}, err: () => {} });
		deepStrictEqual([plain, urls], [1, ["http://127.0.0.1:18400/api/enroll/tokens"]]);
	} },
	...borrowed(windowsPhone, ({ pair }: Modules) => ({ pair }),
		"pair asks before it makes the QR code, waits for the answer and the app port, and makes none after a no"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/app-download.ts", anchor: "export const APK_LINK_TTL_MS", lines: 3 },
	{ file: "src/app-download.ts", anchor: "export function parseApkManifest(" },
	{ file: "src/app-download.ts", anchor: "\tinfo(): ApkInfo" },
	{ file: "src/app-download.ts", anchor: "\tmint(): {" },
	{ file: "src/app-download.ts", anchor: "\tcheck(token: string | null)" },
	{ file: "src/app-download.ts", anchor: "export function versionBody(" },
	{ file: "src/app-download.ts", anchor: "export function githubRepository(" },
	{ file: "src/app-download.ts", anchor: "\tasync find(info: ApkManifest)" },
	{ file: "src/app-download.ts", anchor: "export async function createDownloadLink(" },
	{ file: "src/app-download.ts", anchor: "export function appVersion(" },
	{ file: "src/app-download.ts", anchor: "function admit(" },
	{ file: "src/app-download.ts", anchor: "function refusal(" },
	{ file: "src/app-download.ts", anchor: "export function serveApk(" },
	{ file: "src/app-download.ts", anchor: "export function pageLanguage(" },
	{ file: "src/app-download.ts", anchor: "export function pageTokens(" },
	{ file: "src/app-download.ts", anchor: "export async function serveApkPage(" },
	{ file: "src/cli/pair.ts", anchor: "function failureReason(" },
	{ file: "src/cli/pair.ts", anchor: "export function apkFailureLine(" },
	{ file: "src/cli/pair.ts", anchor: "export async function mintApkLink(" },
	{ file: "src/cli/pair.ts", anchor: "export function apkLinkText(" },
	{ file: "src/cli/pair.ts", anchor: "export async function pairCommand(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ dl: await import(join(root, "src/app-download.ts")) as Modules["dl"], pair: await import(join(root, "src/cli/pair.ts")) as Modules["pair"] });
