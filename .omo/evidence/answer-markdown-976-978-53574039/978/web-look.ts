// Bug 978, work 53574039: the same answer in the real page before the fix and after it (web/marks.js), in a tab of Aside that this script opens and closes.
//   bun run heavy test --clean-env --limit 15 -- bun .omo/evidence/answer-markdown-976-978-53574039/978/web-look.ts <folder for the pictures>
// The page is that of test/preview/pages-server.ts: no gateway, an invented answer. Nothing is selected, copied or pasted.
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const out = process.argv[2];
if (!out) throw new Error("usage: bun web-look.ts <folder for the pictures>");
mkdirSync(out, { recursive: true });

const ANSWER = `# 답의 모양 **굵게**

**굵게**는 조사가 붙어도 굵습니다. *기울임*과 ~~취소선~~, **굵은 글 안의 \`코드\`와 [링크](https://example.com/a)**도 있습니다.
닫지 않은 표시는 글자 그대로입니다: **kwargs, **/*.ts, 2 * 3 * 4, snake_case_name, ~/a ~/b

- **첫째:** \`**kwargs\`를 받습니다
- 둘째 항목
  - 안쪽 *항목*

> **인용**의 글

| 이름 | 값 |
|---|---|
| **굵게** | \`a*b\` |

\`\`\`ts
const all = "**/*.ts";
\`\`\`

마지막 줄 **끝**`;

const temp = mkdtempSync("/tmp/zgw-53574039-look.");
const base = (await Bun.$`git -C ${ROOT} merge-base HEAD origin/dev`.text()).trim();
for (const when of ["before", "after"]) mkdirSync(join(temp, when, "test"), { recursive: true });
await Bun.$`git -C ${ROOT} archive ${base} web test/preview | tar -x -C ${join(temp, "before")}`;
for (const part of ["web", "test/preview"]) cpSync(join(ROOT, part), join(temp, "after", part), { recursive: true });
for (const when of ["before", "after"]) {
	const file = join(temp, when, "test/preview/pages-server.ts");
	const source = readFileSync(file, "utf8");
	const patched = source.replace(/(event\("message\.final", 4, \{ itemId: "a1", text: )say\(lang, "\*\*Saving[^\n]*?"\) \}\)/, (_, head: string) => `${head}${JSON.stringify(ANSWER)} })`);
	if (patched === source) throw new Error("the answer of the preview page was not found");
	writeFileSync(file, patched);
	// The copy of the page gives out its own function for a message, so that the times are its times.
	appendFileSync(join(temp, when, "web/app.js"), "\nwindow.drawForLook = renderMessage;\n");
}

async function serve(root: string) {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = probe.port!;
	await probe.stop(true);
	const child = Bun.spawn(["bun", join(root, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" });
	await child.stdout.getReader().read();
	return { child, address: `http://127.0.0.1:${port}` };
}

const SHOTS = [{ name: "1280-light", width: 1280, height: 1000, theme: "light" }, { name: "390-dark", width: 390, height: 1100, theme: "dark" }];

/** Runs in Aside. The times are those of renderMessage of web/app.js, best of three, in an element of the real page. */
const script = (address: string) => `
const tab = await openTab("${address}/?lang=ko&decisions=0&theme=light");
try {
	for (const s of ${JSON.stringify(SHOTS)}) {
		await page.setViewportSize({ width: s.width, height: s.height });
		await page.goto("${address}/?lang=ko&decisions=0&theme=" + s.theme);
		await page.waitForFunction(() => [...document.querySelectorAll("#messages .msg-text")].some((n) => n.textContent.includes("마지막 줄")));
		const html = await page.evaluate(() => {
			const answer = [...document.querySelectorAll("#messages .msg-text")].find((n) => n.textContent.includes("마지막 줄"));
			answer.scrollIntoView({ block: "start" });
			return { html: answer.innerHTML, height: answer.getBoundingClientRect().height };
		});
		await sleep(300);
		console.log("LOOK " + JSON.stringify({ name: s.name, ...html }));
		console.log("IMG " + s.name + " " + Buffer.from(await page.screenshot({})).toString("base64"));
	}
	const times = await page.evaluate(() => {
		const draw = (text) => {
			const el = document.createElement("div");
			el.className = "msg-text";
			const began = performance.now();
			window.drawForLook(el, text);
			return performance.now() - began;
		};
		return [4000, 8000, 16000, 32000].map((length) => {
			const text = "**kwargs ".repeat(length).slice(0, length);
			return [length, Math.round(Math.min(draw(text), draw(text), draw(text)) * 10) / 10];
		});
	});
	console.log("TIMES " + JSON.stringify(times));
} catch (error) { console.log("FAILED " + error.message); }
finally { await page.setViewportSize(null).catch(() => {}); await closeTab(tab); console.log("CLOSED"); }`;

type Found = { looks: { name: string; html: string; height: number }[]; times: unknown; closed: boolean };
const found: Record<string, Found> = {};
let failed = 0;
const pages = { before: await serve(join(temp, "before")), after: await serve(join(temp, "after")) };
try {
	for (const [when, { address }] of Object.entries(pages)) {
		const result: Found = { looks: [], times: null, closed: false };
		found[when] = result;
		const run = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "118", "aside", "repl", script(address)], { stdout: "pipe", stderr: "pipe", cwd: temp });
		const answered = await new Response(run.stdout).text();
		for (const line of answered.split("\n")) {
			const picture = /^IMG (\S+) (\S+)$/.exec(line);
			if (picture) await Bun.write(join(out, `web-${when}-${picture[1]}.png`), Buffer.from(picture[2]!, "base64"));
			else if (line.startsWith("LOOK ")) result.looks.push(JSON.parse(line.slice(5)));
			else if (line.startsWith("TIMES ")) result.times = JSON.parse(line.slice(6));
			else if (line === "CLOSED") result.closed = true;
			else if (line.startsWith("FAILED ")) { failed++; console.log(`${when} ${line}`); }
		}
		if (!result.closed) console.log(`${when}: Aside answered ${answered.slice(-600)}`);
		await run.exited;
	}
} finally {
	for (const { child } of Object.values(pages)) { child.kill(); await child.exited; }
	rmSync(temp, { recursive: true, force: true });
}
const same = SHOTS.map(({ name }) => {
	const [one, two] = ["before", "after"].map((when) => found[when]!.looks.find((look) => look.name === name));
	return { name, sameHtml: one !== undefined && one.html === two?.html, heights: [one?.height, two?.height] };
});
const report = { same, times: { before: found.before!.times, after: found.after!.times }, tabsClosed: found.before!.closed && found.after!.closed };
writeFileSync(join(import.meta.dir, "web-look.json"), `${JSON.stringify(report, null, "\t")}\n`);
console.log(JSON.stringify(report));
process.exit(failed === 0 && report.tabsClosed && same.every((look) => look.sameHtml) ? 0 : 1);
