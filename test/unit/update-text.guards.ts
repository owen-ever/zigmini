import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as TextModule from "../../src/server-text.ts";
import type * as CheckModule from "../../src/update/check.ts";
import type * as HelperModule from "../../src/update/helper.ts";
import type * as RequestModule from "../../src/update/request.ts";
import type * as StateModule from "../../src/update/state.ts";
import type * as StrategyModule from "../../src/update/strategy.ts";
import type * as TargetModule from "../../src/update/target.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the English and Korean texts of the update area (improvement 253): the HTTP messages of
// src/update/request.ts, the target errors, the progress labels, the registry lookup errors and the helper's saved
// language. They take the modules as parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly text: typeof TextModule;
	readonly request: typeof RequestModule;
	readonly state: typeof StateModule;
	readonly target: typeof TargetModule;
	readonly check: typeof CheckModule;
	readonly strategy: typeof StrategyModule;
	readonly helper: typeof HelperModule;
}

/** Runs a guard with the Korean server language, then restores English (the language of a unit test without a source). */
export async function inLanguage(m: { readonly text: typeof TextModule }, lang: "en" | "ko", run: () => void | Promise<void>): Promise<void> {
	m.text.setServerLanguage(() => lang);
	try {
		await run();
	} finally {
		m.text.setServerLanguage(() => "en");
	}
}

/** The older update guards assert Korean texts: the same guards, with the server language set to Korean. */
export function koreanGuards<M extends { readonly text: typeof TextModule }>(guards: readonly Guard<M>[]): readonly Guard<M>[] {
	return guards.map((guard) => ({ name: guard.name, run: (m: M) => inLanguage(m, "ko", () => guard.run(m)) }));
}

const NOTICE = { version: 1, text: "notice" };
const TARGET: TargetModule.TargetInfo = { version: "1.0.1", notice: NOTICE, engine: { omo: "5.1.30", threadSchema: 7 }, source: "zigmini@1.0.1" };
const CONSENT = { noticeVersion: 1, noticeSha256: "x", acceptedAt: "2026-10-15T00:00:00.000Z", zigminiVersion: "1.0.0" };

function precheckInput(over: Partial<RequestModule.PrecheckInput> = {}): RequestModule.PrecheckInput {
	return { kind: "npm", origin: "web", current: { version: "1.0.0", engineOmo: "5.1.30" }, target: TARGET, consent: CONSENT, pending: null, licenses: [],
		busy: false, force: false, confirmSchema: false, running: false, store: { state: "ok", version: 7 }, globalEngine: null, ...over };
}

function refusal(result: RequestModule.Precheck): RequestModule.Refusal {
	if (result.ok) throw new Error("expected a refusal");
	return result;
}

function temp(): string {
	return mkdtempSync(join(tmpdir(), "zgw-update-text-"));
}

function apiDeps(m: Modules, home: string, over: Partial<RequestModule.UpdateApiDeps> = {}): RequestModule.UpdateApiDeps {
	return { kind: "npm", home, backups: join(home, "backups"), current: { version: "1.0.0", engineOmo: null }, resolve: async () => TARGET, busy: () => false,
		questions: () => [], helper: async () => "stopped", consent: () => CONSENT, pending: () => null, licenses: () => [], store: () => ({ state: "ok", version: 7 }), globalEngine: () => null,
		snapshot: () => {}, launch: async () => null, now: () => new Date("2026-10-15T00:00:00.000Z"), ...over };
}

function parseMessage(m: Modules, pkg: string | null): string {
	try {
		m.target.parseTarget(pkg, null, "x");
	} catch (error) {
		if (error instanceof m.target.TargetError) return error.message;
		throw error;
	}
	return "no error";
}

