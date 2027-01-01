import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as ServerModule from "../../src/cli/onboarding-server.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import type * as ConsentModule from "../../src/consent/consent.ts";
import type * as InstallModule from "../../src/engine/install.ts";
import type * as MessagesModule from "../../src/cli/messages.ts";
import type * as DoctorModule from "../../src/cli/doctor.ts";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import { pidAlive } from "../../src/runtime/pid-alive.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { installFixture } from "../fixtures/engine-install.ts";
import { engineHostSource } from "../fixtures/engine-install-host.ts";
import { BASE, type Sandbox, sandbox } from "./cli-setup.guards.ts";
import { doctorSystem } from "./cli-doctor.guards.ts";
import { context } from "./cli-launchd.guards.ts";

// Plan web-onboarding-login todo 6: the setup page server (src/cli/onboarding-server.ts), the interactive setup that serves it
// (src/cli/setup.ts browserSetup), the engine install progress and abort (src/engine/install.ts) and the doctor login hint. The
// guards take the modules as parameters so test/mutation/onboarding-server.test.ts runs them against mutated copies of src/.

export interface Modules {
	readonly server: typeof ServerModule;
	readonly setup: typeof SetupModule;
	readonly consent: typeof ConsentModule;
	readonly install: typeof InstallModule;
	readonly messages: typeof MessagesModule;
	readonly doctor: typeof DoctorModule;
	readonly launchd: typeof LaunchdModule;
}

const PAGE = { ...BASE, nonInteractive: false, acceptLicense: false, noOpen: true } as const;
const NOTICE = { version: 1, text: "notice" } as const;
const NOW = new Date(0);
const WEB = join(import.meta.dir, "../../web");

export interface PageClient {
	readonly origin: string;
	readonly cookie: string;
	get(path: string, extra?: Record<string, string>): Promise<Response>;
	post(path: string, input: unknown, extra?: Record<string, string>): Promise<Response>;
}

/** Exchanges the one-time URL for the cookie the way a browser does, then sends what the page's script sends. */
export async function openPage(url: string): Promise<PageClient> {
	const res = await fetch(url, { redirect: "manual" });
	strictEqual(res.status, 303);
	const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
	const origin = new URL(url).origin;
	const headers = (extra: Record<string, string>) => ({ cookie, "x-zigmini-setup": "1", ...extra });
	return {
		origin, cookie,
		get: (path, extra = {}) => fetch(`${origin}${path}`, { headers: headers(extra) }),
		post: (path, input, extra = {}) => fetch(`${origin}${path}`, { method: "POST", headers: { ...headers(extra), "content-type": "application/json" }, body: JSON.stringify(input) }),
	};
}

const json = async (res: Response | Promise<Response>) => await (await res).json() as Record<string, unknown>;

export interface PageRun {
	readonly client: PageClient;
	readonly page: ServerModule.Onboarding;
	/** Resolves when the next engine install the page started has settled. */
	readonly installSettled: () => Promise<void>;
}

/** Runs setup with the page server of `server`, hands the opened page to `drive`, and returns setup's exit code. */
export async function withPage(server: typeof ServerModule, deps: SetupModule.SetupDeps, run: (deps: SetupModule.SetupDeps) => Promise<number>,
	drive: (run: PageRun) => Promise<void>): Promise<number> {
	const opened = Promise.withResolvers<ServerModule.Onboarding>();
	let settled = Promise.withResolvers<void>();
	const code = run({
		...deps,
		installEngine: async (request) => {
			try {
				return await deps.installEngine(request);
			} finally {
				settled.resolve();
			}
		},
		onboarding: (spec) => {
			const page = server.startOnboarding(spec);
			if ("busy" in page) opened.reject(new Error(`busy:${page.busy}`));
			else opened.resolve(page);
			return page;
		},
	});
	const page = await Promise.race([opened.promise, code.then((value) => { throw new Error(`setup_ended_without_page:${value}`); })]);
	const client = await openPage(page.url);
	await drive({ client, page, installSettled: async () => { await settled.promise; settled = Promise.withResolvers<void>(); } });
	return await code;
}

/** Language, consent (when asked), license (when asked), install, start: what a person clicks through. */
export async function completePage(run: PageRun, lang: "en" | "ko" = "ko"): Promise<Record<string, unknown>> {
	let state = await json(run.client.post("/api/setup/language", { lang }));
	if (state.step === "consent") state = await json(run.client.post("/api/setup/consent", { answer: "동의" }));
	if (state.step === "license") state = await json(run.client.post("/api/setup/license", { accept: true }));
	strictEqual(state.step, "install");
	strictEqual((await run.client.post("/api/setup/install", {})).status, 202);
	await run.installSettled();
	strictEqual((await json(run.client.get("/api/setup/state"))).step, "start");
	return await json(run.client.post("/api/setup/start", {}));
}

function npmBox(): Sandbox & { readonly npm: SetupModule.SetupDeps } {
	const box = sandbox({});
	return Object.assign(box, { npm: { ...box.deps, installKind: "npm" as const, notice: () => NOTICE, now: () => NOW, zigminiVersion: "9.9.9-test" } });
}

async function withBox(body: (box: ReturnType<typeof npmBox>) => Promise<void>): Promise<void> {
	const box = npmBox();
	try {
		await body(box);
	} finally {
		box.cleanup();
	}
}

/** A page server on its own, with a fake install the guard controls; `installSettled` resolves after each install ends. */
function bare(m: Modules, box: Sandbox, overrides: Partial<ServerModule.OnboardingSpec> = {}) {
	const finished: string[] = [];
	let settled = Promise.withResolvers<void>();
	const install = overrides.install ?? (async () => "9.9.9-zgw");
	const page = m.server.startOnboarding({
		home: box.home, lang: "ko", licenseNeeded: true, webUrl: "http://127.0.0.1:18200/setup", languageKnown: false, saveLanguage: () => {}, saveLicense: () => {},
		consent: { home: box.home, kind: "npm", notice: () => NOTICE, zigminiVersion: "9.9.9-test", now: () => NOW },
		licenseSummary: () => "license summary", licenseText: () => "license text",
		finish: async (lang) => { finished.push(lang); return 0; },
		randomToken: () => "t".repeat(64),
		lock: { dir: box.root, pid: process.pid, alive: () => false },
		...overrides,
		install: async (request) => {
			try {
				return await install(request);
			} finally {
				settled.resolve();
			}
		},
	});
	if ("busy" in page) throw new Error("unexpected_busy");
	const installSettled = async () => {
		await settled.promise;
		settled = Promise.withResolvers<void>();
	};
	return { page, finished, installSettled };
}

async function closing(page: ServerModule.Onboarding, body: () => Promise<void>): Promise<void> {
	try {
		await body();
	} finally {
		await page.close();
	}
}

