import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { loadMemo, MemoGateway, type MemoModules, type MemoPage, memoPage, type PageOptions, type Patch, SAVE_MS, settled } from "../fixtures/memo-page.ts";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 979 (web/memo.js): whatever order the gateway's answers and notices come in, the memo loses nothing
// that was written here, and it shows what another device saved. Each test gives the answers itself, so nothing waits for a time.

const OLD = "지난 글", NEW = "지난 글에 더 쓴 글", PHONE = "폰에서 쓴 글";

type Rig = MemoPage & { readonly gateway: MemoGateway; readonly phone: (patch: Patch) => void };

/** A page whose first read of `memo` is not answered yet. */
function loading(m: MemoModules, memo: Patch | null, run: (rig: Rig) => Promise<void>, options: Omit<PageOptions, "fetch"> = {}): Promise<void> {
	const gateway = new MemoGateway(memo);
	return memoPage(m, { ...options, fetch: gateway.fetch }, (page) => run(Object.assign(page, {
		gateway, phone: (patch: Patch) => page.memo.receive(gateway.save(patch, "phone")),
	})));
}

/** A page that has read `memo`. */
const loaded = (m: MemoModules, memo: Patch | null, run: (rig: Rig) => Promise<void>, options?: Omit<PageOptions, "fetch">) =>
	loading(m, memo, async (rig) => {
		await rig.gateway.next("GET").answer();
		await run(rig);
	}, options);

/** A page whose memo was just opened: the gateway has read `memo` for it, and that answer is `late`. */
const opened = (m: MemoModules, memo: Patch | null, run: (rig: Rig & { late: ReturnType<MemoGateway["next"]> }) => Promise<void>, options: Omit<PageOptions, "fetch"> = {}) =>
	loaded(m, memo, async (rig) => {
		rig.toggle.click();
		const late = rig.gateway.next("GET");
		late.arrive();
		await run(Object.assign(rig, { late }));
	}, { ...options, stored: { open: false } });

