import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as LastSent from "../../web/lastsent.js";
import type * as Reference from "../../web/reference.js";
import type * as SendMode from "../../web/sendmode.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeElement } from "./attachment-compose.machine.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";
import { load as loadSlash, type Modules as SlashModules, rig as composerRig } from "./slash-ime.guards.ts";

// Ultra send and Swarm send (work 013ff0d3): web/sendmode.js and the lines of web/app.js that connect it. The REAL module
// and the REAL functions of app.js run; only the DOM, the socket, the upload and the gateway's command list are stand-ins.
// The same cases watch the mutants of test/mutation/sendmode-web.test.ts.

export interface Modules extends Omit<SlashModules, "sendmode"> {
	readonly sendmode: typeof SendMode;
	readonly reference: typeof Reference;
	readonly lastsent: typeof LastSent;
}
export const load = async (src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js"));
	i18n.registerStrings((await import(join(root, "web/i18n/main.js"))).default);
	return {
		...await loadSlash(src, root),
		sendmode: await import(join(root, "web/sendmode.js")),
		reference: await import(join(root, "web/reference.js")),
		lastsent: await import(join(root, "web/lastsent.js")),
		app: readFileSync(join(root, "web/app.js"), "utf8"),
	};
};

type Mode = SendMode.SendMode;
type Command = { name: string; source: string };
const ULTRA: Command = { name: "skill:ultrawork", source: "skill" };
const SWARM: Command = { name: "skill:mass-ulw", source: "skill" };
const BOTH: readonly Command[] = [{ name: "goal", source: "extension" }, ULTRA, SWARM];

/** A fake element with the few layout and class members the two buttons use. */
class Node extends FakeElement {
	offsetWidth = 0;
	focused = 0;
	readonly classes = new Set<string>();
	readonly classList = {
		toggle: (name: string, on: boolean): void => { if (on) this.classes.add(name); else this.classes.delete(name); },
		contains: (name: string): boolean => this.classes.has(name),
	};
	/** Whether the element holds the focus (":focus"). */
	active = false;
	override readonly style = {
		props: new Map<string, string>(),
		setProperty(name: string, value: string): void { this.props.set(name, value); },
		getPropertyValue(name: string): string { return this.props.get(name) ?? ""; },
		removeProperty(name: string): void { this.props.delete(name); },
	};
	override focus(): void { this.focused += 1; }
	override matches(selector: string): boolean { return selector === ":focus" ? this.active : super.matches(selector); }
	cloneNode(deep = false): Node {
		const copy = new Node(this.tagName);
		copy.className = this.className;
		if (deep) copy.append(...this.children.map((child) => (child as Node).cloneNode(true)));
		return copy;
	}
	querySelector(selector: string): Node | null { return (this.querySelectorAll(selector)[0] as Node | undefined) ?? null; }
}

const LABEL_WIDTH: Readonly<Record<Mode, number>> = { ultra: 80, swarm: 60 };
function button(mode: Mode): Node {
	const el = new Node("button"), svg = new Node("svg"), txt = new Node("span"), label = new Node("span"), kbd = new Node("kbd");
	el.className = `send-mode ${mode}`;
	el.dataset.mode = mode;
	el.attrs.set("data-mode", mode);
	txt.className = "txt";
	svg.append(new Node("path"));
	label.offsetWidth = LABEL_WIDTH[mode];
	kbd.offsetWidth = 30;
	txt.append(label, kbd);
	el.append(svg, txt);
	return el;
}

