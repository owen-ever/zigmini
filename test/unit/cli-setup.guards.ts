import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AccountsModule from "../../src/model-accounts.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { withBoundedLists } from "../fixtures/bounded-lists.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsPhone from "./windows-phone.guards.ts";
import * as windowsSetup from "./windows-setup.guards.ts";
import type { PingResult, TailscaleRun } from "../../src/cli/access.ts";
import { ENGINE_PHASES, engineLicenseAccepted, readEngineLicense, recordEngineLicense } from "../../src/engine/install.ts";
import { startOnboarding } from "../../src/cli/onboarding-server.ts";
import { providerCount } from "../../src/model-accounts.ts";
import { LANGUAGE_FILE, LANGUAGE_QUESTION, message } from "../../src/cli/messages.ts";

// Mutation guard tests for plan Todo 10 (src/cli/setup.ts, src/model-accounts.ts). They take the modules as parameters
// so the mutation run can execute them against a mutated copy of src/. The engine installer, launchd start and the
// terminal are fakes; the home folder is a real temp folder.

export interface Modules { readonly setup: typeof SetupModule; readonly accounts: typeof AccountsModule }
type Deps = SetupModule.SetupDeps;
type Options = SetupModule.SetupOptions;

export const MAC = { platform: "darwin", arch: "arm64", bunVersion: "1.4.2" } as const;
export const BASE: Options = { nonInteractive: true, acceptLicense: true, engineOnly: false, lang: "ko" };

export interface Sandbox {
	readonly root: string;
	readonly home: string;
	readonly user: string;
	readonly agent: string;
	readonly deps: Deps;
	readonly calls: {
		engine: { acceptLicense: boolean; engineOnly: boolean; asked: boolean }[]; start: number; prompts: string[]; pings: string[];
		opened: string[]; interrupts: (() => void)[];
	};
	readonly out: string[];
	readonly err: string[];
	cleanup(): void;
}

export interface SandboxOptions {
	readonly answers?: readonly (string | null)[];
	readonly startCode?: number;
	readonly engineError?: string;
	readonly platform?: Deps["platform"];
	readonly auth?: string;
	/** Private IPv4 of the fake default-route interface; null means no default route. */
	readonly lanIp?: string | null;
	readonly tailscale?: TailscaleRun;
	readonly ping?: PingResult;
}