export const GUARDS: readonly Guard<MemoModules>[] = [
	{ name: "a-read-answered-after-the-save-does-not-bring-back-the-older-words", run: async (m) => {
		for (const memo of [{ text: OLD }, null]) await opened(m, memo, async ({ field, gateway, late, pause, type }) => {
			type(NEW);
			await pause();
			await gateway.next("PUT").answer();
			await late.answer();
			strictEqual(field.value, NEW);
			// Whoever goes on writing saves both.
			type(`${field.value}!`);
			await pause();
			await gateway.next("PUT").answer();
			strictEqual(gateway.memo.text, `${NEW}!`);
			gateway.quiet();
		});
	} },
	{ name: "a-read-answered-before-the-save-leaves-the-words-here", run: async (m) => {
		await opened(m, { text: OLD }, async ({ button, field, gateway, late, leave, type }) => {
			type(NEW);
			await late.answer();
			strictEqual(field.value, NEW, "words that wait for their save");
			leave();
			await gateway.next("PUT").answer();
			strictEqual(gateway.memo.text, NEW);
			strictEqual(button.disabled, false);
		});
		await opened(m, { text: OLD }, async ({ field, gateway, late, leave, type }) => {
			type(NEW);
			leave();
			const save = gateway.next("PUT");
			await late.answer();
			strictEqual(field.value, NEW, "words on their way");
			await save.answer();
			strictEqual(field.value, NEW);
		});
	} },
	{ name: "opening-shows-what-another-device-saved-meanwhile", run: (m) => loaded(m, { text: OLD, images: ["a.png"] }, async ({ box, button, field, gateway, images, phone, toggle, type }) => {
		gateway.save({ text: PHONE, images: ["b.png"], width: 500, height: 450 }, "phone");
		toggle.click();
		strictEqual(field.focused, true);
		await gateway.next("GET").answer();
		strictEqual(field.value, PHONE);
		strictEqual(button.disabled, false);
		deepStrictEqual(images(), ["b.png"]);
		deepStrictEqual({ ...box.style }, { width: "500px", height: "450px" });
		gateway.save({ text: "" }, "phone");
		toggle.click();
		toggle.click();
		await gateway.next("GET").answer();
		strictEqual(button.disabled, true);
		toggle.click();
		toggle.click();
		await gateway.next("GET").fail();
		strictEqual(field.value, "");
		type("글");
		strictEqual(button.disabled, false);
		phone({ text: PHONE });
		strictEqual(field.value, "글");
	}, { stored: { open: false } }) },
	{ name: "words-written-before-the-memo-was-read-go-below-it", run: async (m) => {
		await loading(m, { text: OLD }, async ({ count, field, gateway, pause, type }) => {
			strictEqual(count.textContent, "0/2");
			const first = gateway.next("GET");
			type("새 글");
			field.cursor = 1;
			await pause();
			const second = gateway.next("GET");
			// A save now would replace a memo that nobody has seen here.
			gateway.quiet();
			await first.answer();
			strictEqual(field.value, `${OLD}\n새 글`);
			strictEqual(field.cursor, OLD.length + 2, "the cursor stays at its letter");
			await second.answer();
			const save = gateway.next("PUT");
			deepStrictEqual(save.patch, { text: `${OLD}\n새 글` });
			await save.answer();
			strictEqual(field.value, `${OLD}\n새 글`);
			strictEqual(field.cursor, OLD.length + 2, "a save leaves the cursor where it is");
			gateway.quiet();
		});
		await loading(m, null, async ({ field, gateway, pause, type }) => {
			type("새 글");
			await gateway.next("GET").answer();
			strictEqual(field.value, "새 글");
			await pause();
			deepStrictEqual(gateway.next("PUT").patch, { text: "새 글" });
		});
	} },
	{ name: "a-memo-that-could-not-be-read-is-read-before-words-are-saved", run: (m) => loading(m, { text: OLD }, async ({ errors, field, gateway, leave, pause, type }) => {
		await gateway.next("GET").fail();
		deepStrictEqual(errors, ["쪽지 불러오기 실패: offline"]);
		type("새 글");
		await pause();
		await gateway.next("GET").fail();
		gateway.quiet();
		strictEqual(errors[1], "쪽지 저장 실패: offline");
		strictEqual(field.value, "새 글");
		leave();
		await gateway.next("GET").answer();
		await gateway.next("PUT").answer();
		strictEqual(gateway.memo.text, `${OLD}\n새 글`);
	}) },
	{ name: "a-notice-older-than-the-save-changes-nothing", run: (m) => loaded(m, { text: OLD, images: ["a.png"] }, async ({ field, gateway, images, memo, pause, type }) => {
		const early = gateway.save({ text: PHONE, images: [] }, "phone");
		type(NEW);
		await pause();
		const save = gateway.next("PUT");
		save.arrive();
		memo.receive(early);
		strictEqual(field.value, NEW);
		await save.answer();
		strictEqual(field.value, NEW);
		memo.receive(early);
		strictEqual(field.value, NEW);
		deepStrictEqual(images(), []);
	}) },
	{ name: "a-newer-notice-waits-for-the-save-and-then-shows", run: (m) => loaded(m, { text: OLD }, async ({ field, gateway, pause, phone, type }) => {
		type(NEW);
		await pause();
		const save = gateway.next("PUT");
		save.arrive();
		phone({ text: PHONE });
		strictEqual(field.value, NEW);
		await save.answer();
		strictEqual(field.value, PHONE);
		phone({ text: `${PHONE}!` });
		strictEqual(field.value, `${PHONE}!`, "at once when nothing here waits");
		gateway.quiet();
	}) },
	{ name: "the-page's-own-notice-says-nothing-new", run: (m) => loaded(m, { text: OLD }, async ({ field, gateway, memo, pause, type }) => {
		type(NEW);
		await pause();
		const save = gateway.next("PUT");
		await save.answer();
		memo.receive({ ...gateway.save({ text: "not from here" }, null), clientId: save.clientId });
		strictEqual(field.value, NEW);
	}) },
	{ name: "words-whose-save-failed-stay-and-go-with-the-next-save", run: async (m) => {
		await opened(m, { text: OLD }, async ({ errors, field, gateway, late, leave, phone, status, type }) => {
			type(NEW);
			leave();
			await gateway.next("PUT").fail();
			deepStrictEqual(errors, ["쪽지 저장 실패: offline"]);
			strictEqual(status.textContent, errors[0]);
			await late.answer();
			phone({ text: PHONE });
			strictEqual(field.value, NEW);
			gateway.quiet();
			leave();
			await gateway.next("PUT").answer();
			strictEqual(field.value, NEW);
			strictEqual(gateway.memo.text, NEW);
		});
		await loaded(m, { text: OLD }, async ({ field, gateway, pause, type }) => {
			type("하나");
			await pause();
			const save = gateway.next("PUT");
			type("하나 둘");
			await pause();
			await save.fail();
			deepStrictEqual(gateway.next("PUT").patch, { text: "하나 둘" });
			strictEqual(field.value, "하나 둘");
			gateway.quiet();
		});
		await loaded(m, { text: OLD }, async ({ errors, field, gateway, pause, phone, type }) => {
			type(NEW);
			await pause();
			await gateway.next("PUT").refuse(413);
			deepStrictEqual(errors, ["쪽지 저장 실패: memo_413"]);
			phone({ text: PHONE });
			strictEqual(field.value, NEW);
		});
	} },
	{ name: "one-save-of-the-words-is-under-way-at-a-time", run: (m) => loaded(m, { text: OLD }, async ({ field, gateway, leave, pause, type, waiting }) => {
		type("하나");
		await pause();
		const first = gateway.next("PUT");
		strictEqual(first.keepalive, false);
		type("하나 둘");
		await pause();
		type("하나 둘 셋");
		gateway.quiet();
		await first.answer();
		const second = gateway.next("PUT");
		deepStrictEqual(second.patch, { text: "하나 둘 셋" });
		strictEqual(waiting(SAVE_MS), 0, "no timer is left for words that are on their way");
		type("하나 둘 셋 넷");
		type("하나 둘 셋 넷");
		strictEqual(waiting(SAVE_MS), 1, "each key starts the time again");
		await second.answer();
		strictEqual(field.value, "하나 둘 셋 넷");
		gateway.quiet();
		await pause();
		await gateway.next("PUT").answer();
		strictEqual(gateway.memo.text, "하나 둘 셋 넷");
		leave();
		gateway.quiet();
	}) },
	{ name: "a-page-that-goes-away-saves-at-once", run: (m) => loaded(m, { text: OLD }, async ({ field, gateway, hide, leave, pause, type }) => {
		hide();
		gateway.quiet();
		type("하나");
		await pause();
		const first = gateway.next("PUT");
		type("하나 둘");
		hide();
		const last = gateway.next("PUT");
		deepStrictEqual(last.patch, { text: "하나 둘" });
		strictEqual(last.keepalive, true);
		await last.answer();
		strictEqual(field.value, "하나 둘");
		// The browser kept the page and ended the older request: the newest words are what is saved again.
		await first.fail();
		leave();
		await gateway.next("PUT").answer();
		strictEqual(gateway.memo.text, "하나 둘");
		strictEqual(field.value, "하나 둘");
	}) },
	{ name: "closing-the-memo-saves-its-words", run: (m) => loaded(m, { text: OLD }, async ({ box, gateway, heard, kept, toggle, type }) => {
		type(NEW);
		heard[0]!({ target: box });
		gateway.quiet();
		heard[0]!({ target: box.parentNode! });
		strictEqual(box.hidden, true);
		strictEqual(toggle.getAttribute("aria-pressed"), "false");
		strictEqual(toggle.classList.contains("on"), false);
		deepStrictEqual(kept(), { open: false });
		await gateway.next("PUT").answer();
		strictEqual(gateway.memo.text, NEW);
	}) },
	{ name: "a-size-that-changes-here-stays-until-its-save-is-answered", run: (m) => opened(m, { text: OLD, width: 300, height: 300 }, async ({ box, drop, errors, gateway, handle, late, phone }) => {
		const size = () => [box.style.width, box.style.height];
		deepStrictEqual(size(), ["300px", "300px"]);
		strictEqual(handle.point("pointerdown"), true);
		deepStrictEqual(handle.captured, [7]);
		handle.point("pointermove", 50, -20);
		await late.answer();
		phone({ width: 200 });
		deepStrictEqual(size(), ["350px", "320px"]);
		await drop();
		const save = gateway.next("PUT");
		deepStrictEqual(save.patch, { width: 350, height: 320 });
		strictEqual(save.keepalive, false);
		handle.point("pointermove", 90, 90);
		handle.point("pointercancel");
		gateway.quiet();
		save.arrive();
		phone({ width: 500 });
		deepStrictEqual(size(), ["350px", "320px"]);
		// The next change starts before the save of the first one is answered.
		handle.point("pointerdown");
		handle.point("pointermove", 10, 0);
		await save.answer();
		deepStrictEqual(size(), ["360px", "320px"]);
		await drop();
		const second = gateway.next("PUT");
		second.arrive();
		phone({ width: 510 });
		await second.answer();
		deepStrictEqual(size(), ["510px", "320px"]);
		handle.point("pointerdown");
		handle.point("pointermove", 10, 0);
		handle.point("pointercancel");
		await gateway.next("PUT").fail();
		deepStrictEqual(errors, ["쪽지 크기 저장 실패: offline"]);
		deepStrictEqual(size(), ["520px", "320px"]);
		phone({ width: 400 });
		deepStrictEqual(size(), ["400px", "320px"]);
		gateway.quiet();
	}) },
	{ name: "a-late-read-does-not-bring-back-the-older-images", run: (m) => opened(m, { images: ["a.png"] }, async ({ add, box, count, gateway, images, late, pickImages, pictures, status }) => {
		await pickImages("b");
		strictEqual(add.disabled, true);
		strictEqual(box.getAttribute("aria-busy"), "true");
		const save = gateway.next("PUT");
		deepStrictEqual(save.patch, { images: ["a.png", "up-b"] });
		await save.answer();
		await late.answer();
		deepStrictEqual(images(), ["a.png", "up-b"]);
		strictEqual(count.textContent, "2/2");
		strictEqual(status.textContent, "");
		// Whoever removes one now keeps the other.
		pictures.children[0]!.children[1]!.click();
		strictEqual(pictures.children[1]!.children[1]!.disabled, true);
		strictEqual(status.textContent, "이미지 저장 중");
		const removal = gateway.next("PUT");
		deepStrictEqual(removal.patch, { images: ["up-b"] });
		await removal.answer();
		deepStrictEqual(images(), ["up-b"]);
		strictEqual(add.disabled, false);
		strictEqual(status.textContent, "");
		pictures.children[0]!.children[1]!.click();
		await gateway.next("PUT").fail();
		deepStrictEqual(images(), ["up-b"]);
		strictEqual(status.textContent, "이미지 저장 실패: offline");
	}, { upload: async (file) => `up-${file.name}` }) },
	{ name: "an-image-is-added-to-the-list-as-it-is-after-the-upload", run: async (m) => {
		for (const before of [[], ["a.png"]]) {
			const upload = Promise.withResolvers<string>();
			await loaded(m, { images: before }, async ({ add, gateway, images, phone, pickImages, status }) => {
				await pickImages("b");
				strictEqual(status.textContent, "이미지 업로드 중");
				phone({ images: [...before, "p.png"] });
				deepStrictEqual(images(), [...before, "p.png"]);
				strictEqual(add.disabled, true);
				upload.resolve("up-b");
				await settled();
				if (before.length === 0) {
					const save = gateway.next("PUT");
					deepStrictEqual(save.patch, { images: ["p.png", "up-b"] });
					await save.answer();
				} else {
					strictEqual(status.textContent, "이미지는 두 개까지 보관할 수 있습니다.");
				}
				gateway.quiet();
				strictEqual(images().length, 2);
				strictEqual(add.disabled, true, "two are there");
				phone({ images: [] });
				strictEqual(add.disabled, false);
			}, { upload: () => upload.promise });
		}
	} },
	{ name: "an-image-before-the-first-read-joins-the-ones-that-are-there", run: (m) => loading(m, { images: ["a.png"] }, async ({ errors, gateway, images, pickImages, status }) => {
		await gateway.next("GET").fail();
		await pickImages("b");
		await gateway.next("GET").fail();
		gateway.quiet();
		deepStrictEqual(errors.slice(1), ["이미지 보관 실패: offline"]);
		await pickImages("b");
		await gateway.next("GET").answer();
		const save = gateway.next("PUT");
		deepStrictEqual(save.patch, { images: ["a.png", "up-b"] });
		await save.fail();
		deepStrictEqual(images(), ["a.png"]);
		strictEqual(status.textContent, "이미지 보관 실패: offline");
	}, { upload: async (file) => `up-${file.name}` }) },
	{ name: "a-save-of-the-words-leaves-the-images-as-they-are-drawn", run: (m) => loaded(m, { text: OLD, images: ["a.png"] }, async ({ gateway, pause, pictures, toggle, type }) => {
		const item = pictures.children[0];
		type(NEW);
		await pause();
		await gateway.next("PUT").answer();
		strictEqual(pictures.children[0] === item, true, "a press on it is not lost");
		m.i18n.setLanguage("en", null as unknown as Document);
		toggle.click();
		toggle.click();
		strictEqual(pictures.children[0]!.children[1]!.textContent, "Delete");
	}) },
	{ name: "a-gateway-whose-clock-was-set-back-loses-nothing", run: async (m) => {
		await loaded(m, { text: OLD }, async ({ field, gateway, pause, phone, toggle, type }) => {
			gateway.setClockBack(3_600_000);
			type(NEW);
			await pause();
			await gateway.next("PUT").answer();
			strictEqual(field.value, NEW);
			phone({ text: PHONE });
			strictEqual(field.value, PHONE);
			gateway.setClockBack(3_600_000);
			gateway.save({ text: `${PHONE}!` }, "phone");
			toggle.click();
			toggle.click();
			await gateway.next("GET").answer();
			strictEqual(field.value, `${PHONE}!`);
		});
		await loaded(m, { text: OLD }, async ({ field, gateway, phone }) => {
			// Two saves in the same millisecond.
			gateway.setClockBack(1000);
			phone({ text: PHONE });
			strictEqual(field.value, PHONE);
		});
	} },
	{ name: "what-an-old-version-kept-in-the-browser-goes-to-an-empty-gateway", run: async (m) => {
		const stored = { open: true, text: "옛 버전의 글", width: 320, height: 240 };
		await loading(m, null, async ({ box, button, field, gateway, kept }) => {
			strictEqual(field.value, stored.text);
			strictEqual(button.disabled, false);
			deepStrictEqual({ ...box.style }, { width: "320px", height: "240px" });
			await gateway.next("GET").answer();
			strictEqual(field.value, stored.text);
			strictEqual(button.disabled, false);
			const words = gateway.next("PUT");
			deepStrictEqual(words.patch, { text: stored.text });
			strictEqual(kept().text, stored.text);
			await words.answer();
			const size = gateway.next("PUT");
			deepStrictEqual(size.patch, { width: 320, height: 240 });
			await size.answer();
			deepStrictEqual(kept(), { open: true });
			gateway.quiet();
		}, { stored });
		await loading(m, null, async ({ gateway, kept }) => {
			await gateway.next("GET").answer();
			await gateway.next("PUT").fail();
			await gateway.next("PUT").answer();
			strictEqual(kept().text, stored.text, "the browser keeps words that the gateway doesn't have");
		}, { stored });
		await loading(m, { text: PHONE, width: 500, height: 500 }, async ({ field, gateway, kept }) => {
			await gateway.next("GET").answer();
			strictEqual(field.value, PHONE);
			deepStrictEqual(kept(), { open: true });
			gateway.quiet();
		}, { stored });
		await loading(m, null, async ({ field, gateway, leave, type }) => {
			const first = gateway.next("GET");
			type(`${stored.text}!`);
			await first.answer();
			strictEqual(field.value, `${stored.text}!`);
			await gateway.next("PUT").answer();
			leave();
			await gateway.next("PUT").answer();
			deepStrictEqual([gateway.memo.text, gateway.memo.width], [`${stored.text}!`, 320]);
			gateway.quiet();
		}, { stored });
	} },
	{ name: "the-first-read-does-not-undo-opening-the-memo", run: (m) => loading(m, { text: OLD }, async ({ box, gateway, kept, toggle }) => {
		const first = gateway.next("GET");
		toggle.click();
		strictEqual(box.hidden, false);
		await first.answer();
		deepStrictEqual(kept(), { open: true });
		notStrictEqual(toggle.getAttribute("aria-pressed"), "false");
	}, { stored: { open: false } }) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/memo.js", anchor: "images = known?.images", lines: 1 },
	{ file: "web/memo.js", anchor: "function fit(" },
	{ file: "web/memo.js", anchor: "function show(" },
	{ file: "web/memo.js", anchor: "function take(" },
	{ file: "web/memo.js", anchor: "async function ask(" },
	{ file: "web/memo.js", anchor: "function put(", lines: 7 },
	{ file: "web/memo.js", anchor: "async function flush(" },
	{ file: "web/memo.js", anchor: "async function saveImages(" },
	{ file: "web/memo.js", anchor: "const added = [];", lines: 11 },
	{ file: "web/memo.js", anchor: "function open(" },
	{ file: "web/memo.js", anchor: "text.value = legacy.text;", lines: 16 },
	{ file: "web/memo.js", anchor: 'text.addEventListener("input"', lines: 6 },
	{ file: "web/memo.js", anchor: 'text.addEventListener("blur"', lines: 2 },
	{ file: "web/memo.js", anchor: 'element("memo-resize").addEventListener(' },
	{ file: "web/memo.js", anchor: "return { receive(", lines: 1 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	NUMBER_SHIFT,
	RELATIONAL_FLIP,
	{ name: "statement-drop", pattern: /^\s*(?:(?:await |void )?[\w.]+(?:\(.*\)| [-+]?= .*));$/g, replace: () => "" },
	{ name: "count-flip", pattern: / [-+]= /g, replace: (match) => match === " += " ? " -= " : " += " },
	{ name: "default-drop", pattern: / \?\? (?:""|\[\])/g, replace: () => "" },
	{ name: "early-return-drop", pattern: /^\s*return;$/g, replace: () => "" },
];

export const load = (_src: string, root: string): Promise<MemoModules> => loadMemo(root);
