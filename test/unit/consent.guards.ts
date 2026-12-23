import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ConsentModule from "../../src/consent/consent.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import type * as InstallKindModule from "../../src/runtime/install-kind.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsSetup from "./windows-setup.guards.ts";
import { sandbox } from "./cli-setup.guards.ts";

// Mutation guard tests for plan Todo 38 (src/consent/consent.ts and the consent step of src/cli/setup.ts). They take
// the modules as parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly consent: typeof ConsentModule; readonly setup: typeof SetupModule; readonly kind: typeof InstallKindModule }
type Record_ = ConsentModule.ConsentRecord;

export const NOTICE = { version: 2, text: "notice text v2" } as const;
const NOW = new Date("2026-10-15T01:02:03.000Z");
const RECORD: Record_ = { noticeVersion: 2, noticeSha256: "a".repeat(64), acceptedAt: "2026-10-01T00:00:00.000Z", zigminiVersion: "0.7.0-beta.14" };
const OLD: Record_ = { ...RECORD, noticeVersion: 1, acceptedAt: "2026-09-01T00:00:00.000Z" };
const mode = (path: string) => statSync(path).mode & 0o777;
const neverNotice = (): never => { throw new Error("notice_must_not_load"); };

function withRoot(body: (root: string) => void | Promise<void>): Promise<void> | void {
	const root = mkdtempSync(join(tmpdir(), "zgw-consent-"));
	const done = () => rmSync(root, { recursive: true, force: true });
	try {
		const result = body(root);
		if (result instanceof Promise) return result.finally(done);
		done();
	} catch (error) {
		done();
		throw error;
	}
}

function io(answers: readonly (string | null)[] = []) {
	const queue = [...answers];
	const out: string[] = [];
	const err: string[] = [];
	const prompts: string[] = [];
	return {
		out, err, prompts,
		io: {
			prompt: async (question: string) => { prompts.push(question); return queue.length > 0 ? queue.shift()! : null; },
			out: (text: string) => { out.push(text); },
			err: (text: string) => { err.push(text); },
		},
	};
}

function context(consent: typeof ConsentModule, home: string, kind: "npm" | "checkout" = "npm"): ConsentModule.ConsentContext {
	return { home, kind, notice: () => NOTICE, zigminiVersion: "9.9.9-test", now: () => NOW };
}

function npmSandbox(answers: readonly (string | null)[]) {
	const box = sandbox({ answers });
	const deps = { ...box.deps, installKind: "npm" as const, notice: () => NOTICE, now: () => NOW, zigminiVersion: "9.9.9-test" };
	return { box, deps };
}

