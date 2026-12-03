/**
 * Agent isolation todo 20: a simulated Aside browser that runs the adapter's real REPL scripts (host/omo-bridge/agent-aside.ts).
 *
 * The script text the adapter writes runs unchanged as an async function body with the Aside REPL globals it uses (listBrowserTabs,
 * openTab, attachBrowserTab, closeTab). page.evaluate() serializes the page function the way Playwright does (its source text) and runs
 * it against a small document model, so the template's own checks decide what is read, clicked or navigated. A tab belongs to the REPL
 * process that opened it: closeTab() from another process only detaches (measured on the real CLI, 294 item 15 D5). Every page-side
 * effect is counted in `events`; hooks let a test change the browser at an exact point of a script.
 */
export interface SimElement {
	/** Ignored: refs come from the adapter's own page function. */
	readonly ref?: string;
	readonly tag: string;
	readonly role?: string;
	readonly name: string;
	/** Anchor target URL (resolved against the tab URL) and link target. */
	readonly href?: string;
	readonly target?: string;
	/** The owning form's action (resolved) and target, and the control's own formaction override. */
	readonly form?: { readonly action: string; readonly target?: string };
	readonly formAction?: string;
	readonly formTarget?: string;
	readonly formMethod?: string;
	/** A label's control (label for=): a click on the label activates it; the label's form is the control's. */
	readonly control?: SimElement;
	/** button/input type (a button without one submits its form). */
	readonly type?: string;
	readonly hidden?: boolean;
	/** An SVG element: tagName keeps its case and `.href` is an SVGAnimatedString, not a URL string (todo 20 attempt 2, V20-2). */
	readonly ns?: "svg";
	/** An XML namespace prefix (`svg:a` in an XHTML page): tagName carries it, localName does not. */
	readonly prefix?: string;
	/** The href is the xlink:href attribute (getAttributeNS), not href. */
	readonly xlink?: boolean;
	/** The element is inside this element (a link around a span, for example). */
	readonly parent?: SimElement;
	/** Elements inside this one; a click at its center reaches the first link or submit control among them. */
	readonly children?: readonly SimElement[];
}

export interface SimTab {
	url: string;
	title: string;
	text: string;
	items: SimElement[];
	frames: number;
	/** The REPL process that opened the tab; absent for the user's own tabs. */
	owner?: number;
	/** Document generation: a navigation starts a new document (performance.timeOrigin). */
	doc?: number;
	/** An XHTML document (application/xhtml+xml): tagName is lower-case like localName. */
	xhtml?: boolean;
	/** The target of the document's <base target> element. */
	baseTarget?: string;
}

export interface SimEvents {
	/** One entry per page-side DOM evaluation, by target id. */
	readonly dom: string[];
	/** `<targetId>:<index>:click` or `<targetId>:<index>:fill=<text>`. */
	readonly actions: string[];
	readonly navigations: string[];
	readonly opened: string[];
	readonly closed: string[];
}

export type SimBody = "list_tabs" | "open_owned" | "read" | "screenshot" | "navigate_owned" | "act" | "close_owned";

export interface SimHooks {
	/** The script is about to run (after every host-side check, before any page access). */
	beforeScript?(body: SimBody, values: Record<string, unknown>): void | Promise<void>;
	afterEvaluate?(id: string, body: SimBody): void | Promise<void>;
	/** A click or fill of `id` is about to run / ran. */
	beforeAction?(id: string): void | Promise<void>;
	afterAction?(id: string): void | Promise<void>;
	/** openTab() created its tab and has not returned yet. */
	duringOpen?(): void | Promise<void>;
	/** The script ended (its result line, if any, is printed). */
	afterScript?(body: SimBody, values: Record<string, unknown>): void | Promise<void>;
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (...values: unknown[]) => Promise<unknown>;

const resolveUrl = (value: string, base: string): string => {
	try { return new URL(value, base).href; } catch { return value; }
};

export class AsideBrowserSim {
	readonly tabs: Map<string, SimTab>;
	readonly events: SimEvents = { dom: [], actions: [], navigations: [], opened: [], closed: [] };
	hooks: SimHooks = {};
	next = 100;
	/** open_owned lands on this URL instead of the requested one (a redirect). */
	openRedirect: string | null = null;
	/** A goto/openTab of the key lands on `to` (a server redirect); `timeout`: the call then throws as the real CLI does on a slow page. */
	readonly redirects = new Map<string, { readonly to: string; readonly timeout?: boolean }>();
	/** What a page openTab() opens shows. */
	openPage: Pick<SimTab, "title" | "text" | "items"> = { title: "owned", text: "owned page", items: [] };
	private clock = 1;

