import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type * as Decisions from "../../web/decisions.js";
import type { DecisionInfo } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { held as securityHeld } from "./security-web.guards.ts";

// Mutation guard tests for the artifact review hold card of web/decisions.js (agent-collaboration-292 owner gap, hold UI):
// the validated owner view, the card rows (agent, file, part, findings as kinds and counts), the unscanned-page warning,
// the owner request (revision on screen, fresh submissionId) and what the hold route's answers mean. They take the module
// as a parameter so the mutation run can execute them against a mutated copy; node:assert is used so a killed mutant does
// not fail the test. The expectations are the Korean texts (load sets ko).

export interface Modules {
	readonly decisions: typeof Decisions;
	readonly i18n: { setLanguage(lang: string): void };
}

const ROOT = join(import.meta.dir, "../..");
type Review = NonNullable<DecisionInfo["artifactReview"]>;

/** A pending hold decision as GET /api/decisions returns it: main reads page 2 of a result PDF that carries two tokens and an address. */
export function reviewDecision(review: Partial<Review> = {}, patch: Partial<DecisionInfo> = {}): DecisionInfo {
	return {
		id: "hold-1", revision: 2, ownerConv: "main", scope: "security:main", workId: null, sourceSessionPath: null, sourceRequestId: "hold-1",
		sourceCommandSeq: null, legacyActionId: null, method: "confirm", permission: false, required: false,
		payload: { kind: "security-check", purpose: "collaboration_artifact_review", holdId: "hold-1", scopeDigest: "d".repeat(64) },
		bindingState: "closed", deadlineAt: null, status: "pending", submissionId: null, submissionRevision: null, submissionMode: null, answer: null,
		commandId: null, answerRoute: null, supersededBy: null, reason: null, createdAt: "2026-11-11T01:02:03.000Z", updatedAt: "2026-11-11T01:02:03.000Z",
		work: null, allowedActions: ["answer"],
		artifactReview: { holdId: "hold-1", revision: 2, state: "pending", resumeState: "unrequested", agentId: null, requestId: "req-1", artifactId: "art-1",
			fileName: "report.pdf", view: "pages", range: { start: 2, end: 2 }, summary: { findings: [{ kind: "token", count: 2 }, { kind: "email", count: 1 }], unscannedPages: [] }, ...review },
		...patch,
	};
}

