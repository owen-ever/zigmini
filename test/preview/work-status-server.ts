// Design preview of the web 작업 상태 region without a gateway, OMO or bridge: serves web/ with the page's boot script
// swapped for a demo that feeds fake work-status data and offers buttons for every state and signal.
// Run: bun test/preview/work-status-server.ts [port]   (127.0.0.1 only; default port 5191)
import { join, normalize } from "node:path";

const root = normalize(join(import.meta.dir, "..", ".."));
const webDir = join(root, "web");
const previewDir = import.meta.dir;
const port = Number(process.argv[2] ?? 5191);

async function fileFrom(dir: string, rel: string): Promise<Response> {
	const full = normalize(join(dir, rel));
	const file = Bun.file(full);
	if (!full.startsWith(dir) || !(await file.exists())) return new Response("not found", { status: 404 });
	return new Response(file, { headers: { "cache-control": "no-store" } });
}

async function page(): Promise<Response> {
	const html = (await Bun.file(join(webDir, "index.html")).text())
		.replace(/<script src="\/vendor\/(ort|vad)[^"]*"><\/script>\n/g, "")
		.replace('<script src="/boot.js" type="module"></script>', '<link rel="stylesheet" href="/__preview/work-status-demo.css">\n<script src="/__preview/work-status-demo.js" type="module"></script>');
	return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

const server = Bun.serve({
	hostname: "127.0.0.1",
	port,
	async fetch(req) {
		const { pathname } = new URL(req.url);
		if (pathname === "/") return page();
		return pathname.startsWith("/__preview/") ? fileFrom(previewDir, pathname.slice("/__preview/".length)) : fileFrom(webDir, pathname.slice(1));
	},
});
console.log(`work-status preview: http://${server.hostname}:${server.port}/ (pid ${process.pid})`);
