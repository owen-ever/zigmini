import { join, normalize } from "node:path";
import type { ServerWebSocket } from "bun";

// QA fixture for the device enrollment area of the web settings: a fake gateway that serves web/ and answers the routes the
// page calls. Nothing here is a real token or address. Without a scene it is the failure scenario of plan Todo 15: POST
// /api/enroll/tokens answers a token whose expiry is already in the past, so the area must show no QR and only the Create
// button; the device list has two devices, and DELETE removes one and pushes device.list.
// POST /__qa/scene with a JSON body sets what the gateway answers from then on (work 56d17a48), to look at the page:
//   token     "expired", "v1", "v2" (the encrypted connection) or "port" (the encrypted connection is not open)
//   access    the body of GET /api/access; null answers like a gateway without the route
//   link      what POST /api/app/download-link answers: "gateway", "release", "missing", "differs" or "unreachable"
//   language  "en" or "ko"
//   devices   the device list, which is also pushed as device.list; an entry with status "pending" is a phone that asks to connect
//   answer    what Allow and Deny of such a request get: "ok", "mac_only" (not the computer itself) or "ended"
// Usage: ENROLL_WEB_PORT=18304 bun test/fixtures/enroll-web-server.ts

const root = new URL("../..", import.meta.url).pathname;
const web = join(root, "web");
const TOKEN = "QA".repeat(22).slice(0, 43);
const GATEWAY = "f".repeat(32);
/** The id of the one token this gateway gives; a request with the same `enrollmentId` is the one of the shown QR code. */
const ENROLLMENT = "e".repeat(16);
const VERSION = "0.0.0-qa";
const RELEASE_ERRORS = ["missing", "differs", "unreachable"];
/** A sentence as the gateway writes it when the encrypted port is taken; a scene's `access.problem` can carry the same. */
const PORT_PROBLEM = "Cannot open port 18302 for the encrypted phone connection: address already in use. Close the program that uses the port, then try again.";
let sequence = 0;
let minted = 0;
type SocketData = { readonly client: true };
interface Scene { token: string; access: unknown; link: string | null; language: string | null; answer: string }

const scene: Scene = { token: "expired", access: null, link: null, language: null, answer: "ok" };
const devices: Record<string, unknown>[] = [
	{ id: "a".repeat(16), name: "QA Pixel", code: "0000", status: "approved", createdAt: "2026-10-01T00:00:00.000Z", lastSeen: new Date(Date.now() - 120_000).toISOString(), model: "Pixel 9 Pro" },
	{ id: "b".repeat(16), name: "QA Tablet", code: "0000", status: "approved", createdAt: "2026-10-02T00:00:00.000Z", lastSeen: null, model: null },
];

function envelope(type: string, data: unknown, conv = "*"): string {
	return JSON.stringify({ v: 1, id: `qa-${sequence++}`, ts: new Date().toISOString(), conv, type, data });
}

const inTenMinutes = () => new Date(Date.now() + 600_000).toISOString();

function enrollToken(): Response {
	minted++;
	if (scene.token === "port") return Response.json({ error: "encrypted_port_unavailable", message: PORT_PROBLEM }, { status: 503 });
	const params: Record<string, string> = scene.token === "v2" ? { v: "2", u: "https://192.0.2.10:18302", f: "QAPIN".repeat(9).slice(0, 43), t: TOKEN, g: GATEWAY, n: "QA 지그" }
		: { v: "1", u: "http://192.0.2.10:18301", t: TOKEN, g: GATEWAY, n: "QA 지그" };
	const expiresAt = scene.token === "expired" ? new Date(Date.now() - 60_000).toISOString() : inTenMinutes();
	return Response.json({ token: TOKEN, enrollmentId: ENROLLMENT, expiresAt, payload: `zigmini://enroll?${new URLSearchParams(params)}` });
}

