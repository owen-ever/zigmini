import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openIsolatedEmptyStore } from "../fixtures/isolated-empty-store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { QuestionNotification, WaitingCard } from "../../src/question-notifications.ts";
import type { Decision, DecisionRequest } from "../../src/store.ts";

// Mutation guard tests of bug 975: which inbox cards ring the phone, how often, and what the lock screen may show. Real Store; the
// phone connections and the clock are the only replaced parts.
export interface Modules {
	readonly notices: typeof import("../../src/card-notices.ts");
	readonly question: typeof import("../../src/question-notifications.ts");
	readonly night: typeof import("../../src/omo-check-notifications.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly text: typeof import("../../src/server-text.ts");
	readonly guard: typeof import("../../src/security/git-guard.ts");
	readonly check: typeof import("../../src/security-check.ts");
	readonly web: typeof import("../../web/i18n/decisions.js");
}
type Lang = "en" | "ko";

const NIGHT = Date.parse("2026-10-05T06:59:00+09:00"), MORNING = Date.parse("2026-10-05T07:00:00+09:00");
const VALUE = "found-value-do-not-show", COMMAND = "curl do-not-show";
const CARD = (n: number) => `${1_800_000_000_000 + n}-00000000-0000-4000-8000-00000000000${n}.json`;

function world(m: Modules, lang: Lang, body: (w: ReturnType<typeof parts>) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-card-notices-"));
	m.text.setServerLanguage(() => lang);
	const w = parts(m, dir);
	try { body(w); }
	finally {
		w.store.close();
		m.text.setServerLanguage(() => "en");
		rmSync(dir, { recursive: true, force: true });
	}
}

function parts(m: Modules, dir: string) {
	const store = openIsolatedEmptyStore(m.store.Store, join(dir, "data"));
	store.createConversation("main", "Main");
	store.setThread("main", "/s/main.jsonl");
	store.createConversation("coach", "Coach");
	const clock = { now: MORNING };
	const published: string[] = [];
	const findings = m.check.labelledFindings(new Map([["email", 1]]));
	const night = new m.night.OmoCheckNotifications(store, (event) => { published.push(event.id); phones.refresh(); }, () => clock.now);
	const waiting = () => m.notices.waitingCards({ store, night, held: (id) => id === "hold-m" || id === "hold-a" ? findings : [] });
	const rung: { readonly phone: string; readonly alert: QuestionNotification }[] = [];
	const phones = new m.question.QuestionNotifications<{ readonly name: string }>(({ name }, alert) => { rung.push({ phone: name, alert }); },
		{ waiting, open: (id) => ["pending", "submitted", "needs_review"].includes(store.getDecision(id)?.status ?? "") });
	let n = 0;
	const card = (over: Partial<DecisionRequest> = {}) => store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: "/s/main.jsonl", sourceRequestId: `r-${++n}`,
		legacyActionId: `conv:main::r-${n}`, method: "confirm", payload: { title: "Go on?", detail: COMMAND }, bindingState: "live", ...over });
	const guardCard = (body: string, over: Record<string, unknown> = {}) => card({ method: "select", payload: { title: body.split("\n")[0], detail: body.split("\n").slice(1).join("\n"), options: ["Fix"], gitGuard: true, ...over } });
	const held = (record: string, replaces: readonly string[] = []) => ({ card: record, key: "k", mode: "commit", repository: "demo", engine: false, proceed: "Proceed this time", replaces, allow: null });
	const work = (scheduled: boolean) => {
		const request = { ownerConv: "main", title: "Weekly report", goal: "Report", cwd: "/repo", sessionPath: `/s/work-${++n}.jsonl`, requestKey: `w-${n}`, sourceSessionPath: "/s/main.jsonl", payload: {} };
		return store.getWork(scheduled ? store.createOmoCheck("5.1.20", request).workId! : store.createWork(request).work.id)!;
	};
	return { store, clock, night, waiting, phones, rung, published, card, guardCard, held, work };
}
type World = ReturnType<typeof parts>;

