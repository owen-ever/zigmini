import { deepStrictEqual, ok } from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Improvement 933: the built-in picture of the agent is Zig. These read the shipped files and compute from their numbers.
// They take the files as a parameter so the mutation run can execute them against a mutated copy.

const PICTURE = "zigmini-profile.svg";
const TAB = "zigmini-tab.svg";
const BODY = "#A99CFF", BOLT_ON_DARK = "#FFD02E", BOLT_ON_LIGHT = "#F5B700";
type Look = "light" | "dark";
/** The views of the picture; "" is the file alone. The bolt of a ground view follows the page's color-scheme, a small one has no mouth. */
const VIEWS = { "": { ground: false, small: false }, ground: { ground: true, small: false }, "small-ground": { ground: true, small: true } } as const;

export interface Modules {
	readonly root: string;
	readonly read: (file: string) => string;
	readonly userIcon: string;
	readonly builtIn: readonly string[];
}

export const load = async (_src: string, root: string): Promise<Modules> => {
	const icon = await import(join(root, "web/agent-icon.js")) as typeof import("../../web/agent-icon.js");
	const profile = await import(join(root, "web/profile.js")) as typeof import("../../web/profile.js");
	return {
		root,
		read: (file) => readFileSync(join(root, file), "utf8"),
		userIcon: icon.agentIconUrl("abc"),
		builtIn: [icon.agentIconUrl(null), profile.DEFAULT_AGENT_AVATAR],
	};
};

// ---- The picture ----

type Box = readonly [left: number, top: number, right: number, bottom: number];
type Point = readonly [number, number];

/** Points along an SVG elliptical arc (the conversion to a centre of the SVG specification, appendix B). */
function arc([x1, y1]: Point, rx: number, ry: number, large: number, sweep: number, [x2, y2]: Point): Point[] {
	const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
	const grow = Math.max(1, Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2));
	const a = rx * grow, b = ry * grow;
	const under = a * a * dy * dy + b * b * dx * dx;
	const scale = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (a * a * b * b - under) / under));
	const cx = scale * a * dy / b, cy = -scale * b * dx / a;
	const from = Math.atan2((dy - cy) / b, (dx - cx) / a);
	let turn = Math.atan2((-dy - cy) / b, (-dx - cx) / a) - from;
	if (sweep && turn < 0) turn += 2 * Math.PI;
	if (!sweep && turn > 0) turn -= 2 * Math.PI;
	return Array.from({ length: 49 }, (_, i) => {
		const angle = from + turn * i / 48;
		return [cx + (x1 + x2) / 2 + a * Math.cos(angle), cy + (y1 + y2) / 2 + b * Math.sin(angle)] as const;
	});
}

/** The points of a path that uses M, L, A and Z; another command fails, so no part of the drawing is left out. */
function outline(d: string): Point[] {
	const points: Point[] = [];
	let at: Point = [0, 0], start: Point = [0, 0];
	for (const [, command, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
		const values = (rest!.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
		const lower = command!.toLowerCase(), relative = command === lower;
		if (lower === "z") { at = start; continue; }
		ok("mla".includes(lower), `a path command this guard does not read: ${command}`);
		const size = lower === "a" ? 7 : 2;
		for (let i = 0; i < values.length; i += size) {
			const [x, y] = values.slice(i + size - 2, i + size) as [number, number];
			const to: Point = relative ? [at[0] + x, at[1] + y] : [x, y];
			if (lower === "a") points.push(...arc(at, values[i]!, values[i + 1]!, values[i + 3]!, values[i + 4]!, to));
			else points.push(to);
			if (lower === "m" && i === 0) start = to;
			at = to;
		}
	}
	return points;
}

const around = (points: readonly Point[]): Box => [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])),
	Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
const attribute = (element: string, name: string) => new RegExp(`(?<![\\w-])${name}="([^"]*)"`).exec(element)?.[1];
const numbers = (text: string) => text.trim().split(/[\s,]+/).map(Number);

interface Zig { readonly box: Box; readonly body: string; readonly bolt: Readonly<Record<Look, string>>; readonly mouth: boolean }

