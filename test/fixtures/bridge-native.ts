#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Socket } from "bun";

type WriteRecord = {
	readonly peer: number;
	readonly type: string;
	readonly id: unknown;
	readonly name: unknown;
	readonly bytes: number;
	writeCalls: number;
};
type PendingWrite = {
	readonly bytes: Uint8Array;
	readonly maxChunkBytes: number;
	readonly record: WriteRecord;
	readonly done: ReturnType<typeof Promise.withResolvers<void>>;
	offset: number;
};
type Peer = { readonly id: number; buffer: string; readonly out: PendingWrite[] };

const socketPath = process.env.ZGW_OMO_SOCKET;
const home = process.env.ZGW_HOME;
if (!socketPath || !home) throw new Error("fixture_environment_missing");
writeFileSync(join(home, "native-fixture.pid"), `${process.pid}\n`);

let nextId = 0;
const peers = new Map<number, Socket<Peer>>();
const commands: Record<string, unknown>[] = [];
const writes: WriteRecord[] = [];
const closed = new Map<number, ReturnType<typeof Promise.withResolvers<void>>>();
const sequences = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>();
const releases = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>();
const encoder = new TextEncoder();

function sequence(key: string): ReturnType<typeof Promise.withResolvers<void>> {
	const existing = sequences.get(key);
	if (existing) return existing;
	const created = Promise.withResolvers<void>();
	sequences.set(key, created);
	return created;
}

function release(key: string): ReturnType<typeof Promise.withResolvers<void>> {
	const existing = releases.get(key);
	if (existing) return existing;
	const created = Promise.withResolvers<void>();
	releases.set(key, created);
	return created;
}

function flush(socket: Socket<Peer>): void {
	while (socket.data.out.length > 0) {
		const pending = socket.data.out[0] as PendingWrite;
		const end = Math.min(pending.offset + pending.maxChunkBytes, pending.bytes.length);
		const chunk = pending.bytes.subarray(pending.offset, end);
		const written = Math.max(socket.write(chunk), 0);
		pending.record.writeCalls += 1;
		pending.offset += written;
		if (written < chunk.length) return;
		if (pending.offset === pending.bytes.length) {
			socket.data.out.shift();
			pending.done.resolve();
		}
	}
}

function send(
	socket: Socket<Peer>,
	value: Record<string, unknown>,
	maxChunkBytes = Number.POSITIVE_INFINITY,
): Promise<void> {
	const bytes = encoder.encode(`${JSON.stringify(value)}\n`);
	const record = {
		peer: socket.data.id,
		type: String(value.type),
		id: value.id,
		name: value.name,
		bytes: bytes.length,
		writeCalls: 0,
	};
	const done = Promise.withResolvers<void>();
	writes.push(record);
	socket.data.out.push({ bytes, maxChunkBytes, record, done, offset: 0 });
	flush(socket);
	return done.promise;
}

