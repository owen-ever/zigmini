// Work f9bcc04d: the radial skill buttons of the app, pictured and filmed on an owned emulator against an isolated gateway with an invented chat.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> bun radial-film.ts <emulator.sh> <folder> <apk> <part>[,<part>...]
// The parts: shots (three widths in both themes, then the left hand, an answer, the largest text and low-spec), keyboard (the menu over an open keyboard), small (320 and 360dp with the
// largest text, a phone on its side), films, stopping (a stop button that comes later than the chat), stopFilm (its film), sideways (bug 926), back (Back with the keyboard open, as key and as the call Android 16 makes).
// What a press sent is read from what the gateway stored. The apk is a debug build.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../../src/store.ts";
import { connectInboxSocket, startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const [emulator, out, apk, wanted] = process.argv.slice(2) as [string, string, string, string];
if (!wanted) throw new Error("usage: radial-film.ts <emulator.sh> <folder> <apk> <part>[,<part>...]");
const parts = wanted.split(",");
mkdirSync(out, { recursive: true });
const PKG = "dev.zigmini.app", API = "35";
const PHONE = ["phone", "1080x2340", "420"], CLOSED = ["fold8", "1248x1972", "480"], OPENED = ["fold8-open", "2097x1584", "360"];
type Size = readonly string[];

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
		const attr = (name: string) => plain(new RegExp(`(?:^| )${name}="([^"]*)"`).exec(match[1]!)?.[1] ?? "");
		const [left, top, right, bottom] = (attr("bounds").match(/\d+/g) ?? ["0", "0", "0", "0"]).map(Number) as [number, number, number, number];
		return { text: attr("text"), said: attr("content-desc"), cls: attr("class"), enabled: attr("enabled") === "true", left, top, right, bottom };
	});
}
const holds = (part: string) => (nodes: Node[]) => nodes.find((n) => n.text.includes(part) || n.said.includes(part));
const said = (name: string) => (nodes: Node[]) => nodes.find((n) => n.said === name);
const editors = (nodes: Node[]) => nodes.filter((n) => n.cls === "android.widget.EditText");
const at = (n: Node) => `${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}`;
const press = (n: Node) => `input tap ${at(n)}`;
const tap = (n: Node) => shell(press(n));
/** A phone screen has no event that adb can wait for, so this reads it again until the answer or the deadline. */
async function until<T>(what: string, find: (nodes: Node[]) => T | undefined | false | null, seconds = 45): Promise<T> {
	let nodes: Node[] = [];
	for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
		nodes = await screen();
		const allow = (holds("always run in background")(nodes) ?? holds("gnore battery optimizations")(nodes)) && nodes.find((n) => /^(allow|yes)$/i.test(n.text));
		if (allow) { await tap(allow); continue; }
		const found = find(nodes);
		if (found) return found;
	}
	throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${nodes.map((n) => n.text || n.said).filter(Boolean).join(" | ").slice(0, 700)}`);
}
const notes: Record<string, unknown> = {};
const failures: string[] = [];
const check = (name: string, pass: boolean, detail?: unknown) => { notes[name] = pass ? true : { failed: detail }; if (!pass) failures.push(name); console.log(pass ? "SEEN" : "WRONG", name, pass ? "" : JSON.stringify(detail)?.slice(0, 600)); };
const keyboardUp = async () => (await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0";
const shoot = async (name: string) => { await Bun.write(join(out, `${name}.png`), await run("adb", API, "exec-out", "screencap", "-p")); console.log(`SHOT ${name}`); };
const size = ([, pixels, density]: Size) => shell(`wm size ${pixels}; wm density ${density}`);
const theme = (dark: boolean) => shell(`cmd uimode night ${dark ? "yes" : "no"}`);

const LONG = "정리했습니다. 이번 주에 바뀐 점은 세 가지입니다.\n로그인 화면을 고쳤고, 검색 속도를 다시 쟀습니다.\n설명서의 그림도 새 화면으로 바꿨습니다.\n\n왼쪽 메뉴의 작업에서 진행을 볼 수 있습니다.\n끝나면 이 채팅에 다시 알려 드리겠습니다.";
const free = () => { const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const port = probe.port!; void probe.stop(true); return port; };
const lan = free(), tls = free();
const server = await startInboxServer({
	omoBin: process.env.ZGW_OMO_BIN, modelFixture: join(import.meta.dir, "radial-model.ts"), env: { ZGW_LAN_PORT: String(lan), ZGW_LAN_TLS_PORT: String(tls) },
	prepare: (harness, dataDir) => {
		// An emulator reaches this computer as 10.0.2.2.
		writeFileSync(join(harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lan}` }));
		const store = new Store(dataDir);
		try {
			for (const question of ["지난주 일을 알려 줘", "이번 주에 바뀐 점을 정리해 줘"]) {
				store.appendEvent("main", "message.user", { text: question, src: "web", trust: "owner" });
				store.appendEvent("main", "message.final", { text: LONG });
			}
		} finally { store.close(); }
	},
});
const api = async (path: string, method: string, body: unknown) => {
	const answer = await fetch(`${server.webUrl}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	if (!answer.ok) throw new Error(`${path}: ${answer.status} ${(await answer.text()).slice(0, 200)}`);
	return answer.json() as Promise<any>;
};
const model = (what: "hold" | "release") => fetch(`${server.harness.fakeModelUrl}/__control/${what}`, { method: "POST" });
const web = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`, { origin: server.webUrl });
/** The texts of the user as the gateway stored them and told every screen, each with its mode. */
const received = (text: string) => web.events.filter((event) => event.type === "message.user").map((event) => event.data as { text?: string; mode?: string }).filter((data) => data.text === text);

const start = () => shell(`am start -W -n ${PKG}/.MainActivity`);
const chat = () => until("the chat at rest", (nodes) => editors(nodes).length === 1 && said("전송")(nodes) && holds("연결됨")(nodes) && nodes);
async function enroll(): Promise<void> {
	await adb("install", "-r", apk);
	await shell(`pm clear ${PKG}; pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
	await start();
	const { payload } = await api("/api/enroll/tokens", "POST", { createdBy: "web" });
	const fields = await until("the two fields of the enrollment", (nodes) => editors(nodes).length >= 2 && editors(nodes));
	await tap(fields[1]!);
	await shell(`input text '${payload}'`);
	await keyboardAway();
	let seenAt = -1;
	await tap(await until("the enroll button at rest", (nodes) => { const n = nodes.find((node) => ["등록", "Enroll"].includes(node.text) && node.enabled); const still = n !== undefined && n.top === seenAt; seenAt = n?.top ?? -1; return still && n; }));
	await chat();
}
const keyboardAway = async () => { if (await keyboardUp()) { await shell("input keyevent 4"); await Bun.sleep(700); } };
/** The hand and the low-spec switch, as the settings of the app keep them. The app starts anew with them. */
async function look(hand: "left" | "right", lowSpec: boolean): Promise<void> {
	const file = "shared_prefs/zigmini.xml";
	await shell(`am force-stop ${PKG}`);
	const kept = (await shell(`run-as ${PKG} cat ${file}`)).replace(/\s*<string name="hand">.*?<\/string>|\s*<boolean name="low_spec"[^>]*>/g, "");
	const next = kept.replace("</map>", `    <string name="hand">${hand}</string>\n    <boolean name="low_spec" value="${lowSpec}" />\n</map>`);
	await shell(`echo ${Buffer.from(next).toString("base64")} | base64 -d | run-as ${PKG} sh -c 'cat > ${file}'`);
	await start();
	await chat();
}
/** Puts [text] into the field and leaves the keyboard as [open] says. */
async function write(text: string, open = false): Promise<Node[]> {
	const nodes = await chat(), field = editors(nodes)[0]!;
	if (field.text !== text) {
		await tap(field);
		for (const end = Date.now() + 15_000; !(await keyboardUp());) { if (Date.now() > end) throw new Error("the keyboard did not open"); await Bun.sleep(150); }
		// What an earlier part left in the field goes first, on both sides of the caret.
		if (field.text) await shell(`input keyevent ${"67 ".repeat(field.text.length)}${"112 ".repeat(field.text.length)}`);
		await shell(`input text '${text.replaceAll(" ", "%s")}'`);
	}
	if (open && !(await keyboardUp())) { await tap(field); for (const end = Date.now() + 15_000; !(await keyboardUp());) { if (Date.now() > end) throw new Error("the keyboard did not open"); await Bun.sleep(150); } }
	if (!open) await keyboardAway();
	await Bun.sleep(500);
	return until("the text in the field", (seen) => editors(seen)[0]?.text === text && said("전송")(seen) && seen);
}
const MENU = ["일반 전송", "스웜 전송", "울트라 전송"];
/** Opens the menu and reads what a screen reader finds then: with the stop button while an answer is written. */
async function open(): Promise<Node[]> {
	const before = await until("the send button", (nodes) => said("전송")(nodes) && nodes), all = said("중단")(before) ? [...MENU, "중단"] : MENU;
	await tap(said("전송")(before)!);
	return until(`the menu: ${all.join(", ")}`, (nodes) => all.every((name) => said(name)(nodes)) && nodes, 15);
}
const close = async () => { await shell("input keyevent 4"); await until("the closed menu", (nodes) => said("전송")(nodes) && !said("일반 전송")(nodes)); };
const names = (nodes: Node[]) => nodes.filter((n) => n.said || n.text).map((n) => n.said || n.text);
/** The buttons of the menu in dp from the middle of the plain one, and whether each is on the screen. */
function places(nodes: Node[], [, pixels, density]: Size) {
	const dp = Number(density) / 160, [w, h] = pixels!.split("x").map(Number) as [number, number], mid = (n: Node) => [(n.left + n.right) / 2, (n.top + n.bottom) / 2] as const;
	const [x, y] = mid(said("일반 전송")(nodes)!);
	return Object.fromEntries(nodes.filter((n) => MENU.includes(n.said) || n.said === "중단").map((n) => [n.said, { x: Math.round((mid(n)[0] - x) / dp), y: Math.round((mid(n)[1] - y) / dp), size: Math.round((n.right - n.left) / dp), inside: n.left >= 0 && n.top >= 0 && n.right <= w && n.bottom <= h }]));
}
const DRAFT = "Put the results in a table";

async function picture(name: string, of: Size): Promise<void> {
	const nodes = await open();
	await Bun.sleep(300);
	await shoot(name);
	notes[name] = { read: names(nodes), places: places(nodes, of) };
	await close();
}
/** An answer that is being written until [body] is over. */
async function answering(body: () => Promise<void>): Promise<void> {
	await model("hold");
	web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "이번 달 사진도 정리해 줘" } }));
	await until("the stop button", said("중단"));
	try { await body(); } finally { await model("release"); }
	await until("the end of the answer", (nodes) => said("전송")(nodes) && !said("중단")(nodes));
}

async function shots(): Promise<void> {
	await size(CLOSED);
	await look("right", false);
	for (const one of [CLOSED, PHONE, OPENED]) {
		await size(one);
		await write(DRAFT);
		for (const dark of [false, true]) {
			await theme(dark);
			await Bun.sleep(900);
			if (one === CLOSED && !dark) await shoot("fold8-light-before");
			await picture(`${one[0]}-${dark ? "dark" : "light"}`, one);
		}
	}
	await theme(false);
	await size(CLOSED);
	await write(DRAFT);
	await answering(() => picture("fold8-light-answering", CLOSED));
	await write(DRAFT, true);
	await picture("fold8-light-keyboard", CLOSED);
	await keyboardAway();
	await shell("settings put system font_scale 2.0");
	const narrow = ["w320", "840x1680", "420"];
	await size(narrow);
	await write(DRAFT);
	await picture("w320-largest-text", narrow);
	await shell("settings put system font_scale 1.0");
	const low = ["low", "2340x1240", "420"];
	await size(low);
	await write(DRAFT, true);
	await picture("low-keyboard", low);
	await keyboardAway();
	await size(CLOSED);
	await look("left", false);
	await theme(true);
	await write(DRAFT);
	await picture("fold8-dark-left", CLOSED);
	await theme(false);
	await look("right", true);
	await write(DRAFT);
	await picture("fold8-light-low-spec", CLOSED);
	await look("right", false);
}

async function keyboard(): Promise<void> {
	await look("right", false);
	await theme(false);
	for (const one of [PHONE, CLOSED, OPENED]) {
		await size(one);
		await write(DRAFT, true);
		await picture(`${one[0]}-right-light-keyboard`, one);
		check(`${one[0]}: the keyboard is open after Back closed the menu`, await keyboardUp());
	}
	await keyboardAway();
}

async function small(): Promise<void> {
	await look("right", false);
	await theme(false);
	const help = async (name: string) => {
		const nodes = await open(), ultra = said("울트라 전송")(nodes)!;
		await shell(`input swipe ${at(ultra)} ${at(ultra)} 700`);
		await until("what the mode does", holds("새 작업을 띄웁니다"));
		await shoot(name);
		await close();
	};
	await size(CLOSED);
	await write(DRAFT);
	await help("fold8-help");
	for (const [scale, one] of [["2.0", ["w320", "840x1680", "420"]], ["2.0", ["w360", "945x1890", "420"]]] as const) {
		await shell(`settings put system font_scale ${scale}`);
		await size(one);
		await write(DRAFT);
		await picture(`${one[0]}-largest-text`, one);
		if (one[0] === "w320") await help("w320-largest-text-help");
		await write(DRAFT, true);
		await picture(`${one[0]}-largest-text-keyboard`, one);
		await keyboardAway();
	}
	await shell("settings put system font_scale 1.0");
	const side = ["side", "2340x1080", "420"];
	await size(side);
	await write(DRAFT);
	await picture("side", side);
	// The phone on its side with its keyboard leaves the tools of the composer no room, so nothing opens there; a little higher they have it, and the arc has not.
	await write(DRAFT, true);
	await shoot("side-keyboard");
	await keyboardAway();
	const low = ["low", "2340x1240", "420"];
	await size(low);
	await write(DRAFT, true);
	await picture("low-keyboard", low);
	await help("low-keyboard-help");
	await keyboardAway();
	await size(CLOSED);
}

/** Records the screen while [body] runs. Android writes the end of the file when it is asked to stop. */
async function film(name: string, body: () => Promise<unknown>): Promise<void> {
	const recording = shell("screenrecord --bit-rate 16000000 --time-limit 40 /sdcard/film.mp4").catch(() => "");
	await Bun.sleep(1300);
	await body();
	await Bun.sleep(700);
	await shell("pkill -INT screenrecord; true");
	await recording;
	await Bun.sleep(500);
	await Bun.write(join(out, `${name}.mp4`), await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
	console.log(`FILM ${name}`);
}
const got = async (text: string, mode: string | null, name: string) => {
	let rows: any[] = [];
	for (const end = Date.now() + 15_000; Date.now() < end && !rows.length;) { rows = received(text); await Bun.sleep(150); }
	await Bun.sleep(1200);
	rows = received(text);
	check(`${name}: "${text}" is at the gateway once, ${mode ?? "plain"}`, rows.length === 1 && (rows[0].mode ?? null) === mode, rows.map((row) => row.mode ?? null));
};

async function films(): Promise<void> {
	await shell("settings put system show_touches 1");
	await size(CLOSED);
	await theme(false);
	await look("right", false);
	/** The places of the menu for the draft in the field, read before a film: reading the screen takes a second. */
	const measured = async () => { const nodes = await open(); await close(); return { send: press(said("일반 전송")(nodes)!), swarm: press(said("스웜 전송")(nodes)!), ultra: press(said("울트라 전송")(nodes)!), stop: said("중단")(nodes) }; };
	const fresh = async (text: string, keys = false) => { const nodes = await chat(); if (editors(nodes)[0]!.text) { await tap(editors(nodes)[0]!); await shell(`input keycombination 113 29; input keyevent 67`); } return write(text, keys); };
	await fresh("Put the results in a table");
	let places = await measured();
	await film("01-일반으로-보내기", () => shell(`${places.send}; sleep 1.3; ${places.send}; sleep 1.2`));
	await got("Put the results in a table", null, "opened and plain");
	await fresh("Add the dates to the table");
	await film("02-빠르게-두-번", () => shell(`${places.send}; sleep 0.1; ${places.send}; sleep 1.4`));
	await got("Add the dates to the table", null, "two quick presses");
	await fresh("Look in the other folder too");
	await film("03-울트라-고르기", () => shell(`${places.send}; sleep 1.3; ${places.ultra}; sleep 1.3`));
	await got("Look in the other folder too", "ultra", "Ultra");

	const typed = await fresh("Draw the new first screen", true);
	places = await measured();
	const outside = `input tap 300 ${Math.round(editors(typed)[0]!.top - 260)}`;
	await film("04-바깥을-눌러-닫기", () => shell(`${places.send}; sleep 1.2; ${outside}; sleep 0.9; input text '%splease'; sleep 0.9`));
	check("a press outside: the keyboard stays, and the words go on where the caret was", await keyboardUp() && editors(await screen())[0]!.text === "Draw the new first screen please", { up: await keyboardUp(), text: editors(await screen())[0]?.text });
	check("a press outside sends nothing", received("Draw the new first screen").length + received("Draw the new first screen please").length === 0);
	await keyboardAway();

	await shell("settings put system show_touches 0");
}

/** Bug 926: a phone on its side with its keyboard open. The picture shows it: the tree names the area of a press, which stays 48dp high while the button itself is drawn as a thin line. */
async function sideways(): Promise<void> {
	const [name, pixels, density] = ["sideways", "2340x1080", "420"] as Size;
	await size([name, pixels, density]);
	await write(DRAFT, true);
	await shoot("sideways-keyboard");
	await keyboardAway();
	await size(CLOSED);
}

/** The film of the stop button pressed in the open menu; the text that waited goes out with Swarm after it. */
async function stopFilm(): Promise<void> {
	await size(CLOSED);
	await theme(false);
	await look("right", false);
	await write("Sort the photos by month");
	await shell("settings put system show_touches 1");
	await answering(async () => {
		const nodes = await open();
		await close();
		const at = (name: string) => press(said(name)(nodes)!);
		await film("05-답하는-중에-중단", async () => {
			await shell(`${at("일반 전송")}; sleep 1.3; ${at("중단")}; sleep 1.5`);
			// Before the next text goes out: its answer brings a stop button of its own.
			const seen = await screen();
			check("stop works while the menu is open", !said("중단")(seen) && !!said("일반 전송")(seen), names(seen));
			await shell(`${at("스웜 전송")}; sleep 1.2`);
		});
	});
	await got("Sort the photos by month", "swarm", "Swarm after stop");
	await shell("settings put system show_touches 0");
}

/** One press on the stop button of the open menu stops the answer: when the answer began before the menu opened, on a chat that has been there all along, and when it begins while the menu is open. */
async function stopping(): Promise<void> {
	await size(CLOSED);
	await look("right", false);
	await write("Keep this text");
	await shell("logcat -c");
	const asked = async () => { await model("hold"); web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "지난달 것도 정리해 줘" } })); };
	/** Whether one press at the place of the stop button ends the answer, and the menu stays. */
	const pressed = async (name: string) => {
		const nodes = await until("the stop button", said("중단"), 15).then(() => screen(), () => screen());
		await shoot(name);
		const stop = said("중단")(nodes);
		if (!stop) return { read: names(nodes) };
		await tap(stop);
		return until("the end of the answer", (seen) => !said("중단")(seen) && said("일반 전송")(seen), 10).then(() => null, (error) => String(error));
	};
	await asked();
	await until("the stop button of the composer", said("중단"));
	await tap(await until("the send button", said("전송")));
	await until("the menu", said("일반 전송"));
	const before = await pressed("stop-answer-first");
	check("one press stops an answer that began before the menu opened", before === null, before);
	await model("release");
	await close();
	await open();
	await asked();
	const later = await pressed("stop-menu-first");
	check("one press stops an answer that began while the menu was open", later === null, later);
	await model("release");
	await close();
	await Bun.write(join(out, "radial-log.txt"), await run("adb", API, "logcat", "-d", "-s", "RADIAL"));
}

async function back(): Promise<void> {
	await size(CLOSED);
	await look("right", false);
	const once = async (way: string) => {
		await write("Keep this text", true);
		await open();
		await close();
		check(`Back, ${way}: closes the menu alone`, await keyboardUp() && editors(await screen())[0]!.text === "Keep this text");
		await shell("input keyevent 4");
		await Bun.sleep(700);
		check(`Back, ${way}: the next one closes the keyboard`, !(await keyboardUp()));
		await open();
		await close();
		check(`Back, ${way}: closes the menu without a keyboard, and the app stays`, said("전송")(await screen()) !== undefined);
	};
	await once("as a key");
	// Android 16 calls the app instead of sending the key. The same path on this version, for every app: the switch is read when Android starts.
	await adb("root");
	await adb("wait-for-device");
	await shell("setprop persist.wm.debug.predictive_back_always_enforce 1; stop; start");
	await Bun.sleep(4000);
	await run("wait", API);
	await until("the home screen", (nodes) => nodes.length > 0);
	await start();
	await chat();
	await once("as a call");
	notes["back as a call"] = (await shell(`logcat -d | grep -iE 'OnBackInvokedCallback is not enabled' | tail -2; true`)) || "no warning that the app takes keys";
	await shell("setprop persist.wm.debug.predictive_back_always_enforce 0");
}

await run("start-adb").catch(() => undefined);
const emu = Bun.spawn([emulator, "run", API], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
// The emulator starts through LaunchServices, so it outlives this process: a run that is stopped halfway closes it as well.
let closing: Promise<void> | null = null;
const end = () => closing ??= (async () => {
	await run("stop", API).catch(() => undefined);
	await Promise.race([emu.exited, Bun.sleep(30_000)]);
	emu.kill();
	await run("stop-adb").catch(() => undefined);
	await web.close().catch(() => undefined);
	await server.stop();
})();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void end().finally(() => process.exit(143)));
let failed = "";
try {
	await api("/api/settings/language", "PUT", { language: "ko" });
	await run("wait", API);
	await shell("settings put secure show_ime_with_hard_keyboard 1; settings put global window_animation_scale 1; settings put global transition_animation_scale 1; settings put global animator_duration_scale 1; settings put system font_scale 1.0; svc power stayon true; input keyevent 82; logcat -c || true");
	await size(PHONE);
	await theme(false);
	await enroll();
	for (const [name, body] of Object.entries({ stopping, stopFilm, sideways, shots, keyboard, small, films, back })) {
		if (!parts.includes(name)) continue;
		// A part that fails is told with a picture, and the next one starts from a fresh app.
		try { await body(); } catch (error) {
			check(name, false, error instanceof Error ? error.message : String(error));
			await shoot(`failure-${name}`).catch(() => undefined);
			await model("release");
			await shell("settings put system font_scale 1.0; cmd uimode night no; settings put system show_touches 0");
		}
	}
	const died = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
	if (died.includes(PKG)) throw new Error(`the app crashed or hung: ${died.slice(0, 1500)}`);
} catch (error) {
	failed = error instanceof Error ? error.stack ?? error.message : String(error);
	await Bun.write(join(out, "failure.png"), await run("adb", API, "exec-out", "screencap", "-p").catch(() => new Uint8Array()));
	await Bun.write(join(out, "failure-log.txt"), await run("adb", API, "logcat", "-d", "-b", "crash").catch(() => new Uint8Array()));
} finally {
	await end();
	writeFileSync(join(out, `notes-${parts.join("-")}.json`), `${JSON.stringify(notes, null, "\t")}\n`);
	console.log(failed ? `FILM_FAILED ${failed}` : `FILM_DONE wrong=${failures.length}`);
	process.exit(failed || failures.length ? 1 : 0);
}
