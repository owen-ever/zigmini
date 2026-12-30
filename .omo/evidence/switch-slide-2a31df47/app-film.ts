// Work 2a31df47, kept as evidence: the two switch parts of the app (ZigSwitch, WordSwitch) pressed on an owned
// emulator, against an isolated gateway with the test engine and a fake model. The way is that of
// .omo/evidence/ui-renewal-52664c6d/app/phone-check.ts, which this file does not change.
//   bun app-film.ts <worktree> <new apk> <apk before the change, or -> <emulator.sh of the work folder> <folder for the results> [rest,films | extra]
// "rest" compares the pictures at rest of the app before the change and of the new one, pixel for pixel; "films" records the presses.
// "extra" records what the run of 2026-12-30 left open. It was written for a second run that was withdrawn in the queue: it has not run.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const [ROOT, apk, baseApk, emulator, out, parts = "rest,films"] = process.argv.slice(2) as [string, string, string, string, string, string?];
if (!out) throw new Error("usage: film.ts <worktree> <new apk> <apk before the change, or -> <emulator.sh> <folder for the results> [rest,films]");
const wanted = (part: string) => parts.split(",").includes(part);
for (const dir of ["films", "shots", "dumps"]) mkdirSync(join(out, dir), { recursive: true });
const { startInboxServer } = await import(join(ROOT, "test/fixtures/inbox-server.ts"));
const API = "35", PKG = "dev.zigmini.app", CLOSED = ["1080x2340", "420"] as const;
const HEIGHT = Number(CLOSED[0].split("x")[1]);
const log = (...words: unknown[]) => console.log(new Date().toISOString().slice(11, 23), ...words);
const failures: string[] = [];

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
const words = (nodes: Node[]) => nodes.map((n) => n.text || n.said).filter(Boolean).join(" | ").slice(0, 900);
const tap = (n: Node) => shell(at(n));
/** The press on a node as a command of the shell. A node that is not on the screen is no press: the row of the voice is left out while the gateway has no voice. */
const at = (n: Node | undefined) => n ? `input tap ${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}` : "true";
const there = (rois: Record<string, Node | undefined>) => Object.fromEntries(Object.entries(rois).filter(([, n]) => n !== undefined)) as Record<string, Node>;
const holds = (part: string) => (nodes: Node[]) => nodes.find((n) => n.text.includes(part) || n.said.includes(part));
const said = (name: string) => (nodes: Node[]) => nodes.find((n) => n.said === name);
const word = (name: string) => (nodes: Node[]) => nodes.find((n) => n.text === name);
const editors = (nodes: Node[]) => nodes.filter((n) => n.cls === "android.widget.EditText");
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
	throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${words(nodes)}`);
}
const keyboardAway = async () => { if ((await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0") await shell("input keyevent 4"); };
const start = () => shell(`am start -W -n ${PKG}/.MainActivity`);
const day = async (light: boolean) => { await shell(`cmd uimode night ${light ? "no" : "yes"}`); await Bun.sleep(2500); };

interface Shot { readonly width: number; readonly height: number; readonly pixels: Uint8Array }
async function shot(): Promise<Shot> {
	const raw = await run("adb", API, "exec-out", "screencap"), head = new DataView(raw.buffer, raw.byteOffset, 16);
	const width = head.getUint32(0, true), height = head.getUint32(4, true);
	return { width, height, pixels: raw.subarray(raw.length - 4 * width * height) };
}
/** The pixels of the screen inside a node, as RGBA rows. */
function crop(from: Shot, n: Node): { w: number; h: number; bytes: Uint8Array } {
	const w = n.right - n.left, h = n.bottom - n.top, bytes = new Uint8Array(w * h * 4);
	for (let y = 0; y < h; y++) bytes.set(from.pixels.subarray(4 * ((n.top + y) * from.width + n.left), 4 * ((n.top + y) * from.width + n.right)), 4 * y * w);
	return { w, h, bytes };
}
/** Whether a switch is on, by its track: the accent is violet, the track of a switch that is off is grey. uiautomator does not say it. */
async function switchedOn(node: Node): Promise<boolean> {
	const seen = await shot();
	return [0.25, 0.75].some((part) => {
		const i = 4 * (Math.round((node.top + node.bottom) / 2) * seen.width + Math.round(node.left + (node.right - node.left) * part));
		return Math.max(...seen.pixels.subarray(i, i + 3)) - Math.min(...seen.pixels.subarray(i, i + 3)) > 60;
	});
}

const free = () => { const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const port = probe.port!; void probe.stop(true); return port; };
const lan = free(), tls = free();
const mine = { BUN_INSTALL: join(dirname(out), "bun-install"), ZIGMINI_LAUNCHD_PREFIX: "test.zgwfilm2a31df47" };
const production = { home: join(homedir(), ".zigmini"), port: 8700, prefix: "com.zigmini", bun: join(homedir(), ".bun") };
mkdirSync(mine.BUN_INSTALL, { recursive: true });
const server = await startInboxServer({
	modelFixture: join(ROOT, "test/fixtures/forced-takeover-model.ts"), env: { ZGW_LAN_PORT: String(lan), ZGW_LAN_TLS_PORT: String(tls), ...mine },
	prepare: (harness: { home: string }) => {
		log("ISOLATION before the start", JSON.stringify({ ZIGMINI_HOME: harness.home, ZGW_HOME: harness.home, ZGW_PORT: "a free port of the fixture, printed after the start", ...mine }));
		const same = [harness.home === production.home, harness.home.startsWith(`${production.home}/`), mine.BUN_INSTALL === production.bun, mine.ZIGMINI_LAUNCHD_PREFIX === production.prefix];
		if (same.some(Boolean)) throw new Error(`a value of the production gateway: ${JSON.stringify(same)}`);
		// An emulator reaches this computer as 10.0.2.2.
		writeFileSync(join(harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lan}` }));
	},
});
const web = server.webUrl as string;
log("ISOLATION after the start", JSON.stringify({ ZGW_PORT: Number(new URL(web).port), lan, tls }));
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

