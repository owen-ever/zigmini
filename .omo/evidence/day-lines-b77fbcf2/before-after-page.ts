// Work b77fbcf2: puts pictures beside each other on one page, for the operator to look at.
//   bun before-after-page.ts <folder with the pictures> <name of the result without .jpg> <title>=<picture>[@<width>] ...
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, name, ...cells] = process.argv.slice(2) as [string, string, ...string[]];
const parts = cells.map((cell) => { const [, title, picture, width] = /^(.*)=([^@]+)(?:@(\d+))?$/.exec(cell)!; return { title: title!, picture: picture!, width: Number(width ?? 700) }; });
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:24px;display:flex;gap:24px;align-items:flex-start;background:#e9e9ee;font:600 20px -apple-system,sans-serif;color:#1f2128;width:max-content}figure{margin:0}figcaption{margin:0 0 10px}img{display:block;border-radius:12px;box-shadow:0 2px 12px #0003}</style>${parts.map(({ title, picture, width }) => `<figure><figcaption>${title}</figcaption><img src="/${picture}" width="${width}"></figure>`).join("")}`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
	const path = new URL(req.url).pathname.slice(1);
	if (req.method === "POST") { writeFileSync(join(dir, `${name}.png`), Buffer.from(await req.text(), "base64")); return new Response(); }
	if (path === "favicon.ico") return new Response(null, { status: 204 });
	return path === "" ? new Response(html, { headers: { "content-type": "text/html" } }) : new Response(Bun.file(join(dir, path)));
} });
const source = `const t1 = await openTab("http://127.0.0.1:${server.port}/"); try { const size = await t1.evaluate("Promise.all([...document.images].map((i) => i.decode())).then(() => [document.body.scrollWidth, document.body.scrollHeight])"); await t1.setViewportSize({ width: Math.ceil(size[0]), height: Math.ceil(size[1]) }); const shot = Buffer.from(await t1.screenshot({ type: "png" })).toString("base64"); await t1.evaluate('fetch("/done", { method: "POST", body: "' + shot + '" }).then(() => 1)'); console.log("PAGE " + size.join("x")); } catch (e) { console.log("PAGE_FAILED " + e.message); } finally { await t1.setViewportSize({ width: 1440, height: 900 }).catch(() => {}); await closeTab(t1); console.log("PAGE_TAB_CLOSED"); }\n`;
const aside = Bun.spawn([join(process.env.HOME!, ".local/bin/aside"), "repl"], { stdin: new Blob([source]), stdout: "pipe", stderr: "ignore" });
for (const line of (await new Response(aside.stdout).text()).split("\n")) if (line.includes("PAGE")) console.log(line.slice(line.indexOf("PAGE")));
await aside.exited;
void server.stop(true);
