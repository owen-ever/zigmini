import { ClapDetector } from "./clap.js";
import { renderDiagramMarkdown } from "./diagram.js";
import { setupMemo } from "./memo.js";
import { setupAutoCopy } from "./autocopy.js";
import { setupWorkIdCopy } from "./workid.js";
import { parseOptionCommand } from "./commands.js";
import {
	applyDecision, applyPage, applyUpdate, badgeCount, beginDetailGeneration, beginDetailLoad, beginPageReset, beginSubmit, buildRequest,
	canDismiss, composeResponse, confirmLatest, createInbox,
	actionMatchesDecision, decisionById, decisionForAction, decisionForCard, dropSocketSubmissions, endSocketActionSubmit, endSocketSubmit, endSubmit, failDetailLoad,
	finishDetailLoad, forgetDecision, INBOX_PAGE, interpretAnswerResponse,
	isReviewRequired, isSubmitting, isUnresolved, noteConflict, originalActionId, originalChoices, presentation, pruneDetails, questionTitle, reference,
	sortedDecisions, speechTextForTurn, dismissMode, DISMISS_TEXT,
	STATUS_LABELS, submitKey, bindingLabel, waitReason, sourceContext,
} from "./decisions.js";
import { chatTurnEndLine, describeEvent } from "./devlog.js";
import { applyActivityEvent, applyActivitySnapshot, beginGeneration, createActivity, endGeneration, isBusy, isUnknown } from "./activity.js";
import { commandInsertText, filterCommands, SOURCE_LABELS, slashQuery, WEB_COMMANDS } from "./slash.js";
import {
	applyWorkStatusEvent, applyWorkStatusSnapshot, beginGeneration as beginStatusGeneration, createWorkStatus,
	endGeneration as endStatusGeneration, foldLabel, readFolded, renderWorkStatus, setHubEffects, signalUserMessage, workStatusView, writeFolded,
} from "./workstatus.js";
import {
	AGENT_NAME_WIDTH, agentNameFits, editNickname, iconAgentRows, nameAgentRows, nicknameInitial, readAgentName, readNickname, renderAgentAvatar,
	writeAgentName, writeNickname,
} from "./profile.js";
import { agentIconUrl, editAgentIcon, readAgentIcon, writeAgentIcon } from "./agent-icon.js";
import { hasTextSelection, panelShortcut } from "./shortcuts.js";
import { decisionCommand, lastSentLabel, lastSentTooltip, nextLastSent } from "./lastsent.js";
import { installTooltips } from "./tooltip.js";
import { placeRow, unseenEvents } from "./chatorder.js";
import { createTurnStats } from "./turn-stats.js";
import { cardsOfDecision } from "./cardbind.js";
import { createRecall, recallKey, resetRecall } from "./recall.js";
import {
	addReference, clearReferences, createReferences, inputData, markReferenceable, planSend, referenceSeqs, referenceSource, removeReference,
	renderReferenceTray, ROLE_LABELS, rowSource, sentReferenceBlock, sentReferences,
} from "./reference.js";
import { encodeWav, isCancelWord, isTripleHey, matchWake } from "./wake.js";
import {
	CLAP_KEY, fetchVoiceEnabled, installStatusWith, needsVoice, optionStatusLine, restorePlan, TTS_KEY, visibleCommands, VOICE_DISABLED_LINE,
	VOICE_INSTALL_PATH, VOICE_OFF_CLASS, VOICE_SETTING_PATH, voiceEnabledFrom, voiceInstallView, voiceSettingRequest, voiceToggleView,
} from "./voice.js";
import { createEnrollment, NO_DEVICES_LINE, REVOKE_ARMED_LABEL, REVOKE_LABEL } from "./enroll.js";
import { canUpdate, checkFailedLine, noticeLine, parseNotice, progressLine, questionGate, resultLine, UPDATE_CHECK_PATH, UPDATE_CONSENT_PATH, UPDATE_PATH, UPDATE_STATE_PATH, UPDATE_STATUS_PATH, updateStep, updateView } from "./update.js";
import { createAppDownload } from "./app-download.js";
import { setupNotificationSettings } from "./notifications.js";
import { cleanRequest, cleanResultLine, formatBytes, GC_CLEAN_PATH, GC_PATH, gcView, selectAllState, selectAllTarget } from "./gc.js";
import {
	applyPersonaApplied, applyPersonaUpdate, clearField, cloneRequest, DEFAULTS_PATH, DELETE_HINT, deleteEnabled, deleteRequest, editorRows, editorState,
	EMPTY_FILES_LINE, EMPTY_PERSONAS_LINE, EMPTY_TRASH_LINE, errorLine, fileRows, filesPath, headerView, mainConversations, PERSONAS_PATH,
	restoreRequest, saveRequest, setBody, setField, setUnknownRaw, sidebarItems, sourceUploadPath, STALE_TITLE, TRASH_PATH, trashRows, validateEditor, widgetValue,
} from "./personas.js";
import { manualFailureText, manualLinkLang, manualUrl, otherLang } from "./manual.js";
import { canRestoreHeld, completeDetail, createAllowedValues, createSecurityBaseline, createSecurityInbox, repoAllowed, repoScopeBlock } from "./security-inbox.js";

installTooltips(document, window);

const $ = (id) => document.getElementById(id);
const state = {
	conversations: [],
	current: "main",
	pendingByConv: new Map(),
	liveItems: new Map(),
	running: new Set(),
	sessionTransitions: new Set(),
	ws: null,
};
// Work activity the gateway reports per conversation (snapshot + activity.updated). It drives the avatar only;
// state.running stays the sole input of #interrupt, and history pages never write here.
const activity = createActivity();
const turnStats = createTurnStats();
const HISTORY_PAGE = 100;
// Loaded window of the current conversation's stored events (by seq), for resuming after a reconnect and paging back.
let hist = { conv: null, oldest: null, newest: 0, hasMore: false, loading: false, seen: new Set() };
const historyRequests = [];
const resolvedSeen = new Map();
// While older history is rendered, output goes to this detached container instead of the message list.
let sink = null;
let sinkSkip = null;
// Bug 82: the seq of the event renderEvent is drawing (null when it has none), and whether out() places a streaming row.
let renderSeq = null;
let liveOut = false;

function out(node) {
	placeRow(sink ?? els.messages, node, renderSeq ?? (liveOut ? null : hist.newest));
}

function renderInterrupt() {
	$("interrupt").hidden = !state.running.has(state.current);
}

function renderActivity() {
	$("head-avatar").classList.toggle("busy", isBusy(activity, state.current));
	renderOmo();
}

// The profile nickname names the user's messages, the profile and the 작업 상태 user card; double-click the profile to edit.
// The gateway keeps it (/api/profile, `profile.updated`); localStorage is only this browser's cache for the first paint.
let nickname = readNickname(localStorage);
// The agent's (gateway main) name sits beside it with the same editing; the main session reads it from the gateway.
let agentName = readAgentName(localStorage);
// The agent's icon (improvement 60): the gateway's icon version, null for the default Zig icon.
let agentIcon = readAgentIcon(localStorage);

/** The agent's chat bubble avatar image (improvement 87): the gateway icon, else the default Zig icon the sidebar shows. */
function bubbleIconUrl() {
	return agentIconUrl(agentIcon);
}

/** The reference labels: the agent's references carry the agent's current name. */
function roleLabels() {
	return { ...ROLE_LABELS, assistant: agentName };
}

function receiveProfile(data) {
	if (data && "agentIcon" in data && (data.agentIcon ?? null) !== agentIcon) {
		agentIcon = writeAgentIcon(localStorage, data.agentIcon);
		applyAgentIcon();
	}
	if (typeof data?.agentName === "string") {
		agentName = writeAgentName(localStorage, data.agentName);
		applyAgentName();
	}
	if (typeof data?.nickname !== "string") return;
	nickname = writeNickname(localStorage, data.nickname);
	applyNickname();
}