const TTS = "음성 답변", LOW = "저사양 모드", HAND = "쓰는 손", LEFT = "왼손", RIGHT = "오른손", SECURITY = "보안과 검증";
const ENGINE = "엔진으로 가는 메시지 검사", OUTPUT = "결과물 검사", USAGE = "AI 구독 사용량", SIDE = "쓴 양 또는 남은 양 보기", USED = "사용", REST = "남음";
const inBar = (item: string) => (nodes: Node[]) => nodes.find((n) => (n.text === item || n.said.startsWith(item)) && n.top > HEIGHT * 0.85);
/** The More list with its switches in sight above the menu, whatever is open. */
async function toMore(): Promise<Node[]> {
	for (let i = 0; i < 8; i++) {
		const nodes = await screen(), item = inBar("더보기")(nodes);
		// The list has the name of the page at its top; a screen that opened from it has its own name there.
		if (nodes.some((n) => n.text === "더보기" && n.bottom < HEIGHT * 0.2)) {
			const hand = said(HAND)(nodes);
			if (hand && said(LOW)(nodes) && hand.bottom <= (item ? item.top - 16 : HEIGHT * 0.9)) return nodes;
			await shell(`input swipe 540 ${Math.round(HEIGHT * 0.7)} 540 ${Math.round(HEIGHT * 0.5)} 400`);
		} else if (item && i % 2 === 0) await tap(item);
		// Where the menu item did not lead here, a screen of More is open, and the back key closes it.
		else await shell("input keyevent 4");
		await Bun.sleep(600);
	}
	throw new Error(`the More list did not come; shown: ${words(await screen())}`);
}
async function toSecurity(): Promise<Node[]> {
	await tap(await until("the row of the security screen", holds(SECURITY), 20).catch(async () => { await toMore(); return until("the row of the security screen", holds(SECURITY), 20); }));
	return until("the two switches of the security screen", (nodes) => said(ENGINE)(nodes) && said(OUTPUT)(nodes) && nodes, 20);
}
async function toWork(): Promise<Node[]> {
	await tap(await until("the menu item of the work page", inBar("작업"), 20));
	return until("the switch of the usage", (nodes) => said(SIDE)(nodes) && word(USED)(nodes) && word(REST)(nodes) && nodes, 30);
}
async function setLowSpec(on: boolean): Promise<void> {
	const node = said(LOW)(await toMore())!;
	if (await switchedOn(node) !== on) { await tap(node); await Bun.sleep(900); }
	if (await switchedOn(node) !== on) throw new Error(`low-spec is not ${on ? "on" : "off"}`);
}
/**
 * The two checks of the security screen. The gateway takes a change of them at its web port only (403 at the app's port,
 * src/security-check.ts and src/repo-security-setting.ts), so a press in the app moves nothing: the switch follows what the settings
 * page of the computer sets, and that is what these do.
 */