export function picture(svg: string) {
	const defined = new Map([...svg.matchAll(/<path id="[^"]+"[^>]*>/g)].map(([element]) => [attribute(element, "id")!, element]));
	const inside = rulesOf(/<style>([\s\S]*?)<\/style>/.exec(svg)?.[1] ?? "");
	/** The colour of an element where the page around the picture has the look [look]. */
	const fill = (element: string, look: Look) => attribute(element, "fill")
		?? inside.filter((rule) => rule.selector === `.${attribute(element, "class")}` && (rule.media === null || rule.media === `@media (prefers-color-scheme: ${look})`)).at(-1)?.declarations.get("fill") ?? "";
	const zigs = [...svg.matchAll(/<g transform="translate\(([^)]*)\)">(.*?)<\/g>/g)].map(([, move, parts]): Zig => {
		const [dx, dy] = numbers(move!) as [number, number];
		const points: Point[] = [];
		let body = "", bolt = { light: "", dark: "" }, mouth = false;
		for (const [element, kind] of parts!.matchAll(/<(\w+)[^>]*>/g)) {
			ok(kind === "use" || kind === "path", `an element this guard does not read: ${kind}`);
			const name = kind === "use" ? attribute(element, "href")!.slice(1) : null;
			const source = name === null ? element : defined.get(name)!;
			const [, mx, my, factor] = /translate\(([^ )]+) ([^ )]+)\) scale\(([^)]+)\)/.exec(attribute(element, "transform") ?? "") ?? [];
			const scale = Number(factor ?? 1), edge = Number(attribute(element, "stroke-width") ?? 0) / 2;
			for (const [x, y] of outline(attribute(source, "d")!)) for (const side of [-edge, edge])
				points.push([dx + Number(mx ?? 0) + x * scale + side, dy + Number(my ?? 0) + y * scale + side]);
			if (name === "body") body = attribute(source, "fill")!;
			if (name === "bolt") bolt = { light: fill(element, "light"), dark: fill(element, "dark") };
			if (attribute(element, "stroke") !== undefined) mouth = true;
		}
		return { box: around(points), body, bolt, mouth };
	});
	const boxOf = (viewBox: string): Box => { const [x, y, w, h] = numbers(viewBox) as [number, number, number, number]; return [x, y, x + w, y + h]; };
	const views = new Map([["", boxOf(attribute(/<svg[^>]*>/.exec(svg)![0], "viewBox")!)]]);
	for (const [element] of svg.matchAll(/<view [^>]*>/g)) views.set(attribute(element, "id")!, boxOf(attribute(element, "viewBox")!));
	/** The Zigs that show in a view, wholly or in part. */
	const shown = (name: string) => {
		const [left, top, right, bottom] = views.get(name)!;
		return zigs.filter(({ box }) => box[0] < right && box[2] > left && box[1] < bottom && box[3] > top);
	};
	return { views, zigs, shown };
}

// ---- The style sheets ----

interface Rule { readonly selector: string; readonly media: string | null; readonly declarations: ReadonlyMap<string, string> }

/** The rules of a style sheet in order, with the media query around each. */
function rulesOf(css: string): Rule[] {
	const rules: Rule[] = [];
	const open: string[] = [];
	let text = "";
	for (const token of css.replace(/\/\*[\s\S]*?\*\//g, "").split(/([{}])/)) {
		if (token === "{") open.push(text.slice(text.lastIndexOf(";") + 1).trim());
		else if (token === "}") {
			const selector = open.pop()!;
			if (!selector.startsWith("@") && text.trim()) rules.push({ selector, media: open.find((at) => at.startsWith("@media")) ?? null,
				declarations: new Map(text.split(";").filter((line) => line.includes(":")).map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()])) });
		} else { text = token; continue; }
		text = "";
	}
	return rules;
}

/** In the order web/index.html links them. */
const sheets = (m: Modules) => ["web/style.css", "web/workchat.css"].flatMap((file) => rulesOf(m.read(file)));
const names = (value: string) => value.includes(PICTURE);
const replacing = (rules: readonly Rule[]) => rules.filter((rule) => names(rule.declarations.get("content") ?? ""));

