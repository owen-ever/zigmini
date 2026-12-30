// Work 78761c5e: where the last line of the chat stands while the room of the chat changes, filmed on an owned emulator before and after the change, against an
// isolated gateway with an invented chat.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> bun last-line-film.ts <emulator.sh> <folder> <name>:<part>[,<part>...]=<apk> [<name>:<parts>=<apk> ...]
// The parts: end (the chat at its end, the keyboard comes and goes twice), dark (the same in the dark look), near (a little above the end, where the chat still follows
// it), reading (further up), turned (the other press on the way), grow (a draft of five lines and back), reference (a message is referred to and let go), voice (the
// line of the voice), fold (the phone is unfolded and folded, in pictures and places instead of a film).
// Next to each film stands a .json with the places at rest; last-line-measure.ts reads the film with it. All apks are debug builds of one key.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../../src/store.ts";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const [emulator, out, ...named] = process.argv.slice(2) as [string, string, ...string[]];
if (!named.length) throw new Error("usage: last-line-film.ts <emulator.sh> <folder> <name>:<part>[,<part>...]=<apk> ...");
const apks = named.map((one) => { const [, name, parts, apk] = /^(\w+):([\w,]+)=(.+)$/.exec(one)!; return { name: name!, parts: parts!.split(","), apk: apk! }; });
mkdirSync(out, { recursive: true });
const ROOT = join(import.meta.dir, "../../.."), PKG = "dev.zigmini.app", API = "35";
const WIDTHS = [["phone", "1080x2340", "420"], ["fold8", "1248x1972", "480"]] as const, OPENED = ["2448x1848", "420"] as const;
const LAST = "여기가 이 대화의 마지막 줄입니다.";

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
const editors = (nodes: Node[]) => nodes.filter((n) => n.cls === "android.widget.EditText");
const press = (n: Node) => `input tap ${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}`;
const tap = (n: Node) => shell(press(n));
const BACK = "input keyevent 4";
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
	throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${nodes.map((n) => n.text || n.said).filter(Boolean).join(" | ").slice(0, 700)}`);
}
const keyboardAway = async () => { if (await shell("dumpsys input_method | grep -c mInputShown=true || true") !== "0") { await shell(BACK); await Bun.sleep(900); } };

const LONG = "정리했습니다. 지난주에 정한 일은 세 가지입니다. 첫째, 안내 글은 짧은 문장으로 씁니다. 둘째, 사진은 한 화면에 네 장까지 보여 줍니다. 셋째, 새 기능은 한 번에 하나씩 켭니다.\n\n아직 정하지 못한 일은 두 가지입니다. 알림을 보내는 시각과 첫 화면의 순서입니다. 두 가지 모두 다음 회의에서 정하면 됩니다.";
const free = () => { const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const port = probe.port!; void probe.stop(true); return port; };
const lan = free(), tls = free();
const server = await startInboxServer({
	omoBin: process.env.ZGW_OMO_BIN, modelFixture: join(ROOT, "test/fixtures/forced-takeover-model.ts"), env: { ZGW_LAN_PORT: String(lan), ZGW_LAN_TLS_PORT: String(tls) },
	prepare: (harness, dataDir) => {
		// An emulator reaches this computer as 10.0.2.2.
		writeFileSync(join(harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lan}` }));
		const store = new Store(dataDir);
		try {
			for (let i = 1; i <= 8; i++) {
				store.appendEvent("main", "message.user", { text: `질문 ${i}입니다. 이번 주에 바뀐 것을 알려 주세요.`, src: "web", trust: "owner" });
				store.appendEvent("main", "message.final", { text: i < 8 ? LONG : `${LONG}\n\n${LAST}` });
			}
		} finally { store.close(); }
	},
});
const api = async (path: string, method: string, body: unknown) => {
	const answer = await fetch(`${server.webUrl}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	if (!answer.ok) throw new Error(`${path}: ${answer.status} ${(await answer.text()).slice(0, 200)}`);
	return answer.json() as Promise<any>;
};
const start = () => shell(`am start -W -n ${PKG}/.MainActivity`);
const chat = () => until("the chat", (nodes) => editors(nodes).length === 1 && holds("연결됨")(nodes) && holds("첨부와 참조")(nodes) && nodes);
/** The app starts anew: the chat stands at its end, and the draft is empty. */
async function fresh(): Promise<Node[]> {
	await shell(`am force-stop ${PKG}`);
	await start();
	await until("the last line", (nodes) => holds("연결됨")(nodes) && holds(LAST)(nodes));
	await Bun.sleep(1000);
	return chat();
}
async function enroll(apk: string): Promise<void> {
	await adb("install", "-r", apk);
	await shell(`pm clear ${PKG}; pm grant ${PKG} android.permission.POST_NOTIFICATIONS; pm grant ${PKG} android.permission.RECORD_AUDIO`);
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

const place = (n: Node | undefined) => n && { left: n.left, top: n.top, right: n.right, bottom: n.bottom };
const places = (nodes: Node[]) => ({ clip: place(holds("첨부와 참조")(nodes)), field: place(editors(nodes)[0]), last: place(holds(LAST)(nodes)) });
const picture = async (name: string) => { await Bun.write(join(out, `${name}.png`), await run("adb", API, "exec-out", "screencap", "-p")); };
/** Records the screen while [body] runs, with the places at rest beside the film. Android writes the end of the file when it is asked to stop. */
async function film(name: string, density: string, body: () => Promise<unknown>): Promise<void> {
	writeFileSync(join(out, `${name}.json`), JSON.stringify({ density: Number(density) / 160, ...places(await chat()) }));
	const recording = shell("screenrecord --bit-rate 16000000 --time-limit 60 /sdcard/film.mp4").catch(() => "");
	await Bun.sleep(1200);
	await body();
	await Bun.sleep(500);
	await shell("pkill -INT screenrecord; true");
	await recording;
	await Bun.sleep(500);
	await Bun.write(join(out, `${name}.mp4`), await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
	console.log(`FILM ${name}`);
}
/** The finger pulls the chat by these steps and waits before it leaves, so nothing glides on. */
const pull = async (...steps: number[]) => {
	let y = 700;
	await shell(`input motionevent DOWN 60 ${y}; ${steps.map((step) => `input motionevent MOVE 60 ${y += step}`).join("; ")}; sleep 0.3; input motionevent UP 60 ${y}`);
	await Bun.sleep(700);
};

async function films({ name, parts, apk }: (typeof apks)[number]): Promise<void> {
	for (const [width, pixels, density] of WIDTHS) {
		await shell(`am force-stop ${PKG}; wm size ${pixels}; wm density ${density}`);
		await adb("install", "-r", "-d", apk);
		const scene = `${name}-${width}`, dp = Number(density) / 160;
		const open = press(editors(await fresh())[0]!);
		const twice = `${open}; sleep 1; ${BACK}; sleep 1.1; ${open}; sleep 1; ${BACK}; sleep 1.1`;
		// The app has just started: the first part needs no other start.
		if (parts.includes("end")) {
			await film(`${scene}-end`, density, () => shell(twice));
			await shell(`${open}; sleep 1.2`);
			await picture(`${scene}-end-open`);
		}
		// What the width does not change is filmed on the phone alone.
		if (parts.includes("dark") && width === "phone") {
			await shell("cmd uimode night yes");
			await fresh();
			await film(`${scene}-dark`, density, () => shell(twice));
			await shell("cmd uimode night no");
		}
		if (parts.includes("near") && width === "phone") {
			await fresh();
			// Up, and a part of the way back: the way down follows again within 40dp of the end.
			await pull(Math.round(30 * dp), Math.round(30 * dp), -Math.round(12 * dp), -Math.round(12 * dp), -Math.round(12 * dp));
			await film(`${scene}-near`, density, () => shell(twice));
		}
		if (parts.includes("reading")) {
			await fresh();
			await pull(200, 200, 200);
			await film(`${scene}-reading`, density, () => shell(twice));
		}
		if (parts.includes("turned")) {
			await fresh();
			await film(`${scene}-turned`, density, async () => {
				// Without the keyboard Back would leave the app.
				const shut = `if dumpsys input_method | grep -q mInputShown=true; then ${BACK}; fi`;
				for (const wait of ["0.16", "0.22", "0.28"]) await shell(`${open}; sleep 1; ${shut}; sleep ${wait}; ${open}; sleep 1; ${shut}; sleep 1.1; ${open}; sleep ${wait}; ${shut}; sleep 1.1`);
			});
		}
		if (parts.includes("grow")) {
			await fresh();
			// Enter alone: the app leaves Enter to the keyboard while that still puts a word together.
			await film(`${scene}-grow`, density, () => shell(`${open}; sleep 1.2; for i in 1 2 3 4; do input keyevent 66; sleep 0.6; done; sleep 0.4; for i in 1 2 3 4; do input keyevent 67; sleep 0.6; done; ${BACK}; sleep 1.1`));
		}
		if (parts.includes("reference") && width === "phone") {
			const nodes = await fresh(), line = holds(LAST)(nodes)!, y = Math.round((line.top + line.bottom) / 2);
			await film(`${scene}-reference`, density, async () => {
				await shell(`input swipe ${Math.round(line.left + 250 * dp)} ${y} ${Math.round(line.left + 60 * dp)} ${y} 250; sleep 1`);
				const seen = await until("the reference in the composer", (now) => holds("참조 1/4")(now) && now);
				writeFileSync(join(out, `${scene}-reference-added.json`), JSON.stringify({ ...places(seen), count: place(holds("참조 1/4")(seen)) }));
				await picture(`${scene}-reference-added`);
				await tap(seen.find((n) => n.text === "제거" || n.said.includes("제거"))!);
				await Bun.sleep(700);
			});
		}
		if (parts.includes("voice") && width === "phone") {
			const nodes = await fresh();
			await film(`${scene}-voice`, density, async () => {
				await tap(holds("눌러서 말하기")(nodes)!);
				const seen = await until("the line of the voice", (now) => now.find((n) => n.text.startsWith("녹음 중")) && now);
				writeFileSync(join(out, `${scene}-voice-line.json`), JSON.stringify({ ...places(seen), line: place(seen.find((n) => n.text.startsWith("녹음 중"))) }));
				await picture(`${scene}-voice-line`);
				await tap(seen.find((n) => n.text === "취소")!);
				await Bun.sleep(700);
			});
		}
		// One closed width is enough: the phone that unfolds is the wider one.
		if (parts.includes("fold") && width === "fold8") {
			const steps: Record<string, unknown> = {};
			const step = async (what: string, [size, dots]: readonly [string, string]) => {
				await shell(`wm size ${size}; wm density ${dots}`);
				await Bun.sleep(2500);
				const nodes = await chat();
				steps[what] = { ...places(nodes), questions: nodes.filter((n) => n.text.startsWith("질문")).map((n) => ({ text: n.text.slice(0, 4), top: n.top })) };
				await picture(`${scene}-fold-${what}`);
			};
			await fresh();
			await step("0-closed", [pixels, density]);
			await step("1-opened", OPENED);
			await step("2-closed", [pixels, density]);
			await step("3-opened", OPENED);
			await step("4-closed", [pixels, density]);
			await pull(200, 200, 200);
			await step("5-reading-closed", [pixels, density]);
			await step("6-reading-opened", OPENED);
			await step("7-reading-closed", [pixels, density]);
			writeFileSync(join(out, `${scene}-fold-places.json`), JSON.stringify(steps, null, "\t"));
			console.log(`FOLD ${scene} ${JSON.stringify(steps)}`);
		}
	}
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
	await run("wait", API);
	await shell("settings put secure show_ime_with_hard_keyboard 1; settings put global window_animation_scale 1; settings put global transition_animation_scale 1; settings put global animator_duration_scale 1; settings put system font_scale 1.0; svc power stayon true; input keyevent 82; logcat -c || true");
	await shell(`wm size ${WIDTHS[0][1]}; wm density ${WIDTHS[0][2]}`);
	await enroll(apks[0]!.apk);
	for (const one of apks) await films(one);
	const died = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
	if (died.includes(PKG)) throw new Error(`the app crashed or hung: ${died.slice(0, 800)}`);
} catch (error) {
	failed = error instanceof Error ? error.stack ?? error.message : String(error);
	await Bun.write(join(out, "failure.png"), await run("adb", API, "exec-out", "screencap", "-p").catch(() => new Uint8Array()));
} finally {
	await close();
	console.log(failed ? `FILM_FAILED ${failed}` : "FILM_DONE");
	process.exit(failed ? 1 : 0);
}
