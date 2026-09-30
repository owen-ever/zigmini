#!/usr/bin/env bun
// Deterministic wire peer for the real gateway bridge, not a native permission emulator.
import type { Socket } from "bun";

type Peer = { readonly id: number; buffer: string };
const socketPath = process.env.ZGW_OMO_SOCKET;
if (!socketPath) throw new Error("fixture_socket_missing");
let nextId = 0;
const peers = new Map<number, Socket<Peer>>();
const commands: Record<string, unknown>[] = [];
const closed = new Map<number, ReturnType<typeof Promise.withResolvers<void>>>();
const encoder = new TextEncoder();
function send(socket: Socket<Peer>, value: unknown): void {
	// Fixture frames are small; failure is explicit rather than truncating a test.
	const bytes = encoder.encode(JSON.stringify(value) + "\n");
	if (socket.write(bytes) !== bytes.length) throw new Error("fixture_write_backpressure");
}
const listener = Bun.listen<Peer>({
	unix: socketPath,
	socket: {
		open(socket) {
			const id = ++nextId;
			socket.data = { id, buffer: "" };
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
				if (command.type !== "extension_ui_response" && command.type !== "hold_response") {
					send(socket, { type: "response", id: command.id, success: true,
						data: command.type === "get_protocol_info" ? { mode: "multi" } : { peer: socket.data.id, commands } });
				}
				at = socket.data.buffer.indexOf("\n");
			}
		},
		close(socket) { peers.delete(socket.data.id); closed.get(socket.data.id)?.resolve(); },
	},
});
const control = Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.ZGW_TEST_CONTROL_PORT),
	async fetch(request) {
		const url = new URL(request.url);
		const id = Number(url.searchParams.get("peer"));
		if (url.pathname === "/closed") { await closed.get(id)?.promise; return Response.json({ closed: id }); }
		if (url.pathname === "/state") return Response.json({ peers: [...peers.keys()], commands });
		const peer = peers.get(id);
		if (!peer) return new Response("peer missing", { status: 404 });
		if (url.pathname === "/drop") peer.end();
		else if (url.pathname === "/emit") send(peer, await request.json());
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
