// Who stands where in the work status drawing: Zig at the hub and a mini in each card, each in the pose of its state, and the bolt
// that flies along a link when Zig hands out a work or a work reports. The figures are web/zig.js; web/workstatus.js draws the
// cards, and web/workstatus-gl.js shows the hub's Zig as dots. The app has the same rules (ui/ZigCrew.kt); the table of the states
// is android/core/src/test/resources/zig-states.json.
import { boltShape, C, el, F, MINI, Zig } from "./zig.js";

/** The colour of each slot; the mini, the frame and the link of a card share it. */
export const SLOT_HUES = Object.freeze(["#4FD18B", "#4FB8FF", "#FF93B5", "#7FE0D8", "#FF8A7A", "#E0B8FF"]);
/** One unit of web/zig.js in the drawing. `rise` puts the middle of the standing Zig on the hub; a mini stands at x, y of its card. */
export const HUB_FIGURE = Object.freeze({ scale: 50, rise: 6 });
export const MINI_FIGURE = Object.freeze({ scale: 20, x: 27, y: 47 });
/** The two small ones beside a mini that waits for its own sub-tasks, close enough to stay in the card. */
const HELPERS = [-1, 1].map((side, i) => ({ x: side * 0.74, hw: 0.16, top: 0.36, grow: true, color: MINI[i] }));
/** A trip of the bolt, the time until Zig throws it, between two throws, and how long Zig shows a finished work, in seconds. */
const FLIGHT_S = 0.62;
const THROW_S = 0.7;
const NEXT_THROW_S = 0.18;
const DONE_S = 1.7;
const FRAME_MS = 1000 / 30;
/** Between two pictures while everyone only breathes and blinks. */
const QUIET_MS = 100;
/** The states that come to rest, and the seconds after which they have. */
const QUIET = new Set(["rest", "wait", "lost", "hurt", "done"]);
const SETTLED_S = 1.6;

/** The pose of the mini of a card (a row of workStatusView). */
export function miniState(row, lost) {
	if (lost) return "lost";
	switch (row.state) {
		case "running": return "work";
		case "waiting": return row.waitingFor === "children" ? "hand" : "wait";
		case "waiting_input": return "call";
		case "completed": return "done";
		case "broken": case "failed": return "hurt";
		case "cancelled": return "rest";
		default: return "lost";
	}
}

/** The pose of Zig: the first line that holds. A failed work is none of its own: its card stays until main has seen to it. */
export function hubState(view, lost) {
	if (lost) return "lost";
	const rows = view.slots.filter(Boolean);
	const some = (...states) => rows.some((row) => states.includes(row.state));
	if (some("waiting_input")) return "call";
	if (some("broken")) return "hurt";
	if (view.publisher?.state === "running") return "work";
	if (some("running") || rows.some((row) => row.waitingFor === "children")) return "hand";
	if (view.publisher?.state === "unknown") return "lost";
	return some("waiting", "unresponsive", "failed", "unknown") ? "wait" : "rest";
}

const pageClock = () => ({
	frame: (run) => requestAnimationFrame(run), dropFrame: (id) => cancelAnimationFrame(id),
	later: (run, ms) => setTimeout(run, ms), drop: (id) => clearTimeout(id),
	hidden: () => document.hidden, onHidden: (run) => document.addEventListener("visibilitychange", run),
	onSeen: (node, run) => new IntersectionObserver((entries) => run(entries.at(-1).isIntersecting)).observe(node),
	// A low-spec page is marked by web/look.js, also while it is open.
	lite: () => document.documentElement.hasAttribute("data-lite"),
	onLite: (run) => new MutationObserver(run).observe(document.documentElement, { attributes: true, attributeFilter: ["data-lite"] }),
});

