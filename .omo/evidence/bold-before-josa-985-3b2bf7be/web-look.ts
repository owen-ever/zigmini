// Bug 985, work 3b2bf7be: bold words in front of a particle in the four places that draw Markdown, before the fix (e970349da) and after it.
//   bun run heavy test --clean-env --limit 10 -- bun .omo/evidence/bold-before-josa-985-3b2bf7be/web-look.ts <folder for the pictures>
// The page is that of test/preview/pages-server.ts: no gateway, invented texts, and the real Korean manual. One tab of Aside, opened and
// closed here. Nothing is selected, copied or pasted.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const out = process.argv[2];
if (!out) throw new Error("usage: bun web-look.ts <folder for the pictures>");
mkdirSync(out, { recursive: true });

const ANSWER = `**\`bun test\`**를 돌렸습니다. 시간은 **50%**로 줄었고, **"제목"**은 그대로입니다.

- 이것은**"가"**이고 저것은**"나"**입니다
- **[안내](https://example.com)**를 보세요. **(중요)**는 꼭 읽으세요.
- **「重要」**は 이렇게 보입니다. **굵게**는 전과 같습니다.

닫지 않은 표시는 그대로입니다: **kwargs, **/*.ts, 2 * 3 * 4, snake_case_name, \`**(가)**\`는

> 인용 안의 **(괄호)**도 굵습니다. *기울임*, ~~취소~~, ***둘 다***

| 이름 | 값 |
|---|---|
| **"제목"**은 | **100%**는 |`;
const WORK = '폴더는 **"둘째 날"**입니다. 사진은 **61장(가장 많음)**이고, **`ls photos`**로 셌습니다.';
const QUESTION = '**"문서 파일"**을 먼저 볼까요? **(중요)**는 뒤에 봅니다.', OPTION = "**PDF(전달)**과 **TXT**를 봅니다";

const temp = mkdtempSync("/tmp/zgw-3b2bf7be-look.");
for (const when of ["before", "after"]) mkdirSync(join(temp, when), { recursive: true });
await Bun.$`git -C ${ROOT} archive e970349da web | tar -x -C ${join(temp, "before")}`;
cpSync(join(ROOT, "web"), join(temp, "after/web"), { recursive: true });
for (const when of ["before", "after"]) {
	cpSync(join(ROOT, "test/preview"), join(temp, when, "test/preview"), { recursive: true });
	const file = join(temp, when, "test/preview/pages-server.ts");
	let source = readFileSync(file, "utf8");
	const put = (from: string | RegExp, to: string) => {
		const patched = source.replace(from, () => to);
		if (patched === source) throw new Error(`not in the preview: ${from}`);
		source = patched;
	};
	put(/say\(lang, "\*\*Saving[^\n]*?"\) \}\)/, `${JSON.stringify(ANSWER)} })`);
	put('"둘째 날 폴더입니다. 61장이 있습니다."', JSON.stringify(WORK));
	put('"어떤 파일부터 전달을 검증할까요?"', JSON.stringify(QUESTION));
	put('"PDF·TXT 전달과 열기"', JSON.stringify(OPTION));
	put('		if (url.pathname.startsWith("/api/")) {', `		if (url.pathname === MANUAL_PATH) return new Response(Bun.file(${JSON.stringify(join(ROOT, "docs/manual.ko.md"))}));\n		if (url.pathname.startsWith("/api/")) {`);
	put('import { settingsAnswer }', 'import { MANUAL_PATH } from "../../web/manual.js";\nimport { settingsAnswer }');
	writeFileSync(file, source);
}

