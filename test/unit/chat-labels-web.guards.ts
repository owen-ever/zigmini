import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dictionary } from "../../web/i18n.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for bug 260: the labels app.js puts on chat messages (the read marker, message tags and the
// thinking summary) follow a language change. app.js draws the page at import, so the guards run the named functions
// over a small fake DOM, and switch the language with the real setLanguage over that DOM (applyI18n walks it).

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly i18n: typeof WebI18n;
	/** The dictionary of web/i18n/main.js. */
	readonly strings: Dictionary;
}

const I18N_ATTRS = ["data-i18n", "data-i18n-tip", "data-i18n-attr"];

class FakeNode {
	parent: FakeNode | null = null;
	readonly children: FakeNode[] = [];
	readonly dataset: Record<string, string> = {};
	className = "";
	textContent = "";
	open = false;
	/** Only the transcript root sets this; a node is connected when its root chain ends there. */
	attached = false;
	constructor(readonly tag = "") {}
	get isConnected(): boolean {
		return this.attached || this.parent?.isConnected === true;
	}
	getAttribute(name: string): string | null {
		return name === "data-i18n" ? this.dataset.i18n ?? null : null;
	}
	setAttribute(name: string, value: string): void {
		throw new Error(`unexpected_set_attribute:${name}=${value}`);
	}
	append(...nodes: FakeNode[]): void {
		for (const node of nodes) this.adopt(node, this.children.length);
	}
	insertBefore(node: FakeNode, ref: FakeNode | null): void {
		const at = ref ? this.children.indexOf(ref) : -1;
		this.adopt(node, at < 0 ? this.children.length : at);
	}
	remove(): void {
		this.parent?.children.splice(this.parent.children.indexOf(this), 1);
		this.parent = null;
	}
	querySelector(selector: string): FakeNode | null {
		const className = selector.replace(/^\./, "");
		return this.walk().find((node) => node !== this && node.className.split(" ").includes(className)) ?? null;
	}
	querySelectorAll(): FakeNode[] {
		return this.walk().filter((node) => node !== this && I18N_ATTRS.some((name) => node.getAttribute(name) !== null));
	}
	matches(): boolean {
		return false;
	}
	private adopt(node: FakeNode, at: number): void {
		node.remove();
		node.parent = this;
		this.children.splice(Math.min(at, this.children.length), 0, node);
	}
	private walk(): FakeNode[] {
		return [this, ...this.children.flatMap((child) => child.walk())];
	}
}

/** A transcript root that is in the page, and a document whose language switch walks it. */
function page() {
	const transcript = Object.assign(new FakeNode("div"), { attached: true });
	const document = {
		documentElement: { lang: "" },
		createElement: (tag: string) => new FakeNode(tag),
		querySelectorAll: () => transcript.querySelectorAll(),
		matches: () => false,
	};
	return { transcript, document };
}

/** A message row whose body has a `.msg-head`, appended to the transcript. */
function messageHead(transcript: FakeNode) {
	const body = new FakeNode("div");
	const head = Object.assign(new FakeNode("div"), { className: "msg-head" });
	body.append(head);
	transcript.append(body);
	return { body, head };
}

