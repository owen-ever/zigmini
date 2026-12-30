// Work 14dfda7e: the detail of a work closes with the work page. One film on an owned emulator, against an isolated gateway with invented works.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> bun detail-film.ts <emulator.sh> <folder> <apk>
// The way is walked twice: first it reads the screen after every press, then the same presses are filmed without the pauses of reading.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../../src/store.ts";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const [emulator, out, apk] = process.argv.slice(2) as [string, string, string];
if (!apk) throw new Error("usage: detail-film.ts <emulator.sh> <folder> <apk>");
mkdirSync(out, { recursive: true });
const ROOT = join(import.meta.dir, "../../.."), PKG = "dev.zigmini.app", API = "35";
const TITLE = "사용 안내 번역";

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
/** A phone screen has no event that adb can wait for, so this reads it again until the answer or the deadline. */
async function until<T>(what: string, find: (nodes: Node[]) => T | undefined | false | null, seconds = 60): Promise<T> {
	let nodes: Node[] = [];
	for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
		nodes = await screen();
		const allow = (holds("always run in background")(nodes) ?? holds("gnore battery optimizations")(nodes)) && nodes.find((n) => /^(allow|yes)$/i.test(n.text));
		if (allow) { await shell(press(allow)); continue; }
		const found = find(nodes);
		if (found) return found;
	}
	throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${nodes.map((n) => n.text || n.said).filter(Boolean).join(" | ").slice(0, 700)}`);
}

const free = () => { const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const port = probe.port!; void probe.stop(true); return port; };
const lan = free(), tls = free();
const server = await startInboxServer({
	omoBin: process.env.ZGW_OMO_BIN, modelFixture: join(ROOT, "test/fixtures/forced-takeover-model.ts"), env: { ZGW_LAN_PORT: String(lan), ZGW_LAN_TLS_PORT: String(tls) },
	prepare: (harness, dataDir) => {
		// An emulator reaches this computer as 10.0.2.2.
		writeFileSync(join(harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lan}` }));
		const store = new Store(dataDir), placed: string[] = [];
		try {
			store.appendEvent("main", "message.user", { text: "맡긴 일들은 어떻게 됐어요?", src: "web", trust: "owner" });
			store.appendEvent("main", "message.final", { text: "사진 정리는 끝났습니다. 안내 번역과 메모 정리는 멈췄습니다. 까닭은 작업 메뉴에서 볼 수 있습니다." });
			for (const [key, title, kind, summary] of [
				["photos", "여름 사진 정리", "completed", "사진 120장을 날짜별로 나눴습니다."],
				["guide", TITLE, "failed", "번역할 원본 파일을 찾지 못했습니다."],
				["memo", "회의 메모 정리", "failed", "메모 두 개의 날짜가 서로 다릅니다."],
			] as const) {
				const { work, command } = store.createWork({ ownerConv: "main", title, goal: "invented", cwd: harness.workDir, sessionPath: join(harness.sessionDir, `film-${key}.jsonl`),
					requestKey: `film-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"), thinkingLevel: "high", payload: { instructions: "invented" } });
				store.setWorkCommandDelivery(command.id, "accepted");
				store.recordWorkUpdate(work.id, { sourceKey: `film-${key}-end`, kind, commandSeq: command.seq, summary, details: {} });
				placed.push(work.id);
			}
			store.setSetting("workStatus.slots", JSON.stringify({ slots: placed, queue: [] }));
		} finally { store.close(); }
	},
});
const api = async (path: string, method: string, body: unknown) => {
	const answer = await fetch(`${server.webUrl}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	if (!answer.ok) throw new Error(`${path}: ${answer.status} ${(await answer.text()).slice(0, 200)}`);
	return answer.json() as Promise<any>;
};

async function enroll(): Promise<void> {
	await adb("install", "-r", apk);
	await shell(`pm clear ${PKG}; pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
	await shell(`am start -W -n ${PKG}/.MainActivity`);
	const { payload } = await api("/api/enroll/tokens", "POST", { createdBy: "web" });
	const fields = await until("the two fields of the enrollment", (nodes) => editors(nodes).length >= 2 && editors(nodes));
	await shell(press(fields[1]!));
	await shell(`input text '${payload}'`);
	if ((await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0") await shell("input keyevent 4");
	let seenAt = -1;
	await shell(press(await until("the enroll button at rest", (nodes) => { const n = nodes.find((node) => ["등록", "Enroll"].includes(node.text) && node.enabled); const still = n !== undefined && n.top === seenAt; seenAt = n?.top ?? -1; return still && n; })));
}

type Look = (nodes: Node[]) => boolean;
const detail: Look = (nodes) => holds("작업 상세")(nodes) !== undefined;
const chat: Look = (nodes) => editors(nodes).length === 1 && !detail(nodes);
const board: Look = (nodes) => holds("AI 구독 사용량")(nodes) !== undefined && holds(TITLE)(nodes) !== undefined && !detail(nodes);
const more: Look = (nodes) => holds("언어와 알림")(nodes) !== undefined && !detail(nodes);
const item = (word: string) => (nodes: Node[]) => nodes.find((n) => (n.text === word || n.said.startsWith(word)) && n.top > 1900);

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
	await shell("settings put global window_animation_scale 1; settings put global transition_animation_scale 1; settings put global animator_duration_scale 1; settings put system font_scale 1.0; svc power stayon true; input keyevent 82; logcat -c || true");
	await shell("wm size 1080x2340; wm density 420; cmd uimode night no");
	await enroll();
	const first = await until("the chat with its bar", (nodes) => chat(nodes) && holds("연결됨")(nodes) && item("더보기")(nodes) && nodes);
	const bar = Object.fromEntries(["딸깍", "작업", "더보기"].map((word) => [word, press(item(word)(first)!)])) as Record<string, string>;
	await shell(bar["작업"]!);
	const card = press(holds(TITLE)(await until("the first screen of the work page", (nodes) => board(nodes) && nodes))!);
	const way: [name: string, command: string, look: Look][] = [
		["작업 상세 열기", card, detail], ["딸깍", bar["딸깍"]!, chat], ["작업: 첫 화면", bar["작업"]!, board],
		["작업 상세 다시 열기", card, detail], ["더보기", bar["더보기"]!, more], ["작업: 첫 화면", bar["작업"]!, board],
		["작업 상세 또 열기", card, detail], ["작업 다시 누르기: 상세 그대로", bar["작업"]!, detail],
	];
	for (const [name, command, look] of way) {
		await shell(command);
		// What opens or closes takes a quarter of a second; a wrong screen must not pass because it was read on the way.
		await Bun.sleep(700);
		await until(name, look, 10);
		console.log(`WALK ${name}`);
	}
	await shell("input keyevent 4");
	await until("the first screen before the film", board, 10);
	const recording = shell("screenrecord --bit-rate 12000000 --time-limit 40 /sdcard/film.mp4").catch(() => "");
	const from = performance.now();
	await Bun.sleep(2000);
	for (const [name, command] of way) {
		console.log(`FILM ${((performance.now() - from) / 1000).toFixed(2)} ${name}`);
		await shell(command);
		await Bun.sleep(1400);
	}
	await shell("pkill -INT screenrecord; true");
	await recording;
	await Bun.sleep(500);
	await Bun.write(join(out, "film.mp4"), await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
	await until("the detail at the end of the film", detail, 10);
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
