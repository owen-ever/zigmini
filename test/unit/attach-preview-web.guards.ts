import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import type { FakeEl } from "../fixtures/tour-dom.ts";
import { type CssRule, cssRules } from "./sendmode-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";
import { load, type Modules, png, world } from "./workchat-web.guards.ts";

// Bug 957: a picture that waits to be sent looked empty. The preview was a 64px square filled from the middle of the picture, and the
// middle of a small screenshot is often blank. The REAL renderTray of web/app.js and the REAL view of a work's conversation draw their
// pictures here, and the shipped style sheets say how large each one is and how much of it is seen.

export { load, type Modules };

type Size = readonly [width: number, height: number];

/** Pictures of every shape with the least size, in px, at which one can tell what it is. */
const SHAPES: readonly (readonly [name: string, natural: Size, least: Size])[] = [
	["the operator's screenshot", [369, 95], [200, 50]], ["an icon", [16, 16], [32, 32]], ["a banner", [1600, 120], [200, 14]], ["a small strip", [30, 10], [32, 10]],
	["a long page", [240, 2400], [7, 72]], ["a phone screen", [1080, 2340], [32, 72]], ["a photo", [1600, 1200], [90, 72]],
];
/** No preview pushes the text field away: the most room one takes. */
const MOST: Size = [260, 96];

