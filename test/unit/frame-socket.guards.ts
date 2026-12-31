import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type * as Frames from "../../src/omo/frame-socket.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export function serverFrame(opcode: number, payload: Uint8Array | string, options: { fin?: boolean; rsv?: number; masked?: boolean } = {}): Uint8Array {
	const body = typeof payload === "string" ? new TextEncoder().encode(payload) : payload;
	const length = body.length;
	const extra = length < 126 ? 0 : length <= 0xffff ? 2 : 8;
	const frame = new Uint8Array(2 + extra + body.length);
	frame[0] = ((options.fin ?? true) ? 0x80 : 0) | ((options.rsv ?? 0) << 4) | opcode;
	frame[1] = (options.masked ? 0x80 : 0) | (extra === 0 ? length : extra === 2 ? 126 : 127);
	if (extra === 2) new DataView(frame.buffer).setUint16(2, length);
	if (extra === 8) new DataView(frame.buffer).setBigUint64(2, BigInt(length));
	frame.set(body, 2 + extra);
	return frame;
}

function unmask(frame: Uint8Array): { opcode: number; fin: boolean; payload: Uint8Array } {
	let length = frame[1]! & 0x7f;
	let at = 2;
	if (length === 126) { length = new DataView(frame.buffer, frame.byteOffset).getUint16(2); at = 4; }
	else if (length === 127) { length = Number(new DataView(frame.buffer, frame.byteOffset).getBigUint64(2)); at = 10; }
	ok((frame[1]! & 0x80) !== 0, "client frames are masked");
	const mask = frame.subarray(at, at + 4);
	const payload = frame.subarray(at + 4, at + 4 + length).map((byte, i) => byte ^ mask[i & 3]!);
	strictEqual(frame.length, at + 4 + length);
	return { opcode: frame[0]! & 0x0f, fin: (frame[0]! & 0x80) !== 0, payload };
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) { out.set(part, at); at += part.length; }
	return out;
}

type Scripted = { url: string; received: Uint8Array[]; bytes: (count: number) => Promise<void>; stop: () => void };