async function saveProfile(patch, failure) {
	try {
		const res = await fetch("/api/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
		if (!res.ok) throw new Error(`http_${res.status}`);
		receiveProfile(await res.json());
	} catch (error) {
		console.warn("profile save:", error);
		systemLine(failure, true);
	}
}

function applyNickname() {
	const initial = nicknameInitial(nickname);
	const nameEl = document.querySelector("#owner-profile .me-name");
	if (!nameEl.querySelector("input")) nameEl.textContent = nickname;
	document.querySelector("#owner-profile .me-avatar").textContent = initial;
	for (const row of document.querySelectorAll(".msg.mine")) {
		const name = row.querySelector(".msg-name");
		if (name) name.textContent = nickname;
		const avatar = row.querySelector(".me-avatar");
		if (avatar) avatar.textContent = initial;
	}
	statusParts.userName = nickname;
	renderWorkStatusAll();
}

function applyAgentIcon() {
	const url = agentIconUrl(agentIcon);
	for (const img of document.querySelectorAll("#agent-profile .agent-avatar img, #head-avatar, #status-back img")) {
		img.src = url;
		img.classList.toggle("custom-icon", Boolean(agentIcon));
	}
	iconAgentRows(document.querySelectorAll(".msg:not(.mine)"), bubbleIconUrl());
	hubEffects?.setIcon(url);
}

/** PUT or DELETE /api/profile/icon; a failure rejects with the message the icon editor shows. */
async function changeAgentIcon(method, body) {
	const res = await fetch("/api/profile/icon", { method, body, headers: body ? { "content-type": body.type } : {} }).catch(() => null);
	const data = await res?.json().catch(() => null);
	if (!res?.ok) {
		const reason = { icon_too_large: "이미지가 1MB보다 큽니다.", icon_type: "PNG, JPEG, WebP 이미지만 쓸 수 있습니다.", icon_empty: "빈 파일입니다." }[data?.error];
		throw new Error(reason ?? "아이콘을 게이트웨이에 저장하지 못했습니다. 잠시 후 다시 해 주세요.");
	}
	receiveProfile(data);
}

function applyAgentName() {
	const nameEl = document.querySelector("#agent-profile .agent-name");
	if (!nameEl.querySelector("input")) nameEl.textContent = agentName;
	nameEl.title = agentName;
	// The agent's bubbles and reference labels already drawn follow the name, like the user's rows in applyNickname.
	nameAgentRows(document.querySelectorAll(".msg:not(.mine)"), agentName);
	for (const label of document.querySelectorAll('[data-role="assistant"]')) label.textContent = agentName;
	statusParts.agentName = agentName;
	renderWorkStatusAll();
}

document.querySelector("#owner-profile").addEventListener("dblclick", () => {
	editNickname(document.querySelector("#owner-profile .me-name"), nickname, (value) => {
		nickname = writeNickname(localStorage, value);
		queueMicrotask(applyNickname);
		void saveProfile({ nickname }, "닉네임을 게이트웨이에 저장하지 못했습니다. 이 브라우저에만 바뀐 이름이 보입니다.");
		return nickname;
	});
});

document.querySelector("#agent-profile .agent-avatar").addEventListener("dblclick", (event) => {
	event.stopPropagation();
	editAgentIcon(document.querySelector(".sidebar-foot"), agentIconUrl(agentIcon), {
		onSave: (png) => changeAgentIcon("PUT", png),
		onReset: () => changeAgentIcon("DELETE"),
	});
});

document.querySelector("#agent-profile").addEventListener("dblclick", () => {
	editNickname(document.querySelector("#agent-profile .agent-name"), agentName, (value) => {
		agentName = writeAgentName(localStorage, value);
		queueMicrotask(applyAgentName);
		void saveProfile({ agentName }, "에이전트 이름을 게이트웨이에 저장하지 못했습니다. 이 브라우저에만 바뀐 이름이 보입니다.");
		return agentName;
	}, {
		label: "에이전트 이름",
		fits: agentNameFits,
		onReject: () => systemLine(`에이전트 이름이 너무 깁니다. 한글은 ${AGENT_NAME_WIDTH / 2}자, 영문은 ${AGENT_NAME_WIDTH}자까지 쓸 수 있습니다. 이름을 바꾸지 않았습니다.`, true),
	});
});

// The gateway's work status, drawn only inside the sidebar region above the profile. On phone widths, where the sidebar
// is hidden, the head Zig switches the screen to that region alone (like the app) and back.
const workStatus = createWorkStatus();
const dismissing = new Set();
const statusParts = {
	graph: $("work-status-graph"), caption: $("work-status-caption"),
	more: $("work-status-more"), list: $("work-status-list"), tip: $("work-status-tip"), region: $("work-status"),
	onDismiss: dismissWorkSlot, userName: nickname, agentName,
};

/** Clears a finished work's slot. The gateway keeps the slots, so the web and the app show the same board. */
async function dismissWorkSlot(id) {
	if (dismissing.has(id)) return;
	dismissing.add(id);
	try {
		const res = await fetch("/api/work-status/dismiss", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
		const body = await res.json().catch(() => null);
		if (!res.ok) throw new Error(body?.error ?? `http_${res.status}`);
		if (applyWorkStatusEvent(workStatus, workStatus.generation, body)) renderWorkStatusAll();
	} catch (error) {
		console.warn("work slot dismiss:", error);
		statusParts.caption.textContent = "칸을 비우지 못했습니다. 잠시 후 다시 눌러 주세요.";
	} finally {
		dismissing.delete(id);
	}
}
let statusSignatures = new Map();
/** The particle hub (workstatus-gl.js), loaded below; null while loading or without WebGL. */
let hubEffects = null;
const phone = matchMedia("(max-width: 640px)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
// The hide/show choice is kept in this browser. The phone's full-screen status view always shows the whole region.
let statusFolded = readFolded(localStorage);

/** The drawing moves only while it is shown: a region folded to its head draws no shots, packets or ring. */
function statusMotion() {
	return !reducedMotion.matches && !statusParts.region.classList.contains("ws-folded");
}

function renderWorkStatusAll() {
	const view = workStatusView(workStatus, new Map(state.conversations.map((c) => [c.id, c.title])), Date.now());
	statusSignatures = renderWorkStatus(statusParts, view, statusSignatures, statusMotion());
}

/** Applies the fold to the region and its button, and stops the drawing's timeline (SMIL) while folded. */
function syncStatusFold() {
	const folded = statusFolded && !els.app.classList.contains("status-open");
	statusParts.region.classList.toggle("ws-folded", folded);
	const button = $("work-status-fold");
	button.setAttribute("aria-expanded", String(!statusFolded));
	button.setAttribute("aria-label", foldLabel(statusFolded));
	button.title = foldLabel(statusFolded);
	const drawing = statusParts.graph.querySelector(":scope > svg.ws-svg");
	hubEffects?.setActive(!folded);
	if (folded) {
		statusParts.tip.hidden = true;
		drawing?.pauseAnimations();
	} else {
		drawing?.unpauseAnimations();
	}
}

$("work-status-fold").addEventListener("click", () => {
	statusFolded = !statusFolded;
	writeFolded(localStorage, statusFolded);
	statusParts.region.classList.add("ws-animate");
	syncStatusFold();
	renderWorkStatusAll();
});

function setStatusOpen(open, fromHistory = false) {
	if (open === els.app.classList.contains("status-open")) return;
	els.app.classList.toggle("status-open", open);
	statusParts.region.classList.remove("ws-animate");
	syncStatusFold();
	renderWorkStatusAll();
	$("toggle-status").setAttribute("aria-expanded", String(open));
	const label = open ? "채팅으로 돌아가기" : "작업 상태 보기";
	$("toggle-status").setAttribute("aria-label", label);
	$("toggle-status").title = label;
	if (fromHistory) return;
	// Back returns to the chat on phones: the open state is one history entry.
	if (open) history.pushState({ workStatus: true }, "");
	else if (history.state?.workStatus) history.back();
}

$("toggle-status").addEventListener("click", () => {
	if (phone.matches) {
		setStatusOpen(!els.app.classList.contains("status-open"));
		if (els.app.classList.contains("status-open")) $("status-back").focus();
	} else {
		$("work-status").focus();
	}
});
$("status-back").addEventListener("click", () => {
	setStatusOpen(false);
	$("toggle-status").focus();
});
window.addEventListener("popstate", () => setStatusOpen(false, true));
phone.addEventListener("change", () => { if (!phone.matches) setStatusOpen(false); });
document.addEventListener("keydown", (ev) => {
	if (ev.key !== "Escape" || !els.app.classList.contains("status-open")) return;
	setStatusOpen(false);
	$("toggle-status").focus();
});
// Relative times ("3분 전") age on screen; the diagram itself only changes on gateway frames.
setInterval(renderWorkStatusAll, 30_000);

// The particle hub loads after the first drawing; without WebGL (or if its GPU context is lost) the SVG hub stays.
import("./workstatus-gl.js")
	.then(({ createHubEffects }) => createHubEffects(statusParts.graph, { reducedMotion, iconUrl: agentIconUrl(agentIcon), onLost: () => { hubEffects = null; setHubEffects(null); renderWorkStatusAll(); } }))
	.then((effects) => {
		if (!effects) return;
		hubEffects = effects;
		effects.setIcon(agentIconUrl(agentIcon));
		setHubEffects(effects);
		syncStatusFold();
		renderWorkStatusAll();
	})
	.catch((error) => console.warn("work status particles:", error));
applyNickname();
applyAgentName();
applyAgentIcon();
fetch("/api/health")
	.then((res) => (res.ok ? res.json() : null))
	.then((health) => {
		$("login-notice").hidden = health?.providers !== 0;
		$("schema-notice").hidden = health?.omo !== "schema_too_new";
		$("schema-notice").textContent = health?.schemaGuard ?? "";
	})
	.catch((error) => console.warn("health load:", error));
fetch("/api/profile")
	.then((res) => (res.ok ? res.json() : null))
	.then(receiveProfile)
	.catch((error) => console.warn("profile load:", error));

function renderSessionTransition() {
	const active = state.sessionTransitions.has(state.current);
	$("session-transition").hidden = !active;
	els.composer.classList.toggle("transitioning", active);
	els.composer.setAttribute("aria-busy", String(active));
	for (const id of ["input", "send", "attach", "mic", "rotate-session"]) {
		$(id).disabled = active;
	}
}

const els = {
	app: document.querySelector(".app"),
	convList: $("conv-list"),
	messages: $("messages"),
	title: $("conv-title"),
	thread: $("conv-thread"),
	input: $("input"),
	composer: $("composer"),
	mic: $("mic"),
	omo: $("omo-status"),
	conn: $("conn-status"),
	devLog: $("dev-log"),
};
// Before the first snapshot draws the region, so a remembered fold applies without motion.
syncStatusFold();
setupAutoCopy(els.messages);
setupWorkIdCopy(statusParts.graph);

function timeLabel(ts) {
	const d = ts ? new Date(ts) : new Date();
	return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

const DEV_MAX_ROWS = 400;
let devLast = null;

function devLog(dir, obj) {
	const log = els.devLog;
	const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
	const ev = describeEvent(dir, obj);
	if (ev.mergeKey && devLast?.key === ev.mergeKey) {
		devLast.raw.push(obj);
		devLast.acc += obj.data?.delta ?? "";
		devLast.count.textContent = `×${devLast.raw.length}`;
		devLast.text.textContent = devLast.acc.replace(/\s+/g, " ").slice(-90);
	} else {
		const row = document.createElement("details");
		row.className = `ev ev-${ev.cat}`;
		const head = document.createElement("summary");
		const cell = (cls, text) => {
			const s = document.createElement("span");
			s.className = cls;
			s.textContent = text;
			head.append(s);
			return s;
		};
		cell("ev-time", new Date(obj.ts ?? Date.now()).toLocaleTimeString("en-GB", { hour12: false }));
		cell("ev-dir", dir === "in" ? "↓" : "↑");
		cell("ev-type", ev.type);
		const text = cell("ev-text", ev.text);
		const count = cell("ev-count", "");
		const raw = [obj];
		row.append(head);
		row.addEventListener("toggle", () => {
			if (!row.open || row.querySelector("pre")) return;
			const pre = document.createElement("pre");
			pre.className = "ev-json";
			const merged = { merged: raw.length, text: raw.map((e) => e.data?.delta ?? "").join(""), first: raw[0], last: raw.at(-1) };
			pre.textContent = JSON.stringify(raw.length > 1 ? merged : obj, null, 2);
			row.append(pre);
		});
		log.appendChild(row);
		devLast = ev.mergeKey ? { key: ev.mergeKey, raw, acc: obj.data?.delta ?? "", count, text } : null;
		while (log.childElementCount > DEV_MAX_ROWS) log.firstElementChild.remove();
	}
	if (pinned) log.scrollTop = log.scrollHeight;
}

function send(obj) {
	if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
	devLog("out", obj);
	state.ws.send(JSON.stringify(obj));
	return true;
}

const SCROLL_EDGE_PX = 4;
const PINNED_SLACK_PX = 40;
const scroll = { pinned: true, unread: false };
const nav = { prev: $("nav-prev"), next: $("nav-next") };

function distanceFromBottom() {
	const m = els.messages;
	return m.scrollHeight - m.scrollTop - m.clientHeight;
}

function updateScrollNav() {
	const atBottom = distanceFromBottom() <= PINNED_SLACK_PX;
	if (atBottom) scroll.unread = false;
	nav.prev.disabled = els.messages.scrollTop <= SCROLL_EDGE_PX;
	nav.next.disabled = distanceFromBottom() <= SCROLL_EDGE_PX;
	nav.next.classList.toggle("unread", scroll.unread);
	nav.next.title = scroll.unread ? "새 메시지 있음 · 더블클릭하면 맨 아래로" : "다음 내 메시지로 · 더블클릭하면 맨 아래로";
}

function scrollToBottom(force = false) {
	if (force) scroll.pinned = true;
	if (scroll.pinned) els.messages.scrollTop = els.messages.scrollHeight;
	else scroll.unread = true;
	updateScrollNav();
}

function myRows() {
	return [...els.messages.querySelectorAll(".msg.mine")];
}

els.messages.addEventListener("scroll", () => {
	scroll.pinned = distanceFromBottom() <= PINNED_SLACK_PX;
	updateScrollNav();
	if (els.messages.scrollTop < 400) loadOlder();
});
new ResizeObserver(() => {
	if (scroll.pinned) els.messages.scrollTop = els.messages.scrollHeight;
	updateScrollNav();
}).observe(els.messages);
nav.prev.onclick = () => {
	const top = els.messages.scrollTop;
	const target = myRows()
		.filter((r) => r.offsetTop - 8 < top - SCROLL_EDGE_PX)
		.at(-1);
	els.messages.scrollTo({ top: target ? Math.max(0, target.offsetTop - 8) : 0, behavior: "smooth" });
};
nav.next.onclick = () => {
	const top = els.messages.scrollTop;
	const target = myRows().find((r) => r.offsetTop - 8 > top + SCROLL_EDGE_PX);
	els.messages.scrollTo({ top: target ? target.offsetTop - 8 : els.messages.scrollHeight, behavior: "smooth" });
};
nav.next.ondblclick = () => {
	scroll.pinned = true;
	els.messages.scrollTo({ top: els.messages.scrollHeight, behavior: "smooth" });
};

function messageRow({ who, bot, ts, tag }) {
	const row = document.createElement("div");
	row.className = bot ? "msg" : "msg mine";
	const avatar = document.createElement("div");
	avatar.className = `avatar ${bot ? "bot-avatar" : "me-avatar"}`;
	if (bot) renderAgentAvatar(avatar, bubbleIconUrl());
	else avatar.textContent = nicknameInitial(nickname);
	const body = document.createElement("div");
	body.className = "msg-body";
	const head = document.createElement("div");
	head.className = "msg-head";
	const name = document.createElement("span");
	name.className = `msg-name${bot ? " bot" : ""}`;
	name.textContent = who;
	const time = document.createElement("span");
	time.className = "msg-time";
	time.textContent = timeLabel(ts);
	head.append(name, time);
	if (tag) {
		const t = document.createElement("span");
		t.className = "msg-tag";
		t.textContent = tag;
		head.append(t);
	}
	body.append(head);
	row.append(avatar, body);
	out(row);
	return body;
}

// The gateway stored this user message (it echoes only accepted input), so the newest one shows "읽음" at once,
// without waiting for the model. One marker moves forward; older history pages never take it back.
const readReceipt = { el: null, seq: -1 };
function markRead(body, seq) {
	// A cleared transcript (conversation switch, reload) detaches the marker; start over for the new list.
	if (readReceipt.el && !readReceipt.el.isConnected) readReceipt.seq = -1;
	if (typeof seq !== "number" || seq <= readReceipt.seq) return;
	readReceipt.el ??= Object.assign(document.createElement("span"), { className: "msg-read", textContent: "읽음" });
	readReceipt.seq = seq;
	body.querySelector(".msg-head")?.append(readReceipt.el);
}

function systemLine(text, error = false) {
	const div = document.createElement("div");
	div.className = `system${error ? " error" : ""}`;
	div.textContent = text;
	out(div);
}

function renderMarkdown(el, text) {
	el.dataset.raw = text;
	renderDiagramMarkdown(el, text, marked, DOMPurify);
	for (const a of el.querySelectorAll("a")) {
		a.target = "_blank";
		a.rel = "noopener noreferrer";
	}
}

function textBlock(parent, text, streaming = false) {
	const div = document.createElement("div");
	div.className = `msg-text${streaming ? " streaming" : ""}`;
	renderMarkdown(div, text);
	parent.appendChild(div);
	return div;
}

function ensureLiveItem(itemId, ts, fromThinking = false) {
	let entry = state.liveItems.get(itemId);
	if (!entry) {
		liveOut = true;
		let body;
		try {
			body = messageRow({ who: agentName, bot: true, ts });
		} finally {
			liveOut = false;
		}
		if (fromThinking) body.parentElement.classList.add("thinking-only");
		entry = { body, text: textBlock(body, "", true), thinking: null, progress: new Map() };
		state.liveItems.set(itemId, entry);
	}
	return entry;
}

function markHasText(item) {
	item.body.parentElement.classList.remove("thinking-only");
}

function thinkingBlock(item) {
	if (!item.thinking) {
		const box = document.createElement("details");
		box.className = "thinking";
		box.open = true;
		const label = document.createElement("summary");
		label.textContent = "thinking";
		const pre = document.createElement("div");
		pre.className = "thinking-text";
		box.append(label, pre);
		item.body.insertBefore(box, item.text);
		item.thinking = pre;
	}
	return item.thinking;
}

const progressEls = new Map();

function renderProgress(e) {
	const d = e.data;
	const label = { bash: "명령", eval: "코드 실행", write: "파일 쓰기", edit: "파일 수정", read: "파일 읽기" }[d.kind] ?? d.kind;
	if (sinkSkip?.has(d.itemId)) return;
	let el = progressEls.get(d.itemId);
	if (!el) {
		el = document.createElement("div");
		el.className = "progress";
		progressEls.set(d.itemId, el);
		out(el);
	}
	const output = d.output ? `\n${String(d.output).slice(0, 800)}` : "";
	el.textContent = `${label} [${d.status}] ${d.summary ?? ""}${output}`;
}

const OPTION_LABELS = {
	"Allow once": "승인",
	"Allow always": "항상 승인",
	Deny: "거절",
	"Deny with feedback": "이유와 함께 거절",
};
const OPTION_STYLE = { "Allow once": "ok", "Allow always": "neutral", Deny: "danger", "Deny with feedback": "danger" };

/**
 * Legacy card bodies (rendered before their decision was known) share the canonical slot, revision and HTTP route;
 * only a genuinely unbound id-less card still answers over the socket.
 */
function answer(req, data) {
	const explicitId = typeof req.decisionId === "string" ? req.decisionId : null;
	const decision = decisionForCard(inbox.state, req);
	const knownAlias = explicitId === null && inbox.state.decisionIdsByAction.has(req.actionId);
	const card = cardFor(req.actionId);
	if (!inbox.online) {
		systemLine("연결이 끊겨 답변을 보낼 수 없습니다. 다시 연결되면 보내 주세요.", true);
		return;
	}
	if (!decision && (explicitId || knownAlias)) {
		if (card) setCardState(card, {
			disabled: true,
			note: explicitId ? "확인 중…" : "확인함에서 최신 질문 내용을 확인해 주세요.",
		});
		if (explicitId) void loadDecisionDetail(explicitId, card);
		return;
	}
	if (decision) {
		const mode = presentation(decision).mode;
		const current = card !== null && card.dataset.decisionRevision === String(decision.revision) && actionMatchesDecision(req, decision);
		if (!current || (mode !== "answer" && mode !== "resume") || (data.cancel === true && mode !== "answer")) {
			// The legacy body is out of date: show the canonical question and its current controls in place.
			if (card) renderCardBody(card, decision);
			else if (inbox.state.items.has(decision.id)) renderInboxItem(decision);
			return;
		}
		let response;
		if (data.cancel === true) response = { cancelled: true };
		else {
			const composed = composeResponse(decision, decision.method === "question"
				? { answers: data.answers ?? {}, comment: data.comment ?? "" }
				: decision.method === "confirm"
					? { confirmed: data.confirmed }
					: { value: data.value ?? "" });
			if (!composed.ok) {
				if (card) setCardState(card, {
					disabled: false,
					note: composed.reason === "incomplete"
						? "필수 항목을 모두 고르거나 적어야 보낼 수 있습니다."
						: "이 질문 형식은 웹에서 답할 수 없습니다.",
				});
				return;
			}
			response = composed.response;
		}
		return submitDecision(decision.id, mode, response);
	}
	if (!beginSubmit(inbox.state, submitKey(null, req.actionId, inbox.state), "ws")) return;
	setCardBusy(req.actionId, true);
	send({
		type: "input.action",
		conv: req.conv,
		data: { actionId: req.actionId, ...data },
	});
}

const cardRequests = new WeakMap();

function cardFor(actionId) {
	return els.messages.querySelector(`.approval[data-action-id="${CSS.escape(actionId)}"]`);
}

function cardForDecision(id) {
	return els.messages.querySelector(`.approval[data-decision-id="${CSS.escape(id)}"]`);
}

/** Every mounted card of a decision; a rebound question keeps its decision id on a new card (bug 154). */
function cardsOf(decision) {
	return cardsOfDecision(els.messages.querySelectorAll(".approval"), decision.id, originalActionId(decision));
}

/** Legacy or still-loading card bodies: controls on or off plus one status line, optionally with a retry control. */
function setCardState(card, { disabled, note, retry }) {
	if (!card.classList.contains("resolved")) {
		for (const el of card.querySelectorAll("button, textarea, input")) el.disabled = disabled;
	}
	let state = card.querySelector(".approval-state");
	if (!note) {
		state?.remove();
		return;
	}
	if (!state) {
		state = make("div", "approval-meta approval-state");
		state.setAttribute("role", "status");
		card.appendChild(state);
	}
	state.replaceChildren(note);
	if (retry) {
		const button = make("button", "text-btn", "다시 시도");
		button.type = "button";
		button.onclick = retry;
		state.append(" ", button);
	}
}

/** The socket answer of a legacy card; a canonical card renders its shared in-flight state instead. */
function setCardBusy(actionId, busy) {
	const card = cardFor(actionId);
	if (card && card.dataset.decisionRevision === undefined) setCardState(card, { disabled: busy, note: busy ? "보내는 중…" : null });
}

/** Re-renders the mounted card of a decision from canonical state; an id-less card follows only its own unique alias. */
function syncCard(decision, except = null) {
	for (const card of cardsOf(decision)) {
		if (card === except) continue;
		const request = cardRequests.get(card);
		if (!request) continue;
		if (typeof request.decisionId !== "string" && decisionForAction(inbox.state, request.actionId)?.id !== decision.id) continue;
		renderCardBody(card, decision);
	}
}

/** One line of state under a canonical card: in transit, locked for review, offline, finished, or why it still waits. */
function cardStatus(decision, p, busy, review) {
	if (busy) return "보내는 중…";
	if (review) return "최신 내용을 확인한 뒤 다시 답해 주세요.";
	if (!isUnresolved(decision)) {
		if (decision.status === "delivered") return "답변이 전달됐습니다.";
		if (decision.reason === "user_cancelled") return "확인함에서 삭제해 질문을 취소했습니다.";
		if (decision.reason === "user_dismissed") return "확인함에서 삭제했습니다.";
		return decision.supersededBy ? "새 질문으로 대체됐습니다." : "요청이 종료됐습니다.";
	}
	if (!inbox.online) return "연결이 끊겨 답변을 보낼 수 없습니다. 다시 연결되면 보내 주세요.";
	return p.kind === "live" ? null : waitReason(decision);
}

/**
 * The decision-backed card shows the inbox item's fields over the same draft, lock, reference, notes and controls,
 * inside its message frame; the canonical state decides what it offers, never the historical action.resolved.
 */
function renderCardBody(card, decision) {
	const p = presentation(decision);
	const payload = decision.payload && typeof decision.payload === "object" ? decision.payload : {};
	const request = cardRequests.get(card);
	const form = formFor(decision);
	const busy = isSubmitting(inbox.state, decision);
	const review = isReviewRequired(inbox.state, decision.id);
	const locked = busy || !inbox.online || review;
	card.dataset.decisionId = decision.id;
	card.dataset.decisionRevision = String(decision.revision);
	card.classList.toggle("resolved", p.terminal || !isUnresolved(decision));
	card.setAttribute("aria-busy", String(busy));
	const nodes = [make("div", "approval-title", payload.title || request?.title || (decision.permission ? "권한 요청" : "질문"))];
	if (payload.detail) nodes.push(make("div", "approval-detail", payload.detail));
	// A question cancelled by deleting it from the inbox stores { cancelled: true }, which is not an answer the user gave.
	if (decision.answer && decision.reason !== "user_cancelled") nodes.push(make("div", "inbox-note", `내 답변: ${describeAnswer(decision.answer)}`));
	if (p.form) nodes.push(...renderAnswerFields(decision, form, locked, () => syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision, card)));
	else {
		const saved = renderSavedChoices(decision);
		if (saved) nodes.push(saved);
	}
	const lost = renderReference(decision);
	if (lost) nodes.push(lost);
	const kind = decision.permission ? "권한" : decision.method === "question" ? "질문" : decision.method;
	const binding = p.kind === "live" ? "" : ` · ${bindingLabel(decision)}`;
	nodes.push(make("div", "approval-meta", `${decision.deadlineAt ? `기한 ${timeLabel(decision.deadlineAt)}` : "기한 없음"} · ${kind}${binding}`));
	const status = cardStatus(decision, p, busy, review);
	if (status) {
		const state = make("div", "approval-meta approval-state", status);
		state.setAttribute("role", "status");
		nodes.push(state);
	}
	const note = inbox.notes.get(decision.id);
	if (note) {
		const el = make("div", `inbox-note${note.error ? " error" : ""}`, note.text);
		el.setAttribute("role", "status");
		nodes.push(el);
	}
	const actions = renderDecisionActions(decision, p, { locked, busy, review, surface: "card" });
	if (actions.childElementCount) nodes.push(actions);
	card.replaceChildren(...nodes);
}

/** `ts`: the envelope time, used when a stored card (a report-born replacement) carries no createdAt/deadlineAt. */
function renderApproval(req, resolved, ts) {
	const card = document.createElement("div");
	card.className = "approval";
	card.dataset.actionId = req.actionId;
	const explicitId = typeof req.decisionId === "string" ? req.decisionId : null;
	if (explicitId) card.dataset.decisionId = explicitId;
	cardRequests.set(card, req);
	const body = messageRow({ who: agentName, bot: true, ts: req.createdAt ? new Date(req.createdAt).toISOString() : ts, tag: req.permission ? "권한 요청" : "질문" });
	body.appendChild(card);
	const decision = decisionForCard(inbox.state, req);
	if (decision) {
		renderCardBody(card, decision);
		return;
	}
	renderLegacyBody(card, req);
	if (explicitId) {
		setCardState(card, { disabled: true, note: "확인 중…" });
		void loadDecisionDetail(explicitId, card);
	} else if (resolved) markResolved(card, resolved);
}

/** The request's own question and controls, for a card whose decision is not (yet) known. */
function renderLegacyBody(card, req) {
	const title = document.createElement("div");
	title.className = "approval-title";
	title.textContent = req.title || "확인 요청";
	card.append(title);
	if (req.detail) {
		const detail = document.createElement("div");
		detail.className = "approval-detail";
		detail.textContent = req.detail;
		card.append(detail);
	}
	const meta = document.createElement("div");
	meta.className = "approval-meta";
	meta.textContent = `${req.deadlineAt ? `기한 ${timeLabel(req.deadlineAt)}` : "기한 없음"} · ${req.permission ? "권한" : req.method === "question" ? "질문" : req.method}`;
	const actions = document.createElement("div");
	actions.className = "approval-actions";
	const button = (label, cls, onClick) => {
		const b = document.createElement("button");
		b.className = `btn ${cls}`;
		b.textContent = label;
		b.onclick = onClick;
		return b;
	};
	if (req.method === "question") {
		const picked = new Map();
		const texts = new Map();
		for (const q of req.questions) {
			const block = document.createElement("div");
			block.className = "approval-question";
			const head = document.createElement("div");
			head.className = "approval-qtitle";
			head.textContent = `${q.header ? `[${q.header}] ` : ""}${q.question}${q.multiSelect ? " (여러 개 선택 가능)" : ""}`;
			const opts = document.createElement("div");
			opts.className = "approval-options";
			const chosen = new Set();
			picked.set(q.id, chosen);
			for (const o of q.options) {
				const b = button(o.label, "neutral", () => {
					if (chosen.has(o.label)) chosen.delete(o.label);
					else {
						if (!q.multiSelect) chosen.clear();
						chosen.add(o.label);
					}
					for (const el of opts.children) el.classList.toggle("picked", chosen.has(el.dataset.label));
				});
				b.dataset.label = o.label;
				if (o.description) {
					const small = document.createElement("small");
					small.textContent = o.description;
					b.append(small);
				}
				opts.append(b);
			}
			const other = document.createElement("input");
			other.className = "approval-input";
			other.placeholder = "직접 입력 (선택)";
			texts.set(q.id, other);
			block.append(head, opts, other);
			card.append(block);
		}
		const comment = document.createElement("textarea");
		comment.className = "approval-input";
		comment.rows = 2;
		comment.placeholder = "덧붙일 말 (선택)";
		card.append(comment);
		actions.append(
			button("보내기", "ok", () => {
				const answers = {};
				for (const q of req.questions) {
					const selected = [...picked.get(q.id)];
					const text = texts.get(q.id).value.trim();
					if (selected.length || text) answers[q.id] = text ? { selected, text } : { selected };
				}
				if (!Object.keys(answers).length && !comment.value.trim()) return;
				answer(req, { answers, comment: comment.value.trim() });
			}),
			button("취소", "neutral", () => answer(req, { cancel: true })),
		);
	} else if (req.method === "select") {
		for (const opt of req.options) {
			actions.append(button(OPTION_LABELS[opt] ?? opt, req.permission ? (OPTION_STYLE[opt] ?? "neutral") : "neutral", () => answer(req, { value: opt })));
		}
		actions.append(button("취소", "neutral", () => answer(req, { cancel: true })));
	} else if (req.method === "confirm") {
		actions.append(button("예", "ok", () => answer(req, { confirmed: true })), button("아니오", "danger", () => answer(req, { confirmed: false })));
	} else {
		const box = document.createElement("textarea");
		box.className = "approval-input";
		box.rows = req.method === "editor" ? 6 : 2;
		box.value = "";
		card.append(box);
		actions.append(button("보내기", "ok", () => answer(req, { value: box.value })), button("취소", "neutral", () => answer(req, { cancel: true })));
	}
	card.append(meta, actions);
}

function markResolved(card, res) {
	card.classList.add("resolved");
	card.querySelector(".approval-state")?.remove();
	for (const el of card.querySelectorAll("button, textarea, input")) el.disabled = true;
	const a = res.answer ?? {};
	let label = "취소됨";
	if (a.kind === "value") label = `선택: ${OPTION_LABELS[a.value] ?? a.value}`;
	else if (a.kind === "question" && res.by === "user") {
		const parts = Object.values(a.answers ?? {}).map((x) => [...(x.selected ?? []), x.text].filter(Boolean).join(", "));
		if (a.comment) parts.push(a.comment);
		label = `답변: ${parts.join(" / ") || "(없음)"}`;
	}
	else if (a.kind === "confirm") label = a.confirmed ? "예" : "아니오";
	const by = { user: "", timeout: " (기한 만료)", cancelled: " (자동 취소)" }[res.by] ?? "";
	const note = document.createElement("div");
	note.className = "approval-meta";
	note.textContent = `${label}${by}${a.reason ? ` · ${a.reason}` : ""}`;
	card.appendChild(note);
}

function renderEvent(e, fromHistory = false) {
	renderSeq = typeof e.seq === "number" ? e.seq : null;
	switch (e.type) {
		case "message.user": {
			if (decisionCommand(e)) break;
			const tag = e.data.trust === "owner-voice" ? "음성" : undefined;
			const body = messageRow({ who: nickname, bot: false, ts: e.ts, tag });
			const quoted = sentReferences(e.data);
			if (quoted.length) body.appendChild(sentReferenceBlock(quoted, roleLabels()));
			if (Array.isArray(e.data.images) && e.data.images.length) body.appendChild(imageStrip(e.data.images));
			textBlock(body, e.data.text ?? "");
			const source = referenceSource(e);
			if (source) markReferenceable(body.parentElement, source);
			setLastSent(nextLastSent(lastSent.rec, e));
			rememberSent(e);
			markRead(body, e.seq);
			break;
		}
		case "message.precomment": {
			// Main's one-line notice before longer work: its own lighter, smaller message, never merged into the answer.
			const body = messageRow({ who: agentName, bot: true, ts: e.ts, tag: "안내" });
			body.parentElement.classList.add("precomment");
			textBlock(body, e.data.text ?? "");
			break;
		}
		case "message.delta": {
			const item = ensureLiveItem(e.data.itemId, e.ts);
			markHasText(item);
			renderMarkdown(item.text, (item.text.dataset.raw ?? "") + e.data.delta);
			break;
		}
		case "thinking.delta": {
			const item = ensureLiveItem(e.data.itemId, e.ts, true);
			thinkingBlock(item).textContent += e.data.delta;
			break;
		}
		case "thinking.final": {
			const item = ensureLiveItem(e.data.itemId, e.ts, true);
			thinkingBlock(item).textContent = e.data.text;
			break;
		}
		case "message.final": {
			const item = state.liveItems.get(e.data.itemId);
			let body;
			if (item) {
				markHasText(item);
				renderMarkdown(item.text, e.data.text);
				item.text.classList.remove("streaming");
				state.liveItems.delete(e.data.itemId);
				body = item.body;
				const row = body.parentElement;
				if (row.parentNode) placeRow(row.parentNode, row, renderSeq ?? hist.newest);
			} else {
				body = messageRow({ who: agentName, bot: true, ts: e.ts });
				textBlock(body, e.data.text);
			}
			const source = referenceSource(e);
			if (source) markReferenceable(body.parentElement, source);
			turnStats.accept(e, body);
			break;
		}
		case "message.stats":
			turnStats.accept(e);
			break;
		case "progress.update":
			renderProgress(e);
			break;
		case "action.request":
			renderApproval({ conv: e.conv, ...e.data }, resolvedSeen.get(e.data.actionId) ?? null, e.ts);
			break;
		case "action.resolved": {
			resolvedSeen.set(e.data.actionId, e.data);
			const card = cardFor(e.data.actionId);
			// A canonical card already shows its decision's outcome; the stored resolution is historical context only.
			if (card && !card.classList.contains("resolved") && card.dataset.decisionRevision === undefined) markResolved(card, e.data);
			break;
		}
		case "turn.started":
			if (!fromHistory) systemLine("zigmini가 작업을 시작했습니다.");
			break;
		case "turn.completed": {
			if (!sink) {
				for (const item of state.liveItems.values()) {
					item.text.classList.remove("streaming");
					// An answer that never got its message.final stops floating last and keeps this place.
					const row = item.body.parentElement;
					if (row.dataset.live !== undefined && row.parentNode) placeRow(row.parentNode, row, renderSeq ?? hist.newest);
				}
				state.liveItems.clear();
			}
			// One main answer ended (turn.completed); a work finishing is reported separately. A normal end shows only in the
			// event log.
			const endLine = chatTurnEndLine(e.data);
			if (endLine) systemLine(endLine);
			break;
		}
		case "conversation.thread":
			els.thread.textContent = `thread ${e.data.threadId}`;
			break;
		case "error":
			systemLine(e.data?.kind === "persona-definition" ? PERSONA_DEFINITION_ERROR_LINE : `오류: ${e.data.message}`, true);
			break;
		case "notice":
			systemLine(`알림: ${e.data.message}`, e.data.level === "error");
			break;
	}
	renderSeq = null;
	if (!sink) scrollToBottom();
}

function renderConversations() {
	els.convList.innerHTML = "";
	renderPersonaGroup();
	for (const c of mainConversations(state.conversations)) {
		const li = document.createElement("li");
		li.className = `${c.id === state.current ? "active" : ""}${state.pendingByConv.get(c.id) ? " pending" : ""}`;
		const hash = document.createElement("span");
		hash.className = "hash";
		hash.textContent = "#";
		const name = document.createElement("span");
		name.textContent = c.title;
		const dot = document.createElement("span");
		dot.className = "dot";
		li.append(hash, name, dot);
		li.onclick = () => selectConversation(c.id);
		els.convList.appendChild(li);
	}
}

const lastSent = { el: $("last-sent"), rec: null };
function setLastSent(rec) {
	lastSent.rec = rec;
	const label = lastSentLabel(rec);
	lastSent.el.hidden = !label;
	lastSent.el.textContent = label;
	lastSent.el.title = lastSentTooltip(rec);
	lastSent.el.classList.remove("open");
	lastSent.el.setAttribute("aria-expanded", "false");
}
// The first history page may hold no own message; scan older pages without rendering them until one appears.
function seekLastSent(conv, before) {
	if (!send({ type: "history.get", conv, before, limit: HISTORY_PAGE })) return;
	historyRequests.push({ kind: "lastsent", conv });
}
function onLastSentPage(request, page) {
	if (request.conv !== state.current || lastSent.rec) return;
	const newest = page.events.findLast((e) => e.type === "message.user" && !decisionCommand(e));
	if (newest) setLastSent(nextLastSent(null, newest));
	else if (page.hasMore && page.events.length) seekLastSent(request.conv, page.events[0].seq);
}
function toggleLastSent() {
	const open = lastSent.el.classList.toggle("open");
	lastSent.el.textContent = open ? lastSentTooltip(lastSent.rec) : lastSentLabel(lastSent.rec);
	lastSent.el.setAttribute("aria-expanded", String(open));
}
lastSent.el.addEventListener("click", toggleLastSent);
lastSent.el.addEventListener("keydown", (ev) => {
	if (ev.key !== "Enter" && ev.key !== " ") return;
	ev.preventDefault();
	toggleLastSent();
});

const recall = { rec: createRecall(), sent: [] };
function rememberSent(e) {
	const text = String(e.data.text ?? "");
	if (!text.trim()) return;
	const seq = typeof e.seq === "number" ? e.seq : Number.POSITIVE_INFINITY;
	let at = recall.sent.length;
	while (at > 0 && recall.sent[at - 1].seq > seq) at--;
	recall.sent.splice(at, 0, { seq, text });
	if (at === recall.sent.length - 1) resetRecall(recall.rec);
}

function clearMessages(conv) {
	els.messages.innerHTML = "";
	turnStats.reset(conv);
	setLastSent(null);
	recall.sent.length = 0;
	resetRecall(recall.rec);
	scroll.pinned = true;
	state.liveItems.clear();
	progressEls.clear();
	resolvedSeen.clear();
	hist = { conv, oldest: null, newest: 0, hasMore: false, loading: false, seen: new Set() };
	renderSecuritySurfaces();
}

/** `resume`: after a reconnect, keep what is on screen and fetch only the events missed meanwhile. */
function selectConversation(id, resume = false) {
	const canResume = resume && id === state.current && hist.conv === id && hist.newest > 0;
	if (id !== state.current) {
		clearPendingReportSpeech(state.current);
		clearReferences(refs.state);
		renderReferences();
		resetSlashCommands();
	}
	state.current = id;
	const conv = state.conversations.find((c) => c.id === id);
	els.title.textContent = conv ? conv.title : id;
	els.thread.textContent = conv?.threadId ? `thread ${conv.threadId}` : "";
	renderPersonaHeader();
	renderConversations();
	renderInterrupt();
	renderActivity();
	renderSessionTransition();
	if (canResume) {
		sendHistory({ conv: id, after: hist.newest });
		return;
	}
	clearMessages(id);
	sendHistory({ conv: id, limit: HISTORY_PAGE });
}

function sendHistory(data) {
	if (!send({ type: "history.get", ...data })) return false;
	historyRequests.push({ kind: "chat", conv: data.conv });
	return true;
}

function trackSeq(e) {
	if (!e.seq) return;
	hist.seen.add(e.seq);
	hist.newest = Math.max(hist.newest, e.seq);
	if (hist.oldest === null || e.seq < hist.oldest) hist.oldest = e.seq;
}

function applyHistory(events) {
	for (const e of events) if (e.type === "action.resolved") resolvedSeen.set(e.data.actionId, e.data);
	for (const e of events) {
		trackSeq(e);
		if (e.type === "turn.started") state.running.add(state.current);
		if (e.type === "turn.completed") state.running.delete(state.current);
		if (e.type === "message.final") {
			setLastText(e.conv, e.seq, e.data.text);
			rememberFinal(e.conv, e.seq, e.data.text);
		}
		if (e.type !== "action.resolved") renderEvent(e, true);
	}
	for (const item of state.liveItems.values()) item.text.classList.remove("streaming");
	renderInterrupt();
	scrollToBottom(true);
}

function applyHistoryPage(page) {
	if (page.mode === "before") {
		prependOlder(page);
	} else if (page.mode === "after") {
		// Bug 82: a live frame may have raised hist.newest before this page came; keep every event not yet on screen.
		const missed = unseenEvents(page.events, hist.seen);
		for (const e of missed) {
			trackSeq(e);
			if (e.type === "turn.started") state.running.add(state.current);
			if (e.type === "turn.completed") state.running.delete(state.current);
			if (e.type === "message.final") {
				setLastText(e.conv, e.seq, e.data.text);
				rememberFinal(e.conv, e.seq, e.data.text);
			}
			renderEvent(e, true);
		}
		renderInterrupt();
	} else {
		if (page.reset) clearMessages(state.current);
		hist.hasMore = page.hasMore;
		applyHistory(page.events);
		fillViewport();
	}
	if (page.mode !== "before" && !lastSent.rec && hist.hasMore && hist.oldest !== null) seekLastSent(state.current, hist.oldest);
	const referencedIds = new Set();
	for (const card of els.messages.querySelectorAll(".approval")) {
		const request = cardRequests.get(card);
		if (typeof request?.decisionId === "string") referencedIds.add(request.decisionId);
		if (card.dataset.decisionId !== undefined) referencedIds.add(card.dataset.decisionId);
	}
	pruneDetails(inbox.state, referencedIds);
	locateOriginal();
}

function loadOlder() {
	if (!hist.hasMore || hist.loading || hist.oldest === null) return;
	hist.loading = sendHistory({ conv: state.current, before: hist.oldest, limit: HISTORY_PAGE });
}

/** Keeps paging back while the loaded history is too short to scroll. */
function fillViewport() {
	if (els.messages.scrollHeight <= els.messages.clientHeight + 40) loadOlder();
}

function prependOlder(page) {
	hist.loading = false;
	hist.hasMore = page.hasMore;
	if (page.events.length === 0) return;
	for (const e of page.events) if (e.type === "action.resolved") resolvedSeen.set(e.data.actionId, e.data);
	for (const e of page.events) if (typeof e.seq === "number") hist.seen.add(e.seq);
	const box = document.createElement("div");
	const liveBefore = new Set(state.liveItems.keys());
	sink = box;
	sinkSkip = new Set(progressEls.keys());
	try {
		for (const e of page.events) if (e.type !== "action.resolved") renderEvent(e, true);
	} finally {
		sink = null;
		sinkSkip = null;
	}
	for (const [key, item] of state.liveItems) {
		if (liveBefore.has(key)) continue;
		item.text.classList.remove("streaming");
		state.liveItems.delete(key);
	}
	const m = els.messages;
	const height = m.scrollHeight;
	const top = m.scrollTop;
	m.prepend(...box.childNodes);
	m.scrollTop = top + (m.scrollHeight - height);
	hist.oldest = Math.min(hist.oldest ?? Infinity, page.events[0].seq);
	updateScrollNav();
	fillViewport();
}

function recountPending(approvals) {
	state.pendingByConv.clear();
	for (const a of approvals) state.pendingByConv.set(a.conv, (state.pendingByConv.get(a.conv) ?? 0) + 1);
}

function onServerEvent(e, generation, statusGeneration) {
	if (e.type !== "security-check.held") devLog("in", e);
	if (e.seq && e.conv === state.current && hist.conv === e.conv && hist.seen.has(e.seq)) return;
	switch (e.type) {
		case "state.snapshot":
			state.conversations = e.data.conversations;
			recountPending(e.data.approvals);
			state.sessionTransitions = new Set(e.data.sessionTransitions ?? []);
			applyActivitySnapshot(activity, generation, e.data);
			applyWorkStatusSnapshot(workStatus, statusGeneration, e.data);
			renderWorkStatusAll();
			setOmo(e.data.omo);
			void syncInbox({ reset: true });
			void loadPersonas();
			selectConversation(state.conversations.some((c) => c.id === state.current) ? state.current : "main", true);
			return;
		case "decision.updated":
			onDecisionUpdated(e.data);
			return;
		case "error":
			if (typeof e.data?.actionId === "string") onActionError(e.data);
			break;
		case "history":
			{
				const request = historyRequests.shift();
				if (request?.kind === "lastsent") {
					onLastSentPage(request, e.data);
					return;
				}
				if (request?.kind === "report") {
					resolveReportSpeech(request, e.data);
					return;
				}
				if (e.data.conv === state.current) applyHistoryPage(e.data);
			}
			return;
		case "omo.status":
			setOmo(e.data.status);
			return;
		case "activity.updated":
			if (applyActivityEvent(activity, generation, e.conv, e.data)) {
				if (e.conv === state.current) renderActivity();
				renderPersonaGroup();
			}
			return;
		case "work.status":
			if (applyWorkStatusEvent(workStatus, statusGeneration, e.data)) renderWorkStatusAll();
			return;
		case "session.transition":
			if (e.data.active) state.sessionTransitions.add(e.conv);
			else state.sessionTransitions.delete(e.conv);
			renderSessionTransition();
			return;
		case "conversation.created":
			// A persona's POST answer may have listed its conversation already (receivePersonaUpdate); keep one row.
			if (state.conversations.some((c) => c.id === e.data.id)) state.conversations = state.conversations.map((c) => (c.id === e.data.id ? e.data : c));
			else state.conversations.push(e.data);
			selectConversation(e.data.id);
			return;
		case "persona.updated":
			receivePersonaUpdate(e.data);
			return;
		case "persona.applied":
			personaState.list = applyPersonaApplied(personaState.list, e.conv, e.data);
			renderPersonaHeader();
			renderPersonaGroup();
			break;
		case "action.request":
			state.pendingByConv.set(e.conv, (state.pendingByConv.get(e.conv) ?? 0) + 1);
			renderConversations();
			break;
		case "action.resolved":
			if (state.pendingByConv.get(e.conv)) state.pendingByConv.set(e.conv, state.pendingByConv.get(e.conv) - 1);
			renderConversations();
			break;
		case "memo.updated":
			memoController.receive(e.data);
			return;
		case "profile.updated":
			receiveProfile(e.data);
			return;
		case "version.available":
			renderVersionNotice(parseNotice(e.data));
			loadUpdateStatus();
			return;
		case "update.progress":
			showUpdateProgress(progressLine(e.data));
			return;
		case "update.result":
			showUpdateProgress(resultLine(e.data));
			loadUpdateStatus();
			return;
		case "security-check.updated":
			applySecurityBody(e.data);
			return;
		case "repo-security-check.updated":
			repoSecurity.apply(e.data);
			return;
		case "formal-verification.updated":
			applyFormal(e.data);
			return;
		case "notifications.updated":
			notificationSettings.updated(e.data);
			return;
		case "security-check.held":
			showHeldCard(e.data);
			return;
		case "security-check.state":
			securityInbox.merge(e.data);
			return;
		case "security-check.allowed-values.updated":
			allowedValues.updated(e.data.revision);
			securityBaseline.updated(e.data.revision);
			return;
		case "security-check.resolved":
			void securityInbox.detail(e.data.id);
			return;
		case "voice.updated":
			voice.reads += 1;
			void applyVoiceSetting(voiceEnabledFrom(e.data));
			return;
		case "voice.install.progress":
			voice.install = installStatusWith(voice.install, e.data);
			renderVoiceInstall();
			if (e.data?.state === "failed") systemLine(`음성 설치 실패: ${e.data.message}`, true);
			else if (e.data?.state === "done") systemLine("음성 설치를 끝냈습니다. '음성 꺼짐'을 눌러 켜세요.");
			return;
		case "model.changed":
			renderModels(e.data);
			return;
		case "device.list":
			renderDeviceRequests(e.data);
			enrollment.setDevices(e.data);
			return;
		case "device.pairing":
			deviceBannerState.pairing = e.data;
			renderDeviceRequests();
			return;
		case "conversation.thread": {
			const conv = state.conversations.find((c) => c.id === e.conv);
			if (conv) conv.threadId = e.data.threadId;
			break;
		}
		case "message.user":
			// The user just spoke to main (Store.acceptMainUser): show it entering Zig on the status drawing.
			if (e.conv === "main" && !decisionCommand(e)) signalUserMessage(statusParts, statusMotion());
			break;
		case "message.final":
			setLastText(e.conv, e.seq, e.data.text);
			rememberFinal(e.conv, e.seq, e.data.text);
			break;
		case "turn.started":
			state.running.add(e.conv);
			renderInterrupt();
			renderPersonaGroup();
			break;
		case "turn.completed": {
			state.running.delete(e.conv);
			renderInterrupt();
			renderPersonaGroup();
			// A report-only turn names its published message (report_event_seq); user turns keep the last answer.
			const speech = e.conv === state.current ? speechTextForTurn(e.data, tts.lastText.get(e.conv), (seq) => tts.finals.get(`${e.conv}/${seq}`)) : null;
			if (tts.enabled && speech) speakSummary(speech);
			else if (tts.enabled && e.conv === state.current && Number.isInteger(e.data?.report_event_seq)) {
				requestReportSpeech(e.conv, e.data.report_event_seq);
			}
			break;
		}
	}
	if (e.conv === state.current) {
		trackSeq(e);
		renderEvent(e);
	}
}

// Improvement 71: the gateway's voice setting. Off hides and stops the voice features; the block after clap applies it.
const voice = { enabled: true, busy: false, reads: 0, install: null };
const tts = {
	enabled: localStorage.getItem(TTS_KEY) === "1",
	queue: Promise.resolve(),
	audio: null,
	lastText: new Map(),
	lastTextSeq: new Map(),
	finals: new Map(),
	pendingReports: new Map(),
	gen: 0,
};
const FINALS_MAX = 400;

/** Stored final messages by `conv/seq`, so a report-only turn can pick its published message for speech. */
// Bug 82: a missed older final from a late history page is shown but does not replace the newest answer.
function setLastText(conv, seq, text) {
	if (typeof seq === "number") {
		if (seq < (tts.lastTextSeq.get(conv) ?? 0)) return;
		tts.lastTextSeq.set(conv, seq);
	}
	tts.lastText.set(conv, text);
}

function rememberFinal(conv, seq, text) {
	if (!seq || typeof text !== "string") return;
	tts.finals.set(`${conv}/${seq}`, text);
	while (tts.finals.size > FINALS_MAX) tts.finals.delete(tts.finals.keys().next().value);
}

/** Resolve a report-only turn from its exact stored event when that message was outside the loaded history window. */
function requestReportSpeech(conv, seq) {
	const key = `${conv}/${seq}`;
	if (tts.pendingReports.has(key)) return;
	const timeout = setTimeout(() => tts.pendingReports.delete(key), 30_000);
	tts.pendingReports.set(key, { conv, seq, timeout, speak: true });
	sendPendingReportSpeech({ conv, seq });
}

function sendPendingReportSpeech(report) {
	if (!send({ type: "history.get", conv: report.conv, before: report.seq + 1, limit: 1 })) return;
	historyRequests.push({ kind: "report", conv: report.conv, seq: report.seq });
}

function resendPendingReportSpeech() {
	for (const report of tts.pendingReports.values()) {
		if (report.speak) sendPendingReportSpeech(report);
	}
}

function clearPendingReportSpeech(conv) {
	for (const [key, report] of tts.pendingReports) {
		if (conv !== undefined && !key.startsWith(`${conv}/`)) continue;
		report.speak = false;
	}
}

function resolveReportSpeech(request, page) {
	const key = `${request.conv}/${request.seq}`;
	const report = tts.pendingReports.get(key);
	if (report) {
		clearTimeout(report.timeout);
		tts.pendingReports.delete(key);
	}
	const event = (page.events ?? []).find((candidate) =>
		candidate.type === "message.final" && candidate.seq === request.seq,
	);
	if (!event) return;
	rememberFinal(page.conv, event.seq, event.data.text);
	if (report?.speak && tts.enabled && page.conv === state.current) void speakSummary(event.data.text);
}

function stopSpeech() {
	tts.gen += 1;
	if (tts.audio) tts.audio.pause();
}
const ttsButton = $("toggle-tts");

function renderTtsToggle() {
	ttsButton.textContent = tts.enabled ? "음성 답변 켜짐" : "음성 답변 꺼짐";
	ttsButton.setAttribute("aria-pressed", String(tts.enabled));
	ttsButton.classList.toggle("on", tts.enabled);
}

async function postJson(path, payload) {
	const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
	if (!res.ok) {
		const body = await res.json().catch(() => ({}));
		throw new Error(body.error ?? String(res.status));
	}
	return res;
}

async function fetchSpeech(text) {
	return URL.createObjectURL(await (await postJson("/api/tts", { text })).blob());
}

function playSpeech(url) {
	tts.audio = new Audio(url);
	return new Promise((resolve) => {
		tts.audio.onended = resolve;
		tts.audio.onerror = resolve;
		tts.audio.onpause = resolve;
		tts.audio.play().catch((err) => {
			systemLine(`음성 재생 실패: ${err}`, true);
			resolve();
		});
	}).finally(() => {
		tts.audio = null;
	});
}

// 답변을 문장 묶음으로 나눠 조각마다 합성하고, 한 조각을 재생하는 동안 다음 조각을 미리 받아 둡니다.
// (합성이 재생보다 빨라서 조각 사이가 끊기지 않고, 첫 소리가 전체 합성을 기다리지 않습니다.)
function speak(text, { force = false, maxChunks = Infinity } = {}) {
	const gen = tts.gen;
	const active = () => voice.enabled && (force || tts.enabled) && tts.gen === gen;
	tts.queue = tts.queue.then(async () => {
		if (!active()) return;
		let next = null;
		try {
			const chunks = (await (await postJson("/api/tts/chunks", { text })).json()).chunks.slice(0, maxChunks);
			let index = 0;
			next = chunks.length ? fetchSpeech(chunks[0]) : null;
			while (next && active()) {
				const url = await next;
				index += 1;
				next = index < chunks.length ? fetchSpeech(chunks[index]) : null;
				if (active()) await playSpeech(url);
				URL.revokeObjectURL(url);
			}
		} catch (err) {
			systemLine(`음성 답변 실패: ${err instanceof Error ? err.message : err}`, true);
		}
		next?.then(URL.revokeObjectURL, () => {});
	});
}

async function speakSummary(text) {
	if (!voice.enabled) return;
	try {
		const { summary } = await (await postJson("/api/tts/summary", { text })).json();
		devLog("in", { type: "tts.summary", data: { summary } });
		speak(summary);
	} catch (err) {
		systemLine(`음성 요약 실패(${err instanceof Error ? err.message : err}), 앞부분만 읽습니다.`, true);
		speak(text, { maxChunks: 2 });
	}
}

function readLastInFull() {
	const text = tts.lastText.get(state.current);
	if (!text) {
		systemLine("읽을 답변이 아직 없습니다.");
		return;
	}
	if (tts.audio) tts.audio.pause();
	speak(text, { force: true });
}

ttsButton.onclick = () => {
	tts.enabled = !tts.enabled;
	localStorage.setItem(TTS_KEY, tts.enabled ? "1" : "0");
	if (!tts.enabled) {
		clearPendingReportSpeech();
		if (tts.audio) tts.audio.pause();
	}
	renderTtsToggle();
};
renderTtsToggle();

let omoStatus = null;

function setOmo(status) {
	omoStatus = status;
	renderOmo();
	if (status === "ready") void loadModels();
	else modelSelect.disabled = true;
}

function renderOmo() {
	if (omoStatus === null) return;
	const ready = omoStatus === "ready";
	const checking = ready && state.ws?.readyState === WebSocket.OPEN && isUnknown(activity, state.current);
	els.omo.textContent = checking ? "작업 상태 확인 중" : ready ? "엔진 연결됨" : omoStatus === "connecting" ? "엔진 연결 중" : "엔진 끊김";
	els.omo.classList.toggle("ok", ready);
}

// ---- omo model choice (GET/PUT /api/model; other clients follow via model.changed) ----
const modelSelect = $("model-select");
const modelPending = $("model-pending");
const PROVIDER_LABELS = { "anthropic-subscription": "Claude", "chatgpt-subscription": "GPT" };
let modelInfo = null;

function renderModels(info) {
	modelInfo = info;
	modelSelect.replaceChildren();
	const groups = new Map();
	for (const m of info.options) {
		if (!groups.has(m.provider)) groups.set(m.provider, []);
		groups.get(m.provider).push(m);
	}
	for (const [provider, models] of groups) {
		const group = document.createElement("optgroup");
		group.label = PROVIDER_LABELS[provider] ?? provider;
		for (const m of models) group.append(new Option(m.name, `${m.provider}/${m.id}`));
		modelSelect.append(group);
	}
	if (info.current) modelSelect.value = `${info.current.provider}/${info.current.id}`;
	modelSelect.title = info.current ? `엔진 모델: ${info.current.name}` : "엔진 모델";
	// A held switch stays on the current model until the next message compacts the context for the target.
	const pending = info.pending ?? null;
	modelPending.hidden = !pending;
	if (pending) {
		modelPending.textContent = `→ ${pending.name} 대기`;
		modelPending.title = `${pending.name}(으)로 바꾸려면 컨텍스트를 줄여야 합니다. 다음 메시지를 보낼 때 압축한 뒤 적용됩니다. 그때까지 ${info.current?.name ?? "현재 모델"}을(를) 씁니다.`;
		modelSelect.title += ` · ${pending.name}: 다음 메시지 때 압축 뒤 적용`;
	}
	modelSelect.disabled = info.options.length === 0;
}

async function loadModels() {
	try {
		const res = await fetch("/api/model");
		const body = await res.json();
		if (!res.ok) throw new Error(body.error ?? res.status);
		renderModels(body);
	} catch (error) {
		modelSelect.disabled = true;
		modelSelect.title = `모델 목록을 불러오지 못했습니다: ${error.message}`;
	}
}

modelSelect.onchange = async () => {
	const [provider, ...rest] = modelSelect.value.split("/");
	modelSelect.disabled = true;
	try {
		const res = await fetch("/api/model", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider, modelId: rest.join("/") }) });
		const body = await res.json();
		if (!res.ok) throw new Error(body.error ?? res.status);
		renderModels(body);
	} catch (error) {
		if (modelInfo) renderModels(modelInfo);
		modelSelect.title = `모델을 바꾸지 못했습니다: ${error.message}`;
	}
};

