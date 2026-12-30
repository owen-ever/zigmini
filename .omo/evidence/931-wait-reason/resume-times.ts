// Bug 931: how long a stopped gateway work stood still before it moved again. Read only.
// Run from the worktree: bun run heavy test --clean-env -- bun .omo/evidence/931-wait-reason/resume-times.ts [spot.json]
import { createReadStream, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { LIFECYCLE_ACTIVE, LIFECYCLE_ENTRY } from "../../../src/engine/session-record";
import { parseWorkEnvelope } from "../../../src/work-envelope";

const DIR = join(homedir(), ".zigmini-gateway/omo-agent/sessions");
const MIN = 60_000, HOUR = 60 * MIN;
const WAIT_ORDER = /기다리|대기|멈춰|\b(wait|hold|stop)/i;
const WAIT_REPORT = /기다|대기|차례|머지|답|wait/i;
const TRIGGERS: Record<string, string> = {
	"senpi-terminal:notification": "백그라운드 명령", "senpi-codemode:notification": "백그라운드 셀",
	"senpi-monitor:notification": "모니터", "senpi-task.usage": "하위 작업", "omo-senpi:wake": "하위 작업",
	"senpi-terminal:restore-digest": "재시작 복원", "zgw:engine-handoff": "엔진 교체", "goal-continuation": "목표 이어가기",
};
type End = "메인(보고 요청)" | "메인(보고 불요)" | "사용자" | "게이트웨이 알림" | "감시 상태 요청" | "스스로";
const ENDS: End[] = ["메인(보고 요청)", "메인(보고 불요)", "사용자", "게이트웨이 알림", "감시 상태 요청", "스스로"];
type Ev = { t: number; file: string; line: number } & (
	| { k: "msg"; role: string; end: End | null; main: boolean; waitOrder: boolean }
	| { k: "report"; kind: string; waits: boolean }
	| { k: "life"; state: string }
	| { k: "trigger"; name: string });

function command(content: unknown): { end: End; main: boolean; waitOrder: boolean } {
	const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((p) => p?.text ?? "").join("") : "";
	const envelope = parseWorkEnvelope(text);
	if (envelope === null) return { end: "사용자", main: false, waitOrder: false };
	const p = (envelope.payload ?? {}) as Record<string, unknown>;
	if (p.author === "user" || p.response !== undefined) return { end: "사용자", main: false, waitOrder: false };
	if (p.watcher === "status_request") return { end: "감시 상태 요청", main: false, waitOrder: false };
	if (p.notice !== undefined || p.watcher !== undefined) return { end: "게이트웨이 알림", main: false, waitOrder: false };
	if (p.report === "none") return { end: "메인(보고 불요)", main: true, waitOrder: WAIT_ORDER.test(String(p.instructions ?? "")) };
	return { end: "메인(보고 요청)", main: true, waitOrder: false };
}

const files = readdirSync(DIR).filter((f) => /^zgw-work-.*\.jsonl$/.test(f)).sort();
const works = new Map<string, Ev[]>();
const filesOfWork = new Map<string, number>();
let bytes = 0, badLines = 0, first = Infinity, last = -Infinity;
for (const file of files) {
	bytes += statSync(join(DIR, file)).size;
	const events: Ev[] = [];
	let workId: string | null = null, line = 0;
	for await (const raw of createInterface({ input: createReadStream(join(DIR, file)), crlfDelay: Infinity })) {
		line++;
		let e: any;
		try { e = JSON.parse(raw); } catch { badLines++; continue; }
		const t = Date.parse(e.timestamp);
		if (!Number.isFinite(t)) continue;
		first = Math.min(first, t); last = Math.max(last, t);
		const at = { t, file, line };
		if (e.type === "message") {
			const role = String(e.message?.role);
			const c = role === "user" ? command(e.message.content) : { end: null, main: false, waitOrder: false };
			if (workId === null && role === "user") {
				const content = e.message.content;
				const env = parseWorkEnvelope(typeof content === "string" ? content : content?.map((p: any) => p?.text ?? "").join(""));
				if (typeof env?.work_id === "string") workId = env.work_id;
			}
			events.push({ ...at, k: "msg", role, ...c });
		} else if (e.customType === "zgw.work_report" && typeof e.data?.kind === "string") {
			events.push({ ...at, k: "report", kind: e.data.kind, waits: WAIT_REPORT.test(String(e.data.summary ?? "")) });
		} else if (e.customType === LIFECYCLE_ENTRY && typeof e.data?.state === "string") {
			events.push({ ...at, k: "life", state: e.data.state });
		} else if (e.type === "custom_message" && TRIGGERS[e.customType] !== undefined) {
			events.push({ ...at, k: "trigger", name: TRIGGERS[e.customType]! });
		}
	}
	const key = workId ?? file;
	filesOfWork.set(key, (filesOfWork.get(key) ?? 0) + 1);
	const all = works.get(key);
	if (all) for (const ev of events) all.push(ev); else works.set(key, events);
}

type Stop = { work: string; gap: number; end: End; self: string | null; told: boolean; waits: boolean; a: Ev; b: Ev | null };
const resumed: Stop[] = [], open: Stop[] = [];
let resumedAlt = 0, resumedAltLong = 0;
const now = Date.now();
for (const [work, events] of works) {
	events.sort((x, y) => x.t - y.t);
	const life = events.filter((e) => e.k === "life") as Extract<Ev, { k: "life" }>[];
	const stateAt = (t: number) => { let s: string | null = null; for (const l of life) { if (l.t > t) break; s = l.state; } return s; };
	const active = (s: string | null) => s !== null && LIFECYCLE_ACTIVE.has(s);
	let report: Extract<Ev, { k: "report" }> | null = null;
	let lastMainWait = false, orderedSinceReport = false;
	let prev = -1;
	const activity = (e: Ev) => e.k === "msg" || e.k === "report";
	const see = (e: Ev) => {
		if (e.k === "report") { report = e; orderedSinceReport = false; }
		if (e.k === "msg" && e.main) { lastMainWait = e.waitOrder; if (e.waitOrder) orderedSinceReport = true; }
	};
	for (let i = 0; i < events.length; i++) {
		const b = events[i]!;
		if (!activity(b)) continue;
		const a = prev >= 0 ? events[prev]! : null;
		const r = report as Extract<Ev, { k: "report" }> | null;
		if (a && b.t - a.t >= 10 * MIN && r?.kind === "progress") {
			const gap = b.t - a.t;
			if (!active(stateAt(a.t + MIN))) { resumedAlt++; if (gap > 3 * HOUR) resumedAltLong++; }
			if (!active(stateAt(b.t - MIN))) {
				// The command that woke the session can follow a late tool result by a moment.
				let user: Extract<Ev, { k: "msg" }> | undefined;
				for (let j = i; j < events.length && events[j]!.t - b.t <= MIN; j++) {
					const e = events[j]!;
					if (e.k === "msg" && e.role === "assistant") break;
					if (e.k === "msg" && e.role === "user") { user = e; break; }
				}
				let self: string | null = null;
				if (!user) {
					self = "신호 기록 없음";
					for (let j = prev + 1; j < i; j++) { const e = events[j]!; if (e.k === "trigger") self = e.name; }
				}
				resumed.push({ work, gap, end: user ? user.end! : "스스로", self, told: lastMainWait || orderedSinceReport, waits: r.waits, a, b });
			}
		}
		see(b); prev = i;
	}
	const a = prev >= 0 ? events[prev]! : null;
	const r = report as Extract<Ev, { k: "report" }> | null;
	if (a && r?.kind === "progress" && now - a.t >= 10 * MIN && !active(life.at(-1)?.state ?? null)) {
		open.push({ work, gap: now - a.t, end: "스스로", self: null, told: lastMainWait || orderedSinceReport, waits: r.waits, a, b: null });
	}
}

const BUCKETS: [string, number][] = [["10분~1시간", HOUR], ["1~3시간", 3 * HOUR], ["3~6시간", 6 * HOUR], ["6~24시간", 24 * HOUR], ["24시간 초과", Infinity]];
const bucket = (g: number) => BUCKETS.findIndex(([, max]) => g <= max);
const pct = (n: number, d: number) => d === 0 ? "0%" : (100 * n / d).toFixed(1) + "%";
const kst = (t: number) => new Date(t + 9 * HOUR).toISOString().slice(0, 16).replace("T", " ");
function table(stops: Stop[]): string {
	const rows = BUCKETS.map(([name], i) => {
		const in_ = stops.filter((s) => bucket(s.gap) === i);
		return "| " + [name, ...ENDS.map((e) => in_.filter((s) => s.end === e).length), in_.length].join(" | ") + " |";
	});
	const total = "| 합계 | " + ENDS.map((e) => stops.filter((s) => s.end === e).length).join(" | ") + " | " + stops.length + " |";
	return ["| 멈춘 시간 | " + ENDS.join(" | ") + " | 합계 |", "|" + "---|".repeat(ENDS.length + 2), ...rows, total].join("\n");
}
const unexplained = resumed.filter((s) => !s.told && !s.waits);
const long = unexplained.filter((s) => s.gap > 3 * HOUR).sort((x, y) => x.a.t - y.a.t);
const longSelf = long.filter((s) => s.end === "스스로").length;
const longMain = long.filter((s) => s.end === "메인(보고 요청)" || s.end === "메인(보고 불요)").length;
const openRow = (stops: Stop[]) => BUCKETS.map((_, i) => stops.filter((s) => bucket(s.gap) === i).length).join(" | ");
const selfKinds = new Map<string, number>();
for (const s of unexplained) if (s.self) selfKinds.set(s.self, (selfKinds.get(s.self) ?? 0) + 1);
const multi = [...filesOfWork.values()].filter((n) => n > 1).length;
const name = (s: Stop) => s.end === "스스로" ? "스스로(" + s.self + ")" : s.end;

const md = [
	"# 멈춘 작업이 다시 움직이기까지 걸린 시간 (버그 931)",
	"",
	"재현: 작업트리에서 `bun run heavy test --clean-env -- bun .omo/evidence/931-wait-reason/resume-times.ts` (읽기 전용)",
	"측정 시각(KST): " + kst(now),
	"",
	"## 대상",
	"- 기록 기간(KST): " + kst(first) + " ~ " + kst(last),
	"- 세션 파일 " + files.length + "개, " + (bytes / 2 ** 30).toFixed(2) + " GiB. 작업 " + works.size + "개. 파일이 둘 이상인 작업 " + multi + "개(시간순으로 합침).",
	"- 읽지 못한 줄: " + badLines,
	"",
	"## 정의",
	"- 정지: 활동(message, 작업 보고) 사이가 10분 이상이고, 그때 lifecycle이 실행 중 상태가 아니며, 직전 작업 보고가 progress인 구간.",
	"- lifecycle은 재개 1분 전의 마지막 값을 씁니다(재개 때 쓰는 running을 빼기 위해).",
	"- 대기 지시: 직전 메인 지시가 대기 문구가 있는 보고 불요 지시이거나, 마지막 보고 뒤에 그런 지시가 있었던 경우. 문구 패턴으로만 판정합니다.",
	"- 대기 보고: 직전 progress 보고 요약이 패턴(기다|대기|차례|머지|답|wait)에 맞는 경우. '머지', '답'은 범위가 넓어 실제 대기보다 많이 잡을 수 있습니다.",
	"- 사용자: 사용자가 쓴 말, 결정 질문의 답, 봉투 없는 입력.",
	"",
	"## 재개한 정지: 전체 (" + resumed.length + "건)",
	table(resumed),
	"",
	"## 재개한 정지: 대기 지시·대기 보고 제외 (" + unexplained.length + "건)",
	"제외 " + (resumed.length - unexplained.length) + "건 (대기 지시 " + resumed.filter((s) => s.told).length + ", 대기 보고 " + resumed.filter((s) => s.waits).length + ", 겹침 있음).",
	"",
	table(unexplained),
	"",
	"'스스로'의 신호 종류: " + ([...selfKinds].map(([k, n]) => k + " " + n).join(", ") || "없음"),
	"",
	"## 핵심 수치",
	"- 이유 없이 멈췄다가 재개한 " + unexplained.length + "건 중 3시간을 넘겨 재개한 것: " + long.length + "건 (" + pct(long.length, unexplained.length) + ").",
	"- 그 " + long.length + "건 중 스스로 재개 " + longSelf + "건, 메인 지시로 재개 " + longMain + "건(보고 요청 " + long.filter((s) => s.end === "메인(보고 요청)").length + ", 보고 불요 " + long.filter((s) => s.end === "메인(보고 불요)").length + "). 합 " + (longSelf + longMain) + "건 (" + pct(longSelf + longMain, long.length) + ").",
	"- 참고: lifecycle을 정지 시작 1분 뒤 값으로 판정하면 재개 정지 " + resumedAlt + "건(제외 전), 3시간 초과 " + resumedAltLong + "건.",
	"",
	"## 끝내 재개하지 않은 정지 (파일 끝, 측정 시각까지)",
	"| 구분 | " + BUCKETS.map(([n]) => n).join(" | ") + " | 합계 |",
	"|" + "---|".repeat(BUCKETS.length + 2),
	"| 전체 | " + openRow(open) + " | " + open.length + " |",
	"| 대기 제외 | " + openRow(open.filter((s) => !s.told && !s.waits)) + " | " + open.filter((s) => !s.told && !s.waits).length + " |",
	"",
	"이 표의 작업은 게이트웨이 저장소에서 이미 닫혔을 수 있습니다. 세션 기록만 봤습니다.",
	"",
	"## 3시간을 넘겨 재개한 정지 (대기 제외, " + long.length + "건)",
	"| 작업 | 멈춘 시간(시간) | 끝낸 것 | 정지 시작(KST) |",
	"|---|---|---|---|",
	...long.map((s) => "| " + s.work.slice(0, 8) + " | " + (s.gap / HOUR).toFixed(1) + " | " + name(s) + " | " + kst(s.a.t) + " |"),
	"",
].join("\n");
writeFileSync(join(import.meta.dir, "resume-times.md"), md);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(long.map((s) => ({ work: s.work.slice(0, 8), hours: s.gap / HOUR, a: [s.a.file, s.a.line], b: [s.b!.file, s.b!.line] }))));
console.log(md.slice(0, md.indexOf("## 3시간을 넘겨")));
console.log("long rows:", long.length);