/** Allow or Deny of a request, as the gateway answers it: an allowed request stays in the list until the phone collects it. */
function answerRequest(id: string, action: string, publish: () => void): Response {
	if (scene.answer === "mac_only") return Response.json({ ok: false, code: "mac_only", error: "mac_only", message: "This is only accepted on the computer itself" }, { status: 403 });
	const at = devices.findIndex((d) => d.id === id && (d.status === "pending" || d.status === "accepted"));
	if (at < 0 || scene.answer === "ended") {
		if (at >= 0) devices.splice(at, 1);
		publish();
		return Response.json({ error: "request_ended" }, { status: 409 });
	}
	if (action === "approve") devices[at] = { ...devices[at], status: "accepted" };
	else devices.splice(at, 1);
	publish();
	return Response.json({ ok: true });
}

function downloadLink(): Response {
	if (scene.link === null) return Response.json({ error: "not_found" }, { status: 404 });
	if (RELEASE_ERRORS.includes(scene.link)) return Response.json({ error: `apk_release_${scene.link}` }, { status: 503 });
	const path = `/app/zigmini.apk?t=${TOKEN}`;
	const url = scene.link === "release" ? `https://github.com/example/zigmini/releases/download/v${VERSION}/zigmini.apk` : `http://192.0.2.10:18301${path}`;
	// On its own address the gateway also gives the page that the QR code shows a phone (work 47ca2c5d); a release has none.
	const page = scene.link === "release" ? undefined : `http://192.0.2.10:18301/app/install?t=${TOKEN}`;
	return Response.json({ url, page, path, expiresAt: inTenMinutes(), versionCode: 1, versionName: VERSION });
}

const server = Bun.serve<SocketData>({
	hostname: "127.0.0.1",
	port: Number(process.env.ENROLL_WEB_PORT ?? 0),
	async fetch(request, server) {
		const url = new URL(request.url);
		if (url.pathname === "/__qa/scene" && request.method === "POST") {
			const next = await request.json() as Partial<Scene> & { devices?: Record<string, unknown>[] };
			if (next.devices) {
				devices.splice(0, devices.length, ...next.devices);
				server.publish("clients", envelope("device.list", devices));
			}
			Object.assign(scene, { ...next, devices: undefined });
			return Response.json({ ok: true });
		}
		if (url.pathname === "/api/device/status") return Response.json({ state: "trusted" });
		if (url.pathname === "/api/enroll/tokens" && request.method === "POST") return enrollToken();
		if (url.pathname === "/__qa/minted") return Response.json({ minted });
		if (url.pathname === "/api/devices" && request.method === "GET") return Response.json(devices);
		const answered = /^\/api\/devices\/([0-9a-f]{16})\/(approve|deny)$/.exec(url.pathname);
		if (answered && request.method === "POST") return answerRequest(answered[1]!, answered[2]!, () => { server.publish("clients", envelope("device.list", devices)); });
		// The page asks for its owner proof before an answer; any page of this fixture gets one.
		if (url.pathname === "/api/agent-tool-client" && request.method === "POST") return Response.json({ client: "web", pageNonce: "qa-nonce", generation: "qa" });
		const device = /^\/api\/devices\/([0-9a-f]{16})$/.exec(url.pathname);
		if (device && request.method === "DELETE") {
			const at = devices.findIndex((d) => d.id === device[1]);
			if (at < 0) return Response.json({ error: "unknown_device" }, { status: 404 });
			devices.splice(at, 1);
			server.publish("clients", envelope("device.list", devices));
			return Response.json({ ok: true });
		}
		if (url.pathname === "/api/access" && request.method === "GET" && scene.access !== null) return Response.json(scene.access);
		if (url.pathname === "/api/app/download-link" && request.method === "POST") return downloadLink();
		if (url.pathname === "/api/settings/language" && request.method === "GET" && scene.language !== null) return Response.json({ language: scene.language });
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
		// The setup page is the same page at another path, as on the gateway.
		const relative = url.pathname === "/" || url.pathname === "/setup" ? "index.html" : url.pathname.slice(1);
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

console.log(`enroll web fixture listening on ${server.port}`);