	constructor(tabs: Map<string, SimTab> = new Map()) {
		this.tabs = tabs;
	}

	navigate(id: string, url: string): void {
		const tab = this.tabs.get(id);
		if (!tab) throw new Error(`sim_no_tab:${id}`);
		tab.url = url;
		tab.doc = this.clock++;
		this.events.navigations.push(`${id}:${url}`);
	}

	/** Runs one script as REPL process `session`; returns the printed lines. A throw prints the session wrapper's error line. */
	async run(script: string, body: SimBody, values: Record<string, unknown>, session: number): Promise<string[]> {
		const lines: string[] = [];
		const console = { log: (...parts: unknown[]) => { lines.push(parts.map(String).join(" ")); } };
		await this.hooks.beforeScript?.(body, values);
		try {
			await new AsyncFunction("listBrowserTabs", "openTab", "attachBrowserTab", "closeTab", "console", script)(
				async () => [...this.tabs].map(([targetId, tab]) => ({ targetId, url: tab.url, title: tab.title, active: false })),
				async (url: string) => {
					const id = `T${this.next++}`;
					this.tabs.set(id, { url: this.openRedirect ?? this.redirects.get(url)?.to ?? url, ...structuredClone(this.openPage), frames: 0, owner: session, doc: this.clock++ });
					this.events.opened.push(id);
					await this.hooks.duringOpen?.();
					return this.page(id, session, body);
				},
				async (id: string) => {
					if (!this.tabs.has(id)) throw new Error(`No tab with targetId ${id}`);
					return this.page(id, session, body);
				},
				async (page: { readonly targetId: string }) => {
					const tab = this.tabs.get(page.targetId);
					if (tab && tab.owner === session) {
						this.tabs.delete(page.targetId);
						this.events.closed.push(page.targetId);
					}
				},
				console,
			);
		} catch (error) {
			lines.push(`ZGW_ASIDE_ERROR ${String((error as Error)?.message ?? error).slice(0, 300)}`);
		}
		await this.hooks.afterScript?.(body, values);
		return lines;
	}

	private page(id: string, session: number, body: SimBody) {
		const sim = this;
		const tab = () => {
			const found = sim.tabs.get(id);
			if (!found) throw new Error("Target page, context or browser has been closed");
			return found;
		};
		const elementsOf = (current: SimTab) => current.items.map((item) => sim.element(item, current));
		return {
			targetId: id,
			session,
			url: () => tab().url,
			async evaluate(fn: (arg: unknown) => unknown, arg: unknown): Promise<unknown> {
				const current = tab();
				sim.events.dom.push(id);
				const documentModel = {
					title: current.title,
					baseURI: current.url,
					querySelector: (selector: string) => selector === "base[target]" && current.baseTarget !== undefined ? { getAttribute: () => current.baseTarget } : null,
					body: { innerText: current.text },
					querySelectorAll: (selector: string) => selector === "iframe,frame" ? Array.from({ length: current.frames }, () => ({})) : elementsOf(current),
				};
				const pageFunction = new Function("document", "location", "performance", `return (${fn.toString()});`)(
					documentModel, { href: current.url }, { timeOrigin: current.doc ?? 0 }) as (arg: unknown) => unknown;
				const value = structuredClone(await pageFunction(arg));
				await sim.hooks.afterEvaluate?.(id, body);
				return value;
			},
			locator(_selector: string) {
				return {
					nth(at: number) {
						const act = async (kind: "click" | { fill: string }) => {
							await sim.hooks.beforeAction?.(id);
							const current = tab();
							const item = current.items[at];
							if (!item) throw new Error("locator resolved to no element");
							sim.events.actions.push(`${id}:${at}:${kind === "click" ? "click" : `fill=${kind.fill}`}`);
							if (kind === "click") {
								const { destination, newContext } = sim.reach(item, current);
								if (destination !== null && !destination.startsWith("javascript:")) {
									if (newContext === "" || newContext === "_self" || newContext === "_top" || newContext === "_parent") sim.navigate(id, sim.redirects.get(destination)?.to ?? destination);
									else {
										const popup = `T${sim.next++}`;
										sim.tabs.set(popup, { url: destination, title: "popup", text: "popup", items: [], frames: 0, doc: sim.clock++ });
										sim.events.opened.push(popup);
									}
								}
							}
							await sim.hooks.afterAction?.(id);
						};
						return { click: () => act("click"), fill: (text: string) => act({ fill: text }) };
					},
				};
			},
			async screenshot(): Promise<Buffer> {
				tab();
				return Buffer.from("png");
			},
			async goto(url: string): Promise<void> {
				tab();
				const redirect = sim.redirects.get(url);
				sim.navigate(id, redirect?.to ?? url);
				if (redirect?.timeout) throw new Error("Timed out waiting for interactive page after 30000ms");
			},
		};
	}

