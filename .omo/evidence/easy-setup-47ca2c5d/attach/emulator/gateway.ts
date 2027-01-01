// A stand-in gateway for the app on the emulator, with nothing but what the composer needs. It answers as a Windows PC until told otherwise.
// bun gateway.ts <port>      127.0.0.1 only; the emulator reaches it as http://10.0.2.2:<port>
// POST /as?os=windows|mac&lang=en|ko   changes what it is and closes the sockets, so the app connects again and asks anew
import type { ServerWebSocket } from "bun";

let windows = true, language = "en";
const sockets = new Set<ServerWebSocket<undefined>>();
const frame = (type: string, data: unknown, conv = "main") => JSON.stringify({ v: 1, id: crypto.randomUUID(), ts: new Date().toISOString(), conv, type, data });

const server = Bun.serve({
	hostname: "127.0.0.1", port: Number(process.argv[2] ?? 0),
	fetch(req, srv) {
		const { pathname, searchParams } = new URL(req.url);
		if (pathname === "/ws") return srv.upgrade(req) ? undefined : new Response("upgrade", { status: 400 });
		if (pathname === "/as") {
			windows = (searchParams.get("os") ?? "windows") === "windows";
			language = searchParams.get("lang") ?? language;
			for (const socket of sockets) socket.close();
			return Response.json({ windows, language });
		}
		switch (pathname) {
			case "/api/enroll/exchange": return Response.json({ deviceId: "phone", credential: "phone.stub", gatewayId: "b".repeat(32) });
			case "/api/device/status": return Response.json({ state: "approved" });
			case "/api/settings/language": return Response.json({ language, ...(windows ? { windows: true } : {}) });
			default: return Response.json({ error: "not_found" }, { status: 404 });
		}
	},
	websocket: {
		open(socket) { sockets.add(socket); },
		close(socket) { sockets.delete(socket); },
		message(socket, raw) {
			const { type } = JSON.parse(String(raw)) as { readonly type?: string };
			if (type === "hello") socket.send(frame("state.snapshot", {
				conversations: [{ id: "main", title: "main", threadId: "t", createdAt: new Date().toISOString() }], approvals: [], omo: "ready", stt: "off",
				capabilities: windows ? {} : { hostFileAttachments: 1 },
			}, "*"));
			else if (type === "history.get") socket.send(frame("history", { conv: "main", events: [], hasMore: false, reset: true }));
		},
	},
});
console.log(`GATEWAY ${server.port}`);
