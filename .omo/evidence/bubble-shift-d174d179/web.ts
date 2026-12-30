// Work d174d179, improvement 919: the scroll buttons of the real page over an invented chat, before and after the change.
//   bun web.ts <folder for the pictures> <copy of the branch before the change>
// The pages come from test/preview/pages-server.ts of each copy; only its chat is replaced. Aside draws them in a tab of its own (aside
// repl), which gets its size back and is closed. Every line that starts with BUBBLE says what was measured. `look` is all that paints a
// button: plain, with an unread message, and in low-spec mode. `forced` is the page with a ground of 40% under the buttons, which the web
// does not get: its buttons have no ground, because the rule that named one lost against `--under: transparent` and is gone now.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [out, before] = process.argv.slice(2) as [string, string];
const root = join(import.meta.dir, "../../..");
mkdirSync(out, { recursive: true });

const at = (hour: number, minute: number) => { const time = new Date(); time.setHours(hour, minute, 0, 0); return time.toISOString(); };
const chat = (last: [string, string, string]) => [
	["message.user", at(9, 20), "지난주 폴더도 확인해 줘"], ["message.final", at(9, 21), Array.from({ length: 12 }, (_, i) => `지난주에 옮긴 폴더 ${i + 1}번을 다시 확인했습니다.`).join("\n\n")],
	["message.user", at(9, 23), "사진 정리는 어디까지 됐어?"], ["message.final", at(9, 24), "**사진을 모두 정리했습니다.** 폴더 9개에 214장이 있습니다.\n\n지울 사진은 없습니다."], last,
].map(([type, ts, text], i) => ({ v: 1, id: `s${i}`, seq: i + 1, ts, conv: "main", type, data: type === "message.user" ? { text } : { itemId: `a${i}`, text } }));
const scenes = {
	mine: chat(["message.user", at(9, 26), "좋아. 날짜가 없는 사진 3장은 폴더 하나로 모으고, 겹치는 사진은 지우지 말고 그대로 둬. 끝나면 드라이브에 올리고 알려 줘. 폴더 이름은 여행한 곳과 날짜가 함께 보이게 붙여 줘"]),
	zig: chat(["message.final", at(9, 25), Array.from({ length: 8 }, (_, i) => `폴더 ${i + 1}번에는 여행 사진과 가족 사진이 함께 있어서 날짜 순서로 다시 나누고 이름을 새로 붙였습니다. 같은 날에 찍은 사진은 한 폴더에 모았고, 흐리게 나온 사진은 따로 두었습니다.`).join("\n\n")]),
};

const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };
const temp = mkdtempSync(join(tmpdir(), "zgw-bubble-"));
const serve = async (copy: string, name: string) => {
	const home = join(temp, name), preview = join(home, "test/preview/pages-server.ts");
	cpSync(join(copy, "test/preview"), join(home, "test/preview"), { recursive: true });
	symlinkSync(join(copy, "web"), join(home, "web"));
	const own = readFileSync(preview, "utf8"), told = "events: daysHistory(lang, older)";
	if (!own.includes(told)) throw new Error("the preview server answers its chat in another way now");
	writeFileSync(preview, own.replace(told, 'events: JSON.parse(process.env.BUBBLE_CHAT!)[choices.get("scene")!]'));
	const port = free();
	const child = Bun.spawn(["bun", preview, String(port)], { stdout: "pipe", stderr: "inherit", env: { ...process.env, BUBBLE_CHAT: JSON.stringify(scenes) } });
	await child.stdout.getReader().read();
	return { port, child };
};
const sink = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) { writeFileSync(join(out, `${new URL(req.url).pathname.slice(1)}.png`), Buffer.from(await req.text(), "base64")); return new Response(); } });