function scriptedServer(stream: Uint8Array, chunk: number, status = "101 Switching Protocols", head?: (accept: string) => string): Scripted {
	const received: Uint8Array[] = [];
	const waiters: { count: number; resolve: () => void }[] = [];
	const total = () => received.reduce((sum, part) => sum + part.length, 0);
	const wake = () => { for (const waiter of [...waiters]) if (total() >= waiter.count) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(); } };
	let handshaken = false;
	const server = Bun.listen({
		hostname: "127.0.0.1",
		port: 0,
		socket: {
			data(socket, data) {
				if (handshaken) { received.push(new Uint8Array(data)); wake(); return; }
				const text = Buffer.from(data).toString("latin1");
				const key = /sec-websocket-key: *([^\r\n]+)/i.exec(text)?.[1]?.trim() ?? "";
				const accept = createHash("sha1").update(`${key}${GUID}`).digest("base64");
				handshaken = true;
				socket.write(head ? head(accept) : `HTTP/1.1 ${status}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
				let at = 0;
				const pump = () => {
					if (at >= stream.length) return;
					socket.write(stream.subarray(at, at + chunk));
					at += chunk;
					setTimeout(pump, 0);
				};
				pump();
			},
		},
	});
	const bytes = (count: number) => new Promise<void>((resolve) => { waiters.push({ count, resolve }); wake(); });
	return { url: `ws://127.0.0.1:${server.port}/`, received, bytes, stop: () => server.stop(true) };
}

async function within<T>(promise: Promise<T>, label: string, ms = 5_000): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout: ${label}`)), ms); });
	try { return await Promise.race([promise, timeout]); } finally { clearTimeout(timer); }
}

const BASE_GUARDS: readonly Guard<typeof Frames>[] = [{
	name: "the-write-queue-keeps-unwritten-bytes-in-order-until-flushed",
	run: ({ WriteQueue }) => {
		const writes: string[] = [];
		let budget: number[] = [];
		const sink = { write: (bytes: Uint8Array) => {
			// Bug 990: a queue that keeps what it has written would fill this list without end.
			ok(writes.length < 100, "the queue wrote without end");
			const n = budget.shift() ?? bytes.length;
			writes.push(new TextDecoder().decode(bytes.subarray(0, Math.max(0, n))));
			return n;
		} };
		const enc = (text: string) => new TextEncoder().encode(text);
		const queue = new WriteQueue();
		budget = [3];
		queue.write(sink, enc("abcdef"));
		strictEqual(queue.size, 1);
		queue.write(sink, enc("gh"));
		deepStrictEqual(writes, ["abc"]);
		budget = [0, -1, 2, 1];
		queue.flush(sink);
		queue.flush(sink);
		strictEqual(queue.size, 2);
		queue.flush(sink);
		strictEqual(queue.size, 2);
		deepStrictEqual(writes.join("|"), "abc|||de");
		queue.flush(sink);
		strictEqual(queue.size, 0);
		deepStrictEqual(writes.join("|"), "abc|||de|f|gh");
		const empty = new WriteQueue();
		budget = [-1];
		empty.write(sink, enc("xy"));
		budget = [0];
		empty.flush(sink);
		budget = [];
		empty.flush(sink);
		deepStrictEqual(writes.slice(-3), ["", "", "xy"]);
		strictEqual(empty.size, 0);
	},
}, {
	name: "handshake-head-waits-splits-and-limits-at-the-exact-boundary",
	run: ({ handshakeHead, HANDSHAKE_LIMIT }) => {
		const pad = (size: number) => "h".repeat(size);
		deepStrictEqual(handshakeHead(pad(HANDSHAKE_LIMIT)), { kind: "need" });
		deepStrictEqual(handshakeHead(pad(HANDSHAKE_LIMIT + 1)), { kind: "too_large" });
		deepStrictEqual(handshakeHead(`${pad(HANDSHAKE_LIMIT)}\r\n\r\nrest`), { kind: "head", head: pad(HANDSHAKE_LIMIT), rest: "rest" });
		deepStrictEqual(handshakeHead(`${pad(HANDSHAKE_LIMIT + 1)}\r\n\r\n`), { kind: "too_large" });
		deepStrictEqual(handshakeHead(`\r\n\r\n${pad(HANDSHAKE_LIMIT + 10)}`), { kind: "head", head: "", rest: pad(HANDSHAKE_LIMIT + 10) });
		deepStrictEqual(handshakeHead("HTTP/1.1 101 OK\r\nA: b\r\n\r\n\x81\x00"), { kind: "head", head: "HTTP/1.1 101 OK\r\nA: b", rest: "\x81\x00" });
	},
}, {
	name: "accept-key-matches-the-rfc-6455-example",
	run: ({ acceptFor }) => strictEqual(acceptFor("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="),
}, {
	name: "client-frames-use-each-length-form-and-mask-the-payload",
	run: ({ encodeFrame }) => {
		const mask = new Uint8Array([1, 2, 3, 250]);
		for (const length of [0, 5, 125, 126, 65_535, 65_536]) {
			const payload = new Uint8Array(length).map((_, i) => i % 251);
			const frame = encodeFrame(1, payload, mask);
			strictEqual(frame[1]! & 0x7f, length < 126 ? length : length <= 0xffff ? 126 : 127);
			const decoded = unmask(frame);
			strictEqual(decoded.opcode, 1);
			ok(decoded.fin);
			deepStrictEqual(decoded.payload, payload);
		}
		strictEqual(encodeFrame(8, new Uint8Array(0), mask)[0], 0x88);
		throws(() => encodeFrame(1, new Uint8Array(0), new Uint8Array(5)), /frame_mask_length/);
		throws(() => encodeFrame(1, new Uint8Array(1), new Uint8Array(3)), /frame_mask_length/);
	},
}, {
	name: "server-frames-parse-each-length-form-and-report-the-exact-bytes-still-needed",
	run: ({ parseFrame }) => {
		for (const length of [3, 125, 126, 65_535, 65_536]) {
			const frame = serverFrame(1, new Uint8Array(length).fill(97));
			const whole = parseFrame(concat([frame, serverFrame(9, "")]));
			strictEqual(whole.kind, "frame");
			if (whole.kind !== "frame") return;
			strictEqual(whole.used, frame.length);
			strictEqual(whole.frame.payload.length, length);
			strictEqual(whole.frame.opcode, 1);
			ok(whole.frame.fin);
			deepStrictEqual(parseFrame(frame.subarray(0, frame.length - 1)), { kind: "need", bytes: frame.length });
		}
		deepStrictEqual(parseFrame(new Uint8Array([0x81])), { kind: "need", bytes: 2 });
		deepStrictEqual(parseFrame(new Uint8Array([0xf1])), { kind: "need", bytes: 2 });
		deepStrictEqual(parseFrame(new Uint8Array(0)), { kind: "need", bytes: 2 });
		deepStrictEqual(parseFrame(serverFrame(1, new Uint8Array(126)).subarray(0, 4)), { kind: "need", bytes: 130 });
		deepStrictEqual(parseFrame(serverFrame(1, new Uint8Array(65_536)).subarray(0, 10)), { kind: "need", bytes: 65_546 });
		deepStrictEqual(parseFrame(new Uint8Array([0x81, 126, 1])), { kind: "need", bytes: 4 });
		deepStrictEqual(parseFrame(new Uint8Array([0x81, 127, 0, 0, 0])), { kind: "need", bytes: 10 });
		const partial = parseFrame(serverFrame(1, "abc", { fin: false }));
		strictEqual(partial.kind === "frame" && partial.frame.fin, false);
	},
}, {
	name: "invalid-server-frames-are-protocol-errors",
	run: ({ parseFrame, MAX_MESSAGE_BYTES }) => {
		const code = (bytes: Uint8Array) => { const result = parseFrame(bytes); return result.kind === "error" ? `${result.code}:${result.reason}` : result.kind; };
		strictEqual(code(serverFrame(1, "x", { rsv: 4 })), "1002:reserved_bits_set");
		strictEqual(code(serverFrame(1, "x", { rsv: 1 })), "1002:reserved_bits_set");
		strictEqual(code(serverFrame(1, "x", { masked: true })), "1002:masked_server_frame");
		strictEqual(code(serverFrame(3, "x")), "1002:unknown_opcode");
		strictEqual(code(serverFrame(9, "p", { fin: false })), "1002:invalid_control_frame");
		strictEqual(code(serverFrame(9, new Uint8Array(126))), "1002:invalid_control_frame");
		strictEqual(code(serverFrame(9, new Uint8Array(125))), "frame");
		strictEqual(code(serverFrame(8, "x", { fin: false })), "1002:invalid_control_frame");
		strictEqual(code(serverFrame(8, new Uint8Array(126))), "1002:invalid_control_frame");
		strictEqual(code(serverFrame(2, new Uint8Array(126), { fin: false })), "frame");
		const huge = new Uint8Array(10);
		huge[0] = 0x81; huge[1] = 127;
		new DataView(huge.buffer).setBigUint64(2, BigInt(MAX_MESSAGE_BYTES + 1));
		strictEqual(code(huge), "1009:message_too_big");
		new DataView(huge.buffer).setBigUint64(2, BigInt(MAX_MESSAGE_BYTES));
		strictEqual(code(huge), "need");
	},
}, {
	name: "byte-by-byte-stream-delivers-whole-ordered-messages-answers-pings-and-closes-cleanly",
	run: async ({ FrameSocket }) => {
		const big = "가".repeat(70_000);
		const stream = concat([
			serverFrame(1, "first"),
			serverFrame(9, "ping!"),
			serverFrame(1, "frag", { fin: false }),
			serverFrame(0, "men", { fin: false }),
			serverFrame(0, "ted"),
			serverFrame(1, big),
			serverFrame(10, "pong"),
			serverFrame(1, "last"),
			serverFrame(8, concat([new Uint8Array([0x03, 0xe9]), new TextEncoder().encode("bye")])),
		]);
		const server = scriptedServer(stream, 1_000);
		try {
			const socket = new FrameSocket(server.url);
			const messages: string[] = [];
			let opened = 0;
			socket.onopen = () => { opened += 1; };
			socket.onmessage = (event) => messages.push(event.data);
			const closed = new Promise<Frames.FrameSocketClose>((resolve) => { socket.onclose = resolve; });
			deepStrictEqual(await within(closed, "scripted close", 20_000), { code: 1001, reason: "bye", wasClean: true });
			strictEqual(opened, 1);
			deepStrictEqual(messages, ["first", "fragmented", big, "last"]);
			strictEqual(socket.readyState, 3);
			await within(server.bytes(11 + 2 + 4 + 2), "pong and close reply bytes");
			const sent = concat(server.received);
			const pong = unmask(sent.subarray(0, 2 + 4 + 5));
			strictEqual(pong.opcode, 10);
			strictEqual(new TextDecoder().decode(pong.payload), "ping!");
			const closeReply = unmask(sent.subarray(11));
			strictEqual(closeReply.opcode, 8);
			deepStrictEqual([...closeReply.payload], [0x03, 0xe9]);
		} finally {
			server.stop();
		}
	},
}, {
	name: "a-bad-frame-or-a-refused-handshake-fails-without-messages",
	run: async ({ FrameSocket }) => {
		const bad = scriptedServer(concat([serverFrame(1, "ok"), serverFrame(1, "x", { rsv: 2 }), serverFrame(1, "never")]), 64);
		try {
			const socket = new FrameSocket(bad.url);
			const messages: string[] = [];
			const errors: string[] = [];
			socket.onmessage = (event) => messages.push(event.data);
			socket.onerror = (event) => errors.push(event.message ?? "");
			const closed = new Promise<Frames.FrameSocketClose>((resolve) => { socket.onclose = resolve; });
			deepStrictEqual(await within(closed, "protocol close"), { code: 1002, reason: "reserved_bits_set", wasClean: false });
			deepStrictEqual(messages, ["ok"]);
			deepStrictEqual(errors, ["frame_socket_protocol_error:reserved_bits_set"]);
		} finally {
			bad.stop();
		}
		const refused = scriptedServer(new Uint8Array(0), 1, "401 Unauthorized");
		try {
			const socket = new FrameSocket(refused.url);
			let opened = false;
			socket.onopen = () => { opened = true; };
			const closed = new Promise<Frames.FrameSocketClose>((resolve) => { socket.onclose = resolve; });
			const result = await within(closed, "refused close");
			strictEqual(result.code, 1006);
			strictEqual(result.wasClean, false);
			ok(result.reason.startsWith("handshake_status:HTTP/1.1 401"));
			strictEqual(opened, false);
		} finally {
			refused.stop();
		}
	},
}, {
	name: "a-bun-websocket-server-receives-headers-and-echoes-large-and-small-text-in-order",
	run: async ({ FrameSocket }) => {
		let authorization: string | null = null;
		let connection: string | null = null;
		const server = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch(req, srv) {
				authorization = req.headers.get("authorization");
				connection = req.headers.get("x-zgw-connection-id");
				return srv.upgrade(req) ? undefined : new Response("no", { status: 400 });
			},
			websocket: { message(ws, message) { ws.send(`echo:${typeof message}:${String(message)}`); } },
		});
		try {
			const token = crypto.randomUUID();
			const socket = new FrameSocket(`ws://127.0.0.1:${server.port}`, { Authorization: `Bearer ${token}`, "x-zgw-connection-id": "c1" });
			const payloads = ["a", "한글 ".repeat(40_000), "b".repeat(70_000), "z"];
			const replies: string[] = [];
			const done = Promise.withResolvers<void>();
			socket.onopen = () => { for (const payload of payloads) socket.send(payload); };
			socket.onmessage = (event) => { replies.push(event.data); if (replies.length === payloads.length) done.resolve(); };
			await within(done.promise, "echo replies");
			deepStrictEqual(replies, payloads.map((payload) => `echo:string:${payload}`));
			strictEqual(authorization, `Bearer ${token}`);
			strictEqual(connection, "c1");
			const closed = new Promise<Frames.FrameSocketClose>((resolve) => { socket.onclose = resolve; });
			socket.close();
			const result = await within(closed, "client close");
			strictEqual(result.code, 1000);
			strictEqual(result.wasClean, true);
		} finally {
			server.stop(true);
		}
	},
}];