async function serve(root: string) {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = probe.port!;
	await probe.stop(true);
	const child = Bun.spawn(["bun", join(root, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" });
	await child.stdout.getReader().read();
	return { child, address: `http://127.0.0.1:${port}` };
}

const SHOTS = [
	{ name: "채팅의-답", width: 1280, height: 900, query: "theme=light", root: "#messages .msg-text", has: "닫지 않은 표시" },
	{ name: "채팅의-답-좁은-화면", width: 390, height: 900, query: "theme=dark", root: "#messages .msg-text", has: "닫지 않은 표시" },
	{ name: "질문-카드", width: 1280, height: 900, query: "theme=light", root: "#messages .approval", has: "문서 파일" },
	{ name: "작업의-대화", width: 1280, height: 900, query: "theme=light&days=latest", root: ".workchat .msg-text", has: "가장 많음", open: "work" },
	{ name: "매뉴얼", width: 1280, height: 900, query: "theme=light", root: "#manual-body li", has: "시험하는 중", open: "manual" },
];

/** Runs in Aside, in one tab. */
const script = (addresses: Record<string, string>) => `
const tab = await openTab("${addresses.before}/?lang=ko&theme=light");
try {
	for (const [when, address] of Object.entries(${JSON.stringify(addresses)})) for (const s of ${JSON.stringify(SHOTS)}) {
		try {
			await page.setViewportSize({ width: s.width, height: s.height });
			await page.goto(address + "/?lang=ko&" + s.query);
			await page.waitForSelector("#messages .msg-text");
			if (s.open === "work") {
				await page.waitForSelector(".ws-node.ws-opens", { state: "attached" });
				await page.evaluate(() => document.querySelector(".ws-node.ws-opens").dispatchEvent(new MouseEvent("click", { bubbles: true })));
			}
			if (s.open === "manual") await page.evaluate(() => document.querySelector("#manual-open").click());
			await page.waitForFunction(({ root, has }) => [...document.querySelectorAll(root)].some((n) => n.textContent.includes(has)), { root: s.root, has: s.has });
			const found = await page.evaluate(({ root, has }) => {
				const box = [...document.querySelectorAll(root)].filter((n) => n.textContent.includes(has)).at(-1);
				box.scrollIntoView({ block: "center" });
				const words = box.cloneNode(true);
				for (const code of words.querySelectorAll("code")) code.remove();
				return { bold: [...box.querySelectorAll("strong")].map((n) => [n.textContent, getComputedStyle(n).fontWeight]), stars: words.textContent.split("**").length - 1 };
			}, { root: s.root, has: s.has });
			await sleep(400);
			console.log("LOOK " + JSON.stringify({ when, name: s.name, ...found }));
			console.log("IMG " + when + " " + s.name + " " + Buffer.from(await page.screenshot({})).toString("base64"));
		} catch (error) { console.log("FAILED " + when + " " + s.name + " " + error.message); }
	}
} finally { await page.setViewportSize(null).catch(() => {}); await closeTab(tab); console.log("CLOSED"); }`;

const looks: { when: string; name: string; bold: [string, string][]; stars: number }[] = [];
let failed = 0, pictures = 0, closed = false;
const pages = { before: await serve(join(temp, "before")), after: await serve(join(temp, "after")) };
try {
	const run = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "118", "aside", "repl", script({ before: pages.before.address, after: pages.after.address })], { stdout: "pipe", stderr: "pipe", cwd: temp });
	const answered = await new Response(run.stdout).text();
	for (const line of answered.split("\n")) {
		const picture = /^IMG (\S+) (\S+) (\S+)$/.exec(line);
		if (picture) { pictures++; await Bun.write(join(out, `${picture[2]}-${picture[1] === "before" ? "전" : "뒤"}.png`), Buffer.from(picture[3]!, "base64")); }
		else if (line.startsWith("LOOK ")) looks.push(JSON.parse(line.slice(5)));
		else if (line.startsWith("FAILED ")) { failed++; console.log(line); }
		else if (line === "CLOSED") closed = true;
	}
	if (!closed || pictures === 0) console.log(`Aside answered ${answered.slice(-800)}\n${(await new Response(run.stderr).text()).slice(-400)}`);
	await run.exited;
} finally {
	for (const { child } of Object.values(pages)) { child.kill(); await child.exited; }
	rmSync(temp, { recursive: true, force: true });
}
writeFileSync(join(import.meta.dir, "web-look.json"), `${JSON.stringify({ closed, looks }, null, "\t")}\n`);
for (const { when, name, bold, stars } of looks) console.log(`${name} ${when}: ** left ${stars}, bold ${bold.map(([text, weight]) => `${text}(${weight})`).join(" / ")}`);
console.log(`WEB_LOOK pictures=${pictures}/${SHOTS.length * 2} failed=${failed} closed=${closed}`);
process.exit(pictures === SHOTS.length * 2 && failed === 0 && closed ? 0 : 1);