const request = (page: ServerModule.Onboarding, path: string, headers: Record<string, string>, method = "GET") =>
	page.handle(new Request(`http://127.0.0.1:${page.port}${path}`, { method, headers, ...(method === "POST" ? { body: "{}" } : {}) }));

async function code(res: Response): Promise<unknown> {
	return (await res.json() as { code?: unknown }).code;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the opened URL's token is exchanged once for an HttpOnly SameSite=Strict zgw_setup cookie; a missing, wrong or used token gets 403", run: async (m) => withBox(async (box) => {
		const first = bare(m, box).page;
		await closing(first, async () => {
			strictEqual(first.url, `http://127.0.0.1:${first.port}/start?token=${"t".repeat(64)}`);
			for (const path of ["/start", `/start?token=${"u".repeat(64)}`, "/start?token="]) strictEqual((await fetch(`http://127.0.0.1:${first.port}${path}`, { redirect: "manual" })).status, 403, path);
			const path = `/start?token=${"t".repeat(64)}`;
			const refusedHeaders: Record<string, string>[] = [{ host: `127.0.0.1:${first.port}`, "sec-fetch-site": "cross-site" }, { host: `127.0.0.1:${first.port + 1}` },
				{ host: `127.0.0.1:${first.port}`, origin: "http://evil.example" }];
			for (const headers of refusedHeaders) {
				const refused = await request(first, path, headers);
				strictEqual(refused.status, 403, JSON.stringify(headers));
				strictEqual(refused.headers.get("set-cookie"), null);
			}
			strictEqual((await request(first, path, { host: `127.0.0.1:${first.port}`, "sec-fetch-site": "none" })).status, 303);
			strictEqual((await fetch(first.url, { redirect: "manual" })).status, 403);
		});
		const page = bare(m, box).page;
		await closing(page, async () => {
			const res = await fetch(page.url, { redirect: "manual" });
			strictEqual(res.status, 303);
			strictEqual(res.headers.get("location"), "/");
			const cookie = res.headers.get("set-cookie")!;
			ok(/^zgw_setup=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict$/.test(cookie), cookie);
			strictEqual(m.server.SETUP_COOKIE, "zgw_setup");
			strictEqual((await fetch(page.url, { redirect: "manual" })).status, 403);
			strictEqual((await fetch(`http://127.0.0.1:${page.port}/`)).status, 403);
			strictEqual((await fetch(`http://127.0.0.1:${page.port}/`, { headers: { cookie: cookie.split(";")[0]! } })).status, 200);
		});
	}) },
	{ name: "every page and API request needs the cookie, and API requests also need the custom header", run: async (m) => withBox(async (box) => {
		const { page } = bare(m, box);
		await closing(page, async () => {
			const client = await openPage(page.url);
			const host = `127.0.0.1:${page.port}`;
			strictEqual(await code(await request(page, "/api/setup/state", { host, "x-zigmini-setup": "1" })), "setup_session_required");
			strictEqual(await code(await request(page, "/api/setup/state", { host, "x-zigmini-setup": "1", cookie: `zgw_setup=${"0".repeat(64)}` })), "setup_session_required");
			const noHeader = await request(page, "/api/setup/state", { host, cookie: client.cookie });
			strictEqual(noHeader.status, 403);
			strictEqual(await code(noHeader), "custom_header_required");
			strictEqual((await request(page, "/api/setup/state", { host, cookie: client.cookie, "x-zigmini-setup": "1" })).status, 200);
			strictEqual((await request(page, "/app.js", { host, cookie: client.cookie })).status, 200);
			strictEqual((await request(page, "/license", { host, cookie: client.cookie })).status, 200);
			strictEqual(await (await request(page, "/license", { host, cookie: client.cookie })).text(), "license text");
			strictEqual((await request(page, "/missing", { host, cookie: client.cookie })).status, 404);
			strictEqual((await request(page, "/api/setup/consent", { host, cookie: client.cookie }, "POST")).status, 403);
		});
	}) },
	{ name: "every stylesheet, script and icon the page names is served by its own server, and its look, its logo and its step list are the web app's own files", run: async (m) => withBox(async (box) => {
		const { page } = bare(m, box);
		await closing(page, async () => {
			const client = await openPage(page.url);
			const proof = { host: `127.0.0.1:${page.port}`, cookie: client.cookie };
			const index = await request(page, "/", proof);
			deepStrictEqual([index.status, index.headers.get("content-type"), index.headers.get("cache-control")], [200, "text/html; charset=utf-8", "no-store"]);
			// Whatever the page names, this server has it: a link to a file it does not serve would leave the first page without its look.
			const named = [...(await index.text()).matchAll(/<(?:link|script)\b[^>]*\b(?:href|src)="([^"]+)"|\bfrom "([^"]+)"/g)].map((match) => (match[1] ?? match[2])!);
			deepStrictEqual(named, ["/zigmini-tab.svg", "/vendor/pretendard-1.3.9/pretendardvariable.css", "/font.css", "/theme.css", "/icons.css", "/logo.css", "/setup-steps.css", "/style.css", "/setup-guide.css", "/app.js",
				"/autocopy.js", "/i18n/setup-guide.js", "/setup-guide.js", "/logo.js"]);
			// What the modules load at once, and what that loads. The glass logo is asked for by a look the installer never has.
			const loads = ["/autocopy.js", "/i18n/setup-guide.js", "/setup-guide.js", "/logo.js"];
			for (const file of loads) for (const [, next] of readFileSync(join(WEB, file), "utf8").matchAll(/^import .* from "\.(\/[^"]+)";$/gm)) if (!loads.includes(next!)) loads.push(next!);
			deepStrictEqual(loads, ["/autocopy.js", "/i18n/setup-guide.js", "/setup-guide.js", "/logo.js", "/i18n/autocopy.js", "/spotlight.js", "/logo-bi.js", "/zig.js"]);
			named.push(...loads.slice(4));
			for (const path of named) {
				const res = await request(page, path, proof);
				deepStrictEqual([path, res.status, res.headers.get("content-type"), res.headers.get("cache-control")],
					[path, 200, path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8", "no-store"]);
				strictEqual((await request(page, path, { host: proof.host })).status, 403, path);
				strictEqual((await request(page, path, proof, "POST")).status, 404, path);
			}
			// One look for both pages: the server gives the web app's files themselves, and only the page's own rules and script beside them.
			for (const path of named) {
				const file = path === "/style.css" || path === "/app.js" ? `onboarding-bootstrap${path}` : path;
				strictEqual(await (await request(page, path, proof)).text(), readFileSync(join(WEB, file), "utf8"), path);
			}
			// Nothing else of web/ is reachable through this server.
			for (const path of ["/index.html", "/onboarding-bootstrap/app.js", "/web/theme.css", "/theme.css/", "/look.js", "/i18n.js", "/logo-liquid.js", "/sendwaves.js"]) strictEqual((await request(page, path, proof)).status, 404, path);
		});
	}) },
	{ name: "only the exact loopback Host of this port without a proxy header is served", run: async (m) => withBox(async (box) => {
		const { page } = bare(m, box);
		await closing(page, async () => {
			const client = await openPage(page.url);
			const proof = { cookie: client.cookie, "x-zigmini-setup": "1" };
			const refused = async (headers: Record<string, string>, expected: string) => {
				const res = await request(page, "/api/setup/state", { ...proof, ...headers });
				strictEqual(res.status, 403, JSON.stringify(headers));
				strictEqual(await code(res), expected, JSON.stringify(headers));
			};
			await refused({ host: "example.com" }, "mac_only");
			await refused({ host: `example.com:${page.port}` }, "mac_only");
			await refused({ host: `127.0.0.1:${page.port}`, "x-forwarded-for": "203.0.113.7" }, "mac_only");
			await refused({ host: `127.0.0.1:${page.port}`, "tailscale-user-login": "someone@example.com" }, "mac_only");
			await refused({ host: `127.0.0.1:${page.port + 1}` }, "forbidden_host");
			await refused({ host: "127.0.0.1" }, "forbidden_host");
			strictEqual((await request(page, "/api/setup/state", { ...proof, host: `localhost:${page.port}` })).status, 200);
			strictEqual((await fetch(`http://127.0.0.1:${page.port}/start?token=x`, { headers: { host: "example.com" }, redirect: "manual" })).status, 403);
		});
	}) },
	{ name: "a foreign Origin or a cross-site fetch is refused before anything is written; a page load may come from a typed address", run: async (m) => withBox(async (box) => {
		const { page } = bare(m, box);
		await closing(page, async () => {
			const client = await openPage(page.url);
			strictEqual((await client.post("/api/setup/language", { lang: "en" })).status, 200);
			const attacks: Record<string, string>[] = [{ origin: "http://evil.example" }, { origin: `http://127.0.0.1:${page.port + 1}` }, { origin: "null" },
				{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "none" }];
			for (const extra of attacks) {
				const res = await client.post("/api/setup/consent", { answer: "동의" }, extra);
				strictEqual(res.status, 403, JSON.stringify(extra));
				strictEqual(existsSync(box.home), false, JSON.stringify(extra));
			}
			strictEqual((await client.get("/api/setup/state", { origin: `http://localhost:${page.port}`, "sec-fetch-site": "same-origin" })).status, 200);
			for (const [site, status] of [["none", 200], ["cross-site", 403]] as const) {
				const shown = await client.get("/", { "sec-fetch-site": site });
				deepStrictEqual([shown.status, shown.headers.get("content-security-policy"), shown.headers.get("x-frame-options")], [status, "frame-ancestors 'self'", "SAMEORIGIN"], site);
			}
			strictEqual((await client.post("/api/setup/consent", { answer: "동의" }, { origin: `http://127.0.0.1:${page.port}`, "sec-fetch-site": "same-origin" })).status, 200);
			deepStrictEqual(readdirSync(box.home), ["consent.json"]);
		});
	}) },
	{ name: "nothing is written under the install home before the consent, and the page's consent writes the same bytes as zigmini consent", run: async (m) => withBox(async (box) => {
		const ctx = { home: join(box.root, "terminal"), kind: "npm" as const, notice: () => NOTICE, zigminiVersion: "9.9.9-test", now: () => NOW };
		strictEqual(await m.consent.consentCommand(ctx, { prompt: async () => "동의", out: () => {}, err: () => {} }, async () => 0), 0);
		const { page } = bare(m, box);
		await closing(page, async () => {
			const client = await openPage(page.url);
			strictEqual((await json(client.get("/api/setup/state"))).step, "language");
			strictEqual((await client.post("/api/setup/consent", { answer: "동의" })).status, 409);
			const state = await json(client.post("/api/setup/language", { lang: "en" }));
			strictEqual(state.step, "consent");
			deepStrictEqual(state.consent, { version: 1, text: "notice", word: "동의" });
			strictEqual((await client.post("/api/setup/license", { accept: true })).status, 409);
			strictEqual((await client.post("/api/setup/install", {})).status, 409);
			strictEqual(existsSync(box.home), false);
			strictEqual((await json(client.post("/api/setup/consent", { answer: "동의".normalize("NFD") }))).step, "license");
			const again = await client.post("/api/setup/consent", { answer: "아니요" });
			deepStrictEqual([again.status, await code(again)], [409, "consent_not_needed"]);
			strictEqual((await json(client.get("/api/setup/state"))).step, "license");
			strictEqual(readFileSync(join(box.home, "consent.json"), "utf8"), readFileSync(join(ctx.home, "consent.json"), "utf8"));
			deepStrictEqual(readdirSync(box.home), ["consent.json"]);
		});
	}) },
	{ name: "the steps run in order: license after consent, install after license, start after install; start finishes with the chosen language", run: async (m) => withBox(async (box) => {
		const gate = Promise.withResolvers<void>();
		const seen: ServerModule.InstallRequest[] = [];
		const { page, finished, installSettled } = bare(m, box, { install: async (request) => {
			seen.push(request);
			request.onPhase("download");
			await gate.promise;
			request.onPhase("check");
			return "9.9.9-zgw";
		} });
		await closing(page, async () => {
			const client = await openPage(page.url);
			await client.post("/api/setup/language", { lang: "en" });
			await client.post("/api/setup/consent", { answer: "동의" });
			strictEqual((await client.post("/api/setup/start", {})).status, 409);
			const early = await client.post("/api/setup/install", {});
			deepStrictEqual([early.status, await code(early)], [409, "license_required"]);
			const licensed = await json(client.post("/api/setup/license", { accept: true }));
			deepStrictEqual([licensed.step, licensed.license], ["install", { summary: "license summary" }]);
			const twice = await client.post("/api/setup/license", { accept: false });
			deepStrictEqual([twice.status, await code(twice)], [409, "license_not_needed"]);
			strictEqual((await client.post("/api/setup/start", {})).status, 409);
			const started = await client.post("/api/setup/install", {});
			strictEqual(started.status, 202);
			const running = await json(client.get("/api/setup/state"));
			deepStrictEqual([running.step, running.phase, running.installing], ["install", "download", true]);
			strictEqual((await client.post("/api/setup/install", {})).status, 409);
			strictEqual(seen[0]!.acceptLicense, true);
			gate.resolve();
			await installSettled();
			let state = await json(client.get("/api/setup/state"));
			deepStrictEqual([state.step, state.phase, state.installing], ["start", "check", false]);
			const done = await json(client.post("/api/setup/start", {}));
			deepStrictEqual(done, { ok: true, code: 0, url: "http://127.0.0.1:18200/setup" });
			deepStrictEqual(finished, ["en"]);
			deepStrictEqual(await page.outcome, { kind: "finished", code: 0, lang: "en" });
			state = await json(client.get("/api/setup/state"));
			strictEqual(state.step, "done");
			strictEqual((await client.post("/api/setup/language", { lang: "ko" })).status, 409);
		});
	}) },
	{ name: "improvement 700: only a Windows setup tells its page so", run: async (m) => withBox(async (box) => {
		for (const windows of [undefined, false, true]) {
			const { page } = bare(m, box, { consent: null, licenseNeeded: false, windows });
			await closing(page, async () => {
				const client = await openPage(page.url);
				const state = await json(client.post("/api/setup/language", { lang: "en" }));
				strictEqual("windows" in state ? state.windows : "absent", windows === true ? true : "absent");
			});
		}
	}) },
	{ name: "a failed install shows its error and can be tried again; a refused license or consent ends the page", run: async (m) => withBox(async (box) => {
		let attempts = 0;
		const { page, installSettled } = bare(m, box, { consent: null, licenseNeeded: false, install: async () => {
			attempts++;
			if (attempts === 1) throw new Error("engine_hash_mismatch:x");
			return "9.9.9-zgw";
		} });
		await closing(page, async () => {
			const client = await openPage(page.url);
			const state = await json(client.post("/api/setup/language", { lang: "ko" }));
			deepStrictEqual([state.step, state.consent, state.license], ["install", null, null]);
			const unasked = await client.post("/api/setup/consent", { answer: "동의" });
			deepStrictEqual([unasked.status, await code(unasked)], [409, "consent_not_needed"]);
			strictEqual(existsSync(box.home), false);
			await client.post("/api/setup/install", {});
			await installSettled();
			const failed = await json(client.get("/api/setup/state"));
			deepStrictEqual([failed.step, failed.error, failed.phase], ["install", "engine_hash_mismatch:x", null]);
			await client.post("/api/setup/install", {});
			await installSettled();
			strictEqual((await json(client.get("/api/setup/state"))).step, "start");
		});
		for (const [path, input, outcome] of [["/api/setup/consent", { answer: "네" }, "declined"], ["/api/setup/license", { accept: false }, "license_declined"]] as const) {
			const other = sandbox({});
			try {
				const run = bare(m, other, path === "/api/setup/license" ? { consent: null } : {});
				await closing(run.page, async () => {
					const client = await openPage(run.page.url);
					await client.post("/api/setup/language", { lang: "ko" });
					deepStrictEqual(await json(client.post(path, input)), { ok: false, code: outcome });
					deepStrictEqual(await run.page.outcome, { kind: outcome, lang: "ko" });
					strictEqual(existsSync(other.home), false);
					strictEqual((await json(client.get("/api/setup/state"))).step, "stopped");
				});
			} finally {
				other.cleanup();
			}
		}
	}) },
	// Work 63902443 (bug 607 sweep): stop() ends the page like a decline does, so the page shows the end and takes no answer.
	{ name: "a stopped page reads as stopped, ends with the stopped outcome and refuses a later answer with setup_ended", run: async (m) => withBox(async (box) => {
		const { page } = bare(m, box);
		await closing(page, async () => {
			const client = await openPage(page.url);
			await page.stop();
			strictEqual((await page.outcome).kind, "stopped");
			strictEqual((await json(client.get("/api/setup/state"))).step, "stopped");
			const late = await client.post("/api/setup/language", { lang: "ko" });
			deepStrictEqual([late.status, await code(late)], [409, "setup_ended"]);
		});
	}) },
	{ name: "the page server answers only its own routes and methods, checks the language, and tells the install whether the page asked for the license", run: async (m) => withBox(async (box) => {
		const requests: ServerModule.InstallRequest[] = [];
		const { page, installSettled } = bare(m, box, { consent: null, licenseNeeded: false, install: async (request) => { requests.push(request); return "9.9.9-zgw"; } });
		await closing(page, async () => {
			const client = await openPage(page.url);
			const bad = await client.post("/api/setup/language", { lang: "fr" });
			deepStrictEqual([bad.status, await code(bad)], [400, "language_invalid"]);
			strictEqual((await json(client.get("/api/setup/state"))).step, "language");
			strictEqual((await json(client.post("/api/setup/language", { lang: "en" }))).step, "install");
			for (const path of ["/api/setup/install", "/api/setup/start", "/api/setup/nope"]) strictEqual((await client.get(path)).status, 404, path);
			strictEqual((await json(client.get("/api/setup/state"))).installing, false);
			strictEqual(requests.length, 0);
			const unknown = await client.post("/api/setup/nope", {});
			deepStrictEqual([unknown.status, await code(unknown)], [404, "not_found"]);
			const license = await client.post("/api/setup/license", { accept: false });
			deepStrictEqual([license.status, await code(license)], [409, "license_not_needed"]);
			strictEqual((await json(client.get("/api/setup/state"))).step, "install");
			strictEqual((await client.get("/api/setup/state", { cookie: `theme=dark; other=1; ${client.cookie}` })).status, 200);
			strictEqual((await client.post("/api/setup/install", {})).status, 202);
			await installSettled();
			strictEqual(requests.length, 1);
			strictEqual(requests[0]!.acceptLicense, false);
		});
	}) },
	{ name: "one setup page per install home: a live lock holder refuses, a dead one is taken over, and the lock lives in the temp folder", run: async (m) => withBox(async (box) => {
		const file = m.server.setupLockFile(box.root, box.home);
		strictEqual(file.startsWith(join(box.root, "zigmini-setup-")), true);
		strictEqual(m.server.setupLockFile(box.root, join(box.home, ".")), file);
		const first = m.server.acquireSetupLock(box.root, box.home, 111, () => true);
		if (!("release" in first)) throw new Error("lock_not_taken");
		strictEqual(readFileSync(file, "utf8"), "111\n");
		deepStrictEqual(m.server.acquireSetupLock(box.root, box.home, 222, (pid) => pid === 111), { holder: 111 });
		const taken = m.server.acquireSetupLock(box.root, box.home, 222, () => false);
		if (!("release" in taken)) throw new Error("stale_lock_not_taken");
		strictEqual(readFileSync(file, "utf8"), "222\n");
		first.release();
		strictEqual(existsSync(file), true);
		taken.release();
		strictEqual(existsSync(file), false);
		for (const text of ["not a pid\n", "0\n", "-5\n"]) {
			writeFileSync(file, text);
			const unreadable = m.server.acquireSetupLock(box.root, box.home, 333, () => true);
			if (!("release" in unreadable)) throw new Error(`lock_without_pid_not_taken:${text}`);
			strictEqual(readFileSync(file, "utf8"), "333\n");
			if (text !== "-5\n") unreadable.release();
		}
		const gone = m.server.acquireSetupLock(box.root, join(box.root, "other-home"), 555, () => true);
		if (!("release" in gone)) throw new Error("other_home_lock_not_taken");
		rmSync(m.server.setupLockFile(box.root, join(box.root, "other-home")));
		gone.release();
		throws(() => m.server.acquireSetupLock(join(box.root, "missing-dir"), box.home, 666, () => false), (error: NodeJS.ErrnoException) => error.code === "ENOENT");
		const dirLock = m.server.setupLockFile(box.root, join(box.root, "dir-home"));
		mkdirSync(dirLock);
		throws(() => m.server.acquireSetupLock(box.root, join(box.root, "dir-home"), 777, () => false),
			(error: NodeJS.ErrnoException) => error.code === "EISDIR" && error.syscall !== "rm");
		rmSync(dirLock, { recursive: true });
		const ending = m.server.acquireSetupLock(box.root, box.home, 444, (holder) => { rmSync(file); return holder !== 333; });
		if (!("release" in ending)) throw new Error("lock_of_an_ending_setup_not_taken");
		strictEqual(readFileSync(file, "utf8"), "444\n");
		ending.release();
		const { page } = bare(m, box, { lock: { dir: box.root, pid: process.pid, alive: pidAlive } });
		await closing(page, async () => {
			const second = m.server.startOnboarding({ ...specOf(m, box), lock: { dir: box.root, pid: 999_999, alive: pidAlive } });
			deepStrictEqual(second, { busy: process.pid });
		});
		strictEqual(existsSync(file), false);
		strictEqual(existsSync(box.home), false);
		writeFileSync(file, `${process.pid}\n`);
		strictEqual(await m.setup.runSetup(PAGE, { ...box.npm, onboarding: m.server.startOnboarding }), 1);
		ok(box.err.join("").includes(m.messages.message("ko", "pageBusy", { pid: process.pid })));
		strictEqual(existsSync(box.home), false);
	}) },
	{ name: "improvement 1026: the lock of a running page holds its port and key, which give a new one-time address of the same page; the first tab goes on", run: async (m) => withBox(async (box) => {
		let tokens = 0;
		const lock = { dir: box.root, pid: process.pid, alive: pidAlive };
		strictEqual(m.server.runningPage(box.root, box.home, () => true), null);
		const { page } = bare(m, box, { lock, randomToken: () => String(++tokens).repeat(64) });
		await closing(page, async () => {
			const running = m.server.runningPage(box.root, box.home, pidAlive);
			if (running === null) throw new Error("running_page_not_found");
			deepStrictEqual([running.pid, running.port, /^[0-9a-f]{64}$/.test(running.key)], [process.pid, page.port, true]);
			strictEqual(m.server.runningPage(box.root, box.home, () => false), null);
			const first = await openPage(page.url);
			const host = `127.0.0.1:${page.port}`, key = running.key;
			for (const [headers, method] of [[{ host }, "POST"], [{ host, "x-zigmini-setup-key": "0".repeat(64) }, "POST"], [{ host, "x-zigmini-setup-key": key }, "GET"],
				[{ host: "evil.example", "x-zigmini-setup-key": key }, "POST"], [{ host, "x-zigmini-setup-key": key, "sec-fetch-site": "cross-site" }, "POST"]] as const) {
				for (const path of ["/reopen", "/stop"]) strictEqual((await request(page, path, headers, method)).status, 403, JSON.stringify([path, headers, method]));
			}
			const url = await m.server.askPage(running, "reopen");
			strictEqual(url, `http://127.0.0.1:${page.port}/start?token=${"2".repeat(64)}`);
			const second = await openPage(url!);
			strictEqual(second.cookie, first.cookie);
			strictEqual((await first.get("/api/setup/state")).status, 200);
			const answer = await request(page, "/reopen", { host, "x-zigmini-setup-key": key }, "POST");
			deepStrictEqual([answer.status, answer.headers.get("cache-control"), await answer.json()], [200, "no-store", { ok: true, url: `http://127.0.0.1:${page.port}/start?token=${"3".repeat(64)}` }]);
			strictEqual(await m.server.askPage({ ...running, key: "wrong" }, "reopen"), null);
			await m.server.askPage(running, "stop");
			strictEqual((await page.outcome).kind, "stopped");
			strictEqual(await m.server.askPage(running, "reopen"), null);
		});
		strictEqual(m.server.runningPage(box.root, box.home, () => true), null);
		strictEqual(await m.server.askPage({ pid: 1, port: page.port, key: "k" }, "reopen"), null);
		writeFileSync(m.server.setupLockFile(box.root, box.home), `${process.pid}\n`);
		strictEqual(m.server.runningPage(box.root, box.home, () => true), null);
	}) },
	{ name: "improvement 1026: the answers are saved as they are given, so a setup that was cut off goes on at the engine and asks nothing twice", run: async (m) => withBox(async (box) => {
		strictEqual(await withPage(m.server, box.npm, (deps) => m.setup.runSetup(PAGE, deps), async (run) => {
			await run.client.post("/api/setup/language", { lang: "en" });
			strictEqual(existsSync(box.home), false);
			await run.client.post("/api/setup/consent", { answer: "동의" });
			strictEqual(readFileSync(join(box.home, "language"), "utf8"), "en\n");
			await run.client.post("/api/setup/license", { accept: true });
			await run.page.stop();
		}), 130);
		// Without --lang, which would go before the saved choice.
		const { lang: _flag, ...unasked } = PAGE;
		strictEqual(await withPage(m.server, box.npm, (deps) => m.setup.runSetup(unasked, deps), async (run) => {
			const state = await json(run.client.get("/api/setup/state"));
			deepStrictEqual([state.step, state.lang, state.consent, state.license], ["install", "en", null, null]);
			await run.client.post("/api/setup/language", { lang: "ko" });
			strictEqual(readFileSync(join(box.home, "language"), "utf8"), "ko\n");
			await completePage(run, "ko");
		}), 0);
	}) },
	{ name: "improvement 1028: a failed install names the kind of problem and keeps its cause; the page lists Git only when this setup brings it", run: async (m) => withBox(async (box) => {
		const errors = [["setup_disk_low: 1.0 GB free, 3 GB needed", "disk"], ["engine_disk_full: the disk has no room for the engine", "disk"],
			["engine_download_failed: registry.npmjs.org: ConnectionRefused", "offline"], ["download_failed: github.com: stalled: nothing arrived for 30 s", "offline"],
			["engine_command_timeout: Resolving dependencies", "offline"], ["engine_hash_mismatch:x", "blocked"], ["engine_smoke_exit:1", "blocked"],
			["git_does_not_run", "blocked"], ["engine_pin_invalid:capabilities", "other"]] as const;
		let at = 0;
		const { page, installSettled } = bare(m, box, { consent: null, licenseNeeded: false, git: true, install: async ({ onPhase }) => {
			onPhase("git");
			throw new Error(errors[at]![0]);
		} });
		await closing(page, async () => {
			const client = await openPage(page.url);
			const first = await json(client.post("/api/setup/language", { lang: "en" }));
			deepStrictEqual([first.git, first.problem], [true, null]);
			for (const [error, problem] of errors) {
				await client.post("/api/setup/install", {});
				await installSettled();
				const state = await json(client.get("/api/setup/state"));
				deepStrictEqual([state.error, state.problem], [error, problem]);
				at++;
			}
		});
		const other = bare(m, box, { consent: null, licenseNeeded: false }).page;
		await closing(other, async () => {
			const client = await openPage(other.url);
			strictEqual("git" in await json(client.get("/api/setup/state")), false);
		});
	}) },
	{ name: "improvement 1028: a start that failed leaves the page for another try, and the page knows the gateway's address", run: async (m) => withBox(async (box) => {
		const codes = [1, 0];
		const { page, installSettled } = bare(m, box, { consent: null, licenseNeeded: false, finish: async () => codes.shift()! });
		await closing(page, async () => {
			const client = await openPage(page.url);
			await client.post("/api/setup/language", { lang: "en" });
			await client.post("/api/setup/install", {});
			await installSettled();
			const failed = await json(client.post("/api/setup/start", {}));
			deepStrictEqual([failed.ok, failed.code], [false, 1]);
			const state = await json(client.get("/api/setup/state"));
			deepStrictEqual([state.step, state.url], ["start", "http://127.0.0.1:18200/setup"]);
			strictEqual((await json(client.post("/api/setup/start", {}))).ok, true);
			deepStrictEqual(await page.outcome, { kind: "finished", code: 0, lang: "en" });
		});
	}) },
	{ name: "improvement 1026: a page that nobody looks at any more ends by itself, but not while the engine installs", run: async (m) => withBox(async (box) => {
		const timers: { readonly expired: () => void; readonly ms: number; off: boolean }[] = [];
		const gate = Promise.withResolvers<void>();
		const { page, installSettled } = bare(m, box, { consent: null, licenseNeeded: false, install: async () => { await gate.promise; return "9.9.9-zgw"; },
			watch: (expired, ms) => {
				const timer = { expired, ms, off: false };
				timers.push(timer);
				return () => { timer.off = true; };
			} });
		await closing(page, async () => {
			deepStrictEqual(timers.map(({ ms, off }) => [ms, off]), [[m.server.IDLE_MS, false]]);
			const client = await openPage(page.url);
			await client.post("/api/setup/language", { lang: "en" });
			deepStrictEqual(timers.map(({ off }) => off), [true, true, false]);
			await client.post("/api/setup/install", {});
			timers.at(-1)!.expired();
			strictEqual((await json(client.get("/api/setup/state"))).step, "install");
			gate.resolve();
			await installSettled();
			strictEqual((await json(client.get("/api/setup/state"))).step, "start");
			timers.at(-1)!.expired();
			strictEqual((await page.outcome).kind, "stopped");
		});
		strictEqual(timers.every(({ off }) => off), true);
	}) },
	{ name: "the engine install reports download, license, check and ready in order and an abort stops it before current moves", run: async (m) => {
		const f = installFixture();
		try {
			writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource());
			symlinkSync("previous", join(f.omo, "current"));
			const stopped = new AbortController();
			const halfway: string[] = [];
			await rejects(m.install.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000 }, signal: stopped.signal,
				onPhase: (phase) => { halfway.push(phase); if (phase === "check") stopped.abort(new Error("setup_stopped")); } }), /setup_stopped/);
			deepStrictEqual(halfway, ["download", "license", "check"]);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
			deepStrictEqual(readdirSync(f.omo).filter((name) => name.startsWith(".smoke-") || name.includes("-install-")), []);
			const phases: string[] = [];
			strictEqual(await m.install.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000 }, onPhase: (phase) => { phases.push(phase); } }), "1.0.0-zgw");
			deepStrictEqual(phases, [...m.install.ENGINE_PHASES]);
			deepStrictEqual(phases, ["download", "license", "check", "ready"]);
			strictEqual(readlinkSync(join(f.omo, "current")), "1.0.0-zgw");
			const before = new AbortController();
			before.abort(new Error("setup_stopped"));
			await rejects(m.install.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, signal: before.signal }), /setup_stopped/);
			strictEqual(await m.install.bounded(Promise.resolve(7), 600_000, new AbortController().signal), 7);
			strictEqual(await m.install.bounded(Promise.resolve(8), 600_000), 8);
			await rejects(m.install.bounded(new Promise(() => {}), 600_000, before.signal), /setup_stopped/);
			const during = new AbortController();
			const waiting = m.install.bounded(new Promise(() => {}), 600_000, during.signal);
			during.abort(new Error("setup_stopped_during"));
			await rejects(waiting, /setup_stopped_during/);
			await rejects(m.install.bounded(new Promise(() => {}), 0), /engine_smoke_timeout/);
		} finally {
			f.clean();
		}
	} },
	{ name: "the page's license accept writes the same receipt as the terminal's y", run: async (m) => {
		const terminal = installFixture();
		const web = installFixture();
		try {
			for (const f of [terminal, web]) writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource());
			strictEqual(m.install.engineLicenseAccepted(terminal.home), false);
			await m.install.installEngine({ home: terminal.home, version: "1.0.0", patchDir: terminal.patches, acceptLicense: false, smoke: { timeoutMs: 5000 }, confirmLicense: async () => true });
			strictEqual(m.install.engineLicenseAccepted(terminal.home), true);
			const box = sandbox({});
			try {
				const { page, installSettled } = bare(m, box, { home: web.home, consent: null, saveLicense: () => m.install.recordEngineLicense(web.home),
					install: async (request) => await m.install.installEngine({ home: web.home, version: "1.0.0", patchDir: web.patches, acceptLicense: request.acceptLicense,
						smoke: { timeoutMs: 5000 }, onPhase: request.onPhase, signal: request.signal }) });
				await closing(page, async () => {
					const client = await openPage(page.url);
					await client.post("/api/setup/language", { lang: "ko" });
					strictEqual(existsSync(join(web.home, "omo/LICENSE-ACCEPTED.json")), false);
					await client.post("/api/setup/license", { accept: true });
					strictEqual(existsSync(join(web.home, "omo/LICENSE-ACCEPTED.json")), true);
					await client.post("/api/setup/install", {});
					await installSettled();
					const state = await json(client.get("/api/setup/state"));
					deepStrictEqual([state.step, state.phase, state.error], ["start", "ready", null]);
				});
			} finally {
				box.cleanup();
			}
			const receipt = (f: { home: string }) => readFileSync(join(f.home, "omo/LICENSE-ACCEPTED.json"), "utf8").replace(/"acceptedAt": "[^"]+"/, '"acceptedAt": "<time>"');
			strictEqual(receipt(web), receipt(terminal));
			strictEqual(m.install.engineLicenseAccepted(web.home), true);
			const file = join(web.home, "omo/LICENSE-ACCEPTED.json");
			const accepted = JSON.parse(readFileSync(file, "utf8")) as { license: string; sha256: string };
			for (const stale of [{ ...accepted, sha256: "0".repeat(64) }, { ...accepted, license: "Other License 2.0" }]) {
				writeFileSync(file, `${JSON.stringify(stale, null, 2)}\n`);
				strictEqual(m.install.engineLicenseAccepted(web.home), false, JSON.stringify(stale));
			}
		} finally {
			terminal.clean();
			web.clean();
		}
	} },
	{ name: "interactive npm setup asks nothing in the terminal: the page takes consent, license and install, then setup starts and exits 0", run: async (m) => withBox(async (box) => {
		let url = "";
		const result = await withPage(m.server, box.npm, (deps) => m.setup.runSetup(PAGE, deps), async (run) => {
			url = run.page.url;
			const state = await json(run.client.get("/api/setup/state"));
			deepStrictEqual([state.step, state.lang, (state.consent as { version: number }).version, state.license === null], ["language", "ko", 1, false]);
			const done = await completePage(run, "en");
			deepStrictEqual(done, { ok: true, code: 0, url: "http://127.0.0.1:18200/setup" });
		});
		strictEqual(result, 0);
		deepStrictEqual(box.calls.prompts, []);
		strictEqual(box.calls.start, 1);
		deepStrictEqual(box.calls.engine, [{ acceptLicense: true, engineOnly: false, asked: false }]);
		strictEqual(readFileSync(join(box.home, "language"), "utf8"), "en\n");
		strictEqual(readFileSync(join(box.home, "consent.json"), "utf8"), `${JSON.stringify(m.consent.newRecord(NOTICE, "9.9.9-test", NOW), null, 2)}\n`);
		const out = box.out.join("");
		ok(out.includes(m.messages.message("ko", "pageOpen", { url })), out);
		ok(out.includes(m.messages.message("en", "setupLogin", { url: "http://127.0.0.1:18200/setup" })));
		ok(!/omo \d|global omo|전역 omo/i.test(out), out);
		deepStrictEqual(box.calls.opened, []);
	}) },
	{ name: "a checkout install shows no consent step; an npm install shows it", run: async (m) => withBox(async (box) => {
		const checkout = { ...box.deps, notice: () => { throw new Error("notice_must_not_load"); } };
		strictEqual(await withPage(m.server, checkout, (deps) => m.setup.runSetup(PAGE, deps), async (run) => {
			strictEqual((await json(run.client.get("/api/setup/state"))).consent, null);
			await completePage(run);
		}), 0);
		strictEqual(existsSync(join(box.home, "consent.json")), false);
	}) },
	{ name: "a decline on the page exits 3 and leaves no install home; a refused license exits 1", run: async (m) => {
		for (const [path, input, code, error] of [["/api/setup/consent", { answer: "아니요" }, 3, "consentDeclined"], ["/api/setup/license", { accept: false }, 1, "pageLicenseDeclined"]] as const) {
			await withBox(async (box) => {
				strictEqual(await withPage(m.server, box.npm, (deps) => m.setup.runSetup(PAGE, deps), async (run) => {
					await run.client.post("/api/setup/language", { lang: "en" });
					if (path === "/api/setup/license") await run.client.post("/api/setup/consent", { answer: "동의" });
					await run.client.post(path, input);
				}), code);
				ok(box.err.join("").includes(m.messages.message("en", error).trim()), box.err.join(""));
				strictEqual(existsSync(box.home), code !== 3);
				deepStrictEqual([box.calls.engine.length, box.calls.start], [0, 0]);
				strictEqual(existsSync(m.server.setupLockFile(box.root, box.home)), false);
			});
		}
	} },
	{ name: "SIGINT during the install aborts it, removes .smoke-* and *-install-* under <home>/omo, closes the page and exits 130", run: async (m) => withBox(async (box) => {
		const started = Promise.withResolvers<void>();
		let aborted = false;
		const deps: SetupModule.SetupDeps = { ...box.deps, installEngine: (request) => new Promise<string>((_, reject) => {
			for (const name of [".smoke-abc", ".1.0.0-install-def", "1.0.0"]) mkdirSync(join(request.home, "omo", name), { recursive: true });
			request.signal!.addEventListener("abort", () => { aborted = true; reject(request.signal!.reason); }, { once: true });
			started.resolve();
		}) };
		let url = "";
		strictEqual(await withPage(m.server, deps, (inner) => m.setup.runSetup(PAGE, inner), async (run) => {
			url = run.page.url;
			await run.client.post("/api/setup/language", { lang: "en" });
			await run.client.post("/api/setup/license", { accept: true });
			await run.client.post("/api/setup/install", {});
			await started.promise;
			strictEqual(box.calls.interrupts.length, 1);
			box.calls.interrupts[0]!();
		}), 130);
		strictEqual(aborted, true);
		deepStrictEqual(readdirSync(join(box.home, "omo")).sort(), ["1.0.0", "LICENSE-ACCEPTED.json"]);
		ok(box.err.join("").includes(m.messages.message("en", "pageStopped", { steps: m.messages.message("en", "stepLicense") })), box.err.join(""));
		strictEqual(box.calls.interrupts.length, 0);
		await rejects(fetch(url));
		strictEqual(box.calls.start, 0);
	}) },
	{ name: "a home with valid consent, license and the pinned engine skips the page and opens the gateway /setup page", run: async (m) => withBox(async (box) => {
		strictEqual(await withPage(m.server, box.deps, (deps) => m.setup.runSetup({ ...PAGE, noOpen: false }, deps), async (run) => { await completePage(run); }), 0);
		box.out.length = 0;
		const opened: string[] = [];
		strictEqual(await m.setup.runSetup({ ...PAGE, noOpen: false }, { ...box.deps, onboarding: () => { throw new Error("page_must_not_start"); }, openUrl: async (url) => { opened.push(url); return true; } }), 0);
		deepStrictEqual(opened, ["http://127.0.0.1:18200/setup"]);
		strictEqual(box.calls.start, 2);
		ok(box.out.includes(m.messages.message("ko", "setupPage", { url: "http://127.0.0.1:18200/setup" })));
		rmSync(join(box.home, "omo", "current"), { recursive: true, force: true });
		strictEqual(await withPage(m.server, box.deps, (deps) => m.setup.runSetup(PAGE, deps), async (run) => {
			const state = await json(run.client.post("/api/setup/language", { lang: "ko" }));
			deepStrictEqual([state.step, state.consent, state.license], ["install", null, null]);
			await completePage(run);
		}), 0);
	}) },
	{ name: "--no-open prints the address only; SSH_CONNECTION or a failed open adds the ssh -L and --non-interactive hint", run: async (m) => {
		for (const [noOpen, env, openResult, opens, hint] of [[true, {}, true, 0, false], [false, {}, true, 1, false], [false, {}, false, 1, true],
			[true, { SSH_CONNECTION: "192.0.2.1 50000 192.0.2.2 22" }, true, 0, true]] as const) {
			await withBox(async (box) => {
				const opened: string[] = [];
				let port = 0;
				const deps = { ...box.deps, env: { ...box.deps.env, ...env }, openUrl: async (url: string) => { opened.push(url); return openResult; } };
				strictEqual(await withPage(m.server, deps, (inner) => m.setup.runSetup({ ...PAGE, noOpen }, inner), async (run) => {
					port = run.page.port;
					strictEqual(opened.length, opens);
					if (opens === 1) strictEqual(opened[0], run.page.url);
					await completePage(run);
				}), 0);
				const out = box.out.join("");
				strictEqual(out.includes(`ssh -L ${port}:127.0.0.1:${port}`), hint, out);
				strictEqual(out.includes("--non-interactive"), hint);
			});
		}
	} },
	{ name: "--non-interactive never constructs the page, keeps the Engine line, prints the /setup URL and installs no global omo", run: async (m) => {
		for (const lang of ["en", "ko"] as const) await withBox(async (box) => {
			const deps = { ...box.deps, onboarding: () => { throw new Error("page_must_not_start"); }, openUrl: async () => { throw new Error("must_not_open"); } };
			strictEqual(await m.setup.runSetup({ ...BASE, lang, access: "lan" }, deps), 0);
			const out = box.out.join("");
			ok(/^(엔진|Engine):/m.test(out), out);
			ok(out.includes(m.messages.message(lang, "setupLogin", { url: "http://127.0.0.1:18200/setup" })));
			ok(!out.includes("/login"));
			ok(!/global omo|전역 omo/i.test(out));
			deepStrictEqual([box.calls.prompts, box.calls.interrupts], [[], []]);
		});
		await withBox(async (box) => {
			strictEqual(await m.setup.runSetup({ ...BASE, engineOnly: true }, { ...box.deps, onboarding: () => { throw new Error("page_must_not_start"); } }), 0);
			strictEqual(box.calls.engine.length, 1);
		});
	} },
	{ name: "doctor points a home without accounts to the gateway /setup page and keeps the pinned launcher as the terminal alternative", run: async (m) => {
		const system = doctorSystem(m.launchd, { deps: { doctorApi: async () => ({ devices: { approved: 0 }, conversations: { turns: 0 }, providers: 0 }) } });
		const ctx = context({ HOME: "/u", ZIGMINI_HOME: "/z", ZGW_PORT: "18200" });
		const report = await m.doctor.collect(system.deps, ctx);
		const item = report.items.find((entry) => entry.id === "accounts");
		strictEqual(item?.status, "warn");
		strictEqual(item?.detail, m.messages.message("ko", "accountsMissing", { url: "http://127.0.0.1:18200/setup", hint: m.setup.loginHint("/u/.omo/agent", "/z", ctx.bunPath, ctx.env, "ko") }));
		ok(item!.detail.includes("/z/omo/current/node_modules/.bin/omo"));
		const signed = await m.doctor.collect(doctorSystem(m.launchd).deps, ctx);
		strictEqual(signed.items.some((entry) => entry.id === "accounts"), false);
	} },
];

