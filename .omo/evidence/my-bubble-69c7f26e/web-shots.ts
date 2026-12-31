// Improvement 963: my own message in the real page, before the change and after it, in tabs of Aside that this script opens and closes.
//   bun run heavy test --clean-env --limit 10 -- bun .omo/evidence/my-bubble-69c7f26e/web-shots.ts <folder for the pictures> [name of a picture]...
// The page is that of test/preview/pages-server.ts: no gateway, invented texts. Nothing is copied and nothing is pasted.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const [, , out, ...only] = process.argv;
if (!out) throw new Error("usage: bun web-shots.ts <folder for the pictures>");
mkdirSync(out, { recursive: true });

const before = mkdtempSync("/tmp/zgw-my-bubble-web.");
const base = (await Bun.$`git -C ${ROOT} merge-base HEAD origin/dev`.text()).trim();
await Bun.$`git -C ${ROOT} archive ${base} web test/preview | tar -x -C ${before}`;
// The older page gets the same messages: only the preview knows them, not the page.
await Bun.$`cp ${join(ROOT, "test/preview/pages-server.ts")} ${join(before, "test/preview/pages-server.ts")}`;

async function serve(root: string) {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = probe.port!;
	await probe.stop(true);
	const child = Bun.spawn(["bun", join(root, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" });
	await child.stdout.getReader().read();
	return { child, address: `http://127.0.0.1:${port}` };
}

type Shot = { readonly name: string; readonly width: number; readonly height: number; readonly theme: string; readonly work?: boolean; readonly send?: boolean; readonly text?: string };
const CELL = "화면을 다시 그리고 좁은 폰에서 읽어 봅니다";
const ALL: readonly Shot[] = [
	{ name: "chat-360-light", width: 360, height: 1100, theme: "light" }, { name: "chat-360-dark", width: 360, height: 1100, theme: "dark" },
	{ name: "chat-884-light", width: 884, height: 1000, theme: "light" }, { name: "chat-1440-dark", width: 1440, height: 1000, theme: "dark" },
	{ name: "chat-1440-light", width: 1440, height: 1000, theme: "light" },
	{ name: "work-360-dark", width: 360, height: 1100, theme: "dark", work: true }, { name: "work-1440-light", width: 1440, height: 1000, theme: "light", work: true },
	{ name: "sending-1440-light", width: 1440, height: 1000, theme: "light", send: true },
	{ name: "wide-360-light", width: 360, height: 900, theme: "light", send: true, text: `| 이름 | 하는 일 | 확인 | 메모 | 주소 |\n|---|---|---|---|---|\n| 웹 | ${CELL} | ${CELL} | ${CELL} | https://example.com/${"a".repeat(60)} |` },
];
const SHOTS = only.length > 0 ? ALL.filter(({ name }) => only.includes(name)) : ALL;

/** Runs in Aside. It opens a tab for each picture and closes it. */
const script = (address: string, shots: readonly Shot[]) => `
for (const s of ${JSON.stringify(shots)}) {
	const tab = await openTab("${address}/?lang=ko&days=latest&mine=1&decisions=0&theme=" + s.theme);
	try {
		await page.setViewportSize({ width: s.width, height: s.height });
		await page.waitForSelector("#messages .msg.mine");
		if (s.work) {
			await page.waitForSelector(".ws-node.ws-opens", { state: "attached" });
			await page.evaluate(() => document.querySelector(".ws-node.ws-opens").dispatchEvent(new MouseEvent("click", { bubbles: true })));
			await page.waitForSelector(".workchat .msg.mine");
		}
		const typed = s.text ? [s.text] : await page.evaluate(() => [...document.querySelectorAll("#messages .msg.mine .msg-text")].slice(-2).map((n) => n.dataset.raw));
		let same = null;
		if (s.send) {
			for (const [i, text] of typed.entries()) {
				await page.locator("#input").fill(text);
				await page.locator("#input").press("Enter");
				await page.waitForFunction((n) => document.querySelectorAll(".outbox .msg.mine").length > n, i);
			}
			if (!s.text) same = await page.evaluate(() => {
				const stored = [...document.querySelectorAll("#messages > .msg.mine .msg-text")].slice(-2), waiting = [...document.querySelectorAll(".outbox .msg.mine .msg-text")];
				return waiting.map((n, i) => n.innerHTML === stored[i].innerHTML && Math.abs(n.getBoundingClientRect().height - stored[i].getBoundingClientRect().height) < 0.5 && n.closest(".msg").className);
			});
		}
		const result = await page.evaluate((work) => {
			const rows = [...document.querySelectorAll((work ? ".workchat" : "#messages") + " .msg.mine")].filter((n) => n.getBoundingClientRect().width > 0);
			rows.at(-2).scrollIntoView({ block: "start" });
			return {
				page: [innerWidth, document.documentElement.scrollWidth], errors: window.__errors ?? [],
				bubbles: rows.slice(-2).map((row) => {
					const bubble = row.querySelector(".msg-text"), box = bubble.getBoundingClientRect(), inside = [...bubble.querySelectorAll("p, h1, h2, h3, li, blockquote, table, pre, .block-copy")];
					return {
						width: Math.round(box.width), left: Math.round(box.left), right: Math.round(box.right), typed: bubble.dataset.raw.length, shown: bubble.innerText,
						outside: inside.filter((n) => n.getBoundingClientRect().right > box.right + 0.5 || n.getBoundingClientRect().left < box.left - 0.5).length,
						scrolls: [...bubble.querySelectorAll("table, pre")].map((n) => [n.localName, n.scrollWidth, n.clientWidth]),
						sizes: [...bubble.querySelectorAll("h1, h2, h3, p, code")].map((n) => n.localName + " " + getComputedStyle(n).fontSize).filter((v, i, all) => all.indexOf(v) === i),
					};
				}),
			};
		}, s.work === true);
		await sleep(300);
		console.log("MEASURE " + JSON.stringify({ name: s.name, same, ...result }));
		console.log("IMG " + s.name + " " + Buffer.from(await page.screenshot({})).toString("base64"));
	} catch (error) { console.log("FAILED " + s.name + " " + error.message); }
	finally { await closeTab(tab); }
}`;

const measures: Record<string, unknown[]> = {};
let failed = 0;
const pages = { before: await serve(before), after: await serve(ROOT) };
try {
	for (const [when, { address }] of Object.entries(pages)) for (let at = 0; at < SHOTS.length; at += 4) {
		const run = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "118", "aside", "repl", script(address, SHOTS.slice(at, at + 4))], { stdout: "pipe", stderr: "pipe", cwd: before });
		for (const line of (await new Response(run.stdout).text()).split("\n")) {
			const picture = /^IMG (\S+) (\S+)$/.exec(line);
			if (picture) await Bun.write(join(out, `web-${when}-${picture[1]}.png`), Buffer.from(picture[2]!, "base64"));
			else if (line.startsWith("MEASURE ")) (measures[when] ??= []).push(JSON.parse(line.slice(8)));
			else if (line.startsWith("FAILED ")) { failed++; console.log(`${when} ${line}`); }
		}
		await run.exited;
	}
} finally {
	for (const { child } of Object.values(pages)) { child.kill(); await child.exited; }
	rmSync(before, { recursive: true, force: true });
}
await Bun.write(join(import.meta.dir, `web-shots${only.map((name) => `-${name}`).join("")}.json`), `${JSON.stringify(measures, null, "\t")}\n`);
const count = Object.values(measures).flat().length;
console.log(`WEB_SHOTS pictures=${count}/${SHOTS.length * 2} failed=${failed}`);
process.exit(count === SHOTS.length * 2 && failed === 0 ? 0 : 1);
