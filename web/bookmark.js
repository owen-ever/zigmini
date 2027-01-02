import { registerStrings, t } from "./i18n.js";
import strings from "./i18n/bookmark.js";

registerStrings(strings);

// The one bookmark of main's chat (improvement 996). The user marks the message he stopped at, and the button over ▲ brings him back to it
// after others have come. The gateway keeps it: what shows here is what its snapshot and its `bookmark.updated` say, in their order. The
// answer to a request is not read, because it can come after the notice of a newer one.

/**
 * `list` holds the messages and `jump` is the button to the marked one. `open` says whether main's chat shows, `save` asks the gateway for
 * another bookmark (null for none), and `seek` goes to a message by its seq.
 */
export function createBookmark({ list, jump, open, save, seek }) {
	let marked = null;

	function draw(row) {
		const button = row.querySelector(".msg-mark-btn");
		if (!button) return;
		const on = marked !== null && row.dataset.markSeq === String(marked);
		row.classList.toggle("bookmarked", on);
		button.setAttribute("aria-pressed", String(on));
		button.dataset.i18nAttr = `title:${on ? "bookmark.remove" : "bookmark.add"};aria-label:bookmark.label`;
		button.title = t(on ? "bookmark.remove" : "bookmark.add");
	}

	/** The button to the marked message stands only over main's chat, and only while there is one. */
	function show() {
		jump.hidden = marked === null || !open();
	}

	list.addEventListener("click", (event) => {
		const button = event.target.closest(".msg-mark-btn");
		if (!button) return;
		const row = button.closest(".msg");
		save(row.classList.contains("bookmarked") ? null : Number(row.dataset.markSeq));
	});
	jump.addEventListener("click", () => seek(marked));

	return {
		/** Gives the row of the stored message `seq` its bookmark button, behind 참조 where the message can be referred to (web/reference.js). */
		offer(row, seq) {
			if (!open() || row.querySelector(".msg-mark-btn")) return;
			row.dataset.markSeq = String(seq);
			const doc = row.ownerDocument;
			const button = doc.createElement("button");
			button.type = "button";
			button.className = "msg-mark-btn";
			button.setAttribute("aria-label", t("bookmark.label"));
			const icon = doc.createElement("i");
			icon.className = "i";
			icon.setAttribute("aria-hidden", "true");
			button.append(icon);
			row.querySelector(".msg-head").append(button);
			draw(row);
		},
		receive(seq) {
			marked = seq;
			for (const row of list.querySelectorAll(".msg")) draw(row);
			show();
		},
		show,
	};
}
