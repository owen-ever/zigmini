// Work fe7772f7: the bar of the app while the keyboard comes and goes, filmed on an owned emulator before and after the change, against an isolated gateway with an invented chat.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> bun keyboard-film.ts <emulator.sh> <folder> <name>:<part>[,<part>...]=<apk> [<name>:<parts>=<apk> ...]
// The parts: end (the chat at its end), reading (further up), turned (the other press on the way), plain (low-spec), still (Android's animations off),
// together (another page is pressed while the bar comes up), start (the app starts), more (a field of the More page).
// Next to each film stands a .json with the places of the composer and the bar at rest; measure.ts reads the film with it. All apks are debug builds of one key.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../../src/store.ts";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const [emulator, out, ...named] = process.argv.slice(2) as [string, string, ...string[]];
if (!named.length) throw new Error("usage: keyboard-film.ts <emulator.sh> <folder> <name>:<part>[,<part>...]=<apk> ...");
const apks = named.map((one) => { const [, name, parts, apk] = /^(\w+):([\w,]+)=(.+)$/.exec(one)!; return { name: name!, parts: parts!.split(","), apk: apk! }; });
mkdirSync(out, { recursive: true });
const ROOT = join(import.meta.dir, "../../.."), PKG = "dev.zigmini.app", API = "35";
const WIDTHS = [["phone", "1080x2340", "420"], ["fold8", "1248x1972", "480"]] as const;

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
const keyboardUp = async () => (await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0";
const keyboardAway = async () => { if (await keyboardUp()) { await shell(BACK); await Bun.sleep(900); } };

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
const start = () => shell(`am start -W -n ${PKG}/.MainActivity`);
const chat = () => until("the chat with its bar", (nodes) => editors(nodes).length === 1 && holds("연결됨")(nodes) && holds("더보기")(nodes) && nodes);
async function enroll(apk: string): Promise<void> {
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

/** Records the screen while [body] runs, with the places at rest beside the film. Android writes the end of the file when it is asked to stop. */
async function film(name: string, nodes: Node[], body: () => Promise<unknown>): Promise<void> {
	const place = (n: Node | undefined) => n && { left: n.left, top: n.top, right: n.right, bottom: n.bottom };
	writeFileSync(join(out, `${name}.json`), JSON.stringify({ clip: place(nodes.find((n) => n.said === "첨부와 참조")), bar: place(nodes.filter((n) => n.text === "더보기" || n.said === "더보기").at(-1)), field: place(editors(nodes)[0]) }));
	const recording = shell("screenrecord --bit-rate 16000000 --time-limit 40 /sdcard/film.mp4").catch(() => "");
	await Bun.sleep(1200);
	await body();
	await Bun.sleep(500);
	await shell("pkill -INT screenrecord; true");
	await recording;
	await Bun.sleep(500);
	await Bun.write(join(out, `${name}.mp4`), await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
	console.log(`FILM ${name}`);
}
/** The end of the chat: a long pull up, and then none of it is left. */
const toEnd = async () => { await shell("for i in 1 2 3 4 5 6; do input swipe 60 1300 60 400 80; done"); await Bun.sleep(1200); };
/** Six hundred pixels further up, at rest: the finger waits before it leaves, so nothing glides on. */
const further = async () => { await shell("input motionevent DOWN 60 500; input motionevent MOVE 60 700; input motionevent MOVE 60 900; input motionevent MOVE 60 1100; sleep 0.3; input motionevent UP 60 1100"); await Bun.sleep(700); };

async function films({ name, parts, apk }: (typeof apks)[number]): Promise<void> {
	for (const [width, pixels, density] of WIDTHS) {
		await shell(`am force-stop ${PKG}; wm size ${pixels}; wm density ${density}`);
		await adb("install", "-r", "-d", apk);
		await start();
		const field = editors(await chat())[0]!, open = press(field);
		const twice = `${open}; sleep 1; ${BACK}; sleep 1.1; ${open}; sleep 1; ${BACK}; sleep 1.1`;
		for (const light of [true, false]) {
			// The old app is there for the numbers, which no theme changes.
			if (name === "before" && !light) continue;
			await shell(`cmd uimode night ${light ? "no" : "yes"}`);
			await Bun.sleep(1200);
			const theme = `${name}-${width}-${light ? "light" : "dark"}`;
			if (parts.includes("end")) { await toEnd(); await film(`${theme}-end`, await chat(), () => shell(twice)); }
			if (parts.includes("reading")) { await toEnd(); await further(); await film(`${theme}-reading`, await chat(), () => shell(twice)); }
			if (parts.includes("turned")) {
				await toEnd();
				await film(`${theme}-turned`, await chat(), async () => {
					// Without the keyboard Back would leave the app. The composer has arrived after 0.16 s, and the bar is still on its way.
					const shut = `if dumpsys input_method | grep -q mInputShown=true; then ${BACK}; fi`;
					for (const wait of ["0.16", "0.22", "0.28"]) await shell(`${open}; sleep 1; ${shut}; sleep ${wait}; ${open}; sleep 1; ${shut}; sleep 1.1; ${open}; sleep ${wait}; ${shut}; sleep 1.1`);
				});
				await start();
				await chat();
				await keyboardAway();
			}
		}
		await shell("cmd uimode night no");
		if (parts.includes("together")) {
			const nodes = await chat(), item = (word: string) => press(nodes.filter((n) => n.text === word || n.said.startsWith(word)).at(-1)!);
			await film(`${name}-${width}-light-together`, nodes, async () => { for (const wait of ["0.25", "0.35"]) await shell(`${open}; sleep 1; ${BACK}; sleep ${wait}; ${item("더보기")}; sleep 1; ${item("딸깍")}; sleep 1`); });
		}
		if (parts.includes("start")) {
			const nodes = await chat();
			await shell(`am force-stop ${PKG}`);
			await film(`${name}-${width}-light-start`, nodes, async () => { await start(); await Bun.sleep(1500); });
			await chat();
		}
		if (parts.includes("more")) {
			await tap(await until("더보기", (nodes) => nodes.filter((n) => n.text === "더보기" || n.said === "더보기").at(-1)));
			await tap(await until("the gateway row of More", (nodes) => nodes.find((n) => n.text === "게이트웨이" || n.said.startsWith("게이트웨이"))));
			const nodes = await until("a field of the gateway screen", (seen) => editors(seen).length > 0 && seen), field = press(editors(nodes)[0]!);
			await film(`${name}-${width}-light-more`, nodes, () => shell(`${field}; sleep 1; ${BACK}; sleep 1.1; ${field}; sleep 1; ${BACK}; sleep 1.1`));
			await shell(`am force-stop ${PKG}`);
			await start();
			await chat();
		}
		// Low-spec and Android's switch know nothing of the width.
		if (name === "before" || width !== "phone") continue;
		const more = async () => { await tap((await until("더보기", (nodes) => nodes.filter((n) => n.text === "더보기" || n.said === "더보기").at(-1)))); };
		const back = async () => { await tap((await until("딸깍", (nodes) => nodes.filter((n) => n.text === "딸깍" || n.said === "딸깍").at(-1)))); await chat(); };
		if (parts.includes("plain")) {
			const turn = async () => { await more(); await tap(await until("the low-spec switch", (nodes) => nodes.find((n) => n.said === "저사양 모드"))); await Bun.sleep(1500); await back(); };
			await turn();
			await film(`${name}-${width}-light-plain`, await chat(), () => shell(twice));
			await turn();
		}
		if (parts.includes("still")) {
			await shell("settings put global animator_duration_scale 0");
			await film(`${name}-${width}-light-still`, await chat(), () => shell(twice));
			await shell("settings put global animator_duration_scale 1");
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
