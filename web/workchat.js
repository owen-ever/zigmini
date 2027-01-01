// The view of one work's own conversation: a header, the rows of the conversation, the questions that wait for an answer, the composer and
// the two stops. It fills the element it is given and owns nothing outside it. What a conversation holds and what may be offered now is
// decided in web/workchat-state.js. A chat row, a tool line, a picture strip and a question card are drawn by the page's own functions,
// which the page hands in: this file has no Markdown, card or upload code of its own, and a redesign only moves where it is mounted.
// web/app.js takes it in on the Work screen, where the gateway offers it (src/work-chat-lock.ts).
import { renderAgentAvatar } from "./profile.js";
import { createFollow } from "./follow.js";
import { placeRows, rowsOf, sameDay } from "./rows.js";
import { createWorkChat } from "./workchat-state.js";

const MAX_PICTURES = 4;
const PICTURE_TYPES = /^image\/(png|jpeg|gif|webp)$/;
/** As in the main chat: how near its end the list follows new rows again, and how near its start it asks for older ones. */
const AT_END_PX = 40, NEAR_START_PX = 400;
const REQUEST_MS = 30_000;
/** The tone of the dot beside a state. A state that is not here has none. */
const TONES = { running: "ok", waiting: "wait", waiting_input: "warn", unresponsive: "warn", broken: "danger", failed: "danger" };

/** A time cut to its minute: two times that show the same are equal. */
const minuteOf = (at) => new Date(at).setSeconds(0, 0);

