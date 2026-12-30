// The conversation of the one work that is open in its detail: its rows, the answer that is being written, the texts on their way, and
// what the view may offer now. The gateway's frames and answers go in, view() says what to draw. Drafts and unanswered texts are kept
// per work, everything else belongs to the open work only.
// No DOM, socket, request or clock of its own: the page passes in its ids and time, sends what the functions return, and reports
// the answer of every request, a timeout included.

const NO_DRAFT = Object.freeze({ text: "", images: Object.freeze([]), reopen: false });

/** Why the gateway did not take a text. `status` is null when no answer came. */
function failureOf(status, body) {
	if (status === null) return "network";
	if (status === 422) return "held";
	return body?.error === "folder_missing" ? "folder_missing" : "error";
}

export function createWorkChat(page) {
	const drafts = new Map();
	// Texts without their server row, which says the id of the text it is (messageId).
	let messages = [];
	let workId, work, rows, live, before, asked, early, stopping;
	/**
	 * When each answer began that this page saw being written, by the gateway's clock. Its finished row has the time of its end; it keeps the
	 * time it began with, so nothing over it changes when it is done, as in the main chat.
	 */
	const began = new Map();
	reset(null);

	function reset(id) {
		workId = id;
		work = null;
		rows = [];
		live = null;
		began.clear();
		before = null;
		/** The request for older rows that has no answer yet. */
		asked = null;
		/** The rows that came since the open and before its page; null once the page is there. */
		early = null;
		stopping = null;
	}

	const finished = (itemId) => rows.some((row) => row.type === "answer" && row.itemId === itemId);

	/** The gateway has these texts: its rows stand for them, whatever this page knew of their way. */
	function leave(taken) {
		const ids = new Set(taken.map((row) => row.messageId));
		messages = messages.filter((m) => !ids.has(m.id));
	}

	const timed = (row) => (row.type === "answer" && began.has(row.itemId) ? { ...row, at: began.get(row.itemId) } : row);

	/** The answer that is being written, in a frame of the time `ts`. */
	function write(itemId, text, ts) {
		if (!began.has(itemId)) began.set(itemId, ts);
		live = { itemId, text, at: began.get(itemId) };
	}

	function put(row) {
		if (row.type === "answer" && row.itemId === live?.itemId) live = null;
		leave([row]);
		const known = rows.findIndex((r) => r.id === row.id);
		if (known >= 0) {
			rows[known] = timed(row);
			return;
		}
		// A new row nearly always goes to the end, so the search starts there. It goes by the row's own time: a text the user sent while the
		// answer was written stays above it.
		const at = Date.parse(row.at);
		rows.splice(rows.findLastIndex((r) => Date.parse(r.at) <= at) + 1, 0, timed(row));
	}

	function setWork(next) {
		work = next;
		if (stopping && (stopping.what === "answer" ? !work.answering : work.ended)) stopping = null;
	}

	function setPage(data, ts) {
		rows = data.rows.map(timed);
		before = data.before;
		asked = null;
		leave(rows);
		live = null;
		if (data.live) write(data.live.itemId, data.live.text, ts);
		// Every change is also sent as a row, so a row that overtook the page is at least as new as the page's copy of it.
		for (const row of early ?? []) put(row);
		early = null;
		if (live && finished(live.itemId)) live = null;
		// The page is the whole truth after a missed frame: a stop that was taken and changed nothing may be asked for again.
		if (stopping?.taken) stopping = null;
		setWork(data.work);
	}

	const own = () => messages.filter((m) => m.workId === workId);
	const request = ({ id, workId, text, images, reopen }) => ({ id, workId, text, images, reopen });

	/** The rows and behind them the texts without a server row. */
	const drawn = () => [...rows, ...own().map(({ id, at, text, images, delivery, failure }) =>
		({ id, at, type: "user", local: true, text, images, delivery: failure === null ? delivery : "failed", failure }))];

	// The engine's turn stays open while its question waits for the user, and nothing is written then.
	const answering = () => work !== null && work.answering && (work.state !== "waiting_input" || live !== null);

	function offers() {
		return {
			write: work?.canWrite ?? false,
			whyNot: work === null ? "loading" : work.refusal,
			stopAnswer: answering() && stopping === null,
			// It goes further than a stop of the answer, so it stays offered while that one is on its way.
			stopWork: work !== null && !work.ended && stopping?.what !== "work",
			reopen: work !== null && work.ended && work.canWrite,
			clearSlot: work?.clearable ?? false,
		};
	}

	const draft = () => drafts.get(workId) ?? NO_DRAFT;

	return {
		/** The frame to send, now and again after every reconnect; what is on screen then stays until the new page is there. */
		open(id) {
			if (id !== workId) reset(id);
			early = [];
			return { type: "work.chat.open", data: { workId } };
		},
		/** The frame to send when the view of the open work goes away, also before another work opens. */
		close() {
			const frame = { type: "work.chat.close", data: { workId } };
			reset(null);
			return frame;
		},
		/** Any frame of the socket; true when it changed what view() says. */
		accept(frame) {
			if (frame.conv !== `work:${workId}`) return false;
			switch (frame.type) {
				case "work.chat.page":
					setPage(frame.data, frame.ts);
					return true;
				case "work.chat.row":
					early?.push(frame.data.row);
					put(frame.data.row);
					return true;
				case "work.chat.delta": {
					const { itemId, delta } = frame.data;
					if (finished(itemId)) return false;
					write(itemId, live?.itemId === itemId ? live.text + delta : delta, frame.ts);
					return true;
				}
				case "work.chat.work":
					setWork(frame.data.work);
					return true;
				default:
					return false;
			}
		},
		/** The request for the rows before the first one, or null when there are none or one is on its way. */
		older() {
			if (before === null || asked) return null;
			asked = { workId, before };
			return asked;
		},
		/** The answer of an older() request, null when it failed. One that a new page or another work overtook is dropped. */
		olderAnswered(of, answer) {
			if (of !== asked) return;
			asked = null;
			if (!answer) return;
			const known = new Set(rows.map((row) => row.id));
			rows = [...answer.rows.filter((row) => !known.has(row.id)), ...rows];
			before = answer.before;
		},
		draft,
		setDraft(change) {
			drafts.set(workId, { ...draft(), ...change });
		},
		/** Turns the draft into a message and returns what to post, or null when it is empty or the work cannot be written to. */
		send() {
			const { text, images, reopen } = draft();
			if (!offers().write || (!text.trim() && images.length === 0)) return null;
			const message = {
				id: page.id(), workId, at: new Date(page.now()).toISOString(), text, images, reopen: reopen && work.ended,
				delivery: "sending", failure: null,
			};
			messages.push(message);
			drafts.delete(workId);
			return request(message);
		},
		/** The answer to a posted message, whichever work is open now. */
		answered(id, status, body) {
			const message = messages.find((m) => m.id === id);
			// Its row overtook the answer.
			if (!message) return;
			if (status === 200) message.delivery = body.delivery;
			else message.failure = failureOf(status, body);
		},
		/** The user's own "send again" of a failed message: the same id, which the gateway stores only once. */
		retry(id) {
			const message = messages.find((m) => m.id === id);
			message.failure = null;
			return request(message);
		},
		/** Takes a failed message off the screen. */
		discard(id) {
			messages = messages.filter((m) => m.id !== id);
		},
		/** What to post to stop the answer or the whole work, or null when that is not offered, for example on a second click. */
		stop(what) {
			const now = offers();
			if (!(what === "answer" ? now.stopAnswer : now.stopWork)) return null;
			stopping = { id: page.id(), what, taken: false };
			return { id: stopping.id, what };
		},
		/** The answer to a stop. One that was taken stays on its way until the work says that it is over. */
		stopAnswered(id, status) {
			if (stopping?.id !== id) return;
			if (status === 200) stopping.taken = true;
			else stopping = null;
		},
		view: () => ({ work, rows: drawn(), live, answering: answering(), more: before !== null, loadingOlder: asked !== null, stopping: stopping?.what ?? null, offers: offers() }),
	};
}