function sendWebPresence(visible = document.visibilityState === "visible") {
	if (state.ws?.readyState === WebSocket.OPEN) send({ type: "client.presence", data: { visible } });
}
document.addEventListener("visibilitychange", () => sendWebPresence());
window.addEventListener("pagehide", () => sendWebPresence(false));
window.addEventListener("pageshow", () => sendWebPresence());

/** Callbacks belong to the socket that registered them: once state.ws moves on, a late open/message/close changes nothing. */
function connect() {
	const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
	const generation = beginGeneration(activity);
	const statusGeneration = beginStatusGeneration(workStatus);
	decisionGeneration = generation;
	beginDetailGeneration(inbox.state, generation);
	state.ws = ws;
	ws.onopen = () => {
		if (ws !== state.ws) return;
		historyRequests.length = 0;
		els.conn.textContent = "게이트웨이 연결됨";
		$("head-avatar").classList.add("live");
		renderActivity();
		inbox.online = true;
		void securityInbox.connect();
		void allowedValues.connect();
		void securityBaseline.connect();
		renderInboxOnline();
		send({ type: "hello", data: { client: "web-dev", version: "0.1.0" } });
		sendWebPresence();
		resendPendingReportSpeech();
		void readVoiceSetting();
		void readSecuritySetting();
		void repoSecurity.read();
		void readFormal();
		void notificationSettings.connect();
		void readVoiceInstall();
		// Also after an update restarted the gateway: the new version and the update result show without a reload.
		loadUpdateStatus();
	};
	ws.onmessage = (m) => {
		if (ws !== state.ws) return;
		onServerEvent(JSON.parse(m.data), generation, statusGeneration);
	};
	ws.onclose = () => {
		if (ws !== state.ws) return;
		endGeneration(activity, generation);
		if (endStatusGeneration(workStatus, statusGeneration)) renderWorkStatusAll();
		els.conn.textContent = "재연결 대기";
		$("head-avatar").classList.remove("live");
		renderActivity();
		state.sessionTransitions.clear();
		renderSessionTransition();
		inbox.online = false;
		securityDetailsRequested.clear();
		securityInbox.disconnect();
		allowedValues.disconnect();
		securityBaseline.disconnect();
		notificationSettings.disconnect();
		historyRequests.length = 0;
		renderInboxOnline();
		setTimeout(connect, 1500);
	};
}

// Message references (backlog 28): tags for stored messages of the open conversation, sent as their event seqs.
const refs = { state: createReferences(), tray: $("ref-tray"), list: $("ref-list"), note: $("ref-note") };

function renderReferences() {
	renderReferenceTray(refs, refs.state, (seq, chip) => {
		const at = [...refs.list.children].indexOf(chip);
		const hadFocus = chip.contains(document.activeElement);
		if (!removeReference(refs.state, seq)) return;
		renderReferences();
		if (hadFocus) (refs.list.children[Math.min(at, refs.list.children.length - 1)] ?? els.input).focus();
	}, roleLabels());
}

function addReferenceFromRow(row) {
	const source = rowSource(row);
	if (!source) return;
	if (addReference(refs.state, state.current, source) === "added") els.input.focus();
	renderReferences();
}

els.messages.addEventListener("contextmenu", (ev) => {
	const row = ev.target instanceof Element ? ev.target.closest(".msg[data-ref-seq]") : null;
	if (!row) return;
	ev.preventDefault();
	addReferenceFromRow(row);
});
els.messages.addEventListener("click", (ev) => {
	const button = ev.target instanceof Element ? ev.target.closest(".msg-ref-btn") : null;
	if (button) addReferenceFromRow(button.closest(".msg"));
});

function sendText() {
	if (state.sessionTransitions.has(state.current)) return;
	cancelAutoSend();
	const text = els.input.value.trim();
	const plan = planSend(text, refs.state, parseOptionCommand, attach.items.length);
	if (plan.kind === "none") return;
	if (plan.kind === "blocked") {
		refs.state.notice = plan.notice;
		renderReferences();
		return;
	}
	if (plan.kind === "upload") {
		void sendWithImages(text);
		return;
	}
	if (plan.kind === "command") {
		els.input.value = "";
		els.input.style.height = "";
		scrollToBottom(true);
		void applyOptionCommand(plan.command);
		return;
	}
	// Not taken by the socket (offline): the draft and the tags stay for a retry.
	if (!send({ type: "input.text", conv: state.current, data: plan.data })) return;
	clearReferences(refs.state);
	renderReferences();
	els.input.value = "";
	els.input.style.height = "";
	scrollToBottom(true);
}

// Image attachments: picked, pasted or dropped images wait in the tray, are uploaded on send, and go out by name.
const MAX_ATTACH = 4;
const MAX_SIDE = 2048;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const attach = { items: [], busy: false, tray: $("attach-tray"), input: $("attach-input"), button: $("attach") };

function imageStrip(names) {
	const strip = document.createElement("div");
	strip.className = "msg-images";
	for (const name of names) {
		const a = document.createElement("a");
		a.href = `/api/media/${encodeURIComponent(name)}`;
		a.target = "_blank";
		a.rel = "noopener noreferrer";
		const img = document.createElement("img");
		img.src = a.href;
		img.alt = "첨부 이미지";
		img.loading = "lazy";
		img.addEventListener("load", () => scrollToBottom());
		a.appendChild(img);
		strip.appendChild(a);
	}
	return strip;
}

function renderTray() {
	attach.tray.replaceChildren();
	attach.tray.hidden = attach.items.length === 0;
	attach.items.forEach((item, i) => {
		const box = document.createElement("div");
		box.className = "attach-thumb";
		const img = document.createElement("img");
		img.src = item.url;
		img.alt = item.file.name || "첨부 이미지";
		const remove = document.createElement("button");
		remove.type = "button";
		remove.textContent = "×";
		remove.title = "빼기";
		remove.disabled = attach.busy;
		remove.onclick = () => {
			URL.revokeObjectURL(item.url);
			attach.items.splice(i, 1);
			renderTray();
		};
		box.append(img, remove);
		attach.tray.appendChild(box);
	});
	if (attach.busy) {
		const note = document.createElement("span");
		note.className = "attach-note";
		note.textContent = "올리는 중…";
		attach.tray.appendChild(note);
	}
}

function addAttachments(files) {
	if (attach.busy) {
		systemLine("이미지를 올리는 동안에는 첨부를 추가할 수 없습니다.");
		return;
	}
	const images = [...files].filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type));
	if (images.length < files.length) systemLine("PNG, JPG, GIF, WebP 이미지만 보낼 수 있습니다.", true);
	for (const file of images) {
		if (attach.items.length >= MAX_ATTACH) {
			systemLine(`이미지는 한 번에 ${MAX_ATTACH}장까지 보낼 수 있습니다.`, true);
			break;
		}
		attach.items.push({ file, url: URL.createObjectURL(file) });
	}
	renderTray();
	els.input.focus();
}

