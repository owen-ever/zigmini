import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import type * as Profile from "../../web/profile.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for improvement 87 (the agent's chat bubbles follow the agent profile: name and icon). They take
// the module as a parameter so the mutation run can execute them against a mutated copy of web/profile.js. node:assert is
// used so a killed mutant does not fail the test.

export type Modules = typeof Profile;

const ICON_A = "/api/profile/icon?v=a1";
const ICON_B = "/api/profile/icon?v=b2";

/** A DOM-like element: the children, text and attributes the agent avatar and name functions read and write. */
export class FakeEl {
	children: FakeEl[] = [];
	text = "";
	alt = "";
	readonly attributes = new Map<string, string>();
	constructor(readonly tag: string, readonly parts: Record<string, FakeEl> = {}) {}
	/** Like the DOM: the children's text when there are children, else the element's own text. */
	get textContent(): string {
		return this.children.length ? this.children.map((child) => child.textContent).join("") : this.text;
	}
	/** Like the DOM: setting the text removes every child. */
	set textContent(value: string | null) {
		this.children = [];
		this.text = value ?? "";
	}
	querySelector(selectors: string): FakeEl | null {
		if (selectors === "img") return this.children.find((child) => child.tag === "img") ?? null;
		return this.parts[selectors] ?? null;
	}
	replaceChildren(...nodes: FakeEl[]): void {
		this.children = nodes;
		this.text = "";
	}
	getAttribute(name: string): string | null {
		return this.attributes.get(name) ?? null;
	}
	setAttribute(name: string, value: string): void {
		this.attributes.set(name, String(value));
	}
	get ownerDocument(): { createElement(tagName: string): FakeEl } {
		return { createElement: (tagName: string) => new FakeEl(tagName) };
	}
}

export function agentRow(name: string): FakeEl {
	const avatar = new FakeEl("div");
	avatar.textContent = "Z";
	const nameEl = new FakeEl("span");
	nameEl.textContent = name;
	return new FakeEl("div", { ".bot-avatar": avatar, ".msg-name.bot": nameEl });
}

export function systemRow(text: string): FakeEl {
	const row = new FakeEl("div");
	row.textContent = text;
	return row;
}

