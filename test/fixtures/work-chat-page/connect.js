// How a page connects the view of a work's own conversation (web/workchat.js). The view ships closed and no shipped page loads it, so this
// text is not in web/: build.ts beside it adds it to the end of a copy of web/app.js. Every name that is not defined here is app.js's own.
// A page that takes the view in does these four things in its own code.
import { mountWorkChat } from "./workchat.js";
import workChatStrings from "./i18n/workchat.js";
import { workIdOf } from "./workid.js";
import { modelLabel, STATE_LABELS } from "./workstatus.js";

// 1. The view's texts and its style sheet come with it.
registerStrings(workChatStrings);
document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/workchat.css" }));
// Only on the page before the renewal: there a row brings its own sides, which the renewed page gives to the list. Not needed after it.
document.head.append(Object.assign(document.createElement("style"), { textContent: `.workchat { --wc-side: 16px; --wc-gutter: 16px; --wc-gutter-narrow: 16px; --wc-indent: 52px; --wc-indent-narrow: 0px; }
.workchat .msg { padding-inline: 0; } .workchat .system { padding-inline: 52px 0; }` }));

// 2. The view fills one element. Here it lies over the chat column, which stays underneath as it is: its place in the list and its draft.
const chatColumn = document.querySelector("main.chat");
const workChatHost = make("section");
workChatHost.hidden = true;
workChatHost.style.cssText = "position: absolute; inset: 0; z-index: 20";
chatColumn.style.position = "relative";
chatColumn.append(workChatHost);

// 3. The view draws no chat row itself: the page hands it the functions of its own chat. Those put a new row on the message list (out).
// With `sink` set, as for a waiting text (outboxRow), the row lands in a spare box and the message list never sees it.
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
	modelLabel,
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
	},
	// The questions of a work are the decisions of the inbox that carry its id, drawn by the card code of the chat.
	questions: (workId) => sortedDecisions(inbox.state).filter((decision) => decision.workId === workId && !decision.security && !isArtifactReview(decision)).map((decision) => decision.id).reverse(),
	question(id) {
		const card = make("div", "approval");
		renderCardBody(card, decisionById(inbox.state, id));
		return card;
	},
	copy: copyBlock, upload: uploadImage, held: showHeldCard, clearSlot: dismissWorkSlot, back: () => history.back(),
});
// The cards follow their decisions as the cards of the message list do: one is drawn again when its decision changes (syncCard), and
// the view looks which questions there are whenever the inbox list does (renderInboxList).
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
onLanguageChange(() => workChat.language());
// Every frame of the socket goes to the view, and applyWaits is the place of app.js that sees them all. The first frame of a connection
// says whether this gateway has the feature open.
let workChatOffered = false;
applyWaits.add((frame) => {
	if (frame.type === "state.snapshot") workChatOffered = frame.data.workChat === true;
	workChat.frame(frame);
});

// 4. A press on a work card opens its conversation. The capture step comes before the card's own press, which empties the slot of a
// finished work: the view has its own button for that. Back, the browser's or the view's, returns to the chat.
function showWorkChat(shown) {
	workChatHost.hidden = !shown;
	for (const part of chatColumn.children) part.inert = shown && part !== workChatHost;
}
for (const type of ["click", "keydown"]) {
	statusParts.graph.addEventListener(type, (event) => {
		const id = workChatOffered && (type === "click" || event.key === "Enter" || event.key === " ") ? workIdOf(event.target) : null;
		if (id === null) return;
		event.preventDefault();
		event.stopPropagation();
		if (workChatHost.hidden) {
			// The phone's status screen gives way, and its step in the history becomes the view's.
			const replaces = els.app.classList.contains("status-open");
			setStatusOpen(false, true);
			history[replaces ? "replaceState" : "pushState"]({ workChat: true }, "");
			showWorkChat(true);
		}
		workChat.open(id);
	}, true);
}
window.addEventListener("popstate", () => {
	if (workChatHost.hidden) return;
	workChat.close();
	showWorkChat(false);
	$("toggle-status").focus();
});
