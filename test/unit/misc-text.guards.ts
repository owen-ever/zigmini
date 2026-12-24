import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as GuardModule from "../../src/engine/schema-guard.ts";
import type * as ManualModule from "../../src/manual.ts";
import type * as FilesModule from "../../src/agent/files.ts";
import type * as QuestionModule from "../../src/question-notifications.ts";
import type * as RepoModule from "../../src/repo-security-setting.ts";
import type * as SecurityModule from "../../src/security-check.ts";
import type * as ServerTextModule from "../../src/server-text.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as VoiceModule from "../../src/voice-setting.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { makeStore } from "./thread-gateway-schema.guards.ts";

// Mutation guard tests for the small server texts of improvement 253 (manual, question notification title, schema guard
// notice, repository check notice, security check labels and hold message, untitled question, agent copy suffix). They
// take the modules as parameters so the mutation run can execute them against a mutated copy of src/. Every text is
// checked in both languages.

export interface Modules {
	readonly text: typeof ServerTextModule;
	readonly manual: typeof ManualModule;
	readonly question: typeof QuestionModule;
	readonly guard: typeof GuardModule;
	readonly repo: typeof RepoModule;
	readonly voice: typeof VoiceModule;
	readonly check: typeof SecurityModule;
	readonly store: typeof StoreModule;
	readonly files: typeof FilesModule;
}

function inLanguage<T>(m: Modules, lang: "en" | "ko", body: () => T): T {
	m.text.setServerLanguage(() => lang);
	try {
		return body();
	} finally {
		m.text.setServerLanguage(() => "en");
	}
}

