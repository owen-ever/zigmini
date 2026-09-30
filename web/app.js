import { ClapDetector } from "./clap.js";
import { parseOptionCommand } from "./commands.js";
import { describeEvent } from "./devlog.js";
import { commandInsertText, filterCommands, SOURCE_LABELS, slashQuery, WEB_COMMANDS } from "./slash.js";
import { encodeWav, isCancelWord, isTripleHey, matchWake } from "./wake.js";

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
const HISTORY_PAGE = 100;
// Loaded window of the current conversation's stored events (by seq), for resuming after a reconnect and paging back.
let hist = { conv: null, oldest: null, newest: 0, hasMore: false, loading: false };
const resolvedSeen = new Map();
// While older history is rendered, output goes to this detached container instead of the message list.
let sink = null;
let sinkSkip = null;

function out(node) {
	(sink ?? els.messages).appendChild(node);
}

function renderInterrupt() {
	$("interrupt").hidden = !state.running.has(state.current);
	$("head-avatar").classList.toggle("busy", state.running.has(state.current));
}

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
	if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
	devLog("out", obj);
	state.ws.send(JSON.stringify(obj));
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
	avatar.textContent = bot ? "Z" : "자";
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

function systemLine(text, error = false) {
	const div = document.createElement("div");
	div.className = `system${error ? " error" : ""}`;
	div.textContent = text;
	out(div);
}

function renderMarkdown(el, text) {
	el.dataset.raw = text;
	el.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }));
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
		const body = messageRow({ who: "zigmini", bot: true, ts });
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

function answer(req, data) {
	send({ type: "input.action", conv: req.conv, data: { actionId: req.actionId, ...data } });
}

function renderApproval(req, resolved) {
	const card = document.createElement("div");
	card.className = "approval";
	card.dataset.actionId = req.actionId;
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
	meta.textContent = `기한 ${timeLabel(req.deadlineAt)} · ${req.permission ? "권한" : req.method === "question" ? "질문" : req.method}`;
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
	const body = messageRow({ who: "zigmini", bot: true, ts: new Date(req.createdAt).toISOString(), tag: req.permission ? "권한 요청" : "질문" });
	body.appendChild(card);
	if (resolved) markResolved(card, resolved);
}

function markResolved(card, res) {
	card.classList.add("resolved");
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
	switch (e.type) {
		case "message.user": {
			const tag = e.data.trust === "owner-voice" ? "음성" : undefined;
			const body = messageRow({ who: "redacted", bot: false, ts: e.ts, tag });
			if (Array.isArray(e.data.images) && e.data.images.length) body.appendChild(imageStrip(e.data.images));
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
			if (item) {
				markHasText(item);
				renderMarkdown(item.text, e.data.text);
				item.text.classList.remove("streaming");
				state.liveItems.delete(e.data.itemId);
			} else {
				textBlock(messageRow({ who: "zigmini", bot: true, ts: e.ts }), e.data.text);
			}
			break;
		}
		case "progress.update":
			renderProgress(e);
			break;
		case "action.request":
			renderApproval(e.data, resolvedSeen.get(e.data.actionId) ?? null);
			break;
		case "action.resolved": {
			resolvedSeen.set(e.data.actionId, e.data);
			const card = els.messages.querySelector(`.approval[data-action-id="${e.data.actionId}"]`);
			if (card && !card.classList.contains("resolved")) markResolved(card, e.data);
			break;
		}
		case "turn.started":
			if (!fromHistory) systemLine("zigmini가 작업을 시작했습니다.");
			break;
		case "turn.completed":
			if (!sink) {
				for (const item of state.liveItems.values()) item.text.classList.remove("streaming");
				state.liveItems.clear();
			}
			systemLine(`작업 종료: ${e.data.status}${e.data.error ? ` (${JSON.stringify(e.data.error)})` : ""}`);
			break;
		case "conversation.thread":
			els.thread.textContent = `thread ${e.data.threadId}`;
			break;
		case "error":
			systemLine(`오류: ${e.data.message}`, true);
			break;
		case "notice":
			systemLine(`알림: ${e.data.message}`, e.data.level === "error");
			break;
	}
	if (!sink) scrollToBottom();
}