function specOf(m: Modules, box: Sandbox): ServerModule.OnboardingSpec {
	return {
		home: box.home, lang: "ko", consent: null, licenseNeeded: false, webUrl: "http://127.0.0.1:18200/setup", languageKnown: false, saveLanguage: () => {}, saveLicense: () => {},
		licenseSummary: () => "", licenseText: () => "", install: async () => "", finish: async () => 0,
		randomToken: () => "r".repeat(64), lock: { dir: box.root, pid: process.pid, alive: pidAlive },
	};
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/onboarding-server.ts", anchor: "export function setupLockFile(" },
	{ file: "src/cli/onboarding-server.ts", anchor: "function readLock(" },
	{ file: "src/cli/onboarding-server.ts", anchor: "export function runningPage(" },
	{ file: "src/cli/onboarding-server.ts", anchor: "export async function askPage(" },
	{ file: "src/cli/onboarding-server.ts", anchor: "export function acquireSetupLock(" },
	{ file: "src/cli/onboarding-server.ts", anchor: "export async function removeInstallLeftovers(" },
	{ file: "src/cli/onboarding-server.ts", anchor: "function cookieValue(" },
	{ file: "src/cli/onboarding-server.ts", anchor: "export function startOnboarding(" },
	{ file: "src/cli/setup-problem.ts", anchor: "export function problemOf(" },
	{ file: "src/cli/setup.ts", anchor: "export function setupPageUrl(" },
	{ file: "src/cli/setup.ts", anchor: "function accountStep(" },
	{ file: "src/cli/setup.ts", anchor: "async function showPage(" },
	{ file: "src/cli/setup.ts", anchor: "async function browserSetup(" },
	{ file: "src/cli/setup.ts", anchor: "if (!options.nonInteractive && !options.engineOnly) return await browserSetup", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "export function engineLicenseAccepted(" },
	{ file: "src/engine/install.ts", anchor: "async function bounded<T>(" },
	{ file: "src/engine/install.ts", anchor: "const omoDir = join(resolve(options.home), \"omo\");", lines: 22 },
	{ file: "src/engine/install.ts", anchor: "options.onPhase?.(\"ready\");", lines: 1 },
	{ file: "src/cli/doctor.ts", anchor: "if (counts !== null && counts.providers === 0) {", lines: 4 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	server: await import(join(src, "cli/onboarding-server.ts")),
	setup: await import(join(src, "cli/setup.ts")),
	consent: await import(join(src, "consent/consent.ts")),
	install: await import(join(src, "engine/install.ts")),
	messages: await import(join(src, "cli/messages.ts")),
	doctor: await import(join(src, "cli/doctor.ts")),
	launchd: await import(join(src, "cli/launchd.ts")),
});
