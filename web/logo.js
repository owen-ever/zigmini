// The name at the top left, as glass letters over the water of the two send buttons (approved 2026-12-29). This file owns the
// letters, the glass and the plain picture of the low-spec look; the water, its colours and its clock are web/sendwaves.js. Every
// part is a finished picture, and only the water moves. The page behind the logo is one flat colour, so the letters are holes in a
// still cover of that colour over the water. A mask on the water itself looks the same, but the browser then draws the water apart
// and joins it to the page again for every step (measured 2026-12-29: a third fewer instructions, 134 MB less memory). The
// stylesheet shows the liquid or the plain picture and stops the water, so the low-spec switch needs nothing from here; the
// colours of the page are followed here.
import { SURFACE, stopWhenCovered, water } from "./sendwaves.js";

/** The letters' own space: every picture has this box, so they lie on each other exactly. */
const BOX = { x: 240, y: 112, width: 1545, height: 484 };
/** The width on the page; the stylesheet gives the logo the same. */
const WIDTH = 138;
const UNIT = WIDTH / BOX.width;

/** The strokes of "zigmini" and their width: z, i, g, the line under the rest, m, i, n, i. The last i has a diamond for its dot. */
const STROKES = [
	["M305 266H438L300 452H829", 70], ["M539 268V452", 70], ["M814 352a91 91 0 1 1-182 0a91 91 0 1 1 182 0", 64], ["M829 266V440C829 518 792 549 735 549C710 549 692 543 682 533", 70],
	["M829 462.5H1718", 49], ["M922 452V333a72.5 73 0 0 1 145 0V452M1067 333a75 73 0 0 1 150 0V452", 70], ["M1318 268V452", 70], ["M1424 452V351a91.5 91.5 0 0 1 183 0V452", 70], ["M1718 268V452", 70],
];
const DOTS = [[539, 180], [1318, 180]];

const LOOKS = {
	light: {
		mode: "swarm", glass: ["#dc9aa0", "#b3414f"], core: ["#4a1119", "#32050c"], coreStrength: 0.85, middle: 0.95, upper: "#ffe9e6", lower: "#d01c30", diamond: ["#ffe29a", "#f2b632", "#d99418"],
		plain: { top: ["#8c1b28", "#6b101b"], water: "#560a14", diamond: "#f0b02c" },
	},
	dark: {
		mode: "ultra", glass: ["#b9a9ff", "#7a57f2"], core: ["#4d2ac4", "#36169c"], coreStrength: 0.62, middle: 0.72, upper: "#f1ecff", lower: "#a58dff", diamond: ["#fff0b8", "#ffcf5c", "#eda927"],
		plain: { top: ["#a995ff", "#8a6bff"], water: "#7550f5", diamond: "#ffcf5c" },
	},
};

/** The letters in one colour; `share` makes their strokes thinner. */
function letters(colour, share = 1) {
	const lines = STROKES.map(([line, width]) => `<path d='${line}' stroke-width='${width * share}'/>`).join("");
	const dots = DOTS.map(([x, y]) => `<circle cx='${x}' cy='${y}' r='${38 * share}'/>`).join("");
	return `<g fill='none' stroke='${colour}' stroke-linecap='round' stroke-linejoin='round'>${lines}</g><g fill='${colour}'>${dots}</g>`;
}

function diamond(fill) {
	return `<rect x='1684.4' y='136.4' width='67.2' height='67.2' rx='9' transform='rotate(45 1718 170)' fill='${fill}'/>`;
}

const ALL = "x='200' y='60' width='1640' height='600'";
const REGION = "maskUnits='userSpaceOnUse' x='60' y='-60' width='1920' height='860'";

function slope(id, from, to, colours) {
	const stops = colours.map((colour, at) => `<stop offset='${at / (colours.length - 1)}' stop-color='${colour}'/>`).join("");
	return `<linearGradient id='${id}' gradientUnits='userSpaceOnUse' x1='0' y1='${from}' x2='0' y2='${to}'>${stops}</linearGradient>`;
}

function picture(parts) {
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}' preserveAspectRatio='none'>${parts}</svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** What hides the water around the letters. The stylesheet gives it the colour of the page. */
function cover() {
	return picture(`<defs><mask id='m' ${REGION}><rect ${ALL} fill='#fff'/>${letters("#000")}</mask></defs><rect ${ALL} fill='#fff' mask='url(#m)'/>`);
}

/** The glass under the water: light at the rim of a stroke, dense along its middle. */
function glass(look) {
	return picture(`<defs>${slope("g", 140, 590, look.glass)}${slope("k", 226, 560, look.core)}<filter id='f' filterUnits='userSpaceOnUse' x='60' y='-60' width='1920' height='860'><feGaussianBlur stdDeviation='10'/></filter><mask id='m' ${REGION}><g filter='url(#f)'>${letters("#fff", 0.5)}</g></mask></defs><rect ${ALL} fill='url(#g)'/><rect ${ALL} fill='url(#k)' opacity='${look.coreStrength}' mask='url(#m)'/>`);
}

