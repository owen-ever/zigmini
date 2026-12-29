// How a page connects the conversation of a work (web/workchat.js) and its to-do list (web/worktodo.js). Both ship closed and no shipped page
// loads them, so this text is not in web/: build.ts beside it adds it to the end of a copy of web/app.js. Every name that is not defined
// here is app.js's own. To open them, the section goes into app.js as it stands here, in front of renderSide(), and hideWorkChat() to the
// start of openWork and closeWork.
import workChatStrings from "./i18n/workchat.js";
import workTodoStrings from "./i18n/worktodo.js";
import { mountWorkChat } from "./workchat.js";
import { mountWorkTodo } from "./worktodo.js";
import { STATE_LABELS } from "./workstatus.js";

for (const href of ["/workchat.css", "/worktodo.css"]) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
const enterWork = openWork, leaveWork = closeWork;
openWork = () => {
	hideWorkChat();
	enterWork();
};
closeWork = () => {
	hideWorkChat();
	leaveWork();
};

// ---- the conversation of a work (web/workchat.js) and its to-do list (web/worktodo.js) ----
// Work 5417268e. The conversation stands on the Work screen in the place of the drawing, and the detail of the same work beside it, with
// the list as its second tab. A gateway that has one of the two closed does not name it in the first frame, and the page is as without it.
registerStrings(workChatStrings);
registerStrings(workTodoStrings);
const workChatHost = make("section", "page");
workChatHost.hidden = true;
$("work-page").after(workChatHost);

/** What a chat function of this page draws, without the message list seeing it: with `sink` set, a row lands in a spare box. */
function caught(draw) {
	const box = sink = make("div");
	try {
		return draw() ?? box.firstElementChild;
	} finally {
		sink = null;
	}
}
const workChat = mountWorkChat(workChatHost, {
	t, send, fetch: (path, init) => fetch(path, init), id: () => crypto.randomUUID(), now: () => Date.now(),
	names: () => ({ user: nickname, main: agentName }),
	stateLabel: (state) => STATE_LABELS[state] ?? state,
	draw: {
		row: (spec) => caught(() => messageRow(spec)),
		text: textBlock,
		retext: renderMessage,
		// imageStrip scrolls the message list when a picture has loaded. A copy of the picture does not.
		pictures(names) {
			const strip = imageStrip(names);
			for (const picture of strip.querySelectorAll("img")) picture.replaceWith(picture.cloneNode());
			return strip;
		},
		// renderProgress keeps a line by its item, to write to it again. The view keeps its own lines, so this one is forgotten at once.
		tool: (line) => caught(() => {
			renderProgress({ data: { ...line, itemId: line } });
			progressEls.delete(line);
		}),
		note: (text, error) => caught(() => systemLine(text, error)),
		arrange(parts) {
			markDays(parts.flat().filter((row) => row.matches(".msg[data-at]")), new Date(), uiLocale(), t);
			for (const rows of parts) groupReplies(rows, answeredMark);
		},
	},
	questions: (workId) => sortedDecisions(inbox.state).filter((decision) => decision.workId === workId && !decision.security && !isArtifactReview(decision)).map(({ id, createdAt }) => ({ id, at: createdAt })).reverse(),
	question(id) {
		const card = make("div", "approval");
		renderCardBody(card, decisionById(inbox.state, id));
		return card;
	},
	upload: uploadImage, held: showHeldCard, clearSlot: dismissWorkSlot,
	back: leaveWorkChat,
	details: (id) => side.work.select(id),
});
// The cards of its questions follow their decisions as the cards of the message list do.
const syncListCards = syncCard, drawInboxList = renderInboxList;
syncCard = (decision, except = null) => {
	syncListCards(decision, except);
	const card = workChatHost.querySelector(`.approval[data-decision-id="${CSS.escape(decision.id)}"]`);
	if (card && card !== except) renderCardBody(card, decision);
};
renderInboxList = () => {
	drawInboxList();
	workChat.questions();
};
/** The work whose conversation shows, or null. */
let workShown = null;

function openWorkChat(id) {
	const phone = matchMedia(`(max-width: ${PHONE}px)`).matches;
	if (pages.at !== "work") openWork();
	// On a phone the conversation is a step of its own in the history, behind the one of the Work screen.
	if (workChatHost.hidden && phone) history.pushState({ page: "work", workChat: true }, "");
	workChatHost.hidden = false;
	// Not only out of reach: the drawing has layers of its own, which would show over the conversation. Hidden, it also stands still.
	$("work-page").hidden = true;
	els.app.classList.add("work-talk");
	workShown = id;
	// Beside the conversation stands the detail of the same work. On a phone it is a layer, which the conversation has a button for.
	if (!phone) side.work.select(id);
	workChat.open(id);
}

function hideWorkChat() {
	if (workChatHost.hidden) return;
	workChat.close();
	workShown = null;
	workChatHost.hidden = true;
	$("work-page").hidden = false;
	els.app.classList.remove("work-talk");
	if (pages.at === "work") $("work-page-title").focus();
}
window.addEventListener("popstate", () => { if (!history.state?.workChat) hideWorkChat(); });

function leaveWorkChat() {
	if (history.state?.workChat) history.back();
	else hideWorkChat();
}
// A work that left the board, by a press here or on another screen, takes its conversation with it: the detail beside it is of another work then.
const drawWorkStatus = renderWorkStatusAll;
renderWorkStatusAll = () => {
	drawWorkStatus();
	const { mode, slots } = boardView();
	if (workShown !== null && mode !== "unavailable" && !slots.some((row) => row?.id === workShown)) leaveWorkChat();
};

/** What the detail of a work shows of its conversation: only for the work whose conversation is on screen. */
const workTalk = {
	controls: (id) => (id === workShown ? workChat.controls : null),
	events: (id) => (id === workShown ? workChat.events() : []),
};
let workTodo = null;
const workTodoPane = {
	label: () => t("worktodo.tab"),
	mount(host, workId) {
		workTodo = mountWorkTodo(host, { t, send });
		workTodo.open(workId);
	},
	leave() {
		workTodo.close();
		workTodo = null;
	},
};
onLanguageChange(() => {
	workChat.language();
	workTodo?.language();
	labelWorkInfo();
});
applyWaits.add((frame) => {
	if (frame.type === "state.snapshot") {
		// Every card then opens the conversation of its work, and the tour says so.
		const offered = frame.data.workChat === true;
		statusParts.onTalk = offered ? openWorkChat : undefined;
		statusParts.region.toggleAttribute("data-talk", offered);
		renderWorkStatusAll();
		side.work.talk(offered ? workTalk : null);
		side.work.offer(frame.data.workTodo === true ? workTodoPane : null);
	}
	workChat.frame(frame);
	workTodo?.frame(frame);
});
