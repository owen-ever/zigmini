// Work 52664c6d: the new app pressed by hand on an owned emulator, against an isolated gateway with the engine under test and a fake model.
//   ZIGMINI_HOME=<scratch> ZGW_HOME=<scratch> ZGW_OMO_BIN=<test engine> bun phone-check.ts <new apk> <3.3.2-beta apk> <emulator.sh> <folder for pictures> [Android API of the emulator, 33] [costs[:states[:rounds[:films]]]] [apk to compare]
// With "costs" it presses nothing of the list below and measures instead what the old and the new app cost, in turns (costs.json).
// Its state "side" opens and closes the side column of the opened phone, with the new apk and with the one to compare in turns; "film" records what opens and closes.
// Both apks are debug builds of the same key: a release is signed with another one, and Android refuses to install one over the other.
// The two sizes stand for the closed and the opened foldable. What a press did is read from the gateway where the gateway keeps it.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Store } from "../../../../src/store.ts";
import { startInboxServer } from "../../../../test/fixtures/inbox-server.ts";
import { calm, watchOthers } from "../cpu/quiet.ts";

const [apk, oldApk, emulator, out, API = "33", only, otherApk] = process.argv.slice(2) as [string, string, string, string, string?, string?, string?];
// The fourth part of "costs:film:1:clip,slash" names the parts to film; without it all of them are. No variable can say it: loading the test gateway empties the environment.
const films = only?.split(":")[3]?.split(",");
if (!out) throw new Error("usage: phone-check.ts <new apk> <3.3.2-beta apk> <emulator.sh> <folder for pictures>");
mkdirSync(out, { recursive: true });
const ROOT = join(import.meta.dir, "../../../.."), PKG = "dev.zigmini.app";
const CLOSED = ["1080x2340", "420"] as const, OPENED = ["1812x2176", "360"] as const, FOLD8_CLOSED = ["1248x1972", "480"] as const;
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
/** The send button of the new app opens a menu once the conversation knows its skills (improvement 924), and "일반 전송" in it sends. The old app sends at once. */
async function send(text: string): Promise<void> {
	await tap(await until("the message field", (nodes) => editors(nodes)[0]));
	for (const end = Date.now() + 15_000; !(await keyboardUp());) { if (Date.now() > end) throw new Error("the keyboard did not open"); await Bun.sleep(200); }
	await shell(`input text '${text.replaceAll(" ", "%s")}'`);
	await until("exactly the text in the field", (nodes) => editors(nodes).some((n) => n.text === text));
	await pressSend();
	const menu = await until("the menu of the send button, or the text on its way", (nodes) => named("일반 전송")(nodes) ?? (editors(nodes)[0]?.text !== text && "sent"), 20);
	if (menu !== "sent") await tap(menu);
	await until("the text at the gateway, once, and an empty field", (nodes) => editors(nodes)[0]?.text !== text && received(text) === 1, 20);
	await keyboardAway();
}

async function pressSend(): Promise<void> { await tap(await until("the send button", (nodes) => nodes.find((n) => is("전송")(n) && n.enabled))); }

const DONE = new Error("measured");
/**
 * What the app costs: the processor time of its own process from /proc, over ten seconds of each state, and its memory. The old app, the
 * new one and the new one with low-spec take turns on one phone. Debug builds are slower than released ones, so only the difference counts.
 */
