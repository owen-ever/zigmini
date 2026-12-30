// Work 5454b5f2, improvement 914: the upper edge of the messages on an owned emulator, before and after the change, against an isolated gateway with an invented chat.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> bun fade-check.ts <emulator.sh> <folder> <pictures|film|costs[:rounds]|lowspec>[,...] <name>=<apk> [<name>=<apk> ...]
// "pictures" puts the same place of the chat under the head of each apk, "film" records a slow scroll, "costs" measures the app's processor time while it
// rests and scrolls, the apks in turns, "lowspec" pictures the last apk in the low-spec look with my bubble under the head. The screen is as wide as the closed foldable in the operator's picture. All apks are debug builds of one key.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { dirname, join } from "node:path";
import { Store } from "../../../src/store.ts";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const [emulator, out, wanted, ...named] = process.argv.slice(2) as [string, string, string, ...string[]];
if (!named.length) throw new Error("usage: fade-check.ts <emulator.sh> <folder> <pictures|film|costs[:rounds]|lowspec>[,...] <name>=<apk> ...");
const parts = new Map(wanted.split(",").map((part) => { const [what, times = "3"] = part.split(":"); return [what!, Number(times)] as const; }));
const apks = named.map((one) => one.split("=") as [string, string]);
mkdirSync(out, { recursive: true });
const ROOT = join(import.meta.dir, "../../.."), PKG = "dev.zigmini.app", API = "35";
const WIDTH = 1248, HEIGHT = 2520, DENSITY = 420, dp = (n: number) => Math.round(n * DENSITY / 160);