export function mountWorkChat(element, page) {
	const doc = element.ownerDocument;
	const { t, draw } = page;
	const chat = createWorkChat({ id: page.id, now: page.now });
	/** The parts whose text is the same for every work; label() writes them, again when the language changes. */
	const fixed = [];
	const part = (tag, className, ...children) => {
		const node = doc.createElement(tag);
		node.className = className;
		node.append(...children);
		return node;
	};
	const said = (node, key, attribute = null) => {
		fixed.push({ node, key, attribute });
		return node;
	};
	/** Writes a text only when it changed: a status is read out again for every write, and a selection in it is lost. */
	const worded = (node, text) => {
		if (node.textContent !== text) node.textContent = text;
		return node;
	};
	/** A button with the page's own face: "glass", and with it "main" for the way on and "stop" for the answer that ends something. */
	const button = (className, press) => {
		const node = part("button", `${className.includes("wc-bare") || className.includes("wc-result") ? "" : "wc-btn glass "}${className}`.trimEnd());
		node.type = "button";
		node.addEventListener("click", press);
		return node;
	};

	/** An icon of the page (its web/icons.css). It never carries meaning alone. */
	const icon = (name) => {
		const node = part("i", "i");
		node.setAttribute("style", `--i: var(--i-${name})`);
		node.setAttribute("aria-hidden", "true");
		return node;
	};
	/** The turning mark of something that is being done. */
	const spinner = () => {
		const node = icon("loader");
		node.classList.add("wc-turning");
		return node;
	};
	/** Puts an icon and its words into a button. */
	const pictured = (node, name, key) => {
		node.append(icon(name), said(part("span", ""), key));
		return node;
	};

	let openId = null;
	/** The question before the whole work is stopped is open. */
	let asking = false;
	/** Whether the input method has a syllable in the field that is not finished. */
	let composing = false;
	/** What just went wrong, said in one line under the composer. */
	let notice = "";
	/** What is drawn, by the id of the row, and the answer that is being written. */
	const rows = new Map(), locals = new Map();
	/** The questions of the work that wait, oldest first, as the page last said them. */
	let asked = [];
	let live = null;
	/** Whether the lines of the steps show, and the answers with a step right behind them, shown or not. */
	let steps = true, onTheWay = new Set();
	/** Counts the rows that were drawn and taken away, and what it was, with those answers, whether one is being written and the day, when the rows were last arranged. */
	let drawings = 0, arranged = "";
	/** Why a picture of a text did not upload, by the id of the text. */
	const uploads = new Map();

	const title = part("h2", "wc-title");
	title.tabIndex = -1;
	const stateWord = part("span", "wc-state-word"), stateNote = part("span", "wc-state-note");
	const state = part("p", "wc-state", part("span", "wc-dot"), stateWord, stateNote);
	state.setAttribute("role", "status");
	const stopWork = pictured(button("wc-danger", () => askStop(true)), "circle-x", "workchat.stopWork");
	const clearSlot = pictured(button("", async () => {
		const id = chat.view().work.id;
		clearSlot.disabled = true;
		try {
			// An emptied slot closes the view: the work left the board.
			const emptied = await page.clearSlot(id);
			if (openId === id) notice = emptied === false ? t("workchat.clearSlot.failed") : "";
		} finally {
			clearSlot.disabled = false;
			render();
		}
	}), "eraser", "workchat.clearSlot");
	// The harmless choice is first and takes the focus, as in the inbox's question before a delete.
	const keep = said(button("", () => askStop(false)), "workchat.stopWork.keep");
	const stopQuestion = said(part("div", "wc-confirm closed", said(part("p", "wc-confirm-text"), "workchat.stopWork.ask"),
		part("div", "wc-actions", keep, said(button("stop", () => { void stop("work"); askStop(false); }), "workchat.stopWork"))), "workchat.stopWork", "aria-label");
	stopQuestion.setAttribute("role", "group");
	// What ends a work stands with the facts of the work: the page puts this element into its detail. A page that draws the detail again
	// finds the control that had the focus by its name.
	const controls = part("div", "workchat wc-controls", stopWork, clearSlot, stopQuestion);
	for (const [node, name] of [[stopWork, "stop-work"], [clearSlot, "clear-slot"], [keep, "stop-keep"], [stopQuestion.querySelector(".stop"), "stop-yes"]]) node.dataset.focus = name;
	const details = said(button("wc-bare wc-details", () => page.details(openId)), "workchat.details", "aria-label");
	details.append(icon("info"));
	const head = part("header", "wc-head", pictured(button("wc-bare wc-back", () => page.back()), "chevron-left", "workchat.back"), part("div", "wc-heading", title, state), details);

	const hint = part("p", "wc-hint");
	const rowsBox = part("div", ""), liveBox = part("div", ""), localBox = part("div", "");
	const list = part("div", "", hint, rowsBox, liveBox, localBox);
	const scroller = said(part("div", "wc-scroll", list), "workchat.log", "aria-label");
	scroller.setAttribute("role", "log");
	// A list that scrolls is reached with the keyboard too.
	scroller.tabIndex = 0;
	const jump = said(button("wc-jump", () => stick()), "workchat.new");

	const stopAnswer = pictured(button("", () => void stop("answer")), "square-fill", "workchat.stopAnswer");
	const answering = part("div", "wc-answering", spinner(), said(part("span", "wc-answering-text"), "workchat.answering"), stopAnswer);
	const lineText = part("span", ""), line = part("p", "wc-line", icon("info"), lineText);
	const tray = part("div", "wc-tray");
	const input = said(said(part("textarea", "wc-input"), "workchat.composer.placeholder", "placeholder"), "workchat.composer.label", "aria-label");
	input.rows = 1;
	const file = part("input", "");
	Object.assign(file, { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp", multiple: true, hidden: true });
	const reopen = said(button("", () => submit(true)), "workchat.reopen");
	const composer = part("div", "wc-composer", input, file, pictured(button("", () => file.click()), "image", "workchat.picture"),
		part("div", "wc-sends", reopen, pictured(button("wc-primary main", () => submit(false)), "arrow-up", "workchat.send")));
	const noticeLine = part("p", "wc-notice");
	noticeLine.setAttribute("role", "status");
	const foot = part("footer", "wc-foot", answering, line, tray, composer, noticeLine);

	function label() {
		for (const { node, key, attribute } of fixed) {
			if (attribute) node.setAttribute(attribute, t(key));
			else node.textContent = t(key);
		}
	}

	/** Whether the list follows its end, by the same rule as the main chat. */
	const follow = createFollow(scroller, AT_END_PX);

	function stick() {
		follow.pinned = true;
		follow.unread = false;
		follow.toEnd();
		jump.hidden = true;
	}

	/** A picture before the gateway has it, drawn as in the input of the page's own chat (web/style.css). */
	const thumb = (picture) => Object.assign(part("img", "attach-picture"), { src: picture.url, alt: t("workchat.picture.alt") });

	/** The part of a work's id that tells it from the others. */
	const shortId = (id) => id.slice(0, 8);
	/**
	 * A row that the work wrote: under its own name, always with the product's own picture. Neither is left where the page finds it, because
	 * the page gives main's name and picture to every agent row (".msg-name.bot", ".bot-avatar") when the user changes them.
	 */
	function workRow(at) {
		const body = draw.row({ who: t("workchat.speaker", { id: shortId(openId) }), bot: true, ts: at }), row = body.parentElement;
		const avatar = row.querySelector(".bot-avatar");
		avatar.className = "avatar wc-avatar";
		renderAgentAvatar(avatar, null);
		row.querySelector(".msg-name").className = "msg-name";
		return body;
	}

	function userRow(row) {
		const body = draw.row({ who: page.names().user, bot: false, ts: row.at, tag: "workchat.tag.direct" });
		// A text of this page has its pictures as files still; a row of the gateway has their names.
		if (row.local && row.images.length > 0) body.append(part("div", "wc-pictures", ...row.images.map(thumb)));
		else if (!row.local && row.images?.length) body.append(draw.pictures(row.images));
		if (row.text) draw.ownText(body, row.text);
		if (row.delivery !== "failed") {
			body.querySelector(".msg-head").append(worded(part("span", "wc-delivery"), t(`workchat.delivery.${row.delivery}`)));
			return body.parentElement;
		}
		const again = worded(button("", () => {
			uploads.delete(row.id);
			void post(chat.retry(row.id));
			leaveRow();
		}), t("workchat.retry"));
		const remove = worded(button("", () => {
			uploads.delete(row.id);
			chat.discard(row.id);
			leaveRow();
		}), t("workchat.remove"));
		// A text the security check holds goes out from its card, so it is not sent a second time from here.
		body.append(worded(part("p", "wc-failed"), uploads.get(row.id) ?? t(`workchat.failed.${row.failure}`)), part("div", "wc-row-actions", ...(row.failure === "held" ? [remove] : [again, remove])));
		return body.parentElement;
	}

	/** The pressed button goes away with its row, so the focus returns to the text field. */
	function leaveRow() {
		render();
		input.focus();
	}

	function messageRow(body, text) {
		draw.text(body, text);
		return body.parentElement;
	}

	/** One line, with what came out short at its end. A press shows all of it, as long as the main chat shows it. */
	function toolRow({ name, status, summary, output, lines }) {
		const line = draw.tool({ kind: name, status, summary, output }), all = line.querySelector(".progress-output");
		if (status === "inProgress") line.querySelector(".i")?.replaceWith(spinner());
		if (!all) return line;
		const [first, ...more] = output.trim().split("\n");
		all.classList.add("closed");
		const result = worded(button("wc-result", () => {
			all.classList.toggle("closed");
			result.setAttribute("aria-expanded", String(!all.classList.contains("closed")));
		}), more.length > 0 ? t("workchat.tool.more", { first, count: (lines ?? more.length + 1) - 1 }) : first);
		result.setAttribute("aria-expanded", "false");
		line.insertBefore(result, all);
		return line;
	}

	/** A line that is no message stands in the middle, with a sign. */
	function noteRow(text, error) {
		const line = draw.note(text, error);
		line.classList.add("wc-note");
		line.append(icon("info"));
		return line;
	}

	/**
	 * What the list shows: the rows of the gateway, without the steps while they are hidden, the questions that wait where they were asked, and a name
	 * above every step or question that starts a reply. A work often begins with a step and says something only after it. A question card has no
	 * heading of its own, so one that was asked in another minute than the name above it says has a name above it too (web/rows.js).
	 */
	function placed(server) {
		// The card of a question says all that its step says.
		const all = server.filter((row) => asked.length === 0 || row.type !== "tool" || row.status !== "inProgress" || !row.name.endsWith("ask_user_question"));
		for (const { id, at } of asked) all.splice(all.findLastIndex((row) => Date.parse(row.at) <= Date.parse(at)) + 1, 0, { id: `question:${id}`, at, type: "question", question: id });
		onTheWay = new Set(all.filter((row, at) => row.type === "answer" && !row.ends && all[at + 1]?.type === "tool" && sameDay(row.at, all[at + 1].at)).map((row) => row.id));
		const shown = steps ? all : all.filter((row) => row.type !== "tool");
		// The time in the newest name. What the work says has one in every new minute, so its own time is the one above the next row.
		let named;
		return shown.flatMap((row, at) => {
			const before = shown[at - 1];
			const starts = row.type === "tool" || row.type === "question";
			const goesOn = (before?.type === "tool" || before?.type === "question" || (before?.type === "answer" && !before.ends)) && sameDay(before.at, row.at);
			const again = row.type === "question" && minuteOf(row.at) !== minuteOf(named);
			if (!goesOn || row.type !== "tool") named = row.at;
			return !starts || (goesOn && !again) ? [row] : [{ id: `${row.id}:head`, at: row.at, type: "head" }, row];
		});
	}

	function drawRow(row) {
		drawings++;
		const el = rowOf(row);
		el.dataset.at = row.at;
		return el;
	}

	function rowOf(row) {
		switch (row.type) {
			case "user": return userRow(row);
			case "instruction": return messageRow(draw.row({ who: page.names().main, bot: true, ts: row.at, tag: "workchat.tag.instruction" }), row.text);
			case "answer": return messageRow(workRow(row.at), row.text);
			case "head": {
				const el = workRow(row.at).parentElement;
				el.classList.add("wc-named");
				return el;
			}
			case "question": return part("div", "wc-question", page.question(row.question));
			case "tool": return toolRow(row);
			case "note": return noteRow(row.note === "error" && row.text ? t("workchat.note.errorText", { text: row.text }) : t(`workchat.note.${row.note}`), row.note === "error");
			default: throw new Error(`work_chat_row:${row.type}`);
		}
	}

	/**
	 * Brings a box to the given items with the fewest changes. An item whose mark is the same keeps its element, so nothing in it loses its
	 * focus, its selection or its place. `gone` is told of an item that is no longer there.
	 */
	function settle(box, known, items, { key, mark, draw: drawOne, gone }) {
		const keys = new Set(items.map(key));
		for (const [id, entry] of known) {
			if (keys.has(id)) continue;
			entry.el.remove();
			known.delete(id);
			drawings++;
			gone?.(entry.item);
		}
		placeRows(box, items.map((item) => {
			let entry = known.get(key(item));
			if (entry?.mark !== mark(item)) {
				entry?.el.remove();
				entry = { el: drawOne(item), mark: mark(item), item };
				known.set(key(item), entry);
			}
			return entry.el;
		}));
	}

	function drawLive(now) {
		if (now?.itemId !== live?.itemId) {
			live?.row.remove();
			live = null;
			drawings++;
			if (!now) return;
			const body = workRow(now.at);
			live = { itemId: now.itemId, row: body.parentElement, text: draw.text(body, now.text, true), shown: now.text };
			liveBox.append(live.row);
		} else if (now && now.text !== live.shown) {
			draw.retext(live.text, now.text);
			live.shown = now.text;
		}
	}

	const busy = spinner();
	busy.classList.add("wc-busy");

	/**
	 * The days and the replies, as in the main chat: the rows the work wrote one after the other stand under one name, which carries the
	 * mark that the reply is answered, or the turning mark while the work is still writing it.
	 */
	function arrange(server, writing) {
		const now = `${drawings} ${onTheWay.size} ${writing} ${new Date(page.now()).toDateString()}`;
		if (now === arranged) return;
		arranged = now;
		server.forEach((row) => {
			if (row.type !== "answer") return;
			const { el } = rows.get(row.id);
			if (row.ends) el.dataset.answered = "";
			else delete el.dataset.answered;
			// What it says on the way to its answer looks as in the main chat.
			el.classList.toggle("precomment", onTheWay.has(row.id));
		});
		busy.remove();
		// A reply goes to the answer that ended the turn. An instruction of main is no part of what the work wrote around it, though both stand
		// on the same side.
		const parts = [[]];
		server.forEach(({ id, type, ends }) => {
			const row = rows.get(id).el;
			if (type === "instruction") parts.push([row], []);
			else parts.at(-1).push(row);
			if (ends) parts.push([]);
		});
		parts.at(-1).push(...rowsOf(liveBox), ...rowsOf(localBox));
		draw.arrange(parts.filter((part) => part.length > 0));
		if (!writing) return;
		const last = parts.at(-1), own = last.findLastIndex((row) => row.querySelector(".wc-avatar") !== null && !row.classList.contains("follow"));
		// Behind the user's newest text, or main's, the work has written nothing yet.
		if (own >= 0 && last.slice(own + 1).every((row) => row.classList.contains("follow"))) last[own].querySelector(".msg-head").append(busy);
	}

	/** Draws what the state says. `arrived`: a frame of the gateway made the change, so a list that does not follow its end has something new. */
	function render(arrived = false) {
		const view = chat.view(), { work, offers } = view;
		const height = scroller.scrollHeight;
		worded(title, work?.title ?? "");
		state.hidden = work === null;
		if (work) {
			worded(stateWord, page.stateLabel(work));
			worded(stateNote, work.stateNote ?? "");
			state.setAttribute("data-tone", TONES[work.state] ?? "");
		}
		stopWork.hidden = work?.ended ?? true;
		stopWork.disabled = !offers.stopWork;
		clearSlot.hidden = !offers.clearSlot;
		asking &&= offers.stopWork;
		stopQuestion.classList.toggle("closed", !asking);

		const quiet = work === null ? "workchat.loading" : view.rows.length === 0 && view.live === null ? "workchat.empty" : null;
		hint.hidden = quiet === null;
		if (quiet) worded(hint, t(quiet));
		asked = openId === null ? [] : page.questions(openId);
		const server = placed(view.rows.filter((row) => !row.local));
		// The rows of the view itself are made anew each time and say the same as long as they are there. The page keeps a card current.
		settle(rowsBox, rows, server, { key: (row) => row.id, mark: (row) => (row.type === "head" || row.type === "question" ? row.at : row), draw: drawRow });
		drawLive(view.live);
		settle(localBox, locals, view.rows.filter((row) => row.local), {
			key: (row) => row.id, mark: (row) => `${row.delivery} ${row.failure} ${uploads.get(row.id) ?? ""}`, draw: drawRow,
			// The text was taken or removed while its work is open: its pictures are not shown from their files again.
			gone: (row) => row.images.forEach((picture) => URL.revokeObjectURL(picture.url)),
		});

		foot.hidden = work === null;
		answering.hidden = !view.answering;
		stopAnswer.disabled = !offers.stopAnswer;
		const why = offers.write ? (work.ended ? "workchat.ended" : null) : work?.refusal ? `workchat.readonly.${work.refusal}` : null;
		line.hidden = why === null;
		if (why) worded(lineText, t(why));
		composer.hidden = tray.hidden = !offers.write;
		reopen.hidden = !offers.reopen;
		worded(noticeLine, notice);
		arrange(server, view.answering);

		if (follow.pinned) stick();
		else if (arrived && scroller.scrollHeight > height) follow.unread = true;
		jump.hidden = follow.pinned || !follow.unread;
	}

	/** Takes everything of a work off the list without a word to the state: its texts on their way stay what they are. */
	function forgetDrawn() {
		for (const known of [rows, locals]) known.clear();
		for (const box of [rowsBox, liveBox, localBox]) box.replaceChildren();
		live = null;
	}

	function drawTray() {
		tray.replaceChildren(...chat.draft().images.map((picture) => {
			const remove = worded(button("wc-bare", () => {
				URL.revokeObjectURL(picture.url);
				chat.setDraft({ images: chat.draft().images.filter((other) => other !== picture) });
				drawTray();
				input.focus();
			}), "×");
			remove.setAttribute("aria-label", t("workchat.picture.remove"));
			return part("div", "attach-thumb", thumb(picture), remove);
		}));
	}

	function addPictures(files) {
		if (!chat.view().offers.write) return;
		const pictures = [...files].filter((picture) => PICTURE_TYPES.test(picture.type));
		const others = [...files].filter((other) => !pictures.includes(other));
		const wrongType = others.length > 0 && !page.refuseFiles(composer, others);
		const room = MAX_PICTURES - chat.draft().images.length;
		notice = wrongType ? t("workchat.picture.types") : pictures.length > room ? t("workchat.picture.max", { max: MAX_PICTURES }) : "";
		chat.setDraft({ images: [...chat.draft().images, ...pictures.slice(0, room).map((picture) => ({ file: picture, url: URL.createObjectURL(picture) }))] });
		drawTray();
		render();
		input.focus();
	}

	/** A request to the gateway. `status` is null when no answer came that can be read, a timeout included. */
	async function call(path, body) {
		try {
			const answer = await page.fetch(path, {
				cache: "no-store", signal: AbortSignal.timeout(REQUEST_MS),
				...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
			});
			return { status: answer.status, body: await answer.json() };
		} catch {
			return { status: null, body: null };
		}
	}

	/** Uploads the pictures that have no name yet, posts the text and tells the state what became of it. */
	async function post(message) {
		const { id, workId, text, images, reopen: again } = message;
		try {
			for (const picture of images) picture.name ??= await page.upload(picture.file);
		} catch (error) {
			uploads.set(id, t("workchat.failed.picture", { error: error instanceof Error ? error.message : String(error) }));
			chat.answered(id, null);
			render();
			return;
		}
		const { status, body } = await call(`/api/works/${encodeURIComponent(workId)}/chat/messages`,
			{ id, text, ...(images.length > 0 ? { images: images.map((picture) => picture.name) } : {}), ...(again ? { reopen: true } : {}) });
		chat.answered(id, status, body);
		// The security check keeps the text: the page shows the card on which the user decides.
		if (status === 422 && body?.held) page.held(body.held);
		render();
	}

	/** `again`: the text goes to an ended work as a new task. Without it the work answers and stays ended. */
	function submit(again) {
		// A press that leaves the focus in the field leaves a syllable being composed as well, and the input method would write it into the
		// emptied field. Without the focus the composition ends, with all that is seen in the field.
		if (composing) {
			input.blur();
			input.focus({ preventScroll: true });
		}
		chat.setDraft({ text: input.value, reopen: again });
		const message = chat.send();
		if (!message) return;
		input.value = "";
		input.style.height = "";
		notice = "";
		follow.pinned = true;
		drawTray();
		render();
		void post(message);
	}

	async function stop(what) {
		const workId = openId, request = chat.stop(what);
		if (!request) return;
		notice = "";
		render();
		const { status } = await call(`/api/works/${encodeURIComponent(workId)}/chat/stop`, request);
		chat.stopAnswered(request.id, status);
		// 409: there was nothing left to stop, which the next frame of the work shows.
		if (openId === workId && status !== 200 && status !== 409) notice = t("workchat.stop.failed");
		render();
	}

	function askStop(open) {
		asking = open;
		render();
		// The stop button is dimmed once the stop is on its way, and a dimmed button takes no focus.
		(asking ? keep : stopWork.disabled ? title : stopWork).focus();
	}

	async function loadOlder() {
		const request = chat.older();
		if (!request) return;
		const { status, body } = await call(`/api/works/${encodeURIComponent(request.workId)}/chat?before=${encodeURIComponent(request.before)}`);
		const height = scroller.scrollHeight, top = scroller.scrollTop;
		chat.olderAnswered(request, status === 200 ? body : null);
		render();
		// The rows came in above: what is being read stays where it is on the screen.
		if (!follow.pinned) follow.place(top + scroller.scrollHeight - height);
		// A request that failed is not asked again by itself: the next scroll towards the start asks.
		if (status !== 200) return;
		// A page of steps that are hidden moves nothing, so no scroll would ask for the next one.
		if (scroller.scrollHeight === height) void loadOlder();
		else fill();
	}

	/** Keeps asking for older rows while the list is too short to scroll. */
	function fill() {
		if (scroller.scrollHeight <= scroller.clientHeight + AT_END_PX) void loadOlder();
	}

	scroller.addEventListener("scroll", () => {
		if (follow.pinned) follow.unread = false;
		jump.hidden = follow.pinned || !follow.unread;
		if (scroller.scrollTop < NEAR_START_PX) void loadOlder();
	});
	// A picture that loads and a window that changes its size move the end of the list without a frame of the gateway.
	const Resizes = doc.defaultView?.ResizeObserver;
	if (Resizes) {
		const resizes = new Resizes(() => { if (follow.pinned) stick(); });
		resizes.observe(scroller);
		resizes.observe(list);
	}
	input.addEventListener("keydown", (event) => {
		// The keys of the main chat: Enter sends, Shift+Enter is a new line, and the Enter that ends a syllable being composed sends nothing.
		if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
		event.preventDefault();
		submit(false);
	});
	input.addEventListener("compositionstart", () => { composing = true; });
	input.addEventListener("compositionend", () => { composing = false; });
	input.addEventListener("input", () => {
		chat.setDraft({ text: input.value });
		// The style sheet sets how high the field may grow.
		input.style.height = "auto";
		input.style.height = `${input.scrollHeight}px`;
	});
	input.addEventListener("paste", (event) => {
		const files = [...(event.clipboardData?.files ?? [])];
		if (files.length === 0) return;
		event.preventDefault();
		addPictures(files);
	});
	file.addEventListener("change", () => {
		addPictures(file.files);
		file.value = "";
	});
	element.addEventListener("dragover", (event) => {
		if ([...event.dataTransfer.types].includes("Files")) event.preventDefault();
	});
	element.addEventListener("drop", (event) => {
		if (event.dataTransfer.files.length === 0) return;
		event.preventDefault();
		addPictures(event.dataTransfer.files);
	});
	element.addEventListener("keydown", (event) => {
		if (event.key !== "Escape" || event.isComposing) return;
		event.preventDefault();
		// The open question is the topmost thing, so Escape closes it first.
		if (asking) askStop(false);
		else page.back();
	});

	controls.addEventListener("keydown", (event) => {
		if (event.key !== "Escape" || event.isComposing || !asking) return;
		// The page's detail closes with this key too: the open question goes first, and alone.
		event.preventDefault();
		event.stopPropagation();
		askStop(false);
	});

	element.classList.add("workchat");
	element.replaceChildren(head, part("div", "wc-body", scroller, jump), foot);
	label();
	render();

	return {
		controls,
		/** What happened last in the conversation: the user's newest text, or the answer to it once the work is over, and the end of the work. */
		events() {
			const { rows: all, work } = chat.view(), found = [];
			const at = all.findLastIndex((row) => row.type === "user");
			const answer = work?.ended && at >= 0 ? all.slice(at + 1).find((row) => row.type === "answer") : undefined;
			if (answer) found.push({ at: answer.at, text: t("workchat.event.answered") });
			else if (at >= 0) found.push({ at: all[at].at, text: t("workchat.event.direct") });
			if (asked.length > 0) found.push({ at: asked.at(-1).at, text: t("workchat.event.asked") });
			if (work?.ended) found.push({ at: work.updatedAt, text: t(`workchat.event.${work.state}`) });
			return found;
		},
		open(workId) {
			if (openId !== workId) {
				if (openId !== null) page.send(chat.close());
				forgetDrawn();
			}
			openId = workId;
			[follow.pinned, asking, notice] = [true, false, ""];
			page.send(chat.open(workId));
			input.value = chat.draft().text;
			drawTray();
			render();
			title.focus();
		},
		close() {
			if (openId === null) return;
			page.send(chat.close());
			openId = null;
			forgetDrawn();
			render();
		},
		frame(frame) {
			// The first frame of a connection: the gateway does not know yet which work this socket shows.
			if (frame.type === "state.snapshot") {
				if (openId !== null) page.send(chat.open(openId));
			} else if (chat.accept(frame)) {
				render(true);
				fill();
			}
		},
		questions: () => render(true),
		steps(shown) {
			if (shown === steps) return;
			steps = shown;
			follow.keep([rowsBox, liveBox, localBox].flatMap(rowsOf), () => render());
			fill();
		},
		/** The user comes back to the page: "Today" may be yesterday by now. */
		days: () => render(),
		language() {
			forgetDrawn();
			label();
			drawTray();
			render();
		},
	};
}