/**
 * The ends of the edge light where two strokes meet in an inner corner: under the bar of the z, at its foot, where the ring of
 * the g stands on the line, and over the tail of the g. The letters moved up or down cut the light there bluntly, so each end is
 * taken off (the first shape) and drawn again to run out into the corner (the second).
 */
const UPPER_ENDS = [
	["M369 417H392V430H345Z", "M369.6 417H392V428Q380 428 369.6 417Z"], ["M619 417H596V430H645Z", "M618.6 417H596V428Q608 428 618.6 417Z"],
	["M369 300L340 339V331H366L392 300Z", "M368.4 301L346.1 331H354.3Q364.4 317.4 368.4 301Z"], ["M787 486L768.6 506V522H800V486Z", "M786 487H760V508.3H766L766 519.3L768.5 518L771 516.2L773.5 513.9L776 511.1L778.5 507.7L781 503.1L783.5 497.4L786 487.1Z"],
];
const LOWER_ENDS = [
	["M369 302H346V289H392Z", "M368.4 301H346V291Q358 291 368.4 301Z"], ["M369.6 418L392 387H375L350 418Z", "M369.6 417L391.9 387H384.5Q374.4 400.6 369.6 417Z"],
	["M619 418L604 387H617L636 418Z", "M618.6 417Q611 403 605.1 387H608.5Q613 402 618.6 417Z"], ["M787 488H764V475H806Z", "M786 487H764V477Q775 477 786 487Z"],
];

/** The light on the edges over the water, and the diamond: the letters without themselves a little lower, and a little higher. */
function shine(look) {
	const drawn = (ends) => ends.map(([off, on]) => `<path fill='#000' d='${off}'/><path fill='#fff' d='${on}'/>`).join("");
	const edge = (id, move, ends, more = "", moved = "") => `<mask id='${id}' ${REGION}>${letters("#fff")}${more}<g transform='translate(0 ${move})'>${letters("#000")}${moved}</g><g mask='url(#w)'>${drawn(ends)}</g></mask>`;
	return picture(`<defs><mask id='w' ${REGION}>${letters("#fff")}</mask>${edge("t", 11, UPPER_ENDS, diamond("#fff"), diamond("#000"))}${edge("b", -10, LOWER_ENDS)}${slope("y", 122, 218, look.diamond)}</defs>${diamond("url(#y)")}<rect ${ALL} fill='${look.upper}' opacity='.85' mask='url(#t)'/><rect ${ALL} fill='${look.lower}' opacity='.75' mask='url(#b)'/>`);
}

/** The low-spec look: two plain colours that meet at a still surface. */
function plain({ plain: look }) {
	const across = 6.1, waves = Math.ceil((ALL_RIGHT - 60) / (SURFACE.period * across));
	const water = Array.from({ length: waves }, (_, at) => `<path transform='translate(${at * SURFACE.period} 0)' d='${SURFACE.line}V90H0Z'/>`).join("");
	return picture(`<defs><mask id='m' ${REGION}>${letters("#fff")}</mask>${slope("a", 140, 590, look.top)}</defs><g mask='url(#m)'><rect ${ALL} fill='url(#a)'/><g transform='translate(60 214) scale(${across} 5.4)' fill='${look.water}'>${water}</g></g>${diamond(look.diamond)}`);
}
const ALL_RIGHT = 1840;

/** The water is a little larger than in the pills, and its middle layer keeps the letters readable. */
function fit(look) {
	return { across: 9.4 * UNIT, down: 9.2 * UNIT, strength: (wave) => (wave.back ? look.middle : 1.35) };
}

/**
 * Draws the logo into `el` beside the name in letters, which stays the text of the page: it is read out once, and it shows until
 * the pictures are ready (class `drawn`), so a browser that cannot draw them shows the name.
 */
export function mountLogo(el, { win, random = Math.random }) {
	const doc = el.ownerDocument, root = doc.documentElement;
	const device = win.matchMedia("(prefers-color-scheme: dark)");
	const art = doc.createElement("span");
	art.className = "logo";
	art.setAttribute("aria-hidden", "true");
	const [under] = ["logo-glass", "logo-cover", "logo-shine", "logo-plain"].map((name) => {
		const part = doc.createElement("span");
		part.className = name;
		art.append(part);
		return part;
	});
	el.append(art);
	let shown = null;

	function draw() {
		const name = root.dataset.theme ?? (device.matches ? "dark" : "light");
		if (name === shown) return;
		shown = name;
		const look = LOOKS[name], pictures = { "--logo-glass": glass(look), "--logo-cover": cover(), "--logo-shine": shine(look), "--logo-plain": plain(look) };
		for (const [property, address] of Object.entries(pictures)) art.style.setProperty(property, `url("${address}")`);
		under.replaceChildren(...water(doc, look.mode, fit(look), random));
		void Promise.all(Object.values(pictures).map((address) => {
			const image = new win.Image();
			image.src = address;
			return image.decode();
		})).then(() => el.classList.add("drawn"), () => el.classList.remove("drawn"));
	}

	device.addEventListener("change", draw);
	new win.MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
	stopWhenCovered(art);
	draw();
}