interface Element { readonly classes?: string; readonly attributes?: Readonly<Record<string, string>>; readonly root?: true }

const PART = /^\*|\.[\w-]+|#[\w-]+|\[[\w-]+="[^"]*"\]|:root|:not\(\[[\w-]+="[^"]*"\]\)|^[a-z]+/g;

function compound(element: Element, selector: string): boolean {
	const parts = selector.match(PART) ?? [];
	ok(parts.join("") === selector, `a selector this guard does not read: ${selector}`);
	const has = (text: string) => { const [, name, value] = /\[([\w-]+)="([^"]*)"\]/.exec(text)!; return element.attributes?.[name!] === value; };
	return parts.every((part) => part === "*" ? true
		: part === ":root" ? element.root === true
		: part.startsWith(":not") ? !has(part)
		: part.startsWith("[") ? has(part)
		: part.startsWith(".") ? (element.classes ?? "").split(" ").includes(part.slice(1))
		: part.startsWith("#") ? element.attributes?.id === part.slice(1)
		: element.attributes?.tag === part);
}

/** Whether the last element of the chain matches a selector; a child step counts as any descendant, which no place here can tell apart. */
function matches(chain: readonly Element[], selector: string): boolean {
	const steps = selector.split(/\s+/).filter((step) => step !== ">");
	if (!compound(chain.at(-1)!, steps.at(-1)!)) return false;
	let above = chain.length - 2;
	for (let i = steps.length - 2; i >= 0; i--, above--) {
		while (above >= 0 && !compound(chain[above]!, steps[i]!)) above--;
		if (above < 0) return false;
	}
	return true;
}

/** Classes, attributes and pseudo-classes count alike; the element names are too few here to decide anything. */
const weight = (selector: string) => (selector.match(/\.[\w-]+|\[|:root/g)?.length ?? 0) * 100 + (selector.match(/(?:^|\s)[a-z]+/g)?.length ?? 0);

/** The winning value of [property] for the last element of the chain, when the device prefers [device]. */
function cascade(rules: readonly Rule[], chain: readonly Element[], property: string, device: string): string | null {
	let best: { value: string; weight: number } | null = null;
	for (const rule of rules) {
		const value = rule.declarations.get(property);
		if (value === undefined || (rule.media !== null && rule.media !== `@media (prefers-color-scheme: ${device})`)) continue;
		// The other contents of a page (the marks of ::before) have selectors of their own and put no picture anywhere.
		if (property === "content" && !names(value)) continue;
		for (const selector of rule.selector.split(",")) {
			if (!matches(chain, selector.trim())) continue;
			const w = weight(selector.trim());
			if (!best || w >= best.weight) best = { value, weight: w };
		}
	}
	return best?.value ?? null;
}

/** Each place that shows the agent, as the chain of its elements, its view, and its ground: the page's own, or one that is the same in both looks. */
const PLACES: readonly { name: string; chain: readonly Element[]; view: keyof typeof VIEWS; ground: Look | "page"; mouth: boolean }[] = [
	{ name: "side bar", chain: [{ classes: "avatar agent-avatar" }], view: "small-ground", ground: "page", mouth: false },
	{ name: "chat row on the dark badge", chain: [{ classes: "msg" }, { classes: "avatar bot-avatar" }], view: "", ground: "dark", mouth: true },
	{ name: "chat of a work", chain: [{ classes: "workchat" }, { classes: "msg" }, { classes: "avatar wc-avatar" }], view: "ground", ground: "light", mouth: true },
	{ name: "editor preview", chain: [{ classes: "icon-editor" }], view: "ground", ground: "page", mouth: true },
	{ name: "head", chain: [{ classes: "chat-head" }], view: "", ground: "dark", mouth: true },
];
const IMAGE: Readonly<Record<string, string>> = { "editor preview": "icon-editor-preview", head: "head-avatar" };

/** What the browser draws for one place on a page with the look [look]: the address a rule puts there, else the image's own, and the look the image has. */
function drawn(rules: readonly Rule[], place: (typeof PLACES)[number], src: string, look: Look): { address: string; look: string } {
	const chain = [{ root: true as const }, ...place.chain, { classes: IMAGE[place.name], attributes: { tag: "img", src } }];
	const value = cascade(rules, chain, "content", look);
	const address = value === null ? src : /^url\("([^"]*)"\)$/.exec(value)?.[1];
	ok(address, `a picture this guard does not read: ${value}`);
	return { address, look: cascade(rules, chain, "color-scheme", look) ?? look };
}

