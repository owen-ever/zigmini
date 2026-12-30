// Work 52664c6d: ways to draw the same logo for less, and three that only tell where the cost is ("still", "no bob", "one wave").
// The page behind the logo is one flat colour. So instead of cutting the moving water with a mask, which makes the browser draw it
// apart and join it again for every step, a still cover in the page's colour with the letters cut out can lie over the water.
const TOOLS = `const art = document.querySelector(".logo"), glass = art.querySelector(".logo-glass"), shine = art.querySelector(".logo-shine");
	const own = (name) => decodeURIComponent(art.style.getPropertyValue(name).slice(5 + "data:image/svg+xml,".length, -2));
	const inside = (svg) => svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>")), head = own("--logo-letters").slice(0, own("--logo-letters").indexOf(">") + 1);
	const address = (parts) => 'url("data:image/svg+xml,' + encodeURIComponent(head + parts + "</svg>") + '")';
	const holes = "<defs><mask id='h' maskUnits='userSpaceOnUse' x='60' y='-60' width='1920' height='860'><rect x='60' y='-60' width='1920' height='860' fill='#fff'/>" + inside(own("--logo-letters")).replaceAll("#fff", "#000") + "</mask></defs>";
	const cover = (colour) => holes + "<rect x='200' y='60' width='1640' height='600' fill='" + colour + "' mask='url(#h)'/>";`;
const COVER = `${TOOLS} glass.style.mask = "none"; shine.style.backgroundImage = address(cover(getComputedStyle(document.body).backgroundColor) + inside(own("--logo-shine")));`;
/** Where each wave stands at a tick of the clock, as the stylesheet's two animations put it: the slide, and the bob over four quarters. */
const PLACES = `const waves = [...art.querySelectorAll(".w")].map((w) => { const v = (name) => w.style.getPropertyValue(name), px = (name) => parseFloat(v(name)); return { w, address: v("--picture").slice(5, -2), period: px("--period"), depth: px("--depth"), lift: px("--lift"), slide: px("--slide-steps"), bob: px("--bob-steps"), back: v("--flow") === "reverse" }; });
	const place = (wave, tick) => { const s = (tick % wave.slide) / wave.slide, x = -wave.period * (wave.back ? 1 - s : s), q = (tick / wave.bob) % 4, step = (n) => Math.floor(n * wave.bob) / wave.bob; const y = q < 1 ? -wave.lift * step(q) : q < 3 ? -wave.lift + 2 * wave.lift * step((q - 1) / 2) : wave.lift * (1 - step(q - 3)); return [x, y]; };`;
