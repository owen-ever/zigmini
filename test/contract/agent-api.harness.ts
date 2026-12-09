import type { ServerWebSocket } from "bun";
import { ENGINE_CAPABILITIES } from "../fixtures/engine-capabilities.ts";
import { within } from "./question-notifications.harness.ts";

/** Wire-level native fixture: records real gateway RPC requests without invoking any model. */
export function startAgentRpc() {
	const peers = new Set<ServerWebSocket<undefined>>();
	const calls: Record<string, unknown>[] = [];
	const sessions = new Map<string, { sessionId: string; sessionPath: string; conv: string }>();
	const closeSeen = Promise.withResolvers<void>();
	const closeGate = Promise.withResolvers<void>();
	let lastSession: string | null = null;
	let holdClose = false;
	let failClose = false;
	let startupWarnings: unknown = { warnings: [] };
	const server = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
		websocket: {
			open(ws) { peers.add(ws); },
			close(ws) { peers.delete(ws); },
			async message(ws, raw) {
				const frame: Record<string, unknown> = JSON.parse(String(raw));
				calls.push(frame);
				if (typeof frame.id !== "string" || typeof frame.type !== "string") return;
				let data: unknown = {};
				switch (frame.type) {
					case "zgw_transport_info": data = { previousFailure: null }; break;
					// The shipped engine's capabilities: the Hub opens an agent's managed session only on an engine with the binding (todo 2).
					case "get_protocol_info": data = { mode: "multi", capabilities: [...ENGINE_CAPABILITIES] }; break;
					case "open_session": {
						const context = frame.context;
						const conv = typeof context === "object" && context !== null && "zgw_conv" in context ? String(context.zgw_conv) : "main";
						lastSession = `rpc-${conv}`;
						sessions.set(lastSession, { sessionId: lastSession, sessionPath: String(frame.sessionPath), conv });
						data = { sessionId: lastSession, state: { isStreaming: false, autoCompactionEnabled: true, pendingQuestions: [] } };
						break;
					}
					case "get_commands": data = { commands: [] }; break;
					case "extension_request":
						if (frame.name === "zgw.agent_warnings") {
							if (startupWarnings instanceof Error) {
								ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: false, error: startupWarnings.message }));
								return;
							}
							data = startupWarnings;
						}
						break;
					case "get_entries": data = { entries: [], leafId: null }; break;
					case "prompt": data = { disposition: "started" }; break;
					case "list_sessions": data = { sessions: [...sessions.values()] }; break;
					case "close_session":
						closeSeen.resolve();
						if (holdClose) await closeGate.promise;
						if (failClose) {
							ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: false, error: "fixture_close_refused" }));
							return;
						}
						sessions.delete(String(frame.sessionId));
						break;
				}
				ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data }));
			},
		},
	});
	return {
		url: `ws://127.0.0.1:${server.port}`, calls, sessions,
		startupWarnings(value: unknown) { startupWarnings = value; },
		deferClose() { holdClose = true; },
		rejectClose() { failClose = true; },
		releaseClose() { closeGate.resolve(); },
		waitForClose() { return within(closeSeen.promise, "native close request"); },
		emitQuestion() {
			if (!lastSession) throw new Error("fixture_session_missing");
			for (const ws of peers) ws.send(JSON.stringify({
				type: "extension_ui_request", sessionId: lastSession, id: "agent-q", method: "question",
				questions: [{ id: "answer", header: "Choice", question: "Choose", options: [{ label: "Yes" }, { label: "No" }] }],
				deadlineAtMs: Date.now() + 60_000,
			}));
		},
		stop() { closeGate.resolve(); server.stop(true); },
	};
}
