// Work 2818469f: the fonts in the Android app, on an owned emulator against an isolated real gateway (../rig.ts).
//   bun appqa.ts <apk> <emulator.sh> <folder with the test fonts> <output folder> <api...>
// QA_ONLY=narrow runs only the part on a narrow screen.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fonts, LAST, pick, remove, type Rig, startRig, upload } from "../rig.ts";

const [apk, emulator, testFonts, out, ...apis] = process.argv.slice(2) as [string, string, string, string, ...string[]];
if (apis.length === 0) throw new Error("usage: appqa.ts <apk> <emulator.sh> <test fonts> <output folder> <api...>");
mkdirSync(out, { recursive: true });
const PKG = "dev.zigmini.app";
const checks: { name: string; good: boolean; detail?: unknown }[] = [];
const times: Record<string, unknown> = {};
const check = (name: string, good: boolean, detail?: unknown) => {
	checks.push({ name, good, ...(good ? {} : { detail }) });
	console.log(good ? "ok  " : "FAIL", name, good ? "" : JSON.stringify(detail)?.slice(0, 700));
};

const run = async (...args: string[]): Promise<Uint8Array> => {
	const child = Bun.spawn([emulator, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, errors] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error(`${args.slice(0, 4).join(" ")}: ${errors.slice(0, 400)}`);
	return bytes;
};
interface Node { readonly text: string; readonly cls: string; readonly enabled: boolean; readonly x: number; readonly y: number; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
const plain = (s: string) => s.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code))).replaceAll("&quot;", "\"").replaceAll("&apos;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

async function phone(api: string, rig: Rig): Promise<void> {
	const adb = async (...args: string[]) => new TextDecoder().decode(await run("adb", api, ...args)).trim();
	const shell = (command: string) => adb("shell", command);
	const screen = async (): Promise<Node[]> => {
		const dumped = await shell("uiautomator dump /sdcard/qa.xml >/dev/null 2>&1; cat /sdcard/qa.xml").catch(() => "");
		return [...dumped.matchAll(/<node ([^>]*)>/g)].map((match) => {
			const attr = (name: string) => { const found = new RegExp(`(?:^| )${name}=(?:"([^"]*)"|'([^']*)')`).exec(match[1]!); return plain(found?.[1] ?? found?.[2] ?? ""); };
			const [left, top, right, bottom] = (attr("bounds").match(/\d+/g) ?? ["0", "0", "0", "0"]).map(Number) as [number, number, number, number];
			return { text: attr("text") || attr("content-desc"), cls: attr("class"), enabled: attr("enabled") === "true", x: (left + right) / 2, y: (top + bottom) / 2, left, right, top, bottom };
		});
	};
	const shoot = async (name: string) => { await Bun.write(join(out, `api${api}-${name}.png`), await run("adb", api, "exec-out", "screencap", "-p")); };
	/** A phone screen has no event that adb can wait for, so this reads it again until the answer or the deadline. */
	const until = async <T>(what: string, find: (nodes: Node[]) => T | undefined | false, seconds = 60): Promise<T> => {
		let nodes: Node[] = [];
		for (const end = Date.now() + seconds * 1000; Date.now() < end;) { nodes = await screen(); const found = find(nodes); if (found) return found; }
		await shoot("failure").catch(() => undefined);
		throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${nodes.map((n) => n.text).filter(Boolean).join(" | ").slice(0, 500)}`);
	};
	const tap = (node: Node) => shell(`input tap ${Math.round(node.x)} ${Math.round(node.y)}`);
	const named = (text: string, nodes: Node[]) => nodes.find((node) => node.text === text || node.text.startsWith(`${text},`));
	const editors = (nodes: Node[]) => nodes.filter((node) => node.cls === "android.widget.EditText");
	const screenSize = async (size: string, density: string) => { await shell(`wm size ${size}; wm density ${density}`); };
	/** The width of the last chat line in pixels: another font gives another width. */
	const lineWidth = async () => { const node = await until("the last chat line", (nodes) => nodes.find((n) => n.text.includes(LAST)), 90); return node.right - node.left; };
	const changed = async (what: string, from: number) => {
		for (const end = Date.now() + 40_000; Date.now() < end;) { const width = await lineWidth(); if (width !== from) return width; }
		check(`api${api}: ${what}`, false, { width: from });
		return from;
	};
	/** Scrolls the settings until this text shows. */
	const scrollTo = async (text: string) => {
		const [w, h] = (await shell("wm size")).match(/\d+x\d+/g)!.at(-1)!.split("x").map(Number) as [number, number];
		for (let i = 0; i < 14; i++) {
			const node = named(text, await screen());
			if (node && node.bottom < h * 0.98 && node.top > h * 0.08) return node;
			await shell(`input swipe ${w / 2} ${Math.round(h * 0.7)} ${w / 2} ${Math.round(h * 0.45)} 400`);
		}
		await shoot("failure");
		throw new Error(`not in the settings: ${text}`);
	};
	/** A cold start; Android reports the time to the first drawn frame. */
	const coldStart = async () => {
		const runs: number[] = [];
		for (let i = 0; i < 5; i++) {
			await shell(`am force-stop ${PKG}`);
			runs.push(Number(/TotalTime: (\d+)/.exec(await shell(`am start -W -n ${PKG}/.MainActivity`))?.[1]));
		}
		return { runs, median: runs.toSorted((a, b) => a - b)[2] };
	};

	const emu = Bun.spawn([emulator, "run", api], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	try {
		await run("wait", api);
		if (await shell(`pm list packages ${PKG}`) !== "") await adb("uninstall", PKG);
		await adb("install", apk);
		if (Number(api) >= 33) await shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
		await shell(`dumpsys deviceidle whitelist +${PKG}; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system font_scale 1.0; wm size reset; wm density reset`);
		await shell(`am start -W -n ${PKG}/.MainActivity`);
		await pick(rig.web, null);
		const res = await fetch(`${rig.web}/api/enroll/tokens`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "web" }) });
		const { payload } = await res.json() as { payload: string };
		const fields = await until("the two fields of the enrollment screen", (nodes) => editors(nodes).length >= 2 && editors(nodes));
		await tap(fields[1]!);
		await shell(`input text '${payload}'`);
		if ((await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0") await shell("input keyevent 4");
		let seenAt = -1;
		await tap(await until("the enroll button at rest", (nodes) => { const node = nodes.find((n) => ["등록", "Enroll"].includes(n.text) && n.enabled); const still = node !== undefined && node.y === seenAt; seenAt = node?.y ?? -1; return still && node; }));
		const base = await lineWidth();
		await shoot("chat-pretendard");
		if (process.env.QA_ONLY !== "narrow") {
			times[`api${api} cold start, Pretendard (ms)`] = await coldStart();
			await lineWidth();

			// The settings: sample first, then the pick.
			const latin = await upload(rig.web, join(testFonts, "Lobster-Regular.ttf"));
			const pen = await upload(rig.web, join(testFonts, "NanumPenScript-Regular.ttf"));
			const tag = await until("the status tag", (nodes) => nodes.find((n) => ["엔진 끊김", "엔진 연결됨", "작업 상태 확인 중"].includes(n.text)));
			await tap(tag);
			await until("the gateway screen", (nodes) => named("QR로 등록", nodes));
			await tap(await scrollTo("Lobster Regular"));
			const use = await scrollTo("이 폰트 쓰기");
			await shoot("settings-sample");
			check(`api${api}: a sample does not pick the font`, (await fonts(rig.web)).selected === null);
			await tap(use);
			for (const end = Date.now() + 20_000; Date.now() < end && (await fonts(rig.web)).selected !== latin;) await Bun.sleep(200);
			check(`api${api}: "Use this font" picks it on the gateway`, (await fonts(rig.web)).selected === latin, await fonts(rig.web));
			await shoot("settings-latin");
			await tap(await scrollTo("닫기"));
			const latinWidth = await lineWidth();
			check(`api${api}: the Latin font changes the chat`, latinWidth !== base, { base, latinWidth });
			await shoot("chat-latin");

			// The web picks: the open app follows by the event.
			await pick(rig.web, pen);
			const penWidth = await changed("the app follows a pick made on the web", latinWidth);
			if (penWidth !== latinWidth) check(`api${api}: the app follows a pick made on the web`, true);
			await shoot("chat-korean");
			times[`api${api} cold start, uploaded font (ms)`] = await coldStart();
			check(`api${api}: the picked font is there after a cold start`, await lineWidth() === penWidth, { penWidth });
			await tap(await until("the way to the work status", (nodes) => named("작업 상태 보기", nodes)));
			await until("the work status screen", (nodes) => !nodes.some((n) => n.text.includes(LAST)));
			await shoot("work-status-korean");
			await shell("input keyevent 4");

			await shell(`am start -W -n ${PKG}/.MainActivity`);
			await lineWidth();
			await remove(rig.web, pen);
			const back = await changed("Pretendard comes back when the font is deleted", penWidth);
			check(`api${api}: Pretendard comes back when the font is deleted`, back === base, { base, back });
			await remove(rig.web, latin);
		}

		// 320 dp wide, larger letters, both languages: nothing leaves the screen.
		for (const [language, scale] of [["ko", "1.3"], ["en", "1.3"], ["en", "1.0"]] as const) {
			await fetch(`${rig.web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language }) });
			await screenSize("720x1560", "360");
			await shell(`settings put system font_scale ${scale}`);
			// The chat is longer than this screen: its first part, then its end.
			const first = await until("the chat at 320 dp", (found) => found.some((n) => n.text.includes("Font check") || n.text.includes(LAST)) && found, 60);
			await shoot(`320dp-${language}-${scale}-chat`);
			let last = first;
			for (let i = 0; i < 10 && !last.some((n) => n.text.includes(LAST)); i++) { await shell("input swipe 300 900 300 450 300"); last = await screen(); }
			check(`api${api}: 320 dp, ${language}, letters ${scale}: the end of the chat can be reached`, last.some((n) => n.text.includes(LAST)), last.map((n) => n.text).filter(Boolean));
			check(`api${api}: 320 dp, ${language}, letters ${scale}: nothing leaves the screen`, [...first, ...last].every((n) => n.left >= 0 && n.right <= 720), [...first, ...last].filter((n) => n.right > 720));
			await shoot(`320dp-${language}-${scale}-end`);
		}
		await fetch(`${rig.web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: "ko" }) });
		await shell("settings put system font_scale 1.0; wm size reset; wm density reset");
	} finally {
		await run("stop", api).catch(() => undefined);
		await emu.exited;
	}
}

const rig = await startRig();
try {
	await run("start-adb");
	for (const api of apis) await phone(api, rig).catch((error: Error) => check(`api${api}: the run reached its end`, false, error.message));
} finally {
	await run("stop-adb").catch(() => undefined);
	await rig.stop();
}
const failed = checks.filter((entry) => !entry.good);
writeFileSync(join(out, "app-result.json"), `${JSON.stringify({ emulators: apis.map((api) => `API ${api}`), passed: checks.length - failed.length, failed: failed.length, times, checks }, null, 2)}\n`);
console.log(JSON.stringify(times));
console.log(`APPQA_RESULT passed=${checks.length - failed.length} failed=${failed.length}`);
process.exit(failed.length ? 1 : 0);
