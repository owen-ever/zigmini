#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Socket } from "bun";

if (process.argv.includes("--version")) {
	console.log(`omo ${process.argv[1]?.includes("/1.0.0/") ? "1.0.0" : "2.0.0"} (engine: senpi 1.0.0)`);
	process.exit(0);
}

const home = process.env.ZGW_HOME;
const socketPath = process.env.ZGW_OMO_SOCKET;
const controlPort = Number(process.env.ZGW_TEST_CONTROL_PORT);
if (!home || !socketPath || !controlPort) throw new Error("maintenance_fixture_environment_missing");
writeFileSync(join(home, "native-fixture.pid"), String(process.pid));

type Peer = { buffer: string };
type Row = {
	sessionId: string;
	durableSessionId: string;
	sessionPath: string;
	status: string;
	kind: string;
	attachments: number;
	context: unknown;
};

const peers = new Set<Socket<Peer>>();
const rows: Row[] = [];
const calls: Record<string, unknown>[] = [];
let registry: unknown = null;
let readiness = "ready";
let busy = false;
let heldType = "";
let entered = Promise.withResolvers<void>();
let release = Promise.withResolvers<void>();
const capabilities = ["session_kind", "session_context", "durable_session_id"];

function send(peer: Socket<Peer>, frame: unknown): void {
	peer.write(`${JSON.stringify(frame)}\n`);
}

async function command(peer: Socket<Peer>, body: Record<string, unknown>): Promise<void> {
	calls.push(body);
	if (body.type === heldType) {
		entered.resolve();
		await release.promise;
	}
	const row = rows.find((item) => item.sessionId === body.sessionId);
	let data: unknown = {};
	switch (body.type) {
		case "get_protocol_info":
			data = { mode: "multi", capabilities };
			break;
		case "list_sessions":
			data = registry ?? { sessions: rows };
			break;
		case "open_session": {
			let opened = rows.find((item) => item.sessionPath === body.sessionPath);
			if (!opened) {
				opened = {
					sessionId: crypto.randomUUID(),
					durableSessionId: crypto.randomUUID(),
					sessionPath: String(body.sessionPath),
					status: "open",
					kind: String(body.kind ?? "interactive"),
					attachments: 1,
					context: body.context ?? {},
				};
				rows.push(opened);
			}
			data = {
				sessionId: opened.sessionId,
				state: {
					isStreaming: false,
					pendingQuestions: [],
					autoCompactionEnabled: true,
				},
			};
			break;
		}
		case "extension_request":
			data = body.name === "zgw.continuity_readiness"
				? {
					version: 1,
					status: readiness === "ready" ? "ready" : "unknown",
					reason: readiness === "ready" ? null : readiness,
					sessionPath: row?.sessionPath,
					sessionId: row?.durableSessionId,
				}
				: {};
			break;
		case "get_state":
			data = {
				sessionId: row?.durableSessionId,
				sessionFile: row?.sessionPath,
				isStreaming: busy,
				isCompacting: false,
				isBashRunning: false,
				pendingMessageCount: 0,
				retryAttempt: 0,
				pendingQuestions: [],
				model: null,
			};
			break;
		case "get_commands":
			data = { commands: [] };
			break;
		case "get_available_models":
			data = { models: [] };
			break;
		case "get_entries":
			data = { entries: [], leafId: null };
			break;
		case "prompt":
			data = { disposition: "started" };
			break;
	}
	send(peer, { type: "response", id: body.id, command: body.type, success: true, data });
	if (body.type === "prompt") {
		for (const event of [
			{ type: "agent_start" },
			{ type: "message_end", message: { role: "user", content: body.message, clientInputId: body.clientInputId } },
			{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "fixture result" }], stopReason: "stop" } },
			{ type: "agent_settled" },
		]) {
			send(peer, { ...event, sessionId: body.sessionId });
		}
	}
}

const listener = Bun.listen<Peer>({
	unix: socketPath,
	socket: {
		open(peer) {
			peer.data = { buffer: "" };
			peers.add(peer);
		},
		data(peer, bytes) {
			peer.data.buffer += new TextDecoder().decode(bytes);
			let at = peer.data.buffer.indexOf("\n");
			while (at >= 0) {
				const line = peer.data.buffer.slice(0, at);
				peer.data.buffer = peer.data.buffer.slice(at + 1);
				void command(peer, JSON.parse(line)).catch((error) => console.error(error));
				at = peer.data.buffer.indexOf("\n");
			}
		},
		close(peer) {
			peers.delete(peer);
		},
	},
});

const control = Bun.serve({
	hostname: "127.0.0.1",
	port: controlPort,
	async fetch(req) {
		const path = new URL(req.url).pathname;
		if (path === "/state") return Response.json({ calls, rows, pid: process.pid });
		if (path === "/entered") {
			await entered.promise;
			return Response.json({ entered: true });
		}
		if (path === "/release") {
			heldType = "";
			release.resolve();
			return Response.json({ released: true });
		}
		if (path === "/configure") {
			const body = await req.json();
			registry = body.registry ?? null;
			readiness = body.readiness ?? "ready";
			busy = body.busy ?? false;
			if (typeof body.hold === "string") {
				heldType = body.hold;
				entered = Promise.withResolvers<void>();
				release = Promise.withResolvers<void>();
			}
			return Response.json({ configured: true });
		}
		return new Response("not found", { status: 404 });
	},
});

function stop(): void {
	release.resolve();
	for (const peer of peers) peer.end();
	listener.stop(true);
	control.stop(true);
	process.exit(0);
}

process.on("SIGTERM", stop);
process.on("SIGINT", stop);