const run = async (...args: string[]): Promise<Uint8Array> => {
	const child = Bun.spawn([emulator, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, errors] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error(`${args.slice(0, 5).join(" ")}: ${errors.slice(0, 400)}`);
	return bytes;
};
const adb = async (...args: string[]) => new TextDecoder().decode(await run("adb", API, ...args)).trim();
const shell = (command: string) => adb("shell", command);

interface Node { readonly text: string; readonly cls: string; readonly enabled: boolean; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
const plain = (s: string) => s.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code))).replaceAll("&quot;", "\"").replaceAll("&apos;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
async function screen(): Promise<Node[]> {
	const dumped = await shell("uiautomator dump /sdcard/qa.xml >/dev/null 2>&1; cat /sdcard/qa.xml").catch(() => "");
	return [...dumped.matchAll(/<node ([^>]*)>/g)].map((match) => {
		const attr = (name: string) => plain(new RegExp(`(?:^| )${name}="([^"]*)"`).exec(match[1]!)?.[1] ?? "");
		const [left, top, right, bottom] = (attr("bounds").match(/\d+/g) ?? ["0", "0", "0", "0"]).map(Number) as [number, number, number, number];
		return { text: attr("text") || attr("content-desc"), cls: attr("class"), enabled: attr("enabled") === "true", left, top, right, bottom };
	});
}
const holds = (part: string) => (nodes: Node[]) => nodes.find((n) => n.text.includes(part));
const editors = (nodes: Node[]) => nodes.filter((n) => n.cls === "android.widget.EditText");
const tap = (n: Node) => shell(`input tap ${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}`);
/** A phone screen has no event that adb can wait for, so this reads it again until the answer or the deadline. */
async function until<T>(what: string, find: (nodes: Node[]) => T | undefined | false | null, seconds = 60): Promise<T> {
	let nodes: Node[] = [];
	for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
		nodes = await screen();
		const allow = (holds("always run in background")(nodes) ?? holds("gnore battery optimizations")(nodes)) && nodes.find((n) => /^(allow|yes)$/i.test(n.text));
		if (allow) { await tap(allow); continue; }
		const found = find(nodes);
		if (found) return found;
	}
	throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${nodes.map((n) => n.text).filter(Boolean).join(" | ").slice(0, 700)}`);
}
const shoot = async (name: string) => { await Bun.write(join(out, `${name}.png`), await run("adb", API, "exec-out", "screencap", "-p")); };

/** A pull of the chat by this many pixels, down with a plus, that rests before the finger leaves, so nothing glides on. */
async function pull(by: number): Promise<void> {
	const slop = 21 * Math.sign(by), from = by > 0 ? 560 : 1900, x = 60;
	const moves = Array.from({ length: 4 }, (_, i) => `input motionevent MOVE ${x} ${Math.round(from + slop + by * (i + 1) / 4)}`);
	await shell([`input motionevent DOWN ${x} ${from}`, ...moves, `input motionevent MOVE ${x} ${from + slop + by}`, `sleep 0.2`, `input motionevent UP ${x} ${from + slop + by}`].join("; "));
}
/** Where the messages begin: the head is 56dp high and its words stand in its middle. */
const listTop = (nodes: Node[]) => { const word = holds("새 세션")(nodes)!; return Math.round((word.top + word.bottom) / 2) + dp(28); };
/** Scrolls until the lower end of what holds [part] stands [under] dp below the head. It is looked for upwards. */
async function place(part: string, under: number): Promise<void> {
	for (let i = 0; i < 60; i++) {
		const nodes = await screen(), found = holds(part)(nodes);
		if (!found) { await pull(1200); continue; }
		const by = listTop(nodes) + dp(under) - found.bottom;
		// Its lower end can lie under the composer: then its bounds end there.
		if (Math.abs(by) <= 2) return;
		await pull(Math.max(-1200, Math.min(1200, by)));
	}
	throw new Error(`not placed: ${part}`);
}

const MINE = "내일 회의에서 쓸 자료를 한 장으로 정리해 주세요. 지난주에 정한 일과 아직 정하지 못한 일을 나눠서 보고 싶어요. 마지막에는 다음에 할 일을 적어 주세요.";
const LONG = "정리했습니다. 지난주에 정한 일은 세 가지입니다. 첫째, 안내 글은 짧은 문장으로 씁니다. 둘째, 사진은 한 화면에 네 장까지 보여 줍니다. 셋째, 새 기능은 한 번에 하나씩 켭니다.\n\n아직 정하지 못한 일은 두 가지입니다. 알림을 보내는 시각과 첫 화면의 순서입니다. 두 가지 모두 다음 회의에서 정하면 됩니다. 먼저 정해야 하는 것은 첫 화면의 순서입니다. 순서가 정해져야 알림에서 어느 화면을 열지 고를 수 있습니다.";
const TABLE = "할 일을 표로 나눴습니다.\n\n| 순서 | 할 일 | 맡은 사람 |\n|---|---|---|\n| 하나 | 첫 화면의 순서 정하기 | 기획 |\n| 둘 | 알림 시각 정하기 | 운영 |\n| 셋 | 안내 글 고치기 | 디자인 |\n| 넷 | 사진 네 장 고르기 | 디자인 |";
const CODE = "이렇게 바꾸면 됩니다.\n\n```ts\nconst order = [\"home\", \"inbox\", \"works\"];\nfor (const page of order) {\n\topen(page);\n\tawait shown(page);\n}\nconsole.log(\"done\", order.length);\n```";
const seed = (dataDir: string) => {
	const media = join(dirname(dataDir), "media");
	mkdirSync(media, { recursive: true });
	copyFileSync(join(ROOT, "docs/images/feature-work.png"), join(media, "qa-picture.png"));
	const store = new Store(dataDir);
	try {
		const mine = (text: string, images?: string[]) => store.appendEvent("main", "message.user", { text, src: "web", trust: "owner", ...(images ? { images } : {}) });
		const answer = (text: string) => store.appendEvent("main", "message.final", { text });
		for (let i = 0; i < 2; i++) { mine(`처음 질문 ${i + 1}입니다. 이번 주에 바뀐 것을 알려 주세요.`); answer(LONG); }
		mine("그림을 보고 어디를 고칠지 알려 주세요.", ["qa-picture.png"]);
		answer(`이 그림에서 봤습니다.\n\n![앱의 화면](/api/media/qa-picture.png)\n\n${LONG}`);
		mine("할 일을 표로 나눠 주세요.");
		answer(TABLE);
		mine("코드로는 어떻게 쓰나요?");
		answer(CODE);
		mine(MINE);
		answer(LONG);
		for (let i = 0; i < 2; i++) { mine(`이어지는 질문 ${i + 1}입니다. 조금 더 자세히 알려 주세요.`); answer(LONG); }
	} finally { store.close(); }
};

const free = () => { const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const port = probe.port!; void probe.stop(true); return port; };
const lan = free(), tls = free();
const server = await startInboxServer({
	omoBin: process.env.ZGW_OMO_BIN, modelFixture: join(ROOT, "test/fixtures/forced-takeover-model.ts"), env: { ZGW_LAN_PORT: String(lan), ZGW_LAN_TLS_PORT: String(tls) },
	prepare: (harness, dataDir) => {
		// An emulator reaches this computer as 10.0.2.2.
		writeFileSync(join(harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lan}` }));
		seed(dataDir);
	},
});
const api = async (path: string, method: string, body: unknown) => {
	const answer = await fetch(`${server.webUrl}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	if (!answer.ok) throw new Error(`${path}: ${answer.status} ${(await answer.text()).slice(0, 200)}`);
	return answer.json() as Promise<any>;
};
const start = () => shell(`am start -W -n ${PKG}/.MainActivity`);
async function use(apk: string): Promise<void> {
	await shell(`am force-stop ${PKG}`).catch(() => "");
	await adb("install", "-r", "-d", apk);
	await start();
	await until("the chat", (nodes) => editors(nodes).length === 1 && holds("연결됨")(nodes));
}
async function enroll(apk: string): Promise<void> {
	await adb("install", "-r", apk);
	await shell(`pm clear ${PKG}; pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
	await start();
	const { payload } = await api("/api/enroll/tokens", "POST", { createdBy: "web" });
	const fields = await until("the two fields of the enrollment", (nodes) => editors(nodes).length >= 2 && editors(nodes));
	await tap(fields[1]!);
	await shell(`input text '${payload}'`);
	if (await shell("dumpsys input_method | grep -c mInputShown=true || true") !== "0") await shell("input keyevent 4");
	let seenAt = -1;
	await tap(await until("the enroll button at rest", (nodes) => { const n = nodes.find((node) => ["등록", "Enroll"].includes(node.text) && node.enabled); const still = n !== undefined && n.top === seenAt; seenAt = n?.top ?? -1; return still && n; }));
	await until("the chat", (nodes) => editors(nodes).length === 1 && holds("연결됨")(nodes));
}
const night = async (dark: boolean) => { await shell(`cmd uimode night ${dark ? "yes" : "no"}`); await Bun.sleep(700); };

/** The same places of the chat, by what is cut at the head, from the end of the chat upwards. Code, a table and a picture stand above my next message, which the screen reads out. */
async function pictures(name: string): Promise<void> {
	const places = [["mine", "내일 회의에서 쓸 자료", 32], ["code", "내일 회의에서 쓸 자료", 150], ["table", "코드로는 어떻게 쓰나요", 138], ["image", "할 일을 표로 나눠", 370], ["answer", "아직 정하지 못한 일은", 53]] as const;
	const both = async (what: string) => { for (const dark of [false, true]) { await night(dark); await shoot(`${name}-${dark ? "dark" : "light"}-${what}`); } };
	for (const [what, part, under] of places) {
		await place(part, under);
		await both(what);
		if (what !== "mine") continue;
		await tap(await until("the button up", (nodes) => nodes.find((n) => n.text === "▲" && n.enabled)));
		await both("up");
	}
	await shell("for i in 1 2 3 4 5 6 7 8; do input swipe 60 600 60 2000 60; done");
	await both("start");
}

/** A slow scroll up and down through my message, the code, the table and the picture. Android writes the end of the file when it is asked to stop. */
async function film(name: string): Promise<void> {
	for (const dark of [false, true]) {
		await place("내일 회의에서 쓸 자료", 32);
		await night(dark);
		const recording = shell("screenrecord --bit-rate 16000000 --time-limit 30 /sdcard/film.mp4").catch(() => "");
		await Bun.sleep(1200);
		for (const [from, to] of [[1700, 1500], [900, 1900], [900, 1900], [1900, 900], [1900, 900]]) await shell(`input swipe 60 ${from} 60 ${to} 3000`);
		await Bun.sleep(500);
		await shell("pkill -INT screenrecord; true");
		await recording;
		await Bun.sleep(500);
		await Bun.write(join(out, `film-${name}-${dark ? "dark" : "light"}.mp4`), await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
		console.log(`FILM ${name} ${dark ? "dark" : "light"}`);
	}
}

/** The processor time of the app's own process from /proc over five seconds at rest and about ten of a slow scroll, as in cpu/app.md of work 52664c6d. */
async function costs(rounds: number): Promise<void> {
	const rows: Record<string, unknown>[] = [];
	const ticks = async () => {
		const pid = await shell(`pidof ${PKG}`), sums: Record<string, number> = { all: 0, screen: 0, drawing: 0 };
		for (const line of (await shell(`for t in /proc/${pid}/task/*; do echo "$(basename $t) $(cat $t/stat)"; done 2>/dev/null; true`)).split("\n")) {
			const rest = line.slice(line.lastIndexOf(")") + 2).split(" "), spent = (Number(rest[11]) || 0) + (Number(rest[12]) || 0);
			sums.all! += spent;
			if (line.split(" ", 1)[0] === pid) sums.screen! += spent; else if (line.includes("(RenderThread)")) sums.drawing! += spent;
		}
		return { ...sums, at: performance.now() } as Record<string, number>;
	};
	await shell("settings put global animator_duration_scale 1");
	await night(false);
	for (let round = 1; round <= rounds; round++) for (const [name, apk] of apks) {
		await use(apk);
		await place("내일 회의에서 쓸 자료", 32);
		for (const [state, during] of [["idle", () => Bun.sleep(5000)], ["scrolling", () => shell([[900, 1900], [1900, 900], [900, 1900], [1900, 900], [900, 1900]].map(([y, to]) => `input swipe 60 ${y} 60 ${to} 2000`).join("; "))]] as const) {
			await Bun.sleep(3000);
			await shell(`dumpsys gfxinfo ${PKG} reset > /dev/null`);
			const from = await ticks();
			await during();
			const to = await ticks(), seconds = (to.at! - from.at!) / 1000, info = await shell(`dumpsys gfxinfo ${PKG}`), share = (what: string) => Math.round((to[what]! - from[what]!) / seconds * 10) / 10;
			const number = (what: string) => Number(new RegExp(`${what}: (\\d+)`).exec(info)?.[1] ?? 0);
			rows.push({ round, name, state, seconds: Math.round(seconds * 10) / 10, frames: number("Total frames rendered"), macLoad: Math.round(loadavg()[0]! * 10) / 10, cpuPercent: share("all"), screen: share("screen"), drawing: share("drawing"), framesPerSecond: Math.round(number("Total frames rendered") / seconds * 10) / 10, janky: number("Janky frames"), p90: number("90th percentile") });
			console.log(`COST ${JSON.stringify(rows.at(-1))}`);
		}
	}
	writeFileSync(join(out, "costs.json"), `${JSON.stringify(rows, null, "\t")}\n`);
}

/** The last apk with the low-spec switch of the More page on, my bubble under the head, light and dark. */
async function lowspec([name, apk]: [string, string]): Promise<void> {
	await use(apk);
	const menu = (item: string) => (nodes: Node[]) => nodes.find((n) => n.text.split(/, |\n/)[0] === item);
	await tap(await until("the More page", menu("더보기")));
	// The row says its name twice: as its text at the left, and as the switch at the right, which alone takes the press. The app keeps what was chosen,
	// and that is what tells whether the switch is on: Android's list of the screen does not.
	const on = async () => /name="low_spec" value="true"/.test(await shell(`run-as ${PKG} sh -c 'grep -h low_spec shared_prefs/*.xml' || true`));
	const switches = (nodes: Node[]) => nodes.filter((n) => n.text === "저사양 모드").sort((a, b) => b.left - a.left);
	const known = await until("the low-spec switch", (nodes) => switches(nodes).length === 2 && switches(nodes)[0]);
	if (!await on()) await tap(known);
	for (const end = Date.now() + 15_000; !await on();) if (Date.now() > end) throw new Error("the low-spec switch did not turn on");
	console.log("LOWSPEC on");
	await shoot(`${name}-lowspec-switch`);
	await tap(await until("the chat page", menu("딸깍")));
	await until("the chat", (nodes) => editors(nodes).length === 1);
	await place("내일 회의에서 쓸 자료", 32);
	for (const dark of [false, true]) { await night(dark); await shoot(`${name}-lowspec-${dark ? "dark" : "light"}`); }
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
let failed = "";
try {
	await api("/api/settings/language", "PUT", { language: "ko" });
	console.log(`ISOLATED gateway home=${server.harness.home} web=${server.webUrl} lan=${lan} tls=${tls}`.replaceAll(process.env.HOME!, "~"));
	await run("wait", API);
	await shell(`wm size ${WIDTH}x${HEIGHT}; wm density ${DENSITY}`);
	await shell("settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system font_scale 1.0; svc power stayon true; input keyevent 82; logcat -c || true");
	await enroll(apks[0]![1]);
	if (parts.has("pictures")) for (const [name, apk] of apks) { await use(apk); await pictures(name); console.log(`PICTURES ${name}`); }
	if (parts.has("film")) for (const [name, apk] of apks) { await use(apk); await film(name); }
	if (parts.has("costs")) await costs(parts.get("costs")!);
	if (parts.has("lowspec")) await lowspec(apks.at(-1)!);
	const died = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
	if (died.includes(PKG)) throw new Error(`the app crashed or hung: ${died.slice(0, 800)}`);
} catch (error) {
	failed = error instanceof Error ? error.stack ?? error.message : String(error);
	await shoot("failure").catch(() => undefined);
} finally {
	await close();
	console.log(failed ? `FADE_FAILED ${failed}` : "FADE_DONE");
	process.exit(failed ? 1 : 0);
}
