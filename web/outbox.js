// Bug 717: a chat text the browser took from the page is not yet a text the gateway has. Every sent text waits here until the
// gateway says it took it (`input.receipt`, or the live `message.user` with the same submissionId), and a new connection sends
// what is still unanswered again, in order and with its old id, which the gateway stores only once. A gateway that does not
// announce `textReceipts` would store a resend twice, so with one of those nothing is ever sent again by itself.
// Each waiting text also has a saved copy in the browser, written before its first send, so it outlives a reload: an update asks
// for one just when a text may be unconfirmed. One key per text, because the tabs of a browser share the storage and a common
// list would lose what the other tab wrote; two tabs may both send a saved text, which its id makes harmless.
// No DOM, socket, storage or clock of its own: app.js passes them in.

/** How long a sent text may stay without a receipt before its connection counts as dead: the page cannot see a silent cut. */
export const RECEIPT_MS = 15_000;
export const OUTBOX_PREFIX = "zgw.outbox.";

/** The entry of a saved copy, or null when it is not one this page can show and send. A copy without a state still waits. */
function parseCopy(text) {
	try {
		const { conv, data, state = "sending", at, order } = JSON.parse(text);
		const lists = [data.images, data.references].every((list) => list === undefined || Array.isArray(list));
		const valid = typeof conv === "string" && typeof data.text === "string" && lists && Number.isFinite(at) && Number.isFinite(order)
			&& ["sending", "failed", "unknown"].includes(state);
		return valid ? { conv, data, state, at, order } : null;
	} catch {
		return null;
	}
}

export function createOutbox(page) {
	// Per entry: `sent` it left on some connection, `onWire` it left on the current one, `stored` the gateway has it and only the
	// message itself is still on its way to the screen.
	// `order` counts over all tabs. A saved copy does not tell whether it left before the page closed, so it counts as sent.
	let entries = savedCopies().sort((a, b) => a.order - b.order || a.at - b.at).map((copy) => ({ ...copy, sent: true, onWire: false, stored: false, timer: null }));
	/** Whether the gateway of this connection gives receipts; null until its snapshot says so, and nothing leaves before that. */
	let receipts = null;

	/** The copies in the storage; a broken one is dropped, and a storage the browser blocks holds none. */
	function savedCopies() {
		const copies = [];
		try {
			const keys = Array.from({ length: page.storage.length }, (_, at) => page.storage.key(at));
			for (const key of keys.filter((name) => name.startsWith(OUTBOX_PREFIX))) {
				const copy = parseCopy(page.storage.getItem(key));
				if (copy) copies.push({ id: key.slice(OUTBOX_PREFIX.length), ...copy });
				else page.storage.removeItem(key);
			}
		} catch {
			// Blocked: the texts of this page still wait in memory.
		}
		return copies;
	}

	function save({ id, conv, data, state, at, order }) {
		try {
			page.storage.setItem(OUTBOX_PREFIX + id, JSON.stringify({ conv, data, state, at, order }));
		} catch {
			// Full or blocked: the text is sent all the same and only does not outlive a reload.
		}
	}

	function forget(id) {
		try {
			page.storage.removeItem(OUTBOX_PREFIX + id);
		} catch {
			// Blocked: a copy left behind is sent once more after a reload, and its id keeps it from being stored twice.
		}
	}

	/** Behind every waiting text, those of other tabs included. */
	function append(entry) {
		const order = 1 + Math.max(0, ...[...entries, ...savedCopies()].map((e) => e.order));
		const added = { ...entry, order, state: "sending", sent: false, onWire: false, stored: false, timer: null };
		entries.push(added);
		save(added);
		flush();
		page.changed();
	}

	/** Also for an id this page does not hold: its copy may be the one of a tab that closed meanwhile. */
	function take(id) {
		forget(id);
		const entry = entries.find((e) => e.id === id);
		if (!entry) return null;
		page.clearTimer(entry.timer);
		entries = entries.filter((e) => e !== entry);
		return entry;
	}

	function flush() {
		if (receipts === null) return;
		for (const entry of entries.filter((e) => e.state === "sending" && !e.onWire && !e.stored)) {
			if (!receipts) {
				// It left on an earlier connection and this gateway cannot tell a resend from a new text: the user decides.
				if (entry.sent) {
					entry.state = "unknown";
					save(entry);
				} else if (page.transmit({ type: "input.text", conv: entry.conv, data: entry.data })) take(entry.id);
				else return;
				continue;
			}
			// The socket closed under the loop: this text and the ones behind it go with the next connection.
			if (!page.transmit({ type: "input.text", conv: entry.conv, data: { ...entry.data, submissionId: entry.id } })) return;
			entry.sent = true;
			entry.onWire = true;
			entry.timer = page.setTimer(page.drop, RECEIPT_MS);
		}
	}

	function settle(id) {
		if (take(id)) page.changed();
	}

	return {
		/** Takes a text for `conv`. A gateway without receipts gets it as before, and false says that its socket did not take it. */
		add(conv, data) {
			if (receipts === false) return page.transmit({ type: "input.text", conv, data });
			append({ id: page.id(), conv, data, at: page.now() });
			return true;
		},
		/** Every frame of the current connection, before the page handles it. */
		receive(event) {
			const id = event.data?.submissionId;
			switch (event.type) {
				case "state.snapshot":
					receipts = event.data.capabilities?.textReceipts === 1;
					flush();
					page.changed();
					break;
				case "input.receipt": {
					const entry = entries.find((e) => e.id === id);
					// The row stays until its message can take its place, else every send would blink.
					if (entry && event.data.state === "stored" && page.undrawn(entry.conv, event.data.messageSeq)) {
						page.clearTimer(entry.timer);
						entry.stored = true;
						forget(id);
					} else settle(id);
					break;
				}
				case "message.user":
					settle(id);
					break;
				case "history":
					// The missed messages of a new connection carry no submissionId; their page draws what was stored meanwhile.
					for (const entry of entries.filter((e) => e.stored && e.conv === event.data.conv)) settle(entry.id);
					break;
				case "error": {
					const entry = entries.find((e) => e.id === id);
					if (!entry) break;
					page.clearTimer(entry.timer);
					entry.state = "failed";
					save(entry);
					page.changed();
					break;
				}
			}
		},
		/** The connection ended: what it carried without an answer is due again on the next one. */
		disconnect() {
			receipts = null;
			for (const entry of entries) {
				page.clearTimer(entry.timer);
				entry.onWire = false;
			}
		},
		/** The user's own "send again": the same id, behind everything that already waits. */
		retry(id) {
			const entry = take(id);
			if (entry) append(entry);
		},
		remove: settle,
		entries: (conv) => entries.filter((e) => e.conv === conv),
	};
}
