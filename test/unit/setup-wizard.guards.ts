import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as Setup from "../../src/cli/setup.ts";
import type * as Messages from "../../src/cli/messages.ts";
import type * as Pair from "../../src/cli/pair.ts";
import type * as Launchd from "../../src/cli/launchd.ts";
import type * as Access from "../../src/cli/access.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { withSandbox } from "./cli-setup.guards.ts";
import { context, fakeSystem, READY } from "./cli-launchd.guards.ts";
import { completePage, withPage } from "./onboarding-server.guards.ts";
import type * as Server from "../../src/cli/onboarding-server.ts";

export interface Modules {
	readonly setup: typeof Setup;
	readonly messages: typeof Messages;
	readonly pair: typeof Pair;
	readonly launchd: typeof Launchd;
	readonly access: typeof Access;
	readonly server: typeof Server;
}
const AUTO = { nonInteractive: true, acceptLicense: true, engineOnly: false } as const;
const PAGE = { ...AUTO, nonInteractive: false, noOpen: true } as const;
const GLOBAL_OMO = /global omo|전역 omo/i;

// All these cases run both normally and against mutated source copies.
export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "language flag accepts exactly en and ko and rejects missing or unsupported values", run: ({ setup }) => {
		for (const lang of ["en", "ko"] as const) deepStrictEqual(setup.parseSetupArgs(["--lang", lang]), { ...AUTO, nonInteractive: false, acceptLicense: false, lang });
		for (const args of [["--lang"], ["--lang", ""], ["--lang", "fr"], ["--lang", "--access"], ["--lang", "en\nko"]]) strictEqual(typeof setup.parseSetupArgs(args), "string");
	} },
	{ name: "language fallback respects locale priority and invalid saved values", run: async ({ messages: m }) => {
		await withSandbox({}, (box) => {
			strictEqual(m.resolveLanguage(box.home, {}), "en");
			strictEqual(m.resolveLanguage(box.home, { LANG: "ko_KR.UTF-8" }), "ko");
			strictEqual(m.resolveLanguage(box.home, { LANG: "en_US", LC_MESSAGES: "ko" }), "ko");
			strictEqual(m.resolveLanguage(box.home, { LANG: "ko", LC_MESSAGES: "ko", LC_ALL: "en_US" }), "en");
			strictEqual(m.resolveLanguage(box.home, { LANG: "en", LC_ALL: "KO_KR" }), "ko");
			strictEqual(m.resolveLanguage(box.home, { LANG: "en", LC_ALL: "", LC_MESSAGES: "ko" }), "ko");
			mkdirSync(box.home);
			writeFileSync(join(box.home, m.LANGUAGE_FILE), "fr\n");
			strictEqual(m.resolveLanguage(box.home, { LANG: "ko" }), "ko");
			m.saveLanguage(box.home, "en");
			strictEqual(m.resolveLanguage(box.home, { LC_ALL: "ko" }), "en");
			m.saveLanguage(box.home, "ko");
			strictEqual(m.resolveLanguage(box.home, { LANG: "en" }), "ko");
			strictEqual(m.isLanguage("en"), true);
			strictEqual(m.isLanguage("ko"), true);
			strictEqual(m.isLanguage("EN"), false);
			strictEqual(m.isLanguage(null), false);
		});
	} },
	{ name: "the setup page takes the language instead of a terminal question and setup saves either choice before the service start", run: async ({ setup, messages: m, server }) => {
		for (const lang of ["en", "ko"] as const) {
			await withSandbox({ answers: ["1", "2"] }, async (box) => {
				let started = false;
				const code = await withPage(server, { ...box.deps, start: async () => {
					strictEqual(readFileSync(join(box.home, m.LANGUAGE_FILE), "utf8"), `${lang}\n`);
					started = true;
					return 0;
				} }, (deps) => setup.runSetup(PAGE, deps), async (run) => { await completePage(run, lang); });
				strictEqual(code, 0);
				strictEqual(started, true);
				deepStrictEqual(box.calls.prompts, []);
				ok(box.out.includes(m.message(lang, "home", { path: box.home })));
				ok(!box.out.join("").includes("\x1b[30;107m"));
			});
		}
	} },
	{ name: "--lang sets the page's first language and a later automatic run reuses the saved choice", run: async ({ setup, messages: m, server }) => {
		await withSandbox({}, async (box) => {
			strictEqual(await withPage(server, box.deps, (deps) => setup.runSetup({ ...PAGE, lang: "en" }, deps), async (run) => {
				const state = await (await run.client.get("/api/setup/state")).json() as { lang: string };
				strictEqual(state.lang, "en");
				await completePage(run, "en");
			}), 0);
			box.out.length = 0;
			strictEqual(await setup.runSetup(AUTO, box.deps), 0);
			ok(box.out.includes(m.message("en", "home", { path: box.home })));
			deepStrictEqual(box.calls.prompts, []);
		});
	} },
	{ name: "interactive --engine-only keeps the terminal language question: a wrong answer asks again, Enter or EOF keeps the fallback", run: async ({ setup, messages: m }) => {
		const ENGINE = { ...AUTO, nonInteractive: false, engineOnly: true };
		await withSandbox({ answers: ["bad", "1"] }, async (box) => {
			strictEqual(await setup.runSetup(ENGINE, box.deps), 0);
			deepStrictEqual(box.calls.prompts, [m.LANGUAGE_QUESTION, m.LANGUAGE_QUESTION]);
			deepStrictEqual(box.err, [m.message("ko", "chooseLanguage")]);
			strictEqual(m.resolveLanguage(box.home, {}), "en");
		});
		for (const answer of ["", null]) await withSandbox({ answers: [answer] }, async (box) => {
			strictEqual(await setup.runSetup(ENGINE, box.deps), 0);
			strictEqual(m.resolveLanguage(box.home, {}), "ko");
		});
	} },
	{ name: "no setup mode installs or reports a global omo (D4)", run: async ({ setup, server }) => {
		await withSandbox({}, async (box) => {
			const bunInstall = join(box.root, "global bun");
			mkdirSync(join(bunInstall, "bin"), { recursive: true });
			const deps = { ...box.deps, env: { ...box.deps.env, BUN_INSTALL: bunInstall } };
			strictEqual(await withPage(server, deps, (inner) => setup.runSetup(PAGE, inner), async (run) => { await completePage(run); }), 0);
			strictEqual(await setup.runSetup({ ...AUTO, lang: "en" }, deps), 0);
			strictEqual(await setup.runSetup({ ...AUTO, engineOnly: true }, deps), 0);
			deepStrictEqual(readdirSync(join(bunInstall, "bin")), []);
			ok(!GLOBAL_OMO.test(box.out.join("") + box.err.join("")));
			ok(!("globalOmoVersion" in box.deps) && !("installGlobalOmo" in box.deps));
		});
	} },
	{ name: "logged-in accounts print the provider count once and no login line", run: async ({ setup, messages: m }) => {
		await withSandbox({}, async (box) => {
			let checks = 0;
			strictEqual(await setup.runSetup({ ...AUTO, lang: "en" }, { ...box.deps, providerCount: () => { checks++; return 1; } }), 0);
			strictEqual(checks, 1);
			deepStrictEqual(box.calls.prompts, []);
			ok(box.out.includes(m.message("en", "providers", { count: 1 })));
			ok(!box.out.join("").includes("/login"));
			ok(!box.out.join("").includes("/setup"));
		});
	} },
	{ name: "without an account setup checks once, points to the gateway /setup page and never waits, in either language and either path", run: async ({ setup, messages: m, server }) => {
		for (const lang of ["en", "ko"] as const) for (const page of [false, true]) await withSandbox({ answers: ["s", "", null] }, async (box) => {
			let checks = 0;
			const deps = { ...box.deps, providerCount: () => { checks++; return 0; } };
			const code = page
				? await withPage(server, deps, (inner) => setup.runSetup({ ...PAGE, lang }, inner), async (run) => { await completePage(run, lang); })
				: await setup.runSetup({ ...AUTO, lang }, deps);
			strictEqual(code, 0);
			strictEqual(checks, 1);
			deepStrictEqual(box.calls.prompts, []);
			ok(box.out.includes(m.message(lang, "loginBlock", { hint: m.message(lang, "setupLogin", { url: "http://127.0.0.1:18200/setup" }) })));
			strictEqual(box.calls.start, 1);
		});
	} },
	{ name: "non-interactive setup prints the same /setup address for the shared and the dedicated agent folder", run: async ({ setup, messages: m }) => {
		await withSandbox({}, async (box) => {
			for (const dedicated of [false, true]) {
				box.out.length = 0;
				strictEqual(await setup.runSetup({ ...AUTO, lang: "en", ...(dedicated ? { agentDir: box.agent } : {}) }, box.deps), 0);
				ok(box.out.join("").includes(m.message("en", "setupLogin", { url: setup.setupPageUrl(18200) })));
				ok(!box.out.join("").includes("OMO_CODING_AGENT_DIR"));
			}
			deepStrictEqual(box.calls.prompts, []);
		});
	} },
	{ name: "the terminal login hint (doctor's alternative) uses the pinned launcher or ZGW_OMO_BIN with the agent folder", run: async ({ setup, messages: m }) => {
		await withSandbox({}, (box) => {
			const hint = setup.loginHint(box.agent, box.home, box.deps.bunPath, {}, "en");
			ok(hint.startsWith(m.message("en", "loginHint", { command: "" }).split("``")[0]!), hint);
			ok(hint.includes(`OMO_CODING_AGENT_DIR=${box.agent}`));
			ok(hint.includes(join(box.home, "omo/current/node_modules/.bin/omo")));
			ok(setup.loginHint(box.agent, box.home, box.deps.bunPath, { ZGW_OMO_BIN: "/cand/omo" }, "en").includes(" /cand/omo`"));
		});
	} },
	{ name: "setup never draws QR and puts missing-access guidance before web settings in either language", run: async ({ setup, messages: m }) => {
		for (const lang of ["en", "ko"] as const) await withSandbox({}, async (box) => {
			const web = m.message(lang, "webQrGuide", { port: box.deps.paths.ports.web });
			const access = `${m.message(lang, "setupAccessGuidance")}\n`;
			strictEqual(await setup.runSetup({ ...AUTO, lang }, box.deps), 0);
			deepStrictEqual(box.out.slice(-2), [access, web]);
			ok(!box.out.join("").includes("\x1b[30;107m"));
			box.out.length = 0;
			strictEqual(await setup.runSetup({ ...AUTO, access: "lan", lang }, box.deps), 0);
			strictEqual(box.out.at(-1), web);
			ok(!box.out.includes(access));
			ok(!box.out.join("").includes("\x1b[30;107m"));
			box.out.length = 0;
			strictEqual(await setup.runSetup(AUTO, box.deps), 0);
			strictEqual(box.out.at(-1), web);
			ok(!box.out.includes(access));
		});
	} },
	{ name: "pair maps unknown access to setup guidance rather than Wi-Fi advice", run: async ({ pair, messages: m }) => {
		for (const lang of ["en", "ko"] as const) for (const apk of [false, true]) {
			const errors: string[] = [];
			strictEqual(await pair.pairCommand({ lang, fetch: async () => ({ status: 503, json: async () => ({ error: "access_url_unknown" }) }), webPort: 8700, now: () => 0, out: () => { throw new Error("unexpected_qr"); }, err: (text) => { errors.push(text); } }, apk), 1);
			deepStrictEqual(errors, [`${m.message(lang, apk ? "apkFailed" : "pairFailed", { reason: m.message(lang, "accessGuidance") })}\n`]);
		}
	} },
	{ name: "pair says in the gateway's own words why the encrypted port is closed", run: async ({ pair, messages: m }) => {
		for (const lang of ["en", "ko"] as const) {
			const errors: string[] = [];
			const reason = "port 8702 is in use";
			strictEqual(await pair.pairCommand({ lang, fetch: async () => ({ status: 503, json: async () => ({ error: "encrypted_port_unavailable", message: reason }) }), webPort: 8700, now: () => 0, out: () => { throw new Error("unexpected_qr"); }, err: (text) => { errors.push(text); } }), 1);
			deepStrictEqual(errors, [`${m.message(lang, "pairFailed", { reason })}\n`]);
		}
	} },
	{ name: "Wi-Fi guidance appears only for a LAN choice without a private address", run: async ({ access, messages: m }) => {
		await withSandbox({ lanIp: null }, (box) => {
			deepStrictEqual(access.resolveAccess("lan", undefined, 8701, box.deps, "en"), { ok: false, message: m.message("en", "lanMissing") });
			deepStrictEqual(access.resolveAccess("tailscale", undefined, 8701, box.deps, "en"), { ok: false, message: m.message("en", "tailscaleGuide") });
		});
	} },
	{ name: "no health gives launchd state and only the final gateway log line at ten second intervals", run: async ({ launchd, messages: m }) => {
		const ctx = context({ HOME: "/u", ZIGMINI_HOME: "/z", LANG: "en" });
		const fake = fakeSystem({ loaded: { "com.zigmini.gateway": 42 }, files: { "/z/logs/gateway.log": "earlier\nlast failure\n\n" }, health: (_call, now) => now >= 21_000 ? READY : null });
		const seen: { at: number; text: string }[] = [];
		strictEqual(await launchd.waitReady({ ...fake.deps, out: (text) => { seen.push({ at: fake.deps.now(), text }); } }, ctx), true);
		deepStrictEqual(seen.map(({ at }) => at), [10_000, 10_000, 20_000, 20_000]);
		strictEqual(seen[0]?.text, m.message("en", "launchState", { state: m.message("en", "running"), pid: 42, exit: "0" }));
		strictEqual(seen[1]?.text, m.message("en", "logLine", { service: "gateway", line: "last failure" }));
	} },
	{ name: "persistent disconnection reports bridge log and engine repair without claiming a root cause", run: async ({ launchd, messages: m }) => {
		const ctx = context({ HOME: "/u", ZIGMINI_HOME: "/z", LANG: "en" });
		const fake = fakeSystem({ files: { "/z/logs/bridge.log": "old\nbridge failure\n" }, health: (_call, now) => now >= 11_000 ? READY : { status: 200, omo: "disconnected", voice: "off" } });
		strictEqual(await launchd.waitReady(fake.deps, ctx), true);
		strictEqual(fake.stdout, m.message("en", "logLine", { service: "bridge", line: "bridge failure" }) + m.message("en", "engineRepair"));
	} },
	{ name: "missing and stopped launchd jobs report absent pid and reuse saved language for empty logs", run: async ({ launchd, messages: m }) => {
		for (const loaded of [false, true]) {
			const ctx = context({ HOME: "/u", ZIGMINI_HOME: "/z", LANG: "en" });
			const fake = fakeSystem({ loaded: loaded ? { "com.zigmini.gateway": null } : {}, files: { "/z/language": "ko\n" }, health: (_call, now) => now >= 11_000 ? READY : null });
			strictEqual(await launchd.waitReady(fake.deps, ctx), true);
			strictEqual(fake.stdout, m.message("ko", "launchState", { state: m.message("ko", loaded ? "stopped" : "unloaded"), pid: "-", exit: loaded ? "78: EX_CONFIG" : "?" })
				+ m.message("ko", "logLine", { service: "gateway", line: m.message("ko", "noLog") }));
		}
	} },
	{ name: "a brief disconnection resets the persistence interval and produces no engine repair hint", run: async ({ launchd }) => {
		const fake = fakeSystem({ health: (_call, now) => now >= 12_000 ? READY : { status: 200, omo: now === 9_000 ? "starting" : "disconnected", voice: "off" } });
		strictEqual(await launchd.waitReady(fake.deps, context()), true);
		strictEqual(fake.stdout, "");
	} },
	{ name: "thirty second progress distinguishes missing health from a responding gateway", run: async ({ launchd, messages: m }) => {
		for (const health of [null, { status: 200, omo: "starting", voice: "off" }]) {
			const fake = fakeSystem({ health: (_call, now) => now >= 31_000 ? READY : health });
			const seen: { at: number; text: string }[] = [];
			const ctx = context({ HOME: "/u", ZIGMINI_HOME: "/z", LANG: "en" });
			strictEqual(await launchd.waitReady({ ...fake.deps, out: (text) => { seen.push({ at: fake.deps.now(), text }); } }, ctx), true);
			const expected = m.message("en", "readyProgress", { seconds: 30, health: health === null ? m.message("en", "noHealth") : "HTTP 200, omo=starting" });
			deepStrictEqual(seen.filter(({ text }) => text === expected), [{ at: 30_000, text: expected }]);
		}
	} },
	{ name: "the bilingual table has both languages and identical placeholder sets for every key", run: ({ messages: m }) => {
		const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
		for (const [key, entry] of Object.entries(m.MESSAGES)) {
			ok(entry.en.length > 0, key);
			ok(entry.ko.length > 0, key);
			deepStrictEqual(placeholders(entry.en), placeholders(entry.ko), key);
		}
		strictEqual(m.message("en", "home", { path: "{port}" }), m.MESSAGES.home.en.replace("{path}", "{port}"));
		strictEqual(m.localize(`\n${m.MESSAGES.permissionNotice.ko}\n\n`, "en"), `\n${m.MESSAGES.permissionNotice.en}\n\n`);
		strictEqual(m.localize(m.message("ko", "engineSummary", { path: "/license" }), "en"), m.message("en", "engineSummary", { path: "/license" }));
		strictEqual(m.localize(m.MESSAGES.consentQuestion.ko, "en"), m.MESSAGES.consentQuestion.en);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/messages.ts", anchor: "export function isLanguage(" },
	{ file: "src/cli/messages.ts", anchor: "export function resolveLanguage(" },
	{ file: "src/cli/setup.ts", anchor: "function accountStep(" },
	{ file: "src/cli/setup.ts", anchor: "if (!options.nonInteractive && options.engineOnly && options.lang === undefined) {", lines: 1 },
	{ file: "src/cli/setup.ts", anchor: "function phoneStep(" },
	{ file: "src/cli/launchd.ts", anchor: "let diagnose = started", lines: 1 },
	{ file: "src/cli/launchd.ts", anchor: 'if (health?.omo === "disconnected")', lines: 2 },
	{ file: "src/cli/launchd.ts", anchor: "if (now >= diagnose)", lines: 15 },
	{ file: "src/cli/pair.ts", anchor: "function failureReason(" },
];

export const load = async (src: string): Promise<Modules> => ({
	setup: await import(join(src, "cli/setup.ts")),
	messages: await import(join(src, "cli/messages.ts")),
	pair: await import(join(src, "cli/pair.ts")),
	launchd: await import(join(src, "cli/launchd.ts")),
	access: await import(join(src, "cli/access.ts")),
	server: await import(join(src, "cli/onboarding-server.ts")),
});