async function closeOf(FrameSocket: typeof Frames.FrameSocket, stream: Uint8Array, chunk: number, options: { head?: (accept: string) => string; maxBytes?: number; sentBytes?: number; opened?: boolean[] } = {}): Promise<{ close: Frames.FrameSocketClose; messages: string[]; sent: Uint8Array }> {
	const server = scriptedServer(stream, chunk, undefined, options.head);
	try {
		const socket = new FrameSocket(server.url, {}, options.maxBytes);
		socket.onopen = () => options.opened?.push(true);
		const messages: string[] = [];
		socket.onmessage = (event) => messages.push(event.data);
		const close = await within(new Promise<Frames.FrameSocketClose>((resolve) => { socket.onclose = resolve; }), "edge close");
		if (options.sentBytes) await within(server.bytes(options.sentBytes), "client reply bytes");
		return { close, messages, sent: concat(server.received) };
	} finally {
		server.stop();
	}
}

const EDGE_GUARDS: readonly Guard<typeof Frames>[] = [{
	name: "stray-or-interrupted-continuations-fail-with-1002",
	run: async ({ FrameSocket }) => {
		const stray = await closeOf(FrameSocket, concat([serverFrame(1, "a"), serverFrame(0, "b")]), 64);
		deepStrictEqual([stray.close, stray.messages], [{ code: 1002, reason: "unexpected_continuation", wasClean: false }, ["a"]]);
		const interrupted = await closeOf(FrameSocket, concat([serverFrame(1, "a", { fin: false }), serverFrame(1, "b")]), 64);
		deepStrictEqual([interrupted.close, interrupted.messages], [{ code: 1002, reason: "unexpected_continuation", wasClean: false }, []]);
	},
}, {
	name: "a-close-without-a-status-reports-1005-and-replies-1000",
	run: async ({ FrameSocket }) => {
		const result = await closeOf(FrameSocket, concat([serverFrame(1, "a"), serverFrame(8, "")]), 64, { sentBytes: 2 + 4 + 2 });
		deepStrictEqual([result.close, result.messages], [{ code: 1005, reason: "", wasClean: true }, ["a"]]);
		const reply = unmask(result.sent);
		strictEqual(reply.opcode, 8);
		deepStrictEqual([...reply.payload], [0x03, 0xe8]);
	},
}, {
	name: "a-final-two-byte-frame-arriving-alone-is-delivered",
	run: async ({ FrameSocket }) => {
		const server = scriptedServer(concat([serverFrame(1, "abc"), serverFrame(1, "")]), 5);
		try {
			const socket = new FrameSocket(server.url);
			const messages: string[] = [];
			const both = Promise.withResolvers<void>();
			socket.onmessage = (event) => { messages.push(event.data); if (messages.length === 2) both.resolve(); };
			await within(both.promise, "empty final frame", 2_000);
			deepStrictEqual(messages, ["abc", ""]);
			socket.close();
		} finally {
			server.stop();
		}
	},
}, {
	name: "an-unterminated-handshake-over-16-kib-fails-with-1006",
	run: async ({ FrameSocket }) => {
		const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data(socket) { socket.write(`HTTP/1.1 101 Switching Protocols\r\nX-Pad: ${"p".repeat(20_000)}`); } } });
		try {
			const socket = new FrameSocket(`ws://127.0.0.1:${server.port}/`);
			const close = await within(new Promise<Frames.FrameSocketClose>((resolve) => { socket.onclose = resolve; }), "handshake limit");
			deepStrictEqual(close, { code: 1006, reason: "handshake_too_large", wasClean: false });
		} finally {
			server.stop(true);
		}
	},
}];

