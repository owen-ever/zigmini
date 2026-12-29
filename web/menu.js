// A small menu under its button: the chat head's "more" and the composer's clip. A press outside, Escape and a chosen item close
// it, the arrow keys walk through it, and the button gets the focus back.
export function mountMenu({ button, menu, doc }) {
	const items = () => [...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')].filter((item) => item.offsetParent !== null);

	function close(focus = false) {
		if (menu.hidden) return;
		menu.hidden = true;
		button.setAttribute("aria-expanded", "false");
		doc.removeEventListener("pointerdown", onPress, true);
		if (focus) button.focus();
	}

	function open() {
		menu.hidden = false;
		// Where the button begins, for a menu that starts with it (.attach-menu): the words before the button differ by language.
		menu.style.setProperty("--button-left", `${button.offsetLeft}px`);
		button.setAttribute("aria-expanded", "true");
		doc.addEventListener("pointerdown", onPress, true);
		items()[0]?.focus();
	}

	function onPress(ev) {
		if (!menu.contains(ev.target) && !button.contains(ev.target)) close();
	}

	button.addEventListener("click", () => (menu.hidden ? open() : close()));
	// Before the item's own handler: a dialog it opens then gives the focus back to the button, not to an item of a closed menu.
	menu.addEventListener("click", (ev) => {
		if (ev.target.closest('[role="menuitem"]')) close(true);
	}, true);
	menu.addEventListener("keydown", (ev) => {
		if (ev.key === "Escape") {
			// The key closes the menu and nothing else: it must not also stop a turn or leave a screen.
			ev.preventDefault();
			ev.stopPropagation();
			close(true);
			return;
		}
		if (ev.key === "Tab") return close();
		const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
		if (step === undefined) return;
		ev.preventDefault();
		const list = items();
		list[(list.indexOf(doc.activeElement) + step + list.length) % list.length]?.focus();
	});
}