const avatarOf = (row: FakeEl) => row.querySelector(".bot-avatar")!;
const nameOf = (row: FakeEl) => row.querySelector(".msg-name.bot")!;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "without-an-icon-the-avatar-is-the-default-zig-picture-not-a-letter", run: (m) => {
		strictEqual(m.DEFAULT_AGENT_AVATAR, "zigmini-profile.svg");
		for (const none of [null, undefined, ""]) {
			const avatar = new FakeEl("div");
			avatar.textContent = "Z";
			m.renderAgentAvatar(avatar, none);
			strictEqual(avatar.children.length, 1);
			strictEqual(avatar.querySelector("img")!.getAttribute("src"), "zigmini-profile.svg");
			strictEqual(avatar.querySelector("img")!.alt, "");
			strictEqual(avatar.text, "");
		}
	} },
	{ name: "removing-the-icon-swaps-the-same-image-back-to-the-default-picture", run: (m) => {
		const avatar = new FakeEl("div");
		m.renderAgentAvatar(avatar, ICON_A);
		const img = avatar.querySelector("img")!;
		m.renderAgentAvatar(avatar, null);
		strictEqual(avatar.querySelector("img"), img);
		strictEqual(avatar.children.length, 1);
		strictEqual(img.getAttribute("src"), "zigmini-profile.svg");
		m.renderAgentAvatar(avatar, ICON_B);
		strictEqual(img.getAttribute("src"), ICON_B);
	} },
	{ name: "an-icon-becomes-one-image-with-the-icon-source-and-an-empty-alt", run: (m) => {
		const avatar = new FakeEl("div");
		avatar.textContent = "Z";
		m.renderAgentAvatar(avatar, ICON_A);
		strictEqual(avatar.children.length, 1);
		const img = avatar.querySelector("img")!;
		strictEqual(img.tag, "img");
		strictEqual(img.getAttribute("src"), ICON_A);
		strictEqual(img.alt, "");
		strictEqual(avatar.text, "");
	} },
	{ name: "the-same-icon-keeps-the-image-and-a-new-icon-swaps-its-source-in-place", run: (m) => {
		const avatar = new FakeEl("div");
		m.renderAgentAvatar(avatar, ICON_A);
		const img = avatar.querySelector("img")!;
		m.renderAgentAvatar(avatar, ICON_A);
		strictEqual(avatar.querySelector("img"), img);
		strictEqual(avatar.children.length, 1);
		strictEqual(img.getAttribute("src"), ICON_A);
		m.renderAgentAvatar(avatar, ICON_B);
		strictEqual(avatar.querySelector("img"), img);
		strictEqual(img.getAttribute("src"), ICON_B);
		notStrictEqual(img.getAttribute("src"), ICON_A);
	} },
	{ name: "an-agent-text-icon-replaces-the-picture-and-a-picture-replaces-the-text", run: (m) => {
		// bug 284: a custom agent's avatar is its emoji or first letter; main's rows keep the picture.
		const avatar = new FakeEl("div");
		m.renderAgentAvatar(avatar, ICON_A);
		m.renderAgentAvatar(avatar, ICON_A, "🎯");
		strictEqual(avatar.children.length, 0);
		strictEqual(avatar.querySelector("img"), null);
		strictEqual(avatar.textContent, "🎯");
		m.renderAgentAvatar(avatar, null, "면");
		strictEqual(avatar.textContent, "면");
		strictEqual(avatar.children.length, 0);
		m.renderAgentAvatar(avatar, ICON_B);
		strictEqual(avatar.children.length, 1);
		strictEqual(avatar.querySelector("img")!.getAttribute("src"), ICON_B);
		strictEqual(avatar.text, "");
		m.renderAgentAvatar(avatar, undefined, "◎");
		strictEqual(avatar.querySelector("img"), null);
		strictEqual(avatar.textContent, "◎");
		for (const none of [null, undefined, ""]) {
			const plain = new FakeEl("div");
			plain.textContent = "Z";
			m.renderAgentAvatar(plain, ICON_A, none);
			strictEqual(plain.querySelector("img")!.getAttribute("src"), ICON_A);
			strictEqual(plain.text, "");
		}
		const rows = [agentRow("지그"), systemRow("안내"), agentRow("지그")];
		m.iconAgentRows(rows, null, "🎯");
		strictEqual(avatarOf(rows[0]!).textContent, "🎯");
		strictEqual(avatarOf(rows[2]!).textContent, "🎯");
		strictEqual(avatarOf(rows[0]!).querySelector("img"), null);
		strictEqual(rows[1]!.textContent, "안내");
		m.iconAgentRows(rows, ICON_A);
		strictEqual(avatarOf(rows[0]!).querySelector("img")!.getAttribute("src"), ICON_A);
		strictEqual(avatarOf(rows[2]!).text, "");
	} },
	{ name: "agent-rows-take-the-new-name-and-a-row-without-one-is-left-alone", run: (m) => {
		const rows = [agentRow("지그"), systemRow("zigmini가 작업을 시작했습니다."), agentRow("지그")];
		m.nameAgentRows(rows, "바리");
		strictEqual(nameOf(rows[0]!).textContent, "바리");
		strictEqual(nameOf(rows[2]!).textContent, "바리");
		strictEqual(rows[1]!.textContent, "zigmini가 작업을 시작했습니다.");
		strictEqual(avatarOf(rows[0]!).textContent, "Z");
	} },
	{ name: "agent-rows-redraw-their-avatars-for-the-icon-and-back-to-the-default-picture", run: (m) => {
		const rows = [agentRow("지그"), systemRow("안내"), agentRow("지그")];
		m.iconAgentRows(rows, ICON_A);
		strictEqual(avatarOf(rows[0]!).querySelector("img")!.getAttribute("src"), ICON_A);
		strictEqual(avatarOf(rows[2]!).querySelector("img")!.getAttribute("src"), ICON_A);
		strictEqual(nameOf(rows[0]!).textContent, "지그");
		m.iconAgentRows(rows, null);
		strictEqual(avatarOf(rows[0]!).querySelector("img")!.getAttribute("src"), "zigmini-profile.svg");
		strictEqual(avatarOf(rows[2]!).querySelector("img")!.getAttribute("src"), "zigmini-profile.svg");
		strictEqual(rows[1]!.textContent, "안내");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/profile.js", anchor: "export function renderAgentAvatar" },
	{ file: "web/profile.js", anchor: "export function nameAgentRows" },
	{ file: "web/profile.js", anchor: "export function iconAgentRows" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "profile.js")) as Modules;