/** Big photos are shrunk to MAX_SIDE and re-encoded as JPEG before upload; GIFs go as they are (animation). */
async function prepareImage(file) {
	if (file.type === "image/gif") return file;
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	if (scale === 1 && file.size <= 4 * 1024 * 1024) {
		bitmap.close();
		return file;
	}
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), "image/jpeg", 0.85));
}

async function uploadImage(file) {
	const image = await prepareImage(file);
	if (image.size > MAX_UPLOAD_BYTES) throw new Error("이미지는 한 장당 10 MiB까지 업로드할 수 있습니다. 더 작은 이미지를 선택하세요.");
	const form = new FormData();
	form.append("image", image, file.name || "image");
	const res = await fetch("/api/upload", { method: "POST", body: form });
	const body = await res.json().catch(() => ({}));
	if (res.status === 413) throw new Error("서버 또는 프록시가 요청 크기를 거부했습니다(HTTP 413). 더 작은 이미지를 선택하세요. 초안은 유지했습니다.");
	if (!res.ok || !body.name) throw new Error(body.error ?? String(res.status));
	return body.name;
}

async function sendWithImages(text) {
	if (attach.busy || state.sessionTransitions.has(state.current)) return;
	// The conversation and the tags as they are now go out with the images; the tags are locked until the upload ends.
	const conv = state.current;
	const draft = els.input.value;
	const references = referenceSeqs(refs.state);
	attach.busy = true;
	refs.state.locked = true;
	renderTray();
	renderReferences();
	try {
		const names = [];
		for (const item of attach.items) names.push(await uploadImage(item.file));
		if (state.sessionTransitions.has(conv)) return;
		if (!send({ type: "input.text", conv, data: inputData(text, { images: names, references }) })) return;
		for (const item of attach.items) URL.revokeObjectURL(item.url);
		attach.items = [];
		clearReferences(refs.state);
		if (state.current === conv && els.input.value === draft) {
			els.input.value = "";
			els.input.style.height = "";
		}
		if (state.current === conv) scrollToBottom(true);
	} catch (error) {
		systemLine(`이미지를 올리지 못했습니다: ${error.message}`, true);
	} finally {
		attach.busy = false;
		refs.state.locked = false;
		renderTray();
		renderReferences();
	}
}

attach.button.onclick = () => attach.input.click();
attach.input.onchange = () => {
	addAttachments(attach.input.files);
	attach.input.value = "";
};
els.input.addEventListener("paste", (ev) => {
	const files = [...(ev.clipboardData?.files ?? [])];
	if (files.length === 0) return;
	ev.preventDefault();
	addAttachments(files);
});
for (const zone of [els.messages, els.composer]) {
	zone.addEventListener("dragover", (ev) => {
		if ([...ev.dataTransfer.types].includes("Files")) ev.preventDefault();
	});
	zone.addEventListener("drop", (ev) => {
		if (!ev.dataTransfer.files.length) return;
		ev.preventDefault();
		addAttachments(ev.dataTransfer.files);
	});
}

const deviceBanner = $("device-requests");

async function deviceAction(id, path, method) {
	const res = await fetch(`/api/devices/${id}${path}`, { method });
	if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? String(res.status));
}

const deviceBannerState = { devices: [], pairing: null };

function renderDeviceRequests(devices = deviceBannerState.devices) {
	deviceBannerState.devices = devices;
	deviceBanner.replaceChildren();
	const pairing = deviceBannerState.pairing;
	if (pairing?.locked) {
		const row = document.createElement("div");
		row.className = "device-request";
		const text = document.createElement("span");
		text.textContent = `기기 등록 요청이 ${pairing.failures}번 거절·만료되어 잠겼습니다. 새 기기를 등록하려면 잠금을 푸세요.`;
		const unlock = document.createElement("button");
		unlock.className = "btn ok";
		unlock.textContent = "잠금 해제";
		unlock.onclick = () => deviceAction("unlock", "", "POST").catch((err) => systemLine(`잠금 해제 실패: ${err.message}`, true));
		row.append(text, unlock);
		deviceBanner.append(row);
	}
	for (const d of devices.filter((x) => x.status === "pending")) {
		const row = document.createElement("div");
		row.className = "device-request";
		const text = document.createElement("span");
		text.textContent = `새 기기 접속 요청: ${d.name} · 확인 번호 `;
		const code = document.createElement("b");
		code.textContent = d.code;
		text.append(code, " · 30초 안에 승인하지 않으면 자동 거절");
		const button = (label, cls, path) => {
			const b = document.createElement("button");
			b.className = `btn ${cls}`;
			b.textContent = label;
			b.onclick = () => deviceAction(d.id, path, "POST").catch((err) => systemLine(`기기 ${label} 실패: ${err.message}`, true));
			return b;
		};
		row.append(text, button("승인", "ok", "/approve"), button("거절", "danger", "/deny"));
		deviceBanner.append(row);
	}
}

async function listDevicesCommand(deleteIndex) {
	const res = await fetch("/api/devices");
	if (!res.ok) throw new Error(res.status === 403 ? "기기 관리는 맥에서만 할 수 있습니다" : String(res.status));
	const devices = await res.json();
	if (deleteIndex !== undefined) {
		const target = devices[deleteIndex - 1];
		if (!target) throw new Error(`${deleteIndex}번 기기가 없습니다`);
		await deviceAction(target.id, "", "DELETE");
		systemLine(`기기 삭제: ${target.name} (이 기기는 다시 등록해야 접속할 수 있습니다)`);
		return;
	}
	const status = { pending: "승인 대기", approved: "승인됨", denied: "거절됨" };
	const when = (ts) => (ts ? new Date(ts).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "medium", hourCycle: "h23" }) : "접속 기록 없음");
	systemLine(devices.length ? `등록된 기기: ${devices.map((d, i) => `${i + 1}. ${d.name} · ${status[d.status] ?? d.status} · 마지막 접속 ${when(d.lastSeen)}`).join(" / ")}` : "등록된 기기가 없습니다.");
}

async function applyOptionCommand(command) {
	if (needsVoice(command) && !voice.enabled) {
		systemLine(VOICE_DISABLED_LINE);
		scrollToBottom();
		return;
	}
	if (command.kind === "readFull") {
		readLastInFull();
		return;
	}
	if (command.kind === "devices" || command.kind === "deviceDelete") {
		await listDevicesCommand(command.index).catch((err) => systemLine(`기기 명령 실패: ${err.message}`, true));
		scrollToBottom();
		return;
	}
	if (command.kind === "voice") await setVoiceEnabled(command.value);
	if (command.kind === "set" && command.option === "tts" && tts.enabled !== command.value) ttsButton.onclick();
	if (command.kind === "set" && command.option === "wake" && Boolean(wake.vad) !== command.value) await wakeButton.onclick();
	if (command.kind === "set" && command.option === "clap" && Boolean(clap.ctx) !== command.value) await clapButton.onclick();
	systemLine(optionStatusLine(voice.enabled, { tts: tts.enabled, wake: Boolean(wake.vad), clap: Boolean(clap.ctx) }));
	scrollToBottom();
}

els.composer.addEventListener("submit", (ev) => {
	ev.preventDefault();
	sendText();
});
const slash = { el: $("slash-menu"), omo: null, loading: null, failed: false, items: [], index: 0 };

function loadSlashCommands() {
	// The list is the open conversation's: a persona session's skills are its allowlist (the gateway filters them).
	const conv = state.current;
	slash.loading ??= fetch(`/api/commands?conv=${encodeURIComponent(conv)}`)
		.then(async (res) => {
			if (!res.ok) throw new Error(String(res.status));
			const list = await res.json();
			if (conv !== state.current) return;
			slash.omo = list;
			slash.failed = false;
		})
		.catch(() => {
			slash.failed = true;
		})
		.finally(() => {
			slash.loading = null;
			renderSlashMenu();
		});
}

function closeSlashMenu() {
	slash.el.hidden = true;
	slash.items = [];
}

function resetSlashCommands() {
	slash.omo = null;
	slash.failed = false;
	closeSlashMenu();
}

function renderSlashMenu() {
	const query = slashQuery(els.input.value);
	if (query === null) return closeSlashMenu();
	if (!slash.omo && !slash.loading && !slash.failed) loadSlashCommands();
	slash.items = filterCommands([...(slash.omo ?? []), ...visibleCommands(WEB_COMMANDS, voice.enabled)], query);
	slash.index = Math.min(slash.index, Math.max(0, slash.items.length - 1));
	const rows = slash.items.map((c, i) => {
		const row = document.createElement("div");
		row.className = `slash-item${i === slash.index ? " active" : ""}`;
		row.setAttribute("role", "option");
		const name = document.createElement("span");
		name.className = "slash-name";
		name.textContent = `/${c.name}`;
		const desc = document.createElement("span");
		desc.className = "slash-desc";
		desc.textContent = c.description;
		desc.title = c.description;
		const src = document.createElement("span");
		src.className = "slash-src";
		src.textContent = SOURCE_LABELS[c.source] ?? c.source;
		row.append(name, desc, src);
		row.addEventListener("pointerdown", (ev) => {
			ev.preventDefault();
			pickSlashCommand(i);
		});
		return row;
	});
	const note = slash.loading ? "엔진 명령과 스킬을 불러오는 중…" : slash.failed ? "엔진 명령과 스킬을 불러오지 못했습니다. 웹 지그 명령만 보입니다." : rows.length === 0 ? "맞는 명령이나 스킬이 없습니다." : "";
	if (note) {
		const div = document.createElement("div");
		div.className = "slash-note";
		div.textContent = note;
		rows.push(div);
	}
	slash.el.replaceChildren(...rows);
	slash.el.hidden = false;
	slash.el.querySelector(".slash-item.active")?.scrollIntoView({ block: "nearest" });
}

function pickSlashCommand(i) {
	const c = slash.items[i];
	if (!c) return;
	els.input.value = commandInsertText(c);
	els.input.dispatchEvent(new Event("input"));
	closeSlashMenu();
	els.input.focus();
	els.input.setSelectionRange(els.input.value.length, els.input.value.length);
}

function slashMenuKey(ev) {
	if (slash.el.hidden || ev.isComposing) return false;
	if (ev.key === "Escape") {
		closeSlashMenu();
		return true;
	}
	if (slash.items.length === 0) return false;
	if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
		const step = ev.key === "ArrowDown" ? 1 : -1;
		slash.index = (slash.index + step + slash.items.length) % slash.items.length;
		renderSlashMenu();
		return true;
	}
	if (ev.key === "Tab" || (ev.key === "Enter" && !ev.shiftKey)) {
		pickSlashCommand(slash.index);
		return true;
	}
	return false;
}

els.input.addEventListener("keydown", (ev) => {
	if (slashMenuKey(ev)) {
		ev.preventDefault();
		return;
	}
	if (slash.el.hidden) {
		const recalled = recallKey(ev, els.input, recall.rec, recall.sent.map((s) => s.text));
		if (recalled !== null) {
			ev.preventDefault();
			cancelAutoSend();
			els.input.value = recalled;
			els.input.setSelectionRange(recalled.length, recalled.length);
			els.input.style.height = "auto";
			els.input.style.height = `${Math.min(els.input.scrollHeight, 200)}px`;
			return;
		}
	}
	if (ev.key === "Escape") cancelAutoSend("Esc");
	if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
		ev.preventDefault();
		sendText();
	}
});
els.input.addEventListener("input", (ev) => {
	if (ev.isTrusted) {
		cancelAutoSend("입력창을 고쳐서");
		resetRecall(recall.rec);
	}
	els.input.style.height = "auto";
	els.input.style.height = `${Math.min(els.input.scrollHeight, 200)}px`;
	slash.index = 0;
	renderSlashMenu();
});
els.input.addEventListener("blur", closeSlashMenu);
slash.el.addEventListener("pointerdown", (ev) => ev.preventDefault());
$("new-conv").onclick = () => {
	const title = prompt("새 대화 이름", "새 작업");
	if (title) send({ type: "conversation.create", data: { title } });
};
$("interrupt").onclick = () => send({ type: "input.interrupt", conv: state.current, data: {} });
$("rotate-session").onclick = () => {
	if (!confirm("이 대화의 엔진 세션을 새로 시작할까요?\n화면의 기록은 그대로 남고, 최근 대화 일부를 새 세션에 넘겨 줍니다.")) return;
	send({ type: "conversation.rotate", conv: state.current });
};
function toggleDevPanel() {
	const open = els.app.classList.toggle("dev-hidden") === false;
	$("toggle-dev").setAttribute("aria-expanded", String(open));
}
$("toggle-dev").onclick = toggleDevPanel;
$("clear-dev").onclick = () => {
	els.devLog.innerHTML = "";
	devLast = null;
};

let recorder = null;
let chunks = [];
els.mic.onclick = async () => {
	if (recorder && recorder.state === "recording") {
		recorder.stop();
		return;
	}
	if (!voice.enabled) return;
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		if (!voice.enabled) {
			for (const t of stream.getTracks()) t.stop();
			return;
		}
		chunks = [];
		recorder = new MediaRecorder(stream);
		recorder.ondataavailable = (ev) => chunks.push(ev.data);
		recorder.onstop = async () => {
			for (const t of stream.getTracks()) t.stop();
			els.mic.classList.remove("recording");
			if (!voice.enabled) {
				els.mic.textContent = "마이크";
				return;
			}
			els.mic.classList.add("busy");
			els.mic.textContent = "인식 중";
			const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
			const form = new FormData();
			form.append("audio", blob, "voice.webm");
			try {
				const res = await fetch(`/api/voice?conv=${encodeURIComponent(state.current)}`, { method: "POST", body: form });
				const body = await res.json();
				if (!res.ok) systemLine(`음성 인식 실패: ${body.error}`, true);
			} catch (err) {
				systemLine(`음성 인식 실패: ${err}`, true);
			} finally {
				els.mic.classList.remove("busy");
				els.mic.textContent = "마이크";
			}
		};
		recorder.start();
		els.mic.classList.add("recording");
		els.mic.textContent = "녹음 중 (눌러서 전송)";
	} catch (err) {
		systemLine(`마이크를 쓸 수 없습니다: ${err}`, true);
	}
};

const WAKE_SAMPLE_RATE = 16000;
const WAKE_ARMED_MS = 8000;
const wake = { vad: null, armedUntil: 0, queue: Promise.resolve() };
const wakeButton = $("toggle-wake");

function setWakeStatus(status) {
	const labels = { off: "호출어 꺼짐", loading: "호출어 준비 중", listening: "헤이 지그 대기", armed: "말씀하세요" };
	wakeButton.textContent = labels[status];
	wakeButton.setAttribute("aria-pressed", String(status !== "off"));
	wakeButton.classList.toggle("on", status === "listening" || status === "loading");
	wakeButton.classList.toggle("armed", status === "armed");
}

function chime(frequency = 880) {
	const ctx = new AudioContext();
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.frequency.value = frequency;
	gain.gain.setValueAtTime(0.15, ctx.currentTime);
	gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
	osc.connect(gain).connect(ctx.destination);
	osc.start();
	osc.stop(ctx.currentTime + 0.25);
	osc.onended = () => ctx.close();
}

async function transcribeSamples(samples, prompt) {
	const form = new FormData();
	form.append("audio", encodeWav(samples, WAKE_SAMPLE_RATE), "wake.wav");
	if (prompt) form.append("prompt", prompt);
	const res = await fetch("/api/transcribe", { method: "POST", body: form });
	const body = await res.json();
	if (!res.ok) throw new Error(body.error ?? String(res.status));
	return String(body.text ?? "").trim();
}

function fillComposer(text) {
	els.input.value = text;
	els.input.dispatchEvent(new Event("input"));
	els.input.focus();
}

function disarm() {
	wake.armedUntil = 0;
	if (wake.vad) setWakeStatus("listening");
}

function arm() {
	wake.armedUntil = Date.now() + WAKE_ARMED_MS;
	setWakeStatus("armed");
	setTimeout(() => {
		if (wake.armedUntil && Date.now() >= wake.armedUntil) disarm();
	}, WAKE_ARMED_MS + 50);
}

const AUTO_SEND_SECONDS = 3;
const autoSend = { timer: null, left: 0 };
const sendButton = $("send");

function cancelAutoSend(reason) {
	if (!autoSend.timer) return;
	clearInterval(autoSend.timer);
	autoSend.timer = null;
	sendButton.textContent = "전송";
	sendButton.classList.remove("counting");
	if (reason) systemLine(`자동 전송 취소 (${reason})`);
}

function scheduleAutoSend() {
	cancelAutoSend();
	autoSend.left = AUTO_SEND_SECONDS;
	sendButton.textContent = `전송 ${autoSend.left}`;
	sendButton.classList.add("counting");
	autoSend.timer = setInterval(() => {
		autoSend.left -= 1;
		if (autoSend.left > 0) {
			sendButton.textContent = `전송 ${autoSend.left}`;
			return;
		}
		sendText();
	}, 1000);
}

function voiceCommand(text) {
	fillComposer(text);
	scheduleAutoSend();
}

function stopForTripleHey() {
	stopSpeech();
	cancelAutoSend();
	send({ type: "input.interrupt", conv: state.current, data: {} });
	systemLine("헤이 헤이 헤이: 하던 작업을 멈췄습니다. 말씀하세요.");
	chime();
	arm();
}

async function onWakeSegment(samples, armed, duringSpeech) {
	if (!voice.enabled) return;
	let text;
	try {
		text = await transcribeSamples(samples, armed ? null : "헤이 지그. 헤이 헤이 헤이.");
	} catch (err) {
		systemLine(`호출어 인식 실패: ${err instanceof Error ? err.message : err}`, true);
		return;
	}
	devLog("in", { type: "wake.heard", data: { text, armed, duringSpeech } });
	if (isTripleHey(text)) {
		stopForTripleHey();
		return;
	}
	if (duringSpeech) return;
	if (autoSend.timer && isCancelWord(text)) {
		cancelAutoSend("음성");
		return;
	}
	const hit = matchWake(text);
	if (!armed && !hit && text) els.input.placeholder = `들은 말: "${text.slice(0, 40)}" (호출어 아님)`;
	else els.input.placeholder = "메시지 보내기";
	if (armed) {
		disarm();
		const command = hit ? hit.command : text;
		if (command) voiceCommand(command);
		return;
	}
	if (!hit) return;
	chime();
	if (hit.command) voiceCommand(hit.command);
	else arm();
}

async function stopWake() {
	const current = wake.vad;
	if (!current) return;
	wake.vad = null;
	wake.armedUntil = 0;
	setWakeStatus("off");
	await current.destroy();
}

wakeButton.onclick = async () => {
	if (wake.vad) {
		await stopWake();
		return;
	}
	if (!voice.enabled) return;
	setWakeStatus("loading");
	try {
		wake.vad = await vad.MicVAD.new({
			model: "v5",
			baseAssetPath: "/vendor/",
			onnxWASMBasePath: "/vendor/",
			onSpeechStart: () => {
				if (wake.armedUntil) wake.armedUntil = Date.now() + 30000;
			},
			onSpeechEnd: (samples) => {
				const armed = wake.armedUntil > 0;
				const duringSpeech = Boolean(tts.audio);
				wake.queue = wake.queue.then(() => onWakeSegment(samples, armed, duringSpeech));
			},
		});
		// Voice went off while the model loaded: nothing may listen now.
		if (!voice.enabled) {
			await stopWake();
			return;
		}
		setWakeStatus("listening");
	} catch (err) {
		wake.vad = null;
		setWakeStatus("off");
		systemLine(`호출어 대기를 시작하지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
	}
};
setWakeStatus("off");

const clap = { ctx: null, stream: null };
const clapButton = $("toggle-clap");

function renderClapToggle() {
	clapButton.textContent = !clap.ctx ? "박수 감지 꺼짐" : clap.ctx.state === "suspended" ? "박수 감지 (화면 클릭하면 시작)" : "박수 감지 켜짐";
	clapButton.setAttribute("aria-pressed", String(Boolean(clap.ctx)));
	clapButton.classList.toggle("on", Boolean(clap.ctx));
}

async function onDoubleClap() {
	devLog("in", { type: "clap.double", data: { wakeWasOn: Boolean(wake.vad) } });
	chime(wake.vad ? 440 : 880);
	await wakeButton.onclick();
}

async function startClap() {
	const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
	const ctx = new AudioContext();
	try {
		await ctx.audioWorklet.addModule("/clap-worklet.js");
		const node = new AudioWorkletNode(ctx, "clap-peak");
		const detector = new ClapDetector();
		node.port.onmessage = (ev) => {
			if (tts.audio) return;
			if (detector.feed(ev.data.t, ev.data.peak)) void onDoubleClap();
		};
		ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
	} catch (err) {
		for (const t of stream.getTracks()) t.stop();
		await ctx.close();
		throw err;
	}
	clap.ctx = ctx;
	clap.stream = stream;
	// Voice went off while the mic opened: nothing may listen now.
	if (!voice.enabled) await stopClap();
}

async function stopClap() {
	for (const t of clap.stream?.getTracks() ?? []) t.stop();
	await clap.ctx?.close();
	clap.ctx = null;
	clap.stream = null;
}

clapButton.onclick = async () => {
	if (!voice.enabled) return;
	try {
		if (clap.ctx) await stopClap();
		else await startClap();
	} catch (err) {
		systemLine(`박수 감지를 시작하지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
	}
	// The stored choice is the user's own; a stop forced by the voice setting is not written.
	if (voice.enabled) localStorage.setItem(CLAP_KEY, clap.ctx ? "1" : "0");
	renderClapToggle();
};

renderClapToggle();
const micAvailable = Boolean(navigator.mediaDevices?.getUserMedia);
if (!micAvailable) els.app.classList.add("no-mic");

/** The boot auto-start, run again when voice turns on: the user's stored choice and a mic. */
function autoStartClap() {
	if (!restorePlan(localStorage, micAvailable).clap) return;
	startClap()
		.then(() => {
			renderClapToggle();
			if (clap.ctx?.state !== "suspended") return;
			document.addEventListener("pointerdown", () => clap.ctx?.resume().then(renderClapToggle), { once: true, capture: true });
		})
		.catch((err) => systemLine(`박수 감지를 켜지 못했습니다: ${err instanceof Error ? err.message : err}`, true));
}
autoStartClap();

// ---- Improvement 71: the gateway's voice setting (one on/off for the STT, TTS and mlx-serve servers) ----
const voiceButton = $("toggle-voice");

function renderVoiceToggle() {
	const view = voiceToggleView(voice.enabled);
	voiceButton.textContent = view.text;
	voiceButton.setAttribute("aria-pressed", String(view.pressed));
	voiceButton.classList.toggle("on", view.pressed);
}

/** Off: the four controls disappear, anything running stops, the stored choices stay. On: the boot logic restores them. */
async function applyVoiceSetting(enabled) {
	const changed = voice.enabled !== enabled;
	voice.enabled = enabled;
	els.app.classList.toggle(VOICE_OFF_CLASS, !enabled);
	renderVoiceToggle();
	if (!changed) return;
	renderSlashMenu();
	if (enabled) {
		tts.enabled = restorePlan(localStorage, micAvailable).tts;
		renderTtsToggle();
		autoStartClap();
		return;
	}
	stopSpeech();
	clearPendingReportSpeech();
	if (recorder && recorder.state === "recording") recorder.stop();
	await stopWake();
	await stopClap();
	renderClapToggle();
}

/** GET on connect and on every reconnect; a result older than a later event, PUT or read is dropped. */
async function readVoiceSetting() {
	const read = ++voice.reads;
	const enabled = await fetchVoiceEnabled(fetch);
	if (read === voice.reads) await applyVoiceSetting(enabled);
}

/** PUT from the header toggle or /voice on|off; the response applies the value (the voice.updated event repeats it). */
async function setVoiceEnabled(enabled) {
	if (voice.busy) return;
	voice.busy = true;
	try {
		const res = await fetch(VOICE_SETTING_PATH, voiceSettingRequest(enabled));
		const body = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(body.error ?? String(res.status));
		voice.reads += 1;
		await applyVoiceSetting(voiceEnabledFrom(body));
	} catch (err) {
		systemLine(`음성 설정을 바꾸지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
	} finally {
		voice.busy = false;
	}
}

voiceButton.onclick = () => setVoiceEnabled(!voice.enabled);
renderVoiceToggle();

// ---- Improvement 165: the security check of every user message (settings toggle, blocked draft back in the composer) ----
const SECURITY_CHECK_PATH = "/api/settings/security-check";
const notificationSettings = setupNotificationSettings({ choice: $("notification-mode"), status: $("notification-status") });
const security = { enabled: true, busy: false, read: 0 };
const securityButton = $("toggle-security");

function renderSecurityToggle() {
	securityButton.textContent = security.enabled ? "엔진으로 가는 메시지 검사 켜짐" : "엔진으로 가는 메시지 검사 꺼짐";
	securityButton.setAttribute("aria-pressed", String(security.enabled));
	securityButton.classList.toggle("on", security.enabled);
}

function applySecurityBody(body) {
	if (typeof body?.enabled === "boolean") security.enabled = body.enabled;
	renderSecurityToggle();
}

async function readSecuritySetting() {
	const request = ++security.read;
	const socket = state.ws;
	try {
		const res = await fetch(SECURITY_CHECK_PATH, { cache: "no-store" });
		const body = await res.json();
		if (res.ok && request === security.read && socket === state.ws && inbox.online) applySecurityBody(body);
	} catch {
		// Offline: the reconnect reads it again.
	}
}

async function setSecurityEnabled(enabled) {
	if (security.busy) return;
	security.busy = true;
	try {
		const res = await fetch(SECURITY_CHECK_PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(body.error ?? String(res.status));
		applySecurityBody(body);
	} catch (err) {
		systemLine(`보안검사 설정을 바꾸지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
	} finally {
		security.busy = false;
	}
}

// ---- Improvement 250: the repository security check switch and the formal verification switches ----
const repoSecurity = setupSwitch({ path: "/api/settings/repo-security-check", button: $("toggle-repo-security"), on: "결과물 검사 켜짐", off: "결과물 검사 꺼짐", name: "결과물 검사" });

function setupSwitch({ path, button, on, off, name }) {
	const sw = { enabled: true, busy: false };
	const render = () => {
		button.textContent = sw.enabled ? on : off;
		button.setAttribute("aria-pressed", String(sw.enabled));
		button.classList.toggle("on", sw.enabled);
	};
	sw.apply = (body) => { if (typeof body?.enabled === "boolean") sw.enabled = body.enabled; render(); };
	sw.read = async () => {
		try { const res = await fetch(path, { cache: "no-store" }); if (res.ok) sw.apply(await res.json()); } catch { /* Offline: the reconnect reads it again. */ }
	};
	button.onclick = async () => {
		if (sw.busy) return;
		sw.busy = true;
		try {
			const res = await fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: !sw.enabled }) });
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body.error ?? String(res.status));
			sw.apply(body);
		} catch (err) {
			systemLine(`${name} 설정을 바꾸지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
		} finally {
			sw.busy = false;
		}
	};
	render();
	return sw;
}

const FORMAL_PATH = "/api/settings/formal-verification";
const FORMAL_STATUS = { off: "꺼짐", not_installed: "설치 안 됨", installing: "설치 중…", installed: "설치됨", failed: "설치 실패" };
const formal = { state: null, busy: false };
const formalButton = $("toggle-formal");

function renderFormal() {
	const s = formal.state;
	const enabled = s?.enabled === true;
	formalButton.textContent = s?.busy ? "형식 검증 설치 중…" : enabled ? "형식 검증 켜짐" : "형식 검증 꺼짐";
	formalButton.setAttribute("aria-pressed", String(enabled));
	formalButton.classList.toggle("on", enabled);
	formalButton.disabled = s === null || s.busy === true;
	$("formal-status").textContent = s?.error ?? "";
	$("formal-status").classList.toggle("error", Boolean(s?.error));
	const list = $("formal-tools");
	list.replaceChildren(...(s?.tools ?? []).map((tool) => {
		const item = document.createElement("li");
		item.className = "formal-tool";
		const head = document.createElement("div");
		head.className = "formal-tool-head";
		const label = document.createElement("span");
		label.textContent = `${tool.label} · ${FORMAL_STATUS[tool.status] ?? tool.status}`;
		const button = document.createElement("button");
		button.type = "button";
		button.className = `text-btn${tool.enabled ? " on" : ""}`;
		button.textContent = tool.enabled ? "켜짐" : "꺼짐";
		button.setAttribute("aria-pressed", String(tool.enabled));
		button.setAttribute("aria-label", `${tool.label} ${tool.enabled ? "켜짐" : "꺼짐"}`);
		button.disabled = s.busy === true;
		button.onclick = () => changeFormal(`${FORMAL_PATH}/tools/${encodeURIComponent(tool.id)}`, !tool.enabled);
		head.append(label, button);
		const note = document.createElement("p");
		note.className = "update-note";
		note.textContent = tool.error ? `${tool.description} 실패 원인: ${tool.error}` : tool.description;
		item.append(head, note);
		return item;
	}));
}

function applyFormal(body) {
	if (body && Array.isArray(body.tools)) formal.state = body;
	renderFormal();
}

async function readFormal() {
	try { const res = await fetch(FORMAL_PATH, { cache: "no-store" }); if (res.ok) applyFormal(await res.json()); } catch { /* Offline: the reconnect reads it again. */ }
}

async function changeFormal(path, enabled) {
	if (formal.busy) return;
	formal.busy = true;
	try {
		const res = await fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) { applyFormal(body.state); throw new Error(body.error ?? String(res.status)); }
		applyFormal(body);
	} catch (err) {
		systemLine(`형식 검증 설정을 바꾸지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
	} finally {
		formal.busy = false;
	}
}