export const FIRST = [
	{ name: "now", js: "0" },
	{ name: "still", js: 'for (const a of document.getAnimations()) if (a.effect.target.closest?.(".logo")) a.cancel()' },
	{ name: "no bob", js: 'for (const a of document.getAnimations()) if (a.animationName === "send-wave-bob") a.cancel()' },
	{ name: "one wave", js: 'document.querySelectorAll(".logo .w").forEach((w, at) => at > 0 && w.remove())' },
	{ name: "cover, mask in the stylesheet", js: `(() => { ${TOOLS} glass.style.mask = "none"; const lid = document.createElement("span"); lid.style.cssText = "background: var(--page); mask: " + address(cover("#fff")) + " center / 100% 100% no-repeat"; shine.before(lid); })()` },
	{ name: "cover in the picture", js: `(() => { ${TOOLS} glass.style.mask = "none"; shine.style.backgroundImage = address(cover(getComputedStyle(document.body).backgroundColor) + inside(own("--logo-shine"))); })()` },
];
export const SECOND = [
	{ name: "cover", js: `(() => { ${COVER} })()` },
	{ name: "cover, one wave", js: `(() => { ${COVER} art.querySelectorAll(".w").forEach((w, at) => at > 0 && w.remove()); })()` },
	{ name: "cover, moved by a timer", js: `(() => { ${COVER} ${PLACES} for (const { w } of waves) w.style.animation = "none"; let tick = 0; setInterval(() => { tick++; for (const wave of waves) { const [x, y] = place(wave, tick); wave.w.style.transform = "translate3d(" + x + "px, " + y + "px, 0)"; } }, 1000 / 24); })()` },
	{ name: "cover, one canvas", js: `(async () => { ${COVER} ${PLACES} const pictures = await Promise.all(waves.map(async (wave) => { const image = new Image(); image.src = wave.address; await image.decode(); const own = document.createElement("canvas"), wide = Math.ceil(138 + wave.period); own.width = wide * 2; own.height = Math.ceil(wave.depth * 2); const pen = own.getContext("2d"); for (let x = 0; x < wide; x += wave.period) pen.drawImage(image, x * 2, 0, wave.period * 2, wave.depth * 2); wave.w.remove(); return own; }));
		const canvas = document.createElement("canvas"); canvas.width = 276; canvas.height = 87; canvas.style.cssText = "position:absolute;left:0;top:0;width:138px;height:43.5px"; glass.append(canvas); const pen = canvas.getContext("2d", { willReadFrequently: true }); let tick = 0;
		setInterval(() => { tick++; pen.clearRect(0, 0, 276, 87); waves.forEach((wave, at) => { const [x, y] = place(wave, tick); pen.drawImage(pictures[at], Math.round(x * 2), Math.round(y * 2)); }); }, 1000 / 24); })()` },
	{ name: "cover, a canvas in a worker", js: `(async () => { ${COVER} ${PLACES} const pictures = await Promise.all(waves.map(async (wave) => { const image = new Image(); image.src = wave.address; await image.decode(); const own = document.createElement("canvas"), wide = Math.ceil(138 + wave.period); own.width = wide * 2; own.height = Math.ceil(wave.depth * 2); const pen = own.getContext("2d"); for (let x = 0; x < wide; x += wave.period) pen.drawImage(image, x * 2, 0, wave.period * 2, wave.depth * 2); wave.w.remove(); return createImageBitmap(own); }));
		const canvas = document.createElement("canvas"); canvas.width = 276; canvas.height = 87; canvas.style.cssText = "position:absolute;left:0;top:0;width:138px;height:43.5px"; glass.append(canvas); const off = canvas.transferControlToOffscreen();
		const worker = new Worker(URL.createObjectURL(new Blob(["const place = " + place + "; onmessage = ({ data: { off, waves, pictures } }) => { const pen = off.getContext('2d', { willReadFrequently: true }); let tick = 0; setInterval(() => { tick++; pen.clearRect(0, 0, 276, 87); waves.forEach((wave, at) => { const [x, y] = place(wave, tick); pen.drawImage(pictures[at], Math.round(x * 2), Math.round(y * 2)); }); }, 1000 / 24); };"])));
		worker.postMessage({ off, waves: waves.map(({ w, ...rest }) => rest), pictures }, [off, ...pictures]); })()` },
];
/** Whether the rest of the page makes each frame of the logo dearer. */
const GONE = (selector: string) => `(() => { ${COVER} document.querySelectorAll(${JSON.stringify(selector)}).forEach((el) => el.remove()); })()`;
export const THIRD = [
	{ name: "cover", js: `(() => { ${COVER} })()` },
	{ name: "cover, no closed pills", js: GONE(".send-modes") },
	{ name: "cover, closed pills not drawn", js: `(() => { ${COVER} document.querySelector(".send-modes").style.display = "none"; })()` },
	{ name: "cover, no work status", js: GONE("#work-status") },
	{ name: "cover, the logo alone", js: `(() => { ${COVER} const brand = document.querySelector(".brand"); document.body.replaceChildren(brand); })()` },
	{ name: "cover, contained", js: `(() => { ${COVER} art.style.contain = "strict"; glass.style.contain = "strict"; art.querySelectorAll(".w").forEach((w) => { w.style.backfaceVisibility = "hidden"; w.style.contain = "strict"; }); })()` },
];
export default { 2: SECOND, 3: THIRD }[process.env.VARIANT_SET ?? ""] ?? FIRST;
