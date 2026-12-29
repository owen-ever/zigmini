// Work 52664c6d: the new app pressed by hand on an owned emulator, against an isolated gateway with the engine under test and a fake model.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> ZGW_OMO_BIN=<test engine> bun phone-check.ts <new apk> <3.3.2-beta apk> <emulator.sh> <folder for pictures> [Android API of the emulator, 33]
// Both apks are debug builds of the same key: a release is signed with another one, and Android refuses to install one over the other.
// The two sizes stand for the closed and the opened foldable. What a press did is read from the gateway where the gateway keeps it.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Store } from "../../../../src/store.ts";
import { startInboxServer } from "../../../../test/fixtures/inbox-server.ts";

const [apk, oldApk, emulator, out, API = "33"] = process.argv.slice(2) as [string, string, string, string, string?];
if (!out) throw new Error("usage: phone-check.ts <new apk> <3.3.2-beta apk> <emulator.sh> <folder for pictures>");
mkdirSync(out, { recursive: true });
const ROOT = join(import.meta.dir, "../../../.."), PKG = "dev.zigmini.app";
const CLOSED = ["1080x2340", "420"] as const, OPENED = ["1812x2176", "360"] as const;
const checks: { name: string; pass: boolean; detail?: unknown }[] = [];
const check = (name: string, pass: boolean, detail?: unknown) => {
	checks.push({ name, pass, ...(pass ? {} : { detail }) });
	console.log(pass ? "PASS" : "FAIL", name, pass ? "" : JSON.stringify(detail)?.slice(0, 900));
};

