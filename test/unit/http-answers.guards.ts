import { ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { within } from "../contract/harness.ts";

// Mutation guards for bug 456: a listener does not cut a request it is still answering, and its idle limit applies again
// after the answer. Nothing waits a fixed time: the slow handler answers when the server has closed an idle connection
// that was opened after the slow request, so the slow request is then past the limit too.
// They take the module as a parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly answers: typeof import("../../src/http-answers.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/http-answers.ts", anchor: "function hasBody(req: Request): boolean {" },
	{ file: "src/http-answers.ts", anchor: "async fetch(req: Request, srv: Server<Data>)" },
];

/** Bun looks at its connections every 4 s, so a 1 s limit closes an idle one within about 8 s. */
const IDLE_SECONDS = 1;
const CLOSE_LIMIT_MS = 10_000;

export interface RawConnection {
	/** What the server sent so far. */
	readonly text: () => string;
	readonly closed: Promise<void>;
	readonly isClosed: () => boolean;
	end(): void;
}

/** Sends the bytes on a connection of its own and leaves it open: only the server ends it. */
export async function rawConnection(port: number, bytes: string): Promise<RawConnection> {
	const closed = Promise.withResolvers<void>();
	let text = "";
	let done = false;
	const socket = await Bun.connect({ hostname: "127.0.0.1", port, socket: {
		data(_socket, chunk) { text += chunk.toString(); },
		close() { done = true; closed.resolve(); },
	} });
	socket.write(bytes);
	return { text: () => text, closed: closed.promise, isClosed: () => done, end: () => { socket.end(); } };
}

const get = (path: string, headers = "") => `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\n${headers}\r\n`;
export const UPGRADE = "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n";

interface Seen {
	readonly slow: string;
	readonly stream: string;
	/** Whether the server closed the connection by itself. */
	readonly closed: Readonly<Record<"slow" | "fast" | "stream" | "thrown" | "chunkedBody" | "lengthBody", boolean>>;
	readonly thrown: string;
	readonly socketOpen: boolean;
	readonly socket: string;
}

async function look(m: Modules): Promise<Seen> {
	const release = Promise.withResolvers<void>();
	const slowEntered = Promise.withResolvers<void>();
	const server = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		...m.answers.httpAnswers<undefined>(async (req, srv) => {
			switch (new URL(req.url).pathname) {
				case "/slow": slowEntered.resolve(); await release.promise; return new Response("slow answer");
				case "/throw": await Promise.resolve(); throw new Error("handler failed");
				case "/body": return new Response(await req.text());
				case "/ws": return srv.upgrade(req, { data: undefined }) ? undefined : new Response("no upgrade", { status: 400 });
				case "/stream": return new Response(new ReadableStream<Uint8Array>({ async start(controller) {
					for (const part of ["first ", "second ", "last"]) {
						controller.enqueue(new TextEncoder().encode(part));
						await new Promise<void>((resolve) => { setImmediate(resolve); });
					}
					controller.close();
				} }));
				default: return new Response("ok");
			}
		}, IDLE_SECONDS),
		error: () => new Response("handler error", { status: 500 }),
		websocket: { message() {}, sendPings: false },
	});
	const port = server.port as number;
	const open: RawConnection[] = [];
	const connect = async (bytes: string) => { const connection = await rawConnection(port, bytes); open.push(connection); return connection; };
	const closes = (connection: RawConnection) => within(connection.closed, "idle connection close", CLOSE_LIMIT_MS).then(() => true, () => false);
	try {
		const slow = await connect(get("/slow"));
		await within(slowEntered.promise, "slow request", 5_000);
		const socket = await connect(get("/ws", UPGRADE));
		const thrown = await connect(get("/throw"));
		const chunkedBody = await connect("POST /body HTTP/1.1\r\nHost: 127.0.0.1\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhel");
		const lengthBody = await connect("POST /body HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 1\r\n\r\n");
		const fast = await connect(get("/fast"));
		const [fastClosed, thrownClosed, chunkedClosed, lengthClosed] = await Promise.all([fast, thrown, chunkedBody, lengthBody].map(closes));
		const socketOpen = !socket.isClosed();
		// Bug 851: with this limit Bun closes a connection at its next look, also between two parts of an answer. It has just looked, so the
		// answer has the 4 s until then.
		const stream = await connect(get("/stream"));
		release.resolve();
		const [slowClosed, streamClosed] = await Promise.all([slow, stream].map(closes));
		return { slow: slow.text(), stream: stream.text(), thrown: thrown.text(), socket: socket.text(), socketOpen,
			closed: { slow: slowClosed!, fast: fastClosed!, stream: streamClosed!, thrown: thrownClosed!, chunkedBody: chunkedClosed!, lengthBody: lengthClosed! } };
	} finally {
		release.resolve();
		for (const connection of open) connection.end();
		await server.stop(true);
	}
}

/** One server run serves every guard of a module copy: each guard reads its own part of it. */
const runs = new WeakMap<Modules["answers"], Promise<Seen>>();
function seen(m: Modules): Promise<Seen> {
	const run = runs.get(m.answers) ?? look(m);
	runs.set(m.answers, run);
	return run;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-get-answered-after-the-idle-limit-gets-its-answer", run: async (m) => {
		const { slow } = await seen(m);
		ok(slow.startsWith("HTTP/1.1 200 ") && slow.endsWith("slow answer"), `the slow request got: ${JSON.stringify(slow)}`);
	} },
	{ name: "an-idle-connection-is-closed-after-its-answer", run: async (m) => {
		const { closed } = await seen(m);
		strictEqual(closed.fast, true, "after a quick answer");
		strictEqual(closed.slow, true, "after a slow answer");
	} },
	{ name: "a-handler-that-throws-restores-the-idle-limit", run: async (m) => {
		const { closed, thrown } = await seen(m);
		ok(thrown.startsWith("HTTP/1.1 500 "), thrown);
		strictEqual(closed.thrown, true);
	} },
	{ name: "a-body-that-stops-arriving-is-still-cut", run: async (m) => {
		const { closed } = await seen(m);
		strictEqual(closed.chunkedBody, true, "chunked");
		strictEqual(closed.lengthBody, true, "with a length");
	} },
	{ name: "a-streamed-answer-arrives-whole-and-its-connection-is-then-idle", run: async (m) => {
		const { stream, closed } = await seen(m);
		ok(/first [^]*second [^]*last/.test(stream) && stream.endsWith("0\r\n\r\n"), JSON.stringify(stream));
		strictEqual(closed.stream, true);
	} },
	{ name: "a-web-socket-is-not-closed-by-the-http-idle-limit", run: async (m) => {
		const { socket, socketOpen } = await seen(m);
		ok(socket.startsWith("HTTP/1.1 101 "), socket);
		strictEqual(socketOpen, true);
	} },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ answers: await import(join(src, "http-answers.ts")) }) as Modules;
