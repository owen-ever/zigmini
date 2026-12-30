// Improvement 939, the mark of the menu in a real browser: the body of one step of .omo/evidence/switch-slide-2a31df47/step.ts
// (its qa-host.ts serves the page of this branch from an isolated gateway). The step shows another screen four times and reads
// the four edges of the mark, in px of the window, at every 1/60 s of its way. The move itself is held and put at each of
// those times, so nothing here waits for a clock. A look of the page (its width, its theme, the low-spec switch) is the step's.
await run(`(() => {
	const n = (value) => Math.round(value * 10) / 10;
	window.navRow = (id) => (id === "chat" ? document.querySelector("#conv-list button") : document.getElementById(id));
	window.navName = (row) => row.id || "chat";
	window.rowBox = (row) => { const box = row.getBoundingClientRect(); return [n(box.left), n(box.top), n(box.right), n(box.bottom)]; };
	/** The mark of a row as left, top, right, bottom, or null where the row has none. */
	window.navMark = (row) => {
		const box = row.getBoundingClientRect(), mark = getComputedStyle(row, "::before");
		if (mark.content === "none") return null;
		return [n(box.left + parseFloat(mark.left)), n(box.top + parseFloat(mark.top)), n(box.right - parseFloat(mark.right)), n(box.bottom - parseFloat(mark.bottom))];
	};
	/** Presses the row of a screen, and reads the mark at each sixtieth of a second of its way. */
	window.navWalk = (id) => {
		const row = navRow(id), was = document.querySelector('.side-nav [aria-current="page"]');
		const out = { to: id, from: was ? navName(was) : null, stood: was ? navMark(was) : null, frames: [] };
		row.click();
		const move = document.getAnimations().find((each) => each.effect && each.effect.target === row && each.effect.pseudoElement === "::before");
		out.current = [...document.querySelectorAll('.side-nav [aria-current="page"]')].map(navName);
		if (move) {
			out.ms = move.effect.getComputedTiming().duration;
			out.ease = move.effect.getTiming().easing;
			move.pause();
			for (let frame = 0; frame * 1000 / 60 < out.ms; frame++) {
				move.currentTime = frame * 1000 / 60;
				out.frames.push(navMark(row));
			}
			move.finish();
		}
		out.rest = navMark(row);
		out.row = rowBox(row);
		out.left = was && was !== row ? navMark(was) : null;
		return out;
	};
	return true;
})()`);
const ROWS = '["chat", "toggle-inbox", "toggle-status", "toggle-settings"]';
data("layout", await run(`(() => {
	const chat = navRow("chat"), own = getComputedStyle(chat), mark = getComputedStyle(chat, "::before");
	return {
		pace: getComputedStyle(document.documentElement).getPropertyValue("--move-open").trim(), reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
		rail: document.querySelector(".app").classList.contains("rail"), direction: getComputedStyle(document.querySelector(".side-nav")).flexDirection,
		rows: ${ROWS}.map((id) => [id, ...rowBox(navRow(id))]), mark: navMark(chat),
		markLook: { radius: mark.borderTopLeftRadius, z: mark.zIndex, ground: mark.backgroundImage.slice(0, 60), edge: mark.boxShadow.slice(0, 60) },
		rowLook: { ground: own.backgroundImage + " " + own.backgroundColor, edge: own.boxShadow, weight: own.fontWeight },
	};
})()`));
for (const to of ["toggle-status", "chat", "toggle-settings", "toggle-inbox"]) {
	data("walk", await run(`navWalk(${q(to)})`));
	await run("qa.end()");
	data("ink at rest", await run(`${ROWS}.map((id) => [id, getComputedStyle(navRow(id)).color, getComputedStyle(navRow(id).querySelector(".i")).color, navMark(navRow(id)) !== null])`));
}
// For the eye: the menu at rest, and with the mark half way to another screen.
await shot();
await run(`(() => { qa.press(navRow("toggle-settings")); qa.at(120); return true; })()`);
await shot();
await run("qa.end()");