async function lookupError(m: Modules, answer: Response | Error, timeoutMs = 2000): Promise<string> {
	const result = await m.check.lookupLatest("http://registry.test/zigmini", (async () => {
		if (answer instanceof Error) throw answer;
		return answer;
	}) as unknown as typeof fetch, timeoutMs);
	return result.ok ? "ok" : result.error;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "update-progress-labels-follow-the-language-and-the-terminal-labels-stay-korean", run: async (m) => {
		const en = ["Starting the update helper", "Saving the current version for rollback", "Installing the new version", "Updating the permission consent record",
			"Installing the new engine", "Restarting the gateway and bridge", "Checking the health of the new version", "Update failed; rolling back to the previous version", "Done"];
		const ko = ["업데이트 도우미를 시작하는 중", "지금 버전을 되돌리기용으로 저장하는 중", "새 버전을 설치하는 중", "권한 동의 기록을 바꾸는 중",
			"새 엔진을 설치하는 중", "게이트웨이와 브리지를 다시 시작하는 중", "새 버전의 상태를 확인하는 중", "실패해 이전 버전으로 되돌리는 중", "끝남"];
		const phases = ["queued", "pack", "install", "consent", "engine", "restart", "health", "rollback", "done"] as const;
		strictEqual(m.text.serverLanguage(), "en");
		deepStrictEqual(phases.map((phase) => m.state.phaseLabel(phase)), en);
		await inLanguage(m, "ko", () => deepStrictEqual(phases.map((phase) => m.state.phaseLabel(phase)), ko));
		deepStrictEqual(phases.map((phase) => m.state.PHASE_LABELS[phase]), ko);
		const state = { id: "u1", from: "1.0.0", to: "1.0.1", phase: "install", at: "t", result: null } as const;
		strictEqual(m.state.progressEnvelope(state).data.label, "Installing the new version");
		await inLanguage(m, "ko", () => strictEqual(m.state.progressEnvelope(state).data.label, "새 버전을 설치하는 중"));
	} },
	{ name: "the-helper-follows-the-language-saved-in-its-home-each-time-a-text-is-made", run: async (m) => {
		const home = temp();
		try {
			const label = () => m.state.phaseLabel("done");
			m.helper.followHomeLanguage(home);
			strictEqual(label(), "Done");
			writeFileSync(join(home, "language"), "ko\n");
			strictEqual(label(), "끝남");
			writeFileSync(join(home, "language"), "en\n");
			strictEqual(label(), "Done");
			writeFileSync(join(home, "language"), "ko\n");
			m.helper.followHomeLanguage(join(home, "other"));
			strictEqual(label(), "Done");
		} finally {
			m.text.setServerLanguage(() => "en");
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "the-pre-check-refusals-are-english-or-korean-and-keep-their-codes", run: async (m) => {
		const check = (over: Partial<RequestModule.PrecheckInput>) => refusal(m.request.precheck(precheckInput(over)));
		const cases: readonly { over: Partial<RequestModule.PrecheckInput>; code: string; en: string; ko: string }[] = [
			{ over: { kind: "checkout" }, code: "not_updatable", en: "This installation (checkout) is deployed from the repository. Updates only work for npm installations",
				ko: "이 설치(checkout)는 저장소에서 배포합니다. 업데이트는 npm 설치에서만 씁니다" },
			{ over: { running: true }, code: "in_progress", en: "An update is already in progress", ko: "업데이트가 이미 진행 중입니다" },
			{ over: { target: { ...TARGET, version: "1.0.0" } }, code: "same_version", en: "Already on 1.0.0", ko: "이미 1.0.0입니다" },
			{ over: { busy: true }, code: "busy", en: "Running turns will be cut off", ko: "진행 중인 턴이 끊깁니다" },
			{ over: { origin: "app", consent: null }, code: "consent_on_mac", en: "You must agree to the new permission notice on the Mac", ko: "맥에서 새 권한 안내에 동의해야 합니다" },
			{ over: { consent: null }, code: "consent_required", en: "You must agree to the new permission notice (notice version 1) before updating",
				ko: "새 권한 안내(안내문 버전 1)에 동의해야 업데이트합니다" },
		];
		const pc = { en: "You must agree to the new permission notice on the PC", ko: "PC에서 새 권한 안내에 동의해야 합니다" };
		try {
			for (const platform of ["darwin", "win32"]) for (const [lang, key] of [["en", "en"], ["ko", "ko"]] as const) {
				m.text.setServerPlatform(platform);
				await inLanguage(m, lang, () => {
					for (const c of cases) {
						const answer = check(c.over);
						strictEqual(answer.code, c.code);
						strictEqual(answer.message, platform === "win32" && c.code === "consent_on_mac" ? pc[key] : c[key]);
					}
				});
			}
		} finally {
			m.text.setServerPlatform(process.platform);
		}
	} },
	{ name: "the-schema-confirmation-lines-and-the-incompatible-store-refusal-follow-the-language", run: async (m) => {
		const unknownEngine = { ...TARGET, engine: { omo: "9", threadSchema: null } };
		const confirm = (over: Partial<RequestModule.PrecheckInput>) => refusal(m.request.precheck(precheckInput({ current: { version: "1.0.0", engineOmo: null }, ...over })));
		const en = confirm({ target: unknownEngine });
		strictEqual(en.code, "schema_confirm");
		strictEqual(en.message, "If you roll back, the old engine may not be able to read the shared folder");
		deepStrictEqual(en.lines, ["Cannot tell which shared schema version the new engine upgrades to.", "If you roll back, the old engine may not be able to read the shared folder"]);
		await inLanguage(m, "ko", () => {
			const ko = confirm({ target: unknownEngine });
			strictEqual(ko.message, "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다");
			deepStrictEqual(ko.lines, ["새 엔진이 공유 스키마를 몇으로 올리는지 알 수 없습니다.", "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다"]);
		});
		const store = { state: "ok", version: 9 } as const;
		const incompatible = refusal(m.request.precheck(precheckInput({ store })));
		strictEqual(incompatible.code, "schema_incompatible");
		strictEqual(incompatible.message, "Engine 5.1.30 of 1.0.1 (supports 7) cannot read the shared folder schema 9, so the update was not applied. A version that supports schema 9 is required");
		deepStrictEqual(incompatible.lines, ["Store schema 9", "Target engine supports 7"]);
		await inLanguage(m, "ko", () => {
			const ko = refusal(m.request.precheck(precheckInput({ store })));
			strictEqual(ko.message, "공유 폴더 스키마 9를 1.0.1의 엔진 5.1.30(지원 7)이 읽지 못해 업데이트하지 않았습니다. 스키마 9를 지원하는 버전이 필요합니다");
			deepStrictEqual(ko.lines, ["저장소 스키마 9", "대상 엔진 지원 7"]);
		});
	} },
	{ name: "the-waiting-questions-refusal-counts-in-the-language", run: async (m) => {
		strictEqual(m.request.questionRefusal([]), null);
		const en = m.request.questionRefusal(["a", "b"])!;
		strictEqual(en.code, "pending_questions");
		strictEqual(en.ok, false);
		strictEqual(en.message, "2 question(s) are waiting for an answer. Answer them in the Inbox first. You can update after that.");
		deepStrictEqual([en.count, en.titles], [2, ["a", "b"]]);
		await inLanguage(m, "ko", () => strictEqual(m.request.questionRefusal(["a"])!.message, "답을 기다리는 질문이 1개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다."));
	} },
	{ name: "the-update-api-answers-carry-english-or-korean-messages-and-the-same-codes", run: async (m) => {
		const home = temp();
		try {
			const answers = async () => {
				const bad = (await m.request.requestUpdate({ force: 1 }, "web", apiDeps(m, home))).body as { code: string; message: string };
				const backup = (await m.request.requestUpdate({}, "web", apiDeps(m, home, { snapshot: () => { throw new Error("disk full"); } }))).body as { code: string; message: string };
				const gone = (await m.request.requestUpdate({}, "web", apiDeps(m, home, { resolve: async () => { throw new Error("offline"); } }))).body as { code: string; message: string };
				const known = (await m.request.requestUpdate({}, "web", apiDeps(m, home, { resolve: async () => { throw new m.target.TargetError("custom"); } }))).body as { code: string; message: string };
				const draining = (await m.request.requestUpdate({}, "web", apiDeps(m, home, { draining: () => true }))).body as { code: string; message: string };
				const unknown = (await m.request.requestUpdate({}, "web", apiDeps(m, home, { helper: async () => "unknown" }))).body as { code: string; message: string };
				const consentBase = { version: "1.0.1", noticeVersion: 1, answer: "동의" };
				const badConsent = (await m.request.acceptUpdateConsent({ version: "1.0.1" }, apiDeps(m, home))).body as { code: string; message: string };
				const declined = (await m.request.acceptUpdateConsent({ ...consentBase, answer: "no" }, apiDeps(m, home))).body as { code: string; message: string };
				const changed = (await m.request.acceptUpdateConsent({ ...consentBase, noticeVersion: 2 }, apiDeps(m, home))).body as { code: string; message: string };
				return { bad, backup, gone, known, draining, unknown, badConsent, declined, changed };
			};
			const en = await answers();
			deepStrictEqual(en, {
				bad: { ok: false, code: "bad_request", message: "The body must be { version?, force?, confirmSchema? }" },
				backup: { ok: false, code: "backup_failed", message: "DB backup failed: disk full" },
				gone: { ok: false, code: "target_unavailable", message: "Could not check the target version: offline" },
				known: { ok: false, code: "target_unavailable", message: "custom" },
				draining: { ok: false, code: "in_progress", message: "The previous update is still cleaning up, so nothing was changed. This usually takes less than a minute. If work is still running in the old engine, it can take up to 15 minutes, or up to 6 hours with an older engine. Try again when it's done. If it never finishes, restart the computer, then update again." },
				unknown: { ok: false, code: "in_progress", message: "Could not check whether the previous update is still cleaning up, so nothing was changed. Try again in a minute. If you keep seeing this, restart the computer, then update again." },
				badConsent: { ok: false, code: "bad_request", message: "The body must be { version, noticeVersion or licenseSha256, answer }" },
				declined: { ok: false, code: "declined", message: "Update cancelled because you did not agree" },
				changed: { ok: false, code: "notice_changed", message: "The permission notice changed in the meantime. Check it again" },
			});
			await inLanguage(m, "ko", async () => {
				const ko = await answers();
				deepStrictEqual(ko.bad.message, "본문은 { version?, force?, confirmSchema? } 입니다");
				deepStrictEqual(ko.backup.message, "DB 백업 실패: disk full");
				deepStrictEqual(ko.gone.message, "대상 버전을 확인하지 못했습니다: offline");
				deepStrictEqual(ko.draining.message, "이전 업데이트가 아직 뒷정리를 하고 있어 아무것도 바꾸지 않았습니다. 보통 1분 안에 끝납니다. 옛 엔진에서 작업이 돌고 있으면 최대 15분, 더 오래된 엔진이면 최대 6시간까지 걸립니다. 끝난 뒤 다시 업데이트해 주세요. 계속 끝나지 않으면 컴퓨터를 다시 시작한 뒤 업데이트해 주세요.");
				deepStrictEqual(ko.unknown.message, "이전 업데이트의 뒷정리가 끝났는지 확인하지 못해 아무것도 바꾸지 않았습니다. 1분 뒤 다시 해 주세요. 이 안내가 계속 나오면 컴퓨터를 다시 시작한 뒤 업데이트해 주세요.");
				deepStrictEqual(ko.badConsent.message, "본문은 { version, noticeVersion 또는 licenseSha256, answer } 입니다");
				deepStrictEqual(ko.declined.message, "동의하지 않아 업데이트하지 않습니다");
				deepStrictEqual(ko.changed.message, "권한 안내문이 그사이 바뀌었습니다. 다시 확인하세요");
			});
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "a-helper-that-cannot-start-answers-in-the-language-without-a-result", run: async (m) => {
		const home = temp();
		try {
			const body = (await m.request.requestUpdate({}, "web", apiDeps(m, home, { launch: async () => "launchd said no" }))).body as { code: string; message: string };
			deepStrictEqual(body, { ok: false, code: "helper_failed", message: "Could not start the update helper: launchd said no" });
			strictEqual(m.state.readState(home), null);
			// The commands that start the helper write their reasons in Korean.
			const broken = await m.request.requestUpdate({}, "web", apiDeps(m, home, { launch: async () => "config.env 2번째 줄이 KEY=VALUE 형식이 아닙니다" }));
			deepStrictEqual(broken.body, { ok: false, code: "helper_failed", message: "Could not start the update helper: config.env line 2 is not in KEY=VALUE format" });
			await inLanguage(m, "ko", async () => {
				const answer = await m.request.requestUpdate({}, "web", apiDeps(m, home, { launch: async () => "launchd said no" }));
				deepStrictEqual(answer.body, { ok: false, code: "helper_failed", message: "업데이트 도우미를 시작하지 못했습니다: launchd said no" });
				strictEqual(m.state.readState(home), null);
			});
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "the-target-errors-are-english-or-korean", run: async (m) => {
		const pkg = (over: Record<string, unknown> = {}) => JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: { version: 1, text: "n" } }, ...over });
		const cases: readonly (readonly [string | null, string, string])[] = [
			[null, "The target package has no package.json", "대상 패키지에 package.json이 없습니다"],
			["{", "Could not read the target package's package.json", "대상 패키지의 package.json을 읽지 못했습니다"],
			[pkg({ name: "other" }), "The target package is not zigmini", "대상 패키지가 zigmini가 아닙니다"],
			[pkg({ version: "../x" }), "The target package's version is not valid", "대상 패키지의 버전이 올바르지 않습니다"],
			[pkg({ zigmini: {} }), "The target package has no permission notice", "대상 패키지에 권한 안내문이 없습니다"],
		];
		for (const [input, en] of cases) strictEqual(parseMessage(m, input), en);
		await inLanguage(m, "ko", () => { for (const [input, , ko] of cases) strictEqual(parseMessage(m, input), ko); });
	} },
	{ name: "the-registry-lookup-errors-are-english-or-korean", run: async (m) => {
		const timeout = Object.assign(new Error("slow"), { name: "TimeoutError" });
		const noTag = new Response(JSON.stringify({ "dist-tags": {} }), { status: 200 });
		const latest = (value: unknown) => new Response(JSON.stringify({ "dist-tags": { latest: value } }), { status: 200 });
		const fetched = (answer: Response) => m.check.lookupLatest("http://registry.test/zigmini", (async () => answer) as unknown as typeof fetch, 2000);
		deepStrictEqual(await fetched(latest("1.2.3")), { ok: true, latest: "1.2.3" });
		deepStrictEqual(await fetched(latest("../x")), { ok: false, error: "The registry response has no dist-tags.latest version" });
		deepStrictEqual(await fetched(latest(5)), { ok: false, error: "The registry response has no dist-tags.latest version" });
		strictEqual(await lookupError(m, new Response("", { status: 500 })), "Registry HTTP 500");
		strictEqual(await lookupError(m, noTag.clone()), "The registry response has no dist-tags.latest version");
		strictEqual(await lookupError(m, timeout, 15_000), "Timed out (15 s)");
		strictEqual(await lookupError(m, new Error("connection refused")), "connection refused");
		await inLanguage(m, "ko", async () => {
			strictEqual(await lookupError(m, new Response("", { status: 503 })), "레지스트리 HTTP 503");
			strictEqual(await lookupError(m, noTag.clone()), "레지스트리 응답에 dist-tags.latest 버전이 없음");
			strictEqual(await lookupError(m, timeout, 15_000), "시간 초과 (15초)");
		});
	} },
	{ name: "the-restart-strategy-failure-and-the-handoff-failures-follow-the-language", run: async (m) => {
		const failing = { restart: async (target: string) => target === "gateway" ? "kickstart broke" : null, log: () => {}, alive: () => {} };
		const restarted: string[] = [];
		strictEqual(await m.strategy.restartAll.run({ restart: async (target) => { restarted.push(target); return null; }, log: () => {}, alive: () => {} }), null);
		deepStrictEqual(restarted, ["bridge", "gateway"]);
		strictEqual(await m.strategy.restartAll.run(failing), "Restarting gateway failed: kickstart broke");
		const proc = (lines: string[], code: number) => ({ lines: (async function* () { yield* lines; })(), exited: Promise.resolve(code) });
		const run = (request: boolean, lines: string[], code = 0) => m.strategy.externalHandoff(() => proc(lines, code))
			.run({ restart: async () => null, log: () => {}, alive: () => {}, ...(request ? { request: { id: "u1" } as never } : {}) });
		strictEqual(await run(false, []), "There is no update request");
		strictEqual(await run(true, ["no marker"], 7), "The generation handoff command ended without a result (exit code 7)");
		strictEqual(await run(true, [`${m.strategy.HANDOFF_FAILED}{`]), "Generation handoff failed (could not read the result)");
		deepStrictEqual(await run(true, [`${m.strategy.HANDOFF_FAILED}${JSON.stringify({ untouched: true })}`]), { untouched: true, message: "Generation handoff failed" });
		deepStrictEqual(await run(true, [`${m.strategy.HANDOFF_FAILED}${JSON.stringify({ untouched: true, message: "x", bridgeStopped: true })}`]), { untouched: true, message: "x", bridgeStopped: true });
		strictEqual(await run(true, [`${m.strategy.HANDOFF_FAILED}${JSON.stringify({ untouched: false, message: "x", bridgeStopped: true })}`]), "x");
		await inLanguage(m, "ko", async () => {
			strictEqual(await m.strategy.restartAll.run(failing), "gateway 재시작 실패: kickstart broke");
			strictEqual(await run(false, []), "업데이트 요청이 없습니다");
			strictEqual(await run(true, ["no marker"], 7), "세대 전환 명령이 결과 없이 끝났습니다(종료 코드 7)");
			strictEqual(await run(true, [`${m.strategy.HANDOFF_FAILED}{`]), "세대 전환 실패(결과를 읽지 못함)");
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/state.ts", anchor: "export function phaseLabel(" },
	{ file: "src/update/helper.ts", anchor: "export function followHomeLanguage(" },
	{ file: "src/update/check.ts", anchor: "export async function lookupLatest(" },
	{ file: "src/update/request.ts", anchor: "export function questionRefusal(" },
	{ file: "src/update/request.ts", anchor: "export function schemaRefusal(" },
	{ file: "src/update/strategy.ts", anchor: "export const restartAll" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	text: await import(join(src, "server-text.ts")) as Modules["text"],
	request: await import(join(src, "update/request.ts")) as Modules["request"],
	state: await import(join(src, "update/state.ts")) as Modules["state"],
	target: await import(join(src, "update/target.ts")) as Modules["target"],
	check: await import(join(src, "update/check.ts")) as Modules["check"],
	strategy: await import(join(src, "update/strategy.ts")) as Modules["strategy"],
	helper: await import(join(src, "update/helper.ts")) as Modules["helper"],
});
