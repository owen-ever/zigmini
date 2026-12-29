// The to-do list of one work as its session keeps it: the phases in their order, every task in its own words, and the state of each
// task in words. It fills the element it is given and owns nothing outside it. After `work.todo.open` the gateway sends the whole list,
// and again after every change. What did not change keeps its element, so a reader keeps the place and a selection. A text of a work
// is set as text: nothing that comes from the gateway is ever read as HTML.
// The feature ships hidden and no shipped page loads this file. test/fixtures/work-todo-page shows how a page connects it.

/** The states of a task in the gateway's contract. Each has its word in web/i18n/worktodo.js and its mark in web/worktodo.css. */
const STATES = ["pending", "in_progress", "completed", "abandoned"];

const asking = (workId) => ({ type: "work.todo.open", data: { workId } });
const leaving = (workId) => ({ type: "work.todo.close", data: { workId } });

/**
 * Protocol boundary: the phases of a list as the view draws them, null for a work that has no list, and undefined for a list that is
 * not in the form of the contract. Such a frame is no frame: the view keeps what it shows.
 */
function parseList(list) {
	if (list === null) return null;
	if (!Array.isArray(list?.phases)) return undefined;
	const phases = [];
	for (const phase of list.phases) {
		if (typeof phase?.name !== "string" || !Array.isArray(phase.tasks)) return undefined;
		const tasks = [];
		for (const task of phase.tasks) {
			if (typeof task?.text !== "string" || !STATES.includes(task.status)) return undefined;
			tasks.push({ text: task.text, status: task.status });
		}
		phases.push({ name: phase.name, tasks });
	}
	return phases.length === 0 ? null : phases;
}

/** A key for each of the words: the words themselves, and for words that come again the number of the repeat. Two tasks with one text are two rows. */
function keysOf(words) {
	const times = new Map();
	return words.map((word) => {
		const nth = times.get(word) ?? 0;
		times.set(word, nth + 1);
		return `${nth} ${word}`;
	});
}

/**
 * Brings a box to the entries of the given keys with the fewest changes. An entry that is still wanted keeps its element, and keeps
 * its place unless the order changed. [known] holds the entries on screen by their keys; [draw] makes the entry at a place.
 */
function settle(box, known, keys, draw) {
	for (const [key, entry] of known) {
		if (keys.includes(key)) continue;
		entry.el.remove();
		known.delete(key);
	}
	keys.forEach((key, at) => {
		if (!known.has(key)) known.set(key, draw(at));
		const { el } = known.get(key);
		if (box.children[at] !== el) box.insertBefore(el, box.children[at] ?? null);
	});
}

export function mountWorkTodo(host, { t, send }) {
	const doc = host.ownerDocument;
	const part = (tag, className, ...children) => {
		const node = doc.createElement(tag);
		node.className = className;
		node.append(...children);
		return node;
	};
	/** Writes a text only when it changed: a status is read out again for every write, and a selection in the text is lost. */
	const worded = (node, text) => {
		if (node.textContent !== text) node.textContent = text;
		return node;
	};

	/** The work whose list shows, or null. */
	let openId = null;
	/** The phases the gateway sent last: undefined before its first frame of the open work, null for a work without a list. */
	let phases;
	/** The phases on screen by their keys: each with its element, the element of its tasks, and its rows by their keys. */
	const drawn = new Map();

	const count = part("p", "wt-count");
	const hint = part("p", "wt-hint");
	hint.setAttribute("role", "status");
	const box = part("div", "wt-phases");

	function drawPhase({ name }) {
		const tasks = part("ul", "wt-tasks");
		// Without its bullets a list is no list to some screen readers, unless it says that it is one.
		tasks.setAttribute("role", "list");
		return { el: part("div", "wt-phase", ...(name === "" ? [] : [worded(part("h4", "wt-phase-name"), name)]), tasks), tasks, rows: new Map() };
	}

	function drawTask({ text }) {
		const mark = part("span", "wt-mark");
		mark.setAttribute("aria-hidden", "true");
		const state = part("span", "wt-state");
		return { el: part("li", "wt-task", mark, worded(part("span", "wt-text"), text), state), state };
	}

	function render() {
		const shown = phases ?? [];
		const tasks = shown.flatMap((phase) => phase.tasks);
		// A dropped task is no part of the count: neither of what is done nor of what there is to do.
		const total = tasks.filter((task) => task.status !== "abandoned").length;
		count.hidden = total === 0;
		worded(count, count.hidden ? "" : t("worktodo.count", { done: tasks.filter((task) => task.status === "completed").length, total }));
		const quiet = openId === null ? null : phases === undefined ? "worktodo.loading" : phases === null ? "worktodo.none" : null;
		hint.hidden = quiet === null;
		worded(hint, quiet === null ? "" : t(quiet));
		const keys = keysOf(shown.map((phase) => phase.name));
		settle(box, drawn, keys, (at) => drawPhase(shown[at]));
		shown.forEach((phase, at) => {
			const { tasks: list, rows } = drawn.get(keys[at]);
			const rowKeys = keysOf(phase.tasks.map((task) => task.text));
			settle(list, rows, rowKeys, (place) => drawTask(phase.tasks[place]));
			phase.tasks.forEach((task, place) => {
				const row = rows.get(rowKeys[place]);
				row.el.dataset.status = task.status;
				worded(row.state, t(`worktodo.state.${task.status}`));
			});
		});
	}

	host.classList.add("worktodo");
	host.replaceChildren(count, hint, box);
	render();

	return {
		open(workId) {
			if (openId !== workId) {
				if (openId !== null) send(leaving(openId));
				phases = undefined;
			}
			openId = workId;
			send(asking(workId));
			render();
		},
		close() {
			if (openId === null) return;
			send(leaving(openId));
			openId = null;
			phases = undefined;
			render();
		},
		frame(frame) {
			// The first frame of a connection: the gateway does not know yet which work this page shows.
			if (frame.type === "state.snapshot") {
				if (openId !== null) send(asking(openId));
				return;
			}
			if (frame.type !== "work.todo" || openId === null || frame.data?.workId !== openId) return;
			const list = parseList(frame.data.list);
			if (list === undefined) return;
			phases = list;
			render();
		},
		language: render,
	};
}