const listener = Bun.listen<Peer>({
	unix: socketPath,
	socket: {
		open(socket) {
			const id = ++nextId;
			socket.data = { id, buffer: "", out: [] };
			peers.set(id, socket);
			closed.set(id, Promise.withResolvers<void>());
		},
		data(socket, bytes) {
			socket.data.buffer += new TextDecoder().decode(bytes);
			let at = socket.data.buffer.indexOf("\n");
			while (at >= 0) {
				const line = socket.data.buffer.slice(0, at);
				socket.data.buffer = socket.data.buffer.slice(at + 1);
				const command: Record<string, unknown> = JSON.parse(line);
				commands.push({ ...command, peer: socket.data.id });
				if (command.type === "get_entries") {
					const entryCount = typeof command.fixtureEntryCount === "number" ? command.fixtureEntryCount : 0;
					const textBytes = typeof command.fixtureTextBytes === "number" ? command.fixtureTextBytes : 0;
					const preludeBytes = typeof command.fixturePreludeBytes === "number" ? command.fixturePreludeBytes : 0;
					const additionalEventBytes =
						typeof command.fixtureAdditionalEventBytes === "number" ? command.fixtureAdditionalEventBytes : 0;
					const additionalEventCount =
						typeof command.fixtureAdditionalEventCount === "number" ? command.fixtureAdditionalEventCount : 1;
					const sequenceId = typeof command.fixtureSequenceId === "string" ? command.fixtureSequenceId : undefined;
					const text = "h".repeat(textBytes);
					const entries = Array.from({ length: entryCount }, (_, index) => ({
						type: "message",
						id: `entry-${index}`,
						parentId: index === 0 ? null : `entry-${index - 1}`,
						timestamp: "2026-09-30T00:00:00.000Z",
						message: { role: "user", content: [{ type: "text", text }] },
					}));
					void (async () => {
						if (preludeBytes > 0) {
							await send(socket, {
								type: "extension_event",
								sessionId: "main-1",
								name: "fixture.frontend-prelude",
								data: { payload: "p".repeat(preludeBytes) },
							}, 64 * 1024);
							if (command.fixturePauseAfterPrelude === true && sequenceId) {
								await release(sequenceId).promise;
							}
						}
						await send(socket, {
							type: "response",
							id: command.id,
							command: "get_entries",
							success: true,
							data: { entries, leafId: `entry-${entryCount - 1}` },
						}, 64 * 1024);
						if (command.fixturePauseAfterHistory === true && sequenceId) {
							await release(`${sequenceId}:history`).promise;
						}
						if (additionalEventBytes > 0) {
							for (let index = 0; index < additionalEventCount; index += 1) {
								await send(socket, {
									type: "extension_event",
									sessionId: "main-1",
									name: `fixture.frontend-additional-${index}`,
									data: { payload: "a".repeat(additionalEventBytes) },
								}, 64 * 1024);
							}
						}
						if (command.fixtureTrailingEvent === true) {
							await send(socket, {
								type: "extension_event",
								sessionId: "main-1",
								name: "fixture.frontend-trailing",
								data: { sequence: 2 },
							});
						}
					})()
						.catch((error: unknown) => console.error("fixture_send_failed", error))
						.finally(() => {
							if (sequenceId) sequence(sequenceId).resolve();
						});
				} else if (command.type === "large_command") {
					void send(socket, {
						type: "response",
						id: command.id,
						command: command.type,
						success: true,
						data: {
							peer: socket.data.id,
							receivedBytes: Buffer.byteLength(String(command.message ?? "")),
						},
					}).catch((error: unknown) => console.error("fixture_send_failed", error));
				} else if (command.type !== "extension_ui_response" && command.type !== "hold_response") {
					void send(socket, {
						type: "response",
						id: command.id,
						success: true,
						data: command.type === "get_protocol_info"
							? { mode: "multi" }
							: { peer: socket.data.id, commands },
					}).catch((error: unknown) => console.error("fixture_send_failed", error));
				}
				at = socket.data.buffer.indexOf("\n");
			}
		},
		drain(socket) {
			flush(socket);
		},
		close(socket) {
			for (const pending of socket.data.out) pending.done.reject(new Error("fixture_peer_closed"));
			peers.delete(socket.data.id);
			closed.get(socket.data.id)?.resolve();
		},
	},
});

const control = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.ZGW_TEST_CONTROL_PORT),
	async fetch(request) {
		const url = new URL(request.url);
		const id = Number(url.searchParams.get("peer"));
		if (url.pathname === "/closed") {
			await closed.get(id)?.promise;
			return Response.json({ closed: id });
		}
		if (url.pathname === "/sequence") {
			const key = url.searchParams.get("key");
			if (!key) return new Response("sequence key missing", { status: 400 });
			await sequence(key).promise;
			return Response.json({ key });
		}
		if (url.pathname === "/release") {
			const key = url.searchParams.get("key");
			if (!key) return new Response("release key missing", { status: 400 });
			release(key).resolve();
			return Response.json({ key });
		}
		if (url.pathname === "/state") return Response.json({ peers: [...peers.keys()], commands, writes });
		const peer = peers.get(id);
		if (!peer) return new Response("peer missing", { status: 404 });
		if (url.pathname === "/drop") peer.end();
		else if (url.pathname === "/pause") peer.pause();
		else if (url.pathname === "/resume") peer.resume();
		else if (url.pathname === "/emit") await send(peer, await request.json());
		else return new Response("not found", { status: 404 });
		return Response.json({ ok: true });
	},
});

function stop(): void {
	for (const peer of peers.values()) peer.end();
	listener.stop(true);
	control.stop(true);
	process.exit(0);
}

process.on("SIGTERM", stop);
process.on("SIGINT", stop);
