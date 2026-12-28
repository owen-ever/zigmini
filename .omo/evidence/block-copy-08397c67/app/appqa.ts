// Scratch QA of the copy buttons in the shipped Android app: an owned emulator, an isolated real gateway without an engine whose
// history holds the messages. bun appqa.ts <worktree> <apk> <emulator.sh> <out dir> <api...>
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [wt, apk, emulator, out, ...apis] = process.argv.slice(2) as [string, string, string, string, ...string[]];
mkdirSync(out, { recursive: true });
const PKG = "dev.zigmini.app";
const QUOTE = "이 작업은 코드를 고칩니다. 웹과 안드로이드는 서로 다른 파일이므로 나눠 해도 됩니다.\n\n1. **웹**: `web/app.js`를 봅니다.\n2. **안드로이드**: 채팅 글을 그리는 코드를 찾습니다.\n   - 버튼은 글을 가리지 않습니다.\n\n> 앞선 답을 그대로 옮긴 글입니다.\n\n```sh\nbun test test/unit/blockcopy-web.test.ts\n```";
const COMMAND = "bun run heavy check -- bun test test/unit";
const CODE = "export function pick(list: readonly string[]) {\n  for (const item of list) {\n    if (item.length > 3 && item !== \"none\") return `${item} is long enough`;\n  }\n\n  return null; // <없음>\n}";
const LAST = "마지막 줄에 있는 짧은 인용입니다.";
const quoted = (text: string) => text.split("\n").map((line) => line === "" ? ">" : `> ${line}`).join("\n");
const ANSWER = `다른 에이전트에게 아래 글을 전달하세요.\n\n${quoted(QUOTE)}\n\n그다음 이 명령을 씁니다.\n\n\`\`\`sh\n${COMMAND}\n\`\`\`\n\n고친 코드입니다. 한 줄 안의 \`코드\`에는 버튼이 없습니다.\n\n\`\`\`ts\n${CODE}\n\`\`\`\n\n끝입니다.`;
const EXPECTED = [QUOTE, COMMAND, CODE, LAST];

const checks: { name: string; good: boolean; detail?: unknown }[] = [];
const check = (name: string, good: boolean, detail?: unknown) => { checks.push({ name, good, ...(good ? {} : { detail }) }); console.log(good ? "ok  " : "FAIL", name, good ? "" : JSON.stringify(detail)?.slice(0, 600)); };

