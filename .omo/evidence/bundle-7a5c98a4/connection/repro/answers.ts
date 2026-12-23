// Bug 456: what a listener does with each kind of request, idleTimeout 2 s. Three variants of the same handler:
//   before      the listener as it was
//   always      srv.timeout(req, 0) for every request, idle limit restored after the answer (not used: see "stalled body")
//   httpAnswers src/http-answers.ts
// usage: bun answers.ts
import type { Server } from "bun";
import { httpAnswers } from "../../../../../src/http-answers.ts";

const IDLE = 2;
const LIMIT_MS = 20_000;
const big = `${process.env.TMPDIR}/answers-${process.pid}.bin`;
await Bun.write(big, new Uint8Array(64 * 1024 * 1024));
type Srv = Server<undefined>;
async function handler(req: Request, _srv: Srv): Promise<Response> {
	switch (new URL(req.url).pathname) {
		case "/slow": await Bun.sleep(9000); return new Response("slow answer");
		case "/throw": await Bun.sleep(10); throw new Error("x");
		case "/file": return new Response(Bun.file(big));
		case "/stalled-stream": return new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([97])); } }));
		case "/writing-stream": return new Response(new ReadableStream({ async start(controller) {
			for (let i = 0; i < 90; i++) { controller.enqueue(new Uint8Array([97])); await Bun.sleep(100); }
			controller.close();
		} }));
		case "/body": return new Response(await req.text());
		default: return new Response("ok");
	}
}
async function always(req: Request, srv: Srv): Promise<Response> {
	srv.timeout(req, 0);
	try { return await handler(req, srv); } finally { srv.timeout(req, IDLE); }
}
const VARIANTS = { before: { idleTimeout: IDLE, fetch: handler }, always: { idleTimeout: IDLE, fetch: always }, httpAnswers: httpAnswers<undefined>(handler, IDLE) };

async function raw(port: number, bytes: string, pauseMs = 0) {
	const closed = Promise.withResolvers<number>();
	const start = performance.now();
	let head = "", size = 0;
	const socket = await Bun.connect({ hostname: "127.0.0.1", port, socket: {
		data(s, chunk) {
			if (size === 0) { head = chunk.toString("latin1").split("\r\n")[0]!; if (pauseMs) { s.pause(); setTimeout(() => s.resume(), pauseMs); } }
			size += chunk.length;
		},
		close() { closed.resolve(Math.round(performance.now() - start)); } } });
	socket.write(bytes);
	const closedMs = await Promise.race([closed.promise, Bun.sleep(LIMIT_MS).then(() => `open after ${LIMIT_MS}`)]);
	socket.end();
	return { answer: head || "none", bytes: size, closedMs };
}
const get = (path: string) => `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`;
try {
	await Promise.all(Object.entries(VARIANTS).map(async ([variant, options]) => {
		const server = Bun.serve<undefined>({ hostname: "127.0.0.1", port: 0, ...options, error: () => new Response("error", { status: 500 }) });
		const port = server.port as number;
		await Promise.all(Object.entries({
			"slow GET (9 s)": raw(port, get("/slow")), "quick GET, then idle": raw(port, get("/")), "handler throws, then idle": raw(port, get("/throw")),
			"64 MiB file, reader pauses 3 s": raw(port, get("/file"), 3000), "64 MiB file, reader pauses 9 s": raw(port, get("/file"), 9000), "stream that stops": raw(port, get("/stalled-stream")),
			"stream that writes for 9 s": raw(port, get("/writing-stream")),
			"stalled body": raw(port, "POST /body HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100\r\n\r\npart"),
		}).map(async ([request, result]) => console.log(JSON.stringify({ variant, request, ...await result }))));
		server.stop(true);
	}));
} finally {
	await Bun.file(big).delete();
}