	/** Where a click on `item` goes: the first link or submit control inside it, else itself; then its nearest link, else its form. */
	reach(item: SimElement, tab: SimTab): { destination: string | null; newContext: string } {
		const submits = (e: SimElement) => (e.tag === "button" && (e.type ?? "submit") === "submit") || (e.tag === "input" && ["submit", "image"].includes(e.type ?? ""));
		const reached = item.children?.find((child) => child.href !== undefined || submits(child)) ?? (item.tag === "label" && item.control ? item.control : item);
		let link: SimElement | undefined = reached;
		while (link && link.href === undefined) link = link.parent;
		if (link) return { destination: resolveUrl(link.href as string, tab.url), newContext: link.target ?? tab.baseTarget ?? "" };
		if (reached.form && submits(reached)) {
			return { destination: resolveUrl(reached.formAction ?? reached.form.action, tab.url), newContext: reached.formTarget ?? reached.form.target ?? tab.baseTarget ?? "" };
		}
		return { destination: null, newContext: "" };
	}

	private element(item: SimElement, tab: SimTab): Record<string, unknown> {
		const svg = item.ns === "svg";
		const owner = item.tag === "label" ? item.control?.form : item.form;
		const form = owner && !svg ? { action: resolveUrl(owner.action, tab.url), target: owner.target ?? "",
			getAttribute: (name: string) => (name === "action" ? owner.action : name === "target" ? owner.target ?? null : null) } : null;
		const href = item.href === undefined ? undefined : svg ? { baseVal: item.href, animVal: item.href } : resolveUrl(item.href, tab.url);
		return {
			tagName: item.prefix ? `${item.prefix}:${item.tag}` : tab.xhtml || svg ? item.tag : item.tag.toUpperCase(),
			localName: item.tag,
			innerText: item.name,
			href,
			target: item.target ?? "",
			form,
			control: item.control ? this.element(item.control, tab) : null,
			formAction: item.formAction !== undefined ? resolveUrl(item.formAction, tab.url) : tab.url,
			formTarget: item.formTarget ?? "",
			parentElement: item.parent ? this.element(item.parent, tab) : null,
			querySelectorAll: () => (item.children ?? []).map((child) => this.element(child, tab)),
			getClientRects: () => (item.hidden ? [] : [{}]),
			getAttribute: (name: string) => {
				if (name === "role") return item.role || null;
				if (name === "formaction") return item.formAction ?? null;
				if (name === "formtarget") return item.formTarget ?? null;
				if (name === "formmethod") return item.formMethod ?? null;
				if (name === "href") return item.xlink ? null : item.href ?? null;
				if (name === "target") return item.target ?? null;
				if (name === "type") return item.type ?? null;
				return null;
			},
			getAttributeNS: (ns: string, name: string) => (ns === "http://www.w3.org/1999/xlink" && name === "href" && item.xlink ? item.href ?? null : null),
		};
	}
}