/** One card of every kind the gateway makes, by the call that makes it, with the words a phone shows. */
function everyKind(m: Modules, w: World): Map<string, { readonly id: string; readonly en: string; readonly ko: string }> {
	const cards = new Map<string, { readonly id: string; readonly en: string; readonly ko: string }>();
	const lang = m.text.serverLanguage() as Lang;
	const say = (id: string, en: string, ko: string) => ({ id, en, ko });
	cards.set("question", say(w.card({ method: "question", payload: { title: "Storage", questions: [{ id: "a", header: "Storage", question: "Which one?" }, { id: "b", question: "When?" }, { id: "c" }, null] } }).id,
		"Storage\nStorage: Which one?\nWhen?", "Storage\nStorage: Which one?\nWhen?"));
	const outcome = { kind: "found" as const, total: 4, byRule: { "email": 2, "github-token": 1, "npm-token": 1 }, locations: [{ rule: "email", file: "a.txt", line: 1, values: [VALUE], allowable: true,
		excerpt: { first: 1, lines: [`x ${VALUE}`], marks: [{ line: 1, start: 2, end: 2 + VALUE.length }] } }] };
	const denial = { key: "k", mode: "push" as const, repoName: "demo: one", at: 1, sessionFile: null };
	cards.set("security check", say(w.guardCard(m.guard.guardCard({ ...denial, outcome }, lang).title).id,
		"Git security check: push refused\nRepository: demo: one\nFound: Token / API key: 2, Email address: 2", "Git 보안검사: push 거부\n저장소: demo: one\n찾은 것: 토큰·API 키 2건, 이메일 주소 2건"));
	cards.set("security check of main", say(w.guardCard(m.guard.guardCard({ ...denial, mode: "commit", outcome: { kind: "unable", reason: "baseline_unavailable" } }, lang).title, { guard: w.held(CARD(1)) }).id,
		"Git security check: check failed\nRepository: demo: one\nThe security check couldn't finish.", "Git 보안검사: 검사 못 함\n저장소: demo: one\n보안검사를 끝내지 못했습니다."));
	cards.set("run permission", say(w.card({ method: "select", permission: true, payload: { title: "Permission request: bash", detail: `Command: $ ${COMMAND}` } }).id,
		"Permission request: bash\nThe agent waits until you allow or deny it.", "Permission request: bash\n허용하거나 거절할 때까지 에이전트가 기다립니다."));
	for (const method of ["select", "confirm", "input", "editor"] as const) cards.set(`dialog ${method}`, say(w.card({ method, payload: { title: `Add a server?\n${COMMAND}`, detail: COMMAND } }).id,
		"Add a server?\nAnswer it in the inbox.", "Add a server?\n확인함에서 답해 주세요."));
	const tool = (name: string) => ({ agentId: "coach", convId: "coach", originInputSeq: 1, originKind: "user" as const, durableSessionId: "d", logicalCallId: `call-${name}`, sourceToolCallId: `tc-${name}`,
		toolKey: { sourceKind: "builtin" as const, ownerId: "senpi", originalName: name, registrationDigest: "d" }, operation: "search", args: { query: COMMAND }, scope: null });
	cards.set("tool permission", say(w.store.createAgentToolRequest(tool("web_search")).decisionId, "Tool access request\nAgent: Coach\nTool: Web search", "도구 사용 허가\n에이전트: Coach\n도구: 웹 검색"));
	cards.set("tool permission, other tool", say(w.store.createAgentToolRequest(tool("weather")).decisionId, "Tool access request\nAgent: Coach\nTool: weather", "도구 사용 허가\n에이전트: Coach\n도구: weather"));
	cards.set("wider tool permission", say(w.card({ ownerConv: "coach", scope: "conv:coach", legacyActionId: null, payload: { purpose: "agent_tool_grant", toolKey: { originalName: "read" }, scope: { paths: [COMMAND] }, edit: {} } }).id,
		"Wider tool access request\nAgent: Coach\nTool: Read the knowledge folder", "도구 권한 범위 넓히기\n에이전트: Coach\n도구: 지식 폴더 읽기"));
	cards.set("known tools", say(w.store.createAgentToolMigration("coach", "coach", [])!.decisionId, "Confirm existing permissions\nAgent: Coach", "기존 도구 권한 확인\n에이전트: Coach"));
	const proposal = { action: "create" as const, scheduleId: null, expectedRevision: null, timeZone: "Asia/Seoul",
		fields: { name: "Morning check", rule: { kind: "daily" as const, time: "09:00" }, contentKind: "script" as const, content: COMMAND, cwd: "/repo", scriptTimeoutS: 60, workLimitMin: 60, enabled: true } };
	cards.set("schedule", say(w.store.createScheduledRunProposal({ ownerConv: "main", sourceRequestId: "schedule-proposal:1", proposal: proposal as never, digest: "d",
		payload: { purpose: "scheduled_run_proposal", title: "Make this a scheduled run?", detail: COMMAND } }).id, "Make this a scheduled run?\nName: Morning check", "Make this a scheduled run?\n이름: Morning check"));
	const broken = w.work(false);
	const brokenCard = w.store.createWorkBrokenCard(broken, 1, { kind: "work_broken", title: "Broken work: Weekly report", questions: [{ id: "action", header: "Broken work", question: `What now? ${COMMAND}` }] });
	cards.set("broken work", say(brokenCard.id, "Broken work: Weekly report\nAnswer it in the inbox.", "Broken work: Weekly report\n확인함에서 답해 주세요."));
	for (const [id, source] of [["hold-m", "message"], ["hold-a", "answer"]] as const) w.store.createSecurityHold({ key: null, intent: null, dispatchReserved: false, receipt: null, state: { id, decisionId: id, revision: 1,
		conv: "main", source, createdAt: new Date().toISOString(), originalDecisionId: null, status: "pending", submissionId: null, remembered: false, allowlistRevision: 0, errorCode: null } });
	cards.set("held message", say("hold-m", "Security check of the message\nFound: Email address: 1\nIt wasn't sent. Choose whether to send it.", "메시지 보안 확인\n찾은 것: 이메일 주소 1건\n아직 보내지 않았습니다. 보낼지 골라 주세요."));
	cards.set("held answer", say("hold-a", "Security check of the answer\nFound: Email address: 1\nIt wasn't sent. Choose whether to send it.", "답변 보안 확인\n찾은 것: 이메일 주소 1건\n아직 보내지 않았습니다. 보낼지 골라 주세요."));
	const review = w.card({ payload: { kind: "security-check", purpose: "collaboration_artifact_review" }, bindingState: "closed" });
	(w.store as unknown as { db: { query(sql: string): { run(...values: string[]): void } } }).db.query("INSERT INTO security_holds(id,source_key,data) VALUES (?,?,?)")
		.run(review.id, "artifact:1", JSON.stringify({ id: review.id, source: "collaboration_artifact", summary: { findings: [{ kind: "phone", count: 3 }], unscannedPages: [] } }));
	cards.set("file review", say(review.id, "File read review\nFound: Phone number: 3", "파일 읽기 검토\n찾은 것: 전화번호 3건"));
	cards.set("file transfer", say(w.card({ payload: { kind: "collaboration-transfer", purpose: "collaboration_attachment_transfer" }, bindingState: "closed" }).id,
		"Share a file with another agent?\nAnswer it in the inbox.", "다른 에이전트에게 파일을 넘길까요?\n확인함에서 답해 주세요."));
	// A kind this module does not know: it rings all the same, with words that quote nothing.
	cards.set("a kind of the future", say(w.card({ legacyActionId: null, payload: { kind: "made-later", body: COMMAND } }).id, "An answer is needed\nAnswer it in the inbox.", "답변이 필요합니다\n확인함에서 답해 주세요."));
	return cards;
}

