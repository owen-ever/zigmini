import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerWebSocket } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { connectSocket, freePort, type GatewayProcess, type SocketClient, startQuestionGateway, stopQuestionGateway, within } from "./question-notifications.harness.ts";

// Bug 131: after an update restart the previous OMO host can still hold the main session file. OMO 5.1.35 refuses the
// open with `session_held` when that holder is outside its daemon family (`session_path_in_use` otherwise), and the
// gateway retried only `session_path_in_use` (bug 118), so the main turn never reached the model. This fake OMO refuses
// the first main open with `session_held` and accepts the next one; the user's main message must still reach `prompt`.

type Peer = { readonly kind: "gateway" };

function heldOnceRpc() {
	const opens: string[] = [];
	const prompts = Promise.withResolvers<string>();
	const server = Bun.serve<Peer>({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (req, srv) => srv.upgrade(req, { data: { kind: "gateway" } }) ? undefined : new Response("upgrade failed", { status: 400 }),
		websocket: {
			message(ws: ServerWebSocket<Peer>, raw) {
				const message = JSON.parse(String(raw)) as Record<string, unknown>;
				const id = typeof message.id === "string" ? message.id : null;
				const type = typeof message.type === "string" ? message.type : "";
				if (!id) return;
				const reply = (data: unknown): void => {
					ws.send(JSON.stringify({ type: "response", id, command: type, success: true, data }));
				};
				if (type === "open_session") {
					opens.push(String(message.sessionPath));
					if (opens.length === 1) {
						ws.send(JSON.stringify({ type: "response", id, command: type, success: false, error: "session_held", errorData: { holders: [{ pid: 4242 }] } }));
						return;
					}
					reply({ sessionId: "rpc-main", state: { isStreaming: false, autoCompactionEnabled: true, pendingQuestions: [] } });
					return;
				}
				if (type === "prompt") prompts.resolve(String(message.message));
				if (type === "zgw_transport_info") return reply({ previousFailure: null });
				if (type === "get_protocol_info") return reply({ mode: "multi" });
				if (type === "get_entries") return reply({ entries: [], leafId: null });
				if (type === "list_sessions") return reply({ sessions: [] });
				reply({});
			},
		},
	});
	return { url: `ws://127.0.0.1:${server.port}`, opens, prompt: prompts.promise, stop: () => server.stop(true) };
}

test("bug 131: a main turn reaches the model when the first open is refused with session_held", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-held-open-"));
	const rpc = heldOnceRpc();
	let gateway: GatewayProcess | null = null;
	let web: SocketClient | null = null;
	try {
		const port = freePort();
		gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
		web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		await web.wait("gateway OMO ready", (event: Envelope) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
			(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"));
		const mark = web.events.length;
		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "bug131 after-restart" } }));
		const failed = Promise.withResolvers<Envelope>();
		web.socket.addEventListener("message", () => {
			const event = web?.events.at(-1);
			if (event?.conv === "main" && event.type === "error") failed.resolve(event);
		});
		const first = await within(Promise.race([rpc.prompt.then((text) => ({ text })), failed.promise.then((event) => ({ event }))]), "main prompt or error", 30_000);
		expect("text" in first ? first.text : JSON.stringify(first.event)).toEndWith("\nbug131 after-restart");
		expect(rpc.opens.length).toBe(2);
		expect(web.events.slice(mark).some((event) => event.conv === "main" && event.type === "error")).toBe(false);
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- gateway ---\n${gateway?.output().slice(-4000) ?? ""}`);
	} finally {
		await web?.close().catch(() => {});
		await stopQuestionGateway(gateway).catch(() => {});
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 120_000);