const CHECKS = { engine: "/api/settings/security-check", output: "/api/settings/repo-security-check" } as const;
type Check = keyof typeof CHECKS;
const setCheck = (which: Check, enabled: boolean) => api(CHECKS[which], json("PUT", { enabled }));
const check = async (which: Check) => (await api(CHECKS[which])).enabled === true;
/** Turns a check at the web port and waits until the switch of the app shows it and has come to rest. */
async function turnCheck(which: Check, node: Node): Promise<void> {
	const next = !(await check(which));
	await setCheck(which, next);
	for (const end = Date.now() + 10_000; await switchedOn(node) !== next;) if (Date.now() > end) throw new Error(`the switch of the ${which} check did not follow the gateway`);
	await Bun.sleep(700);
}
/** One step: a failure is told with what the screen shows, and the next step still runs. */
async function step(name: string, body: () => Promise<void>): Promise<void> {
	try { await body(); log("STEP ok", name); } catch (error) {
		failures.push(name);
		log("STEP FAILED", name, error instanceof Error ? error.message : String(error));
		await Bun.write(join(out, "dumps", `${name.replaceAll(/[^a-z0-9-]/gi, "_")}.png`), await run("adb", API, "exec-out", "screencap", "-p")).catch(() => undefined);
		await keyboardAway().catch(() => undefined);
	}
}

type Crops = Map<string, { w: number; h: number; bytes: Uint8Array }>;
/**
 * The switches at rest in both themes, each in both of its states, and the More list once more with low-spec on: that look changes the
 * buttons and no switch, so the other screens are not taken twice. It leaves every switch as it found it.
 */
async function restShots(): Promise<Crops> {
	const kept: Crops = new Map();
	const keep = async (name: string, rois: Record<string, Node>) => { const seen = await shot(); for (const [key, node] of Object.entries(rois)) kept.set(`${name}-${key}`, crop(seen, node)); };
	for (const light of [true, false]) {
		await day(light);
		for (const low of [false, true]) {
			const name = `${light ? "light" : "dark"}-${low ? "lowspec" : "liquid"}`;
			await setLowSpec(low);
			const more = await toMore(), tts = said(TTS)(more), rois = there({ tts, low: said(LOW)(more), hand: said(HAND)(more) });
			await keep(`${name}-more-a`, rois);
			await shell(at(tts)); await tap(word(LEFT)(more)!); await Bun.sleep(900);
			await keep(`${name}-more-b`, rois);
			await shell(at(tts)); await tap(word(RIGHT)(more)!); await Bun.sleep(900);
			if (low) continue;
			const security = await toSecurity(), checks = { engine: said(ENGINE)(security)!, output: said(OUTPUT)(security)! };
			await keep(`${name}-security-a`, checks);
			await turnCheck("engine", checks.engine); await turnCheck("output", checks.output);
			await keep(`${name}-security-b`, checks);
			await turnCheck("engine", checks.engine); await turnCheck("output", checks.output);
			await shell("input keyevent 4");
			const work = await toWork(), side = { side: said(SIDE)(work)! };
			await keep(`${name}-usage-a`, side);
			await tap(word(USED)(work)!); await Bun.sleep(900);
			await keep(`${name}-usage-b`, side);
			await tap(word(REST)(work)!); await Bun.sleep(900);
		}
		await setLowSpec(false);
	}
	return kept;
}