const run = async (...args: string[]): Promise<Uint8Array> => {
	const child = Bun.spawn([emulator, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, errors] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error(`${args.slice(0, 5).join(" ")}: ${errors.slice(0, 400)}`);
	return bytes;
};
const adb = async (...args: string[]) => new TextDecoder().decode(await run("adb", API, ...args)).trim();
const shell = (command: string) => adb("shell", command);

interface Node { readonly text: string; readonly said: string; readonly cls: string; readonly enabled: boolean; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
const plain = (s: string) => s.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code))).replaceAll("&quot;", "\"").replaceAll("&apos;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
async function screen(): Promise<Node[]> {
	const dumped = await shell("uiautomator dump /sdcard/qa.xml >/dev/null 2>&1; cat /sdcard/qa.xml").catch(() => "");
	return [...dumped.matchAll(/<node ([^>]*)>/g)].map((match) => {
		const attr = (name: string) => { const found = new RegExp(`(?:^| )${name}=(?:"([^"]*)"|'([^']*)')`).exec(match[1]!); return plain(found?.[1] ?? found?.[2] ?? ""); };
		const [left, top, right, bottom] = (attr("bounds").match(/\d+/g) ?? ["0", "0", "0", "0"]).map(Number) as [number, number, number, number];
		return { text: attr("text"), said: attr("content-desc"), cls: attr("class"), enabled: attr("enabled") === "true", left, top, right, bottom };
	});
}
const shoot = async (name: string) => { await Bun.write(join(out, `${name}.png`), await run("adb", API, "exec-out", "screencap", "-p")); };
const words = (nodes: Node[]) => nodes.map((n) => n.text || n.said).filter(Boolean).join(" | ").slice(0, 700);
/** A phone screen has no event that adb can wait for, so this reads it again until the answer or the deadline. */
async function until<T>(what: string, find: (nodes: Node[]) => T | undefined | false | null, seconds = 45): Promise<T> {
	let nodes: Node[] = [];
	for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
		nodes = await screen();
		// Android's own question at the first start; a person allows it, so the app is told of a message in its sleep.
		const allow = (holds("always run in background")(nodes) ?? holds("gnore battery optimizations")(nodes)) && nodes.find((n) => /^(allow|yes)$/i.test(n.text));
		if (allow) { await tap(allow); continue; }
		const found = find(nodes);
		if (found) return found;
	}
	throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${words(nodes)}`);
}
/** A choice is one element for a screen reader: its name, then its description. */
const is = (name: string) => (n: Node) => n.text === name || n.said === name || n.text.split(/, |\n/)[0] === name;
const named = (name: string) => (nodes: Node[]) => nodes.find(is(name));
const holds = (part: string) => (nodes: Node[]) => nodes.find((n) => n.text.includes(part) || n.said.includes(part));
const editors = (nodes: Node[]) => nodes.filter((n) => n.cls === "android.widget.EditText");
const tap = (n: Node) => shell(`input tap ${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}`);
const press = async (name: string) => tap(await until(name, named(name)));
const keyboardAway = async () => { if ((await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0") await shell("input keyevent 4"); };
const size = async ([pixels, density]: readonly [string, string]) => { await shell(`wm size ${pixels}; wm density ${density}`); };
/** Android asks for the notifications from version 13 on. */
const mayNotify = async () => { if (Number(API) >= 33) await shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); };
const start = () => shell(`am start -W -n ${PKG}/.MainActivity`);
/** Scrolls the page until the text shows clear of the bar at the bottom. With `under` it is the first one below that text: several cards have the same buttons. */
async function scrollTo(name: string, under?: string): Promise<Node> {
	const [w, h] = (await shell("wm size")).match(/\d+x\d+/g)!.at(-1)!.split("x").map(Number) as [number, number];
	for (let i = 0; i < 14; i++) {
		const nodes = await screen(), above = under === undefined ? null : holds(under)(nodes);
		const found = above === undefined ? undefined : nodes.find((n) => is(name)(n) && (above === null || n.top > above.top));
		if (found && found.bottom < h * 0.86 && found.top > h * 0.06) return found;
		await shell(`input swipe ${w / 2} ${Math.round(h * 0.7)} ${w / 2} ${Math.round(h * 0.45)} 400`);
	}
	throw new Error(`not on the page: ${name}; shown: ${words(await screen())}`);
}
/** The colour that most of the screen has, as its brightness from 0 to 255. */
async function brightness(): Promise<number> {
	const raw = await run("adb", API, "exec-out", "screencap");
	const pixels = raw.subarray(16), count = new Map<number, number>();
	for (let i = 0; i + 3 < pixels.length; i += 4 * 997) { const key = (pixels[i]! << 16) | (pixels[i + 1]! << 8) | pixels[i + 2]!; count.set(key, (count.get(key) ?? 0) + 1); }
	const [color] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a));
	return Math.round((((color >> 16) & 255) + ((color >> 8) & 255) + (color & 255)) / 3);
}
/** Whether a switch is on, by its track: the accent is violet, the track of a switch that is off is grey. uiautomator does not say it. */
async function switchedOn(node: Node): Promise<boolean> {
	const raw = await run("adb", API, "exec-out", "screencap"), head = new DataView(raw.buffer, raw.byteOffset, 16), width = head.getUint32(0, true), height = head.getUint32(4, true);
	// The knob covers one end, so the track is looked at in both halves.
	return [0.25, 0.75].some((part) => {
		const at = 4 * (Math.round((node.top + node.bottom) / 2) * width + Math.round(node.left + (node.right - node.left) * part)) + raw.length - 4 * width * height;
		return Math.max(...raw.subarray(at, at + 3)) - Math.min(...raw.subarray(at, at + 3)) > 60;
	});
}
/** One step: a failure is told with a picture, and the next step still runs. */
async function step(name: string, body: () => Promise<void>): Promise<void> {
	try { await body(); } catch (error) {
		check(name, false, error instanceof Error ? error.message : String(error));
		await shoot(`failure-${checks.length}`).catch(() => undefined);
		// The next step finds the page with its menu.
		await keyboardAway().catch(() => undefined);
	}
}

const free = () => { const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const port = probe.port!; void probe.stop(true); return port; };
const lan = free(), tls = free();
let failedWork = "";
const server = await startInboxServer({
	omoBin: process.env.ZGW_OMO_BIN, modelFixture: join(ROOT, "test/fixtures/forced-takeover-model.ts"), env: { ZGW_LAN_PORT: String(lan), ZGW_LAN_TLS_PORT: String(tls) },
	prepare: (harness, dataDir) => {
		// An emulator reaches this computer as 10.0.2.2.
		writeFileSync(join(harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lan}` }));
		const store = new Store(dataDir), placed: string[] = [];
		try {
			for (const [key, title, kind] of [["done", "Sort the holiday photos", "completed"], ["failed", "Translate the user guide", "failed"]] as const) {
				const { work, command } = store.createWork({ ownerConv: "main", title, goal: "check of the new app", cwd: harness.workDir, sessionPath: join(harness.sessionDir, `phone-${key}.jsonl`),
					requestKey: `phone-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"), thinkingLevel: "high", payload: { instructions: "invented" } });
				store.setWorkCommandDelivery(command.id, "accepted");
				store.recordWorkUpdate(work.id, { sourceKey: `phone-${key}-end`, kind, commandSeq: command.seq, summary: `The invented summary of the ${key} work.`, details: {} });
				if (key === "failed") failedWork = work.id;
				placed.push(work.id);
			}
			store.setSetting("workStatus.slots", JSON.stringify({ slots: placed, queue: [] }));
		} finally { store.close(); }
	},
});
const web = server.webUrl;
const api = async (path: string, init?: RequestInit) => { const answer = await fetch(`${web}${path}`, init); if (!answer.ok) throw new Error(`${path}: ${answer.status} ${(await answer.text()).slice(0, 200)}`); return answer.json() as Promise<any>; };
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function enroll(): Promise<void> {
	const { payload } = await api("/api/enroll/tokens", json("POST", { createdBy: "web" }));
	const fields = await until("the two fields of the enrollment", (nodes) => editors(nodes).length >= 2 && editors(nodes));
	await tap(fields[1]!);
	await shell(`input text '${payload}'`);
	await keyboardAway();
	let seenAt = -1;
	await tap(await until("the enroll button at rest", (nodes) => { const n = nodes.find((node) => ["등록", "Enroll"].includes(node.text) && node.enabled); const still = n !== undefined && n.top === seenAt; seenAt = n?.top ?? -1; return still && n; }));
}
const inMenu = (nodes: Node[], item: string) => nodes.find((n) => n.text === item || n.said.startsWith(item));
const keyboardUp = async () => (await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0";
/**
 * Types with the keyboard up and presses send while the keyboard still has the last word underlined (bug 890). The field holds exactly
 * the text before the press and nothing after it, and the gateway has the text once.
 */
const received = (text: string) => { const folder = join(dirname(server.dataDir), "transcripts/main"); return readdirSync(folder).flatMap((file) => readFileSync(join(folder, file), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))).filter((row) => row.role === "user" && row.text === text).length; };
async function send(text: string): Promise<void> {
	await tap(await until("the message field", (nodes) => editors(nodes)[0]));
	for (const end = Date.now() + 15_000; !(await keyboardUp());) { if (Date.now() > end) throw new Error("the keyboard did not open"); await Bun.sleep(200); }
	await shell(`input text '${text.replaceAll(" ", "%s")}'`);
	await until("exactly the text in the field", (nodes) => editors(nodes).some((n) => n.text === text));
	await tap(await until("the send button", (nodes) => nodes.find((n) => is("전송")(n) && n.enabled)));
	await until("the text at the gateway, once, and an empty field", (nodes) => editors(nodes)[0]?.text !== text && received(text) === 1, 20);
	await keyboardAway();
}

await run("start-adb").catch(() => undefined);
const emu = Bun.spawn([emulator, "run", API], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
// The emulator starts through LaunchServices, so it outlives this process: a run that is stopped halfway closes it as well.
let closing: Promise<void> | null = null;
const close = () => closing ??= (async () => {
	await run("stop", API).catch(() => undefined);
	await Promise.race([emu.exited, Bun.sleep(30_000)]);
	emu.kill();
	await run("stop-adb").catch(() => undefined);
	await server.stop();
})();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void close().finally(() => process.exit(143)));
try {
	await api("/api/settings/language", json("PUT", { language: "ko" }));
	await run("wait", API);
	await size(CLOSED);
	await shell("settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system font_scale 1.0; svc power stayon true; input keyevent 82; logcat -c || true");
	if (await shell(`pm list packages ${PKG}`) !== "") await adb("uninstall", PKG);

	// 3.3.2-beta first, then the new app over it.
	await adb("install", oldApk);
	// An emulator that ran before may give a new installation its old data back.
	await shell(`pm clear ${PKG}`);
	await mayNotify();
	await start();
	await step("3.3.2-beta is enrolled", async () => {
		await enroll();
		await until("the message field of the old app", (nodes) => editors(nodes).length === 1, 60);
		await shoot("01-old-app");
	});
	await adb("install", "-r", apk);
	await start();
	await step("the new app over 3.3.2-beta is still enrolled", async () => {
		await until("the new menu", named("딸깍"), 60);
		await until("the connection", named("연결됨"), 60);
		check("the new app over 3.3.2-beta is still enrolled", (await screen()).every((n) => n.text !== "QR로 등록"));
		await shoot("02-new-app-over-old");
	});

	await step("a message is sent and answered", async () => {
		// The engine answers once at its start, so a new answer is one more.
		const answers = (nodes: Node[]) => nodes.filter((n) => n.text.includes("FT_OK")).length, before = answers(await screen());
		await tap(await until("the message field", (nodes) => editors(nodes)[0]));
		for (const end = Date.now() + 15_000; Date.now() < end && !(await keyboardUp());) await Bun.sleep(200);
		await until("the page without its menu", (nodes) => editors(nodes).length === 1 && !inMenu(nodes, "더보기"), 10).then(() => check("the menu gives way to the keyboard", true), (error) => check("the menu gives way to the keyboard", false, String(error)));
		await shoot("03-keyboard");
		await send("hello from the phone");
		await until("the menu again", (nodes) => inMenu(nodes, "더보기"));
		await until("a new answer", (nodes) => answers(nodes) > before, 60);
		check("a message is sent and answered", true);
		await shoot("03-chat");
	});

	for (const [item, title] of [["확인함", "확인함"], ["작업", "AI 구독 사용량"], ["더보기", "언어와 알림"], ["딸깍", "메시지 보내기"]] as const) await step(`the menu item ${item} opens its page`, async () => {
		const [, height] = CLOSED[0].split("x").map(Number) as [number, number];
		await tap(await until(item, (nodes) => nodes.find((n) => (n.text === item || n.said.startsWith(item)) && n.top > height * 0.85)));
		await until(title, holds(title));
		check(`the menu item ${item} opens its page`, true);
		await shoot(`04-menu-${item}`);
	});

	await step("a question is answered in the inbox", async () => {
		await send("FT_ASK");
		// This engine may only read, so it asks for the tool of the question first: a permission, answered by hand as well.
		const inbox = (nodes: Node[]) => nodes.find((n) => (n.text === "확인함" || n.said.startsWith("확인함")) && n.top > 1900);
		await tap(await until("the inbox item", inbox));
		await tap(await scrollTo("승인", "Tool: ask_user_question"));
		await shoot("05-permission");
		await tap(await scrollTo("답변 보내기", "Tool: ask_user_question"));
		const asked = await (async () => { for (const end = Date.now() + 90_000; Date.now() < end; await Bun.sleep(300)) { const rows = (await api("/api/decisions")).decisions ?? []; const found = rows.find((row: any) => JSON.stringify(row).includes("FT question")); if (found) return found; } throw new Error("the engine asked nothing"); })();
		check("a permission is given in the inbox", true);
		await press("딸깍");
		// Bug 892: on Android 8 the keyboard opens by itself here.
		await until("the chat", (nodes) => nodes.some(is("전송")));
		check("the chat after the inbox opens without the keyboard", !(await keyboardUp()));
		await keyboardAway();
		await tap(await until("the inbox item", inbox));
		// The question came in above the card that stood first when the permission went. It is seen without a scroll.
		await until("the new question at the top of the inbox", holds("FT question"), 10);
		check("the inbox opens at its newest question", true);
		// Bug 891: an answer half written is kept while the phone opens and closes. The choices are locked by it, so it is the answer.
		await tap(await until("the field of the question", (nodes) => editors(nodes)[0]));
		await shell("input text 'half%swritten'");
		const written = (nodes: Node[]) => editors(nodes).some((n) => n.text === "half written");
		await until("the answer in its field", written);
		await keyboardAway();
		await size(OPENED);
		await until("the answer on the opened phone", written, 20).then(() => check("an answer half written stays when the phone opens", true), (error) => check("an answer half written stays when the phone opens", false, String(error)));
		await size(CLOSED);
		await until("the answer on the closed phone", written, 20);
		await shoot("05-question");
		await tap(await scrollTo("답변 보내기", "FT question"));
		let left: any = asked;
		for (const end = Date.now() + 45_000; Date.now() < end && left; await Bun.sleep(300)) left = ((await api("/api/decisions")).decisions ?? []).find((row: any) => row.id === asked.id && row.status === "pending");
		const got = JSON.stringify((await api(`/api/decisions/${asked.id}`)).answer ?? null);
		check("a question is answered in the inbox, with the text as it was written", !left && got.includes("half written"), { left, got });
	});

	await step("the detail of a work opens and closes", async () => {
		await press("작업");
		await tap(await until("the card of the failed work", holds("Translate the user guide")));
		await until("the id of the work", holds(failedWork.slice(0, 8)));
		const nodes = await screen();
		check("the detail of a work opens", holds("The invented summary of the failed work.")(nodes) !== undefined, words(nodes));
		await shoot("06-work-detail");
		await shell("input keyevent 4");
		await until("the drawing again", (list) => holds("AI 구독 사용량")(list) && !holds(failedWork.slice(0, 8))(list));
		check("the detail of a work closes", true);
	});

	await step("the theme changes at once", async () => {
		await press("더보기");
		await press("언어와 알림");
		await tap(await scrollTo("밝게"));
		await until("the light choice", named("밝게"));
		const light = await brightness();
		await shoot("07-theme-light");
		await tap(await scrollTo("어둡게"));
		await until("the dark choice", named("어둡게"));
		const dark = await brightness();
		await shoot("07-theme-dark");
		check("the theme changes at once", light > 230 && dark < 80, { light, dark });
	});
	await step("a font is chosen", async () => {
		const added = await api("/api/settings/fonts", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: Bun.file(join(ROOT, "android/app/src/test/resources/wide-a.ttf")) });
		const name = added.fonts.find((font: any) => font.id === added.added).name;
		await tap(await scrollTo(name));
		await shoot("08-font");
		await tap(await scrollTo("이 폰트 쓰기"));
		let selected = null;
		for (const end = Date.now() + 20_000; Date.now() < end && selected !== added.added; await Bun.sleep(200)) selected = (await api("/api/settings/fonts")).selected;
		check("a font is chosen", selected === added.added, selected);
		await api("/api/settings/fonts", json("PUT", { selected: null }));
	});
	await step("low-spec is switched on and stays", async () => {
		await shell("input keyevent 4");
		const lowSpec = (nodes: Node[]) => nodes.find((n) => n.said === "저사양 모드");
		const off = await until("the low-spec switch", lowSpec), before = await switchedOn(off);
		await tap(off);
		let on = before;
		for (const end = Date.now() + 10_000; Date.now() < end && on === before;) on = await switchedOn(await until("the low-spec switch", lowSpec));
		await shell(`am force-stop ${PKG}`);
		await start();
		await press("더보기");
		const after = await switchedOn(await until("the low-spec switch after a restart", lowSpec));
		check("low-spec is off at first, is switched on and stays after a restart", !before && on && after, { before, on, after });
		check("the dark theme stays after a restart", await brightness() < 80, await brightness());
		await shoot("09-low-spec");
	});

	await step("a text stays when the phone opens and closes", async () => {
		await press("딸깍");
		await tap(await until("the message field", (nodes) => editors(nodes)[0]));
		await shell("input text 'unsent%swords'");
		const kept = (nodes: Node[]) => editors(nodes).some((n) => n.text.includes("unsent words"));
		await until("the text in the field", kept);
		await keyboardAway();
		await size(OPENED);
		await until("the text on the opened phone", kept);
		await shoot("10-opened");
		check("the opened phone has the side column", (await screen()).some(is("오른쪽 칸 접기")), words(await screen()));
		await press("오른쪽 칸 접기");
		await until("the strip", named("오른쪽 칸 펼치기"));
		check("the side column folds, and the text stays", kept(await screen()));
		await shoot("11-opened-folded");
		await size(CLOSED);
		await until("the text on the closed phone", kept);
		check("a text stays when the phone opens and closes", true);
		await size(OPENED);
		await until("the strip after the phone was closed", named("오른쪽 칸 펼치기"));
		await press("오른쪽 칸 펼치기");
		await until("the column", named("오른쪽 칸 접기"));
		check("the fold stays while the phone is closed, and the column comes back", true);
	});
	await step("the menu and the detail work on the opened phone", async () => {
		await press("작업");
		await tap(await until("the card of the failed work", holds("Translate the user guide")));
		await until("the id of the work", holds(failedWork.slice(0, 8)));
		await shoot("12-opened-detail");
		check("the menu and the detail work on the opened phone", true);
		await size(CLOSED);
	});

	await step("the new app is enrolled from nothing", async () => {
		await shell(`pm clear ${PKG}`);
		await mayNotify();
		await start();
		await until("the first screen", (nodes) => editors(nodes).length >= 2);
		await shoot("13-first-screen");
		await enroll();
		await until("the menu", named("딸깍"), 60);
		await until("the chat of the gateway", holds("FT_ASK"), 60);
		check("the new app is enrolled from nothing", true);
		await shoot("14-enrolled");
	});
	const died = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
	check("the app never crashed and never hung", !died.includes(PKG), died.slice(0, 800));
} catch (error) {
	check("the run came to its end", false, error instanceof Error ? error.stack ?? error.message : String(error));
	await shoot("failure-end").catch(() => undefined);
} finally {
	await close();
	writeFileSync(join(out, "result.json"), `${JSON.stringify({ passed: checks.filter((entry) => entry.pass).length, failed: checks.filter((entry) => !entry.pass).length, checks }, null, "\t")}\n`);
	console.log(`PHONE_DONE passed=${checks.filter((entry) => entry.pass).length} failed=${checks.filter((entry) => !entry.pass).length}`);
	process.exit(checks.every((entry) => entry.pass) ? 0 : 1);
}