const root = realpathSync(mkdtempSync("/tmp/zgw-blockcopy-app-"));
const home = join(root, "home");
for (const dir of ["data", "transcripts", "media", "secrets", "user", "omo/sessions", "omo/agent", "omo/work"]) mkdirSync(join(home, dir), { recursive: true });
const port = () => { const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const p = s.port!; void s.stop(true); return p; };
const [webPort, lanPort, tlsPort] = [port(), port(), port()], web = `http://127.0.0.1:${webPort}`;
writeFileSync(join(home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${lanPort}` }));
writeFileSync(join(home, "secrets/omo-ws-token"), "none", { mode: 0o600 });
{
	const { Store } = await import(join(wt, "src/store.ts"));
	const store = new Store(join(home, "data"));
	store.appendEvent("main", "message.user", { text: "전달할 글과 명령을 적어 주세요.", trust: "owner" });
	store.appendEvent("main", "message.final", { itemId: "qa1", text: ANSWER });
	store.appendEvent("main", "message.final", { itemId: "qa2", text: `한 가지 더 있습니다.\n\n> ${LAST}` });
	(store as { close?: () => void }).close?.();
}
const gateway = Bun.spawn(["bun", "src/main.ts"], {
	cwd: wt, stdin: "ignore", stdout: Bun.file(join(root, "gateway.log")), stderr: Bun.file(join(root, "gateway.err")),
	env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8", USER: process.env.USER, LOGNAME: process.env.LOGNAME, HOME: join(home, "user"), ZIGMINI_HOME: home, ZGW_HOME: home,
		ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort), ZGW_LAN_TLS_PORT: String(tlsPort), ZGW_DATA_DIR: join(home, "data"),
		ZGW_TRANSCRIPT_DIR: join(home, "transcripts"), ZGW_MEDIA_DIR: join(home, "media"), ZGW_WEB_DIR: join(wt, "web"), ZGW_OMO_URL: "ws://127.0.0.1:9", ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"),
		ZGW_OMO_CWD: join(home, "omo/work"), ZGW_OMO_SESSION_DIR: join(home, "omo/sessions"), ZGW_OMO_AGENT_DIR: join(home, "omo/agent"), ZGW_HEAVY_SLOTS: "off", ZGW_SESSION_SWEEP_MS: "600000",
		ZGW_REMINDER_TICK_MS: "600000", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" },
});

const run = async (...args: string[]): Promise<Uint8Array> => {
	const child = Bun.spawn([emulator, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, errors] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error(`${args.slice(0, 4).join(" ")}: ${errors.slice(0, 400)}`);
	return bytes;
};
interface Node { readonly text: string; readonly cls: string; readonly enabled: boolean; readonly x: number; readonly y: number; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
const plain = (s: string) => s.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code))).replaceAll("&quot;", "\"").replaceAll("&apos;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

async function phone(api: string): Promise<void> {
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
	const until = async <T>(what: string, find: (nodes: Node[]) => T | undefined | false, seconds = 60): Promise<T> => {
		let nodes: Node[] = [];
		for (const end = Date.now() + seconds * 1000; Date.now() < end;) { nodes = await screen(); const found = find(nodes); if (found) return found; }
		await shoot(`failure-${api}`).catch(() => undefined);
		throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${nodes.map((n) => n.text).filter(Boolean).join(" | ").slice(0, 500)}`);
	};
	const tap = (node: Node) => shell(`input tap ${Math.round(node.x)} ${Math.round(node.y)}`);
	const shoot = async (name: string) => { await Bun.write(join(out, `${name}.png`), await run("adb", api, "exec-out", "screencap", "-p")); };
	const editors = (nodes: Node[]) => nodes.filter((node) => node.cls === "android.widget.EditText");
	const copyButtons = (nodes: Node[]) => nodes.filter((node) => node.text === "복사").sort((a, b) => a.top - b.top);
	const screenSize = async (size: string, density: string) => { await shell(`wm size ${size}; wm density ${density}`); };

	const emu = Bun.spawn([emulator, "run", api], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	try {
		await run("wait", api);
		if (await shell(`pm list packages ${PKG}`) !== "") await adb("uninstall", PKG);
		await adb("install", apk);
		if (Number(api) >= 33) await shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
		await shell(`dumpsys deviceidle whitelist +${PKG}; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system font_scale 1.0; wm size reset; wm density reset`);
		await shell(`am start -W -n ${PKG}/.MainActivity`);
		const res = await fetch(`${web}/api/enroll/tokens`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "web" }) });
		const { payload } = await res.json() as { payload: string };
		const fields = await until("the two fields of the enrollment screen", (nodes) => editors(nodes).length >= 2 && editors(nodes));
		await tap(fields[1]!);
		await shell(`input text '${payload}'`);
		if ((await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0") await shell("input keyevent 4");
		// The form moves while the keyboard closes: press the button once two readings in a row find it in the same place.
		let seenAt = -1;
		await tap(await until("the enroll button at rest", (nodes) => { const node = nodes.find((n) => ["등록", "Enroll"].includes(n.text) && n.enabled); const still = node !== undefined && node.y === seenAt; seenAt = node?.y ?? -1; return still && node; }));
		await until("the last message", (nodes) => nodes.some((node) => node.text.includes(LAST)), 90);

		const normal = [(await shell("wm size")).match(/\d+x\d+/)![0], (await shell("wm density")).match(/\d+/)![0]] as const;
		await shoot(`api${api}-bottom`);
		// The last quote stands at the end of the chat, beside the floating scroll buttons: its button is not under them.
		const end = await screen();
		const lowest = copyButtons(end).at(-1)!, floats = end.filter((node) => node.text === "▲" || node.text === "▼");
		check(`api${api}: the lowest copy button is clear of the scroll buttons`, floats.length === 2 && floats.every((f) => lowest.right < f.left || lowest.left > f.right || lowest.bottom < f.top || lowest.top > f.bottom), { lowest, floats });

		// A tall screen shows the whole chat at once.
		await screenSize("1080x5200", "420");
		const buttons = await until("four copy buttons", (nodes) => copyButtons(nodes).length === EXPECTED.length && copyButtons(nodes), 40);
		await shoot(`api${api}-whole`);
		for (const [index, expected] of EXPECTED.entries()) {
			await tap(buttons[index]!);
			if (index === 1) await shoot(`api${api}-copied`);
			const field = await until("the message field", (nodes) => editors(nodes).at(-1));
			await tap(field);
			await shell("input keyevent 279");
			const pasted = await until("the pasted text", (nodes) => { const text = editors(nodes).at(-1)?.text ?? ""; return text.includes(expected.slice(0, 12)) && text; }, 20).catch((error: Error) => error.message);
			check(`api${api}: button ${index} copies its block`, pasted === expected, { pasted, expected });
			await shell(`input keyevent 123; for i in $(seq ${Math.ceil(expected.length / 40) + 1}); do input keyevent ${"67 ".repeat(40)}; done`);
			await until("an empty field", (nodes) => !(editors(nodes).at(-1)?.text ?? "").includes(expected.slice(0, 12)), 20);
			if ((await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0") await shell("input keyevent 4");
		}
		// 320dp wide with larger letters.
		await screenSize("720x3600", "360");
		await shell("settings put system font_scale 1.3");
		const small = await until("copy buttons at 320dp", (nodes) => copyButtons(nodes).length >= 2 && nodes, 40);
		check(`api${api}: at 320dp and 1.3 letters the buttons stay on the screen`, copyButtons(small).every((b) => b.left >= 0 && b.right <= 720), copyButtons(small));
		await shoot(`api${api}-320dp-large-letters`);
		for (let i = 0; i < 3; i++) await shell("input swipe 360 2600 360 600 300");
		const last = await until("the end of the chat at 320dp", (nodes) => nodes.some((node) => node.text.includes(LAST)) && nodes, 40);
		const lowButton = copyButtons(last).at(-1)!, arrows = last.filter((node) => node.text === "▲" || node.text === "▼");
		check(`api${api}: at 320dp and 1.3 letters the lowest copy button is clear of the scroll buttons`, arrows.length === 2 && arrows.every((f) => lowButton.right < f.left || lowButton.bottom < f.top || lowButton.top > f.bottom), { lowButton, arrows });
		await shoot(`api${api}-320dp-end`);
		await shell("settings put system font_scale 1.0");
		await screenSize(...normal);
	} finally {
		await run("stop", api).catch(() => undefined);
		await emu.exited;
	}
}

try {
	for (const end = Date.now() + 60_000; !(await fetch(`${web}/api/health`).then((r) => r.ok, () => false));) { if (Date.now() > end || gateway.exitCode !== null) throw new Error("gateway did not start"); await Bun.sleep(200); }
	await fetch(`${web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: "ko" }) });
	await run("start-adb");
	for (const api of apis) await phone(api).catch((error: Error) => check(`api${api}: the run reached its end`, false, error.message));
} catch (error) {
	check("the run reached its end", false, String(error));
	for (const name of ["gateway.err", "gateway.log"]) if (existsSync(join(root, name))) console.log((await Bun.file(join(root, name)).text()).slice(-1500));
} finally {
	await run("stop-adb").catch(() => undefined);
	gateway.kill("SIGTERM"); await gateway.exited;
	rmSync(root, { recursive: true, force: true });
}
const failed = checks.filter((entry) => !entry.good);
writeFileSync(join(out, "app-result.json"), `${JSON.stringify({ apk: "app-debug.apk of this tree", emulators: apis.map((api) => `API ${api}`), passed: checks.length - failed.length, failed: failed.length, checks }, null, 2)}\n`);
console.log(`APPQA_RESULT passed=${checks.length - failed.length} failed=${failed.length}`);
process.exit(failed.length ? 1 : 0);