const okHead = (accept: string, pad = "") => `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}${pad}\r\n\r\n`;

const LIMIT_GUARDS: readonly Guard<typeof Frames>[] = [{
	name: "an-empty-ping-gets-an-empty-masked-pong",
	run: async ({ FrameSocket }) => {
		const result = await closeOf(FrameSocket, concat([serverFrame(9, ""), serverFrame(8, new Uint8Array([3, 232]))]), 64, { sentBytes: 6 + 8 });
		strictEqual(result.close.code, 1000);
		const pong = unmask(result.sent.subarray(0, 6));
		deepStrictEqual([pong.opcode, pong.fin, pong.payload.length], [10, true, 0]);
	},
}, {
	name: "handshake-accept-mismatch-and-empty-status-fail-before-open",
	run: async ({ FrameSocket }) => {
		const opened: boolean[] = [];
		const wrong = await closeOf(FrameSocket, serverFrame(1, "x"), 64, { head: () => okHead("AAAAAAAAAAAAAAAAAAAAAAAAAAA="), opened });
		deepStrictEqual([wrong.close, wrong.messages, opened], [{ code: 1006, reason: "handshake_accept_mismatch", wasClean: false }, [], []]);
		const empty = await closeOf(FrameSocket, serverFrame(1, "x"), 64, { head: () => "\r\n\r\n", opened });
		deepStrictEqual([empty.close, empty.messages, opened], [{ code: 1006, reason: "handshake_status:", wasClean: false }, [], []]);
	},
}, {
	name: "a-handshake-head-at-the-limit-opens-and-one-byte-more-fails",
	run: async ({ FrameSocket, HANDSHAKE_LIMIT }) => {
		const padFor = (accept: string, size: number) => {
			const base = okHead(accept, "\r\nX-Pad: ").length - 4;
			return `\r\nX-Pad: ${"p".repeat(size - base)}`;
		};
		const atLimit = scriptedServer(serverFrame(1, "fits"), 64, undefined, (accept) => okHead(accept, padFor(accept, HANDSHAKE_LIMIT)));
		try {
			const socket = new FrameSocket(atLimit.url);
			const message = await within(new Promise<string>((resolve) => { socket.onmessage = (event) => resolve(event.data); }), "limit message");
			strictEqual(message, "fits");
			socket.close();
		} finally {
			atLimit.stop();
		}
		const over = await closeOf(FrameSocket, serverFrame(1, "x"), 64, { head: (accept) => okHead(accept, padFor(accept, HANDSHAKE_LIMIT + 1)) });
		deepStrictEqual(over.close, { code: 1006, reason: "handshake_too_large", wasClean: false });
	},
}, {
	name: "messages-and-fragment-totals-over-the-limit-fail-with-1009",
	run: async ({ FrameSocket, parseFrame }) => {
		strictEqual(parseFrame(serverFrame(1, "0123456789"), 10).kind, "frame");
		deepStrictEqual(parseFrame(serverFrame(1, "0123456789a"), 10), { kind: "error", code: 1009, reason: "message_too_big" });
		const fits = await closeOf(FrameSocket, concat([serverFrame(1, "01234", { fin: false }), serverFrame(0, "56789"), serverFrame(8, new Uint8Array([3, 232]))]), 64, { maxBytes: 10 });
		deepStrictEqual([fits.close.code, fits.messages], [1000, ["0123456789"]]);
		const over = await closeOf(FrameSocket, concat([serverFrame(1, "012345", { fin: false }), serverFrame(0, "67890"), serverFrame(1, "never")]), 64, { maxBytes: 10 });
		deepStrictEqual([over.close, over.messages], [{ code: 1009, reason: "message_too_big", wasClean: false }, []]);
	},
}];