function renderConversations() {
	els.convList.innerHTML = "";
	for (const c of state.conversations) {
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

function clearMessages(conv) {
	els.messages.innerHTML = "";
	scroll.pinned = true;
	state.liveItems.clear();
	progressEls.clear();
	resolvedSeen.clear();
	hist = { conv, oldest: null, newest: 0, hasMore: false, loading: false };
}

/** `resume`: after a reconnect, keep what is on screen and fetch only the events missed meanwhile. */
function selectConversation(id, resume = false) {
	const canResume = resume && id === state.current && hist.conv === id && hist.newest > 0;
	state.current = id;
	const conv = state.conversations.find((c) => c.id === id);
	els.title.textContent = conv ? conv.title : id;
	els.thread.textContent = conv?.threadId ? `thread ${conv.threadId}` : "";
	renderConversations();
	renderInterrupt();
	renderSessionTransition();
	if (canResume) {
		send({ type: "history.get", conv: id, after: hist.newest });
		return;
	}
	clearMessages(id);
	send({ type: "history.get", conv: id, limit: HISTORY_PAGE });
}

function trackSeq(e) {
	if (!e.seq) return;
	hist.newest = Math.max(hist.newest, e.seq);
	if (hist.oldest === null || e.seq < hist.oldest) hist.oldest = e.seq;
}

function applyHistory(events) {
	for (const e of events) if (e.type === "action.resolved") resolvedSeen.set(e.data.actionId, e.data);
	for (const e of events) {
		trackSeq(e);
		if (e.type === "turn.started") state.running.add(state.current);
		if (e.type === "turn.completed") state.running.delete(state.current);
		if (e.type === "message.final") tts.lastText.set(e.conv, e.data.text);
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
		const missed = page.events.filter((e) => e.seq > hist.newest);
		for (const e of missed) {
			trackSeq(e);
			if (e.type === "turn.started") state.running.add(state.current);
			if (e.type === "turn.completed") state.running.delete(state.current);
			if (e.type === "message.final") tts.lastText.set(e.conv, e.data.text);
			renderEvent(e, true);
		}
		renderInterrupt();
	} else {
		if (page.reset) clearMessages(state.current);
		hist.hasMore = page.hasMore;
		applyHistory(page.events);
		fillViewport();
	}
}

function loadOlder() {
	if (!hist.hasMore || hist.loading || hist.oldest === null) return;
	hist.loading = true;
	send({ type: "history.get", conv: state.current, before: hist.oldest, limit: HISTORY_PAGE });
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

function onServerEvent(e) {
	devLog("in", e);
	if (e.seq && e.conv === state.current && hist.conv === e.conv && e.seq <= hist.newest) return;
	switch (e.type) {
		case "state.snapshot":
			state.conversations = e.data.conversations;
			recountPending(e.data.approvals);
			state.sessionTransitions = new Set(e.data.sessionTransitions ?? []);
			setOmo(e.data.omo);
			selectConversation(state.conversations.some((c) => c.id === state.current) ? state.current : "main", true);
			return;
		case "history":
			if (e.data.conv === state.current) applyHistoryPage(e.data);
			return;
		case "omo.status":
			setOmo(e.data.status);
			return;
		case "session.transition":
			if (e.data.active) state.sessionTransitions.add(e.conv);
			else state.sessionTransitions.delete(e.conv);
			renderSessionTransition();
			return;
		case "conversation.created":
			state.conversations.push(e.data);
			selectConversation(e.data.id);
			return;
		case "action.request":
			state.pendingByConv.set(e.conv, (state.pendingByConv.get(e.conv) ?? 0) + 1);
			renderConversations();
			break;
		case "action.resolved":
			if (state.pendingByConv.get(e.conv)) state.pendingByConv.set(e.conv, state.pendingByConv.get(e.conv) - 1);
			renderConversations();
			break;
		case "memo.updated":
			if (e.data.clientId !== memoSync.clientId) applyMemo(e.data);
			return;
		case "model.changed":
			renderModels(e.data);
			return;
		case "device.list":
			renderDeviceRequests(e.data);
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
		case "message.final":
			tts.lastText.set(e.conv, e.data.text);
			break;
		case "turn.started":
			state.running.add(e.conv);
			renderInterrupt();
			break;
		case "turn.completed":
			state.running.delete(e.conv);
			renderInterrupt();
			if (tts.enabled && e.conv === state.current && tts.lastText.has(e.conv)) speakSummary(tts.lastText.get(e.conv));
			break;
	}
	if (e.conv === state.current) {
		trackSeq(e);
		renderEvent(e);
	}
}

const TTS_KEY = "zgw.tts.enabled";
const tts = { enabled: localStorage.getItem(TTS_KEY) === "1", queue: Promise.resolve(), audio: null, lastText: new Map(), gen: 0 };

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
	const active = () => (force || tts.enabled) && tts.gen === gen;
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
	if (!tts.enabled && tts.audio) tts.audio.pause();
	renderTtsToggle();
};
renderTtsToggle();

function setOmo(status) {
	els.omo.textContent = status === "ready" ? "omo 연결됨" : status === "connecting" ? "omo 연결 중" : "omo 끊김";
	els.omo.classList.toggle("ok", status === "ready");
	if (status === "ready") void loadModels();
	else modelSelect.disabled = true;
}

// ---- omo model choice (GET/PUT /api/model; other clients follow via model.changed) ----
const modelSelect = $("model-select");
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
	modelSelect.title = info.current ? `omo 모델: ${info.current.name}` : "omo 모델";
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

function connect() {
	const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
	state.ws = ws;
	ws.onopen = () => {
		els.conn.textContent = "게이트웨이 연결됨";
		$("head-avatar").classList.add("live");
		send({ type: "hello", data: { client: "web-dev", version: "0.1.0" } });
	};
	ws.onmessage = (m) => onServerEvent(JSON.parse(m.data));
	ws.onclose = () => {
		els.conn.textContent = "재연결 대기";
		$("head-avatar").classList.remove("live");
		state.sessionTransitions.clear();
		renderSessionTransition();
		setTimeout(connect, 1500);
	};
}

function sendText() {
	if (state.sessionTransitions.has(state.current)) return;
	cancelAutoSend();
	const text = els.input.value.trim();
	if (attach.items.length) {
		void sendWithImages(text);
		return;
	}
	if (!text) return;
	els.input.value = "";
	els.input.style.height = "";
	scrollToBottom(true);
	const command = parseOptionCommand(text);
	if (command) {
		void applyOptionCommand(command);
		return;
	}
	send({ type: "input.text", conv: state.current, data: { text } });
}

// Image attachments: picked, pasted or dropped images wait in the tray, are uploaded on send, and go out by name.
const MAX_ATTACH = 4;
const MAX_SIDE = 2048;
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
	const form = new FormData();
	form.append("image", await prepareImage(file), file.name || "image");
	const res = await fetch("/api/upload", { method: "POST", body: form });
	const body = await res.json().catch(() => ({}));
	if (!res.ok || !body.name) throw new Error(body.error ?? String(res.status));
	return body.name;
}

async function sendWithImages(text) {
	if (attach.busy || state.sessionTransitions.has(state.current)) return;
	attach.busy = true;
	renderTray();
	try {
		const names = [];
		for (const item of attach.items) names.push(await uploadImage(item.file));
		if (state.sessionTransitions.has(state.current)) return;
		send({ type: "input.text", conv: state.current, data: { text, images: names } });
		for (const item of attach.items) URL.revokeObjectURL(item.url);
		attach.items = [];
		els.input.value = "";
		els.input.style.height = "";
		scrollToBottom(true);
	} catch (error) {
		systemLine(`이미지를 올리지 못했습니다: ${error.message}`, true);
	} finally {
		attach.busy = false;
		renderTray();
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
	if (command.kind === "readFull") {
		readLastInFull();
		return;
	}
	if (command.kind === "devices" || command.kind === "deviceDelete") {
		await listDevicesCommand(command.index).catch((err) => systemLine(`기기 명령 실패: ${err.message}`, true));
		scrollToBottom();
		return;
	}
	if (command.kind === "set" && command.option === "tts" && tts.enabled !== command.value) ttsButton.onclick();
	if (command.kind === "set" && command.option === "wake" && Boolean(wake.vad) !== command.value) await wakeButton.onclick();
	if (command.kind === "set" && command.option === "clap" && Boolean(clap.ctx) !== command.value) await clapButton.onclick();
	systemLine(`옵션: 음성 답변 ${tts.enabled ? "켜짐" : "꺼짐"} · 호출어 ${wake.vad ? "켜짐" : "꺼짐"} · 박수 감지 ${clap.ctx ? "켜짐" : "꺼짐"}`);
	scrollToBottom();
}

els.composer.addEventListener("submit", (ev) => {
	ev.preventDefault();
	sendText();
});
const slash = { el: $("slash-menu"), omo: null, loading: null, failed: false, items: [], index: 0 };

function loadSlashCommands() {
	slash.loading ??= fetch(`/api/commands?conv=${encodeURIComponent(state.current)}`)
		.then(async (res) => {
			if (!res.ok) throw new Error(String(res.status));
			slash.omo = await res.json();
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

function renderSlashMenu() {
	const query = slashQuery(els.input.value);
	if (query === null) return closeSlashMenu();
	if (!slash.omo && !slash.loading && !slash.failed) loadSlashCommands();
	slash.items = filterCommands([...(slash.omo ?? []), ...WEB_COMMANDS], query);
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
	const note = slash.loading ? "omo 명령과 스킬을 불러오는 중…" : slash.failed ? "omo 명령과 스킬을 불러오지 못했습니다. 웹 지그 명령만 보입니다." : rows.length === 0 ? "맞는 명령이나 스킬이 없습니다." : "";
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
	if (ev.key === "Escape") cancelAutoSend("Esc");
	if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
		ev.preventDefault();
		sendText();
	}
});
els.input.addEventListener("input", (ev) => {
	if (ev.isTrusted) cancelAutoSend("입력창을 고쳐서");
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
	if (!confirm("이 대화의 omo 세션을 새로 시작할까요?\n화면의 기록은 그대로 남고, 최근 대화 일부를 새 세션에 넘겨 줍니다.")) return;
	send({ type: "conversation.rotate", conv: state.current });
};
$("toggle-dev").onclick = () => els.app.classList.toggle("dev-hidden");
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
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		chunks = [];
		recorder = new MediaRecorder(stream);
		recorder.ondataavailable = (ev) => chunks.push(ev.data);
		recorder.onstop = async () => {
			for (const t of stream.getTracks()) t.stop();
			els.mic.classList.remove("recording");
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

wakeButton.onclick = async () => {
	if (wake.vad) {
		const current = wake.vad;
		wake.vad = null;
		wake.armedUntil = 0;
		setWakeStatus("off");
		await current.destroy();
		return;
	}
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
}

async function stopClap() {
	for (const t of clap.stream?.getTracks() ?? []) t.stop();
	await clap.ctx?.close();
	clap.ctx = null;
	clap.stream = null;
}

clapButton.onclick = async () => {
	try {
		if (clap.ctx) await stopClap();
		else await startClap();
	} catch (err) {
		systemLine(`박수 감지를 시작하지 못했습니다: ${err instanceof Error ? err.message : err}`, true);
	}
	localStorage.setItem(CLAP_KEY, clap.ctx ? "1" : "0");
	renderClapToggle();
};

const CLAP_KEY = "zgw.clap.enabled";
renderClapToggle();
const micAvailable = Boolean(navigator.mediaDevices?.getUserMedia);
if (!micAvailable) els.app.classList.add("no-mic");
if (micAvailable && localStorage.getItem(CLAP_KEY) !== "0") {
	startClap()
		.then(() => {
			renderClapToggle();
			if (clap.ctx?.state !== "suspended") return;
			document.addEventListener("pointerdown", () => clap.ctx?.resume().then(renderClapToggle), { once: true, capture: true });
		})
		.catch((err) => systemLine(`박수 감지를 켜지 못했습니다: ${err instanceof Error ? err.message : err}`, true));
}

const MEMO_KEY = "zgw.memo";
const memo = { box: $("memo"), text: $("memo-text"), button: $("toggle-memo") };

function loadMemo() {
	try {
		return JSON.parse(localStorage.getItem(MEMO_KEY) ?? "{}");
	} catch {
		return {};
	}
}

const memoSync = { clientId: Math.random().toString(36).slice(2), timer: null, pending: null };

function saveMemoOpen(open) {
	localStorage.setItem(MEMO_KEY, JSON.stringify({ open }));
}

function applyMemo(m) {
	if (typeof m.text === "string" && (document.activeElement !== memo.text || memoSync.pending === null)) memo.text.value = m.text;
	if (m.width) memo.box.style.width = `${m.width}px`;
	if (m.height) memo.box.style.height = `${m.height}px`;
}

async function pullMemo() {
	const res = await fetch("/api/memo");
	if (!res.ok) throw new Error(`memo_${res.status}`);
	const m = await res.json();
	applyMemo(m);
	return m;
}

async function putMemo(patch, keepalive = false) {
	const res = await fetch("/api/memo", {
		method: "PUT",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ ...patch, clientId: memoSync.clientId }),
		keepalive,
	});
	if (!res.ok) throw new Error(`memo_${res.status}`);
}

function flushMemoText(keepalive = false) {
	clearTimeout(memoSync.timer);
	memoSync.timer = null;
	const text = memoSync.pending;
	if (text === null) return;
	memoSync.pending = null;
	putMemo({ text }, keepalive).catch((err) => {
		memoSync.pending ??= text;
		systemLine(`쪽지 저장 실패: ${err instanceof Error ? err.message : err}`, true);
	});
}

function setMemoOpen(open) {
	memo.box.hidden = !open;
	memo.button.classList.toggle("on", open);
	memo.button.setAttribute("aria-pressed", String(open));
	saveMemoOpen(open);
	if (open) {
		memo.text.focus();
		pullMemo().catch(() => {});
	} else {
		flushMemoText();
	}
}

{
	const saved = loadMemo();
	const legacy = { text: typeof saved.text === "string" ? saved.text : "", width: saved.width, height: saved.height };
	memo.box.hidden = !saved.open;
	memo.button.classList.toggle("on", Boolean(saved.open));
	memo.button.setAttribute("aria-pressed", String(Boolean(saved.open)));
	applyMemo(legacy);
	pullMemo()
		.then(async (m) => {
			const patch = {};
			if (!m.text && legacy.text) patch.text = legacy.text;
			if (!m.width && legacy.width) Object.assign(patch, { width: legacy.width, height: legacy.height });
			if (Object.keys(patch).length) {
				applyMemo(patch);
				await putMemo(patch);
			}
			saveMemoOpen(Boolean(saved.open));
		})
		.catch((err) => systemLine(`쪽지를 불러오지 못했습니다: ${err instanceof Error ? err.message : err}`, true));
}
memo.button.onclick = () => setMemoOpen(memo.box.hidden);
document.addEventListener("pointerdown", (ev) => {
	if (memo.box.hidden || memo.box.contains(ev.target) || memo.button.contains(ev.target)) return;
	setMemoOpen(false);
});
memo.text.addEventListener("input", () => {
	memoSync.pending = memo.text.value;
	clearTimeout(memoSync.timer);
	memoSync.timer = setTimeout(flushMemoText, 400);
});
memo.text.addEventListener("blur", () => flushMemoText());
window.addEventListener("pagehide", () => flushMemoText(true));
$("memo-resize").addEventListener("pointerdown", (ev) => {
	ev.preventDefault();
	const handle = ev.currentTarget;
	handle.setPointerCapture(ev.pointerId);
	const start = { x: ev.clientX, y: ev.clientY, w: memo.box.offsetWidth, h: memo.box.offsetHeight };
	const move = (e) => {
		memo.box.style.width = `${start.w + e.clientX - start.x}px`;
		memo.box.style.height = `${start.h - (e.clientY - start.y)}px`;
	};
	const end = () => {
		handle.removeEventListener("pointermove", move);
		handle.removeEventListener("pointerup", end);
		handle.removeEventListener("pointercancel", end);
		putMemo({ width: memo.box.offsetWidth, height: memo.box.offsetHeight }).catch((err) =>
			systemLine(`쪽지 크기 저장 실패: ${err instanceof Error ? err.message : err}`, true),
		);
	};
	handle.addEventListener("pointermove", move);
	handle.addEventListener("pointerup", end);
	handle.addEventListener("pointercancel", end);
});

connect();