const filmed: { name: string; display: string; rois: Record<string, number[]> }[] = [];
let display: string = CLOSED[0];
/** Records the screen while [body] runs. Android writes the end of the file when it is asked to stop. */
async function film(name: string, rois: Record<string, Node>, body: () => Promise<void>): Promise<void> {
	const recording = shell("screenrecord --bit-rate 20000000 --time-limit 60 /sdcard/film.mp4").catch(() => "");
	await Bun.sleep(1200);
	await body();
	await Bun.sleep(600);
	await shell("pkill -INT screenrecord; true");
	await recording;
	await Bun.sleep(500);
	await Bun.write(join(out, "films", `app-${name}.mp4`), await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
	filmed.push({ name, display, rois: Object.fromEntries(Object.entries(rois).map(([key, n]) => [key, [n.left, n.top, n.right, n.bottom]])) });
	writeFileSync(join(out, "filmed.json"), `${JSON.stringify({ display: CLOSED[0], filmed }, null, "\t")}\n`);
	log("FILM", name);
}
/** Presses one after the other, each when the move of the one before is over. */
const calm = async (...presses: string[]) => { for (const one of presses) { await shell(one); await Bun.sleep(700); } };
/** Two presses so close that the second one comes on the way of the first. */
const quick = async (first: string, second: string, gap: number) => { await shell(`${first}; sleep ${gap}; ${second}`); await Bun.sleep(900); };

async function films(): Promise<void> {
	for (const light of [true, false]) {
		const theme = light ? "light" : "dark";
		await day(light);
		await step(`more ${theme}`, async () => {
			await setLowSpec(false);
			const more = await toMore(), tts = said(TTS)(more), low = said(LOW)(more)!, hand = said(HAND)(more)!, left = word(LEFT)(more)!, right = word(RIGHT)(more)!;
			if (!tts) log("NOT SHOWN: the row of the voice answers", words(more));
			await film(`more-${theme}`, there({ tts, hand }), () => calm(at(tts), at(tts), at(left), at(right)));
			await film(`more-turned-${theme}`, there({ tts, hand }), async () => {
				for (const gap of [0.04, 0.1]) { await quick(at(tts), at(tts), gap); await quick(at(left), at(right), gap); }
			});
			await film(`more-lowspec-${theme}`, there({ low, tts, hand }), () => calm(at(low), at(tts), at(tts), at(left), at(right), at(low)));
			if ((tts && await switchedOn(tts)) || await switchedOn(low)) throw new Error("a switch of the More list did not come back to off");
		});
		for (const lowSpec of [false, true]) await step(`security ${theme}${lowSpec ? " low-spec" : ""}`, async () => {
			await setLowSpec(lowSpec);
			const security = await toSecurity(), engine = said(ENGINE)(security)!, output = said(OUTPUT)(security)!;
			const first = { engine: await check("engine"), output: await check("output") };
			await film(`security${lowSpec ? "-lowspec" : ""}-${theme}`, { engine, output }, async () => {
				// First a press in the app, which the gateway refuses: the switch must stay where it is.
				if (!lowSpec) { await shell(at(engine)); await Bun.sleep(1800); }
				for (const [which, node] of [["engine", engine], ["engine", engine], ["output", output], ["output", output]] as const) await turnCheck(which, node);
			});
			if (!lowSpec) await film(`security-turned-${theme}`, { engine, output }, async () => {
				for (const gap of [60, 120]) for (const which of ["engine", "output"] as const) {
					await setCheck(which, !first[which]); await Bun.sleep(gap); await setCheck(which, first[which]); await Bun.sleep(900);
				}
			});
			for (const which of ["engine", "output"] as const) if (await check(which) !== first[which]) await setCheck(which, first[which]);
			await shell("input keyevent 4");
		});
		for (const lowSpec of [false, true]) await step(`usage ${theme}${lowSpec ? " low-spec" : ""}`, async () => {
			await setLowSpec(lowSpec);
			const work = await toWork(), side = said(SIDE)(work)!, used = word(USED)(work)!, rest = word(REST)(work)!;
			await film(`usage${lowSpec ? "-lowspec" : ""}-${theme}`, { side }, () => calm(at(used), at(rest), at(used), at(rest)));
			if (!lowSpec) await film(`usage-turned-${theme}`, { side }, async () => { for (const gap of [0.04, 0.1]) await quick(at(used), at(rest), gap); });
		});
		await step(`low-spec off again ${theme}`, () => setLowSpec(false));
	}
	await day(true);
	await step("frames at rest and on the way", async () => {
		// What Android counts for the app: none while the switches rest, and only those of the way after a press.
		const frames = async () => Number(/Total frames rendered: (\d+)/.exec(await shell(`dumpsys gfxinfo ${PKG}`))?.[1]);
		const counted = async (seconds: number, press?: string) => { await shell(`dumpsys gfxinfo ${PKG} reset > /dev/null`); if (press) await shell(press); await Bun.sleep(seconds * 1000); return frames(); };
		const more = await toMore(), tts = said(TTS)(more), left = word(LEFT)(more)!, right = word(RIGHT)(more)!, seen: Record<string, number> = {};
		await Bun.sleep(3000);
		seen.moreAtRest5s = await counted(5);
		seen.handToLeft = await counted(1.5, at(left));
		seen.handToRight = await counted(1.5, at(right));
		if (tts) { seen.voiceOn = await counted(1.5, at(tts)); seen.voiceOff = await counted(1.5, at(tts)); }
		await toSecurity();
		await Bun.sleep(3000);
		seen.securityAtRest5s = await counted(5);
		const engine = await check("engine");
		await shell(`dumpsys gfxinfo ${PKG} reset > /dev/null`);
		await setCheck("engine", !engine); await Bun.sleep(1500);
		seen.engineCheckFromTheWeb = await frames();
		await setCheck("engine", engine); await Bun.sleep(1000);
		await shell("input keyevent 4");
		const work = await toWork(), used = word(USED)(work)!, rest = word(REST)(work)!;
		await Bun.sleep(3000);
		seen.workAtRest5s = await counted(5);
		seen.usageToUsed = await counted(1.5, at(used));
		seen.usageToLeft = await counted(1.5, at(rest));
		log("FRAMES", JSON.stringify(seen));
		writeFileSync(join(out, "frames-counted.json"), `${JSON.stringify(seen, null, "\t")}\n`);
	});
	await step("the theme changes on the way", async () => {
		const more = await toMore(), tts = said(TTS)(more) ?? said(LOW)(more)!, hand = said(HAND)(more)!, left = word(LEFT)(more)!, right = word(RIGHT)(more)!;
		await film("theme-on-the-way", { tts, hand }, async () => {
			await shell(`${at(left)}; cmd uimode night yes`); await Bun.sleep(1800);
			await shell(`${at(right)}; cmd uimode night no`); await Bun.sleep(1800);
			await shell(`cmd uimode night yes & sleep 0.03; ${at(tts)}; wait`); await Bun.sleep(1800);
			await shell(`cmd uimode night no & sleep 0.03; ${at(tts)}; wait`); await Bun.sleep(1800);
		});
	});
	await step("Android's animations are off", async () => {
		const more = await toMore(), tts = said(TTS)(more), hand = said(HAND)(more)!, left = word(LEFT)(more)!, right = word(RIGHT)(more)!;
		await shell("settings put global animator_duration_scale 0");
		await Bun.sleep(800);
		try { await film("animations-off", there({ tts, hand }), () => calm(at(tts), at(tts), at(left), at(right))); } finally { await shell("settings put global animator_duration_scale 1"); }
	});
	await step("the usage switch in the side column of the opened phone", async () => {
		display = "1812x2176";
		await shell(`wm size ${display}; wm density 360`);
		try {
			const nodes = await until("the side column", (list) => holds("오른쪽 칸 접기")(list) && said(SIDE)(list) && list, 60);
			await Bun.sleep(1500);
			// The work page may show the usage as well: the column is the one further right.
			const side = nodes.filter((n) => n.said === SIDE).sort((a, b) => b.left - a.left)[0]!, inside = (name: string) => nodes.find((n) => n.text === name && n.left >= side.left && n.right <= side.right && n.top >= side.top && n.bottom <= side.bottom)!;
			await film("usage-side-column-light", { side }, async () => { await calm(at(inside(USED)), at(inside(REST))); await quick(at(inside(USED)), at(inside(REST)), 0.06); });
		} finally {
			display = CLOSED[0];
			await shell(`wm size ${CLOSED[0]}; wm density ${CLOSED[1]}`);
			await until("the menu of the closed phone", inBar("더보기"), 60);
		}
	});
	await step("a value that is read for the first time", async () => {
		// Both checks on, so that a switch which shows off before the first answer has to change when the answer comes.
		const paths = ["/api/settings/security-check", "/api/settings/repo-security-check"], before = await Promise.all(paths.map((path) => api(path)));
		for (const path of paths) await api(path, json("PUT", { enabled: true }));
		const security = await toSecurity(), engine = said(ENGINE)(security)!, output = said(OUTPUT)(security)!, row = holds(SECURITY)(await toMore())!, item = inBar("더보기")(await screen())!;
		await shell(`am force-stop ${PKG}`);
		// The answers of the gateway come late, so the screen is open before the first one.
		log("network delay", await adb("emu", "network", "delay", "2500").catch((error) => `refused: ${error}`));
		try {
			await film("first-read", { engine, output }, async () => {
				await start();
				await shell(at(item)); await Bun.sleep(700);
				await shell(at(row));
				for (const end = Date.now() + 40_000; Date.now() < end && !(await switchedOn(engine) && await switchedOn(output));) await Bun.sleep(300);
				await Bun.sleep(1200);
			});
		} finally {
			log("network delay", await adb("emu", "network", "delay", "none").catch((error) => `refused: ${error}`));
			for (const [i, path] of paths.entries()) await api(path, json("PUT", { enabled: before[i].enabled === true }));
		}
	});
}

/** What the first run left open: the first value of the gateway, the usage switch in the side column, and the checks turned back in the dark theme. */
async function extra(): Promise<void> {
	await day(true);
	await step("a value that is read for the first time", async () => {
		for (const which of ["engine", "output"] as const) if (!(await check(which))) await setCheck(which, true);
		const more = await toMore(), row = holds(SECURITY)(more)!, item = inBar("더보기")(more)!, security = await toSecurity(), engine = said(ENGINE)(security)!, output = said(OUTPUT)(security)!;
		await shell(`am force-stop ${PKG}`);
		// The gateway stands still while the app starts, so the screen is open before the first answer. Then it goes on and answers.
		const gateway = server.gatewayPid as number;
		process.kill(gateway, "SIGSTOP");
		try {
			await film("first-read", { engine, output }, async () => {
				await shell(`am start -n ${PKG}/.MainActivity`);
				await Bun.sleep(2000);
				await shell(at(item)); await Bun.sleep(900);
				await shell(at(row)); await Bun.sleep(2500);
				log("FIRST READ before the answer", JSON.stringify({ engineOn: await switchedOn(engine), outputOn: await switchedOn(output) }));
				process.kill(gateway, "SIGCONT");
				for (const end = Date.now() + 40_000; Date.now() < end && !(await switchedOn(engine) && await switchedOn(output));) await Bun.sleep(100);
				await Bun.sleep(1200);
				log("FIRST READ after the answer", JSON.stringify({ engineOn: await switchedOn(engine), outputOn: await switchedOn(output) }));
			});
		} finally { process.kill(gateway, "SIGCONT"); }
	});
	await step("the usage switch in the side column of the opened phone", async () => {
		// The column stands beside the chat, and the menu of the opened phone is a rail at the left: the chat is opened before the phone is.
		await toMore();
		await tap(await until("the menu item of the chat", inBar("딸깍"), 20));
		await until("the chat", (nodes) => editors(nodes).length >= 1, 30);
		display = "1812x2176";
		await shell(`wm size ${display}; wm density 360`);
		try {
			const nodes = await until("the side column", (list) => holds("오른쪽 칸 접기")(list) && said(SIDE)(list) && list, 60);
			await Bun.sleep(1500);
			const side = nodes.filter((n) => n.said === SIDE).sort((a, b) => b.left - a.left)[0]!, inside = (name: string) => nodes.find((n) => n.text === name && n.left >= side.left && n.right <= side.right && n.top >= side.top && n.bottom <= side.bottom)!;
			await film("usage-side-column-light", { side }, async () => { await calm(at(inside(USED)), at(inside(REST)), at(inside(USED)), at(inside(REST))); await quick(at(inside(USED)), at(inside(REST)), 0.06); });
		} finally {
			display = CLOSED[0];
			await shell(`wm size ${CLOSED[0]}; wm density ${CLOSED[1]}`);
			await until("the menu of the closed phone", inBar("더보기"), 60);
		}
	});
	await day(false);
	await step("the checks turned back in the dark theme", async () => {
		await toMore();
		const security = await toSecurity(), engine = said(ENGINE)(security)!, output = said(OUTPUT)(security)!;
		const first = { engine: await check("engine"), output: await check("output") };
		await film("security-turned-dark", { engine, output }, async () => {
			for (const gap of [150, 220]) for (const which of ["engine", "output"] as const) {
				await setCheck(which, !first[which]); await Bun.sleep(gap); await setCheck(which, first[which]); await Bun.sleep(1000);
			}
		});
		for (const which of ["engine", "output"] as const) if (await check(which) !== first[which]) await setCheck(which, first[which]);
		await shell("input keyevent 4");
	});
	await day(true);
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
for (const signal of ["SIGINT", "SIGTERM", "SIGALRM", "SIGHUP"] as const) process.once(signal, () => void close().finally(() => process.exit(143)));
try {
	if (Number(new URL(web).port) === production.port) throw new Error("the port of the production gateway: stopped");
	await api("/api/settings/language", json("PUT", { language: "ko" }));
	// The row of the voice answers stands in the More list only while the gateway's voice setting is on.
	log("VOICE", JSON.stringify(await api("/api/settings/voice").catch(String)), JSON.stringify(await api("/api/settings/voice", json("PUT", { enabled: true })).catch(String)));
	log(await adb("wait-for-device").catch(() => ""), new TextDecoder().decode(await run("wait", API)).trim());
	await shell(`wm size ${CLOSED[0]}; wm density ${CLOSED[1]}`);
	await shell("settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 1; settings put system font_scale 1.0; svc power stayon true; input keyevent 82; logcat -c || true");
	if (await shell(`pm list packages ${PKG}`) !== "") await adb("uninstall", PKG);
	const compared = baseApk !== "-" && wanted("rest");
	await adb("install", compared ? baseApk : apk);
	await shell(`pm clear ${PKG}`);
	await shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
	await start();
	await enroll();
	await until("the menu of the app", inBar("더보기"), 90);
	await until("the connection", (nodes) => editors(nodes).length >= 1, 60);
	log("ENROLLED", words(await screen()));

	if (compared) {
		const base = await restShots();
		await adb("install", "-r", apk);
		await start();
		await until("the menu of the new app", inBar("더보기"), 90);
		const now = await restShots(), rows: { name: string; w: number; h: number; same: boolean; differing: number; most: number }[] = [];
		for (const [name, before] of base) {
			const after = now.get(name);
			let differing = 0, most = 0;
			if (after && after.bytes.length === before.bytes.length) {
				for (let i = 0; i < before.bytes.length; i += 4) {
					const delta = Math.max(Math.abs(before.bytes[i]! - after.bytes[i]!), Math.abs(before.bytes[i + 1]! - after.bytes[i + 1]!), Math.abs(before.bytes[i + 2]! - after.bytes[i + 2]!), Math.abs(before.bytes[i + 3]! - after.bytes[i + 3]!));
					if (delta > 0) { differing++; most = Math.max(most, delta); }
				}
			} else differing = -1;
			rows.push({ name, w: before.w, h: before.h, same: differing === 0, differing, most });
			for (const [label, picture] of [["base", before], ["new", after]] as const) if (picture) await Bun.write(join(out, "shots", `${name}.${label}.${picture.w}x${picture.h}.rgba`), picture.bytes);
		}
		writeFileSync(join(out, "rest.json"), `${JSON.stringify({ compared: rows.length, same: rows.filter((row) => row.same).length, rows }, null, "\t")}\n`);
		log("REST", JSON.stringify({ compared: rows.length, same: rows.filter((row) => row.same).length, differing: rows.filter((row) => !row.same).map((row) => `${row.name}:${row.differing}px/${row.most}`) }));
	} else if (wanted("rest")) log("REST not compared: no apk of the app before the change");

	if (wanted("films")) await films();
	if (wanted("extra")) await extra();
	const died = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
	log("CRASHES", died.includes(PKG) ? died.slice(0, 1200) : "none");
	if (died.includes(PKG)) failures.push("the app crashed or hung");
} catch (error) {
	failures.push("the run came to its end");
	log("RUN FAILED", error instanceof Error ? error.stack ?? error.message : String(error));
	await Bun.write(join(out, "dumps", "failure-end.png"), await run("adb", API, "exec-out", "screencap", "-p")).catch(() => undefined);
} finally {
	await close();
	log(`FILM_DONE films=${filmed.length} failures=${JSON.stringify(failures)}`);
	process.exit(failures.length === 0 ? 0 : 1);
}