function withTemp<T>(body: (dir: string) => T): T {
	const dir = mkdtempSync(join(tmpdir(), "zgw-misc-text-"));
	try {
		return body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function manualMessages(m: Modules, lang: "en" | "ko"): Promise<{ readonly unknown: string; readonly missing: string }> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-misc-manual-"));
	m.text.setServerLanguage(() => lang);
	try {
		const bad = new URL("http://gw/api/manual?lang=fr");
		const unknown = (await (await m.manual.serveManual(new Request(bad), bad, dir)).json()) as { message: string };
		const ok2 = new URL("http://gw/api/manual?lang=en");
		const missing = (await (await m.manual.serveManual(new Request(ok2), ok2, dir)).json()) as { message: string };
		return { unknown: unknown.message, missing: missing.message };
	} finally {
		m.text.setServerLanguage(() => "en");
		rmSync(dir, { recursive: true, force: true });
	}
}

function defaultTitle(m: Modules, lang: "en" | "ko", given = "  "): string {
	return inLanguage(m, lang, () => {
		const sent: QuestionModule.QuestionNotification[] = [];
		const notifications = new m.question.QuestionNotifications<object>((_connection, notification) => { sent.push(notification); });
		notifications.connectDevice({}, "device");
		notifications.onEnvelope({ type: "action.request", conv: "main", data: { actionId: "q1", method: "question", title: given, detail: "" } });
		return sent[0]!.title;
	});
}

const SAVED_AT = "2026-10-15T00:00:00.000Z";
function refusal(m: Modules, lang: "en" | "ko", version: string | null): { readonly message: string; readonly title: string } {
	return inLanguage(m, lang, () => {
		const message = m.guard.tooNewMessage(8, version);
		const saved = { state: "too_new", store: 8, supported: 7, globalVersion: version, message, mode: "enforce", at: SAVED_AT, slot: null, engine: null } as GuardModule.SavedGuard;
		return { message, title: m.guard.pendingNotice(saved, "disconnected", null)!.title };
	});
}

const home = ["/Us", "ers/alice/project/notes.txt"].join("");
const mail = ["alice", "@", "corp-mail", ".net"].join("");

function findings(m: Modules, lang: "en" | "ko"): SecurityModule.SecurityFinding[] {
	return inLanguage(m, lang, () => m.check.defaultChecker().scan([`${home} ${mail} ${mail}`]));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "manual-messages-follow-the-server-language", run: async (m) => {
		deepStrictEqual(await manualMessages(m, "en"), {
			unknown: "lang must be ko or en.",
			missing: "This installation has no manual file. Update the gateway.",
		});
		deepStrictEqual(await manualMessages(m, "ko"), {
			unknown: "lang은 ko 또는 en입니다.",
			missing: "이 설치에는 매뉴얼 파일이 없습니다. 게이트웨이를 업데이트하세요.",
		});
	} },
	{ name: "question-notification-default-title-follows-the-server-language", run: (m) => {
		strictEqual(defaultTitle(m, "en"), "An answer is needed");
		strictEqual(defaultTitle(m, "ko"), "답변이 필요합니다");
		strictEqual(defaultTitle(m, "en", " Database "), "Database");
		strictEqual(defaultTitle(m, "ko", " Database "), "Database");
	} },
	{ name: "schema-guard-notice-and-message-follow-the-server-language", run: (m) => {
		const en = refusal(m, "en", null);
		strictEqual(en.title, "Engine schema conflict: the bridge was stopped");
		ok(en.message.startsWith("The shared folder schema is 8, which this gateway engine cannot read (global OMO installed now: version unknown;"), en.message);
		ok(en.message.endsWith("(`zigmini setup --agent-dir`)"));
		const ko = refusal(m, "ko", "5.2.0");
		strictEqual(ko.title, "엔진 스키마 충돌: 브리지를 멈췄습니다");
		ok(ko.message.startsWith("공유 폴더 스키마가 8이라 이 게이트웨이 엔진이 읽지 못합니다(지금 설치된 전역 OMO: 5.2.0, "), ko.message);
		strictEqual(refusal(m, "ko", null).message.includes("버전 알 수 없음"), true);
		strictEqual(refusal(m, "ko", "5.2.0").message.includes("버전 알 수 없음"), false);
	} },
	{ name: "bug-724-an-engine-that-does-not-state-its-schema-support-is-named-in-the-server-language", run: (m) => withTemp((dir) => {
		makeStore(join(dir, "agent"), 7);
		const refused = (lang: "en" | "ko") => inLanguage(m, lang, () => {
			m.guard.guardStart({ agentDir: join(dir, "agent"), run: dir, mode: "enforce", supported: () => { throw new Error("schema_check_not_found:x"); }, bunInstall: dir, now: () => new Date(SAVED_AT) });
			const saved = m.guard.readGuardState(dir);
			const notice = m.guard.pendingNotice(saved, "disconnected", null)!;
			return [notice.title, notice.note, m.guard.attemptRefusal(saved, { slot: null as unknown as string, engine: null, since: SAVED_AT })];
		});
		const en = "Could not read which shared folder schema this gateway engine supports (schema_check_not_found:x), so it is unknown whether the engine can read the shared folder. " +
			"Get another version with `zigmini update`, or run `zigmini setup` if the engine is not installed";
		deepStrictEqual(refused("en"), ["Engine check failed: the bridge was stopped", en, `The bridge refused to start with engine current. ${en}`]);
		const ko = "이 게이트웨이 엔진이 지원하는 공유 폴더 스키마를 읽지 못해(schema_check_not_found:x) 엔진이 공유 폴더를 읽을 수 있는지 알 수 없습니다. " +
			"`zigmini update`로 다른 버전을 받거나, 엔진이 설치되어 있지 않으면 `zigmini setup`을 실행하세요";
		deepStrictEqual(refused("ko"), ["엔진 확인 실패: 브리지를 멈췄습니다", ko, `브리지가 엔진 current(으)로 시작을 거부했습니다. ${ko}`]);
	}) },
	{ name: "repository-check-notice-names-the-label-of-its-language", run: (m) => withTemp((dir) => {
		const file = join(dir, "repo-security-check");
		m.voice.writeVoiceSetting(file, false);
		const en = m.repo.scanDisabledNotice(file, ["."], "en")!;
		ok(en.includes("Turn on \"Output check\" to scan."), en);
		ok(!en.includes("결과물 검사"));
		const ko = m.repo.scanDisabledNotice(file, ["."], "ko")!;
		ok(ko.includes("\"결과물 검사\"를 켜세요"), ko);
		strictEqual(m.repo.scanDisabledNotice(file, ["--help"], "en"), null);
		strictEqual(m.repo.scanDisabledNotice(file, ["-h"], "en"), null);
		m.voice.writeVoiceSetting(file, true);
		strictEqual(m.repo.scanDisabledNotice(file, ["."], "en"), null);
	}) },
	{ name: "security-check-finding-labels-follow-the-server-language", run: (m) => {
		deepStrictEqual(findings(m, "en").map((f) => [f.kind, f.label, f.count]), [["home-path", "Home folder path", 1], ["email", "Email address", 2]]);
		deepStrictEqual(findings(m, "ko").map((f) => [f.kind, f.label, f.count]), [["home-path", "홈 폴더 경로", 1], ["email", "이메일 주소", 2]]);
	} },
	{ name: "security-check-hold-message-and-summary-follow-the-server-language", run: (m) => {
		const found = findings(m, "en");
		inLanguage(m, "en", () => {
			strictEqual(m.check.findingSummary(found), "Home folder path: 1, Email address: 2");
			strictEqual(m.check.blockedMessage(found), "The security check held this message and did not send it to the engine: Home folder path: 1, Email address: 2.");
		});
		inLanguage(m, "ko", () => {
			strictEqual(m.check.findingSummary(found), "Home folder path 1건, Email address 2건");
			strictEqual(m.check.blockedMessage(found), "보안검사에 걸려 엔진에 보내지 않고 보류했습니다: Home folder path 1건, Email address 2건.");
		});
	} },
	{ name: "untitled-question-fallback-follows-the-server-language", run: (m) => withTemp((dir) => {
		const store = new m.store.Store(dir);
		try {
			const make = (id: string, title: string) => store.createDecision({
				ownerConv: "main", scope: "conv:main", sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: id,
				legacyActionId: null, method: "select", payload: { title }, bindingState: "live", deadlineAt: 100,
			});
			make("q1", "");
			make("q2", "Deploy?");
			deepStrictEqual(inLanguage(m, "en", () => store.waitingDecisionTitles()), ["Untitled question", "Deploy?"]);
			deepStrictEqual(inLanguage(m, "ko", () => store.waitingDecisionTitles()), ["제목 없는 질문", "Deploy?"]);
		} finally {
			store.close();
		}
	}) },
	{ name: "agent-copy-suffix-follows-the-server-language", run: (m) => withTemp((dir) => {
		const store = new m.files.AgentFileStore({ ZIGMINI_HOME: dir });
		const id = store.create("---\nname: Coach\ndescription: x\n---\nRole\n");
		strictEqual(inLanguage(m, "en", () => store.read(store.clone(id)).fields.name), "Coach copy");
		strictEqual(inLanguage(m, "ko", () => store.read(store.clone(id)).fields.name), "Coach 사본");
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/manual.ts", anchor: "message: say(UNKNOWN_LANG)", lines: 1 },
	{ file: "src/manual.ts", anchor: "message: say(MANUAL_MISSING)", lines: 1 },
	{ file: "src/question-notifications.ts", anchor: "say(DEFAULT_TITLE)", lines: 1 },
	{ file: "src/engine/schema-guard.ts", anchor: "export function tooNewMessage(" },
	{ file: "src/engine/schema-guard.ts", anchor: "title: say(saved.state", lines: 1 },
	{ file: "src/security-check.ts", anchor: "export function countFindings(" },
	{ file: "src/security-check.ts", anchor: "export function findingSummary(" },
	{ file: "src/security-check.ts", anchor: "export function blockedMessage(" },
	{ file: "src/store.ts", anchor: "say(UNTITLED_QUESTION)", lines: 1 },
	{ file: "src/agent/files.ts", anchor: "say(COPY_SUFFIX)", lines: 1 },
	{ file: "src/repo-security-setting.ts", anchor: "export function scanDisabledNotice(" },
];

export const load = async (src: string): Promise<Modules> => ({
	text: await import(join(src, "server-text.ts")),
	manual: await import(join(src, "manual.ts")),
	question: await import(join(src, "question-notifications.ts")),
	guard: await import(join(src, "engine/schema-guard.ts")),
	repo: await import(join(src, "repo-security-setting.ts")),
	voice: await import(join(src, "voice-setting.ts")),
	check: await import(join(src, "security-check.ts")),
	store: await import(join(src, "store.ts")),
	files: await import(join(src, "agent/files.ts")),
}) as Modules;