interface Page { conv: string; draft: string; commands: readonly Command[] | null; blocked: boolean; loads: number; emptied: number; sent: Mode[]; mac: boolean }
/** The two buttons mounted over a fake group, with the page state a case changes. */
function mounted(m: Modules, over: Partial<Page> = {}) {
	const page: Page = { conv: "main", draft: "", commands: BOTH, blocked: false, loads: 0, emptied: 0, sent: [], mac: true, ...over };
	const group = new Node("div"), send = new Node("button"), input = new Node("textarea");
	const ultra = button("ultra"), swarm = button("swarm");
	group.append(ultra, swarm);
	const api = m.sendmode.mountSendModes(group as unknown as HTMLElement, {
		conv: () => page.conv, draft: () => page.draft, commands: () => page.commands, blocked: () => page.blocked,
		load: () => { page.loads += 1; }, emptied: () => { page.emptied += 1; }, send: (mode) => { page.sent.push(mode); },
		input: input as unknown as HTMLElement, sendButton: send as unknown as HTMLElement, lens: null, mac: page.mac,
	});
	/** Changes the page and draws again; the modes on show, or none while the group is closed. */
	const draw = (change: Partial<Page> = {}): Mode[] => {
		Object.assign(page, change);
		api.render();
		return group.classes.has("open") ? [ultra, swarm].filter((el) => !el.hidden).map((el) => el.dataset.mode as Mode) : [];
	};
	return { page, group, send, input, ultra, swarm, api, draw };
}

/** The composer's real send functions of app.js over a fake page; `frames` are the frames the socket took. */
function composer(m: Modules, over: { draft?: string; commands?: readonly Command[] | null; images?: string[]; refs?: number[]; online?: boolean; documents?: string[] } = {}) {
	const frames: { type: string; conv: string; data: Record<string, unknown> }[] = [];
	const lines: string[] = [], shown = { errors: 0, scrolls: 0, cleared: 0 };
	const loads: ((commands: readonly Command[] | null) => void)[] = [];
	const input = { value: over.draft ?? "", style: { height: "" }, readOnly: false };
	const state = { current: "main", sessionTransitions: new Set<string>() };
	const refs = { state: m.reference.createReferences() };
	for (const seq of over.refs ?? []) m.reference.addReference(refs.state, "main", { seq, role: "assistant", text: "source", images: [] });
	const slash = { omo: over.commands === undefined ? BOTH : over.commands, loading: null as Promise<void> | null, failed: false };
	const items = (over.images ?? []).map((name) => ({ file: { name }, url: name }));
	const draft = { conv: "main", items: (over.documents ?? []).map((id) => ({ id })), submission: null as null | Record<string, unknown>, notice: "" };
	const timers: (() => void)[] = [];
	const autoSend = { timer: null as unknown, left: 0 };
	const attach: Record<string, unknown> = { items, busy: false };
	const context: Record<string, unknown> = {
		state, refs, attach, slash, els: { input }, autoSend, AUTO_SEND_SECONDS: 3, sendButton: { textContent: "", classList: { add() {}, remove() {} } },
		withMode: m.sendmode.withMode, takesMode: m.sendmode.takesMode, offersMode: m.sendmode.offersMode,
		planSend: m.reference.planSend, inputData: m.reference.inputData, referenceSeqs: m.reference.referenceSeqs, clearReferences: m.reference.clearReferences,
		parseOptionCommand: () => null, applyOptionCommand: () => {}, t: m.t, URL: { revokeObjectURL() {} },
		renderReferences() {}, renderTray() {}, scrollToBottom: () => { shown.scrolls += 1; }, sendModes: { render() {} }, crypto,
		systemLine: (text: string, error = false) => { lines.push(text); if (error) shown.errors += 1; },
		uploadImage: async (file: { name: string }) => `stored-${file.name}`,
		setInterval: (tick: () => void) => { timers.push(tick); return timers.length; }, clearInterval: () => { shown.cleared += 1; },
		documents: { current: () => draft, ready: () => true, render() {}, close() {}, refuseSend() {}, composing: false },
		referencedDocuments: () => [],
		loadSlashCommands: () => {
			slash.loading ??= new Promise<void>((done) => { loads.push((commands) => { slash.omo = commands; slash.failed = commands === null; slash.loading = null; done(); }); });
		},
		send: (frame: { type: string; conv: string; data: Record<string, unknown> }) => { if (over.online === false) return false; frames.push(frame); return true; },
	};
	const app = appFunctions<{
		sendText: (mode?: Mode | null) => void; sendWithMode: (mode: Mode) => Promise<void>; sendDocumentComposition: (mode?: Mode | null) => Promise<void>; scheduleAutoSend: () => void;
	}>(m.app, ["sendText", "sendWithMode", "sendWithImages", "sendDocumentComposition", "transmitDocumentSubmission", "scheduleAutoSend", "cancelAutoSend", "renderSendButton"], context);
	const wiring = /^attach\.interceptSend = .*?^};$/ms.exec(m.app)?.[0];
	if (!wiring) throw new Error("app_intercept_missing");
	new Function("attach", "documents", "referencedDocuments", "sendDocumentComposition", wiring)(attach, context.documents, context.referencedDocuments, app.sendDocumentComposition);
	return { ...app, frames, lines, shown, loads, input, state, refs, slash, draft, timers, autoSend };
}

