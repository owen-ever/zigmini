import type { ServerWebSocket } from "bun";
import { within } from "../contract/question-notifications.harness.ts";

/** Wire-level engine double. It never invokes a provider or a native process. */
export function startSessionRpc() {
	const peers = new Set<ServerWebSocket<undefined>>();
	const calls: Record<string, unknown>[] = [];
	const sessions = new Map<string, { sessionId: string; sessionPath: string }>();
	const waiters = new Set<() => void>();
	let attached = false;
	let failOpen = false;
	let failWarnings = false;
	let pausedWarnings: {
		entered: ReturnType<typeof Promise.withResolvers<void>>;
		released: ReturnType<typeof Promise.withResolvers<void>>;
	} | undefined;
	let onOpen: ((frame: Record<string, unknown>) => string | undefined | Promise<string | undefined>) | undefined;
	const applied = new Map<string, string | undefined>();
	let warnings: { code: string; message: string }[] = [];
	const server = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
		websocket: {
			open(ws) { peers.add(ws); },
			close(ws) { peers.delete(ws); },
			async message(ws, raw) {
				const frame: Record<string, unknown> = JSON.parse(String(raw));
				calls.push(frame);
				for (const wake of waiters) wake();
				if (typeof frame.id !== "string" || typeof frame.type !== "string") return;
				let data: unknown = {};
				const session = sessions.get(String(frame.sessionId));
				switch (frame.type) {
					case "get_protocol_info": data = { mode: "multi" }; break;
					case "zgw_transport_info": data = { previousFailure: null }; break;
					case "open_session": {
						if (failOpen) {
							ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: false, error: "fixture_open_failed" }));
							return;
						}
						const context = frame.context;
						const conv = typeof context === "object" && context !== null && "zgw_conv" in context ? String(context.zgw_conv) : "main";
						const sessionId = `rpc-${conv}`;
						if (onOpen) applied.set(sessionId, await onOpen(frame));
						sessions.set(sessionId, { sessionId, sessionPath: String(frame.sessionPath) });
						data = { sessionId, attached, state: { sessionId, isStreaming: false, clientInputIdentity: true, pendingQuestions: [] } };
						break;
					}
					case "get_entries": data = { entries: [], leafId: null }; break;
					case "get_commands": data = { commands: [] }; break;
					case "prompt": data = { disposition: "started" }; break;
					case "get_state": data = {
						sessionId: session?.sessionId, sessionFile: session?.sessionPath,
						isStreaming: false, isCompacting: false, isBashRunning: false,
						pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [],
					}; break;
					case "extension_request":
						data = frame.name === "zgw.agent_warnings"
							? { warnings, appliedSha: applied.get(String(frame.sessionId)) } : { version: 1, status: "ready", ...session };
						if (frame.name === "zgw.agent_warnings") {
							const failed = failWarnings;
							const pause = pausedWarnings;
							pausedWarnings = undefined;
							if (pause) {
								pause.entered.resolve();
								await pause.released.promise;
							}
							if (failed) {
								ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: false, error: "fixture_warnings_failed" }));
								return;
							}
						}
						break;
					case "list_sessions": data = { sessions: [...sessions.values()] }; break;
					case "close_session": sessions.delete(String(frame.sessionId)); break;
				}
				ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data }));
			},
		},
	});
	return {
		url: `ws://127.0.0.1:${server.port}`, calls,
		attach(value: boolean) { attached = value; },
		rejectOpen() { failOpen = true; },
		rejectWarnings(value = true) { failWarnings = value; },
		pauseNextWarnings() {
			if (pausedWarnings) throw new Error("fixture_warnings_already_paused");
			const pause = { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };
			pausedWarnings = pause;
			return { entered: pause.entered.promise, release: () => pause.released.resolve() };
		},
		duringOpen(handler: NonNullable<typeof onOpen>) { onOpen = handler; },
		startupWarnings(value: { code: string; message: string }[]) { warnings = value; },
		async wait(type: string, count = 1) {
			const ready = Promise.withResolvers<void>();
			const wake = () => { if (calls.filter((call) => call.type === type).length >= count) ready.resolve(); };
			waiters.add(wake);
			wake();
			try { await within(ready.promise, `native ${type}`); }
			finally { waiters.delete(wake); }
		},
		emit(event: Record<string, unknown>) {
			for (const peer of peers) peer.send(JSON.stringify(event));
		},
		stop() { server.stop(true); },
	};
}