formalButton.onclick = () => changeFormal(FORMAL_PATH, !(formal.state?.enabled === true));
renderFormal();

/** A held text comes back into an empty composer of its conversation, so the user can fix it and send again. */
function restoreDraft(conv, text) {
	if (typeof text !== "string" || state.current !== conv || els.input.value !== "" || attach.items.length || refs.state.items.length) return;
	els.input.value = text;
	els.input.focus();
}

// Chat and inbox use the same opaque identity and dedicated sensitive detail.
const heldCards = new Map();
const securityDetailsRequested = new Set();
const securityInbox = createSecurityInbox(fetch, () => renderSecuritySurfaces());
const allowedValues = createAllowedValues(fetch, onAllowedValuesChanged);
let allowedRemoval = undefined;

function onAllowedValuesChanged() {
	// A successful read of the new endpoint establishes support; full canonical detail still gates each approval.
	securityInbox.supported(allowedValues.state.online && allowedValues.state.ready);
	renderAllowedValues();
}

function showHeldCard(held) {
	if (!securityInbox.merge(held)) return;
	if (!decisionById(inbox.state, held.id)) void syncInbox({ reset: true });
}

function securityContents(id, surface) {
	const entry = securityInbox.entries.get(id);
	const view = securityInbox.view(id);
	const held = entry.held;
	const nodes = [make("div", "security-title", held.source === "answer" ? "답변 보안 확인" : "메시지 보안 확인")];
	const list = make("ul", "security-list");
	for (const occurrence of held.occurrences ?? []) {
		const item = make("li");
		item.append(make("span", "security-kind", occurrence.label), " ", make("code", "security-value", occurrence.canonicalValue ?? ""));
		list.append(item);
	}
	nodes.push(list);
	if (held.status === "pending") nodes.push(make("p", "security-question",
		"승인하면 원본을 전송하고 위의 정확한 값 전체를 이 설치에 기억합니다. 같은 값은 다음 검사부터 허용합니다. 취소는 이번 전송만 중단하고 기존 작업은 멈추지 않습니다. " +
		(held.source === "answer" ? "이번 답은 제출하지 않으며 원래 질문과 답변 작성 내용은 그대로 둡니다."
			: "메시지는 같은 대화의 빈 입력창에만 복구하며 새 초안·첨부·참조는 바꾸지 않습니다.")));
	const labels = { pending: "선택 대기", processing: "처리 중", sent: "전송 확인", cancelled: "이번 전송 취소", failed: "전송 실패", unconfirmed: "전송 결과 미확인 · 자동 재전송하지 않습니다" };
	const remembered = view.remembered === null ? "값 기억 결과 미확인" : view.remembered ? "정확한 값 기억됨" : "값 기억 안 됨";
	const reasons = { allowlist_persist_failed: "허용 값을 저장하지 못했습니다", state_persist_failed: "처리 기록을 확인하지 못했습니다",
		payload_lost: "보류 원문이 없어 보내지 못했습니다", dispatch_failed: "전송을 시작하지 못했습니다",
		dispatch_unknown: "전달 여부를 확인하지 못했습니다", original_decision_conflict: "원래 질문이 변경되어 이번 답을 보내지 않았습니다" };
	const reason = held.errorCode ? reasons[held.errorCode] ?? "상태를 다시 확인하세요" : "";
	const status = make("p", `security-status${view.status === "sent" ? " confirmed" : ""}`, `${labels[view.status]} · ${remembered}${reason ? ` · ${reason}` : ""}`);
	status.setAttribute("role", "status");
	nodes.push(status);
	const actions = make("div", "security-actions inbox-actions");
	const button = (label, cls, enabled, action) => {
		const b = make("button", `text-btn ${cls}`, label);
		b.type = "button"; b.disabled = !enabled; b.onclick = action; actions.append(b);
	};
	if (held.status === "pending" || view.status === "processing") {
		button("원본 전송하고 값 기억", "security-approve", view.approve, () => void securityInbox.decide(id, true));
		button("이번 전송 취소", "security-cancel", view.cancel, () => void securityInbox.decide(id, false));
	}
	if (view.check || (held.status === "pending" && !completeDetail(held))) {
		button("상태 확인", "security-refresh", inbox.online && !entry.busy, () => void securityInbox.detail(id));
	}
	if (held.status === "pending" && !view.approve && !entry.busy && !entry.uncertain) {
		nodes.push(make("p", "inbox-note", "게이트웨이의 기억 지원과 전체 값을 확인해야 승인할 수 있습니다."));
	}
	if (surface === "inbox" && (view.hide || view.cancel)) {
		button("삭제", "inbox-dismiss-open", true, () => {
			if (view.hide) { securityInbox.hide(id); renderInboxList(); return; }
			inbox.dismissing.add(id);
			renderInboxItem(decisionById(inbox.state, id)).querySelector(".inbox-dismiss-keep")?.focus();
		});
		if (inbox.dismissing.has(id)) {
			const box = make("div", "inbox-dismiss mode-cancel");
			box.append(make("p", "inbox-dismiss-text", "이번 전송만 취소합니다. 원래 질문과 답변 작성 내용은 남습니다."));
			const confirm = make("button", "text-btn danger security-dismiss-confirm", "전송 취소하고 삭제");
			confirm.disabled = !view.cancel;
			confirm.onclick = async () => {
				await securityInbox.decide(id, false);
				if (securityInbox.view(id).status === "cancelled") securityInbox.hide(id);
				inbox.dismissing.delete(id);
				renderInboxList();
			};
			const keep = make("button", "text-btn inbox-dismiss-keep", "그대로 두기");
			keep.onclick = () => { inbox.dismissing.delete(id); renderInboxItem(decisionById(inbox.state, id)); };
			box.append(confirm, keep); nodes.push(box);
		}
	}
	nodes.push(actions);
	return nodes;
}

function renderSecuritySurfaces() {
	for (const [id, entry] of securityInbox.entries) {
		const held = entry.held;
		if (held.source === "answer" && held.originalDecisionId) inbox.heldAnswers?.add(held.originalDecisionId);
		let card = heldCards.get(id);
		if (securityInbox.hidden.has(id)) {
			card?.remove();
			const row = inbox.nodes.get(id);
			if (row) row.hidden = true;
			continue;
		}
		if (held.conv === state.current || held.source === "answer") {
			if (!card) {
				card = make("div", "msg system security-card");
				card.dataset.heldId = id;
				card.setAttribute("role", "group");
				card.setAttribute("aria-label", "보안 확인");
				heldCards.set(id, card);
			}
			card.setAttribute("aria-busy", String(entry.busy));
			card.replaceChildren(...securityContents(id, "chat"));
			if (!card.isConnected) els.messages.append(card);
		} else card?.remove();
		const decision = decisionById(inbox.state, id);
		if (decision && inbox.state.items.has(id)) renderInboxItem(decision);
		if (!entry.restored && (held.status === "cancelled" || held.status === "failed")) {
			if (canRestoreHeld(held, {
				conv: state.current, text: els.input.value, images: attach.items.length, references: refs.state.items.length,
			})) restoreDraft(held.conv, entry.draft);
			entry.restored = true;
		}
	}
}

function renderSecurityInboxItem(decision) {
	const id = decision.id;
	let entry = securityInbox.entries.get(id);
	if (!entry) {
		// The generic row carries state only; complete canonical values come from the dedicated endpoint.
		entry = { held: decision.security, busy: false, uncertain: false, restored: false };
		securityInbox.entries.set(id, entry);
	} else if (decision.security.revision > entry.held.revision) {
		entry.held = { ...entry.held, ...decision.security };
	}
	const li = make("li", "inbox-item security-inbox-item");
	li.dataset.id = id; li.dataset.heldId = id; li.dataset.revision = String(entry.held.revision);
	li.hidden = securityInbox.hidden.has(id);
	li.setAttribute("aria-busy", String(entry.busy));
	li.append(...securityContents(id, "inbox"));
	const previous = inbox.nodes.get(id);
	if (previous?.isConnected) previous.replaceWith(li);
	inbox.nodes.set(id, li);
	if (entry.held.status === "pending" && !completeDetail(entry.held) && !securityDetailsRequested.has(id)) {
		securityDetailsRequested.add(id);
		void securityInbox.detail(id);
	}
	return li;
}

function renderAllowedValues() {
	const model = allowedValues.state;
	const list = $("security-allowed-list");
	list.replaceChildren();
	$("security-allowed-status").textContent = !model.online ? "연결이 끊겼습니다." : model.busy ? "처리 중…" : model.loading ? "불러오는 중…"
		: model.error || model.notice || (model.ready && model.values.length === 0 ? "기억한 값이 없습니다." : "");
	const locked = !model.online || model.loading || model.busy || !model.ready || Boolean(model.error);
	$("security-allowed-refresh").disabled = !model.online || model.loading || model.busy;
	$("security-allowed-clear").disabled = locked || model.values.length === 0;
	// Improvement 232 (todo 21): each value's repository toggle judges against the baseline block's automatic items.
	const auto = securityBaseline.state.auto;
	for (const value of model.values) {
		const row = make("li", "security-allowed-item");
		row.dataset.allowedId = value.id;
		const client = value.approvedBy.client === "android" ? "Android 앱" : "웹";
		row.append(make("code", "security-value", value.value), make("div", "inbox-note", `${value.label} · ${dateTimeLabel(value.approvedAt)} · ${client}`));
		const repo = repoAllowed(value);
		const blocked = repoScopeBlock(value.value, auto);
		if (blocked) row.append(make("div", "inbox-note", blocked));
		const scope = make("button", "text-btn security-scope", repo ? "저장소 검사에도 허용 켜짐" : "저장소 검사에도 허용 꺼짐");
		scope.setAttribute("aria-pressed", String(repo));
		scope.classList.toggle("on", repo);
		scope.disabled = locked || blocked !== "";
		scope.onclick = async () => { allowedRemoval = undefined; await allowedValues.setScope(value.id, !repo); renderAllowedValues(); };
		const remove = make("button", "text-btn", "제거");
		remove.disabled = locked;
		remove.onclick = () => { allowedRemoval = value.id; renderAllowedValues(); $("security-allowed-keep").focus(); };
		const actions = make("div", "update-buttons");
		actions.append(scope, remove);
		row.append(actions); list.append(row);
	}
	const confirm = $("security-allowed-confirm");
	confirm.hidden = allowedRemoval === undefined;
	$("security-allowed-remove").disabled = locked;
}

$("security-allowed-refresh").onclick = () => { allowedRemoval = undefined; void allowedValues.refresh(); };
$("security-allowed-clear").onclick = () => { allowedRemoval = null; renderAllowedValues(); $("security-allowed-keep").focus(); };
$("security-allowed-keep").onclick = () => { allowedRemoval = undefined; renderAllowedValues(); };
$("security-allowed-remove").onclick = async () => {
	if (allowedRemoval === undefined) return;
	const id = allowedRemoval;
	allowedRemoval = undefined;
	await allowedValues.remove(id);
	renderAllowedValues();
};

// ---- Improvement 232 (todo 20): the repository baseline terms, read-only automatic items and the exported file's state ----
const securityBaseline = createSecurityBaseline(fetch, onSecurityBaselineChanged);
let baselineRemoval = undefined;

function onSecurityBaselineChanged() {
	renderSecurityBaseline();
	// The remembered values' repository toggles judge against this block's automatic items (todo 21).
	renderAllowedValues();
}

function renderSecurityBaseline() {
	const model = securityBaseline.state;
	const list = $("security-baseline-list");
	list.replaceChildren();
	$("security-baseline-status").textContent = !model.online ? "연결이 끊겼습니다." : model.busy ? "처리 중…" : model.loading ? "불러오는 중…"
		: model.error || model.notice || (model.ready && model.terms.length === 0 ? "추가한 용어가 없습니다." : "");
	const locked = !model.online || model.loading || model.busy || !model.ready || Boolean(model.error);
	$("security-baseline-refresh").disabled = !model.online || model.loading || model.busy;
	$("security-baseline-add").disabled = locked;
	const exported = $("security-baseline-export");
	exported.textContent = !model.ready ? "" : `기준 파일: 개정 ${model.revision} · ${model.exportError ? `기록 실패 (${model.exportError})`
		: model.exportedAt ? `마지막 기록 ${dateTimeLabel(model.exportedAt)}` : "아직 기록하지 않았습니다"}`;
	exported.classList.toggle("error", model.ready && model.exportError !== null);
	for (const [label, value] of model.ready && model.auto ? [["홈 폴더 경로", model.auto.home], ["계정 이름", model.auto.user]] : []) {
		const row = make("li", "security-allowed-item security-baseline-auto");
		row.append(make("code", "security-value", value), make("div", "inbox-note", `자동 항목 · ${label} · 읽기 전용`));
		list.append(row);
	}
	for (const term of model.terms) {
		const row = make("li", "security-allowed-item");
		row.dataset.termId = term.id;
		row.append(make("code", "security-value", term.value), make("div", "inbox-note", `추가 ${dateTimeLabel(term.addedAt)}`));
		const remove = make("button", "text-btn", "삭제");
		remove.disabled = locked;
		remove.onclick = () => { baselineRemoval = term.id; renderSecurityBaseline(); $("security-baseline-keep").focus(); };
		row.append(remove); list.append(row);
	}
	$("security-baseline-confirm").hidden = baselineRemoval === undefined;
	$("security-baseline-remove").disabled = locked;
}

/** The typed value leaves the input only when the server applied it; a rejection keeps it there for correction. */
async function submitSecurityBaseline(event) {
	event.preventDefault();
	const input = $("security-baseline-input");
	if (await securityBaseline.add(input.value)) input.value = "";
}

async function removeSecurityBaselineTerm() {
	if (baselineRemoval === undefined) return;
	const id = baselineRemoval;
	baselineRemoval = undefined;
	await securityBaseline.remove(id);
	renderSecurityBaseline();
}

$("security-baseline-form").onsubmit = submitSecurityBaseline;
$("security-baseline-refresh").onclick = () => { baselineRemoval = undefined; void securityBaseline.refresh(); };
$("security-baseline-keep").onclick = () => { baselineRemoval = undefined; renderSecurityBaseline(); };
$("security-baseline-remove").onclick = removeSecurityBaselineTerm;

securityButton.onclick = () => setSecurityEnabled(!security.enabled);
renderSecurityToggle();

// ---- Todo 26: an npm install installs the voice servers on demand; the button is hidden everywhere else ----
const voiceInstallButton = $("voice-install");

function renderVoiceInstall() {
	const view = voiceInstallView(voice.install);
	voiceInstallButton.hidden = view.hidden;
	voiceInstallButton.textContent = view.text;
	voiceInstallButton.disabled = view.disabled;
}

async function readVoiceInstall() {
	try {
		const res = await fetch(VOICE_INSTALL_PATH, { cache: "no-store" });
		voice.install = res.ok ? await res.json() : null;
	} catch {
		voice.install = null;
	}
	renderVoiceInstall();
}