/** Lets the already settled promises of an upload or a command list run out; no clock is involved. */
const settled = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

const ENTER = { keyCode: 13 } as const;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "S01 a mode sends the skill command a user could type, and the chat shows the words without it", run(m) {
		const { withMode, splitMode } = m.sendmode;
		deepStrictEqual([withMode("ultra", "고쳐 줘"), withMode("swarm", "a\nb"), withMode(null, "plain")], ["/skill:ultrawork 고쳐 줘", "/skill:mass-ulw a\nb", "plain"]);
		deepStrictEqual(splitMode("/skill:ultrawork 고쳐 줘\n\n둘째 줄"), { mode: "ultra", text: "고쳐 줘\n\n둘째 줄" });
		deepStrictEqual(splitMode("/skill:mass-ulw\n나눠서"), { mode: "swarm", text: "나눠서" });
		// A bare command, another skill, a longer name and a command inside the text are shown as they were written.
		for (const text of ["/skill:ultrawork", "/skill:ultrawork  ", "/skill:mass-ulw-x go", "/skill:debugging go", "see /skill:ultrawork go", "그냥 글", ""]) deepStrictEqual(splitMode(text), { mode: null, text });
	} },
	{ name: "S02 the buttons stand while the draft holds words, and go when it is sent or cleared; a command never gets them", run(m) {
		const p = mounted(m);
		deepStrictEqual([p.draw(), p.draw({ draft: "  \n" }), p.page.loads], [[], [], 0]);
		deepStrictEqual(p.draw({ draft: "안" }), ["ultra", "swarm"]);
		deepStrictEqual(p.draw({ draft: "" }), []);
		for (const draft of ["/", "/goal x", "  /skill:ultrawork go"]) deepStrictEqual(p.draw({ draft }), [], draft);
		deepStrictEqual(p.draw({ draft: "a / b" }), ["ultra", "swarm"]);
		// A menu, a session change, an upload or a document being prepared.
		deepStrictEqual([p.draw({ blocked: true }), p.draw({ blocked: false })], [[], ["ultra", "swarm"]]);
	} },
	{ name: "S03 only a mode whose skill the conversation lists is offered, and the list is asked for with the first words", run(m) {
		const p = mounted(m, { commands: null, draft: "글" });
		deepStrictEqual([p.draw(), p.page.loads], [[], 1]);
		deepStrictEqual(p.draw({ commands: [ULTRA] }), ["ultra"]);
		deepStrictEqual(p.draw({ commands: [SWARM] }), ["swarm"]);
		deepStrictEqual(p.draw({ commands: [] }), []);
		deepStrictEqual(p.draw({ commands: [{ name: "skill:ultrawork", source: "prompt" }, { name: "skill:mass-ulw-x", source: "skill" }] }), []);
		// The pill is as wide as the widest label on show: icon, gaps, padding, label and shortcut.
		p.draw({ commands: BOTH });
		strictEqual(p.group.style.getPropertyValue("--w"), "182px");
		p.draw({ commands: [SWARM] });
		strictEqual(p.group.style.getPropertyValue("--w"), "162px");
	} },
	{ name: "S04 Escape puts the buttons away until that conversation's draft is empty again; another conversation keeps its own", run(m) {
		const p = mounted(m, { draft: "글" });
		p.draw();
		p.api.dismiss();
		strictEqual(p.group.classes.has("open"), false);
		deepStrictEqual(p.draw({ draft: "글을 더 씀" }), []);
		deepStrictEqual(p.draw({ conv: "agent", draft: "다른 대화" }), ["ultra", "swarm"]);
		deepStrictEqual(p.draw({ conv: "main", draft: "글을 더 씀" }), []);
		strictEqual(p.page.emptied, 0);
		deepStrictEqual([p.draw({ draft: "" }), p.page.emptied, p.draw({ draft: "새 글" })], [[], 1, ["ultra", "swarm"]]);
	} },
	{ name: "S05 a button sends its own mode, keeps the text field's focus on a pointer press, and names its shortcut for the platform", run(m) {
		const p = mounted(m, { draft: "글" });
		p.draw();
		let prevented = 0;
		p.ultra.dispatchEvent({ type: "pointerdown", preventDefault: () => { prevented += 1; } });
		p.ultra.dispatchEvent({ type: "click" });
		p.swarm.dispatchEvent({ type: "click" });
		deepStrictEqual([prevented, p.page.sent, p.input.focused], [1, ["ultra", "swarm"], 0]);
		// A press from the keyboard: the button goes away, so the focus returns to the text.
		p.swarm.active = true;
		p.swarm.dispatchEvent({ type: "click" });
		strictEqual(p.input.focused, 1);
		// The highlight follows the pointer inside the button and leaves with it.
		p.ultra.rect = { left: 100, top: 40, width: 157, height: 44 };
		const light = () => ["--mx", "--my"].map((name) => p.ultra.style.getPropertyValue(name));
		p.ultra.dispatchEvent({ type: "pointermove", clientX: 130, clientY: 50 });
		deepStrictEqual(light(), ["30px", "10px"]);
		p.ultra.dispatchEvent({ type: "pointerleave" });
		deepStrictEqual(light(), ["", ""]);
		deepStrictEqual([p.ultra, p.swarm].map((el) => el.querySelector("kbd")!.textContent), ["⌘↵", "⌥↵"]);
		const other = mounted(m, { mac: false });
		deepStrictEqual([other.ultra, other.swarm].map((el) => el.querySelector("kbd")!.textContent), ["Ctrl ↵", "Alt ↵"]);
	} },
	{ name: "S06 the arrow keys walk from the send button to the buttons on show and back, and Escape there returns to the text", run(m) {
		const p = mounted(m, { draft: "글", commands: BOTH });
		p.draw();
		const press = (el: Node, key: string): boolean => { let stopped = false; el.dispatchEvent({ type: "keydown", key, preventDefault: () => { stopped = true; } }); return stopped; };
		strictEqual(press(p.send, "ArrowUp"), true);
		deepStrictEqual([p.swarm.focused, p.ultra.focused], [1, 0]);
		press(p.swarm, "ArrowUp");
		press(p.ultra, "ArrowDown");
		press(p.swarm, "ArrowDown");
		deepStrictEqual([p.ultra.focused, p.swarm.focused, p.send.focused], [1, 2, 1]);
		strictEqual(press(p.ultra, "ArrowUp"), false);
		press(p.ultra, "Escape");
		deepStrictEqual([p.group.classes.has("open"), p.input.focused], [false, 1]);
		// While the group is closed the send button's arrow keys do nothing.
		strictEqual(press(p.send, "ArrowUp"), false);
	} },
	{ name: "S07 Enter is the plain send, Cmd or Ctrl+Enter Ultra, Option or Alt+Enter Swarm, and Shift+Enter a new line", run(m) {
		const r = composerRig(m);
		r.insert("글");
		strictEqual(r.keydown("Enter", ENTER), true);
		deepStrictEqual([r.counts.sends, r.modes], [1, []]);
		for (const extra of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) strictEqual(r.keydown("Enter", { ...ENTER, ...extra }), true);
		deepStrictEqual([r.counts.sends, r.modes], [1, ["ultra", "ultra", "swarm"]]);
		for (const extra of [{}, { metaKey: true }, { altKey: true }]) strictEqual(r.keydown("Enter", { ...ENTER, ...extra, shiftKey: true }), false);
		deepStrictEqual([r.counts.sends, r.modes.length], [1, 3]);
	} },
	{ name: "S08 no shortcut sends inside an IME composition, and the key that commits it sends once after it", run(m) {
		const r = composerRig(m);
		r.compositionStart();
		r.composing("한글");
		for (const extra of [{ metaKey: true }, { altKey: true }, {}]) r.keydown("Enter", { keyCode: 229, isComposing: true, ...extra });
		r.keydown("Enter", { keyCode: 229, metaKey: true });
		deepStrictEqual([r.counts.sends, r.modes], [0, []]);
		r.compositionEnd();
		r.keydown("Enter", { ...ENTER, metaKey: true });
		deepStrictEqual([r.counts.sends, r.modes], [0, ["ultra"]]);
	} },
	{ name: "S09 an open slash menu keeps the modified Enter: it picks and sends nothing", run(m) {
		const r = composerRig(m);
		r.type("/ulw-l");
		strictEqual(r.keydown("Enter", { ...ENTER, metaKey: true }), true);
		deepStrictEqual([r.picks, r.counts.sends, r.modes], [["skill:ulw-loop"], 0, []]);
	} },
	{ name: "S10 the page draws the buttons again after every way the draft changes, and Escape puts them away without stopping the shortcuts", run(m) {
		const r = composerRig(m);
		const after = (act: () => void): string | undefined => { r.buttons.length = 0; act(); return r.buttons.at(-1); };
		strictEqual(after(() => r.insert("글")), "render");
		strictEqual(after(() => { r.compositionStart(); r.composing("글자"); }), "render");
		strictEqual(after(() => r.compositionEnd()), "render");
		strictEqual(after(() => r.blur()), "render");
		strictEqual(after(() => r.input.dispatchEvent({ type: "focus" })), "render");
		strictEqual(after(() => r.keydown("Escape")), "dismiss");
		strictEqual(r.counts.autoSendCancels > 0, true);
		// Escape hides the buttons only: the shortcuts keep sending, as in the approved mockup.
		for (const extra of [{ metaKey: true }, { altKey: true }]) r.keydown("Enter", { ...ENTER, ...extra });
		deepStrictEqual(r.modes, ["ultra", "swarm"]);
		// ArrowUp brings an earlier message back into the empty composer.
		r.insert("");
		strictEqual(after(() => r.keydown("ArrowUp")), "render");
		strictEqual(r.input.value, "earlier message");
	} },
	{ name: "S11 a mode send is one input.text frame with the skill command; the draft leaves only when the socket took it", async run(m) {
		const c = composer(m, { draft: "  로그인 고쳐 줘 \n" });
		await c.sendWithMode("ultra");
		deepStrictEqual(c.frames, [{ type: "input.text", conv: "main", data: { text: "/skill:ultrawork 로그인 고쳐 줘" } }]);
		strictEqual(c.input.value, "");
		const offline = composer(m, { draft: "글", online: false });
		await offline.sendWithMode("swarm");
		deepStrictEqual([offline.frames, offline.input.value], [[], "글"]);
		const plain = composer(m, { draft: "글" });
		plain.sendText();
		deepStrictEqual(plain.frames.map((frame) => frame.data), [{ text: "글" }]);
	} },
	{ name: "S12 a mode the conversation does not offer is said and nothing is sent; a command keeps the plain path", async run(m) {
		const c = composer(m, { draft: "글", commands: [ULTRA] });
		await c.sendWithMode("swarm");
		deepStrictEqual([c.frames, c.input.value, c.lines], [[], "글", [m.t("sendmode.unavailable", { mode: m.t("sendmode.swarm") })]]);
		ok(c.lines[0]!.includes(m.t("sendmode.swarm")));
		deepStrictEqual([c.shown.errors, c.shown.scrolls], [1, 1]);
		await c.sendWithMode("ultra");
		strictEqual(c.frames.length, 1);
		const command = composer(m, { draft: "/goal 끝내기", commands: [] });
		await command.sendWithMode("ultra");
		deepStrictEqual([command.frames.map((frame) => frame.data), command.lines], [[{ text: "/goal 끝내기" }], []]);
		const images = composer(m, { images: ["a.png"] });
		await images.sendWithMode("ultra");
		await settled();
		deepStrictEqual(images.frames.map((frame) => frame.data), [{ text: "", images: ["stored-a.png"] }]);
	} },
	{ name: "S13 a shortcut pressed before the command list arrived waits for it, and sends only the same draft of the same conversation", async run(m) {
		const c = composer(m, { draft: "글", commands: null });
		const sending = c.sendWithMode("ultra");
		deepStrictEqual([c.frames.length, c.loads.length], [0, 1]);
		c.loads[0]!(BOTH);
		await sending;
		deepStrictEqual(c.frames.map((frame) => frame.data.text), ["/skill:ultrawork 글"]);
		for (const change of [(x: typeof c) => { x.input.value = "다른 글"; }, (x: typeof c) => { x.state.current = "agent"; }]) {
			const x = composer(m, { draft: "글", commands: null });
			const waiting = x.sendWithMode("ultra");
			change(x);
			x.loads[0]!(BOTH);
			await waiting;
			deepStrictEqual([x.frames, x.lines], [[], []]);
		}
		// A list that cannot be read: said, not sent, and the next press asks again.
		const failed = composer(m, { draft: "글", commands: null });
		const first = failed.sendWithMode("ultra");
		failed.loads[0]!(null);
		await first;
		deepStrictEqual([failed.frames, failed.lines.length], [[], 1]);
		const second = failed.sendWithMode("ultra");
		failed.loads[1]!(BOTH);
		await second;
		strictEqual(failed.frames.length, 1);
	} },
	{ name: "S14 images, references and documents go out with the mode", async run(m) {
		const images = composer(m, { draft: "그림대로", images: ["a.png", "b.png"], refs: [7] });
		await images.sendWithMode("swarm");
		await settled();
		deepStrictEqual(images.frames.map((frame) => frame.data), [{ text: "/skill:mass-ulw 그림대로", images: ["stored-a.png", "stored-b.png"], references: [7] }]);
		strictEqual(images.input.value, "");
		const refs = composer(m, { draft: "이걸 이어서", refs: [3, 4] });
		await refs.sendWithMode("ultra");
		deepStrictEqual(refs.frames.map((frame) => frame.data), [{ text: "/skill:ultrawork 이걸 이어서", references: [3, 4] }]);
		const documents = composer(m, { draft: "읽고 정리", documents: ["d1"], images: ["a.png"] });
		await documents.sendWithMode("ultra");
		await settled();
		const { submissionId, ...data } = documents.frames[0]!.data;
		deepStrictEqual([documents.frames.length, typeof submissionId, data], [1, "string", { text: "/skill:ultrawork 읽고 정리", images: ["stored-a.png"], attachments: ["d1"] }]);
		const plain = composer(m, { draft: "읽기만", documents: ["d1"] });
		plain.sendText();
		await settled();
		strictEqual(plain.frames[0]!.data.text, "읽기만");
	} },
	{ name: "S15 the voice countdown sends plainly, and a mode chosen meanwhile ends it", async run(m) {
		const c = composer(m, { draft: "음성 명령" });
		c.scheduleAutoSend();
		for (let i = 0; i < 3; i++) c.timers[0]!();
		deepStrictEqual(c.frames.map((frame) => frame.data), [{ text: "음성 명령" }]);
		// A mode chosen during the countdown sends once and ends it.
		const chosen = composer(m, { draft: "음성 명령" });
		chosen.scheduleAutoSend();
		await chosen.sendWithMode("ultra");
		deepStrictEqual([chosen.frames.map((frame) => frame.data.text), chosen.autoSend.timer, chosen.shown.cleared], [["/skill:ultrawork 음성 명령"], null, 1]);
	} },
	{ name: "S16 the user's own words lose the command wherever the page shows them again; a reply's text is never cut", run(m) {
		const text = "/skill:mass-ulw 세 가지를 나눠서";
		deepStrictEqual(m.reference.referenceSource({ type: "message.user", seq: 4, data: { text } }), { seq: 4, role: "user", text: "세 가지를 나눠서", images: [] });
		deepStrictEqual(m.reference.referenceSource({ type: "message.final", seq: 5, data: { text } })?.text, text);
		deepStrictEqual(m.reference.sentReferences({ references: [{ seq: 4, role: "user", text }, { seq: 5, role: "assistant", text }] }).map((ref) => ref.text), ["세 가지를 나눠서", text]);
		strictEqual(m.lastsent.lastSentLabel(m.lastsent.nextLastSent(null, { type: "message.user", seq: 4, data: { text } })), "세 가지를 나눠서");
		const recall = { rec: m.recall.createRecall(), sent: [] as { seq: number; text: string }[] };
		const input = { value: "", focus() {} };
		const { rememberSent, restoreDraft } = appFunctions<{ rememberSent: (e: unknown) => void; restoreDraft: (conv: string, text: string) => void }>(m.app, ["rememberSent", "restoreDraft"], {
			recall, resetRecall: m.recall.resetRecall, splitMode: m.sendmode.splitMode, sendModes: { render() {} },
			state: { current: "main" }, els: { input }, attach: { items: [] }, refs: { state: { items: [] } },
		});
		rememberSent({ seq: 4, data: { text } });
		restoreDraft("main", text);
		deepStrictEqual([recall.sent, input.value], [[{ seq: 4, text: "세 가지를 나눠서" }], "세 가지를 나눠서"]);
	} },
	{ name: "S17 the bubble shows the words and one tag with the button's icon, live and from history", run(m) {
		const from = m.app.indexOf('case "message.user": {');
		const end = m.app.indexOf('\n\t\tcase "message.precomment"', from);
		ok(from > 0 && end > from);
		const p = mounted(m);
		p.ultra.querySelector("svg")!.className = "bolt";
		const draw = (data: Record<string, unknown>, fromHistory: boolean) => {
			const blocks: string[] = [], risen: unknown[] = [];
			const head = new Node("div"), body = new Node("div"), row = new Node("div");
			head.className = "msg-head";
			body.append(head);
			row.append(body);
			const context: Record<string, unknown> = {
				e: { type: "message.user", conv: "main", seq: 9, data }, fromHistory, decisionCommand: () => false, messageRow: () => body, nickname: "Owner",
				sentReferences: () => [], sentReferenceBlock: () => new Node("div"), roleLabels: () => ({}), imageStrip: () => new Node("div"), sentDocumentBlock: () => new Node("div"),
				textBlock: (_: unknown, text: string) => { blocks.push(text); }, visibleOwnerText: (d: { text?: string }) => d.text ?? "", validDocument: () => true, documentSources: new Map(),
				referenceSource: () => null, markReferenceable() {}, setLastSent() {}, nextLastSent: () => null, lastSent: { rec: null }, rememberSent() {}, markRead() {},
				splitMode: m.sendmode.splitMode, sendModes: p.api, riseFrom: (...args: unknown[]) => { risen.push(args); }, els: { input: { getBoundingClientRect: () => ({ top: 640 }) } },
			};
			const doc = { createElement: (tag: string) => new Node(tag) };
			const g = globalThis as { document?: unknown }, had = Object.hasOwn(g, "document"), before = g.document;
			g.document = doc;
			try { new Function(...Object.keys(context), `switch (e.type) {\n${m.app.slice(from, end)}\n}`)(...Object.values(context)); }
			finally { if (had) g.document = before; else delete g.document; }
			return { blocks, risen: risen.length, tags: head.children.map((el) => [el.className, el.children[0]!.className, el.children[0]!.children.length, el.children[1]!.dataset.i18n, el.children[1]!.textContent]) };
		};
		const tag = ["msg-tag tag-ultra", "bolt", 1, "sendmode.tag.ultra", m.t("sendmode.tag.ultra")];
		deepStrictEqual(draw({ text: "/skill:ultrawork 고쳐 줘" }, false), { blocks: ["고쳐 줘"], risen: 1, tags: [tag] });
		deepStrictEqual(draw({ text: "/skill:ultrawork 고쳐 줘" }, true), { blocks: ["고쳐 줘"], risen: 0, tags: [tag] });
		deepStrictEqual(draw({ text: "그냥 글" }, false), { blocks: ["그냥 글"], risen: 0, tags: [] });
	} },
	{ name: "S18 a menu, an upload or a closed send button blocks the modes, and an emptied draft lets a failed command list be read again", run(m) {
		const block = /^const sendModes = (mountSendModes\([\s\S]*?^\}\));$/m.exec(m.app)?.[1];
		if (!block) throw new Error("app_mount_missing");
		const slash = { el: { hidden: true }, omo: BOTH, failed: true }, documents = { visible: false }, attach = { busy: false }, send = { disabled: false };
		const input = { value: "글" }, state = { current: "agent" }, calls: string[] = [];
		const context: Record<string, unknown> = {
			slash, documents, attach, state, els: { input }, bends: false, navigator: { platform: "MacIntel" }, $: (id: string) => id === "send" ? send : { id },
			loadSlashCommands: () => { calls.push("load"); }, sendWithMode: (mode: string) => { calls.push(mode); }, mountSendModes: (_: unknown, page: SendMode.SendModePage) => page,
		};
		const page = new Function(...Object.keys(context), `return ${block};`)(...Object.values(context)) as SendMode.SendModePage;
		deepStrictEqual([page.conv(), page.draft(), page.commands(), page.blocked(), page.lens, page.mac], ["agent", "글", BOTH, false, null, true]);
		for (const [part, key, value] of [[slash.el, "hidden", false], [documents, "visible", true], [attach, "busy", true], [send, "disabled", true]] as const) {
			const holder = part as Record<string, boolean>, before = holder[key]!;
			holder[key] = value;
			strictEqual(page.blocked(), true, key);
			holder[key] = before;
		}
		page.load();
		page.send("swarm");
		page.emptied();
		deepStrictEqual([calls, slash.failed], [["load", "swarm"], false]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/sendmode.js", anchor: "export function withMode(" },
	{ file: "web/sendmode.js", anchor: "export function splitMode(" },
	{ file: "web/sendmode.js", anchor: "export function takesMode(" },
	{ file: "web/sendmode.js", anchor: "export function offersMode(" },
	{ file: "web/sendmode.js", anchor: "export function enterMode(" },
	{ file: "web/sendmode.js", anchor: "export function mountSendModes(" },
	{ file: "web/app.js", anchor: "async function sendWithMode(" },
	{ file: "web/app.js", anchor: "blocked: () => !slash.el.hidden || documents.visible", lines: 4 },
	{ file: "web/app.js", anchor: "if (attach.interceptSend?.(mode)) return;", lines: 3 },
	{ file: "web/app.js", anchor: "id: crypto.randomUUID(), state: \"uploading\", text: withMode(", lines: 1 },
	{ file: "web/app.js", anchor: "if (ev.key === \"Escape\") { cancelAutoSend(\"Esc\"); sendModes.dismiss(); }", lines: 7 },
	{ file: "web/app.js", anchor: "const sent = splitMode(visibleOwnerText(e.data));", lines: 1 },
	{ file: "web/app.js", anchor: "if (sent.mode) body.querySelector(\".msg-head\").append(sendModes.tag(sent.mode));", lines: 1 },
	{ file: "web/app.js", anchor: "if (sent.mode && !fromHistory) riseFrom(", lines: 1 },
	{ file: "web/app.js", anchor: "function rememberSent(", lines: 3 },
	{ file: "web/reference.js", anchor: "/** The words of a source as the chat shows them", lines: 4 },
	{ file: "web/lastsent.js", anchor: "return { seq, text: splitMode(", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A mode swapped for the other one.
	{ name: "mode-swap", pattern: /"(?:ultra|swarm)"/g, replace: (match) => match === '"ultra"' ? '"swarm"' : '"ultra"' },
	// A whole-line call or assignment is removed.
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|(?:await )?[\w.]+\(.*\)|if \([^{}]*\) [\w.]+\(.*\));$/g, replace: () => "" },
	// The mode is lost on its way into the text.
	{ name: "mode-drop", pattern: /withMode\(mode, /g, replace: () => "withMode(null, " },
	{ name: "split-drop", pattern: /splitMode\((.*?)\)\.text/g, replace: (match) => match.slice("splitMode(".length, -").text".length) },
];
