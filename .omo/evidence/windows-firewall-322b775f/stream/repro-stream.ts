// Is a streamed answer cut when Bun looks at its connections in the middle of it? Four connections ask for one stream after the other.
import { join } from "node:path";
const { httpAnswers } = await import(join(import.meta.dir, "../../../src/http-answers.ts")) as typeof import("../../../src/http-answers.ts");

async function measure(idleSeconds: number, runMs: number): Promise<void> {
	const server = Bun.serve<undefined>({ hostname: "127.0.0.1", port: 0, websocket: { message() {} }, ...httpAnswers<undefined>(() => new Response(new ReadableStream<Uint8Array>({ async start(controller) {
		for (const part of ["first ", "second ", "last"]) {
			controller.enqueue(new TextEncoder().encode(part));
			await new Promise<void>((resolve) => { setImmediate(resolve); });
		}
		controller.close();
	} })), idleSeconds) });
	const started = performance.now();
	const cuts: { at: number; text: string }[] = [];
	let whole = 0, connections = 0;
	const chain = () => new Promise<void>((resolve) => {
		let text = "";
		const ask = "GET /stream HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
		connections++;
		void Bun.connect({ hostname: "127.0.0.1", port: server.port as number, socket: {
			open(socket) { socket.write(ask); },
			data(socket, chunk) {
				text += chunk.toString();
				if (!text.endsWith("0\r\n\r\n")) return;
				whole++;
				text = "";
				if (performance.now() - started < runMs) socket.write(ask); else socket.end();
			},
			close() { if (text !== "") cuts.push({ at: Math.round(performance.now() - started), text: text.slice(text.indexOf("\r\n\r\n") + 4) }); resolve(); },
		} });
	});
	await Promise.all(Array.from({ length: 4 }, async () => { while (performance.now() - started < runMs && connections < 200) await chain(); }));
	await server.stop(true);
	console.log(`limit ${idleSeconds} s: whole ${whole}, cut ${cuts.length}, connections ${connections}, at ms ${[...new Set(cuts.map((cut) => cut.at))].join(",")}, got ${JSON.stringify([...new Set(cuts.map((cut) => cut.text))])}`);
}
await measure(1, 17_000);
await measure(10, 17_000);
