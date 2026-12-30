// Demo driver for test/preview/work-status-server.ts: fake gateway work status fed through the real web/workstatus.js
// and web/workstatus-gl.js, with a control panel for each state and signal. ?nogl shows the fallback without WebGL.
import {
	applyWorkStatusEvent, applyWorkStatusSnapshot, beginGeneration, createWorkStatus, endGeneration, foldLabel, readFolded,
	drawnFigures, renderWorkStatus, setHubEffects, signalUserMessage, workStatusView, writeFolded,
} from "/workstatus.js";
import { editNickname, nicknameInitial, readNickname, writeNickname } from "/profile.js";
import { getLanguage, setLanguage } from "/i18n.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// ?lang=en or ?lang=ko draws the cards in that UI language.
if (params.has("lang")) setLanguage(params.get("lang"));
const conversations = [["main", "main"], ["c2", "웹 상태창 디자인"], ["c3", "안드로이드 빌드"], ["c4", "주간 리포트"], ["c5", "NAS 동기화"]];
const titles = new Map(conversations);
$("conv-list").replaceChildren(...conversations.map(([id, title], i) => {
	const li = document.createElement("li");
	li.textContent = `# ${title}`;
	if (i === 0) li.className = "active";
	return li;
}));
$("omo-status").textContent = "preview";
$("omo-status").classList.add("ok");
$("conn-status").textContent = "미리보기 (가짜 데이터)";
let nickname = readNickname(localStorage);
function applyNickname() {
	document.querySelector(".me-name").textContent = nickname;
	document.querySelector(".me .me-avatar").textContent = nicknameInitial(nickname);
	for (const name of document.querySelectorAll(".msg.mine .msg-name")) name.textContent = nickname;
	for (const avatar of document.querySelectorAll(".msg.mine .me-avatar")) avatar.textContent = nicknameInitial(nickname);
	parts.userName = nickname;
	render();
}
document.querySelector(".me").addEventListener("dblclick", () => {
	editNickname(document.querySelector(".me-name"), nickname, (value) => {
		nickname = writeNickname(localStorage, value);
		queueMicrotask(applyNickname);
		return nickname;
	});
});

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const parts = {
	graph: $("work-status-graph"), caption: $("work-status-caption"), more: $("work-status-more"), list: $("work-status-list"),
	tip: $("work-status-tip"), region: $("work-status"), onDismiss: (id) => { board = board.map((slot) => (slot?.id === id ? null : slot)); publish(); },
};
const iso = (secondsAgo = 0) => new Date(Date.now() - secondsAgo * 1000).toISOString();
let seq = 0;
const work = (title, state, conv = "c2", extra = {}) => ({ kind: "work", id: `w${++seq}`, conv, title, state, updatedAt: iso(seq * 70), reported: 0, ...extra });
let mainState = "running";
let queued = 0;
let board = [
	work("웹 작업 상태창 파티클 디자인", "running"),
	work("안드로이드 빌드 검증과 테스트", "running", "c3"),
	work("주간 리포트 정리", "completed", "c4"),
	work("NAS 동기화 설정 확인", "waiting_input", "c5"),
	work("게이트웨이 로그 분석", "broken", "c2", { note: "15분 동안 응답이 없어 고장으로 판정했습니다." }),
	null,
];
const status = createWorkStatus();
let generation = beginGeneration(status);
let rev = 1;
let signatures = new Map();
let effects = null;
let folded = readFolded(localStorage);

function payload() {
	return { rev, items: [{ kind: "session", id: "main", conv: "main", title: "main", state: mainState, updatedAt: iso() }, ...board.filter(Boolean)], slots: board, queued };
}

function motion() {
	return !reducedMotion.matches && !parts.region.classList.contains("ws-folded");
}

function render() {
	signatures = renderWorkStatus(parts, workStatusView(status, titles, Date.now()), signatures, motion());
}

function publish() {
	rev += 1;
	applyWorkStatusEvent(status, generation, payload());
	render();
}

function syncFold() {
	parts.region.classList.toggle("ws-folded", folded);
	const button = $("work-status-fold");
	button.setAttribute("aria-expanded", String(!folded));
	button.setAttribute("aria-label", foldLabel(folded));
	button.title = foldLabel(folded);
	const drawing = parts.graph.querySelector(":scope > svg.ws-svg");
	effects?.setActive(!folded);
	if (folded) drawing?.pauseAnimations();
	else drawing?.unpauseAnimations();
}

$("work-status-fold").addEventListener("click", () => {
	folded = !folded;
	writeFolded(localStorage, folded);
	parts.region.classList.add("ws-animate");
	syncFold();
	render();
});

applyWorkStatusSnapshot(status, generation, { workStatus: payload() });
syncFold();
applyNickname();
$("messages").insertAdjacentHTML("afterbegin", `<div class="msg mine"><div class="avatar me-avatar"></div><div class="msg-body"><div class="msg-head"><span class="msg-name"></span><span class="msg-time">오전 9:20</span></div><div class="msg-text">작업 상태창 디자인 미리보기입니다. 프로필을 더블클릭하면 닉네임을 바꿀 수 있습니다.</div></div></div>`);
applyNickname();