async function costs(): Promise<void> {
	const [, states, rounds] = only!.split(":"), wanted = (state: string) => !states || states.split(",").includes(state);
	const SECONDS = 10, ROUNDS = Number(rounds ?? 2), rows: { round: number; app: string; state: string; cpuPercent: number; phonePercent: number; megabytes: number; framesPerSecond: number; msPerFrame: number; threads: Record<string, number>; memory: Record<string, number> }[] = [];
	await shell("settings put global animator_duration_scale 1; cmd uimode night yes");
	await adb("root");
	await adb("wait-for-device");
	const spent = async () => {
		const [own, all] = (await shell(`cat /proc/$(pidof ${PKG})/stat; head -1 /proc/stat`)).split("\n") as [string, string];
		const mine = own.slice(own.lastIndexOf(")") + 2).split(" "), phone = all.trim().split(/\s+/).slice(1).map(Number);
		return { own: Number(mine[11]) + Number(mine[12]), phone: phone.reduce((a, b) => a + b, 0) - phone[3]! - phone[4]!, at: performance.now() };
	};
	/** The processor time of the app's threads by name, in hundredths of a second: the one of the screen, the one that draws, and the rest. */
	const threads = async () => {
		const sums: Record<string, number> = { screen: 0, drawing: 0, others: 0 };
		const pid = await shell(`pidof ${PKG}`);
		for (const line of (await shell(`for t in /proc/${pid}/task/*; do echo "$(basename $t) $(cat $t/stat)"; done 2>/dev/null; true`)).split("\n")) {
			const id = line.split(" ", 1)[0]!, name = /\((.*)\)/.exec(line)?.[1] ?? "", rest = line.slice(line.lastIndexOf(")") + 2).split(" ");
			sums[id === pid ? "screen" : name === "RenderThread" ? "drawing" : "others"]! += (Number(rest[11]) || 0) + (Number(rest[12]) || 0);
		}
		return sums;
	};
	const sideButtons = new Map<string, Node>();
	const measure = async (round: number, app: string, state: string, during: () => Promise<unknown> = () => Bun.sleep(SECONDS * 1000)): Promise<void> => {
		await calm();
		await Bun.sleep(3000);
		const watch = watchOthers();
		await shell(`dumpsys gfxinfo ${PKG} reset > /dev/null`);
		const before = await threads(), from = await spent();
		await during();
		const to = await spent(), seconds = (to.at - from.at) / 1000, after = await threads(), met = watch.stop();
		if (met.length > 0) {
			console.log(`DROPPED ${JSON.stringify({ round, app, state, met })}`);
			return measure(round, app, state, during);
		}
		const frames = Number(/Total frames rendered: (\d+)/.exec(await shell(`dumpsys gfxinfo ${PKG}`))?.[1] ?? 0);
		const info = await shell(`dumpsys meminfo ${PKG}`), megabytes = Math.round(Number(/TOTAL PSS:\s+(\d+)/.exec(info)?.[1]) / 1024);
		// The app summary of dumpsys: what the memory is made of, in megabytes.
		const memory = Object.fromEntries([...info.matchAll(/^ +(Java Heap|Native Heap|Code|Stack|Graphics|Private Other|System):\s+(\d+)/gm)].map((m) => [m[1]!, Math.round(Number(m[2]) / 102.4) / 10]));
		// A tick of /proc is a hundredth of a second.
		rows.push({ round, app, state, cpuPercent: Math.round((to.own - from.own) / seconds * 10) / 10, phonePercent: Math.round((to.phone - from.phone) / seconds * 10) / 10, megabytes,
			framesPerSecond: Math.round(frames / seconds * 10) / 10, msPerFrame: frames ? Math.round((to.own - from.own) * 100 / frames) / 10 : 0,
			threads: Object.fromEntries(Object.entries(after).map(([name, ticks]) => [name, Math.round((ticks - before[name]!) / seconds * 10) / 10])), memory });
		console.log(`COST ${JSON.stringify(rows.at(-1))}`);
	};
	const use = async (app: string) => {
		await shell(`am force-stop ${PKG}`);
		await adb("install", "-r", "-d", app === "old" ? oldApk : apk);
		await start();
		await until(`the chat of the ${app} app`, (nodes) => editors(nodes).length >= 1 && (app === "old" || named("딸깍")(nodes)), 60);
		if (app === "old") return;
		await press("더보기");
		const lowSpec = (nodes: Node[]) => nodes.find((n) => n.said === "저사양 모드"), low = app === "new, low-spec";
		if (await switchedOn(await until("the low-spec switch", lowSpec)) !== low) await tap(await until("the low-spec switch", lowSpec));
		for (const end = Date.now() + 10_000; await switchedOn(await until("the low-spec switch", lowSpec)) !== low;) if (Date.now() > end) throw new Error("low-spec did not change");
		await press("딸깍");
		await until("the chat", (nodes) => editors(nodes).length >= 1);
	};
	await adb("install", oldApk);
	await shell(`pm clear ${PKG}`);
	await mayNotify();
	await start();
	await enroll();
	await until("the message field of the old app", (nodes) => editors(nodes).length === 1, 60);
	await use("new");
	// Something to scroll: long texts of the user, each with the short answer of the fake model.
	for (let i = 0; i < 6; i++) await send(`Text ${i} ${"to fill the chat with lines ".repeat(12).trim()}`);
	const turns = async (body: (round: number, app: string) => Promise<void>) => {
		for (let round = 1; round <= ROUNDS; round++) for (const app of ["old", "new", "new, low-spec"]) {
			await use(app);
			await keyboardAway();
			await body(round, app);
		}
	};
	const SKILLS = "skills on show";
	if (["idle", "scrolling", "typing", SKILLS].some(wanted)) await turns(async (round, app) => {
		if (wanted("idle")) await measure(round, app, "idle");
		if (round === 1) await shoot(`cost-${app}-idle`);
		if (wanted("scrolling")) await measure(round, app, "scrolling", async () => { for (let i = 0; i < 6; i++) await shell("input swipe 540 700 540 1500 300; input swipe 540 1500 540 700 300"); });
		if (!wanted("typing") && !wanted(SKILLS)) return;
		await tap(await until("the message field", (nodes) => editors(nodes)[0]));
		for (const end = Date.now() + 15_000; !(await keyboardUp());) if (Date.now() > end) throw new Error("the keyboard did not open"); else await Bun.sleep(200);
		await shell("input text 'Put%sthe%sresults%sin%sa%stable'");
		await until("the text in the field", (nodes) => editors(nodes).some((n) => n.text === "Put the results in a table"));
		if (wanted("typing")) {
			await measure(round, app, "typing");
			if (round === 1) await shoot(`cost-${app}-typing`);
		}
		// The old app shows Ultra and Swarm beside every draft, so there nothing is pressed and both states show the same.
		if (wanted(SKILLS)) {
			if (app !== "old") await pressSend();
			await until("Ultra and Swarm", (nodes) => named("울트라 전송")(nodes) && named("스웜 전송")(nodes));
			await measure(round, app, SKILLS);
			if (round === 1) await shoot(`cost-${app}-skills`);
			if (app !== "old") {
				await shell("input keyevent 4");
				await until("the closed menu", (nodes) => named("전송")(nodes) && !named("울트라 전송")(nodes));
			}
		}
		await shell(`input keyevent ${"67 ".repeat(30).trim()}`);
		await keyboardAway();
	});
	const FOLD = "오른쪽 칸 접기", UNFOLD = "오른쪽 칸 펼치기";
	/** The chat of the opened phone with [file] installed, at rest. */
	const opened = async (file: string) => {
		await shell(`am force-stop ${PKG}`);
		await adb("install", "-r", "-d", file);
		await size(OPENED);
		await start();
		await until("the side column", named(FOLD), 60);
		await Bun.sleep(3000);
	};
	if (wanted("side")) {
		// Ten times shut and open: the frames Android counts, how many came late, how long the slow ones took, and what it costs at rest afterwards.
		const files = [["new", apk], ...(otherApk ? [["compared", otherApk]] : [])] as [string, string][];
		for (let round = 1; round <= ROUNDS; round++) for (const [app, file] of files) {
			await opened(file);
			for (const name of [FOLD, UNFOLD]) { const button = await until(name, named(name)); sideButtons.set(name, button); await tap(button); }
			await until("the column again", named(FOLD));
			await shell(`dumpsys gfxinfo ${PKG} reset > /dev/null`);
			const from = await spent();
			await shell(`for i in 1 2 3 4 5 6 7 8 9 10; do ${[FOLD, UNFOLD].map((name) => { const b = sideButtons.get(name)!; return `input tap ${Math.round((b.left + b.right) / 2)} ${Math.round((b.top + b.bottom) / 2)}; sleep 0.5`; }).join("; ")}; done`);
			const to = await spent(), text = await shell(`dumpsys gfxinfo ${PKG}`), number = (what: string) => Number(new RegExp(`${what}: (\\d+)`).exec(text)?.[1]);
			const seen = { frames: number("Total frames rendered"), janky: number("Janky frames"), p50: number("50th percentile"), p90: number("90th percentile"), p99: number("99th percentile"), missedVsync: number("Number Missed Vsync"), slowUi: number("Number Slow UI thread"), cpuPercent: Math.round((to.own - from.own) / ((to.at - from.at) / 1000) * 10) / 10 };
			await Bun.sleep(3000);
			const rest = await spent();
			await Bun.sleep(10_000);
			const after = await spent();
			console.log(`SIDE ${JSON.stringify({ round, app, ...seen, restPercent: Math.round((after.own - rest.own) / ((after.at - rest.at) / 1000) * 10) / 10 })}`);
		}
	}
	if (wanted("film")) {
		/** Records the screen while [body] runs. Android writes the end of the file when it is asked to stop. */
		const film = async (name: string, body: () => Promise<void>) => {
			const recording = shell("screenrecord --bit-rate 12000000 --time-limit 25 /sdcard/film.mp4").catch(() => "");
			await Bun.sleep(1200);
			await body();
			await Bun.sleep(600);
			await shell("pkill -INT screenrecord; true");
			await recording;
			await Bun.sleep(500);
			await Bun.write(join(out, `film-${name}.mp4`), await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
			console.log(`FILM ${name}`);
		};
		/** Taps and lets the move end. The places are read before the film, for reading the screen takes a second. */
		const calm = async (n: Node) => { await tap(n); await Bun.sleep(700); };
		const day = (light: boolean) => shell(`cmd uimode night ${light ? "no" : "yes"}`);
		await opened(apk);
		const fold = await until(FOLD, named(FOLD));
		await tap(fold);
		const unfold = await until(UNFOLD, named(UNFOLD));
		await tap(unfold);
		await until(FOLD, named(FOLD));
		for (const light of [false, true]) {
			await day(light);
			await Bun.sleep(3000);
			await film(`side-${light ? "light" : "dark"}`, async () => { for (let i = 0; i < 3; i++) { await calm(fold); await calm(unfold); } });
		}
		await film("side-turned-back", async () => { await shell(`for i in 1 2 3 4; do input tap ${Math.round((fold.left + fold.right) / 2)} ${Math.round((fold.top + fold.bottom) / 2)}; sleep 0.07; done`); await Bun.sleep(700); });
		check("four presses on the way, one after another, leave the column open", named(FOLD)(await screen()) !== undefined);
		type Find = (nodes: Node[]) => Node | undefined;
		const BACK = "input keyevent 4";
		/**
		 * One thing that opens and closes, three times in each theme. What opens and what shuts it is a place on the screen, looked up before
		 * the film, or a command of the shell. A part that can't be filmed fails its check, and the others go on.
		 */
		const both = async (name: string, open: Find | string, shut: Find | string, before: () => Promise<unknown> = async () => {}) => {
			if (films && !films.includes(name)) return;
			try {
				const press = async (by: Find | string, what: string) => {
					if (typeof by === "string") return by;
					const n = await until(`${name}: ${what}`, by, 20);
					return `input tap ${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}`;
				};
				for (const light of [false, true]) {
					await day(light);
					await Bun.sleep(3000);
					await before();
					const first = await press(open, "what opens it");
					await shell(first);
					await Bun.sleep(900);
					const second = await press(shut, "what shuts it");
					await shell(second);
					await Bun.sleep(900);
					await film(`${name}-${light ? "light" : "dark"}`, async () => { for (let i = 0; i < 3; i++) for (const command of [first, second]) { await shell(command); await Bun.sleep(700); } });
				}
			} catch (error) {
				check(`${name} is filmed`, false, String(error));
			}
		};
		const page = (item: string): Find => (nodes) => nodes.find((n) => (n.text === item || n.said.startsWith(item)) && n.top > 1900);
		await shell(`am force-stop ${PKG}`);
		await size(CLOSED);
		await start();
		await until("the chat of the phone", named("쪽지"), 60);
		await both("memo", named("쪽지"), named("닫기"));
		await both("clip", named("첨부와 참조"), BACK);
		await both("slash", "input text '/'", "input keyevent 67", async () => {
			if (await keyboardUp()) return;
			await tap(await until("the message field", (nodes) => editors(nodes)[0]));
			for (const end = Date.now() + 15_000; !(await keyboardUp());) if (Date.now() > end) throw new Error("the keyboard did not open"); else await Bun.sleep(200);
		});
		await keyboardAway();
		await tap(await until("the inbox", page("확인함")));
		await both("inbox-delete", named("확인함에서 삭제"), named("그대로 두기"), () => scrollTo("확인함에서 삭제"));
		await tap(await until("the work page", page("작업")));
		await both("work-detail", holds("Translate the user guide"), BACK);
		await tap(await until("the More page", page("더보기")));
		await tap(await until("the model accounts", holds("모델 계정")));
		await both("accounts-others", holds("다른 제공자"), holds("다른 제공자"));
		await shell(BACK);
		await tap(await until("the chat", page("딸깍")));
		if (!films || films.includes("bar")) {
			// Improvement 912: the mark of the bar, one item at a time, across the whole bar, and turned back on its way.
			const frames = async () => Number(/Total frames rendered: (\d+)/.exec(await shell(`dumpsys gfxinfo ${PKG}`))?.[1]);
			for (const [width, closed] of [["phone", CLOSED], ["fold8", FOLD8_CLOSED]] as const) {
				await size(closed);
				await start();
				const nodes = await until("the bar", (list) => named("쪽지")(list) && inMenu(list, "더보기") && list, 60);
				const low = Math.max(...nodes.filter((n) => n.text === "더보기" || n.said === "더보기").map((n) => n.top));
				const [chat, inbox, work, more] = ["딸깍", "확인함", "작업", "더보기"].map((item) => {
					const n = nodes.find((one) => (one.text === item || one.said.startsWith(item)) && Math.abs(one.top - low) < 200)!;
					return `input tap ${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}`;
				}) as [string, string, string, string];
				const way = async (...presses: string[]) => { for (const one of presses) { await shell(one); await Bun.sleep(600); } };
				for (const light of [true, false]) {
					await day(light);
					await Bun.sleep(3000);
					const theme = `${width}-${light ? "light" : "dark"}`;
					await film(`bar-one-by-one-${theme}`, () => way(inbox, work, more, work, inbox, chat));
					await film(`bar-across-${theme}`, () => way(more, chat, more, chat));
					await film(`bar-turned-${theme}`, () => way(`${more}; sleep 0.05; ${inbox}`, `${more}; sleep 0.05; ${chat}`, `${work}; sleep 0.05; ${chat}`));
				}
				await way(more);
				await Bun.sleep(3000);
				await shell(`dumpsys gfxinfo ${PKG} reset > /dev/null`);
				await Bun.sleep(5000);
				const still = await frames();
				check(`the bar at rest asks for no frame (${width})`, still === 0, { still });
				await way(chat, more, inbox, more);
				console.log(`BAR ${JSON.stringify({ width, framesInFourMoves: await frames(), janky: /Janky frames: (.*)/.exec(await shell(`dumpsys gfxinfo ${PKG}`))?.[1] })}`);
				await way(chat);
			}
			await shell("settings put global animator_duration_scale 0");
			await film("bar-animations-off", async () => { const nodes = await screen(); for (const item of ["더보기", "확인함", "딸깍"]) await calm(inMenu(nodes, item)!); });
			await shell("settings put global animator_duration_scale 1");
		}
	}
	if (wanted("works move")) {
		// The drawing moves while the main agent answers: the fake model keeps this answer back until the gateway stops.
		await fetch(`${server.harness.fakeModelUrl}/__control/hold/main-move`, { method: "POST" });
		await send("FT_HOLD move");
		await turns(async (round, app) => {
			await tap(await until("the way to the work status", (nodes) => (app === "old" ? holds("작업 상태 보기")(nodes) : named("작업")(nodes))));
			await until("the cards of the works", holds("Translate the user guide"));
			await measure(round, app, "works move");
			if (round === 1) await shoot(`cost-${app}-works`);
		});
	}
	writeFileSync(join(out, "costs.json"), `${JSON.stringify({ seconds: SECONDS, rounds: ROUNDS, android: API, rows }, null, "\t")}\n`);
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

	if (only?.startsWith("costs")) {
		await costs();
		throw DONE;
	}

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
	if (error !== DONE) check("the run came to its end", false, error instanceof Error ? error.stack ?? error.message : String(error));
	if (error !== DONE) await shoot("failure-end").catch(() => undefined);
} finally {
	await close();
	writeFileSync(join(out, "result.json"), `${JSON.stringify({ passed: checks.filter((entry) => entry.pass).length, failed: checks.filter((entry) => !entry.pass).length, checks }, null, "\t")}\n`);
	console.log(`PHONE_DONE passed=${checks.filter((entry) => entry.pass).length} failed=${checks.filter((entry) => !entry.pass).length}`);
	process.exit(checks.every((entry) => entry.pass) ? 0 : 1);
}