function korean(m: Modules): void {
	m.i18n.registerStrings(m.strings);
	m.i18n.setLanguage("ko", null);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-read-marker-follows-a-language-change-and-a-re-attached-marker-is-drawn-in-the-current-language", run: (m) => {
		korean(m);
		const { transcript, document } = page();
		const readReceipt = { el: null as FakeNode | null, seq: -1 };
		const { markRead } = appFunctions<{ markRead: (body: FakeNode, seq: unknown) => void }>(m.app, ["markRead"], { readReceipt, document, t: m.i18n.t });
		try {
			const first = messageHead(transcript);
			markRead(first.body, 10);
			const marker = first.head.children[0]!;
			deepStrictEqual([marker.className, marker.textContent, marker.getAttribute("data-i18n")], ["msg-read", "읽음", "chat.read"]);
			// A language change redraws the marker that is already in the transcript.
			m.i18n.setLanguage("en", document);
			strictEqual(marker.textContent, "Read");
			// A newer message takes the same marker, still in the current language; an older page never takes it back.
			const second = messageHead(transcript);
			markRead(second.body, 11);
			deepStrictEqual([first.head.children.length, second.head.children, marker.textContent], [0, [marker], "Read"]);
			const older = messageHead(transcript);
			markRead(older.body, 5);
			markRead(older.body, undefined);
			markRead(older.body, 11);
			deepStrictEqual([older.head.children.length, second.head.children], [0, [marker]]);
			// A cleared transcript: the detached marker misses the next switch, and is drawn again when it comes back.
			second.body.remove();
			m.i18n.setLanguage("ko", document);
			strictEqual(marker.textContent, "Read");
			const fresh = messageHead(transcript);
			markRead(fresh.body, 3);
			deepStrictEqual([fresh.head.children, marker.textContent, readReceipt.seq], [[marker], "읽음", 3]);
			m.i18n.setLanguage("en", document);
			strictEqual(marker.textContent, "Read");
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "a-message-tag-is-drawn-from-its-key-and-follows-a-language-change", run: (m) => {
		korean(m);
		const { transcript, document } = page();
		const { messageRow } = appFunctions<{ messageRow: (opts: { who: string; bot: boolean; ts?: string; tag?: string }) => FakeNode }>(m.app, ["messageRow"], {
			document, t: m.i18n.t, out: (row: FakeNode) => transcript.append(row), renderAgentAvatar: () => {}, bubbleIconUrl: () => "",
			nicknameInitial: (name: string) => name.slice(0, 1), nickname: "Owner", timeLabel: () => "10:00",
		});
		try {
			const tags = (["chat.tag.notice", "chat.tag.voice", "approval.question", "approval.permissionRequest"] as const).map((key) => {
				const tag = messageRow({ who: "Zig", bot: true, tag: key }).querySelector(".msg-tag")!;
				deepStrictEqual([tag.className, tag.getAttribute("data-i18n"), tag.textContent], ["msg-tag", key, m.strings.ko[key]]);
				return tag;
			});
			strictEqual(messageRow({ who: "Owner", bot: false }).querySelector(".msg-tag"), null);
			m.i18n.setLanguage("en", document);
			deepStrictEqual(tags.map((tag) => tag.textContent), ["Notice", "Voice", m.strings.en["approval.question"], m.strings.en["approval.permissionRequest"]]);
			m.i18n.setLanguage("ko", document);
			deepStrictEqual(tags.map((tag) => tag.textContent), ["안내", "음성", m.strings.ko["approval.question"], m.strings.ko["approval.permissionRequest"]]);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "the-thinking-summary-is-made-once-and-follows-a-language-change", run: (m) => {
		korean(m);
		const { transcript, document } = page();
		const { thinkingBlock } = appFunctions<{ thinkingBlock: (item: { body: FakeNode; text: FakeNode; thinking?: FakeNode }) => FakeNode }>(m.app, ["thinkingBlock"], { document, t: m.i18n.t });
		try {
			const body = new FakeNode("div");
			const text = new FakeNode("div");
			body.append(text);
			transcript.append(body);
			const item = { body, text } as { body: FakeNode; text: FakeNode; thinking?: FakeNode };
			const pre = thinkingBlock(item);
			const box = body.children[0]!;
			const label = box.children[0]!;
			deepStrictEqual([box.tag, box.className, box.open, body.children.length, body.children[1] === text], ["details", "thinking", true, 2, true]);
			deepStrictEqual([label.tag, label.getAttribute("data-i18n"), label.textContent, pre.className, box.children[1] === pre], ["summary", "chat.thinking", "생각", "thinking-text", true]);
			strictEqual(thinkingBlock(item), pre);
			strictEqual(body.children.length, 2);
			m.i18n.setLanguage("en", document);
			strictEqual(label.textContent, "thinking");
			ok(item.thinking === pre);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "function markRead(" },
	{ file: "web/app.js", anchor: "\tif (tag) {" },
	{ file: "web/app.js", anchor: "function thinkingBlock(" },
];

/** The shared operators change no plain assignment, so this run also deletes them and swaps the label keys. */
export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "assignment-deletion", pattern: /^\s*[\w.]+ (?:=|\?\?=) .*;$/g, replace: () => "" },
	{ name: "key-swap", pattern: /"chat\.(?:read|thinking)"/g, replace: () => '"chat.tag.notice"' },
	{ name: "value-swap", pattern: /\b(?:tag|seq)(?=;)/g, replace: (m) => (m === "tag" ? '"chat.tag.voice"' : "0") },
];

/** The app.js text and the i18n modules of a mutant tree (runMutant copies web/app.js, web/i18n.js and web/i18n/main.js). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	i18n: await import(join(root, "web/i18n.js")),
	strings: (await import(join(root, "web/i18n/main.js"))).default as Dictionary,
});