const BASE = { nonInteractive: true, acceptLicense: true, engineOnly: false } as const;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the notice parser accepts a positive integer version and non-blank text only", run: ({ consent }) => withRoot((root) => {
		deepStrictEqual(consent.parseNotice({ version: 1, text: "t" }), { version: 1, text: "t" });
		deepStrictEqual(consent.parseNotice({ version: 7, text: " x ", extra: true }), { version: 7, text: " x " });
		for (const bad of [null, 5, "x", {}, { version: 0, text: "t" }, { version: -1, text: "t" }, { version: 1.5, text: "t" }, { version: "1", text: "t" },
			{ version: 1 }, { version: 1, text: "" }, { version: 1, text: " \n" }, { version: 1, text: 3 }]) {
			throws(() => consent.parseNotice(bad), /^Error: permission_notice_invalid$/, JSON.stringify(bad));
		}
		const file = join(root, "notice.json");
		writeFileSync(file, JSON.stringify({ version: 3, text: "hello" }));
		deepStrictEqual(consent.loadNotice(file), { version: 3, text: "hello" });
		strictEqual(consent.noticeSha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	}) },
	{ name: "a consent record round-trips with 0600, creates a missing home, and malformed records read as none", run: ({ consent }) => withRoot((root) => {
		const home = join(root, "a", "home");
		strictEqual(consent.readConsent(home), null);
		consent.writeConsent(home, RECORD);
		deepStrictEqual(readdirSync(home), ["consent.json"]);
		strictEqual(mode(join(home, "consent.json")), 0o600);
		deepStrictEqual(consent.readConsent(home), RECORD);
		consent.writeConsent(home, OLD);
		deepStrictEqual(consent.readConsent(home), OLD);
		deepStrictEqual(readdirSync(home), ["consent.json"]);
		deepStrictEqual(consent.newRecord(NOTICE, "1.2.3", NOW),
			{ noticeVersion: 2, noticeSha256: consent.noticeSha256(NOTICE.text), acceptedAt: "2026-10-15T01:02:03.000Z", zigminiVersion: "1.2.3" });
		const file = join(home, "consent.json");
		for (const text of ["", "{", "null", "5", "[]", "{}", JSON.stringify({ ...RECORD, noticeVersion: "2" }), JSON.stringify({ ...RECORD, noticeVersion: 1.5 }),
			JSON.stringify({ ...RECORD, noticeSha256: 1 }), JSON.stringify({ ...RECORD, acceptedAt: null }), JSON.stringify({ ...RECORD, zigminiVersion: 0 })]) {
			writeFileSync(file, text);
			strictEqual(consent.readConsent(home), null, text);
		}
		consent.removeConsent(home);
		strictEqual(existsSync(file), false);
		consent.removeConsent(home);
	}) },
	{ name: "consent state: none is missing, the same notice version is valid, any other version is stale", run: ({ consent }) => {
		deepStrictEqual(consent.consentState(null, NOTICE), { kind: "missing" });
		deepStrictEqual(consent.consentState(RECORD, NOTICE), { kind: "valid", record: RECORD });
		deepStrictEqual(consent.consentState(OLD, NOTICE), { kind: "stale", record: OLD });
		deepStrictEqual(consent.consentState({ ...RECORD, noticeVersion: 3 }, NOTICE).kind, "stale");
	} },
	{ name: "the start gate refuses an npm install without a valid record and never reads the notice for a checkout", run: ({ consent }) => withRoot((root) => {
		const home = join(root, "home");
		strictEqual(consent.startRefusal(home, "checkout", neverNotice), null);
		const message = "권한 동의가 없습니다(안내문 버전 2). 맥 터미널에서 `zigmini setup`(브라우저 설치 화면이 열립니다) 또는 `zigmini consent`를 실행하세요";
		strictEqual(consent.gateMessage(2), message);
		strictEqual(consent.startRefusal(home, "npm", () => NOTICE), message);
		consent.writeConsent(home, OLD);
		strictEqual(consent.startRefusal(home, "npm", () => NOTICE), message);
		consent.writeConsent(home, RECORD);
		strictEqual(consent.startRefusal(home, "npm", () => NOTICE), null);
		consent.removeConsent(home);
		strictEqual(consent.cliGate("start", home, "npm", () => NOTICE), message);
		strictEqual(consent.cliGate("restart", home, "npm", () => NOTICE), message);
		for (const command of [undefined, "status", "stop", "consent", "setup", "--help"]) strictEqual(consent.cliGate(command, home, "npm", () => NOTICE), null, String(command));
		strictEqual(consent.cliGate("start", home, "checkout", neverNotice), null);
	}) },
	{ name: "the status line shows the consent as checkout, given, stale or missing", run: ({ consent }) => withRoot((root) => {
		const home = join(root, "home");
		strictEqual(consent.consentSummary(home, "checkout", neverNotice), "권한 동의: 검사 안 함(checkout 실행)");
		strictEqual(consent.consentSummary(home, "npm", () => NOTICE), "권한 동의: 없음. `zigmini consent`를 실행하세요");
		consent.writeConsent(home, OLD);
		strictEqual(consent.consentSummary(home, "npm", () => NOTICE), "권한 동의: 만료(동의한 안내문 버전 1, 지금 안내문 버전 2). `zigmini consent`를 실행하세요");
		consent.writeConsent(home, RECORD);
		strictEqual(consent.consentSummary(home, "npm", () => NOTICE), "권한 동의: 동의함(안내문 버전 2, 2026-10-01T00:00:00.000Z)");
	}) },
	{ name: "only the exact word 동의 accepts; Enter, other words, spaces and EOF decline", run: async ({ consent }) => {
		for (const [answer, accepted] of [["동의", true], ["동의".normalize("NFD"), true], ["", false], ["네", false], ["y", false], [" 동의", false],
			["동의 ", false], ["동의함", false], [null, false]] as const) {
			const t = io([answer]);
			strictEqual(await consent.askConsent(NOTICE, t.io), accepted, String(answer));
			ok(t.out.join("").includes(NOTICE.text));
			deepStrictEqual(t.prompts, [consent.CONSENT_QUESTION]);
		}
	} },
	{ name: "npm setup that is declined exits 3 before creating the home, installing or starting anything", run: async ({ setup }) => {
		for (const answer of ["", "네", null]) {
			const { box, deps } = npmSandbox([answer]);
			try {
				strictEqual(await setup.runSetup(BASE, deps), 3, String(answer));
				strictEqual(existsSync(box.home), false);
				deepStrictEqual([box.calls.engine.length, box.calls.start], [0, 0]);
				ok(box.err.join("").includes("동의하지 않아 아무것도 설치하지 않았습니다. 게이트웨이를 쓸 수 없습니다."));
				strictEqual(box.calls.prompts.length, 1);
			} finally {
				box.cleanup();
			}
		}
		const { box, deps } = npmSandbox(["동의"]);
		try {
			strictEqual(await setup.runSetup({ ...BASE, engineOnly: true }, { ...deps, prompt: async () => null }), 3);
			strictEqual(box.calls.engine.length, 0);
			strictEqual(await setup.runSetup(BASE, { ...deps, platform: { ...deps.platform, arch: "x64" } }), 2);
			strictEqual(box.calls.prompts.length, 0);
		} finally {
			box.cleanup();
		}
	} },
	{ name: "npm setup records 동의 with 0600 then continues, and a later setup with a valid record does not ask again", run: async ({ setup, consent }) => {
		const { box, deps } = npmSandbox(["동의"]);
		try {
			strictEqual(await setup.runSetup(BASE, deps), 0);
			const file = join(box.home, "consent.json");
			strictEqual(mode(file), 0o600);
			deepStrictEqual(JSON.parse(readFileSync(file, "utf8")), consent.newRecord(NOTICE, "9.9.9-test", NOW));
			deepStrictEqual([box.calls.engine.length, box.calls.start, box.calls.prompts.length], [1, 1, 1]);
			const before = readFileSync(file, "utf8");
			strictEqual(await setup.runSetup(BASE, { ...deps, now: () => new Date(0) }), 0);
			strictEqual(readFileSync(file, "utf8"), before);
			strictEqual(box.calls.prompts.length, 1);
			ok(box.out.join("").includes("권한 동의: 확인됨(안내문 버전 2, 2026-10-15T01:02:03.000Z)"));
		} finally {
			box.cleanup();
		}
		const checkout = sandbox({});
		try {
			strictEqual(await setup.runSetup(BASE, { ...checkout.deps, notice: neverNotice }), 0);
			deepStrictEqual(checkout.calls.prompts, []);
			strictEqual(existsSync(join(checkout.home, "consent.json")), false);
		} finally {
			checkout.cleanup();
		}
	} },
	{ name: "a changed notice version asks again at setup; a decline keeps the old record and exits 3", run: async ({ setup, consent }) => {
		for (const [answer, code] of [["동의", 0], ["", 3]] as const) {
			const { box, deps } = npmSandbox([answer]);
			try {
				consent.writeConsent(box.home, OLD);
				strictEqual(await setup.runSetup(BASE, deps), code, answer);
				ok(box.out.join("").includes("권한 안내문이 바뀌었습니다(동의한 버전 1, 지금 버전 2)"));
				deepStrictEqual(consent.readConsent(box.home), code === 0 ? consent.newRecord(NOTICE, "9.9.9-test", NOW) : OLD);
				strictEqual(box.calls.start, code === 0 ? 1 : 0);
			} finally {
				box.cleanup();
			}
		}
	} },
	{ name: "zigmini consent records an accept, removes the record and stops on a decline, and refuses a checkout", run: async ({ consent }) => withRoot(async (root) => {
		const home = join(root, "home");
		let stops = 0;
		const stop = async () => { stops++; return 0; };
		const yes = io(["동의"]);
		strictEqual(await consent.consentCommand(context(consent, home), yes.io, stop), 0);
		deepStrictEqual(readdirSync(home), ["consent.json"]);
		deepStrictEqual(consent.readConsent(home), consent.newRecord(NOTICE, "9.9.9-test", NOW));
		strictEqual(stops, 0);
		strictEqual(consent.startRefusal(home, "npm", () => NOTICE), null);
		const no = io(["네"]);
		strictEqual(await consent.consentCommand(context(consent, home), no.io, stop), 3);
		strictEqual(existsSync(join(home, "consent.json")), false);
		strictEqual(stops, 1);
		ok(no.err.join("").includes("게이트웨이를 쓸 수 없습니다"));
		const other = join(root, "other");
		const checkout = io(["동의"]);
		strictEqual(await consent.consentCommand(context(consent, other, "checkout"), checkout.io, stop), 2);
		deepStrictEqual([existsSync(other), checkout.prompts.length, stops], [false, 0, 1]);
	}) },
	{ name: "pending consent is promoted with the old record kept, restored on failure, and nothing happens without one", run: ({ consent }) => withRoot((root) => {
		const home = join(root, "home");
		mkdirSync(home);
		strictEqual(consent.promotePending(home), false);
		deepStrictEqual(readdirSync(home), []);
		writeFileSync(join(home, "consent.pending.json"), "{");
		strictEqual(consent.promotePending(home), false);
		strictEqual(consent.restorePrev(home), false);
		deepStrictEqual(readdirSync(home), []);

		consent.writeConsent(home, OLD);
		consent.writePending(home, RECORD);
		strictEqual(mode(join(home, "consent.pending.json")), 0o600);
		strictEqual(consent.promotePending(home), true);
		deepStrictEqual(consent.readConsent(home), RECORD);
		deepStrictEqual(readdirSync(home).sort(), ["consent.json", "consent.prev.json"]);
		strictEqual(consent.restorePrev(home), true);
		deepStrictEqual(consent.readConsent(home), OLD);
		deepStrictEqual(readdirSync(home), ["consent.json"]);
		strictEqual(mode(join(home, "consent.json")), 0o600);

		consent.writePending(home, RECORD);
		strictEqual(consent.restorePrev(home), false);
		deepStrictEqual(consent.readConsent(home), OLD);
		deepStrictEqual(readdirSync(home), ["consent.json"]);

		const fresh = join(root, "fresh");
		consent.writePending(fresh, RECORD);
		strictEqual(consent.promotePending(fresh), true);
		strictEqual(readFileSync(join(fresh, "consent.prev.json"), "utf8"), "null\n");
		strictEqual(consent.restorePrev(fresh), true);
		deepStrictEqual(readdirSync(fresh), []);
		writeFileSync(join(fresh, "consent.prev.json"), "null\n");
		strictEqual(consent.restorePrev(fresh), true);
		deepStrictEqual(readdirSync(fresh), []);
	}) },
	{ name: "an npm install is detected through a symlinked Bun folder on either side, so the consent gate cannot be bypassed", run: ({ kind }) => withRoot((root) => {
		const real = join(root, "real");
		const moduleDir = join(real, "install", "global", "node_modules", "zigmini", "src", "runtime");
		mkdirSync(moduleDir, { recursive: true });
		mkdirSync(join(real, "install", "global2", "node_modules"), { recursive: true });
		const link = join(root, "link");
		symlinkSync(real, link);
		const linkedModule = join(link, "install", "global", "node_modules", "zigmini", "src", "runtime");
		strictEqual(kind.installKind(moduleDir, { BUN_INSTALL: link }), "npm");
		strictEqual(kind.installKind(moduleDir, { BUN_INSTALL_GLOBAL_DIR: join(link, "install", "global") }), "npm");
		strictEqual(kind.installKind(moduleDir, { BUN_INSTALL_GLOBAL_DIR: `${join(link, "install", "global")}/` }), "npm");
		strictEqual(kind.installKind(linkedModule, { BUN_INSTALL: real }), "npm");
		strictEqual(kind.installKind(join(link, "install", "global"), { BUN_INSTALL: real }), "npm");
		strictEqual(kind.installKind(join(real, "install", "global2", "node_modules"), { BUN_INSTALL: link }), "checkout");
		strictEqual(kind.installKind(moduleDir, { BUN_INSTALL: join(root, "elsewhere") }), "checkout");
		strictEqual(kind.installKind("/nonexistent-zgw/g/node_modules/zigmini/src/runtime", { BUN_INSTALL_GLOBAL_DIR: "/nonexistent-zgw/g" }), "npm");
		strictEqual(kind.installKind("/nonexistent-zgw/g2/node_modules/zigmini/src/runtime", { BUN_INSTALL_GLOBAL_DIR: "/nonexistent-zgw/g" }), "checkout");
	}) },
	{ name: "a consent accept that cannot be written fails loudly instead of reporting success", run: async ({ consent }) => withRoot(async (root) => {
		const blocker = join(root, "file");
		writeFileSync(blocker, "");
		await rejects(consent.consentCommand(context(consent, join(blocker, "home")), io(["동의"]).io, async () => 0));
	}) },
	...borrowed(windowsSetup, ({ consent }: Modules) => ({ consent }),
		"the start gate names a Windows terminal on Windows and keeps the Mac sentence elsewhere"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/consent/consent.ts", anchor: "export function parseNotice(" },
	{ file: "src/consent/consent.ts", anchor: "function parseRecord(" },
	{ file: "src/consent/consent.ts", anchor: "function recordFrom(" },
	{ file: "src/consent/consent.ts", anchor: "function readRecord(" },
	{ file: "src/consent/consent.ts", anchor: "function writeRecord(" },
	{ file: "src/consent/consent.ts", anchor: "export function writeConsent(" },
	{ file: "src/consent/consent.ts", anchor: "export function removeConsent(" },
	{ file: "src/consent/consent.ts", anchor: "export function writePending(" },
	{ file: "src/consent/consent.ts", anchor: "export function promotePending(" },
	{ file: "src/consent/consent.ts", anchor: "export function restorePrev(" },
	{ file: "src/consent/consent.ts", anchor: "export function consentState(" },
	{ file: "src/consent/consent.ts", anchor: "export function startRefusal(" },
	{ file: "src/consent/consent.ts", anchor: "export function cliGate(" },
	{ file: "src/consent/consent.ts", anchor: "export function consentSummary(" },
	{ file: "src/consent/consent.ts", anchor: "export async function askConsent(" },
	{ file: "src/consent/consent.ts", anchor: "export function gateMessage(" },
	{ file: "src/consent/consent.ts", anchor: "export function acceptConsent(" },
	{ file: "src/consent/consent.ts", anchor: "export async function ensureConsent(" },
	{ file: "src/consent/consent.ts", anchor: "export async function consentCommand(" },
	{ file: "src/cli/setup.ts", anchor: "const consent = { home: paths.home", lines: 5 },
	{ file: "src/runtime/install-kind.ts", anchor: "function realPath(" },
	{ file: "src/runtime/install-kind.ts", anchor: "export function installKind(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	consent: await import(join(src, "consent/consent.ts")),
	setup: await import(join(src, "cli/setup.ts")),
	kind: await import(join(src, "runtime/install-kind.ts")),
});
