import { join, normalize } from "node:path";
import type { ServerWebSocket } from "bun";

// QA fixture for plan Todo 15 (failure scenario): a fake gateway that serves web/ and answers POST /api/enroll/tokens with a
// token whose expiry is already in the past, so the 기기 등록 area must show no QR and only 새로 만들기. The device list has
// two devices; DELETE removes one and pushes device.list. Nothing here is a real token or address.
// Usage: ENROLL_WEB_PORT=18304 bun test/fixtures/enroll-web-server.ts

const root = new URL("../..", import.meta.url).pathname;
const web = join(root, "web");
let sequence = 0;
let minted = 0;
type SocketData = { readonly client: true };

const devices = [
	{ id: "a".repeat(16), name: "QA Pixel", code: "0000", status: "approved", createdAt: "2026-10-01T00:00:00.000Z", lastSeen: new Date(Date.now() - 120_000).toISOString(), model: "Pixel 9 Pro" },
	{ id: "b".repeat(16), name: "QA Tablet", code: "0000", status: "approved", createdAt: "2026-10-02T00:00:00.000Z", lastSeen: null, model: null },
];

function envelope(type: string, data: unknown, conv = "*"): string {
	return JSON.stringify({ v: 1, id: `qa-${sequence++}`, ts: new Date().toISOString(), conv, type, data });
}

const server = Bun.serve<SocketData>({
	hostname: "127.0.0.1",
	port: Number(process.env.ENROLL_WEB_PORT ?? 0),
	fetch(request, server) {
		const url = new URL(request.url);
		if (url.pathname === "/api/device/status") return Response.json({ state: "trusted" });
		if (url.pathname === "/api/enroll/tokens" && request.method === "POST") {
			minted++;
			const token = "QA".repeat(21).slice(0, 43);
			return Response.json({
				token,
				expiresAt: new Date(Date.now() - 60_000).toISOString(),
				payload: `zigmini://enroll?v=1&u=${encodeURIComponent("http://127.0.0.1:18301")}&t=${token}&g=${"f".repeat(32)}&n=${encodeURIComponent("QA 지그")}`,
			});
		}
		if (url.pathname === "/__qa/minted") return Response.json({ minted });
		if (url.pathname === "/api/devices" && request.method === "GET") return Response.json(devices);
		const device = /^\/api\/devices\/([0-9a-f]{16})$/.exec(url.pathname);
		if (device && request.method === "DELETE") {
			const at = devices.findIndex((d) => d.id === device[1]);
			if (at < 0) return Response.json({ error: "unknown_device" }, { status: 404 });
			devices.splice(at, 1);
			server.publish("clients", envelope("device.list", devices));
			return Response.json({ ok: true });
		}
		if (url.pathname === "/api/model") return Response.json({ current: null, thinkingLevel: null, options: [] });
		if (url.pathname === "/api/memo") return Response.json({ text: "", images: [] });
		if (url.pathname === "/api/commands") return Response.json([]);
		if (url.pathname === "/api/profile") return Response.json({ nickname: "QA", agentName: "지그", agentIcon: null });
		if (url.pathname === "/api/health") return Response.json({ ok: true, omo: "ready", voice: "off" });
		if (url.pathname === "/api/settings/voice") return Response.json({ enabled: false });
		if (url.pathname === "/api/decisions") return Response.json({ items: [], nextCursor: null, counts: { pending: 0, needs_review: 0, required: 0 } });
		if (url.pathname === "/api/work-status") return Response.json({ generation: 1, slots: [], waiting: 0, latest: null });
		if (url.pathname === "/ws") {
			return server.upgrade(request, { data: { client: true } }) ? undefined : new Response("upgrade failed", { status: 500 });
		}
		if (url.pathname.startsWith("/api/")) return Response.json({ error: "not_found" }, { status: 404 });
		const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
		const path = normalize(join(web, relative));
		if (!path.startsWith(normalize(web))) return new Response("not found", { status: 404 });
		return new Response(Bun.file(path));
	},
	websocket: {
		open(socket: ServerWebSocket<SocketData>) {
			socket.subscribe("clients");
		},
		message(socket, raw) {
			const message = JSON.parse(String(raw)) as { readonly type?: string };
			if (message.type !== "hello") return;
			socket.send(envelope("state.snapshot", {
				conversations: [{ id: "main", title: "main", threadId: "/sessions/zgw-main.jsonl", createdAt: new Date().toISOString() }],
				approvals: [], sessionTransitions: [], omo: "ready", stt: "fake",
			}));
			socket.send(envelope("device.list", devices));
		},
	},
});

console.log(`enroll web fixture (expired tokens) listening on ${server.port}`);