async function startVoiceInstall() {
	voiceInstallButton.disabled = true;
	try {
		const res = await fetch(VOICE_INSTALL_PATH, { method: "POST" });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(body.error ?? String(res.status));
		voice.install = body;
	} catch (err) {
		systemLine(`음성 설치를 시작하지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
	}
	renderVoiceInstall();
}

voiceInstallButton.onclick = () => void startVoiceInstall();

const memoController = setupMemo({ uploadImage, reportError: (message) => systemLine(message, true) });

// ---- 확인함: the server's durable decisions (GET /api/decisions), independent of the loaded chat page ----
const inbox = {
	state: createInbox(),
	heldAnswers: new Set(),
	open: false,
	loading: false,
	resync: false,
	error: null,
	online: false,
	returnFocus: null,
	locate: null,
	forms: new Map(),
	notes: new Map(),
	nodes: new Map(),
	/** Items whose delete confirmation is open, and those whose delete request is in flight. */
	dismissing: new Set(),
	dismissBusy: new Set(),
	el: $("inbox"),
	list: $("inbox-list"),
	toggle: $("toggle-inbox"),
	badge: $("inbox-badge"),
	status: $("inbox-status"),
	summary: $("inbox-summary"),
	more: $("inbox-more"),
	foot: document.querySelector(".inbox-foot"),
	close: $("inbox-close"),
	title: $("inbox-title"),
};
let decisionGeneration = 0;
const PRIMARY_LABELS = { live: "답변 보내기", resume: "답변하고 이어가기", permission: "새 승인 요청", recheck: "현재 상황 확인" };

function make(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function dateTimeLabel(value) {
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return "";
	if (d.toDateString() === new Date().toDateString()) return timeLabel(d.toISOString());
	return d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

function describeAnswer(a) {
	if (!a || typeof a !== "object") return "";
	if (a.cancelled === true) return "나중에";
	if (typeof a.value === "string") return OPTION_LABELS[a.value] ?? a.value;
	if (typeof a.confirmed === "boolean") return a.confirmed ? "예" : "아니오";
	if (a.answers && typeof a.answers === "object") {
		const parts = Object.values(a.answers).map((x) => [...(x.selected ?? []), x.text].filter(Boolean).join(", "));
		if (a.comment) parts.push(a.comment);
		return parts.join(" / ");
	}
	return "";
}

async function fetchDecisions(cursor) {
	const query = `limit=${INBOX_PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
	const res = await fetch(`/api/decisions?${query}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
	const body = await res.json().catch(() => null);
	if (!res.ok) throw new Error(body?.error ?? String(res.status));
	return body;
}

/** `refresh`: load the current copy even though one is cached (a mounted card the reset page no longer lists). */
/** The mounted cards a detail load reports to: every card of the decision id, so a second card never waits on the first. */
function detailCards(id, card) {
	const cards = [...els.messages.querySelectorAll(`.approval[data-decision-id="${CSS.escape(id)}"]`)];
	return card?.isConnected && !cards.includes(card) ? [...cards, card] : cards;
}

async function loadDecisionDetail(id, card, { refresh = false } = {}) {
	const generation = decisionGeneration;
	if ((!refresh && decisionById(inbox.state, id)) || !inbox.online || !beginDetailLoad(inbox.state, id, generation)) return;
	const retry = () => void loadDecisionDetail(id, card, { refresh });
	try {
		const res = await fetch(`/api/decisions/${encodeURIComponent(id)}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
		const body = await res.json().catch(() => null);
		if (!res.ok) {
			if (!failDetailLoad(inbox.state, id, generation)) return;
			for (const shown of detailCards(id, card)) setCardState(shown, { disabled: true, note: `결정 상태를 불러오지 못했습니다 (${res.status}).`, retry });
			return;
		}
		const result = finishDetailLoad(inbox.state, id, generation, body);
		if (!result.accepted) {
			if (result.reason === "mismatch") for (const shown of detailCards(id, card)) setCardState(shown, { disabled: true, note: "결정 식별자가 일치하지 않습니다.", retry });
			return;
		}
		const decision = decisionById(inbox.state, id);
		if (decision) syncCard(decision);
	} catch (err) {
		if (!failDetailLoad(inbox.state, id, generation)) return;
		for (const shown of detailCards(id, card)) setCardState(shown, {
			disabled: true,
			note: `결정 상태를 불러오지 못했습니다: ${err instanceof Error ? err.message : String(err)}`,
			retry,
		});
	}
}

/** `reset` after (re)connect replaces the loaded set with the server's first page; a cursor appends the next page. */
async function syncInbox({ reset = false, cursor = null } = {}) {
	if (inbox.loading) {
		if (reset) inbox.resync = true;
		return;
	}
	const counterEpoch = reset ? beginPageReset(inbox.state) : inbox.state.counterEpoch;
	const generation = decisionGeneration;
	inbox.loading = true;
	inbox.error = null;
	renderInboxStatus();
	try {
		const page = await fetchDecisions(cursor);
		if (generation !== decisionGeneration) return;
		if (reset) {
			dropSocketSubmissions(inbox.state);
		}
		applyPage(inbox.state, page, { reset, counterEpoch });
		for (const decision of page.decisions) if (decision.security) {
			securityInbox.merge(decision.security);
			if (decision.security.status === "pending") void securityInbox.detail(decision.id);
		}
		renderInboxList();
		for (const decision of inbox.state.items.values()) syncCard(decision);
		if (reset) {
			for (const card of els.messages.querySelectorAll(".approval")) {
				const request = cardRequests.get(card);
				if (!request) continue;
				const explicitId = typeof request.decisionId === "string" ? request.decisionId : null;
				if (explicitId) {
					const decision = decisionById(inbox.state, explicitId);
					if (decision) {
						syncCard(decision);
						// Unresolved in the cache but not on the fresh page: it may have been answered or expired while no event
						// could arrive (for example during a disconnect), so the card asks for the current copy.
						if (isUnresolved(decision) && !inbox.state.items.has(explicitId)) void loadDecisionDetail(explicitId, card, { refresh: true });
					} else {
						if (!card.classList.contains("resolved")) setCardState(card, { disabled: true, note: "확인 중…" });
						void loadDecisionDetail(explicitId, card);
					}
					continue;
				}
				const bound = decisionForAction(inbox.state, request.actionId);
				if (bound) {
					syncCard(bound);
					continue;
				}
				if (card.classList.contains("resolved") || card.dataset.decisionRevision !== undefined) continue;
				const busy = inbox.state.inflight.has(submitKey(null, request.actionId, inbox.state));
				setCardState(card, { disabled: busy, note: busy ? "보내는 중…" : null });
			}
		}
	} catch (err) {
		inbox.error = err instanceof Error ? err.message : String(err);
	} finally {
		inbox.loading = false;
		renderInboxStatus();
		renderInboxBadge();
		if (inbox.resync) {
			inbox.resync = false;
			void syncInbox({ reset: true });
		}
	}
}

function renderInboxBadge() {
	const c = inbox.state.counters;
	const n = badgeCount(c);
	inbox.badge.hidden = n === 0;
	inbox.badge.textContent = String(n);
	inbox.toggle.setAttribute("aria-label", n ? `확인함, 확인 필요 ${n}건` : "확인함");
	inbox.summary.textContent = c ? `확인 필요 ${c.pending + c.needsReview} · 전달 중 ${c.submitted}` : "";
	renderUpdateGate();
}

function renderInboxStatus() {
	const s = inbox.status;
	s.classList.toggle("error", Boolean(inbox.error) && inbox.online);
	s.replaceChildren();
	if (!inbox.online) s.append("연결이 끊겼습니다. 답변을 보내려면 연결이 필요합니다.");
	else if (inbox.loading) s.append("불러오는 중…");
	else if (inbox.error) {
		s.append(`목록을 불러오지 못했습니다: ${inbox.error} `);
		const retry = make("button", "text-btn", "다시 시도");
		retry.type = "button";
		retry.onclick = () => void syncInbox({ reset: !inbox.state.loaded });
		s.append(retry);
	}
}

function renderInboxOnline() {
	renderInboxStatus();
	for (const decision of inbox.state.items.values()) renderInboxItem(decision);
	for (const card of els.messages.querySelectorAll(".approval[data-decision-revision]")) {
		const decision = decisionById(inbox.state, card.dataset.decisionId);
		if (decision) renderCardBody(card, decision);
	}
}

/** Keyed nodes: only the changed item is rebuilt, so typing in another item survives updates. */
function renderInboxList() {
	const ordered = sortedDecisions(inbox.state);
	const keep = new Set(ordered.map((d) => d.id));
	for (const [id, node] of inbox.nodes) {
		if (keep.has(id)) continue;
		node.remove();
		inbox.nodes.delete(id);
		inbox.dismissing.delete(id);
		// The draft and note are shared with the chat card; a mounted card still answering the decision keeps them.
		const shown = decisionById(inbox.state, id);
		if (shown && isUnresolved(shown) && cardForDecision(id)) continue;
		if (inbox.heldAnswers?.has(id)) continue;
		inbox.forms.delete(id);
		inbox.notes.delete(id);
	}
	let empty = inbox.list.querySelector(".inbox-empty");
	if (ordered.length === 0) {
		if (!empty) {
			empty = make("li", "inbox-empty");
			inbox.list.append(empty);
		}
		empty.textContent = inbox.state.loaded ? "답을 기다리는 항목이 없습니다." : "";
	} else empty?.remove();
	ordered.forEach((decision, index) => {
		let node = inbox.nodes.get(decision.id);
		if (!node || node.dataset.revision !== String(decision.revision)) node = renderInboxItem(decision);
		if (inbox.list.children[index] !== node) inbox.list.insertBefore(node, inbox.list.children[index] ?? null);
	});
	inbox.foot.hidden = inbox.state.nextCursor === null;
}

function formFor(decision) {
	const key = JSON.stringify(decision.payload ?? null);
	let form = inbox.forms.get(decision.id);
	if (!form || form.key !== key) {
		form = { key, value: undefined, confirmed: undefined, answers: {}, comment: "" };
		inbox.forms.set(decision.id, form);
	}
	return form;
}

function noteFor(id, text, error = false) {
	if (text) inbox.notes.set(id, { text, error });
	else inbox.notes.delete(id);
}

/** The method-specific answer fields over one shared draft; `onEdit` lets the other surface follow the same draft. */
function renderAnswerFields(decision, form, locked, onEdit) {
	const payload = decision.payload && typeof decision.payload === "object" ? decision.payload : {};
	const nodes = [];
	const button = (label, cls, onClick) => {
		const b = make("button", `btn ${cls}`, label);
		b.type = "button";
		b.disabled = locked;
		b.onclick = onClick;
		return b;
	};
	const pickOptions = (opts, chosen) => {
		for (const node of opts.children) {
			node.classList.toggle("picked", chosen.has(node.dataset.label));
			node.setAttribute("aria-pressed", String(chosen.has(node.dataset.label)));
		}
	};
	if (decision.method === "select") {
		const opts = make("div", "approval-options");
		for (const opt of Array.isArray(payload.options) ? payload.options : []) {
			const b = button(OPTION_LABELS[opt] ?? opt, decision.permission ? (OPTION_STYLE[opt] ?? "neutral") : "neutral", () => {
				form.value = form.value === opt ? undefined : opt;
				pickOptions(opts, new Set(form.value === undefined ? [] : [form.value]));
				onEdit();
			});
			b.dataset.label = opt;
			b.setAttribute("aria-pressed", String(form.value === opt));
			b.classList.toggle("picked", form.value === opt);
			opts.append(b);
		}
		nodes.push(opts);
	} else if (decision.method === "confirm") {
		const opts = make("div", "approval-options");
		for (const [label, value, cls] of [["예", true, "ok"], ["아니오", false, "danger"]]) {
			const b = button(label, cls, () => {
				form.confirmed = form.confirmed === value ? undefined : value;
				pickOptions(opts, new Set(form.confirmed === undefined ? [] : [String(form.confirmed)]));
				onEdit();
			});
			b.dataset.label = String(value);
			b.setAttribute("aria-pressed", String(form.confirmed === value));
			b.classList.toggle("picked", form.confirmed === value);
			opts.append(b);
		}
		nodes.push(opts);
	} else if (decision.method === "input" || decision.method === "editor") {
		const box = make("textarea", "approval-input");
		box.rows = decision.method === "editor" ? 6 : 2;
		box.value = form.value ?? "";
		box.disabled = locked;
		box.setAttribute("aria-label", "답변 입력");
		box.oninput = () => {
			form.value = box.value;
			onEdit();
		};
		nodes.push(box);
	} else if (decision.method === "question") {
		for (const q of Array.isArray(payload.questions) ? payload.questions : []) {
			const block = make("div", "approval-question");
			const given = (form.answers[q.id] ??= { selected: [], text: "" });
			block.append(make("div", "approval-qtitle", questionTitle(q)));
			const opts = make("div", "approval-options");
			const chosen = new Set(given.selected);
			for (const o of Array.isArray(q.options) ? q.options : []) {
				const b = button(o.label, "neutral", () => {
					if (chosen.has(o.label)) chosen.delete(o.label);
					else {
						if (!q.multiSelect) chosen.clear();
						chosen.add(o.label);
					}
					given.selected = [...chosen];
					pickOptions(opts, chosen);
					onEdit();
				});
				b.dataset.label = o.label;
				b.classList.toggle("picked", chosen.has(o.label));
				b.setAttribute("aria-pressed", String(chosen.has(o.label)));
				if (o.description) b.append(make("small", null, o.description));
				opts.append(b);
			}
			const other = make("input", "approval-input");
			other.placeholder = "직접 입력 (선택)";
			other.value = given.text;
			other.disabled = locked;
			other.setAttribute("aria-label", `${q.question} 직접 입력`);
			other.oninput = () => {
				given.text = other.value;
				onEdit();
			};
			block.append(opts, other);
			nodes.push(block);
		}
		const comment = make("textarea", "approval-input");
		comment.rows = 2;
		comment.placeholder = "덧붙일 말 (선택)";
		comment.value = form.comment;
		comment.disabled = locked;
		comment.setAttribute("aria-label", "덧붙일 말");
		comment.oninput = () => {
			form.comment = comment.value;
			onEdit();
		};
		nodes.push(comment);
	}
	return nodes;
}

/** The saved question and choices of an item that takes no answer now: outlined tags, never buttons. */
function renderSavedChoices(decision) {
	const saved = originalChoices(decision);
	if (!saved.length) return null;
	const box = make("div", "inbox-choices");
	box.append(make("div", "inbox-choices-label", "원래 선택지"));
	for (const group of saved) {
		const block = make("div", "approval-question");
		if (group.title) block.append(make("div", "approval-qtitle", group.title));
		const list = make("ul", "inbox-choice-list");
		for (const o of group.options) {
			const item = make("li", null, decision.method === "select" ? (OPTION_LABELS[o.label] ?? o.label) : o.label);
			if (o.description) item.append(make("small", null, o.description));
			list.append(item);
		}
		block.append(list);
		box.append(block);
	}
	return box;
}

/** The answer that lost a conflict, or the unconfirmed one under review: read-only, never resent as it was. */
function renderReference(decision) {
	const lost = reference(inbox.state, decision);
	if (lost) {
		return make("div", "inbox-reference", `이전에 고른 답 (참고용, 최신 내용을 확인한 뒤 다시 골라야 보낼 수 있습니다): ${describeAnswer(lost.response) || "(없음)"}`);
	}
	if (!isReviewRequired(inbox.state, decision.id)) return null;
	const draft = inbox.state.drafts.get(decision.id);
	return draft ? make("div", "inbox-reference", `보낸 답 (전달 확인 안 됨, 참고용): ${describeAnswer(draft.response) || "(없음)"}`) : null;
}

/**
 * The controls both surfaces share: the server-allowed mode, a recheck, the explicit latest review that unlocks a
 * locked decision, and the identical resend of an unconfirmed request. Only the inbox links to the original card.
 */
function renderDecisionActions(decision, p, { locked, busy, review, surface }) {
	const actions = make("div", surface === "card" ? "approval-actions" : "inbox-actions");
	const button = (label, cls, onClick, enabled = !locked) => {
		const b = make("button", `btn ${cls}`, label);
		b.type = "button";
		b.disabled = !enabled;
		b.onclick = onClick;
		return b;
	};
	if (review) actions.append(button("최신 내용 확인", "ok", () => reviewLatest(decision), !busy));
	else {
		if (p.mode) {
			// The retry label appears once an earlier attempt is uncertain, never while that attempt is still in flight.
			const label = !busy && inbox.state.drafts.has(decision.id) ? "다시 보내기" : PRIMARY_LABELS[p.kind];
			actions.append(button(label, "ok", () => void submitDecisionForm(decision, p.mode)));
		}
		if (p.kind === "live" && surface === "card") actions.append(button("취소", "neutral", () => void submitDecision(decision.id, "answer", { cancelled: true })));
		if (p.recheck) actions.append(button(PRIMARY_LABELS.recheck, "neutral", () => void submitDecisionForm(decision, "recheck")));
	}
	if (busy && surface === "inbox") actions.append(make("span", "inbox-note", "보내는 중…"));
	if (surface === "inbox" && canDismiss(decision) && !inbox.dismissing.has(decision.id)) {
		const remove = button("삭제", "neutral inbox-dismiss-open", () => openDismiss(decision.id), !busy && inbox.online && !inbox.dismissBusy.has(decision.id));
		remove.setAttribute("aria-label", "확인함에서 삭제");
		actions.append(remove);
	}
	if (surface === "inbox") {
		const original = make("button", "link-btn", "원문 보기");
		original.type = "button";
		original.onclick = () => showOriginal(decision);
		actions.append(original);
	}
	return actions;
}

/** The explicit review of the latest payload: both surfaces unlock for a fresh answer; the lost draft is never replayed. */
function reviewLatest(decision) {
	if (!confirmLatest(inbox.state, decision.id)) return;
	inbox.forms.delete(decision.id);
	noteFor(decision.id, null);
	syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision);
}

/** Both surfaces render the same canonical decision; the surface being edited keeps its focus. */
function syncDecisionSurfaces(decision, except = null) {
	syncCard(decision, except);
	if (inbox.state.items.has(decision.id) && inbox.nodes.get(decision.id) !== except) renderInboxItem(decision);
}

/** The chat messages a question is about, quoted read-only so the inbox needs no jump to the chat. */
function renderSourceContext(payload) {
	const refs = sourceContext(payload);
	if (!refs.length) return null;
	const box = make("details", "inbox-context");
	box.append(make("summary", null, `대화 맥락 (${refs.length})`));
	for (const ref of refs) {
		const quote = make("blockquote", `inbox-context-${ref.role}`);
		quote.append(make("div", "inbox-context-role", ref.role === "user" ? "나" : "main"), make("div", "inbox-context-text", ref.text));
		box.append(quote);
	}
	return box;
}

function renderInboxItem(decision) {
	if (decision.security) return renderSecurityInboxItem(decision);
	const p = presentation(decision);
	const payload = decision.payload && typeof decision.payload === "object" ? decision.payload : {};
	const form = formFor(decision);
	const busy = isSubmitting(inbox.state, decision);
	const review = isReviewRequired(inbox.state, decision.id);
	const locked = busy || !inbox.online || review;
	const li = make("li", `inbox-item kind-${p.kind}`);
	li.dataset.id = decision.id;
	li.dataset.revision = String(decision.revision);
	li.setAttribute("aria-busy", String(busy));
	const head = make("div", "inbox-item-head");
	head.append(
		make("span", "inbox-work", decision.work ? decision.work.title : decision.ownerConv === "main" ? "메인 대화" : decision.ownerConv),
		make("span", `inbox-chip chip-${decision.status}`, STATUS_LABELS[decision.status] ?? decision.status),
	);
	const question = make("div", "inbox-question", payload.title || (decision.permission ? "권한 요청" : "질문"));
	question.id = `inbox-q-${decision.id}`;
	li.setAttribute("aria-labelledby", question.id);
	li.append(head, question);
	if (payload.detail) li.append(make("div", "approval-detail", payload.detail));
	const context = renderSourceContext(payload);
	if (context) li.append(context);
	if (decision.answer) li.append(make("div", "inbox-note", `내 답변: ${describeAnswer(decision.answer)}`));
	if (p.form) li.append(...renderAnswerFields(decision, form, locked, () => syncDecisionSurfaces(decisionById(inbox.state, decision.id) ?? decision, li)));
	else {
		// No answer is taken now, but the question and its choices still read here, not only on the original card.
		const saved = renderSavedChoices(decision);
		if (saved) li.append(saved);
	}
	const lost = renderReference(decision);
	if (lost) li.append(lost);
	const meta = make("dl", "inbox-meta");
	const row = (label, value) => {
		if (!value) return;
		meta.append(make("dt", null, label), make("dd", null, value));
	};
	row("생성", dateTimeLabel(decision.createdAt));
	row("기한", decision.deadlineAt === null ? (decision.bindingState === "live" ? "없음" : "") : `${dateTimeLabel(decision.deadlineAt)}${decision.bindingState === "expired" ? " (지남)" : ""}`);
	row("상태", `${bindingLabel(decision)}${decision.required ? " · 필수" : ""}`);
	row("대기 이유", waitReason(decision));
	li.append(meta);
	const note = inbox.notes.get(decision.id);
	const noteEl = make("div", `inbox-note${note?.error ? " error" : ""}`, note?.text ?? "");
	noteEl.setAttribute("role", "status");
	li.append(noteEl);
	li.append(renderDecisionActions(decision, p, { locked, busy, review, surface: "inbox" }));
	if (inbox.dismissing.has(decision.id) && canDismiss(decision)) li.append(renderDismissConfirm(decision));
	const previous = inbox.nodes.get(decision.id);
	if (previous?.isConnected) previous.replaceWith(li);
	inbox.nodes.set(decision.id, li);
	return li;
}

/**
 * Deleting asks once, inline: an answered or ended item only leaves the inbox; a question still waiting is cancelled to
 * its asker, and the confirmation says so before anything is sent.
 */
function openDismiss(id) {
	const decision = decisionById(inbox.state, id);
	if (!decision) return;
	inbox.dismissing.add(id);
	renderInboxItem(decision).querySelector(".inbox-dismiss-keep")?.focus();
}

function closeDismiss(id) {
	inbox.dismissing.delete(id);
	const decision = decisionById(inbox.state, id);
	if (decision) renderInboxItem(decision).querySelector(".inbox-dismiss-open")?.focus();
}

function renderDismissConfirm(decision) {
	const mode = dismissMode(decision);
	const text = DISMISS_TEXT[mode];
	const busy = inbox.dismissBusy.has(decision.id);
	const box = make("div", `inbox-dismiss mode-${mode}`);
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", "삭제 확인");
	box.append(make("p", "inbox-dismiss-text", text.prompt));
	const row = make("div", "inbox-actions");
	const confirm = make("button", "btn danger inbox-dismiss-confirm", busy ? "지우는 중…" : text.confirm);
	confirm.type = "button";
	confirm.disabled = busy || !inbox.online;
	confirm.onclick = () => void dismissDecision(decision.id);
	const keep = make("button", "btn neutral inbox-dismiss-keep", "그대로 두기");
	keep.type = "button";
	keep.disabled = busy;
	keep.onclick = () => closeDismiss(decision.id);
	row.append(confirm, keep);
	box.append(row);
	return box;
}

/** Deletes against the revision on screen; the closed decision leaves the list here and, by its update, everywhere. */
async function dismissDecision(id) {
	const decision = decisionById(inbox.state, id);
	if (!decision || !inbox.online || inbox.dismissBusy.has(id)) return;
	inbox.dismissBusy.add(id);
	noteFor(id, null);
	renderInboxItem(decision);
	let result;
	try {
		const res = await fetch(`/api/decisions/${encodeURIComponent(id)}/dismiss`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: decision.revision }),
			signal: AbortSignal.timeout(30_000),
		});
		result = interpretAnswerResponse(res.status, await res.json().catch(() => null));
	} catch (err) {
		result = { kind: "offline", error: err instanceof Error ? err.message : String(err) };
	}
	inbox.dismissBusy.delete(id);
	inbox.dismissing.delete(id);
	devLog("in", { type: "decision.dismiss", data: { id, revision: decision.revision, result: result.kind, error: result.error ?? null } });
	switch (result.kind) {
		case "accepted":
			applyDecision(inbox.state, result.decision);
			break;
		case "conflict":
			if (result.decision) applyDecision(inbox.state, result.decision);
			noteFor(id, "다른 곳에서 먼저 처리됐거나 상태가 바뀌어 지우지 못했습니다. 최신 내용을 확인한 뒤 다시 지워 주세요.", true);
			break;
		case "gone":
			forgetDecision(inbox.state, id);
			break;
		case "unavailable":
		case "rejected":
			noteFor(id, `서버가 삭제를 받지 않았습니다 (${result.status ?? 400}${result.error ? ` ${result.error}` : ""}).`, true);
			break;
		default:
			noteFor(id, "서버에 연결할 수 없어 지우지 못했습니다. 연결된 뒤 다시 지워 주세요.", true);
	}
	const current = decisionById(inbox.state, id);
	if (current) {
		if (isUnresolved(current)) renderInboxItem(current);
		syncCard(current);
	}
	renderInboxList();
	renderInboxBadge();
}

/** The shared submit of either surface: the typed response comes from the one draft, the mode from the server. */
async function submitDecisionForm(decision, mode) {
	const id = decision.id;
	if (!inbox.online) {
		noteFor(id, "연결이 끊겨 보낼 수 없습니다. 연결된 뒤 다시 시도하세요.", true);
		syncDecisionSurfaces(decision);
		return;
	}
	let response;
	if (mode === "answer" || mode === "resume") {
		const composed = composeResponse(decision, formFor(decision));
		if (!composed.ok) {
			noteFor(id, composed.reason === "incomplete" ? "필수 항목을 모두 고르거나 적어야 보낼 수 있습니다." : "이 질문 형식은 웹에서 답할 수 없습니다. 현재 상황 확인을 이용하세요.", true);
			syncDecisionSurfaces(decision);
			return;
		}
		response = composed.response;
	}
	await submitDecision(id, mode, response);
}

async function submitDecision(id, mode, response) {
	const decision = decisionById(inbox.state, id);
	if (!decision) return;
	if (!inbox.online) {
		noteFor(id, "연결이 끊겨 보낼 수 없습니다. 연결된 뒤 다시 시도하세요.", true);
		syncDecisionSurfaces(decision);
		return;
	}
	const body = buildRequest(inbox.state, decision, mode, response);
	if (!body) {
		noteFor(id, "최신 질문 내용을 확인한 뒤 다시 답해 주세요.", true);
		syncDecisionSurfaces(decision);
		return;
	}
	if (!beginSubmit(inbox.state, id, "http")) return;
	noteFor(id, null);
	syncDecisionSurfaces(decision);
	let result;
	try {
		const res = await fetch(`/api/decisions/${encodeURIComponent(id)}/answer`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(30_000),
		});
		result = interpretAnswerResponse(res.status, await res.json().catch(() => null));
	} catch (err) {
		result = { kind: "offline", error: err instanceof Error ? err.message : String(err) };
	}
	endSubmit(inbox.state, id);
	devLog("in", { type: "decision.answer", data: { id, mode: body.mode, submissionId: body.submissionId, result: result.kind, error: result.error ?? null } });
	settleSubmit(decision, result);
}

function settleSubmit(decision, result) {
	const id = decision.id;
	switch (result.kind) {
		case "accepted":
			inbox.forms.delete(id);
			inbox.state.drafts.delete(id);
			inbox.state.reviewRequired.delete(id);
			applyDecision(inbox.state, result.decision);
			break;
		case "conflict":
			inbox.forms.delete(id);
			noteConflict(inbox.state, decision, result.decision);
			noteFor(id, "다른 곳에서 먼저 처리됐거나 질문이 바뀌었습니다. 최신 내용을 확인하고 다시 골라 주세요.", true);
			break;
		case "blocked":
			// Improvement 165: the answer is held; the card decides. The typed answer stays in the form for a fix.
			inbox.state.drafts.delete(id);
			noteFor(id, `${result.message} 채팅의 보안검사 결과 카드에서 보내기 또는 보내지 않기를 고르세요.`, true);
			if (result.held) showHeldCard(result.held);
			break;
		case "rejected":
			inbox.state.drafts.delete(id);
			if (result.decision) applyDecision(inbox.state, result.decision);
			noteFor(id, `서버가 답변을 받지 않았습니다 (${result.error ?? "invalid"}).`, true);
			break;
		case "gone": {
			forgetDecision(inbox.state, id);
			for (const card of els.messages.querySelectorAll(`.approval[data-decision-id="${CSS.escape(id)}"]`)) {
				card.removeAttribute("aria-busy");
				setCardState(card, { disabled: true, note: "서버에 더 이상 없는 요청입니다." });
			}
			break;
		}
		case "unavailable":
			noteFor(id, `서버 오류 (${result.status}${result.error ? ` ${result.error}` : ""}). 작성 내용은 남아 있으니 잠시 후 다시 보내 주세요.`, true);
			break;
		default:
			noteFor(id, "서버에 연결할 수 없습니다. 작성 내용은 남아 있으니 연결된 뒤 다시 보내 주세요.", true);
	}
	const current = decisionById(inbox.state, id);
	if (current) syncDecisionSurfaces(current);
	renderInboxList();
	renderInboxBadge();
}

function onDecisionUpdated(data) {
	const decision = data.decision;
	if (!decision) return;
	const result = applyUpdate(inbox.state, data);
	if (decision.security) {
		securityInbox.merge(decision.security);
		if (decision.security.status === "pending") void securityInbox.detail(decision.id);
	}
	renderInboxBadge();
	if (!result.changed) return;
	if (endSocketSubmit(inbox.state, decision)) setCardBusy(originalActionId(decision), false);
	if (isUnresolved(decision)) {
		inbox.notes.delete(decision.id);
		renderInboxItem(decision);
	}
	syncCard(decision);
	renderInboxList();
}

