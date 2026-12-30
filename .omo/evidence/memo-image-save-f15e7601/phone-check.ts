// Work f15e7601: a press on an image of the memo, on an owned emulator against an isolated gateway with a fake model. The helpers are those of
// .omo/evidence/ui-renewal-52664c6d/app/phone-check.ts. What a press did is read from the phone's own files and from the gateway.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> ZGW_OMO_BIN=<test engine> bun phone-check.ts <apk> <emulator.sh> <folder for pictures> [Android API, 35]
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const [apk, emulator, out, API = "35"] = process.argv.slice(2) as [string, string, string, string?];
if (!out) throw new Error("usage: phone-check.ts <apk> <emulator.sh> <folder for pictures> [Android API]");
mkdirSync(out, { recursive: true });
const ROOT = join(import.meta.dir, "../../.."), PKG = "dev.zigmini.app";
const CLOSED = ["1080x2340", "420"] as const, OPENED = ["2448x1848", "420"] as const;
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

/** An invented picture: a sky that changes from one colour to the other, with a sun. */
function invented(w: number, h: number, top: readonly number[], bottom: readonly number[]): Uint8Array {
	const raw = Buffer.alloc(h * (1 + w * 3));
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
		const sun = Math.hypot(x - w * 0.35, y - h * 0.35) < Math.min(w, h) * 0.14;
		for (let c = 0; c < 3; c++) raw[y * (1 + w * 3) + 1 + x * 3 + c] = sun ? [255, 243, 196][c]! : Math.round(top[c]! + (bottom[c]! - top[c]!) * y / h);
	}
	const chunk = (type: string, data: Uint8Array) => { const body = Buffer.concat([Buffer.from(type), data]), head = Buffer.alloc(4), tail = Buffer.alloc(4); head.writeUInt32BE(data.length); tail.writeUInt32BE(crc32(body)); return Buffer.concat([head, body, tail]); };
	const size = Buffer.alloc(13); size.writeUInt32BE(w, 0); size.writeUInt32BE(h, 4); size.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", size), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())]);
}
const free = () => { const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const port = probe.port!; void probe.stop(true); return port; };
const lan = free(), tls = free();
const server = await startInboxServer({
	omoBin: process.env.ZGW_OMO_BIN, modelFixture: join(ROOT, "test/fixtures/forced-takeover-model.ts"), env: { ZGW_LAN_PORT: String(lan), ZGW_LAN_TLS_PORT: String(tls) },
	// An emulator reaches this computer as 10.0.2.2.
	prepare: (harness) => { writeFileSync(join(harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lan}` })); },
});
const api = async (path: string, init?: RequestInit) => { const answer = await fetch(`${server.webUrl}${path}`, init); if (!answer.ok) throw new Error(`${path}: ${answer.status} ${(await answer.text()).slice(0, 200)}`); return answer.json() as Promise<any>; };
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const memoImages = async () => (await api("/api/memo")).images as string[];
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const FOLDER = "/sdcard/Pictures/zigmini";
const kept = async () => (await shell(`ls ${FOLDER} 2>/dev/null || true`)).split("\n").filter(Boolean).sort();
async function keptOnPhone(count: number): Promise<string[]> {
	for (const end = Date.now() + 20_000; Date.now() < end;) { const files = await kept(); if (files.length >= count) return files; await Bun.sleep(100); }
	throw new Error(`fewer than ${count} files in the gallery folder: ${await kept()}`);
}
const saves = (nodes: Node[]) => nodes.filter((n) => n.said === "이미지 저장");
const openMemo = async () => { await tap(await until("the memo button", named("쪽지"))); return until("two photos that save", (nodes) => saves(nodes).length === 2 && saves(nodes)); };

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
	const originals = new Map<string, string>();
	for (const picture of [invented(640, 480, [111, 168, 220], [246, 178, 107]), invented(480, 860, [32, 60, 110], [200, 120, 150])]) {
		const form = new FormData();
		form.set("image", new Blob([picture], { type: "image/png" }), "invented.png");
		originals.set((await api("/api/upload", { method: "POST", body: form })).name, hash(picture));
	}
	const names = [...originals.keys()];
	await api("/api/memo", json("PUT", { text: "회의에서 정한 것\n- 로그인 화면은 이번 주에 끝내기\n- 검색 속도는 다시 재기", images: names }));
	const matches = async (file: string) => hash(await run("adb", API, "exec-out", "cat", `${FOLDER}/${file}`)) === originals.get(file);

	await run("wait", API);
	await size(CLOSED);
	await shell("settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; svc power stayon true; input keyevent 82; cmd uimode night no; logcat -c || true");
	await adb("install", "-r", apk);
	await shell(`pm clear ${PKG}; rm -rf ${FOLDER}`);
	await mayNotify();
	await start();
	const { payload } = await api("/api/enroll/tokens", json("POST", { createdBy: "web" }));
	const fields = await until("the two fields of the enrollment", (nodes) => editors(nodes).length >= 2 && editors(nodes));
	await tap(fields[1]!);
	await shell(`input text '${payload}'`);
	await keyboardAway();
	let seenAt = -1;
	await tap(await until("the enroll button at rest", (nodes) => { const n = nodes.find((node) => ["등록", "Enroll"].includes(node.text) && node.enabled); const still = n !== undefined && n.top === seenAt; seenAt = n?.top ?? -1; return still && n; }));

	const [first] = await openMemo();
	check("nothing is saved before a press", (await kept()).length === 0, await kept());
	await shoot("01-phone-light");
	await tap(first!);
	await keptOnPhone(1);
	// Android shows the notice in a window of its own, which is there for two seconds.
	let told = false;
	for (const end = Date.now() + 3000; !told && Date.now() < end;) told = (await shell("dumpsys window windows | grep -c 'Window{.* Toast' || true")) !== "0";
	await shoot("02-phone-light-saved");
	check("the phone shows the notice", told);
	check("a press on the middle saves the first image as it is", (await kept()).join() === names[0] && await matches(names[0]!), await kept());
	check("the memo still holds both images", (await memoImages()).join() === names.join(), await memoImages());

	await tap((await until("the second photo", (nodes) => saves(nodes).length === 2 && saves(nodes)))[1]!);
	await press("닫기");
	const both = await keptOnPhone(2);
	check("the second image is saved while the memo closes", both.join() === [...names].sort().join() && await matches(names[1]!), both);

	await openMemo();
	await shell("cmd uimode night yes");
	await until("the memo in the dark theme", (nodes) => saves(nodes).length === 2);
	await shoot("03-phone-dark");
	await size(OPENED);
	await until("the memo on the opened phone", (nodes) => saves(nodes).length === 2);
	await shoot("04-opened-dark");
	await shell("cmd uimode night no");
	const opened = await until("the memo on the opened phone, light", (nodes) => saves(nodes).length === 2 && saves(nodes));
	await shoot("05-opened-light");
	await tap(opened[0]!);
	check("a press on the opened phone saves too", (await keptOnPhone(3)).length === 3 && (await memoImages()).length === 2, await kept());
	const field = await until("the text of the memo", (nodes) => editors(nodes)[0]);
	await tap(field);
	const typed = await until("the memo with the keyboard", (nodes) => { const n = editors(nodes)[0]; return n && n.bottom < field.bottom && n; });
	await shoot("06-opened-keyboard");
	// The words stand 10dp from the edges of the field, and a line is 22sp high.
	const room = (typed.bottom - typed.top) / (Number(OPENED[1]) / 160) - 20;
	console.log(`ROOM the text of the memo has ${room.toFixed(1)}dp on the opened phone with its keyboard`);
	check("a line of the memo is whole on the opened phone with its keyboard", room >= 22, room);
	await size(CLOSED);
	await tap(await until("the text of the memo on the phone", (nodes) => saves(nodes).length === 2 && editors(nodes)[0]));
	for (const end = Date.now() + 15_000; await shell("dumpsys input_method | grep -c mInputShown=true || true") === "0";) { if (Date.now() > end) throw new Error("the keyboard did not open"); await Bun.sleep(200); }
	await shoot("07-phone-keyboard");
	await keyboardAway();

	const files = await kept();
	const crosses = await until("the two crosses", (nodes) => { const found = nodes.filter((n) => n.said === "사진 지우기"); return found.length === 2 && found; });
	await tap(crosses[0]!);
	await until("one photo less", (nodes) => saves(nodes).length === 1);
	check("only the cross removes the image, and it saves nothing", (await memoImages()).join() === names[1] && (await kept()).join() === files.join(), { memo: await memoImages(), files: await kept() });
	await shoot("08-phone-one-left");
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