/** Runs in the browser tool. No line comment: the tool reads one line. */
const steps = async (sinkPort: number, ports: Record<string, number>) => {
	const g = globalThis as any;
	const tab = await g.openTab(`http://127.0.0.1:${ports.after}/?lang=ko&days=latest&scene=mine&decisions=0&work=empty&theme=light`);
	const say = (name: string, value: unknown) => console.log(`BUBBLE ${name} ${typeof value === "string" ? value : JSON.stringify(value)}`);
	const size = () => tab.evaluate("[innerWidth, innerHeight].join('x')");
	const shoot = async (name: string) => { const picture = g.Buffer.from(await tab.screenshot({ type: "png" })).toString("base64"); await tab.evaluate(`fetch("http://127.0.0.1:${sinkPort}/${name}", { method: "POST", mode: "no-cors", body: "${picture}" }).then(() => 1)`); };
	const own = await size();
	try {
		for (const [width, height] of [[1440, 900], [390, 844]]) {
			await tab.setViewportSize({ width, height });
			for (const theme of ["light", "dark"]) for (const scene of ["mine", "zig"]) for (const when of ["before", "after", "forced"]) {
				await tab.goto(`http://127.0.0.1:${ports[when] ?? ports.after}/?lang=ko&days=latest&scene=${scene}&decisions=0&work=empty&theme=${theme}`);
				await tab.waitForFunction('document.querySelectorAll("#messages > .msg").length >= 5', null, { timeout: 15000 });
				await tab.evaluate("document.fonts.ready.then(() => 1)");
				if (when === "forced") await tab.evaluate(`(() => { const s = document.createElement("style"); s.textContent = ".scroll-nav .nav-btn:not(.unread) { --under: light-dark(rgb(255 255 255 / 0.4), rgb(56 58 64 / 0.4)); }"; document.head.append(s); })()`);
				say(`${width} ${theme} ${scene} ${when}`, await tab.evaluate(`(() => { const list = document.getElementById("messages"), rows = [...list.querySelectorAll(":scope > .msg")], words = rows.at(-1).querySelector(".msg-text"), up = document.getElementById("nav-prev"), down = document.getElementById("nav-next"), r = (v) => Math.round(v * 100) / 100; list.scrollTop = list.scrollHeight; list.scrollTop += words.getBoundingClientRect()[${scene === "mine" ? '"top"' : '"bottom"'}] - (up.getBoundingClientRect().top ${scene === "mine" ? "- 14" : "+ 120"}); const box = words.getBoundingClientRect(), style = getComputedStyle(words), a = up.getBoundingClientRect(), b = down.getBoundingClientRect(), wrap = list.getBoundingClientRect(), ground = (e) => getComputedStyle(e).backgroundColor, look = (e) => { const c = getComputedStyle(e); return [c.background, c.boxShadow, c.color, c.opacity].join(" ; "); }, looks = [look(up), look(down)]; const seen = { chatEnd: r(wrap.right), middleOfButtons: r(a.left + a.width / 2), bubbleEnd: r(box.right), room: style.paddingRight, wordsEnd: r(box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)), bubbleTop: r(box.top), upTop: r(a.top), ground: ground(up) }; down.classList.add("unread"); seen.unread = ground(down); looks.push(look(down)); down.classList.remove("unread"); document.documentElement.dataset.lite = ""; seen.lite = ground(up); looks.push(look(up)); delete document.documentElement.dataset.lite; seen.errors = window.__errors; seen.look = looks; return seen; })()`));
				await shoot(`web-${width}-${theme}-${scene}-${when}`);
			}
		}
	} catch (e) {
		console.log("BUBBLE_FAILED " + (e as Error).message);
	} finally {
		try { const cdp = await tab.context().newCDPSession(tab); await cdp.send("Emulation.clearDeviceMetricsOverride"); } catch (e) { console.log("BUBBLE no direct way to clear the size: " + (e as Error).message); const [w, h] = own.split("x").map(Number); await tab.setViewportSize({ width: w, height: h }); }
		const back = await size(), fresh = await g.openTab("about:blank"), normal = await fresh.evaluate("[innerWidth, innerHeight].join('x')");
		say("size given back", { before: own, now: back, freshTab: normal });
		await g.closeTab(fresh);
		await g.closeTab(tab);
		console.log("BUBBLE_TABS_CLOSED");
	}
};

const servers: { child: Bun.Subprocess }[] = [];
try {
	const old = await serve(before, "before"); servers.push(old);
	const now = await serve(root, "after"); servers.push(now);
	const source = `await (${steps.toString()})(${sink.port}, ${JSON.stringify({ before: old.port, after: now.port })}).catch((e) => console.log("BUBBLE_FAILED " + e.message));`.split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
	const aside = Bun.spawn([join(process.env.HOME!, ".local/bin/aside"), "repl"], { stdin: new Blob([source + "\n"]), stdout: "pipe", stderr: "pipe" });
	const text = await new Response(aside.stdout).text() + await new Response(aside.stderr).text();
	await aside.exited;
	for (const line of text.split("\n")) if (/BUBBLE|rror/.test(line) && !/account/i.test(line)) console.log(line.replaceAll(process.env.HOME!, "~"));
} finally {
	void sink.stop(true);
	for (const { child } of servers) { child.kill(); await child.exited; }
	rmSync(temp, { recursive: true, force: true });
	console.log("BUBBLE_SERVERS_STOPPED");
}