if (!params.has("nogl")) {
	import("/workstatus-gl.js")
		.then(({ createHubEffects }) => createHubEffects(parts.graph, { reducedMotion, figures: drawnFigures(), iconUrl: "zigmini-profile.svg" }))
		.then((fx) => {
			if (!fx) return;
			effects = fx;
			setHubEffects(fx);
			syncFold();
			render();
		});
}

const emptyIndex = () => board.findIndex((slot) => slot === null);
const pick = (states) => {
	const found = board.map((slot, i) => [slot, i]).filter(([slot]) => slot && states.includes(slot.state));
	return found.length ? found[Math.floor(Math.random() * found.length)][1] : -1;
};
const NEW_TITLES = ["음성 응답 지연 조사", "확인함 정렬 개선", "TTS 커스텀 음성 학습", "세션 회전 점검", "배포 체크리스트 작성", "메모 이미지 정리"];
// Bug 765: the notes the gateway sends for a merge wait, a stopped work and a work that runs without a record, in the page's language.
const notes = {
	en: { waiting: "Finished its part. Waiting for the work it is bundled with to go into dev: Tour and manual bundle", stopped: "Stopped 12 min ago. Last report: Fixing the screen", unresponsive: "Running, but no record for 14 min" },
	ko: { waiting: "맡은 일을 마치고, 함께 묶인 작업이 dev에 들어가기를 기다립니다: 투어와 매뉴얼 묶음", stopped: "12분 전에 멈췄습니다. 마지막 보고: 화면을 고치는 중", unresponsive: "실행 중인데 14분째 기록이 없습니다" },
}[getLanguage()];
const actions = {
	"지그 작업 중 ↔ 쉬는 중": () => { mainState = mainState === "running" ? "idle" : "running"; publish(); },
	"작업 지시 (새 작업)": () => {
		const i = emptyIndex();
		if (i < 0) { queued += 1; publish(); return; }
		board[i] = work(NEW_TITLES[seq % NEW_TITLES.length], "running", "c2", { updatedAt: iso() });
		publish();
	},
	"결과 전달 (작업 → 지그)": () => {
		const i = pick(["running", "waiting", "waiting_input", "completed"]);
		if (i < 0) return;
		board[i] = { ...board[i], reported: board[i].reported + 1, updatedAt: iso() };
		publish();
	},
	"사용자 메시지 (나 → 지그)": () => signalUserMessage(parts, motion()),
	"작업 완료": () => setState(["running", "waiting_input", "waiting"], "completed"),
	"작업 실패": () => setState(["running", "waiting"], "failed"),
	"대기 중": () => setState(["running"], "waiting", notes.waiting),
	"응답 없음": () => setState(["running"], "unresponsive", notes.unresponsive),
	"멈춤": () => setState(["running"], "unresponsive", notes.stopped, { stopped: true }),
	"고장": () => setState(["running", "unresponsive"], "broken", "응답 없이 15분이 지나 고장으로 판정했습니다."),
	"하위 작업 대기": () => setState(["running"], "waiting", undefined, { waitingFor: "children" }),
	"다른 작업 대기": () => setState(["running"], "waiting", "남은 일을 다른 작업이 맡았습니다: 보고서 초안", { waitingFor: "work" }),
	"대기 +1": () => { queued += 1; publish(); },
	"대기 비우기": () => { queued = 0; publish(); },
	"연결 끊김 ↔ 복구": () => {
		if (status.current) { endGeneration(status, generation); render(); return; }
		generation = beginGeneration(status);
		applyWorkStatusSnapshot(status, generation, { workStatus: payload() });
		render();
	},
};

function setState(from, state, note, extra) {
	const i = pick(from);
	if (i < 0) return;
	const next = { ...board[i], state, updatedAt: iso() };
	delete next.note;
	delete next.waitingFor;
	delete next.stopped;
	if (note) next.note = note;
	board[i] = { ...next, ...extra };
	publish();
}

const panel = document.createElement("section");
panel.className = "demo-panel";
panel.innerHTML = `<h2>작업 상태 디자인 미리보기</h2><p>가짜 데이터입니다. 버튼으로 상태와 신호를 재현합니다. 끝난 카드를 누르면 칸이 비워집니다.</p>`;
const buttons = document.createElement("div");
buttons.className = "demo-buttons";
for (const [label, run] of Object.entries(actions)) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "text-btn";
	button.textContent = label;
	button.addEventListener("click", run);
	buttons.append(button);
}
let auto = null;
const autoButton = document.createElement("button");
autoButton.type = "button";
autoButton.className = "text-btn";
const syncAuto = () => { autoButton.textContent = auto ? "자동 재생 끄기" : "자동 재생 켜기"; };
autoButton.addEventListener("click", () => {
	if (auto) { clearInterval(auto); auto = null; }
	else {
		auto = setInterval(() => {
			const keys = ["작업 지시 (새 작업)", "결과 전달 (작업 → 지그)", "사용자 메시지 (나 → 지그)", "작업 완료", "결과 전달 (작업 → 지그)"];
			actions[keys[Math.floor(Math.random() * keys.length)]]();
		}, 2600);
	}
	syncAuto();
});
syncAuto();
buttons.append(autoButton);
const glLink = document.createElement("a");
glLink.className = "demo-link";
glLink.href = params.has("nogl") ? "/" : "/?nogl";
glLink.textContent = params.has("nogl") ? "WebGL 켜고 보기" : "WebGL 없이 보기 (대체 화면)";
panel.append(buttons, glLink);
$("messages").append(panel);