/** Zig and the minis of one drawing. Nothing is drawn while the page is hidden or the drawing cannot be seen. They live in `layer`, which outlasts the renders, so a pose changes and never jumps. */
export function createFigures(layer, clock = pageClock()) {
	const minis = new Map();
	let flights = [], timers = [];
	/** `target` is Zig's pose by the rules; `held` one that stands before it while a bolt is on its way or a work was finished. */
	let hub = null, hubSeat = null, shape = "flat", target = "rest", held = null;
	let motion = true, shown = true, seen = true, frame = 0, nap = 0, last = null;

	const after = (seconds, run) => timers.push({ left: seconds, run });
	function settle() {
		const state = held ?? target;
		if (hub.state === state) return;
		hub.set(state);
		if (!motion) hub.settle();
		api.onPose?.(state);
	}
	function release(state) {
		if (held === state) held = null;
		settle();
	}

	function fly(path, back, end) {
		flights.push({ path, back, end, k: 0, node: el("path", { d: boltShape(), fill: C.bolt, class: "ws-bolt" }, layer) });
	}

	/** Zig throws a bolt to each new mini, one after the other. A mini rests until it has caught its own. */
	function handOut(mini, path, nth) {
		mini.asleep = true;
		mini.zig.bolt.style.opacity = "0";
		held = "work";
		after(THROW_S + NEXT_THROW_S * nth, () => fly(path, false, () => {
			wakeUp(mini);
			mini.zig.set(mini.state);
			if (flights.length === 0) after(0.3, () => release("work"));
		}));
	}
	function wakeUp(mini) {
		mini.asleep = false;
		mini.zig.bolt.style.opacity = "";
	}

	function step(dt) {
		const due = [];
		timers = timers.filter((timer) => (timer.left -= dt) > 0 || !due.push(timer));
		for (const { run } of due) run();
		for (const flight of flights) {
			flight.k = Math.min(1, flight.k + dt / FLIGHT_S);
			const at = flight.path.getPointAtLength(flight.path.getTotalLength() * (flight.back ? 1 - flight.k : flight.k));
			flight.node.setAttribute("transform", `translate(${F(at.x)} ${F(at.y)}) rotate(${F(flight.k * 360)}) scale(11)`);
		}
		const landed = flights.filter((flight) => flight.k === 1);
		flights = flights.filter((flight) => flight.k < 1);
		for (const { node, end } of landed) {
			node.remove();
			end();
		}
		if (shape === "flat") hub.draw(dt);
		else if (shape === "dots") hub.move(dt);
		for (const { zig } of minis.values()) zig.draw(dt);
		api.onStep?.();
	}

	const everyone = () => [...(shape === "none" ? [] : [hub]), ...[...minis.values()].map(({ zig }) => zig)];
	const quiet = () => flights.length === 0 && timers.length === 0 && everyone().every((zig) => QUIET.has(zig.state) && zig.q > SETTLED_S);
	/** A low-spec page is for a slow computer: there Zig asleep over a board without works is one still picture, and nothing asks for the next (bug 950). */
	const still = () => clock.lite() && minis.size === 0 && hub.state === "rest" && quiet();
	const running = () => hub !== null && motion && shown && seen && !clock.hidden();

	/** Asking for every frame of the display costs more than the few pictures of a quiet board, so between those it naps. */
	function next() {
		if (frame) return;
		if (quiet()) nap = clock.later(() => { nap = 0; frame = clock.frame(tick); }, QUIET_MS - 5);
		else frame = clock.frame(tick);
	}
	function tick(now) {
		frame = 0;
		if (still()) {
			hub.settle();
			last = null;
			return;
		}
		if (last === null || now - last >= (quiet() ? QUIET_MS - 5 : FRAME_MS - 1)) {
			step(last === null ? FRAME_MS / 1000 : Math.min(0.1, (now - last) / 1000));
			last = now;
		}
		next();
	}
	function wake() {
		if (nap) clock.drop(nap);
		if (!running()) {
			if (frame) clock.dropFrame(frame);
			frame = 0;
			last = null;
		} else if (!frame) frame = clock.frame(tick);
		nap = 0;
	}
	clock.onHidden(wake);
	clock.onLite(wake);
	clock.onSeen(layer.parentNode, (on) => { seen = on; wake(); });

	/** Without a connection nothing is on its way any more. */
	function forget() {
		held = null;
		timers = [];
		for (const { node } of flights) node.remove();
		flights = [];
		for (const mini of minis.values()) if (mini.asleep) wakeUp(mini);
	}

	const api = {
		/** The hub's Zig takes another pose, at once after the call; one picture passed; a report reached Zig. */
		onPose: null, onStep: null, onArrive: null,
		get hub() { return hub; },
		get shape() { return shape; },
		setShown(on) { shown = on; wake(); },
		/** How the hub shows: "flat", the picture of Zig; "dots", drawn by web/workstatus-gl.js; "none", a picture of the user's own. */
		setHub(as) {
			shape = as;
			hubSeat?.toggleAttribute("hidden", shape !== "flat");
			if (shape === "flat" && !motion) hub?.settle();
			wake();
		},
		/**
		 * Puts everyone in the pose of this render. `links`: the drawn links by the key of their card, and "away" for the works
		 * without a slot. `fresh`: the cards that were not there before. `returned`: the keys of the works that reported.
		 */
		update({ view, layout, links, fresh, returned, lost, motion: moves }) {
			target = hubState(view, lost);
			const calm = !moves;
			if (!hub) {
				hubSeat = el("g", { class: "ws-zig", transform: `translate(${layout.hub.x} ${layout.hub.y + HUB_FIGURE.rise}) scale(${HUB_FIGURE.scale})` }, layer);
				hubSeat.toggleAttribute("hidden", shape !== "flat");
				hub = new Zig(hubSeat, target, { calm });
				api.onPose?.(target);
			}
			if (moves !== motion) {
				motion = moves;
				for (const zig of [hub, ...[...minis.values()].map((mini) => mini.zig)]) zig.calm = calm;
			}
			if (lost || !moves) forget();
			const keys = new Set();
			let thrown = 0;
			for (const slot of layout.slots) {
				if (slot.empty) continue;
				keys.add(slot.key);
				const state = miniState(slot, lost);
				let mini = minis.get(slot.key);
				if (!mini) {
					const seat = el("g", { class: "ws-mini" }, layer);
					const starts = moves && !lost && fresh.has(slot.key) && (state === "work" || state === "hand");
					mini = { seat, asleep: false, zig: new Zig(seat, starts ? "rest" : state, { minis: HELPERS, skin: SLOT_HUES[slot.index], base: { wt: 0.46, wb: 0.46, fs: 0.86 }, mouth: false, calm }) };
					minis.set(slot.key, mini);
					if (starts) handOut(mini, links.get(slot.key), thrown++);
				}
				mini.state = state;
				if (!mini.asleep) mini.zig.set(state);
				if (calm) mini.zig.settle();
				mini.seat.setAttribute("transform", `translate(${slot.x + MINI_FIGURE.x} ${slot.y + MINI_FIGURE.y}) scale(${MINI_FIGURE.scale})`);
				mini.seat.setAttribute("opacity", lost ? 0.55 : 1);
			}
			for (const [key, mini] of minis) {
				if (keys.has(key)) continue;
				mini.seat.remove();
				minis.delete(key);
			}
			if (moves && !lost) for (const key of returned) {
				// Zig keeps its pose until the bolt is back, then shows for a while that the work is done.
				held ??= hub.state;
				fly(links.get(key), key !== "away", () => {
					api.onArrive?.();
					held = "done";
					settle();
					after(DONE_S, () => release("done"));
				});
			}
			settle();
			if (calm) hub.settle();
			wake();
		},
	};
	return api;
}