const shownWords = (cards: readonly Pick<WaitingCard, "title" | "text">[]) => cards.map(({ title, text }) => `${title}\n${text}`);
const phoneOf = (name: string) => ({ name });

export const GUARDS: readonly Guard<Modules>[] = [
	...(["en", "ko"] as const).map((lang): Guard<Modules> => ({ name: `every-kind-of-card-that-waits-rings-with-its-own-words-${lang}`, run: (m) => world(m, lang, (w) => {
		const cards = everyKind(m, w);
		const phone = phoneOf("phone");
		w.phones.connectDevice(phone, "device");
		// The stored inbox is the measure, not a list of kinds: a card the store counts as pending and the phone does not get fails here.
		const pending = w.store.openDecisions().filter((d) => d.status === "pending" && d.submissionId === null).map((d) => d.id).sort();
		deepStrictEqual([...cards.values()].map(({ id }) => id).sort(), pending);
		const byKey = new Map(w.waiting().map((card) => [card.key, card]));
		deepStrictEqual([...byKey.keys()].sort(), pending);
		strictEqual(w.rung.length, pending.length);
		for (const [kind, card] of cards) strictEqual(shownWords([byKey.get(card.id)!])[0], card[lang], kind);
		for (const text of shownWords(w.rung.map(({ alert }) => alert))) for (const secret of [VALUE, "do-not-show", "a.txt"]) ok(!text.includes(secret), text);
	}) })),
	{ name: "the-alert-names-the-card-as-the-app-finds-it", run: (m) => world(m, "en", (w) => {
		w.card();
		const { id } = w.card({ legacyActionId: null, ownerConv: "coach", scope: "conv:coach" });
		deepStrictEqual(w.waiting().map(({ conv, actionId }) => `${conv} ${actionId}`).sort(), [`coach ${id}`, "main conv:main::r-1"]);
	}) },
	{ name: "a-card-nobody-waits-on-rings-no-phone", run: (m) => world(m, "en", (w) => {
		const settle = (change: (card: Decision) => void) => change(w.card());
		settle((c) => w.store.transitionDecision(c.id, c.revision, { status: "closed", reason: "replaced" }));
		settle((c) => w.store.transitionDecision(c.id, c.revision, { status: "needs_review", reason: "context_changed" }));
		settle((c) => w.store.setDecisionBinding(c.id, c.revision, { state: "expired", reason: "timeout" }));
		settle((c) => w.store.submitDecision(c.id, { expectedRevision: c.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: true },
			liveBinding: { sourceSessionPath: c.sourceSessionPath!, sourceRequestId: c.sourceRequestId } }));
		w.card({ bindingState: "unknown" });
		const open = w.card();
		deepStrictEqual(w.waiting().map(({ key }) => key), [open.id]);
	}) },
	{ name: "the-waiting-cards-are-read-through-the-index-of-the-open-ones", run: (m) => world(m, "en", (w) => {
		const db = (w.store as unknown as { db: { query(sql: string): { all(): { detail: string }[] } } }).db;
		const query = db.query.bind(db), asked: string[] = [];
		db.query = (sql) => { asked.push(sql); return query(sql); };
		try { w.store.awaitingDecisions(); } finally { db.query = query; }
		const plan = query(`EXPLAIN QUERY PLAN ${asked[0]}`).all().map(({ detail }) => detail).join("\n");
		ok(plan.includes("USING INDEX decisions_inbox"), plan);
	}) },
	{ name: "each-device-gets-a-card-once-until-it-acknowledges-it", run: (m) => world(m, "en", (w) => {
		const first = phoneOf("a1"), second = phoneOf("b1"), again = phoneOf("a2"), later = phoneOf("b2");
		w.phones.connectDevice(first, "a");
		w.phones.connectDevice(second, "b");
		w.card();
		w.phones.refresh();
		w.phones.refresh();
		deepStrictEqual(w.rung.map(({ phone }) => phone), ["a1", "b1"]);
		strictEqual(w.phones.ack(phoneOf("other"), "question:conv:main::r-1"), false);
		strictEqual(w.phones.ack(first, "question:unknown"), false);
		strictEqual(w.phones.ack(first, "question:conv:main::r-1"), true);
		w.phones.disconnectDevice(first);
		w.phones.disconnectDevice(second);
		w.phones.connectDevice(again, "a");
		w.phones.connectDevice(later, "b");
		deepStrictEqual(w.rung.map(({ phone }) => phone), ["a1", "b1", "b2"]);
	}) },
	{ name: "a-card-that-comes-back-does-not-ring-again", run: (m) => world(m, "en", (w) => {
		const phone = phoneOf("a1"), back = phoneOf("a2");
		w.phones.connectDevice(phone, "a");
		const card = w.card();
		w.phones.refresh();
		ok(w.phones.ack(phone, "question:conv:main::r-1"));
		w.phones.disconnectDevice(phone);
		// The engine went away and came back with the same request.
		const away = w.store.setDecisionBinding(card.id, card.revision, { state: "unknown", reason: "owner_disconnected" });
		w.phones.connectDevice(back, "a");
		w.phones.connectDevice(phoneOf("b1"), "b");
		deepStrictEqual(w.rung.map(({ phone }) => phone), ["a1"]);
		w.store.setDecisionBinding(card.id, away.revision, { state: "live", reason: "pending_observed" });
		w.phones.refresh();
		deepStrictEqual(w.rung.map(({ phone }) => phone), ["a1", "b1"]);
	}) },
	{ name: "a-card-answered-elsewhere-a-moment-ago-does-not-ring", run: (m) => world(m, "en", (w) => {
		const web = phoneOf("web"), phone = phoneOf("a1");
		w.phones.setWebPresence(web, true);
		w.phones.connectDevice(phone, "a");
		const card = w.card(), other = w.card();
		w.phones.refresh();
		strictEqual(w.rung.length, 0);
		// The stored card changed and no event has told the phone alerts yet.
		w.store.transitionDecision(card.id, card.revision, { status: "closed", reason: "user_dismissed" });
		w.phones.setWebPresence(web, false);
		deepStrictEqual(w.rung.map(({ alert }) => alert.actionId), [other.legacyActionId!]);
		w.phones.disconnectWeb(web);
		strictEqual(w.rung.length, 1);
	}) },
	{ name: "a-page-that-closes-while-it-was-on-screen-lets-the-phone-ring", run: (m) => world(m, "en", (w) => {
		const web = phoneOf("web");
		w.phones.setWebPresence(web, true);
		w.phones.connectDevice(phoneOf("a1"), "a");
		w.card();
		w.phones.refresh();
		strictEqual(w.rung.length, 0);
		w.phones.disconnectWeb(web);
		strictEqual(w.rung.length, 1);
	}) },
	{ name: "a-newer-security-card-updates-the-older-alert", run: (m) => world(m, "en", (w) => {
		const phone = phoneOf("a1");
		w.phones.connectDevice(phone, "a");
		const shown = (n: number, replaces: readonly string[] = []) => w.guardCard(`Git security check: commit refused\nRepository: demo\nFindings by rule: email ${n} (${n})`, { guard: w.held(CARD(n), replaces) });
		const first = shown(1);
		w.phones.refresh();
		ok(w.phones.ack(phone, "question:conv:main::r-1"));
		shown(2, [CARD(1)]);
		w.store.transitionDecision(first.id, first.revision, { status: "closed", reason: "git_guard_replaced" });
		w.phones.refresh();
		shown(3, [CARD(9)]);
		w.phones.refresh();
		deepStrictEqual(w.rung.map(({ alert }) => [alert.id, alert.actionId, alert.text.split("\n")[1]]), [
			["question:conv:main::r-1", "conv:main::r-1", "Found: Email address: 1"],
			["question:conv:main::r-1", "conv:main::r-2", "Found: Email address: 2"],
			["question:conv:main::r-3", "conv:main::r-3", "Found: Email address: 3"],
		]);
		ok(w.phones.ack(phone, "question:conv:main::r-1"));
		w.phones.disconnectDevice(phone);
		w.phones.connectDevice(phoneOf("a2"), "a");
		deepStrictEqual(w.rung.slice(3).map(({ alert }) => alert.actionId), ["conv:main::r-3"]);
	}) },
	{ name: "a-card-of-the-nightly-check-rings-in-the-morning-also-after-its-time-limit", run: (m) => world(m, "en", (w) => {
		w.clock.now = NIGHT;
		w.phones.connectDevice(phoneOf("a1"), "a");
		const work = w.work(true);
		const scope = `work:${work.id}`;
		const cards = ["open", "expired", "review", "closed", "ended"].map((id) => w.card({ workId: work.id, scope, sourceSessionPath: work.sessionPath, sourceRequestId: id, legacyActionId: `${scope}::${id}`, sourceCommandSeq: 1 }));
		const [, expired, review, closed, ended] = cards as [Decision, Decision, Decision, Decision, Decision];
		for (const { id, sourceRequestId } of cards) strictEqual(w.night.allow({ v: 1, id: `e-${sourceRequestId}`, ts: "", conv: "main", type: "action.request", data: { decisionId: id } }), false);
		w.store.setDecisionBinding(expired.id, expired.revision, { state: "expired", reason: "timeout" });
		w.store.transitionDecision(review.id, review.revision, { status: "needs_review", reason: "context_changed" });
		w.store.transitionDecision(closed.id, closed.revision, { status: "closed", reason: "user_dismissed" });
		// Its asker went on without a wait; the card still takes an answer, but its chat event is over.
		w.store.setDecisionBinding(ended.id, ended.revision, { state: "closed", reason: "async_wait_closed" });
		const day = w.card();
		w.night.tick();
		deepStrictEqual(w.published, []);
		w.phones.refresh();
		deepStrictEqual(w.rung.map(({ alert }) => alert.actionId), [day.legacyActionId!]);
		deepStrictEqual(w.night.due(), []);
		w.clock.now = MORNING;
		w.night.tick();
		w.night.tick();
		deepStrictEqual(w.published, ["e-open", "e-expired", "e-review"]);
		deepStrictEqual(w.rung.slice(1).map(({ alert }) => alert.actionId).sort(), ["ended", "expired", "open", "review"].map((id) => `${scope}::${id}`));
		strictEqual(w.store.getSetting("omo-check.pending-notices"), "[]");
	}) },
	{ name: "the-only-card-of-a-night-rings-in-the-morning", run: (m) => world(m, "en", (w) => {
		w.clock.now = NIGHT;
		w.phones.connectDevice(phoneOf("a1"), "a");
		const work = w.work(true);
		const { id } = w.card({ workId: work.id, scope: `work:${work.id}`, sourceSessionPath: work.sessionPath, sourceCommandSeq: 1 });
		w.night.allow({ v: 1, id: "e-1", ts: "", conv: "main", type: "action.request", data: { decisionId: id } });
		w.clock.now = MORNING;
		w.night.tick();
		w.night.tick();
		strictEqual(w.rung.length, 1);
		deepStrictEqual(w.published, ["e-1"]);
		strictEqual(w.store.getSetting("omo-check.pending-notices"), "[]");
	}) },
	{ name: "the-other-connection-of-a-device-gets-a-card-the-first-one-did-not-acknowledge", run: (m) => world(m, "en", (w) => {
		const first = phoneOf("a1");
		w.phones.connectDevice(first, "a");
		w.phones.connectDevice(phoneOf("a2"), "a");
		w.card();
		w.phones.refresh();
		w.phones.disconnectDevice(phoneOf("web"));
		deepStrictEqual(w.rung.map(({ phone }) => phone), ["a1"]);
		w.phones.disconnectDevice(first);
		deepStrictEqual(w.rung.map(({ phone }) => phone), ["a1", "a2"]);
	}) },
	{ name: "a-security-card-gives-only-its-repository-and-counts", run: ({ guard }) => {
		deepStrictEqual(guard.guardCardFacts(`Repository: a: b\nFindings by rule: ipv4 8, private-term 12 (20)\n\n- email a.txt:1 ${VALUE} 7`), { repository: "a: b", rules: [["ipv4", 8], ["private-term", 12]] });
		deepStrictEqual(guard.guardCardFacts("저장소: demo\n규칙별 건수: email 8 (8)"), { repository: "demo", rules: [["email", 8]] });
		deepStrictEqual(guard.guardCardFacts("Repository: demo\nReason: email 8"), { repository: "demo", rules: [] });
		strictEqual(guard.guardCardFacts(`${VALUE}\nRepository: demo`), null);
	} },
	{ name: "a-security-card-of-another-form-quotes-nothing", run: (m) => world(m, "en", (w) => {
		w.guardCard(`Git security check\n${VALUE}`);
		deepStrictEqual(shownWords(w.waiting()), ["Git security check\nAnswer it in the inbox."]);
	}) },
	{ name: "a-schedule-card-of-an-existing-schedule-names-it", run: (m) => world(m, "en", (w) => {
		const run = w.store.createScheduledRun({ name: "Evening check", rule: { kind: "daily", time: "21:00" }, contentKind: "text", content: COMMAND, cwd: "/repo", scriptTimeoutS: 60, workLimitMin: 60, enabled: true, timeZone: "Asia/Seoul", createdBy: "web" } as never, new Date(MORNING).toISOString());
		const propose = (scheduleId: string) => w.store.createScheduledRunProposal({ ownerConv: "main", sourceRequestId: `p-${scheduleId}`, digest: "d", payload: { purpose: "scheduled_run_proposal", title: "Delete it?", detail: COMMAND },
			proposal: { action: "delete", scheduleId, expectedRevision: 1, fields: null, timeZone: "Asia/Seoul" } });
		propose(run.id);
		propose("gone");
		deepStrictEqual(shownWords(w.waiting()).sort(), ["Delete it?\nAnswer it in the inbox.", "Delete it?\nName: Evening check"]);
	}) },
	{ name: "a-question-without-a-title-or-lines-still-says-what-it-is", run: (m) => world(m, "ko", (w) => {
		w.card({ method: "question", payload: { title: "  ", questions: [] } });
		w.card({ method: "question", payload: { title: " Database ", detail: " Pick one " } });
		deepStrictEqual(shownWords(w.waiting()).sort(), ["Database\nPick one", "답변이 필요합니다\n답변이 필요합니다"]);
	}) },
	{ name: "the-tool-names-are-the-ones-of-the-web-card", run: ({ text, web }) => {
		for (const [name, words] of Object.entries(text.TOOL_NAMES)) for (const lang of ["en", "ko"] as const) {
			strictEqual((web.default as unknown as Record<string, Record<string, string>>)[lang]![`decisions.tool.name.${name}`], words[lang], `${name} ${lang}`);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/card-notices.ts", anchor: "const fields = (value: unknown)", lines: 6 },
	{ file: "src/card-notices.ts", anchor: "export function waitingCards(" },
	{ file: "src/card-notices.ts", anchor: "function cardWords(" },
	{ file: "src/card-notices.ts", anchor: "function questionWords(" },
	{ file: "src/card-notices.ts", anchor: "function guardText(" },
	{ file: "src/question-notifications.ts", anchor: "export class QuestionNotifications<" },
	{ file: "src/omo-check-notifications.ts", anchor: "private releasable(event: Envelope)" },
	{ file: "src/omo-check-notifications.ts", anchor: "due(): Decision[] {" },
	{ file: "src/omo-check-notifications.ts", anchor: "tick(): void {" },
	{ file: "src/security/git-guard.ts", anchor: "export function guardCardFacts(" },
	{ file: "src/security-check.ts", anchor: "export function labelledFindings(" },
	{ file: "src/store.ts", anchor: "awaitingDecisions(): Decision[] {" },
];

export const load = async (src: string): Promise<Modules> => ({
	notices: await import(join(src, "card-notices.ts")),
	question: await import(join(src, "question-notifications.ts")),
	night: await import(join(src, "omo-check-notifications.ts")),
	store: await import(join(src, "store.ts")),
	text: await import(join(src, "server-text.ts")),
	guard: await import(join(src, "security/git-guard.ts")),
	check: await import(join(src, "security-check.ts")),
	web: await import(join(import.meta.dir, "../../web/i18n/decisions.js")),
}) as Modules;
