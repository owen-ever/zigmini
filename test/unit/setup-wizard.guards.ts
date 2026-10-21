import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as Setup from "../../src/cli/setup.ts";
import type * as Messages from "../../src/cli/messages.ts";
import type * as Pair from "../../src/cli/pair.ts";
import type * as Launchd from "../../src/cli/launchd.ts";
import type * as Access from "../../src/cli/access.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { withSandbox } from "./cli-setup.guards.ts";
import { context, fakeSystem, READY } from "./cli-launchd.guards.ts";

export interface Modules {
	readonly setup: typeof Setup;
	readonly messages: typeof Messages;
	readonly pair: typeof Pair;
	readonly launchd: typeof Launchd;
	readonly access: typeof Access;
}
const AUTO = { nonInteractive: true, acceptLicense: true, engineOnly: false } as const;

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
	{ name: "interactive setup asks language first and persists either selection before service start", run: async ({ setup, messages: m }) => {
		for (const [answer, lang] of [["1", "en"], ["2", "ko"]] as const) {
			await withSandbox({ answers: [answer, "s", "", ""] }, async (box) => {
				let started = false;
				const code = await setup.runSetup({ ...AUTO, nonInteractive: false }, { ...box.deps, start: async () => {
					strictEqual(readFileSync(join(box.home, m.LANGUAGE_FILE), "utf8"), `${lang}\n`);
					started = true;
					return 0;
				} });
				strictEqual(code, 0);
				strictEqual(started, true);
				strictEqual(box.calls.prompts[0], m.LANGUAGE_QUESTION);
				strictEqual(box.calls.prompts[1], m.message(lang, "loginWait"));
				ok(box.out.includes(m.message(lang, "home", { path: box.home })));
				ok(!box.out.join("").includes("\x1b[30;107m"));
			});
		}
	} },
	{ name: "an explicit language bypasses the language question and a later automatic run reuses it", run: async ({ setup, messages: m }) => {
		await withSandbox({ answers: ["s", "", ""] }, async (box) => {
			strictEqual(await setup.runSetup({ ...AUTO, nonInteractive: false, lang: "en" }, box.deps), 0);
			ok(!box.calls.prompts.includes(m.LANGUAGE_QUESTION));
			box.out.length = 0;
			box.calls.prompts.length = 0;
			strictEqual(await setup.runSetup(AUTO, box.deps), 0);
			ok(box.out.includes(m.message("en", "home", { path: box.home })));
			deepStrictEqual(box.calls.prompts, []);
		});
	} },
	{ name: "invalid language answers retry and Enter or EOF keeps the selected fallback", run: async ({ setup, messages: m }) => {
		await withSandbox({ answers: ["bad", "1", "s", "", ""] }, async (box) => {
			strictEqual(await setup.runSetup({ ...AUTO, nonInteractive: false }, box.deps), 0);
			deepStrictEqual(box.calls.prompts.slice(0, 2), [m.LANGUAGE_QUESTION, m.LANGUAGE_QUESTION]);
			deepStrictEqual(box.err, [m.message("ko", "chooseLanguage")]);
		});
		for (const answer of ["", null]) await withSandbox({ answers: [answer] }, async (box) => {
			strictEqual(await setup.runSetup({ ...AUTO, nonInteractive: false }, { ...box.deps, providerCount: () => 1 }), 0);
			strictEqual(m.resolveLanguage(box.home, {}), "ko");
		});
	} },
	{ name: "a missing global OMO installs the stock pin after the engine and before Notion and access", run: async ({ setup }) => {
		await withSandbox({ answers: ["s", "", ""] }, async (box) => {
			const events: string[] = [];
			const version = setup.stockOmoVersion();
			strictEqual(setup.stockOmoVersion("5.1.35-zgw.4"), "5.1.35");
			strictEqual(setup.stockOmoVersion("5.1.35-zgw"), "5.1.35");
			strictEqual(setup.stockOmoVersion("5.1.35"), "5.1.35");
			strictEqual(await setup.runSetup({ ...AUTO, nonInteractive: false, lang: "en" }, {
				...box.deps,
				installEngine: async (request) => { events.push("engine"); return box.deps.installEngine(request); },
				globalOmoVersion: async () => null,
				installGlobalOmo: async (target) => { strictEqual(target, version); events.push("global"); },
				prompt: async (question) => { events.push(question); return box.deps.prompt(question); },
				start: async () => { events.push("start"); return 0; },
			}), 0);
			strictEqual(events[0], "engine");
			strictEqual(events[1], "global");
			strictEqual(events.at(-1), "start");
			strictEqual(events.length, 6);
		});
	} },
	{ name: "the same global version skips installation and logged-in accounts skip the login prompt", run: async ({ setup, messages: m }) => {
		await withSandbox({}, async (box) => {
			let installs = 0;
			strictEqual(await setup.runSetup({ ...AUTO, lang: "en" }, { ...box.deps, globalOmoVersion: async () => setup.stockOmoVersion(), installGlobalOmo: async () => { installs++; }, providerCount: () => 1 }), 0);
			strictEqual(installs, 0);
			deepStrictEqual(box.calls.prompts, []);
			ok(box.out.includes(m.message("en", "globalDone", { version: setup.stockOmoVersion() })));
			ok(box.out.includes(m.message("en", "providers", { count: 1 })));
			ok(!box.out.join("").includes("/login"));
		});
	} },
	{ name: "a different global version is replaced only after interactive y", run: async ({ setup, messages: m }) => {
		for (const [answer, count] of [["Y", 1], ["", 0], ["n", 0], [null, 0]] as const) {
			await withSandbox({ answers: [answer] }, async (box) => {
				const installs: string[] = [];
				const version = setup.stockOmoVersion();
				strictEqual(await setup.runSetup({ ...AUTO, nonInteractive: false, lang: "en" }, {
					...box.deps, globalOmoVersion: async () => "0.0.1", installGlobalOmo: async (v) => { installs.push(v); }, providerCount: () => 1,
				}), 0);
				strictEqual(installs.length, count);
				if (count) deepStrictEqual(installs, [version]);
				strictEqual(box.calls.prompts[0], m.message("en", "globalOverwrite", { current: "0.0.1", version }));
				if (!count) {
					ok(box.out.includes(m.message("en", "globalKeep", { current: "0.0.1", version })));
					ok(!box.out.includes(m.message("en", "globalDone", { version })));
				}
			});
		}
	} },
	{ name: "non-interactive setup never overwrites a different global OMO", run: async ({ setup, messages: m }) => {
		await withSandbox({}, async (box) => {
			let installs = 0;
			strictEqual(await setup.runSetup({ ...AUTO, lang: "en" }, { ...box.deps, globalOmoVersion: async () => "0.0.1", installGlobalOmo: async () => { installs++; } }), 0);
			strictEqual(installs, 0);
			deepStrictEqual(box.calls.prompts, []);
			ok(box.out.includes(m.message("en", "globalKeep", { current: "0.0.1", version: setup.stockOmoVersion() })));
		});
	} },
	{ name: "global install and probe failures retain setup and fall back to the pinned login command", run: async ({ setup, messages: m }) => {
		for (const probeFails of [false, true]) await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...AUTO, agentDir: box.agent, lang: "en" }, {
				...box.deps, globalOmoVersion: async () => { if (probeFails) throw new Error("probe_failed"); return null; },
				installGlobalOmo: async () => { throw new Error("install_failed"); },
			}), 0);
			ok(box.out.join("").includes(setup.loginHint(box.agent, box.home, box.deps.bunPath, box.deps.env, "en")));
			deepStrictEqual(box.err, [m.message("en", "globalFailed", { error: probeFails ? "probe_failed" : "install_failed" })]);
			strictEqual(box.calls.start, 1);
		});
	} },
	{ name: "Enter rechecks auth until one provider exists without advancing to Notion early", run: async ({ setup, messages: m }) => {
		await withSandbox({}, async (box) => {
			let checks = 0;
			let enters = 0;
			let notion = false;
			strictEqual(await setup.runSetup({ ...AUTO, nonInteractive: false, agentDir: box.agent, lang: "en" }, {
				...box.deps,
				providerCount: (agent) => { checks++; return box.deps.providerCount(agent); },
				prompt: async (question) => {
					if (question === m.message("en", "loginWait")) {
						enters++;
						strictEqual(notion, false);
						if (enters === 2) writeFileSync(join(box.agent, "auth.json"), '{"one":{}}');
						return "";
					}
					notion = true;
					return "";
				},
			}), 0);
			strictEqual(enters, 2);
			strictEqual(checks, 3);
			strictEqual(notion, true);
			ok(box.out.includes(m.message("en", "providers", { count: 1 })));
		});
	} },
	{ name: "s and EOF skip login with a warning in the selected language", run: async ({ setup, messages: m }) => {
		for (const lang of ["en", "ko"] as const) for (const answer of ["s", " S ", null]) await withSandbox({ answers: [answer] }, async (box) => {
			let checks = 0;
			strictEqual(await setup.runSetup({ ...AUTO, nonInteractive: false, lang }, { ...box.deps, providerCount: () => { checks++; return 0; } }), 0);
			strictEqual(checks, 1);
			ok(box.out.includes(m.message(lang, "loginWarning")));
			strictEqual(box.calls.start, 1);
		});
	} },
	{ name: "non-interactive login prints the simple command or the dedicated agent assignment without waiting", run: async ({ setup, messages: m }) => {
		await withSandbox({}, async (box) => {
			for (const dedicated of [false, true]) {
				strictEqual(await setup.runSetup({ ...AUTO, lang: "en", ...(dedicated ? { agentDir: box.agent } : {}) }, box.deps), 0);
				const command = dedicated ? `env OMO_CODING_AGENT_DIR=${box.agent} omo` : "omo";
				ok(box.out.join("").includes(m.message("en", "loginHint", { command })));
			}
			deepStrictEqual(box.calls.prompts, []);
			ok(!box.out.includes(m.message("en", "loginWarning")));
		});
	} },
	{ name: "the global probe and login hint use the same binary when another OMO precedes BUN_INSTALL on PATH", run: async ({ setup, messages: m }) => {
		await withSandbox({}, async (box) => {
			const bunInstall = join(box.root, "global bun");
			const bin = join(bunInstall, "bin/omo");
			mkdirSync(join(bunInstall, "bin"), { recursive: true });
			const script = `console.log(${JSON.stringify(`omo ${setup.stockOmoVersion()}`)});\n`;
			writeFileSync(bin, script, { mode: 0o700 });
			writeFileSync(join(box.root, "bin1/omo"), script, { mode: 0o700 });
			const env = { HOME: box.user, ZIGMINI_HOME: box.home, BUN_INSTALL: bunInstall, PATH: join(box.root, "bin1") };
			const system = setup.systemSetupDeps("0.0.0-test", env);
			strictEqual(await system.globalOmoVersion(), setup.stockOmoVersion());
			strictEqual(system.globalOmoCommand?.(), bin);
			strictEqual(await setup.runSetup({ ...AUTO, agentDir: box.agent, lang: "en" }, {
				...box.deps, globalOmoVersion: system.globalOmoVersion, globalOmoCommand: system.globalOmoCommand,
			}), 0);
			ok(box.out.join("").includes(m.message("en", "loginHint", { command: `env OMO_CODING_AGENT_DIR=${box.agent} '${bin}'` })));
			const matching = setup.systemSetupDeps("0.0.0-test", { ...env, PATH: join(bunInstall, "bin") });
			strictEqual(await matching.globalOmoVersion(), setup.stockOmoVersion());
			strictEqual(matching.globalOmoCommand?.(), "omo");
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
	{ file: "src/cli/setup.ts", anchor: "async function loginStep(" },
	{ file: "src/cli/setup.ts", anchor: "globalOmoCommand: () => globalBin", lines: 1 },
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
});
