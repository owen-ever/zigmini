import type { ServerWebSocket } from "bun";
import { within } from "../contract/question-notifications.harness.ts";
import { ENGINE_CAPABILITIES } from "./engine-capabilities.ts";

export const MODEL_FIXTURES = [
	{ provider: "provider-a", id: "model-x", name: "Model X A" },
	{ provider: "provider-b", id: "model-x", name: "Model X B" },
	{ provider: "provider-a", id: "model-y", name: "Model Y A" },
];
type FixtureModel = { provider: string; id: string; name: string; api?: string };
type Session = {
	sessionId: string; sessionPath: string;
	model: FixtureModel | null; pendingModelSwitch: FixtureModel | null;
	/** Todo 16 (F14): the durable id an open that created the session asked for. */
	durableSessionId?: string;
};

/** Wire-level engine double. It never invokes a provider or a native process. */
export function startSessionRpc() {
	const peers = new Set<ServerWebSocket<undefined>>();
	const calls: Record<string, unknown>[] = [];
	const sessions = new Map<string, Session>();
	/** The engine's model registry this double reports: MODEL_FIXTURES plus what a test adds (addModels), e.g. a user provider on another API. */
	const models: FixtureModel[] = [...MODEL_FIXTURES];
	const switching = new Map<string, "apply" | "pending" | "reject">();
	const failedReads = new Set<string>();
	const statePauses = new Map<string, {
		entered: ReturnType<typeof Promise.withResolvers<void>>;
		released: ReturnType<typeof Promise.withResolvers<void>>;
	}>();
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
					// The managed agent session boundary (agent isolation todo 2): without it the Hub opens no agent session.
					case "get_protocol_info": data = { mode: "multi", capabilities: [...ENGINE_CAPABILITIES] }; break;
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
						const previous = sessions.get(sessionId);
						const model = typeof frame.provider === "string" && typeof frame.modelId === "string"
							? models.find(m => m.provider === frame.provider && m.id === frame.modelId) ??
								{ provider: frame.provider, id: frame.modelId, name: frame.modelId }
							: MODEL_FIXTURES[0] ?? null;
						if (!previous || (attached !== true && previous.sessionPath !== frame.sessionPath)) {
							// Like the engine: an open that creates the session takes the durableSessionId it asks for (todo 16, F14).
							sessions.set(sessionId, { sessionId, sessionPath: String(frame.sessionPath), model, pendingModelSwitch: null,
								...(typeof frame.durableSessionId === "string" ? { durableSessionId: frame.durableSessionId } : {}) });
						}
						const durable = sessions.get(sessionId)?.durableSessionId ?? sessionId;
						data = { sessionId, attached, state: { sessionId: durable, isStreaming: false, clientInputIdentity: true, pendingQuestions: [] } };
						break;
					}
					case "get_entries": data = { entries: [], leafId: null }; break;
					case "get_commands": data = { commands: [] }; break;
					case "prompt": data = { disposition: "started" }; break;
					case "get_available_models": data = { models }; break;
					case "get_state":
						{
							const pause = statePauses.get(String(frame.sessionId));
							statePauses.delete(String(frame.sessionId));
							if (pause) { pause.entered.resolve(); await pause.released.promise; }
						}
						if (failedReads.has(String(frame.sessionId))) {
							ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: false, error: "fixture_state_failed" }));
							return;
						}
						data = {
						sessionId: session?.sessionId, sessionFile: session?.sessionPath,
						model: session?.model ?? null, pendingModelSwitch: session?.pendingModelSwitch ?? null,
						isStreaming: false, isCompacting: false, isBashRunning: false,
						pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "medium", pendingQuestions: [],
					}; break;
					case "extension_request":
						if (frame.name === "zgw.set_model") {
							const requested = frame.data;
							const target = typeof requested === "object" && requested !== null && "provider" in requested && "modelId" in requested
								? models.find(m => m.provider === requested.provider && m.id === requested.modelId) : undefined;
							if (!target || !session || switching.get(session.sessionId) === "reject") {
								ws.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: false, error: target ? "auth_rejected" : "unknown_model" }));
								return;
							}
							if (switching.get(session.sessionId) === "pending") session.pendingModelSwitch = target;
							else { session.model = target; session.pendingModelSwitch = null; }
							data = { current: session.model, pending: session.pendingModelSwitch };
							break;
						}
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
		modelState(conv: string) {
			const session = sessions.get(`rpc-${conv}`);
			return session ? { model: session.model, pending: session.pendingModelSwitch } : null;
		},
		switchMode(conv: string, mode: "apply" | "pending" | "reject") { switching.set(`rpc-${conv}`, mode); },
		failState(conv: string, failed = true) {
			if (failed) failedReads.add(`rpc-${conv}`);
			else failedReads.delete(`rpc-${conv}`);
		},
		pauseNextState(conv: string) {
			const pause = { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };
			statePauses.set(`rpc-${conv}`, pause);
			return { entered: pause.entered.promise, release: () => pause.released.resolve() };
		},
		attach(value: boolean) { attached = value; },
		addModels(...added: FixtureModel[]) { models.push(...added); },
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
