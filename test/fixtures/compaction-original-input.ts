/**
 * Bug 357 (plan task 2, R-17): an engine RPC stand-in that records every prompt the gateway sends, so a test can read the
 * `originalInput` receipt beside `clientInputId`. The open_session state decides the advertised capabilities, as the
 * real engine's get_state does. Shared by the gateway unit guards and the C1 contract tests.
 */
export type Call = { readonly type: string; readonly params: Record<string, unknown> };

export interface CaptureOptions {
	/** `originalInputProtectionVersion` in the session state; undefined leaves the field out (an older engine). */
	protection?: unknown;
	clientInputIdentity?: boolean;
	disposition?: string;
}

export interface Capture {
	readonly calls: Call[];
	readonly options: CaptureOptions;
	command(type: string, params?: Record<string, unknown>): Promise<unknown>;
	waitCall(type: string, count: number): Promise<void>;
	prompts(): Record<string, unknown>[];
	receipts(): (Record<string, unknown> | null)[];
}

export function captureOriginalInputs(options: CaptureOptions = {}): Capture {
	const calls: Call[] = [];
	const waiters: { type: string; count: number; resolve: () => void }[] = [];
	let serial = 0;
	let current = "";
	let sessionPath = "";
	const state = () => ({
		...(options.clientInputIdentity === false ? {} : { clientInputIdentity: true }),
		...(options.protection === undefined ? {} : { originalInputProtectionVersion: options.protection }),
	});
	const command = async (type: string, params: Record<string, unknown> = {}): Promise<unknown> => {
		calls.push({ type, params: structuredClone(params) });
		for (const waiter of [...waiters]) {
			if (calls.filter((call) => call.type === waiter.type).length < waiter.count) continue;
			waiters.splice(waiters.indexOf(waiter), 1);
			waiter.resolve();
		}
		if (type === "list_sessions") return { sessions: [] };
		if (type === "open_session") {
			sessionPath = String(params.sessionPath);
			current = `rpc-${++serial}`;
			return { sessionId: current, state: { sessionId: `native-${current}`, isStreaming: false, pendingQuestions: [], ...state() } };
		}
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "get_commands") return { commands: [] };
		if (type === "get_available_models") return { models: [] };
		if (type === "get_state") return { sessionId: `native-${current}`, sessionFile: sessionPath, isStreaming: false,
			isCompacting: false, pendingMessageCount: 0, pendingQuestions: [], thinkingLevel: "high", ...state() };
		if (type === "extension_request") return { version: 1, status: "ready", reason: null, sessionId: `native-${current}`, sessionPath };
		if (type === "prompt") return { disposition: options.disposition ?? "started" };
		return {};
	};
	const prompts = () => calls.filter((call) => call.type === "prompt").map((call) => call.params);
	return {
		calls, options, command, prompts,
		waitCall: (type, count) => calls.filter((call) => call.type === type).length >= count
			? Promise.resolve()
			: new Promise<void>((resolve) => waiters.push({ type, count, resolve })),
		receipts: () => prompts().map((params) => (params.originalInput as Record<string, unknown> | undefined) ?? null),
	};
}