const names = { agentName: (id: string) => (id === "aaaaaaaa" ? "요약가" : id), mainName: "지그" };
const rows = (view: ReturnType<typeof Decisions.artifactReviewView>) => Object.fromEntries((view?.rows ?? []).map((row) => [row.key, row.value]));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "artifact-review-validates-the-gateway-view-and-keeps-generic-answers-dismiss-and-drafts-away-from-it", run: ({ decisions: m }) => {
		const decision = reviewDecision();
		strictEqual(m.isArtifactReview(decision), true);
		strictEqual(m.artifactReview(decision), decision.artifactReview);
		strictEqual(m.isArtifactReview(reviewDecision({ revision: 1 })), true);
		strictEqual(m.artifactReview(reviewDecision({ range: { start: 0, end: 0 }, view: "raw" }))?.range.end, 0);
		const { artifactReview: _review, ...plain } = decision;
		strictEqual(m.isArtifactReview(plain as DecisionInfo), false);
		strictEqual(m.artifactReview(null), null);
		strictEqual(m.artifactReview(undefined), null);
		for (const broken of [{ holdId: "" }, { revision: 0 }, { revision: 1.5 }, { state: "bogus" as Review["state"] }, { view: "image" as Review["view"] }, { range: { start: "2", end: 2 } as unknown as Review["range"] }]) {
			strictEqual(m.isArtifactReview(reviewDecision(broken)), false, JSON.stringify(broken));
		}
		strictEqual(m.artifactReview({ artifactReview: "hold" } as unknown as DecisionInfo), null);
		deepStrictEqual(m.presentation(decision), { kind: "artifact-review", mode: null, form: false, recheck: false, terminal: false });
		strictEqual(m.presentation(plain as DecisionInfo).kind, "live");
		// A message hold (DecisionInfo.security) keeps the generic security card, verbatim, whatever actions it carries.
		const messageHold = { ...plain, security: securityHeld() } as DecisionInfo;
		deepStrictEqual(m.presentation(messageHold), { kind: "security", mode: null, form: false, recheck: false, terminal: false });
		deepStrictEqual(m.presentation({ ...messageHold, allowedActions: ["recheck"] }), { kind: "security", mode: null, form: false, recheck: false, terminal: false });
		strictEqual(m.canDismiss(decision), false);
		strictEqual(m.canDismiss(plain as DecisionInfo), true);
		const inbox = m.createInbox();
		strictEqual(m.buildRequest(inbox, decision, "answer", { confirmed: true }), null);
		strictEqual(inbox.drafts.size, 0);
		notStrictEqual(m.buildRequest(inbox, plain as DecisionInfo, "answer", { confirmed: true }), null);
		strictEqual(m.ARTIFACT_REVIEW_PURPOSE, "collaboration_artifact_review");
		strictEqual(m.ARTIFACT_HOLDS_PATH, "/api/agent-collaboration/holds");
	} },
	{ name: "the-card-names-the-reading-agent-the-file-the-part-and-the-findings-as-kinds-and-counts-only", run: ({ decisions: m }) => {
		const view = m.artifactReviewView(reviewDecision(), names);
		ok(view);
		strictEqual(view.title, "파일 읽기 검토");
		deepStrictEqual(view.rows.map((row) => row.key), ["agent", "file", "part", "findings"]);
		deepStrictEqual(rows(view), { agent: "지그 (메인 대화)", file: "report.pdf", part: "2쪽", findings: "토큰·API 키 2건, 이메일 주소 1건" });
		deepStrictEqual([view.holdId, view.revision, view.state, view.resumeState, view.pending, view.warning, view.outcome, view.chip], ["hold-1", 2, "pending", "unrequested", true, null, null, null]);
		strictEqual(view.question, "허용하면 파일의 이 부분이 에이전트에게 전달됩니다. 허용하지 않으면 전달하지 않습니다. 검출된 값 자체는 여기에 보이지 않습니다.");
		deepStrictEqual(view.choices, [{ choice: "allow", label: "이 읽기 허용", cls: "ok" }, { choice: "deny", label: "허용하지 않음", cls: "danger" }]);
		strictEqual(JSON.stringify(view).includes("scopeDigest"), false);
		// The reading agent by name; the part for a page range, a text and a raw read; the file falls back to the artifact id.
		strictEqual(rows(m.artifactReviewView(reviewDecision({ agentId: "aaaaaaaa" }), names)).agent, "요약가");
		strictEqual(rows(m.artifactReviewView(reviewDecision({ agentId: "zzzzzzzz" }), names)).agent, "zzzzzzzz");
		strictEqual(rows(m.artifactReviewView(reviewDecision(), { agentName: names.agentName })).agent, "main (메인 대화)");
		strictEqual(rows(m.artifactReviewView(reviewDecision({ range: { start: 1, end: 2 } }), names)).part, "1-2쪽");
		strictEqual(rows(m.artifactReviewView(reviewDecision({ view: "text", range: { start: 0, end: 40 } }), names)).part, "텍스트");
		strictEqual(rows(m.artifactReviewView(reviewDecision({ view: "raw", range: { start: 0, end: 40 } }), names)).part, "파일 전체");
		strictEqual(rows(m.artifactReviewView(reviewDecision({ fileName: "" }), names)).file, "art-1");
		// Findings: an unknown kind keeps its code, a zero or malformed entry is skipped, no finding and no summary have their own words.
		strictEqual(m.reviewFindingsText({ findings: [{ kind: "weird", count: 3 }, { kind: "home-path", count: 0 }, { kind: 7, count: 1 } as unknown as { kind: string; count: number }], unscannedPages: [] }), "weird 3건");
		strictEqual(m.reviewFindingsText({ findings: [], unscannedPages: [] }), "검출된 값 없음");
		strictEqual(m.reviewFindingsText(null), "이 보류에는 요약이 기록되지 않았습니다");
		strictEqual(rows(m.artifactReviewView(reviewDecision({ summary: null }), names)).findings, "이 보류에는 요약이 기록되지 않았습니다");
		for (const kind of ["private-key", "token", "credential", "home-path", "internal-address", "email", "phone", "device-id", "other"]) {
			strictEqual(/^[a-z-]+ 1건$/.test(m.reviewFindingsText({ findings: [{ kind, count: 1 }], unscannedPages: [] })), false, kind);
		}
		strictEqual(m.artifactReviewView({ ...reviewDecision(), artifactReview: undefined }, names), null);
	} },
	{ name: "a-raster-page-hold-warns-that-nothing-could-be-checked-and-a-hold-without-the-answer-action-offers-no-buttons", run: ({ decisions: m }) => {
		strictEqual(m.reviewUnscannedText({ findings: [], unscannedPages: [2] }), "2쪽은 글자 층이 없어 자동으로 검사하지 못했습니다. 허용하기 전에 직접 확인해 주세요.");
		strictEqual(m.reviewUnscannedText({ findings: [], unscannedPages: [3, 4] }), "3, 4쪽은 글자 층이 없어 자동으로 검사하지 못했습니다. 허용하기 전에 직접 확인해 주세요.");
		strictEqual(m.reviewUnscannedText({ findings: [], unscannedPages: [1] }), "1쪽은 글자 층이 없어 자동으로 검사하지 못했습니다. 허용하기 전에 직접 확인해 주세요.");
		strictEqual(m.reviewUnscannedText({ findings: [], unscannedPages: [] }), null);
		strictEqual(m.reviewUnscannedText({ findings: [], unscannedPages: [0, -1, 1.5] as number[] }), null);
		strictEqual(m.reviewUnscannedText(null), null);
		const raster = m.artifactReviewView(reviewDecision({ summary: { findings: [], unscannedPages: [2] } }), names);
		ok(raster);
		deepStrictEqual([raster.warning, rows(raster).findings, raster.pending], ["2쪽은 글자 층이 없어 자동으로 검사하지 못했습니다. 허용하기 전에 직접 확인해 주세요.", "검출된 값 없음", true]);
		const silent = m.artifactReviewView(reviewDecision({}, { allowedActions: [] }), names);
		ok(silent);
		deepStrictEqual([silent.pending, silent.question, silent.outcome, silent.state], [false, null, null, "pending"]);
		strictEqual(m.artifactReviewView(reviewDecision({}, { allowedActions: ["recheck"] }), names)?.pending, false);
	} },
	{ name: "the-outcome-words-follow-the-hold-state-and-how-far-an-allowed-read-got", run: ({ decisions: m }) => {
		strictEqual(m.reviewOutcomeText({ state: "pending", resumeState: "unrequested" }), null);
		strictEqual(m.reviewOutcomeText({ state: "allowed", resumeState: "unrequested" }), "허용했습니다. 에이전트의 현재 차례가 끝나면 읽기를 이어서 진행합니다.");
		strictEqual(m.reviewOutcomeText({ state: "allowed", resumeState: "queued" }), "허용했습니다. 에이전트가 읽기를 이어서 진행하고 있습니다.");
		strictEqual(m.reviewOutcomeText({ state: "allowed", resumeState: "dispatched" }), "허용했습니다. 에이전트가 읽기를 이어서 진행하고 있습니다.");
		strictEqual(m.reviewOutcomeText({ state: "allowed", resumeState: "released" }), "허용했습니다. 에이전트가 파일의 이 부분을 받았습니다.");
		strictEqual(m.reviewOutcomeText({ state: "allowed", resumeState: "cancelled" }), "허용했지만 읽기를 이어가지 못했습니다 (cancelled). 파일 내용은 전달하지 않았습니다.");
		strictEqual(m.reviewOutcomeText({ state: "allowed", resumeState: null }), "허용했지만 읽기를 이어가지 못했습니다 (unknown). 파일 내용은 전달하지 않았습니다.");
		strictEqual(m.reviewOutcomeText({ state: "denied" }), "허용하지 않았습니다. 파일 내용은 전달하지 않았습니다.");
		strictEqual(m.reviewOutcomeText({ state: "cancelled" }), "검토가 취소되었습니다. 파일 내용은 전달하지 않았습니다.");
		strictEqual(m.reviewOutcomeText({ state: "invalidated" }), "파일이나 접근 권한이 바뀌어 이 읽기는 더 유효하지 않습니다. 파일 내용은 전달하지 않았습니다.");
		strictEqual(m.reviewOutcomeText({ state: "bogus" }), null);
		const denied = m.artifactReviewView(reviewDecision({ state: "denied" }, { status: "closed", allowedActions: [] }), names);
		ok(denied);
		deepStrictEqual([denied.pending, denied.question, denied.outcome, denied.chip], [false, null, "허용하지 않았습니다. 파일 내용은 전달하지 않았습니다.", "허용 안 함"]);
		const allowed = m.artifactReviewView(reviewDecision({ state: "allowed", resumeState: "queued" }, { status: "delivered", allowedActions: [] }), names);
		deepStrictEqual([allowed?.outcome, allowed?.chip], ["허용했습니다. 에이전트가 읽기를 이어서 진행하고 있습니다.", "허용함"]);
		strictEqual(m.artifactReviewView(reviewDecision({ state: "cancelled" }, { status: "closed", allowedActions: [] }), names)?.chip, "취소됨");
		strictEqual(m.artifactReviewView(reviewDecision({ state: "invalidated" }, { status: "closed", allowedActions: [] }), names)?.chip, "무효");
	} },
	{ name: "the-owner-request-posts-the-choice-with-the-revision-on-screen-and-a-fresh-submission-id-only-while-the-hold-takes-an-answer", run: ({ decisions: m }) => {
		const decision = reviewDecision({ holdId: "hold/with space", revision: 4 });
		const request = m.artifactReviewRequest(decision, "allow", () => "sub-1");
		ok(request);
		deepStrictEqual([request.method, request.path, request.headers], ["POST", "/api/agent-collaboration/holds/hold%2Fwith%20space", { "content-type": "application/json" }]);
		deepStrictEqual(JSON.parse(request.body), { choice: "allow", expectedRevision: 4, submissionId: "sub-1" });
		deepStrictEqual(JSON.parse(m.artifactReviewRequest(decision, "deny", () => "sub-2")?.body ?? "{}"), { choice: "deny", expectedRevision: 4, submissionId: "sub-2" });
		const first = JSON.parse(m.artifactReviewRequest(decision, "allow")?.body ?? "{}") as { submissionId: string };
		const second = JSON.parse(m.artifactReviewRequest(decision, "allow")?.body ?? "{}") as { submissionId: string };
		ok(/^[0-9a-f-]{36}$/.test(first.submissionId));
		notStrictEqual(first.submissionId, second.submissionId);
		strictEqual(m.artifactReviewRequest(decision, "cancel" as "allow"), null);
		strictEqual(m.artifactReviewRequest(reviewDecision({ state: "allowed" }), "allow"), null);
		strictEqual(m.artifactReviewRequest(reviewDecision({ state: "denied" }), "deny"), null);
		strictEqual(m.artifactReviewRequest(reviewDecision({}, { allowedActions: [] }), "allow"), null);
		strictEqual(m.artifactReviewRequest(reviewDecision({}, { allowedActions: ["recheck"] }), "deny"), null);
		const { artifactReview: _review, ...plain } = decision;
		strictEqual(m.artifactReviewRequest(plain as DecisionInfo, "allow"), null);
	} },
	{ name: "the-hold-route-answers-read-as-the-receipt-or-as-an-honest-refusal-never-as-an-unreported-success", run: ({ decisions: m }) => {
		const receipt = (reviewState: string, resumeState: string | null, revision = 3) => ({ kind: "collaboration_artifact_review", holdId: "hold-1", decisionId: "hold-1", revision, submissionId: "s", scopeDigest: "d", reviewState, resource: {}, effect: "review_recorded", contentReleased: false, resumeState });
		deepStrictEqual(m.artifactReviewOutcome(200, receipt("allowed", "unrequested")), { ok: true, kind: "allowed", revision: 3, resumeState: "unrequested", line: "허용했습니다. 에이전트의 현재 차례가 끝나면 읽기를 이어서 진행합니다." });
		deepStrictEqual(m.artifactReviewOutcome(200, receipt("allowed", "queued", 5)), { ok: true, kind: "allowed", revision: 5, resumeState: "queued", line: "허용했습니다. 에이전트가 읽기를 이어서 진행하고 있습니다." });
		deepStrictEqual(m.artifactReviewOutcome(200, receipt("denied", "unrequested")), { ok: true, kind: "denied", revision: 3, resumeState: "unrequested", line: "허용하지 않았습니다. 파일 내용은 전달하지 않았습니다." });
		deepStrictEqual(m.artifactReviewOutcome(200, receipt("cancelled", null)), { ok: true, kind: "cancelled", revision: 3, resumeState: "unknown", line: "검토가 취소되었습니다. 파일 내용은 전달하지 않았습니다." });
		strictEqual(m.artifactReviewOutcome(200, { ...receipt("allowed", "queued"), revision: "3" }).revision, null);
		deepStrictEqual(m.artifactReviewOutcome(200, receipt("weird", "queued")), { ok: false, kind: "failed", revision: null, resumeState: null, line: "게이트웨이가 요청을 처리하지 못했습니다 (HTTP 200)." });
		deepStrictEqual(m.artifactReviewOutcome(200, null), { ok: false, kind: "failed", revision: null, resumeState: null, line: "게이트웨이가 요청을 처리하지 못했습니다 (HTTP 200)." });
		deepStrictEqual(m.artifactReviewOutcome(0, null), { ok: false, kind: "network", revision: null, resumeState: null, line: "게이트웨이에 연결하지 못했습니다. 처리 여부를 알 수 없으니 최신 상태를 확인해 주세요." });
		deepStrictEqual(m.artifactReviewOutcome(503, { error: "owner_auth_unavailable" }), { ok: false, kind: "unavailable", revision: null, resumeState: null, line: "이 화면에서는 아직 이 동작을 쓸 수 없습니다." });
		strictEqual(m.artifactReviewOutcome(503, { error: "collaboration_native_unavailable" }).line, "게이트웨이가 요청을 처리하지 못했습니다 (collaboration_native_unavailable).");
		for (const [status, code] of [[401, "unauthorized"], [403, "agent_tool_client_required"], [403, "page_nonce_invalid"], [403, "owner_mismatch"], [403, "forbidden"]] as const) {
			deepStrictEqual(m.artifactReviewOutcome(status, { error: code }), { ok: false, kind: "owner", revision: null, resumeState: null, line: "게이트웨이가 이 브라우저를 소유자로 인정하지 않아 처리하지 않았습니다." }, `${status} ${code}`);
		}
		deepStrictEqual(m.artifactReviewOutcome(404, { error: "hold_not_found" }), { ok: false, kind: "gone", revision: null, resumeState: null, line: "이 검토 항목을 더 찾을 수 없습니다." });
		for (const code of ["artifact_review_conflict", "artifact_review_stale", "binding_conflict", "artifact_read_not_settled"]) {
			deepStrictEqual(m.artifactReviewOutcome(409, { error: code }), { ok: false, kind: "conflict", revision: null, resumeState: null, line: "그사이 보류 상태가 바뀌었습니다. 최신 상태를 다시 불러왔으니 확인한 뒤 다시 답해 주세요." }, code);
		}
		deepStrictEqual(m.artifactReviewOutcome(410, { error: "artifact_revoked" }), { ok: false, kind: "failed", revision: null, resumeState: null, line: "게이트웨이가 요청을 처리하지 못했습니다 (artifact_revoked)." });
		strictEqual(m.artifactReviewOutcome(500, "oops").line, "게이트웨이가 요청을 처리하지 못했습니다 (HTTP 500).");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/decisions.js", anchor: "export function artifactReview(" },
	{ file: "web/decisions.js", anchor: "export function isArtifactReview" },
	{ file: "web/decisions.js", anchor: "export function reviewFindingsText" },
	{ file: "web/decisions.js", anchor: "export function reviewUnscannedText" },
	{ file: "web/decisions.js", anchor: "function reviewPartText" },
	{ file: "web/decisions.js", anchor: "export function reviewOutcomeText" },
	{ file: "web/decisions.js", anchor: "export function artifactReviewView" },
	{ file: "web/decisions.js", anchor: "export function artifactReviewRequest" },
	{ file: "web/decisions.js", anchor: "export function artifactReviewOutcome" },
	// Of the three generic helpers only the inserted artifact-review early returns belong to this item.
	{ file: "web/decisions.js", anchor: "export function presentation", lines: 3 },
	{ file: "web/decisions.js", anchor: "export function canDismiss", lines: 2 },
	{ file: "web/decisions.js", anchor: "export function buildRequest", lines: 2 },
];

/** Imports web/decisions.js from a mutant tree the suite prepared (`<root>/decisions.js` beside `<root>/i18n.js`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "i18n.js")) ? root : join(ROOT, "web");
	const i18n = await import(join(web, "i18n.js"));
	i18n.setLanguage("ko");
	return { decisions: await import(join(web, "decisions.js")), i18n };
};