export function sandbox(options: SandboxOptions = {}): Sandbox {
	const root = mkdtempSync(join(tmpdir(), "zgw-cli-setup-"));
	const home = join(root, "home");
	const user = join(root, "user");
	const agent = join(root, "agent");
	for (const dir of [user, agent, join(root, "bin1"), join(root, "bin2"), join(user, ".omo/bin")]) mkdirSync(dir, { recursive: true });
	if (options.auth !== undefined) writeFileSync(join(agent, "auth.json"), options.auth);
	const answers = [...(options.answers ?? [])];
	const calls: Sandbox["calls"] = { engine: [], start: 0, prompts: [], pings: [], opened: [], interrupts: [] };
	const lanIp = options.lanIp === undefined ? "192.168.1.20" : options.lanIp;
	const out: string[] = [];
	const err: string[] = [];
	let token = 0;
	const deps: Deps = {
		platform: options.platform ?? MAC,
		env: { HOME: user, LANG: "ko_KR.UTF-8", PATH: `${join(root, "bin1")}::${join(root, "nm/node_modules/x/.bin")}:${join(user, ".omo/bin")}:${join(root, "bin1")}:${join(root, "missing")}:${join(root, "bin2")}` },
		paths: runtimePaths({ ZIGMINI_HOME: home, HOME: user, ZGW_PORT: "18200" }, () => false),
		bunPath: join(root, "bun/bin/bun"),
		installEngine: async (request) => {
			let asked = false;
			// As the real installer: a receipt for the shipped license accepts without a flag or a question.
			if (!request.acceptLicense && !engineLicenseAccepted(request.home)) {
				asked = request.confirmLicense !== undefined;
				if (!asked || !await request.confirmLicense!("summary", "license")) {
					calls.engine.push({ acceptLicense: request.acceptLicense, engineOnly: request.engineOnly, asked });
					throw new Error("engine_license_declined");
				}
			}
			calls.engine.push({ acceptLicense: request.acceptLicense, engineOnly: request.engineOnly, asked });
			if (options.engineError) throw new Error(options.engineError);
			for (const phase of ENGINE_PHASES) request.onPhase?.(phase);
			const bin = join(request.home, "omo", "current", "node_modules", ".bin");
			mkdirSync(bin, { recursive: true });
			writeFileSync(join(bin, "omo"), "");
			// The real receipt, so a later setup sees the license as accepted (web onboarding todo 6 skips its page then).
			if (!request.engineOnly) recordEngineLicense(request.home);
			return "9.9.9-zgw";
		},
		gitReady: () => true,
		ensureGit: async () => {},
		freeBytes: () => 10_000_000_000,
		engineReady: (home) => existsSync(join(home, "omo", "current", "node_modules", ".bin", "omo")),
		onboarding: startOnboarding,
		openUrl: async (url) => { calls.opened.push(url); return true; },
		onInterrupt: (handler) => {
			calls.interrupts.push(handler);
			return () => { calls.interrupts.splice(calls.interrupts.indexOf(handler), 1); };
		},
		tempDir: root,
		providerCount,
		addShortcut: async () => null,
		start: async () => {
			calls.start++;
			return options.startCode ?? 0;
		},
		prompt: async (question) => {
			calls.prompts.push(question);
			return answers.length > 0 ? answers.shift()! : null;
		},
		network: {
			defaultInterface: () => lanIp === null ? null : "en0",
			interfaces: () => ({ en0: lanIp === null ? [] : [{ address: lanIp, family: "IPv4", internal: false, netmask: "255.255.255.0", mac: "xx:xx:xx:xx:xx:xx", cidr: null }] }),
		},
		tailscale: () => options.tailscale ?? null,
		ping: async (url) => {
			calls.pings.push(url);
			return options.ping ?? { ok: true };
		},
		isDir: (path) => existsSync(path) && statSync(path).isDirectory(),
		randomToken: () => `${"ab".repeat(31)}${String(++token).padStart(2, "0")}`,
		// The consent gate (Todo 38) has its own guards in consent.guards.ts; these setup guards run as a checkout.
		installKind: "checkout",
		notice: () => ({ version: 1, text: "notice" }),
		zigminiVersion: "0.0.0-test",
		now: () => new Date(0),
		out: (text) => { out.push(text); },
		err: (text) => { err.push(text); },
	};
	return { root, home, user, agent, deps, calls, out, err, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export async function withSandbox(options: SandboxOptions, body: (box: Sandbox) => Promise<void> | void): Promise<void> {
	const box = sandbox(options);
	try {
		await body(box);
	} finally {
		box.cleanup();
	}
}

const mode = (path: string) => statSync(path).mode & 0o777;

/**
 * A stdin stand-in for linePrompt. `send` hands the reader one chunk and resolves when the reader asks for the next
 * one, so the chunk has been taken in before the test goes on; `end` closes the input.
 */
function fakeInput() {
	const chunks: { readonly data: Uint8Array | null; readonly taken: () => void }[] = [];
	let feed: (() => void) | null = null;
	let delivered: (() => void) | null = null;
	const stream = new ReadableStream<Uint8Array>({
		async pull(controller) {
			const done = delivered;
			delivered = null;
			done?.();
			while (chunks.length === 0) await new Promise<void>((resolve) => { feed = resolve; });
			const { data, taken } = chunks.shift()!;
			if (data === null) {
				controller.close();
				taken();
			} else {
				delivered = taken;
				controller.enqueue(data);
			}
		},
	}, { highWaterMark: 0 });
	const push = (data: Uint8Array | null) => new Promise<void>((taken) => {
		chunks.push({ data, taken });
		const next = feed;
		feed = null;
		next?.();
	});
	return {
		stream,
		send: (data: string | Uint8Array) => push(typeof data === "string" ? new TextEncoder().encode(data) : data),
		end: () => push(null),
	};
}

export function treeHashes(dir: string, prefix = ""): Record<string, string> {
	const result: Record<string, string> = {};
	for (const name of readdirSync(dir).sort()) {
		const path = join(dir, name);
		const stat = statSync(path);
		if (stat.isDirectory()) Object.assign(result, treeHashes(path, `${prefix}${name}/`));
		else result[`${prefix}${name}`] = `${createHash("sha256").update(readFileSync(path)).digest("hex")} ${(stat.mode & 0o777).toString(8)}`;
	}
	return result;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the platform check accepts only arm64 macOS with Bun 1.4 or newer", run: ({ setup }) => {
		strictEqual(setup.platformProblem(MAC), null);
		for (const bunVersion of ["1.4.0", "1.5.0", "1.10.1", "2.0.0"]) strictEqual(setup.platformProblem({ ...MAC, bunVersion }), null, bunVersion);
		for (const bunVersion of ["1.3.9", "0.9.0", "1.", "x"]) ok(setup.platformProblem({ ...MAC, bunVersion })?.includes(`Bun 1.4`), bunVersion);
		ok(setup.platformProblem({ ...MAC, arch: "x64" })?.includes("darwin x64"));
		ok(setup.platformProblem({ ...MAC, platform: "linux" })?.includes("linux arm64"));
		strictEqual(setup.bunAtLeast("1.4.0", [1, 4]), true);
		strictEqual(setup.bunAtLeast("1.3.99", [1, 4]), false);
		strictEqual(setup.bunAtLeast("2.0.0", [2, 1]), false);
		strictEqual(setup.bunAtLeast("3.0.0", [2, 1]), true);
	} },
	{ name: "Intel and Linux stop with exit code 2 before anything is written", run: async ({ setup }) => {
		for (const platform of [{ ...MAC, arch: "x64" }, { ...MAC, platform: "linux" }, { ...MAC, bunVersion: "1.3.0" }]) {
			await withSandbox({ platform }, async (box) => {
				strictEqual(await setup.runSetup(BASE, box.deps), 2);
				strictEqual(existsSync(box.home), false);
				deepStrictEqual([box.calls.engine.length, box.calls.start], [0, 0]);
				ok(box.err.join("").length > 0);
			});
		}
	} },
	{ name: "setup arguments parse the documented options and reject the rest with a reason", run: ({ setup }) => {
		deepStrictEqual(setup.parseSetupArgs([]), { nonInteractive: false, acceptLicense: false, engineOnly: false });
		deepStrictEqual(setup.parseSetupArgs(["--non-interactive", "--accept-license", "--access", "lan", "--agent-dir", "/a"]),
			{ nonInteractive: true, acceptLicense: true, engineOnly: false, access: "lan", agentDir: "/a" });
		deepStrictEqual(setup.parseSetupArgs(["--access", "domain", "--domain", "https://x.example", "--engine-only"]),
			{ nonInteractive: false, acceptLicense: false, engineOnly: true, access: "domain", domain: "https://x.example" });
		ok(String(setup.parseSetupArgs(["--bogus", "x"])).includes("--bogus"));
		for (const argv of [["--bogus"], ["--bogus", "x"], ["--access"], ["--access", "wifi"], ["--agent-dir", "--accept-license"], ["--agent-dir", ""],
			["--agent-dir", "/a\nZGW_OMO_PERMISSION_PRESET=read-only"], ["--agent-dir", "/a\rb"], ["--agent-dir", "/a\0b"],
			["--domain", "https://x.example"], ["--access", "lan", "--domain", "https://x"], ["--access", "domain"], ["setup"],
			["--access", "domain", "--domain", "http://x.example"], ["--lang", "fr"], ["--lang", "EN"]]) {
			strictEqual(typeof setup.parseSetupArgs(argv), "string", argv.join(" "));
		}
		for (const access of setup.ACCESS_CHOICES) strictEqual(typeof setup.parseSetupArgs(["--access", access, ...(access === "domain" ? ["--domain", "https://d"] : [])]), "object", access);
		for (const lang of ["en", "ko"]) deepStrictEqual(setup.parseSetupArgs(["--lang", lang]), { nonInteractive: false, acceptLicense: false, engineOnly: false, lang });
	} },
	{ name: "the interactive --engine-only language question: an empty or missing answer keeps the saved language, a wrong answer asks again, 1/2/en/ko choose", run: async ({ setup }) => {
		const { lang: _lang, ...ask } = { ...BASE, nonInteractive: false, engineOnly: true };
		const asked = (box: Sandbox) => box.calls.prompts.filter((question) => question === LANGUAGE_QUESTION).length;
		for (const answer of ["", "  ", null]) {
			await withSandbox({ answers: [answer] }, async (box) => {
				strictEqual(await setup.runSetup(ask, box.deps), 0, String(answer));
				strictEqual(asked(box), 1, String(answer));
				strictEqual(readFileSync(join(box.home, LANGUAGE_FILE), "utf8").trim(), "ko");
			});
		}
		for (const answer of [" en ", "1"]) {
			await withSandbox({ answers: [answer] }, async (box) => {
				strictEqual(await setup.runSetup(ask, box.deps), 0, answer);
				strictEqual(asked(box), 1, answer);
				strictEqual(readFileSync(join(box.home, LANGUAGE_FILE), "utf8").trim(), "en");
			});
		}
		await withSandbox({ answers: ["x", "2"] }, async (box) => {
			strictEqual(await setup.runSetup(ask, box.deps), 0);
			strictEqual(asked(box), 2);
			strictEqual(readFileSync(join(box.home, LANGUAGE_FILE), "utf8").trim(), "ko");
		});
	} },
	{ name: "the launchd PATH puts Bun first and drops empty, package, personal OMO, missing and repeated folders", run: ({ setup }) => {
		const dirs = new Set(["/b", "/opt/homebrew/bin", "/usr/bin", "/u/.omox", "/u/.omo", "/u/.omo/bin", "/p/node_modules/q/.bin"]);
		const isDir = (path: string) => dirs.has(path);
		strictEqual(setup.servicePath("/b", "/usr/bin::/u/.omo/bin:/opt/homebrew/bin:/p/node_modules/q/.bin:/u/.omo:/missing:/usr/bin:/b:/u/.omox", "/u", isDir),
			"/b:/usr/bin:/opt/homebrew/bin:/u/.omox");
		strictEqual(setup.servicePath("/b", "", "/u", isDir), "/b");
	} },
	{ name: "config.env merging sets only the given keys and keeps every other line", run: ({ setup }) => {
		strictEqual(setup.mergeConfigEnv("", {}), "");
		strictEqual(setup.mergeConfigEnv("", { A: "1" }), "A=1\n");
		strictEqual(setup.mergeConfigEnv("# note\nB=2\nA=0\n\nC=x=y", { A: "1", D: "4" }), "# note\nB=2\nA=1\n\nC=x=y\nD=4\n");
		strictEqual(setup.mergeConfigEnv("A=1\n", { A: "1" }), "A=1\n");
		strictEqual(setup.mergeConfigEnv("# A=old\n", { A: "1" }), "# A=old\nA=1\n");
	} },
	{ name: "a first setup builds the home, a 0600 token, config.env, voice off, then starts the services", run: async ({ setup }) => {
		await withSandbox({ auth: JSON.stringify({ fake: { type: "api_key", key: "k" } }) }, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, agentDir: box.agent, access: "lan" }, box.deps), 0);
			const paths = box.deps.paths;
			for (const dir of [paths.home, paths.data, paths.logs, paths.omo, paths.sessions]) ok(statSync(dir).isDirectory(), dir);
			strictEqual(mode(paths.secrets), 0o700);
			strictEqual(mode(paths.run), 0o700);
			strictEqual(mode(paths.omoTokenFile), 0o600);
			strictEqual(readFileSync(paths.omoTokenFile, "utf8"), `${"ab".repeat(31)}01`);
			strictEqual(mode(join(paths.home, "config.env")), 0o600);
			strictEqual(readFileSync(join(paths.home, "config.env"), "utf8"),
				`ZGW_OMO_PERMISSION_PRESET=full-access\nZGW_OMO_AGENT_DIR=${box.agent}\nPATH=${join(box.root, "bun/bin")}:${join(box.root, "bin1")}:${join(box.root, "bin2")}\nZGW_LAN_PORT=8701\nZGW_LAN_HOST=0.0.0.0\n`);
			strictEqual(readFileSync(join(paths.home, "access.json"), "utf8"), '{"choice":"lan","url":"http://192.168.1.20:8701"}\n');
			strictEqual(readFileSync(paths.voiceSettingFile, "utf8"), "off\n");
			deepStrictEqual(box.calls.engine, [{ acceptLicense: true, engineOnly: false, asked: false }]);
			strictEqual(box.calls.start, 1);
			ok(box.out.join("").includes("제공자 1개"));
			ok(box.out.join("").includes(`에이전트 폴더: ${box.agent} (전용)`));
			ok(box.out.join("").includes("외부 접속: lan https://192.168.1.20:8702"));
			deepStrictEqual(box.calls.prompts, []);
		});
	} },
	{ name: "838 setup keeps the ports of config.env, names them, and stops before the engine at one that is no port", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			mkdirSync(box.home, { recursive: true });
			const config = join(box.home, "config.env");
			const run = async (ports: string) => {
				writeFileSync(config, ports);
				box.out.length = 0;
				const { paths } = setup.systemSetupDeps("0.0.0-test", box.deps.env.HOME === undefined ? {} : { HOME: box.deps.env.HOME, ZIGMINI_HOME: box.home });
				return { code: await setup.runSetup({ ...BASE, access: "lan" }, { ...box.deps, paths }), saved: readFileSync(config, "utf8"), out: box.out.join("") };
			};
			const kept = await run("ZGW_PORT=18700\nZGW_LAN_PORT=18701\nZGW_LAN_TLS_PORT=18710\n");
			strictEqual(kept.code, 0, box.err.join(""));
			ok(kept.saved.startsWith("ZGW_PORT=18700\nZGW_LAN_PORT=18701\nZGW_LAN_TLS_PORT=18710\n"), kept.saved);
			ok(kept.out.includes("https://192.168.1.20:18710") && kept.out.includes("127.0.0.1:18700") && !/(?<!1)870[012]/.test(kept.out), kept.out);
			const engines = box.calls.engine.length;
			for (const name of ["ZGW_LAN_PORT", "ZGW_PORT"]) {
				const bad = await run(`${name}=abc\n`);
				deepStrictEqual([bad.code, bad.saved, box.err.at(-1)?.includes(name), box.calls.engine.length], [1, `${name}=abc\n`, true, engines], name);
			}
		});
	} },
	{ name: "an access choice that cannot be resolved stops before config.env and the services", run: async ({ setup }) => {
		await withSandbox({ lanIp: null }, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, access: "lan" }, box.deps), 1);
			deepStrictEqual([existsSync(join(box.home, "config.env")), existsSync(join(box.home, "access.json")), box.calls.start], [false, false, 0]);
		});
	} },
	{ name: "a second setup leaves every file as it was and keeps operator keys and an existing PATH", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			const config = join(box.home, "config.env");
			mkdirSync(box.home, { recursive: true });
			writeFileSync(config, "# operator\nOMO_MEMORY_HOME=/m\nPATH=/custom\n");
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			const first = treeHashes(box.home);
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			deepStrictEqual(treeHashes(box.home), first);
			ok(box.out.includes(`${message("ko", "setupAccessGuidance")}\n`));
			strictEqual(readFileSync(config, "utf8"), "# operator\nOMO_MEMORY_HOME=/m\nPATH=/custom\nZGW_OMO_PERMISSION_PRESET=full-access\n");
			strictEqual(box.calls.start, 2);
		});
	} },
	{ name: "setup forces the fixed full-access preset and replaces another value", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			mkdirSync(box.home, { recursive: true });
			writeFileSync(join(box.home, "config.env"), "ZGW_OMO_PERMISSION_PRESET=read-only\nPATH=/p\n");
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			strictEqual(readFileSync(join(box.home, "config.env"), "utf8"), "ZGW_OMO_PERMISSION_PRESET=full-access\nPATH=/p\n");
		});
	} },
	{ name: "an existing voice setting and token are kept; group-readable secrets are tightened", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			const paths = box.deps.paths;
			mkdirSync(paths.secrets, { recursive: true, mode: 0o755 });
			writeFileSync(paths.omoTokenFile, "existing", { mode: 0o644 });
			mkdirSync(paths.data, { recursive: true });
			writeFileSync(paths.voiceSettingFile, "on\n");
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			strictEqual(readFileSync(paths.voiceSettingFile, "utf8"), "on\n");
			strictEqual(readFileSync(paths.omoTokenFile, "utf8"), "existing");
			strictEqual(mode(paths.omoTokenFile), 0o600);
			strictEqual(mode(paths.secrets), 0o700);
			ok(box.out.join("").includes("음성: 켜짐"));
		});
	} },
	{ name: "a declined or failed engine install, a bad config.env and a failed start all stop with a non-zero code", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, acceptLicense: false }, box.deps), 1);
			strictEqual(box.calls.start, 0);
			ok(box.err.join("").includes("--accept-license"));
			strictEqual(existsSync(join(box.home, "config.env")), false);
		});
		await withSandbox({ engineError: "engine_hash_mismatch:x" }, async (box) => {
			strictEqual(await setup.runSetup(BASE, box.deps), 1);
			ok(box.err.join("").includes("engine_hash_mismatch:x"));
			strictEqual(box.calls.start, 0);
		});
		await withSandbox({}, async (box) => {
			mkdirSync(box.home, { recursive: true });
			writeFileSync(join(box.home, "config.env"), "not a line\n");
			strictEqual(await setup.runSetup(BASE, box.deps), 1);
			ok(!box.out.join("").includes("에이전트 폴더"));
			strictEqual(readFileSync(join(box.home, "config.env"), "utf8"), "not a line\n");
			strictEqual(box.calls.start, 0);
		});
		// Work 63902443 (bug 607 sweep): with --agent-dir the engine step does not read config.env, so the bad line is
		// found after the engine: setup reports it by line number, exits 1 and leaves the file and the services alone.
		await withSandbox({}, async (box) => {
			mkdirSync(box.home, { recursive: true });
			writeFileSync(join(box.home, "config.env"), "not a line\n");
			strictEqual(await setup.runSetup({ ...BASE, agentDir: box.agent }, box.deps), 1);
			ok(box.err.length === 1 && /config\.env.*1/.test(box.err[0]!), box.err.join(""));
			strictEqual(readFileSync(join(box.home, "config.env"), "utf8"), "not a line\n");
			strictEqual(box.calls.start, 0);
		});
		await withSandbox({ startCode: 1 }, async (box) => {
			strictEqual(await setup.runSetup(BASE, box.deps), 1);
			strictEqual(box.calls.start, 1);
			ok(!box.out.join("").includes("설치를 마쳤습니다"));
		});
	} },
	{ name: "setup ends with web settings guidance instead of terminal QR art, except after a failed start or engine-only", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, access: "lan" }, box.deps), 0);
			const text = box.out.join("");
			ok(text.endsWith(message("ko", "webQrGuide", { port: 18200 })), text);
			ok(!text.includes("\x1b[30;107m"));
			ok(!text.includes("zigmini pair"));
		});
		await withSandbox({ startCode: 1 }, async (box) => {
			strictEqual(await setup.runSetup(BASE, box.deps), 1);
			ok(!box.out.join("").includes(message("ko", "webQrGuide", { port: 18200 })));
		});
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, engineOnly: true }, box.deps), 0);
			ok(!box.out.join("").includes(message("ko", "webQrGuide", { port: 18200 })));
		});
	} },
	{ name: "--engine-only runs only the engine step and does not write the home or start services", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, engineOnly: true }, box.deps), 0);
			deepStrictEqual(box.calls.engine, [{ acceptLicense: true, engineOnly: true, asked: false }]);
			strictEqual(box.calls.start, 0);
			deepStrictEqual([existsSync(box.deps.paths.secrets), existsSync(join(box.home, "config.env")), existsSync(box.deps.paths.voiceSettingFile)], [false, false, false]);
			// Bug 232: a finished engine-only step saves the chosen language; a failed one leaves no language file.
			strictEqual(readFileSync(join(box.home, LANGUAGE_FILE), "utf8").trim(), "ko");
		});
		await withSandbox({ engineError: "boom" }, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, engineOnly: true }, box.deps), 1);
			strictEqual(existsSync(join(box.home, LANGUAGE_FILE)), false);
		});
	} },
	{ name: "bug-998: a Ctrl+C during --engine-only ends the install, which cleans up, and says that the engine stayed", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			const steps: string[] = [];
			strictEqual(await setup.runSetup({ ...BASE, engineOnly: true }, { ...box.deps, installEngine: async (request) => {
				// At the question about the license there is nothing to clean up yet.
				strictEqual(box.calls.interrupts.length, 0);
				request.onPhase!("download");
				request.onPhase!("check");
				strictEqual(box.calls.interrupts.length, 1);
				request.signal!.addEventListener("abort", () => steps.push("cleaned up"));
				box.calls.interrupts[0]!();
				request.signal!.throwIfAborted();
				return "9.9.9-zgw";
			} }), 130);
			deepStrictEqual([steps, box.calls.interrupts, box.err], [["cleaned up"], [], [message("ko", "engineStopped")]]);
		});
	} },
	{ name: "interactive --engine-only asks for the engine license in the terminal; y accepts, anything else declines", run: async ({ setup }) => {
		await withSandbox({ answers: ["Y"] }, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, nonInteractive: false, acceptLicense: false, engineOnly: true }, box.deps), 0);
			strictEqual(box.calls.engine[0]!.asked, true);
			deepStrictEqual(box.calls.prompts, [message("ko", "engineLicense")]);
			ok(box.out.join("").includes(readEngineLicense()));
		});
		for (const answer of ["n", "", null]) {
			await withSandbox({ answers: [answer] }, async (box) => {
				strictEqual(await setup.runSetup({ ...BASE, nonInteractive: false, acceptLicense: false, engineOnly: true }, box.deps), 1);
				strictEqual(box.calls.start, 0);
			});
		}
	} },
	{ name: "bug-983: --accept-license shows the whole license before it counts, once, and a changed text is named", run: async ({ setup }) => {
		const run = (box: Sandbox) => setup.runSetup({ ...BASE, engineOnly: true }, box.deps);
		const renewed = message("ko", "engineLicenseRenewed"), byFlag = message("ko", "engineLicenseByFlag");
		await withSandbox({}, async (box) => {
			strictEqual(await run(box), 0);
			const out = box.out.join("");
			ok(out.includes(readEngineLicense()) && out.includes(byFlag) && !out.includes(renewed), out.slice(-300));
			recordEngineLicense(box.home);
			box.out.length = 0;
			strictEqual(await run(box), 0);
			deepStrictEqual([box.out.join("").includes(byFlag), box.out.join("").includes("Sustainable")], [false, false]);
			writeFileSync(join(box.home, "omo/LICENSE-ACCEPTED.json"), JSON.stringify({ license: "Sustainable Use License 1.0", sha256: "0".repeat(64) }));
			strictEqual(await run(box), 0);
			ok(box.out.join("").includes(renewed));
		});
		// The update helper: nobody can answer, so nothing is shown and nothing counts.
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, acceptLicense: false, engineOnly: true }, box.deps), 1);
			strictEqual(box.out.join("").includes(readEngineLicense()), false);
		});
	} },
	{ name: "the browser setup asks nothing in the terminal", run: async ({ setup }) => {
		await withSandbox({ answers: ["Y"] }, async (box) => {
			const opened = Promise.withResolvers<string>();
			const run = setup.runSetup({ ...BASE, nonInteractive: false, acceptLicense: true, noOpen: true },
				{ ...box.deps, onboarding: (spec) => { const page = startOnboarding(spec); if (!("busy" in page)) opened.resolve(page.url); return page; } });
			const url = new URL(await opened.promise);
			const exchanged = await fetch(url, { redirect: "manual" });
			const headers = { cookie: exchanged.headers.get("set-cookie")!.split(";")[0]!, "x-zigmini-setup": "1", "content-type": "application/json" };
			const post = (path: string, body: unknown) => fetch(`${url.origin}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
			strictEqual((await post("/api/setup/language", { lang: "ko" })).status, 200);
			strictEqual((await post("/api/setup/install", {})).status, 202);
			await fetch(`${url.origin}/api/setup/state`, { headers });
			const started = await post("/api/setup/start", {});
			strictEqual(started.status, 200, await started.clone().text());
			strictEqual(await run, 0);
			deepStrictEqual(box.calls.prompts, []);
			strictEqual(box.calls.engine[0]!.asked, false);
		});
	} },
	{ name: "the removed --notion-token-file option stops setup with exit code 2 and its reason before anything is written or started", run: async ({ setup }) => {
		const cases = [["--notion-token-file"], ["--notion-token-file", "/n"], ["--non-interactive", "--accept-license", "--access", "lan", "--notion-token-file", "/n", "--agent-dir", "/a"]];
		for (const lang of ["en", "ko"] as const) {
			for (const argv of cases) {
				strictEqual(setup.parseSetupArgs(argv, lang), message(lang, "notionRemoved"), argv.join(" "));
				await withSandbox({}, async (box) => {
					const written: string[] = [];
					const write = process.stderr.write;
					process.stderr.write = ((text: string) => { written.push(text); return true; }) as typeof process.stderr.write;
					let code: number;
					try {
						code = await setup.setupCommand(["--lang", lang, ...argv], () => box.deps, "usage\n");
					} finally {
						process.stderr.write = write;
					}
					strictEqual(code, setup.EXIT_USAGE);
					ok(written.join("").startsWith(`${message(lang, "notionRemoved")}\n`), written.join(""));
					strictEqual(existsSync(box.home), false);
					deepStrictEqual([box.calls.engine.length, box.calls.start, box.calls.prompts.length, box.calls.opened.length], [0, 0, 0, 0]);
				});
			}
		}
	} },
	{ name: "a home with a leftover notion-token file and old Notion and schedule lines in config.env sets up without reading, changing or printing them", run: async ({ setup }) => {
		for (const lang of ["en", "ko"] as const) {
			await withSandbox({}, async (box) => {
				const file = join(box.deps.paths.secrets, "notion-token");
				const stale = "old-stand-in-not-a-token";
				mkdirSync(box.deps.paths.secrets, { recursive: true });
				writeFileSync(file, stale, { mode: 0o600 });
				const lines = [`ZGW_NOTION_TOKEN_FILE=${file}`, `ZGW_SCHEDULE_FILE=${join(box.home, "data", "schedule.json")}`];
				writeFileSync(join(box.home, "config.env"), `${lines.join("\n")}\n`);
				strictEqual(await setup.runSetup({ ...BASE, lang }, box.deps), 0, box.err.join(""));
				strictEqual(readFileSync(file, "utf8"), stale);
				strictEqual(mode(file), 0o600);
				const config = readFileSync(join(box.home, "config.env"), "utf8").split("\n");
				for (const line of lines) ok(config.includes(line), line);
				const printed = box.out.join("") + box.err.join("");
				ok(!printed.includes(stale) && !/notion/i.test(printed), printed);
				deepStrictEqual(box.calls.prompts, []);
				strictEqual(box.calls.start, 1);
			});
		}
	} },
	{ name: "with no provider setup points to the gateway /setup page for the agent folder and prints no account count or terminal login", run: async ({ setup }) => {
		await withSandbox({ auth: "{}" }, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, agentDir: box.agent }, box.deps), 0);
			const text = box.out.join("");
			ok(text.includes(message("ko", "loginBlock", { hint: message("ko", "setupLogin", { url: "http://127.0.0.1:18200/setup" }) })), text);
			strictEqual(setup.setupPageUrl(18200), "http://127.0.0.1:18200/setup");
			ok(!text.includes("/login"));
			ok(!text.includes(" omo`"));
			ok(!text.includes("로그인됨"));
		});
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			ok(box.out.join("").includes(`에이전트 폴더: ${join(box.user, ".omo", "agent")} (공유)`));
			strictEqual(existsSync(join(box.user, ".omo", "agent")), false);
		});
	} },
	{ name: "a rerun without --agent-dir keeps the dedicated folder from config.env for the label, the provider count and the hint", run: async ({ setup }) => {
		await withSandbox({ auth: JSON.stringify({ fake: { type: "api_key", key: "k" } }) }, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, agentDir: box.agent }, box.deps), 0);
			box.out.length = 0;
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			const text = box.out.join("");
			ok(text.includes(`에이전트 폴더: ${box.agent} (전용)`), text);
			ok(text.includes("로그인됨(제공자 1개)"));
			ok(!text.includes("/login"));
			ok(readFileSync(join(box.home, "config.env"), "utf8").includes(`ZGW_OMO_AGENT_DIR=${box.agent}\n`));
		});
		await withSandbox({}, async (box) => {
			mkdirSync(box.home, { recursive: true });
			writeFileSync(join(box.home, "config.env"), `ZGW_OMO_AGENT_DIR=${join(box.root, "absent")}\n`);
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			ok(box.out.join("").includes(`에이전트 폴더: ${join(box.root, "absent")} (전용)`));
			ok(box.out.join("").includes("http://127.0.0.1:18200/setup"));
			strictEqual(existsSync(join(box.root, "absent")), false);
		});
	} },
	{ name: "the login hint never throws and uses the pinned launcher path or the ZGW_OMO_BIN of the given environment", run: ({ setup }) => {
		const hint = setup.loginHint("/a", "/missing-home", "/b/bun", {});
		ok(hint.includes("OMO_CODING_AGENT_DIR=/a"));
		ok(hint.includes("/b/bun /missing-home/omo/current/node_modules/.bin/omo"));
		ok(setup.loginHint("/a", "/missing-home", "/b/bun", { ZGW_OMO_BIN: "/cand/omo" }).includes("/b/bun /cand/omo"));
		ok(setup.loginHint("/a b", "/h", "/b/bun", {}).includes("'/a b'"));
	} },
	{ name: "bug 758: the login command is exactly what the login hint shows between the backticks, in both languages", run: ({ setup }) => {
		const cases = [
			["/a", "/h", {}, "env OMO_CODING_AGENT_DIR=/a SENPI_CODING_AGENT_DIR=/a /b/bun /h/omo/current/node_modules/.bin/omo"],
			["/a", "/h", { ZGW_OMO_BIN: "/cand/omo" }, "env OMO_CODING_AGENT_DIR=/a SENPI_CODING_AGENT_DIR=/a /b/bun /cand/omo"],
			["/a b", "/h i", {}, "env OMO_CODING_AGENT_DIR='/a b' SENPI_CODING_AGENT_DIR='/a b' /b/bun '/h i/omo/current/node_modules/.bin/omo'"],
		] as const;
		// PowerShell: no env program, and a quote inside a literal is doubled.
		const windows = setup.loginCommand("C:\\Users\\O'Neil\\.omo\\agent", "/h", "C:\\b\\bun.exe", {}, "win32").replaceAll("\\omo\\", "/omo/").replaceAll("\\h/", "/h/");
		strictEqual(windows.replace(/\/h[\\/].*$/, ""), "$env:OMO_CODING_AGENT_DIR='C:\\Users\\O''Neil\\.omo\\agent'; $env:SENPI_CODING_AGENT_DIR='C:\\Users\\O''Neil\\.omo\\agent'; & 'C:\\b\\bun.exe' '");
		ok(/[\\/]omo[\\/]current[\\/]node_modules[\\/]omo-ai[\\/]bin[\\/]omo\.js'$/.test(windows), windows);
		ok(setup.loginCommand("a", "/h", "b", { ZGW_OMO_BIN: "C:\\cand\\omo.js" }, "win32").endsWith("& 'b' 'C:\\cand\\omo.js'"));
		for (const [agent, home, env, want] of cases) {
			strictEqual(setup.loginCommand(agent, home, "/b/bun", env, "darwin"), want);
			for (const lang of ["en", "ko"] as const) {
				const hint = setup.loginHint(agent, home, "/b/bun", env, lang);
				deepStrictEqual([hint.split("`")[1], hint], [want, message(lang, "loginHint", { command: want })], lang);
			}
		}
	} },
	{ name: "provider counting reads only object entries of auth.json and health reports it for npm installs only", run: async ({ accounts }) => {
		await withSandbox({}, (box) => {
			strictEqual(accounts.providerCount(box.agent), 0);
			for (const [text, count] of [["{}", 0], ["[1,2]", 0], ["null", 0], ["not json", 0], ['{"a":{"k":1},"b":{},"c":"x","d":null}', 2]] as const) {
				writeFileSync(join(box.agent, "auth.json"), text);
				strictEqual(accounts.providerCount(box.agent), count, text);
			}
			deepStrictEqual(accounts.healthProviders("npm", box.agent), { providers: 2 });
			deepStrictEqual(accounts.healthProviders("checkout", box.agent), {});
		});
		strictEqual(accounts.agentDir({ HOME: "/u" }), "/u/.omo/agent");
		strictEqual(accounts.agentDir({ HOME: "/u", ZGW_OMO_AGENT_DIR: "" }), "/u/.omo/agent");
		strictEqual(accounts.agentDir({ HOME: "/u", ZGW_OMO_AGENT_DIR: "/a" }), "/a");
	} },
	{ name: "an npm install that declines the full-access consent exits 3, creates no home and starts no service", run: async ({ setup }) => {
		for (const answer of ["", "no", null]) {
			await withSandbox({ answers: [answer] }, async (box) => {
				const deps = { ...box.deps, installKind: "npm" as const };
				strictEqual(await setup.runSetup(BASE, deps), 3, String(answer));
				strictEqual(existsSync(box.home), false);
				deepStrictEqual([box.calls.engine.length, box.calls.start], [0, 0]);
				strictEqual(box.calls.prompts.length, 1);
				ok(box.err.join("").length > 0);
			});
		}
	} },
	{ name: "bug 441: on a terminal, an Enter or leftover text typed before the license question does not answer it; the line typed after it does", run: ({ setup }) => withBoundedLists(1_000, async () => {
		const input = fakeInput();
		const written: string[] = [];
		let opened = 0;
		const prompt = setup.linePrompt(() => { opened++; return input.stream; }, (text) => { written.push(text); }, true);
		strictEqual(opened, 0);
		const consent = prompt("Q1: ");
		await input.send("동의\n");
		strictEqual(await consent, "동의");
		await input.send("\n");
		await input.send("\n");
		await input.send("의");
		const license = prompt("Q2: ");
		deepStrictEqual(written, ["Q1: ", "Q2: "]);
		await input.send("y\n");
		strictEqual(await license, "y");
		await input.end();
		strictEqual(await prompt("Q3: "), null);
		strictEqual(opened, 1);
	}) },
	{ name: "bug 441: piped input keeps every line in order, a last line without a newline, and answers null after the end", run: async ({ setup }) => {
		const input = fakeInput();
		const prompt = setup.linePrompt(() => input.stream, () => {}, false);
		const first = prompt("Q0: ");
		await input.send("동의\ny\n\nlast");
		await input.end();
		const answers: (string | null)[] = [await first];
		for (let i = 1; i < 5; i++) answers.push(await prompt(`Q${i}: `));
		deepStrictEqual(answers, ["동의", "y", "", "last", null]);
	} },
	{ name: "bug 441: a Korean answer split inside one character across two reads is read whole", run: async ({ setup }) => {
		const input = fakeInput();
		const prompt = setup.linePrompt(() => input.stream, () => {}, true);
		const answer = prompt("Q: ");
		const bytes = new TextEncoder().encode("동의\n");
		await input.send(bytes.slice(0, 4));
		await input.send(bytes.slice(4));
		strictEqual(await answer, "동의");
	} },
	...borrowed(windowsSetup, ({ setup }: Modules) => ({ setup }),
		"platform check: Windows x64 passes, Windows ARM has its own sentence, Intel Mac and Linux keep today's",
		"improvement 1027: a computer without a working Git gets one from setup, on Windows as on a Mac, and only the engine step of an update goes on without it",
		"improvement 1028: too little room on the disk is told before the first download; an engine that is there needs no more",
		"service PATH on Windows splits on ';' and compares folders without case; the Mac keeps ':' and exact names",
		"a Windows terminal says what the engine install is doing; a Mac's output stays as it was"),
	...borrowed(windowsPhone, ({ setup }: Modules) => ({ setup }),
		"setup asks for a new --access choice once the services run, does not wait for the answer, and asks nothing while the firewall is off",
		"improvement 820: setup and pair say which networks the approval is for, and keep the switch while the method stays home Wi-Fi"),
	{ name: "a Mac asks the running gateway for the access choice before it checks a domain, so the app port is open by then; without a gateway the check alone decides", run: async ({ setup }) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-cli-setup-ping-"));
		const asked: string[] = [];
		const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
			asked.push(`${req.method} ${new URL(req.url).pathname}`);
			return Response.json({ access: null });
		} });
		const domain = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
			asked.push(`domain ${new URL(req.url).pathname}`);
			return Response.json({ ok: true });
		} });
		try {
			const { ping } = setup.systemSetupDeps("0.0.0-test", { HOME: home, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: String(gateway.port) });
			const url = `http://127.0.0.1:${domain.port}`;
			const first = process.platform === "win32" ? [] : ["GET /api/access"];
			deepStrictEqual([await ping(url), asked.splice(0)], [{ ok: true }, [...first, "domain /api/enroll/ping"]]);
			await gateway.stop(true);
			deepStrictEqual([await ping(url), asked.splice(0)], [{ ok: true }, ["domain /api/enroll/ping"]]);
			await domain.stop(true);
			strictEqual((await ping(url)).ok, false);
		} finally {
			await gateway.stop(true);
			await domain.stop(true);
			rmSync(home, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/setup.ts", anchor: "ping: async (url) => {" },
	{ file: "src/cli/setup.ts", anchor: "export const MIN_BUN", lines: 4 },
	{ file: "src/cli/setup.ts", anchor: "export function parseSetupArgs(" },
	{ file: "src/cli/setup.ts", anchor: "export function bunAtLeast(" },
	{ file: "src/cli/setup.ts", anchor: "export function platformProblem(" },
	{ file: "src/cli/setup.ts", anchor: "export function servicePath(" },
	{ file: "src/cli/setup.ts", anchor: "export function mergeConfigEnv(" },
	{ file: "src/cli/setup.ts", anchor: "export function loginCommand(" },
	{ file: "src/cli/setup.ts", anchor: "export function loginHint(" },
	{ file: "src/cli/setup.ts", anchor: "function ensureDir(" },
	{ file: "src/cli/setup.ts", anchor: "function writeSecret(" },
	{ file: "src/cli/setup.ts", anchor: "async function engineStep(" },
	{ file: "src/cli/setup.ts", anchor: "export async function runSetup(" },
	{ file: "src/cli/setup.ts", anchor: "async function finishSetup(" },
	{ file: "src/cli/setup.ts", anchor: "function prepareHome(" },
	{ file: "src/cli/setup.ts", anchor: "function phoneStep(" },
	{ file: "src/cli/setup.ts", anchor: "export function linePrompt(" },
	{ file: "src/model-accounts.ts", anchor: "export function agentDir(" },
	{ file: "src/model-accounts.ts", anchor: "export function providerCount(" },
	{ file: "src/model-accounts.ts", anchor: "export function healthProviders(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	setup: await import(join(src, "cli", "setup.ts")) as Modules["setup"],
	accounts: await import(join(src, "model-accounts.ts")) as Modules["accounts"],
});