const LIFECYCLE_GUARDS: readonly Guard<typeof Frames>[] = [{
	name: "close-before-open-and-a-refused-connection-close-once-with-1006",
	run: async ({ FrameSocket }) => {
		const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no")), websocket: { message() {} } });
		try {
			const early = new FrameSocket(`ws://127.0.0.1:${server.port}`);
			const events: string[] = [];
			early.onopen = () => events.push("open");
			early.onclose = (event) => events.push(`close:${event.code}:${event.wasClean}`);
			throws(() => early.send("too soon"), /frame_socket_not_open/);
			early.close();
			strictEqual(early.readyState, 3);
			const later = new FrameSocket(`ws://127.0.0.1:${server.port}`);
			await within(new Promise<void>((resolve) => { later.onopen = resolve; }), "second socket open");
			later.close();
			deepStrictEqual(events, ["close:1006:false"]);
		} finally {
			server.stop(true);
		}
		const probe = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
		const port = probe.port;
		probe.stop(true);
		const refused = new FrameSocket(`ws://127.0.0.1:${port}`);
		const errors: number[] = [];
		refused.onerror = () => errors.push(1);
		const close = await within(new Promise<Frames.FrameSocketClose>((resolve) => { refused.onclose = resolve; }), "refused connect");
		deepStrictEqual([close.code, close.wasClean, errors.length], [1006, false, 1]);
		throws(() => new FrameSocket("ws://127.0.0.1:1/", { "X-Bad": "a\r\nInjected: 1" }), /frame_socket_invalid_header/);
		throws(() => new FrameSocket("wss://127.0.0.1:1/"), /frame_socket_unsupported_url/);
	},
}, {
	name: "an-8-mib-send-is-written-whole-through-partial-writes",
	run: async ({ FrameSocket }) => {
		const big = "x".repeat(8 * 1024 * 1024);
		const lengths: number[] = [];
		const done = Promise.withResolvers<void>();
		const server = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no")),
			websocket: { maxPayloadLength: 16 * 1024 * 1024, message(ws, message) { lengths.push(String(message).length); if (lengths.length === 2) ws.send("ok"); } },
		});
		try {
			const socket = new FrameSocket(`ws://127.0.0.1:${server.port}`);
			socket.onopen = () => { socket.send(big); socket.send("tail"); };
			socket.onmessage = () => done.resolve();
			await within(done.promise, "big send acknowledged", 20_000);
			deepStrictEqual(lengths, [big.length, 4]);
			socket.close();
		} finally {
			server.stop(true);
		}
	},
}, {
	name: "an-unanswered-close-finishes-after-the-close-wait",
	run: async ({ FrameSocket }) => {
		const server = scriptedServer(new Uint8Array(0), 1);
		try {
			const socket = new FrameSocket(server.url);
			await within(new Promise<void>((resolve) => { socket.onopen = resolve; }), "silent open");
			const started = performance.now();
			const closed = new Promise<Frames.FrameSocketClose>((resolve) => { socket.onclose = resolve; });
			socket.close(1000, "done");
			strictEqual(socket.readyState, 2);
			socket.close(1001, "again");
			throws(() => socket.send("late"), /frame_socket_not_open/);
			const result = await within(closed, "close wait", 5_000);
			const waited = performance.now() - started;
			deepStrictEqual([result.code, result.wasClean], [1006, false]);
			ok(waited >= 900 && waited < 3_000, `waited ${waited}`);
			await within(server.bytes(2 + 4 + 2 + 4), "close frame bytes");
			strictEqual(concat(server.received).length, 2 + 4 + 2 + 4);
			const frame = unmask(concat(server.received));
			deepStrictEqual([frame.opcode, [...frame.payload.subarray(0, 2)], new TextDecoder().decode(frame.payload.subarray(2))], [8, [3, 232], "done"]);
		} finally {
			server.stop();
		}
	},
}];

export const GUARDS: readonly Guard<typeof Frames>[] = [...BASE_GUARDS, ...EDGE_GUARDS, ...LIMIT_GUARDS, ...LIFECYCLE_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/omo/frame-socket.ts", anchor: "export function encodeFrame(", lines: 18 },
	{ file: "src/omo/frame-socket.ts", anchor: "export function handshakeHead(", lines: 6 },
	{ file: "src/omo/frame-socket.ts", anchor: "export class WriteQueue {", lines: 26 },
	{ file: "src/omo/frame-socket.ts", anchor: "export function parseFrame(", lines: 29 },
	{ file: "src/omo/frame-socket.ts", anchor: "\tprivate receive(chunk: Uint8Array): void {", lines: 57 },
	{ file: "src/omo/frame-socket.ts", anchor: "\tprivate handle(frame: ParsedFrame): void {", lines: 42 },
	{ file: "src/omo/frame-socket.ts", anchor: "\tsend(text: string): void {", lines: 52 },
];

export const load = async (_src: string, root: string): Promise<typeof Frames> =>
	await import(join(root, "src/omo/frame-socket.ts"));
