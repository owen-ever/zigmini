import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as SetupModule from "../../src/cli/setup.ts";
import type * as ConsentModule from "../../src/consent/consent.ts";
import type * as MessagesModule from "../../src/cli/messages.ts";
import { engineBuildId } from "../../src/engine/build-id.ts";
import { engine } from "../../src/engine/index.ts";
import { manifestOf } from "../../src/engine/install.ts";
import { unsupportedFeature } from "../../src/runtime/platform.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { BASE, MAC, withSandbox } from "./cli-setup.guards.ts";

// Improvement 700: guards for the Windows branches of setup and consent. Each guard also pins the Mac result of the same
// branch, so a mutant that moves the Mac onto the Windows path is killed too.

export interface Modules { readonly setup: typeof SetupModule; readonly consent: typeof ConsentModule; readonly messages: typeof MessagesModule }

const WIN = { platform: "win32", arch: "x64", bunVersion: "1.4.2" } as const;
const URL = "http://127.0.0.1:18201/?t=a&b=c";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "windows loads its own notice, every other platform the Mac notice", run: ({ consent }) => {
		const mac = consent.loadNotice(consent.NOTICE_FILE);
		deepStrictEqual(consent.loadNotice(undefined, "darwin"), mac);
		deepStrictEqual(consent.loadNotice(undefined, "linux"), mac);
		const windows = consent.loadNotice(undefined, "win32");
		strictEqual(windows.version, 1);
		ok(windows.text !== mac.text);
		for (const point of ["full-access", "이 윈도우 계정의 모든 파일(바탕 화면, 문서, 사진 포함)"]) ok(windows.text.includes(point), point);
		ok(!windows.text.includes("macOS") && !windows.text.includes("launchd"));
		const points = (text: string) => text.split("\n").filter((line) => /^\d+\. /.test(line)).length;
		strictEqual(points(windows.text), points(mac.text));
	} },
	{ name: "the start gate names a Windows terminal on Windows and keeps the Mac sentence elsewhere", run: ({ consent, messages }) => {
		const mac = "권한 동의가 없습니다(안내문 버전 2). 맥 터미널에서 `zigmini setup`(브라우저 설치 화면이 열립니다) 또는 `zigmini consent`를 실행하세요";
		strictEqual(consent.gateMessage(2, "darwin"), mac);
		strictEqual(consent.gateMessage(2, "linux"), mac);
		const windows = consent.gateMessage(2, "win32");
		ok(windows.includes("안내문 버전 2") && windows.includes("Windows") && !windows.includes("맥"), windows);
		const english = messages.localize(windows, "en");
		ok(english.includes("notice version 2") && english.includes("Windows"), english);
	} },
	{ name: "platform check: Windows x64 passes, Windows ARM has its own sentence, Intel Mac and Linux keep today's", run: ({ setup, messages }) => {
		strictEqual(setup.platformProblem(WIN), null);
		strictEqual(setup.platformProblem(MAC), null);
		ok(setup.platformProblem({ ...WIN, bunVersion: "1.3.9" })?.includes("Bun 1.4"));
		for (const lang of ["en", "ko"] as const) {
			for (const device of [{ ...MAC, arch: "x64" }, { ...MAC, platform: "linux" }, { ...MAC, platform: "linux", arch: "x64" }]) {
				strictEqual(setup.platformProblem(device, lang), messages.message(lang, "platform", device));
			}
			const arm = setup.platformProblem({ ...WIN, arch: "arm64" }, lang);
			ok(arm !== null && arm !== messages.message(lang, "platform", { ...WIN, arch: "arm64" }), arm ?? "null");
			ok(arm.includes("x64") && arm.includes("Windows 10 (22H2)") && arm.includes("Windows 11") && arm.includes("win32 arm64"), arm);
		}
	} },
	{ name: "improvement 1027: a computer without a working Git gets one from setup, on Windows as on a Mac, and only the engine step of an update goes on without it", run: async ({ setup, messages }) => {
		const error = "download_failed: github.com: http_503";
		const failing = async () => { throw new Error(error); };
		for (const platform of [WIN, MAC]) {
			await withSandbox({ platform }, async (box) => {
				const order: string[] = [];
				const deps = { ...box.deps, ensureGit: async ({ home, onStart }: { readonly home: string; readonly onStart: () => void }) => { order.push(home); onStart(); },
					installEngine: async (request: Parameters<typeof box.deps.installEngine>[0]) => { order.push("engine"); return await box.deps.installEngine(request); } };
				strictEqual(await setup.runSetup(BASE, deps), 0);
				// The engine's own check calls git, so Git has to be there first.
				deepStrictEqual(order, [box.home, "engine"]);
				ok(box.out.includes(messages.message("ko", "gitDownloading")));
			});
			await withSandbox({ platform }, async (box) => {
				strictEqual(await setup.runSetup(BASE, { ...box.deps, ensureGit: failing }), 1);
				strictEqual(box.calls.start, 0);
				ok(box.err.includes(messages.message("ko", "engineFailed", { error })), box.err.join(""));
			});
			await withSandbox({ platform }, async (box) => {
				strictEqual(await setup.runSetup({ ...BASE, engineOnly: true }, { ...box.deps, ensureGit: failing }), 0);
				deepStrictEqual(box.err, [messages.message("ko", "gitLater", { error })]);
			});
		}
	} },
	{ name: "improvement 1028: too little room on the disk is told before the first download; an engine that is there needs no more", run: async ({ setup }) => {
		for (const [free, code] of [[setup.NEEDED_BYTES, 0], [setup.NEEDED_BYTES - 1, 1]] as const) {
			await withSandbox({ platform: WIN }, async (box) => {
				strictEqual(await setup.runSetup(BASE, { ...box.deps, freeBytes: (path) => path === box.home ? free : 0 }), code);
				strictEqual(box.calls.engine.length, code === 0 ? 1 : 0);
				strictEqual(box.err.join("").includes("setup_disk_low"), code === 1);
			});
		}
		await withSandbox({ platform: WIN }, async (box) => {
			strictEqual(await setup.runSetup(BASE, { ...box.deps, freeBytes: () => 0, engineReady: () => true }), 0);
			strictEqual(await setup.runSetup({ ...BASE, engineOnly: true }, { ...box.deps, freeBytes: () => 0, engineReady: () => false }), 0);
		});
	} },
	{ name: "the pinned engine is ready through a Windows junction and its script, on a Mac through the raw link and .bin/omo", run: ({ setup }) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-win-ready-"));
		try {
			const version = engine.pinnedVersion();
			const build = engineBuildId(version, manifestOf(version));
			const modules = join(home, "omo", build, "node_modules");
			mkdirSync(join(modules, "omo-ai", "bin"), { recursive: true });
			mkdirSync(join(modules, ".bin"));
			// A junction reads back as the absolute folder.
			symlinkSync(join(home, "omo", build), join(home, "omo", "current"));
			strictEqual(setup.pinnedEngineReady(home, version, "win32"), false);
			writeFileSync(join(modules, "omo-ai", "bin", "omo.js"), "");
			strictEqual(setup.pinnedEngineReady(home, version, "win32"), true);
			writeFileSync(join(modules, ".bin", "omo"), "");
			strictEqual(setup.pinnedEngineReady(home, version, "darwin"), false);
			rmSync(join(home, "omo", "current"));
			strictEqual(setup.pinnedEngineReady(home, version, "win32"), false);
			symlinkSync(build, join(home, "omo", "current"));
			strictEqual(setup.pinnedEngineReady(home, version, "darwin"), true);
			strictEqual(setup.pinnedEngineReady(home, "../not a version", "darwin"), false);
		} finally { rmSync(home, { recursive: true, force: true }); }
	} },
	{ name: "the setup page gets the gateway address on both, and says on Windows that it is Windows", run: async ({ setup }) => {
		for (const platform of [MAC, WIN]) {
			await withSandbox({ platform }, async (box) => {
				const seen: unknown[] = [];
				await setup.runSetup({ ...BASE, nonInteractive: false }, { ...box.deps, onboarding: (spec) => { seen.push(spec.webUrl, spec.windows); return { busy: 1 }; } });
				deepStrictEqual(seen, [setup.setupPageUrl(box.deps.paths.ports.web), platform === WIN]);
			});
		}
	} },
	{ name: "service PATH on Windows splits on ';' and compares folders without case; the Mac keeps ':' and exact names", run: ({ setup }) => {
		const winDirs = new Set(["C:\\Bun", "C:\\Windows\\System32", "C:\\Tools", "c:\\tools"]);
		const isWinDir = (path: string) => winDirs.has(path);
		strictEqual(setup.servicePath("C:\\Bun", "C:\\Windows\\System32;;C:\\Users\\u\\.OMO\\bin;C:\\p\\Node_Modules\\x\\.bin;C:\\p/node_modules/y;C:\\USERS\\U\\.omo;C:\\Tools;c:\\tools;C:\\Users\\u\\.omox;c:\\bun", "C:\\Users\\u",
			(path) => isWinDir(path) || path === "C:\\Users\\u\\.omox", "win32"), "C:\\Bun;C:\\Windows\\System32;C:\\Tools;C:\\Users\\u\\.omox");
		strictEqual(setup.servicePath("C:\\Bun", "", "C:\\Users\\u", isWinDir, "win32"), "C:\\Bun");
		// Each left-out folder exists, so only its own rule keeps it out.
		strictEqual(setup.servicePath("C:\\Bun", ";C:\\p\\node_modules\\.bin;C:\\Users\\u\\.omo;C:\\Users\\u\\.omo\\bin;C:\\Tools", "C:\\Users\\u", () => true, "win32"), "C:\\Bun;C:\\Tools");
		const macDirs = new Set(["/usr/bin", "/U/.OMO/bin", "/Usr/bin", "/x;y"]);
		strictEqual(setup.servicePath("/b", "/usr/bin:/U/.OMO/bin:/Usr/bin:/u/.omo/bin:/x;y", "/u", (path) => macDirs.has(path), "darwin"), "/b:/usr/bin:/U/.OMO/bin:/Usr/bin:/x;y");
	} },
	{ name: "the browser opens with rundll32 on Windows and open elsewhere", run: ({ setup }) => {
		deepStrictEqual(setup.openCommand(URL, "darwin"), ["open", URL]);
		deepStrictEqual(setup.openCommand(URL, "linux"), ["open", URL]);
		deepStrictEqual(setup.openCommand(URL, "win32"), ["rundll32", "url.dll,FileProtocolHandler", URL]);
	} },
	{ name: "setup starts the services on Windows as on a Mac and points at the web page; a failed start is its result", run: async ({ setup }) => {
		for (const platform of [WIN, MAC]) {
			await withSandbox({ platform }, async (box) => {
				strictEqual(await setup.runSetup(BASE, box.deps), 0);
				strictEqual(box.calls.start, 1, platform.platform);
				const out = box.out.join("");
				ok(out.includes("설치를 마쳤습니다") && out.includes("zigmini stop") && out.includes("QR"), out);
			});
			await withSandbox({ platform }, async (box) => {
				strictEqual(await setup.runSetup(BASE, { ...box.deps, start: async () => 1 }), 1);
				ok(!box.out.join("").includes("설치를 마쳤습니다"));
			});
		}
	} },
	{ name: "a Windows terminal says what the engine install is doing; a Mac's output stays as it was", run: async ({ setup, messages }) => {
		for (const platform of [WIN, MAC]) {
			await withSandbox({ platform }, async (box) => {
				const installEngine: typeof box.deps.installEngine = async (options) => {
					for (const phase of ["download", "license", "check", "ready"] as const) options.onPhase?.(phase);
					return "5.0.0";
				};
				strictEqual(await setup.runSetup({ ...BASE, lang: "ko" }, { ...box.deps, installEngine }), 0);
				const out = box.out.join("");
				const lines = [messages.message("ko", "engineDownloading"), messages.message("ko", "engineChecking")];
				deepStrictEqual(lines.map((line) => out.split(line).length - 1), platform === WIN ? [1, 1] : [0, 0]);
				if (platform === WIN) ok(out.indexOf(lines[0]!) < out.indexOf(lines[1]!));
			});
		}
	} },
	{ name: "a ready home starts and opens the gateway page, on Windows as on a Mac", run: async ({ setup }) => {
		for (const platform of [WIN, MAC]) {
			await withSandbox({ platform }, async (box) => {
				const bin = join(box.home, "omo", "current", "node_modules", ".bin");
				mkdirSync(bin, { recursive: true });
				writeFileSync(join(bin, "omo"), "");
				strictEqual(await setup.runSetup({ ...BASE, nonInteractive: false }, box.deps), 0);
				deepStrictEqual([box.calls.opened.length, box.calls.start], [1, 1], platform.platform);
				ok(!box.out.join("").includes("ssh -L"), "the page opened here");
				strictEqual(await setup.runSetup({ ...BASE, nonInteractive: false, noOpen: true }, box.deps), 0);
				deepStrictEqual([box.calls.opened.length, box.out.join("").includes("ssh -L")], [1, false], "--no-open prints the address and nothing about a failed open");
				strictEqual(await setup.runSetup({ ...BASE, nonInteractive: false }, { ...box.deps, env: { ...box.deps.env, SSH_CONNECTION: "x" } }), 0);
				ok(box.out.join("").includes(platform === WIN ? "<이 PC>" : "<이 맥>"), platform.platform);
			});
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/consent/consent.ts", anchor: "export function loadNotice(" },
	{ file: "src/consent/consent.ts", anchor: "export function gateMessage(" },
	{ file: "src/cli/setup.ts", anchor: "export function platformProblem(" },
	{ file: "src/cli/setup.ts", anchor: "function checkRoom(" },
	{ file: "src/cli/setup.ts", anchor: "export function servicePath(" },
	{ file: "src/cli/setup.ts", anchor: "export function pinnedEngineReady(" },
	{ file: "src/cli/setup.ts", anchor: "export function openCommand(" },
	{ file: "src/cli/setup.ts", anchor: "async function showPage(" },
];

export const load = async (src: string): Promise<Modules> => ({
	setup: await import(join(src, "cli/setup.ts")),
	consent: await import(join(src, "consent/consent.ts")),
	messages: await import(join(src, "cli/messages.ts")),
});