/** A socket error for a card answer releases its in-flight slot; the latest decision, when sent, replaces ours. */
function onActionError(data) {
	const decision = decisionForAction(inbox.state, data.actionId);
	endSocketActionSubmit(inbox.state, decision, data.actionId);
	setCardBusy(data.actionId, false);
	if (data.decision && decision) {
		noteConflict(inbox.state, decision, data.decision);
		noteFor(decision.id, "다른 곳에서 먼저 처리됐거나 질문이 바뀌었습니다. 최신 내용을 확인하고 다시 골라 주세요.", true);
	} else if (data.decision) applyDecision(inbox.state, data.decision);
	const currentId = decision?.id ?? data.decision?.id;
	const current = currentId ? decisionById(inbox.state, currentId) : null;
	if (current) {
		if (inbox.state.items.has(current.id)) renderInboxItem(current);
		syncCard(current);
		renderInboxList();
	}
}

function openInbox() {
	if (inbox.open) return;
	inbox.open = true;
	inbox.returnFocus = document.activeElement;
	inbox.el.hidden = false;
	els.app.classList.add("inbox-open");
	inbox.toggle.setAttribute("aria-expanded", "true");
	if (!inbox.state.loaded && !inbox.loading) void syncInbox({ reset: true });
	inbox.title.focus();
}

function closeInbox() {
	if (!inbox.open) return;
	inbox.open = false;
	inbox.el.hidden = true;
	els.app.classList.remove("inbox-open");
	inbox.toggle.setAttribute("aria-expanded", "false");
	const back = inbox.returnFocus;
	inbox.returnFocus = null;
	(back instanceof HTMLElement && back !== document.body && document.contains(back) ? back : inbox.toggle).focus();
}

/** Jumps to the original card in its conversation, paging back through history until it is on screen. */
function showOriginal(decision) {
	inbox.locate = { conv: decision.ownerConv, actionId: originalActionId(decision) };
	if (window.matchMedia("(max-width: 560px)").matches) closeInbox();
	if (state.current !== decision.ownerConv) {
		selectConversation(decision.ownerConv);
		return;
	}
	locateOriginal();
}

function locateOriginal() {
	const target = inbox.locate;
	if (!target || state.current !== target.conv || hist.conv !== target.conv) return;
	const card = cardFor(target.actionId);
	if (card) {
		inbox.locate = null;
		scroll.pinned = false;
		card.scrollIntoView({ block: "center" });
		card.tabIndex = -1;
		card.focus({ preventScroll: true });
		card.classList.add("located");
		card.addEventListener("blur", () => card.classList.remove("located"), { once: true });
		updateScrollNav();
		return;
	}
	if (hist.loading) return;
	if (hist.hasMore && hist.oldest !== null) {
		loadOlder();
		return;
	}
	inbox.locate = null;
	systemLine("원문 카드가 불러온 기록에 없습니다.", true);
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
inbox.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closeInbox();
		return;
	}
	if (ev.key !== "Tab") return;
	const focusable = [...inbox.el.querySelectorAll(FOCUSABLE)].filter((node) => node.offsetParent !== null);
	if (focusable.length === 0) return;
	const first = focusable[0];
	const last = focusable.at(-1);
	if (ev.shiftKey && (document.activeElement === first || document.activeElement === inbox.title)) {
		ev.preventDefault();
		last.focus();
	} else if (!ev.shiftKey && document.activeElement === last) {
		ev.preventDefault();
		first.focus();
	}
});
inbox.toggle.onclick = () => (inbox.open ? closeInbox() : openInbox());
// The shortcuts win over the text field's own Ctrl+E (macOS: move to line end); End or Cmd+Right still does that.
document.addEventListener("keydown", (ev) => {
	const panel = panelShortcut(ev, hasTextSelection(window.getSelection(), document.activeElement));
	if (!panel) return;
	ev.preventDefault();
	if (ev.repeat) return;
	if (panel === "events") toggleDevPanel();
	else inbox.toggle.click();
});
inbox.close.onclick = closeInbox;
inbox.more.onclick = () => void syncInbox({ cursor: inbox.state.nextCursor });
renderInboxBadge();
renderInboxStatus();

// 설정 (plan Todo 15): a modal card with 기기 등록. The QR is the only carrier of the enrollment token; the view model
// (web/enroll.js) never contains it, and this renderer writes only the view's texts and the SVG into the DOM.
const settings = { el: $("settings"), toggle: $("toggle-settings"), close: $("settings-close"), title: $("settings-title"), open: false, returnFocus: null };
const enrollEls = { qr: $("enroll-qr"), left: $("enroll-left"), message: $("enroll-message"), renew: $("enroll-renew"), devices: $("device-list") };

function deviceRow(row, armedId) {
	const li = document.createElement("li");
	li.className = "device-row";
	const main = document.createElement("div");
	main.className = "device-main";
	const name = document.createElement("span");
	name.className = "device-name";
	name.textContent = row.name;
	name.title = row.name;
	const sub = document.createElement("span");
	sub.className = "device-sub";
	sub.textContent = `${row.model} · ${row.lastSeen}${row.approved ? "" : ` · ${row.status}`}`;
	main.append(name, sub);
	const revoke = document.createElement("button");
	revoke.type = "button";
	revoke.className = `text-btn device-revoke${armedId === row.id ? " armed" : ""}`;
	revoke.textContent = armedId === row.id ? REVOKE_ARMED_LABEL : REVOKE_LABEL;
	revoke.setAttribute("aria-label", `${row.name} ${REVOKE_LABEL}`);
	revoke.onclick = () => enrollment.revoke(row.id).catch((err) => systemLine(`기기 등록 취소 실패: ${err.message}`, true));
	li.append(main, revoke);
	return li;
}

function renderEnrollment(view, svg, rows, armedId) {
	enrollEls.qr.replaceChildren();
	if (view.qr && svg) enrollEls.qr.append(new DOMParser().parseFromString(svg, "image/svg+xml").documentElement);
	enrollEls.qr.hidden = !view.qr;
	enrollEls.left.textContent = view.countdown ?? "";
	enrollEls.message.textContent = view.message;
	enrollEls.message.classList.toggle("error", view.error);
	enrollEls.renew.hidden = !view.renew;
	if (rows.length === 0) {
		const empty = document.createElement("li");
		empty.className = "device-empty";
		empty.textContent = NO_DEVICES_LINE;
		enrollEls.devices.replaceChildren(empty);
		return;
	}
	enrollEls.devices.replaceChildren(...rows.map((row) => deviceRow(row, armedId)));
}

// Plan Todo 22: the header's new version line and the 설정 "업데이트" area (texts from web/update.js).
function renderVersionNotice(notice) {
	const line = noticeLine(notice);
	$("update-notice").textContent = line ?? "";
	$("update-notice").hidden = line === null;
}

function renderUpdate(status) {
	const view = updateView(status);
	$("update-current").textContent = view.current;
	$("update-latest").textContent = view.latest;
	$("update-note").textContent = view.note ?? "";
	$("update-note").hidden = view.note === null;
	showUpdateError(view.error);
	$("update-warning").textContent = view.warning ?? "";
	$("update-warning").hidden = view.warning === null;
	$("update-changelog").hidden = view.changelogUrl === null;
	if (view.changelogUrl !== null) $("update-changelog").href = view.changelogUrl;
	renderVersionNotice(parseNotice(status));
	updateFlow.latest = parseNotice(status)?.latest ?? null;
	$("update-run").hidden = !canUpdate(status);
	renderUpdateGate();
}

/** Waiting inbox questions hold the update button (2026-10-18 user decision); the inbox counters keep it current. */
function renderUpdateGate() {
	const line = $("update-run").hidden ? null : questionGate(inbox.state.counters);
	$("update-questions-line").textContent = line ?? "";
	$("update-questions").hidden = line === null;
	$("update-run").disabled = line !== null;
}

function showUpdateError(line) {
	$("update-error").textContent = line ?? "";
	$("update-error").hidden = line === null;
}

/** The "지금 확인" button: the gateway looks the registry up now and answers with the new status. */
async function checkUpdateNow() {
	const button = $("update-check");
	button.disabled = true;
	button.textContent = "확인 중…";
	const res = await fetch(UPDATE_CHECK_PATH, { method: "POST" }).catch(() => null);
	const body = res?.ok ? await res.json().catch(() => null) : null;
	button.disabled = false;
	button.textContent = "지금 확인";
	if (body !== null) renderUpdate(body);
	else showUpdateError(checkFailedLine(res?.status ?? 0));
}

// The version this page first loaded on: a stored ok result that ended there is stale after a reload (live update.result is not filtered).
let pageVersion = null;

function loadUpdateStatus() {
	fetch(UPDATE_STATUS_PATH)
		.then((res) => (res.ok ? res.json() : null))
		.catch((error) => {
			console.warn("update status load:", error);
			return null;
		})
		.then((status) => {
			renderUpdate(status);
			if (pageVersion === null && typeof status?.current === "string") pageVersion = status.current;
			return fetch(UPDATE_STATE_PATH);
		})
		.then((res) => (res.ok ? res.json() : null))
		.then((state) => showUpdateProgress(progressLine(state, pageVersion)))
		.catch((error) => console.warn("update state load:", error));
}

// Plan Todo 23: the update button. Each 409 answer becomes one question in the 설정 area; its button asks again.
const updateFlow = { latest: null, force: false, confirmSchema: false, onGo: null };

function showUpdateProgress(line) {
	$("update-progress").textContent = line ?? "";
	$("update-progress").hidden = line === null;
}

function askUpdate(message, { text = null, input = false, go, onGo }) {
	$("update-ask").hidden = false;
	$("update-ask-message").textContent = message;
	$("update-ask-text").textContent = text ?? "";
	$("update-ask-text").hidden = text === null;
	$("update-ask-input").value = "";
	$("update-ask-input").hidden = !input;
	$("update-ask-go").textContent = go;
	updateFlow.onGo = onGo;
}

async function requestUpdate() {
	$("update-ask").hidden = true;
	if (updateFlow.latest === null) return;
	const version = updateFlow.latest;
	const res = await fetch(UPDATE_PATH, { method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ version, force: updateFlow.force, confirmSchema: updateFlow.confirmSchema }) }).catch(() => null);
	const step = updateStep(res?.status ?? 0, res === null ? null : await res.json().catch(() => null));
	if (step.kind === "started") {
		updateFlow.force = false;
		updateFlow.confirmSchema = false;
		showUpdateProgress(step.line);
	} else if (step.kind === "consent") {
		askUpdate(step.message, { text: step.notice.text, input: true, go: "동의하고 업데이트", onGo: async () => {
			const answer = $("update-ask-input").value;
			const sent = await fetch(UPDATE_CONSENT_PATH, { method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ version, noticeVersion: step.notice.version, answer }) }).catch(() => null);
			const body = sent === null ? null : await sent.json().catch(() => null);
			if (sent?.status === 200) return requestUpdate();
			$("update-ask-message").textContent = body?.message ?? "동의를 기록하지 못했습니다.";
		} });
	} else if (step.kind === "schema") {
		askUpdate(step.message, { text: step.lines.join("\n"), go: "계속", onGo: () => {
			updateFlow.confirmSchema = true;
			return requestUpdate();
		} });
	} else if (step.kind === "busy") {
		askUpdate(step.message, { go: "그래도 업데이트", onGo: () => {
			updateFlow.force = true;
			return requestUpdate();
		} });
	} else if (step.kind === "questions") {
		$("update-questions-line").textContent = step.message;
		$("update-questions").hidden = false;
	} else showUpdateProgress(step.message);
}

$("update-check").onclick = () => void checkUpdateNow();
$("update-run").onclick = () => void requestUpdate();
$("update-ask-go").onclick = () => void updateFlow.onGo?.();
$("update-questions-open").onclick = () => {
	closeSettings();
	openInbox();
};

$("update-notice").onclick = () => openSettings();

const enrollment = createEnrollment({
	fetch: (path, init) => fetch(path, init),
	now: Date.now,
	qrcode: globalThis.qrcode,
	setInterval: (fn, ms) => setInterval(fn, ms),
	clearInterval: (timer) => clearInterval(timer),
	render: renderEnrollment,
});

// 외부 접속 (plan Todo 27): pick again while the gateway runs. The server resolves and checks the address; turning the
// app port on stays with `zigmini setup --access`, so the form is disabled while the port is off.
const accessEls = { current: $("access-current"), form: $("access-form"), choice: $("access-choice"), domain: $("access-domain"), save: $("access-save"), message: $("access-message") };
const ACCESS_LABELS = { lan: "집 Wi-Fi만", tailscale: "Tailscale", domain: "자기 도메인" };

function showAccessMessage(text, error) {
	accessEls.message.textContent = text;
	accessEls.message.classList.toggle("error", error);
}

async function loadAccess() {
	let body;
	try {
		body = await (await fetch("/api/access")).json();
	} catch (err) {
		accessEls.current.textContent = `외부 접속 상태를 읽지 못했습니다: ${err.message}`;
		return;
	}
	const off = !(body.appPort > 0);
	accessEls.current.textContent = off
		? "앱 포트가 꺼져 있습니다. 맥 터미널에서 `zigmini setup --access <선택>`을 먼저 실행하세요."
		: body.access ? `지금: ${ACCESS_LABELS[body.access.choice]} · ${body.access.url}` : body.invalid ? "access.json을 읽지 못했습니다. 다시 고르세요." : "지금: 고르지 않음";
	for (const el of [accessEls.choice, accessEls.domain, accessEls.save]) el.disabled = off;
	if (body.access) accessEls.choice.value = body.access.choice;
	accessEls.domain.hidden = accessEls.choice.value !== "domain";
}

accessEls.choice.onchange = () => { accessEls.domain.hidden = accessEls.choice.value !== "domain"; };
accessEls.form.onsubmit = async (ev) => {
	ev.preventDefault();
	const payload = { choice: accessEls.choice.value, ...(accessEls.choice.value === "domain" ? { domain: accessEls.domain.value.trim() } : {}) };
	accessEls.save.disabled = true;
	showAccessMessage("확인하는 중…", false);
	try {
		const res = await fetch("/api/access", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
		const body = await res.json();
		if (!res.ok) {
			showAccessMessage(body.message ?? `실패 (HTTP ${res.status})`, true);
			return;
		}
		showAccessMessage("바꿨습니다. 새 주소로 등록 QR을 다시 만듭니다.", false);
		await loadAccess();
		void enrollment.renew();
	} catch (err) {
		showAccessMessage(`실패: ${err.message}`, true);
	} finally {
		accessEls.save.disabled = false;
	}
};

// 앱 내려받기 (plan Todo 20): the APK download QR. Like the enrollment QR, the link token lives only inside the drawing.
const apkEls = { qr: $("apk-qr"), left: $("apk-left"), version: $("apk-version"), message: $("apk-message"), renew: $("apk-renew") };

function renderAppDownload(view, svg) {
	apkEls.qr.replaceChildren();
	if (view.qr && svg) apkEls.qr.append(new DOMParser().parseFromString(svg, "image/svg+xml").documentElement);
	apkEls.qr.hidden = !view.qr;
	apkEls.left.textContent = view.countdown ?? "";
	apkEls.version.textContent = view.version ?? "";
	apkEls.version.hidden = view.version === null;
	apkEls.message.textContent = view.message;
	apkEls.message.classList.toggle("error", view.error);
	apkEls.renew.hidden = !view.renew;
}

const appDownload = createAppDownload({
	fetch: (path, init) => fetch(path, init),
	now: Date.now,
	qrcode: globalThis.qrcode,
	setInterval: (fn, ms) => setInterval(fn, ms),
	clearInterval: (timer) => clearInterval(timer),
	render: renderAppDownload,
});
apkEls.renew.onclick = () => void appDownload.renew();

// 정리 (improvement 66): nothing is cleaned until the user ticks rows and presses the button.
const gcEls = { summary: $("gc-summary"), list: $("gc-list"), message: $("gc-message"), clean: $("gc-clean"), all: $("gc-all"), allLabel: $("gc-all-label") };

function gcBoxes() {
	return [...gcEls.list.querySelectorAll("input[type=checkbox]")];
}

// Improvement 142: the 전체 선택 box and the clean button follow the ticked rows.
function gcSync() {
	const ticked = gcTicked().length;
	const state = selectAllState(ticked, gcBoxes().length);
	gcEls.allLabel.hidden = state.hidden;
	gcEls.all.checked = state.checked;
	gcEls.all.indeterminate = state.indeterminate;
	gcEls.clean.disabled = ticked === 0;
}

gcEls.all.onchange = () => {
	const boxes = gcBoxes();
	const tick = selectAllTarget(gcTicked().length, boxes.length);
	for (const box of boxes) box.checked = tick;
	gcSync();
};

function gcTicked() {
	return [...gcEls.list.querySelectorAll("input[type=checkbox]:checked")].map((box) => box.value);
}

function gcRow(row) {
	const li = document.createElement("li");
	const label = document.createElement("label");
	label.className = "gc-row";
	const main = document.createElement("span");
	main.className = "gc-main";
	const box = document.createElement("input");
	box.type = "checkbox";
	box.value = row.id;
	box.onchange = gcSync;
	const name = document.createElement("span");
	name.className = "gc-name";
	name.textContent = row.label;
	name.title = row.title;
	const sub = document.createElement("span");
	sub.className = "gc-sub";
	sub.textContent = row.sub;
	main.append(name, sub);
	label.append(box, main);
	li.append(label);
	return li;
}

async function loadGc() {
	gcEls.clean.disabled = true;
	let body = null;
	try {
		const res = await fetch(GC_PATH, { cache: "no-store" });
		if (res.ok) body = await res.json();
	} catch {
		body = null;
	}
	const view = gcView(body);
	gcEls.summary.textContent = view.summary;
	gcEls.summary.classList.toggle("error", view.error);
	gcEls.list.replaceChildren(...view.rows.map(gcRow));
	gcSync();
}

gcEls.clean.onclick = async () => {
	const ids = gcTicked();
	if (ids.length === 0) return;
	gcEls.clean.disabled = true;
	try {
		const res = await fetch(GC_CLEAN_PATH, cleanRequest(ids));
		gcEls.message.textContent = res.ok ? cleanResultLine(await res.json()) : `정리 실패: HTTP ${res.status}`;
		gcEls.message.classList.toggle("error", !res.ok);
	} catch (err) {
		gcEls.message.textContent = `정리 실패: ${err.message}`;
		gcEls.message.classList.add("error");
	}
	await loadGc();
};

function openSettings() {
	if (settings.open) return;
	settings.open = true;
	settings.returnFocus = document.activeElement;
	settings.el.hidden = false;
	settings.toggle.setAttribute("aria-expanded", "true");
	void enrollment.start();
	showAccessMessage("", false);
	void loadAccess();
	void appDownload.start();
	gcEls.message.textContent = "";
	void loadGc();
	settings.title.focus();
}

function closeSettings() {
	if (!settings.open) return;
	settings.open = false;
	settings.el.hidden = true;
	settings.toggle.setAttribute("aria-expanded", "false");
	enrollment.stop();
	appDownload.stop();
	const back = settings.returnFocus;
	settings.returnFocus = null;
	(back instanceof HTMLElement && back !== document.body && document.contains(back) ? back : settings.toggle).focus();
}

settings.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closeSettings();
		return;
	}
	if (ev.key !== "Tab") return;
	const focusable = [...settings.el.querySelectorAll(FOCUSABLE)].filter((node) => node.offsetParent !== null);
	if (focusable.length === 0) return;
	const first = focusable[0];
	const last = focusable.at(-1);
	if (ev.shiftKey && (document.activeElement === first || document.activeElement === settings.title)) {
		ev.preventDefault();
		last.focus();
	} else if (!ev.shiftKey && document.activeElement === last) {
		ev.preventDefault();
		first.focus();
	}
});
settings.el.addEventListener("click", (ev) => {
	if (ev.target === settings.el) closeSettings();
});
settings.toggle.onclick = () => (settings.open ? closeSettings() : openSettings());
settings.close.onclick = closeSettings;
enrollEls.renew.onclick = () => void enrollment.renew();

// 설정 "매뉴얼": GET /api/manual (Korean first) rendered with the chat Markdown renderer; the first-line language links
// and the header button switch to the other language in place.
const manualEls = { el: $("manual"), open: $("manual-open"), close: $("manual-close"), title: $("manual-title"), lang: $("manual-lang"), status: $("manual-status"), body: $("manual-body") };
const manualView = { open: false, lang: "ko", load: 0 };

function showManualStatus(text, error = false) {
	manualEls.status.textContent = text;
	manualEls.status.classList.toggle("error", error);
	manualEls.status.hidden = text === "";
}

async function loadManual(lang) {
	const load = ++manualView.load;
	manualView.lang = lang;
	manualEls.lang.textContent = otherLang(lang) === "en" ? "English" : "한국어";
	manualEls.el.lang = lang;
	showManualStatus("매뉴얼을 불러오는 중입니다.");
	let status = 0;
	let text = "";
	try {
		const res = await fetch(manualUrl(lang));
		status = res.status;
		if (res.ok) text = await res.text();
	} catch (error) {
		console.warn("manual:", error);
	}
	if (load !== manualView.load) return;
	if (text === "") {
		manualEls.body.innerHTML = "";
		showManualStatus(manualFailureText(status), true);
		return;
	}
	showManualStatus("");
	renderMarkdown(manualEls.body, text);
	manualEls.body.scrollTop = 0;
}

function openManual() {
	if (manualView.open) return;
	manualView.open = true;
	manualEls.el.hidden = false;
	manualEls.open.setAttribute("aria-expanded", "true");
	manualEls.title.focus();
	void loadManual(manualView.lang);
}

function closeManual() {
	if (!manualView.open) return;
	manualView.open = false;
	manualView.load++;
	manualEls.el.hidden = true;
	manualEls.open.setAttribute("aria-expanded", "false");
	manualEls.open.focus();
}

manualEls.open.onclick = openManual;
manualEls.close.onclick = closeManual;
manualEls.lang.onclick = () => void loadManual(otherLang(manualView.lang));
manualEls.body.addEventListener("click", (ev) => {
	const link = ev.target instanceof Element ? ev.target.closest("a") : null;
	const lang = manualLinkLang(link?.getAttribute("href"));
	if (lang === null) return;
	ev.preventDefault();
	void loadManual(lang);
});
manualEls.el.addEventListener("click", (ev) => {
	if (ev.target === manualEls.el) closeManual();
});
manualEls.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closeManual();
		return;
	}
	if (ev.key !== "Tab") return;
	const focusable = [...manualEls.el.querySelectorAll(FOCUSABLE)].filter((node) => node.offsetParent !== null);
	if (focusable.length === 0) return;
	const first = focusable[0];
	const last = focusable.at(-1);
	if (ev.shiftKey && (document.activeElement === first || document.activeElement === manualEls.title)) {
		ev.preventDefault();
		last.focus();
	} else if (!ev.shiftKey && document.activeElement === last) {
		ev.preventDefault();
		first.focus();
	}
});

// 페르소나 (persona-sessions todo 10, design D5): web/personas.js decides; this block draws the sidebar group above 대화, the
// header's name, stale badge and 편집, and the 페르소나 dialog (목록, editor, 공통 기본값, 보관함) over /api/personas.
const PERSONA_DEFINITION_ERROR_LINE = "오류: 페르소나 정의를 읽지 못해 세션을 열지 않았습니다. 편집에서 정의를 확인하세요.";
const personaState = { list: [], loaded: false };
const personaEls = {
	list: $("persona-list"), add: $("new-persona"), manage: $("persona-manage"),
	head: $("persona-head"), headIcon: $("persona-head-icon"), headName: $("persona-head-name"), stale: $("persona-stale"), edit: $("persona-edit"),
	toggle: $("toggle-personas"), el: $("personas"), close: $("personas-close"), title: $("personas-title"), status: $("personas-status"), body: $("personas-body"),
	nav: { list: $("personas-nav-list"), defaults: $("personas-nav-defaults"), trash: $("personas-nav-trash") },
};
const personaView = { open: false, view: "list", editor: null, files: [], returnFocus: null, load: 0 };

async function personaApi(request) {
	const res = await fetch(request.path, { method: request.method, headers: request.headers, body: request.body });
	const body = await res.json().catch(() => null);
	if (!res.ok) throw new Error(errorLine(body, res.status));
	return body;
}

async function loadPersonas() {
	try {
		const list = await personaApi({ method: "GET", path: PERSONAS_PATH });
		if (!Array.isArray(list)) return;
		personaState.list = list;
		personaState.loaded = true;
		renderPersonaGroup();
		renderPersonaHeader();
		if (personaView.open && personaView.view === "list") renderPersonaList();
	} catch (error) {
		console.warn("personas load:", error);
	}
}