/** A selector the small document of the tests can read. */
const PLAIN = /^[\w.# -]+$/;
const weight = (selector: string): number => 100 * selector.split("#").length + 10 * selector.split(".").length + (selector.match(/(?:^|\s)[a-z]/g)?.length ?? 0);

/** What the style sheets of the page say about an element at rest; `touch` is a phone. */
function styleOf(m: Modules, node: FakeEl, touch: boolean): Map<string, string> {
	const rules = ["theme.css", "style.css", "workchat.css"].flatMap((name): CssRule[] => cssRules(m.web.get(name)!)).filter((rule) => rule.at === "" || (touch && rule.at.includes("(pointer: coarse)")));
	const found = rules.flatMap((rule) => rule.selector.split(",").map((selector) => selector.trim()).filter((selector) => PLAIN.test(selector) && node.matches(selector)).map((selector) => ({ body: rule.body, at: weight(selector) })));
	return new Map(found.sort((a, b) => a.at - b.at).flatMap(({ body }) => body.split(";").filter((line) => line.includes(":")).map((line): [string, string] => {
		const colon = line.indexOf(":");
		return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
	})));
}

/** The value of a property with its variables read from the element, from what it stands in, and from the page. */
function valueOf(m: Modules, node: FakeEl, property: string, touch = false): string {
	const page = m.web.get("theme.css")!;
	let value = styleOf(m, node, touch).get(property) ?? "";
	for (let depth = 0; depth < 4 && value.includes("var("); depth++) {
		value = value.replace(/var\((--[\w-]+)(?:, [^()]*)?\)/g, (_, name: string) => [node, ...node.ancestors()].map((el) => styleOf(m, el, touch).get(name)).find((text) => text !== undefined)
			?? new RegExp(`\\n\\t${name}: (.*);`).exec(page)?.[1] ?? "");
	}
	return value;
}
const px = (text: string): number => (/^[\d.]+(?:px)?$/.test(text) ? parseFloat(text) : Number.NaN);

/**
 * The box of a picture whose width and height follow its shape: the table of CSS 2.1, 10.4. For the shapes above it gives the sizes that
 * Chrome drew (240x63 for the operator's screenshot, 36x36, 240x20, 36x80, 38x80 and 106x80; `.omo/evidence/attach-preview-ad94535b/`).
 */
function boxOf([w, h]: Size, [minW, maxW, minH, maxH]: readonly [number, number, number, number]): Size {
	const tall = h / w;
	if (w > maxW && h > maxH) return maxW / w <= maxH / h ? [maxW, Math.max(minH, maxW * tall)] : [Math.max(minW, maxH / tall), maxH];
	if (w < minW && h < minH) return minW / w <= minH / h ? [Math.min(maxW, minH / tall), minH] : [minW, Math.min(maxH, minW * tall)];
	if (w > maxW) return [maxW, Math.max(maxW * tall, minH)];
	if (w < minW) return [minW, h > maxH ? maxH : Math.min(minW * tall, maxH)];
	if (h > maxH) return [Math.max(maxH / tall, minW), maxH];
	return h < minH ? [Math.min(minH / tall, maxW), minH] : [w, h];
}

/** How a picture of this size is drawn: the box, the part of the picture that is in it, and how much larger or smaller it is each way. */
function drawn(m: Modules, img: FakeEl, natural: Size) {
	const read = (property: string) => valueOf(m, img, property), edge = 2 * (parseFloat(read("border")) || 0);
	const fixed = (property: "width" | "height") => (read(property) === "100%" ? px(valueOf(m, img.parent!, property)) : px(read(property)));
	const limit = (property: string, none: number) => { const at = px(read(property)); return Number.isNaN(at) ? none : at - edge; };
	const own: Size = [fixed("width"), fixed("height")];
	const [w, h] = own.some(Number.isNaN) ? boxOf(natural, [limit("min-width", 0), limit("max-width", Infinity), limit("min-height", 0), limit("max-height", Infinity)]) : own;
	const across = w / natural[0], down = h / natural[1], fit = read("object-fit");
	const scale: Size = fit === "cover" ? [Math.max(across, down), Math.max(across, down)] : fit === "contain" ? [Math.min(across, down), Math.min(across, down)] : [across, down];
	const seen = scale.map((by, i) => Math.min(1, [w, h][i]! / (by * natural[i]!)));
	return { box: [w + edge, h + edge] as Size, seen: Math.round(100 * seen[0]! * seen[1]!), stretched: Math.abs(scale[0] / scale[1] - 1) > 0.05, size: [scale[0] * natural[0], scale[1] * natural[1]] as Size };
}

/** The input of the page's own chat with these pictures in it, drawn by renderTray of web/app.js. */
function chatTray(m: Modules, names: readonly string[]) {
	const w = world(m), tray = w.doc.createElement("div"), gone: string[] = [];
	w.doc.body.append(tray);
	const attach = { items: names.map((name) => ({ file: { name }, url: `blob:${name}` })), busy: false, tray };
	const draw = () => appFunctions<{ renderTray(): void }>(m.web.get("app.js")!, ["renderTray"], { attach, document: w.doc, t: (key: string) => key, sendModes: { render() {} }, URL: { revokeObjectURL: (url: string) => gone.push(url) } }).renderTray();
	draw();
	return { attach, tray, gone, draw, pictures: () => tray.querySelectorAll("img"), crosses: () => tray.querySelectorAll("button") };
}

/** The conversation of a work with one picture in its input and one in a text that is on its way. */
function workPictures(m: Modules): { readonly waiting: FakeEl; readonly sent: FakeEl } {
	const w = world(m);
	w.view.open("a");
	w.page([]);
	w.paste([png("1.png")]);
	w.send();
	w.paste([png("2.png")]);
	return { waiting: w.host.querySelector(".wc-tray img")!, sent: w.host.querySelector(".wc-pictures img")! };
}

/** Every place that shows a picture before the gateway has it. */
const places = (m: Modules): readonly (readonly [string, FakeEl])[] => {
	const work = workPictures(m);
	return [["the input of the chat", chatTray(m, ["1.png"]).pictures()[0]!], ["the input of a work's conversation", work.waiting], ["a text on its way to a work", work.sent]];
};

type Colour = readonly [number, number, number];
const hex = (text: string): Colour => [1, 3, 5].map((at) => parseInt(text.slice(at, at + 2), 16)) as unknown as Colour;
const light = (colour: Colour) => [0.2126, 0.7152, 0.0722].reduce((sum, part, i) => { const c = colour[i]! / 255; return sum + part * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); }, 0);
const contrast = (a: Colour, b: Colour) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const colours = (text: string): Colour[] => [...text.matchAll(/#[0-9a-f]{6}\b/g)].map((match) => hex(match[0]));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "P01 a picture of any shape is seen whole, unstretched and large enough to tell what it is, wherever it waits", run(m) {
		for (const [place, img] of places(m)) for (const [name, natural, least] of SHAPES) {
			const { box, seen, stretched, size } = drawn(m, img, natural);
			deepStrictEqual({ seen, stretched }, { seen: 100, stretched: false }, `${name} in ${place}`);
			ok(size[0] >= least[0] && size[1] >= least[1], `${name} in ${place} is drawn at ${size.map(Math.round).join("x")}`);
			ok(box[0] <= MOST[0] && box[1] <= MOST[1], `${name} in ${place} takes ${box.map(Math.round).join("x")}`);
		}
	} },
	{ name: "P02 the ✕ stands beside its picture and never over it, and a finger gets 44px of it", run(m) {
		for (const [place, img] of places(m).slice(0, 2)) for (const touch of [false, true]) {
			const tile = img.parent!, cross = tile.querySelector("button")!;
			deepStrictEqual(tile.children.map((child) => child.tag), ["img", "button"], place);
			const read = (node: FakeEl, property: string) => valueOf(m, node, property, touch);
			// It hangs on the right side of the tile, and the tile keeps that much free of the picture.
			deepStrictEqual([read(tile, "position"), read(cross, "position"), read(cross, "inset")], ["relative", "absolute", "0 0 0 auto"], place);
			const wide = Math.max(px(read(cross, "width")), px(read(cross, "min-width")) || 0);
			ok(wide <= px(read(tile, "padding-right")), `${place}: ${wide}px of ✕ in ${read(tile, "padding-right")}`);
			const least = touch ? 44 : 24;
			ok(wide >= least && px(read(tile, "min-height")) >= least, `${place}: ${wide}px wide, ${read(tile, "min-height")} high`);
		}
	} },
	{ name: "P03 a ✕ takes its own picture out and no other, and none while the pictures are sent", run(m) {
		const chat = chatTray(m, ["1.png", "2.png", "3.png"]);
		(Reflect.get(chat.crosses()[1]!, "onclick") as () => void)();
		deepStrictEqual([chat.attach.items.map((item) => item.file.name), chat.pictures().map((img) => img.getAttribute("alt") ?? Reflect.get(img, "alt")), chat.gone], [["1.png", "3.png"], ["1.png", "3.png"], ["blob:2.png"]]);
		chat.attach.busy = true;
		chat.draw();
		deepStrictEqual(chat.crosses().map((cross) => Reflect.get(cross, "disabled")), [true, true]);
	} },
	{ name: "P04 the edge of a picture and the lines of a see-through one stand out on a light and on a dark page", run(m) {
		const page = colours(/--page: (.*);/.exec(m.web.get("theme.css")!)![1]!);
		strictEqual(page.length, 2);
		for (const [place, img] of places(m)) {
			const border = valueOf(m, img, "border"), edge = colours(border);
			deepStrictEqual([parseFloat(border) >= 1, edge.length], [true, 2], `${place}: "${border}"`);
			page.forEach((ground, look) => ok(contrast(edge[look]!, ground) >= 3, `${place}: edge ${contrast(edge[look]!, ground)}`));
			const behind = colours(valueOf(m, img, "background"));
			strictEqual(behind.length, 2, place);
			for (const ground of behind) for (const ink of ["#000000", "#ffffff"]) ok(contrast(hex(ink), ground) >= 3, `${place}: ${ink} on ${ground.join(" ")}`);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/style.css", anchor: ".attach-picture { display", lines: 8 }, { file: "web/theme.css", anchor: "--see-through:", lines: 1 },
	{ file: "web/app.js", anchor: 'img.className = "attach-picture";', lines: 1 }, { file: "web/app.js", anchor: "attach.items.splice(i, 1);", lines: 1 },
	{ file: "web/workchat.js", anchor: 'const thumb = (picture) => Object.assign(part("img"', lines: 1 }, { file: "web/workchat.js", anchor: 'return part("div", "attach-thumb"', lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "fit-cover", pattern: /object-fit: contain/g, replace: () => "object-fit: cover" },
	{ name: "fit-drop", pattern: /object-fit: contain; /g, replace: () => "" },
	{ name: "limit-drop", pattern: /(?:min-width: 36px|max-width: 240px|max-height: 80px|min-height: 36px|min-width: 0); /g, replace: () => "" },
	{ name: "limit-shrink", pattern: /max-(?:width: 240|height: 80)px/g, replace: (match) => match.replace(/\d+/, "48") },
	{ name: "edge-drop", pattern: /border: 1px solid var\(--icon\); /g, replace: () => "" },
	{ name: "edge-faint", pattern: /solid var\(--icon\)/g, replace: () => "solid var(--page)" },
	{ name: "room-drop", pattern: /padding-right: var\(--remove-w\); /g, replace: () => "" },
	{ name: "finger-shrink", pattern: /: 44px/g, replace: () => ": 28px" },
	{ name: "grey-shift", pattern: /#7d8290|#8a8f9d/g, replace: (match) => (match === "#7d8290" ? "#3a3d47" : "#dbdee1") },
	{ name: "class-drop", pattern: /"attach-(?:picture|thumb)"/g, replace: () => '""' },
	{ name: "splice-wide", pattern: /splice\(i, 1\)/g, replace: () => "splice(i, 2)" },
];
