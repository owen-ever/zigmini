import { join, normalize } from "node:path";
import type { ServerWebSocket } from "bun";

const root = new URL("../..", import.meta.url).pathname;
const web = join(root, "web");
let active = false;
let sequence = 0;

type SocketData = { readonly client: true };

function envelope(type: string, data: unknown, conv = "*"): string {
	return JSON.stringify({
		v: 1,
		id: `qa-${sequence++}`,
		ts: new Date().toISOString(),
		conv,
		type,
		data,
	});
}

function broadcast(server: Bun.Server<SocketData>): void {
	server.publish(
		"clients",
		envelope(
			"session.transition",
			{ active, label: active ? "세션 교체 중" : null },
			"main",
		),
	);
}

const server = Bun.serve<SocketData>({
	hostname: "127.0.0.1",
	port: Number(process.env.TRANSITION_UI_PORT ?? 0),
	fetch(request, server) {
		const url = new URL(request.url);
		if (url.pathname === "/api/device/status") return Response.json({ state: "trusted" });
		if (url.pathname === "/__transition/start") {
			active = true;
			broadcast(server);
			return Response.json({ active });
		}
		if (url.pathname === "/__transition/stop") {
			active = false;
			broadcast(server);
			return Response.json({ active });
		}
		if (url.pathname === "/ws") {
			return server.upgrade(request, { data: { client: true } })
				? undefined
				: new Response("upgrade failed", { status: 500 });
		}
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
			socket.send(
				envelope("state.snapshot", {
					conversations: [
						{
							id: "main",
							title: "main",
							threadId: "/sessions/zgw-main.jsonl",
							createdAt: new Date().toISOString(),
						},
					],
					approvals: [],
					sessionTransitions: active ? ["main"] : [],
					omo: "ready",
					stt: "fake",
				}),
			);
		},
	},
});

console.log(`transition UI fixture listening on ${server.port}`);