function personaSidebarView() {
	return { current: state.current, running: state.running, busy: (id) => isBusy(activity, id), pending: state.pendingByConv };
}

function currentConversation() {
	return state.conversations.find((c) => c.id === state.current) ?? null;
}

function peSpan(className, text) {
	const el = document.createElement("span");
	el.className = className;
	el.textContent = text;
	return el;
}

function peButton(text, onClick, id, className = "text-btn", act) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = className;
	button.textContent = text;
	if (id) button.id = id;
	if (act) button.dataset.act = act;
	button.onclick = onClick;
	return button;
}

function peSection(title, note) {
	const el = document.createElement("section");
	el.className = "pe-section";
	const label = document.createElement("div");
	label.className = "section-label";
	label.append(peSpan("", title));
	el.append(label);
	if (note) {
		const p = document.createElement("p");
		p.className = "pe-note";
		p.textContent = note;
		el.append(p);
	}
	return el;
}

function renderPersonaGroup() {
	const items = sidebarItems(state.conversations, personaState.list, personaSidebarView());
	personaEls.list.replaceChildren();
	if (items.length === 0) {
		const empty = document.createElement("li");
		empty.className = "persona-empty";
		empty.textContent = EMPTY_PERSONAS_LINE;
		personaEls.list.append(empty);
		return;
	}
	for (const item of items) {
		const li = document.createElement("li");
		li.className = `${item.active ? "active" : ""}${item.pending ? " pending" : ""}${item.running ? " running" : ""}${item.stale ? " stale" : ""}`;
		li.title = item.description ? `${item.name} · ${item.description}` : item.name;
		li.dataset.conv = item.convId;
		const run = peSpan("persona-run", "");
		run.title = "답하는 중";
		li.append(peSpan("persona-icon", item.icon), peSpan("persona-name", item.name), peSpan("persona-stale-dot", "정의 바뀜"), run, peSpan("dot", ""));
		li.onclick = () => selectConversation(item.convId);
		personaEls.list.appendChild(li);
	}
}

function renderPersonaHeader() {
	const view = headerView(currentConversation(), personaState.list);
	personaEls.head.hidden = !view.persona;
	if (!view.persona) return;
	personaEls.headIcon.textContent = view.icon;
	personaEls.headName.textContent = view.name;
	personaEls.headName.title = view.name;
	personaEls.stale.hidden = !view.stale;
	personaEls.stale.title = STALE_TITLE;
}

function receivePersonaUpdate(data) {
	const result = applyPersonaUpdate(personaState.list, state.conversations, data);
	personaState.list = result.personas;
	state.conversations = result.conversations;
	if (result.removedConv && result.removedConv === state.current) selectConversation("main");
	else if (result.restoredConv) selectConversation(result.restoredConv);
	else {
		renderConversations();
		renderPersonaHeader();
	}
	if (personaView.open && personaView.view === "list") renderPersonaList();
}

function showPersonaStatus(text, kind = "") {
	personaEls.status.textContent = text;
	personaEls.status.className = `personas-status${kind ? ` ${kind}` : ""}`;
}

function openPersonas(view = "list", target = null) {
	if (!personaView.open) {
		personaView.open = true;
		personaView.returnFocus = document.activeElement;
		personaEls.el.hidden = false;
		for (const button of [personaEls.toggle, personaEls.manage]) button.setAttribute("aria-expanded", "true");
	}
	showPersonaStatus("");
	void showPersonaView(view, target);
	personaEls.title.focus();
}

function closePersonas() {
	if (!personaView.open) return;
	personaView.open = false;
	personaView.load += 1;
	personaView.editor = null;
	personaEls.el.hidden = true;
	personaEls.body.replaceChildren();
	for (const button of [personaEls.toggle, personaEls.manage]) button.setAttribute("aria-expanded", "false");
	const back = personaView.returnFocus;
	personaView.returnFocus = null;
	(back instanceof HTMLElement && back !== document.body && document.contains(back) ? back : personaEls.toggle).focus();
}

async function showPersonaView(view, target = null) {
	personaView.view = view;
	for (const [name, button] of Object.entries(personaEls.nav)) button.setAttribute("aria-current", String(name === view));
	const load = ++personaView.load;
	personaEls.body.replaceChildren();
	if (view === "list") {
		renderPersonaList();
		return;
	}
	if (view === "trash") {
		await renderPersonaTrash(load);
		return;
	}
	try {
		if (view === "defaults") {
			const body = await personaApi({ method: "GET", path: DEFAULTS_PATH });
			if (load !== personaView.load) return;
			personaView.editor = editorState(body, "defaults");
		} else if (target === null) {
			// The field registry rides on the defaults answer; a new persona has no detail to take it from yet.
			const defaults = await personaApi({ method: "GET", path: DEFAULTS_PATH });
			if (load !== personaView.load) return;
			personaView.editor = editorState({ registry: defaults.registry }, "new");
			personaView.files = [];
		} else {
			const detail = await personaApi({ method: "GET", path: `${PERSONAS_PATH}/${encodeURIComponent(target)}` });
			const files = await personaApi({ method: "GET", path: filesPath(target) }).catch(() => []);
			if (load !== personaView.load) return;
			personaView.editor = editorState(detail, "persona");
			personaView.files = fileRows(files);
		}
	} catch (error) {
		if (load === personaView.load) showPersonaStatus(error.message, "error");
		return;
	}
	renderPersonaEditor();
}

function renderPersonaList() {
	const items = sidebarItems(state.conversations, personaState.list, personaSidebarView());
	const section = peSection("목록", "페르소나는 목적이 하나인 대화 상대입니다. 각 페르소나는 대화 하나와 전용 지식 폴더를 가집니다.");
	const actions = document.createElement("div");
	actions.className = "pe-actions";
	actions.append(peButton("+ 페르소나", () => openPersonas("editor", null), "pe-new", "text-btn primary"));
	const list = document.createElement("ul");
	list.className = "pe-list";
	list.id = "pe-persona-list";
	if (items.length === 0) {
		const empty = document.createElement("li");
		empty.className = "pe-empty";
		empty.textContent = EMPTY_PERSONAS_LINE;
		list.append(empty);
	}
	for (const item of items) {
		const li = document.createElement("li");
		li.className = "pe-list-row";
		li.dataset.persona = item.personaId;
		const main = document.createElement("div");
		main.className = "pe-list-main";
		const name = document.createElement("div");
		name.className = "pe-list-name";
		name.append(peSpan("", item.name));
		if (item.stale) name.append(peSpan("persona-stale", "정의 바뀜"));
		const sub = document.createElement("div");
		sub.className = "pe-list-sub";
		sub.textContent = item.description;
		sub.title = item.description;
		main.append(name, sub);
		const rowActions = document.createElement("div");
		rowActions.className = "pe-list-actions";
		rowActions.append(
			peButton("대화 열기", () => {
				selectConversation(item.convId);
				closePersonas();
			}, undefined, "text-btn", "open"),
			peButton("편집", () => openPersonas("editor", item.personaId), undefined, "text-btn", "edit"),
		);
		li.append(peSpan("persona-icon", item.icon), main, rowActions);
		list.append(li);
	}
	section.append(actions, list);
	personaEls.body.replaceChildren(section);
}

function renderEditorRow(row) {
	const wrap = document.createElement("div");
	wrap.className = "pe-row";
	wrap.dataset.field = row.name;
	const id = `pe-field-${row.name.replaceAll(".", "-")}`;
	const label = document.createElement("label");
	label.className = "pe-label";
	label.htmlFor = id;
	label.textContent = row.label;
	if (row.help) {
		const help = document.createElement("small");
		help.textContent = row.help;
		label.append(help);
	}
	const control = document.createElement("div");
	control.className = "pe-control";
	const line = document.createElement("div");
	line.className = "pe-control-line";
	const error = document.createElement("p");
	error.className = "pe-error";
	let input;
	// A change updates the state and this row's origin tag only: redrawing the form here would replace the field the
	// user is moving to (its change fires while focus travels) and lose what they type next.
	const apply = (raw) => {
		const result = widgetValue(row, raw);
		if (result.error) {
			error.textContent = result.error;
			input.setAttribute("aria-invalid", "true");
			return;
		}
		error.textContent = "";
		input.removeAttribute("aria-invalid");
		personaView.editor = setField(personaView.editor, row.name, result.value);
		refreshEditorRow(wrap, row.name);
	};
	if (row.widget === "toggle") {
		const toggle = document.createElement("label");
		toggle.className = "pe-toggle";
		input = document.createElement("input");
		input.type = "checkbox";
		input.id = id;
		input.checked = row.value === true;
		toggle.append(input, peSpan("", row.value === true ? "켬" : "끔"));
		input.addEventListener("change", () => apply(input.checked));
		line.append(toggle);
	} else if (row.widget === "select") {
		input = document.createElement("select");
		input.className = "pe-input pe-select";
		input.id = id;
		input.append(new Option(row.own ? "(지우기)" : "(상속)", ""));
		for (const option of row.options ?? []) input.append(new Option(option, option));
		input.value = typeof row.value === "string" ? row.value : "";
		input.addEventListener("change", () => apply(input.value));
		line.append(input);
	} else if (row.widget === "textarea" || row.widget === "skills") {
		input = document.createElement("textarea");
		input.className = "pe-textarea";
		input.id = id;
		input.rows = 2;
		input.value = Array.isArray(row.value) ? row.value.join(", ") : typeof row.value === "string" ? row.value : "";
		input.addEventListener("change", () => apply(input.value));
		line.append(input);
	} else {
		input = document.createElement("input");
		input.className = `pe-input${row.widget === "number" ? " pe-number" : ""}`;
		input.id = id;
		input.type = row.widget === "number" ? "number" : "text";
		if (row.min !== undefined) input.min = String(row.min);
		if (row.max !== undefined) input.max = String(row.max);
		input.value = row.value === null || row.value === undefined ? "" : String(row.value);
		input.addEventListener("change", () => apply(input.value));
		line.append(input);
	}
	if (row.required) input.required = true;
	const origin = peSpan(`pe-origin ${row.origin}`, row.originLabel);
	origin.title = `값의 출처: ${row.originLabel}`;
	line.append(origin);
	if (row.clearable) line.append(peClearButton(wrap, row.name, id));
	if (row.unparsed) {
		const note = peSpan("pe-origin pe-unparsed", "원문 그대로");
		note.title = "편집기가 이 항목의 원문을 읽지 못해 저장할 때 그대로 둡니다. 바꾸면 새 값으로 씁니다.";
		line.append(note);
	}
	control.append(line, error);
	wrap.append(label, control);
	return wrap;
}

function peClearButton(wrap, name, id) {
	const clear = peButton("덮어쓰기 지우기", () => {
		personaView.editor = clearField(personaView.editor, name);
		const row = editorRows(personaView.editor).find((r) => r.kind === "field" && r.name === name);
		if (row) wrap.replaceWith(renderEditorRow(row));
	}, `${id}-clear`, "pe-clear");
	clear.title = "이 정의의 값을 지우고 상속값을 씁니다";
	return clear;
}

function refreshEditorRow(wrap, name) {
	const row = editorRows(personaView.editor).find((r) => r.kind === "field" && r.name === name);
	if (!row) return;
	const origin = wrap.querySelector(".pe-origin:not(.pe-unparsed)");
	if (origin) {
		origin.className = `pe-origin ${row.origin}`;
		origin.textContent = row.originLabel;
		origin.title = `값의 출처: ${row.originLabel}`;
	}
	wrap.querySelector(".pe-unparsed")?.remove();
	const clear = wrap.querySelector(".pe-clear");
	if (row.clearable && !clear && origin) origin.after(peClearButton(wrap, name, `pe-field-${name.replaceAll(".", "-")}`));
	else if (!row.clearable && clear) clear.remove();
	const toggleText = wrap.querySelector(".pe-toggle span");
	if (toggleText) toggleText.textContent = row.value === true ? "켬" : "끔";
	const select = wrap.querySelector("select.pe-select");
	if (select?.options[0]) select.options[0].textContent = row.own ? "(지우기)" : "(상속)";
}

function renderPersonaFiles(id) {
	const section = peSection("지식 파일", "knowledge/ 폴더입니다. source/에는 여기서만 파일을 올립니다. 페르소나는 notes/와 MEMORY.md에 씁니다.");
	const list = document.createElement("ul");
	list.className = "pe-files";
	list.id = "pe-files";
	if (personaView.files.length === 0) {
		const empty = document.createElement("li");
		empty.className = "pe-empty";
		empty.textContent = EMPTY_FILES_LINE;
		list.append(empty);
	}
	for (const file of personaView.files) {
		const li = document.createElement("li");
		li.className = "pe-file";
		const name = peSpan(`pe-file-name ${file.type}`, `${"\u00a0\u00a0".repeat(file.depth)}${file.type === "directory" ? `${file.name}/` : file.name}`);
		name.title = file.path;
		li.append(name, peSpan("pe-file-size", file.label));
		list.append(li);
	}
	const upload = document.createElement("div");
	upload.className = "pe-upload";
	const input = document.createElement("input");
	input.type = "file";
	input.id = "pe-source-file";
	input.setAttribute("aria-label", "source/에 올릴 파일");
	upload.append(input, peButton("source/에 올리기", () => void uploadPersonaSource(id, input), "pe-source-upload"));
	section.append(list, upload);
	return section;
}

function renderPersonaEditor() {
	const editor = personaView.editor;
	if (!editor) return;
	const focused = document.activeElement?.id || null;
	const form = document.createElement("form");
	form.className = "pe-form";
	form.id = "pe-form";
	form.noValidate = true;
	form.addEventListener("submit", (ev) => {
		ev.preventDefault();
		void savePersonaEditor();
	});
	const isDefaults = editor.kind === "defaults";
	const fields = peSection(isDefaults ? "공통 설정 (defaults.md)" : editor.kind === "new" ? "새 페르소나" : `설정 · ${editor.name ?? ""}`,
		isDefaults
			? "모든 페르소나에 적용되는 기본값입니다. 각 페르소나의 값이 이것을 덮어씁니다. 이름과 목적 한 줄은 둘 수 없습니다."
			: "각 값 옆의 표시는 값의 출처입니다: 패키지 기본값, 공통(defaults.md), 페르소나(이 정의). 값을 바꾸면 이 페르소나의 값이 됩니다. 저장해도 열린 세션은 이전 정의를 쓰고 새 세션부터 적용됩니다.");
	for (const row of editorRows(editor)) {
		if (row.kind === "group") {
			const group = document.createElement("div");
			group.className = "section-label pe-group";
			group.append(peSpan("", row.label));
			if (row.help) group.append(peSpan("pe-group-help", row.help));
			fields.append(group);
			continue;
		}
		fields.append(renderEditorRow(row));
	}
	const bodySection = peSection(isDefaults ? "공통 지시문" : "역할 지시문",
		isDefaults ? "모든 페르소나의 역할 지시문 앞에 붙습니다." : "시스템 프롬프트 끝에 붙습니다. 역할, 말투, 해야 할 일과 하지 말아야 할 일을 적습니다.");
	const bodyArea = document.createElement("textarea");
	bodyArea.className = "pe-textarea pe-body";
	bodyArea.id = "pe-body";
	bodyArea.value = editor.body;
	bodyArea.setAttribute("aria-label", isDefaults ? "공통 지시문" : "역할 지시문");
	bodyArea.addEventListener("change", () => {
		personaView.editor = setBody(personaView.editor, bodyArea.value);
	});
	bodySection.append(bodyArea);
	const rawSection = peSection("기타 설정 (원문 YAML)", "등록표에 없는 항목은 여기에 원문 그대로 보이고, 저장할 때도 그대로 둡니다.");
	const rawArea = document.createElement("textarea");
	rawArea.className = "pe-textarea pe-mono";
	rawArea.id = "pe-unknown";
	rawArea.value = editor.unknownRaw;
	rawArea.spellcheck = false;
	rawArea.setAttribute("aria-label", "기타 설정 원문 YAML");
	rawArea.addEventListener("change", () => {
		personaView.editor = setUnknownRaw(personaView.editor, rawArea.value);
	});
	rawSection.append(rawArea);
	form.append(fields, bodySection, rawSection);
	const existing = editor.kind === "persona" && editor.id;
	if (existing) form.append(renderPersonaFiles(editor.id));
	let deleteBox = null;
	let deleteInput = null;
	const error = document.createElement("p");
	error.className = "pe-error";
	error.id = "pe-form-error";
	const actions = document.createElement("div");
	actions.className = "pe-actions";
	const save = document.createElement("button");
	save.type = "submit";
	save.className = "text-btn primary";
	save.id = "pe-save";
	save.textContent = editor.kind === "new" ? "만들기" : "저장";
	actions.append(save);
	if (existing) {
		actions.append(peButton("복제", () => void clonePersona(editor.id), "pe-clone"));
		actions.append(peSpan("pe-spacer", ""));
		actions.append(peButton("삭제", () => {
			deleteBox.hidden = !deleteBox.hidden;
			if (!deleteBox.hidden) deleteInput.focus();
		}, "pe-delete-open", "text-btn danger"));
	}
	form.append(error, actions);
	if (existing) {
		deleteBox = document.createElement("div");
		deleteBox.className = "inbox-dismiss mode-cancel pe-delete";
		deleteBox.id = "pe-delete";
		deleteBox.hidden = true;
		const text = document.createElement("p");
		text.className = "inbox-dismiss-text";
		text.textContent = DELETE_HINT;
		deleteInput = document.createElement("input");
		deleteInput.className = "pe-input";
		deleteInput.id = "pe-delete-name";
		deleteInput.type = "text";
		deleteInput.autocomplete = "off";
		deleteInput.placeholder = editor.name ?? "";
		deleteInput.setAttribute("aria-label", "삭제할 페르소나 이름 다시 입력");
		const confirm = peButton("삭제", () => void deletePersona(editor.id, deleteInput.value), "pe-delete-confirm", "text-btn danger");
		confirm.disabled = true;
		deleteInput.addEventListener("input", () => {
			confirm.disabled = !deleteEnabled(deleteInput.value, editor.name);
		});
		const keep = peButton("그대로 두기", () => {
			deleteBox.hidden = true;
			deleteInput.value = "";
			confirm.disabled = true;
		}, "pe-delete-keep");
		const buttons = document.createElement("div");
		buttons.className = "pe-actions";
		buttons.append(confirm, keep);
		deleteBox.append(text, deleteInput, buttons);
		form.append(deleteBox);
	}
	personaEls.body.replaceChildren(form);
	if (focused) document.getElementById(focused)?.focus();
}

async function savePersonaEditor() {
	const editor = personaView.editor;
	if (!editor) return;
	const errors = validateEditor(editor);
	const errorEl = document.getElementById("pe-form-error");
	if (errors.length) {
		if (errorEl) errorEl.textContent = errors.map((e) => e.message).join(" · ");
		showPersonaStatus("저장하지 않았습니다. 표시된 항목을 고치세요", "error");
		return;
	}
	if (errorEl) errorEl.textContent = "";
	const save = document.getElementById("pe-save");
	if (save) save.disabled = true;
	try {
		const body = await personaApi(saveRequest(editor));
		if (editor.kind === "defaults") {
			personaView.editor = editorState(body, "defaults");
			showPersonaStatus("공통 기본값을 저장했습니다. 열린 세션은 그대로이고 새 세션부터 적용됩니다", "ok");
			renderPersonaEditor();
			return;
		}
		receivePersonaUpdate(body);
		if (editor.kind === "new") {
			closePersonas();
			systemLine(`페르소나 "${body.name}"을(를) 만들었습니다. 첫 메시지를 보내면 세션이 열립니다.`);
			return;
		}
		personaView.editor = editorState(body, "persona");
		showPersonaStatus("저장했습니다. 열린 세션은 이전 정의를 쓰고, 새 세션부터 적용됩니다", "ok");
		renderPersonaEditor();
	} catch (error) {
		showPersonaStatus(error.message, "error");
	} finally {
		const button = document.getElementById("pe-save");
		if (button) button.disabled = false;
	}
}

async function clonePersona(id) {
	try {
		const body = await personaApi(cloneRequest(id));
		receivePersonaUpdate(body);
		showPersonaStatus(`"${body.name}"을(를) 만들었습니다`, "ok");
		await showPersonaView("editor", body.id);
	} catch (error) {
		showPersonaStatus(error.message, "error");
	}
}

async function deletePersona(id, typed) {
	const editor = personaView.editor;
	if (!editor || !deleteEnabled(typed, editor.name)) return;
	try {
		await personaApi(deleteRequest(id, typed));
		showPersonaStatus(`"${editor.name}"을(를) 보관함으로 옮겼습니다. 30일 안에 되살릴 수 있습니다`, "ok");
		await showPersonaView("list");
	} catch (error) {
		showPersonaStatus(error.message, "error");
	}
}

async function uploadPersonaSource(id, input) {
	const file = input.files?.[0];
	if (!file) {
		showPersonaStatus("올릴 파일을 고르세요", "error");
		return;
	}
	const form = new FormData();
	form.append("file", file, file.name);
	try {
		const result = await personaApi({ method: "POST", path: sourceUploadPath(id), body: form });
		personaView.files = fileRows(await personaApi({ method: "GET", path: filesPath(id) }));
		showPersonaStatus(`source/${result.name} 올림 (${formatBytes(result.size)})`, "ok");
		renderPersonaEditor();
	} catch (error) {
		showPersonaStatus(error.message, "error");
	}
}

async function renderPersonaTrash(load) {
	let rows;
	try {
		rows = trashRows(await personaApi({ method: "GET", path: TRASH_PATH }));
	} catch (error) {
		if (load === personaView.load) showPersonaStatus(error.message, "error");
		return;
	}
	if (load !== personaView.load) return;
	const section = peSection("보관함", "삭제한 페르소나입니다. 30일이 지나면 설정의 정리가 지웁니다. 되살리면 정의, 지식, 대화가 돌아옵니다.");
	const list = document.createElement("ul");
	list.className = "pe-list";
	list.id = "pe-trash-list";
	if (rows.length === 0) {
		const empty = document.createElement("li");
		empty.className = "pe-empty";
		empty.textContent = EMPTY_TRASH_LINE;
		list.append(empty);
	}
	for (const row of rows) {
		const li = document.createElement("li");
		li.className = "pe-list-row";
		li.dataset.entry = row.entry;
		const main = document.createElement("div");
		main.className = "pe-list-main";
		const name = document.createElement("div");
		name.className = "pe-list-name";
		name.textContent = row.name;
		const sub = document.createElement("div");
		sub.className = "pe-list-sub";
		sub.textContent = `${row.description}${row.deletedAt ? ` · 삭제 ${new Date(row.deletedAt).toLocaleString("ko-KR")}` : ""}`;
		main.append(name, sub);
		const rowActions = document.createElement("div");
		rowActions.className = "pe-list-actions";
		rowActions.append(peButton("되살리기", () => void restorePersona(row.entry), undefined, "text-btn primary", "restore"));
		li.append(peSpan("persona-icon", row.icon), main, rowActions);
		list.append(li);
	}
	section.append(list);
	personaEls.body.replaceChildren(section);
}

async function restorePersona(entry) {
	try {
		const body = await personaApi(restoreRequest(entry));
		receivePersonaUpdate(body);
		showPersonaStatus(`"${body.name}"을(를) 되살렸습니다`, "ok");
		await showPersonaView("list");
	} catch (error) {
		showPersonaStatus(error.message, "error");
	}
}

personaEls.add.onclick = () => openPersonas("editor", null);
personaEls.manage.onclick = () => (personaView.open ? closePersonas() : openPersonas("list"));
personaEls.toggle.onclick = () => (personaView.open ? closePersonas() : openPersonas("list"));
personaEls.edit.onclick = () => {
	const conv = currentConversation();
	if (conv?.personaId) openPersonas("editor", conv.personaId);
};
personaEls.stale.onclick = () => send({ type: "conversation.rotate", conv: state.current });
personaEls.close.onclick = closePersonas;
for (const [view, button] of Object.entries(personaEls.nav)) button.onclick = () => openPersonas(view);
personaEls.el.addEventListener("click", (ev) => {
	if (ev.target === personaEls.el) closePersonas();
});
personaEls.el.addEventListener("keydown", (ev) => {
	if (ev.isComposing) return;
	if (ev.key === "Escape") {
		ev.preventDefault();
		closePersonas();
		return;
	}
	if (ev.key !== "Tab") return;
	const focusable = [...personaEls.el.querySelectorAll(FOCUSABLE)].filter((node) => node.offsetParent !== null);
	if (focusable.length === 0) return;
	const first = focusable[0];
	const last = focusable.at(-1);
	if (ev.shiftKey && (document.activeElement === first || document.activeElement === personaEls.title)) {
		ev.preventDefault();
		last.focus();
	} else if (!ev.shiftKey && document.activeElement === last) {
		ev.preventDefault();
		first.focus();
	}
});
void loadPersonas();

connect();