const LOOKS: readonly Look[] = ["light", "dark"];

// ---- The guards ----

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Z01 every view a style sheet names exists in the picture", run(m) {
		const { views } = picture(m.read(`web/${PICTURE}`));
		const named = sheets(m).flatMap((rule) => [...rule.declarations.values()])
			.flatMap((value) => [...value.matchAll(/zigmini-profile\.svg#([\w-]+)/g)].map((match) => match[1]!));
		ok(named.length > 0);
		deepStrictEqual(named.filter((name) => !views.has(name)), []);
		deepStrictEqual([...views.keys()].sort(), Object.keys(VIEWS).sort());
	} },
	{ name: "Z02 the box of each view holds one whole Zig, and it fills most of the box", run(m) {
		const { views, shown } = picture(m.read(`web/${PICTURE}`));
		for (const [name, [left, top, right, bottom]] of views) {
			const [zig, ...more] = shown(name);
			ok(zig && more.length === 0, `view "${name}" shows ${shown(name).length} Zigs`);
			const [l, t, r, b] = zig.box;
			ok(l >= left && t >= top && r <= right && b <= bottom, `view "${name}" cuts Zig`);
			ok((r - l) / (right - left) > 0.6 && (b - t) / (bottom - top) > 0.6, `view "${name}" shows Zig too small`);
			ok(Math.abs((l - left) - (right - r)) < 0.1 * (right - left), `view "${name}" has Zig off its middle`);
		}
	} },
	{ name: "Z03 the bolt of a ground view is the darker one on a light page alone, the others keep the lighter, and the body is one colour", run(m) {
		const { shown } = picture(m.read(`web/${PICTURE}`));
		for (const [name, { ground }] of Object.entries(VIEWS)) deepStrictEqual(shown(name).map(({ body, bolt }) => [name, body, bolt]),
			[[name, BODY, { light: ground ? BOLT_ON_LIGHT : BOLT_ON_DARK, dark: BOLT_ON_DARK }]]);
	} },
	{ name: "Z04 the small view has no mouth and the others have one", run(m) {
		const { shown } = picture(m.read(`web/${PICTURE}`));
		for (const [name, { small }] of Object.entries(VIEWS)) deepStrictEqual(shown(name).map(({ mouth }) => [name, mouth]), [[name, !small]]);
	} },
	{ name: "Z05 each place shows its view, with the bolt that fits its ground on a light and on a dark page: the rows of both conversations have a mouth, and the menu has none", run(m) {
		const rules = sheets(m), { shown } = picture(m.read(`web/${PICTURE}`));
		for (const place of PLACES) for (const page of LOOKS) {
			const { address, look } = drawn(rules, place, PICTURE, page);
			deepStrictEqual([place.name, page, address], [place.name, page, place.view ? `${PICTURE}#${place.view}` : PICTURE]);
			const ground = place.ground === "page" ? page : place.ground;
			deepStrictEqual([place.name, page, shown(place.view).map(({ bolt, mouth }) => [bolt[look as Look], mouth])], [place.name, page, [[ground === "light" ? BOLT_ON_LIGHT : BOLT_ON_DARK, place.mouth]]]);
		}
	} },
	{ name: "Z06 every rule that replaces the picture names the built-in address, so a user's own picture stays", run(m) {
		const rules = sheets(m), replaced = replacing(rules);
		ok(replaced.length > 0);
		for (const rule of replaced) for (const selector of rule.selector.split(","))
			ok(selector.trim().split(/\s+/).at(-1)!.includes(`[src="${PICTURE}"]`), `${selector} reaches other pictures`);
		for (const place of PLACES) for (const page of LOOKS) deepStrictEqual([place.name, drawn(rules, place, m.userIcon, page).address], [place.name, m.userIcon]);
	} },
	{ name: "Z07 the page, the profile and the work status drawing name one address, and the file is there", run(m) {
		const page = [...m.read("web/index.html").matchAll(/<img[^>]*>/g)].map(([img]) => img)
			.filter((img) => /agent-avatar|head-avatar/.test(img) || img.includes("zigmini")).map((img) => attribute(img, "src"));
		const gl = /const ICON_URL = "([^"]*)";/.exec(m.read("web/workstatus-gl.js"))?.[1];
		ok(page.length >= 2);
		deepStrictEqual([...new Set([...m.builtIn, gl, ...page])], [PICTURE]);
		ok(existsSync(join(m.root, "web", PICTURE)));
	} },
	{ name: "Z09 every page names the icon of its tab, where Zig stands on a dark ground of its own, without a mouth", run(m) {
		for (const page of ["web/index.html", "web/onboarding-bootstrap/index.html"])
			deepStrictEqual([page, ...[...m.read(page).matchAll(/<link rel="icon"[^>]*>/g)].map(([link]) => [attribute(link, "type"), attribute(link, "href")])], [page, ["image/svg+xml", `/${TAB}`]]);
		const svg = m.read(`web/${TAB}`);
		deepStrictEqual(attribute(/<svg[^>]*>/.exec(svg)![0], "viewBox"), "0 0 100 100");
		// Light tabs would swallow the bolt, so the ground comes first, covers the whole tile and is dark from end to end.
		const [ground] = /<rect [^>]*fill="[^"]*"[^>]*>/.exec(svg)!;
		deepStrictEqual([attribute(ground, "width"), attribute(ground, "height"), attribute(ground, "fill")], ["100", "100", "url(#ground)"]);
		ok(svg.indexOf(ground) < svg.indexOf(BODY));
		const stops = [...svg.matchAll(/stop-color="#(..)(..)(..)"/g)].map(([, r, g, b]) => 0.2126 * parseInt(r!, 16) + 0.7152 * parseInt(g!, 16) + 0.0722 * parseInt(b!, 16));
		ok(stops.length === 2 && stops.every((light) => light < 80), `the ground is ${stops.map(Math.round)} bright`);
		const [, x, y, scale] = /<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)">/.exec(svg)!.map(Number) as [number, number, number, number];
		const paths = [...svg.matchAll(/<path [^>]*>/g)].map(([path]) => path);
		deepStrictEqual(paths.map((path) => [attribute(path, "fill"), attribute(path, "stroke")]), [BODY, "#1E1838", "#fff", BOLT_ON_DARK].map((fill) => [fill, undefined]));
		// At 16px the pupils stand on the middle of a pixel, else both eyes blur.
		const pupils = attribute(paths[2]!, "d")!.split("z").filter(Boolean).map(outline).map(around);
		const middle = (low: number, high: number, at: number) => ((low + high) / 2 * scale + at) * 16 / 100;
		for (const [left, top, right, bottom] of pupils) for (const at of [middle(left, right, x), middle(top, bottom, y)])
			ok(Math.abs(at % 1 - 0.5) < 0.06, `a pupil stands at ${at.toFixed(2)}`);
		deepStrictEqual(pupils.length, 2);
	} },
	{ name: "Z08 every image address that the page, its scripts and its style sheets name exists in web/", run(m) {
		const web = join(m.root, "web");
		const files = readdirSync(web).filter((name) => /\.(?:js|css)$/.test(name) || name === "index.html");
		const addresses = files.flatMap((file) => [...m.read(`web/${file}`).matchAll(/["'(`]((?:\.?\/)?[\w./-]+\.(?:svg|png|jpe?g|webp|gif|ico))(?:[#?][^"'()`\s]*)?["')`]/g)]
			.map((match) => ({ file, address: match[1]! })));
		ok(addresses.some(({ address }) => address === PICTURE));
		deepStrictEqual(addresses.filter(({ address }) => !existsSync(join(web, address))), []);
	} },
];
